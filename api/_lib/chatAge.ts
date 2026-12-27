/**
 * Who may use the chat, the groups and the images: a player who confirmed once being 13 or older (SQL 55, supabase/hotfix/55-chat-age.sql).
 * The rest of the app is for all ages and asks nothing here: the game, the friends and their requests, blocking, reporting a player, the support.
 *
 * Every route of the chat, its images, the groups and the challenge cards asks ageRefusal right after the session, before anything
 * is read or written. No birth date is asked for or kept: only the time of the confirmation.
 * An admin withdraws it from an account that turns out to be younger (chatAgeAdmin.ts), and it cannot be confirmed again until that is lifted.
 *
 * Before SQL 55 nobody is asked and the chat works as before: so the file runs before this code is published. Any other failure of
 * the database refuses.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { isNotThereYet, readChatSwitches } from './chatSwitches.js';

export const CHAT_AGE_ACTIONS: ReadonlySet<string> = new Set(['chat-age-confirm']);
export const AGE_MSG = {
  required: 'الشات والمجموعات والصور لمن عمره 13 سنة أو أكثر. افتح الشات وأكّد ذلك مرة واحدة، وحدّث التطبيق إن لم يظهر لك السؤال',
  withdrawn: 'الشات والمجموعات والصور متوقفة في هذا الحساب. بقية التطبيق تعمل كالمعتاد',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  hidden: 'المحادثات غير متاحة حالياً',
  auth: 'سجّل الدخول من جديد',
  badRequest: 'طلب غير صالح',
} as const;

export type AgeState = 'confirmed' | 'required' | 'withdrawn';
/** A confirmed player is not read again at every request. A withdrawal is seen everywhere after this at the latest. */
const KNOWN_MS = 20_000;
const KNOWN_MAX = 5000;
const known = new Map<number, number>();
export const forgetAge = (player?: number): void => { if (player === undefined) known.clear(); else known.delete(player); };

/** Of each of these players. Throws when the database does not answer. */
export async function ageStates(players: number[]): Promise<Map<number, AgeState>> {
  const now = Date.now();
  const states = new Map<number, AgeState>();
  const asked = [...new Set(players)].filter((id) => {
    if ((known.get(id) ?? 0) <= now) return true;
    states.set(id, 'confirmed');
    return false;
  });
  if (asked.length === 0) return states;
  const { data, error } = await supabaseAdmin.from('chat_age_confirmations').select('player_id, confirmed_at, withdrawn_at').in('player_id', asked);
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  if (error) return new Map(players.map((id) => [id, 'confirmed']));
  const rows = new Map((data || []).map((r: any) => [Number(r.player_id), r]));
  if (known.size > KNOWN_MAX) known.clear();
  for (const id of asked) {
    const row = rows.get(id);
    const state = row?.withdrawn_at ? 'withdrawn' : row?.confirmed_at ? 'confirmed' : 'required';
    states.set(id, state);
    if (state === 'confirmed') known.set(id, now + KNOWN_MS);
  }
  return states;
}
export const ageState = async (player: number): Promise<AgeState> => (await ageStates([player])).get(player) ?? 'required';
/** Those of them who are told of messages and groups. */
export const confirmedOf = async (players: number[]): Promise<number[]> => {
  const states = await ageStates(players);
  return players.filter((id) => states.get(id) === 'confirmed');
};

const REFUSALS = {
  required: { code: 'AGE_REQUIRED', error: AGE_MSG.required },
  withdrawn: { code: 'AGE_WITHDRAWN', error: AGE_MSG.withdrawn },
} as const;
/** null: this player may go on. Else the answer to send. */
export async function ageRefusal(player: number): Promise<{ status: number; body: { code: string; error: string } } | null> {
  try {
    const state = await ageState(player);
    return state === 'confirmed' ? null : { status: 403, body: REFUSALS[state] };
  } catch (e: any) {
    console.error(`[chatAge] not read (${String(e?.message).slice(0, 16)})`);
    return { status: 503, body: { code: 'AGE_UNAVAILABLE', error: AGE_MSG.failed } };
  }
}

/** POST { confirm: true }: this player says so, once. The player is the one of the token. */
export async function handleChatAgeAction(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!(await readChatSwitches()).chatVisible) return res.status(403).json({ code: 'CHAT_HIDDEN', error: AGE_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: AGE_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  if (req.body?.confirm !== true) return res.status(400).json({ error: AGE_MSG.badRequest });
  const { data, error } = await supabaseAdmin.rpc('chat_age_confirm', { p_player: session.playerId });
  // Before SQL 55 nobody is asked
  if (!error ? data === 'ok' : isNotThereYet(error.code)) return res.status(200).json({ success: true });
  if (!error && data === 'withdrawn') return res.status(403).json(REFUSALS.withdrawn);
  console.error(`[chatAge] confirming failed (${String(error?.code || data).slice(0, 16)})`);
  return res.status(503).json({ code: 'AGE_UNAVAILABLE', error: AGE_MSG.failed });
}
