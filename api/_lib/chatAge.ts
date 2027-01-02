/**
 * Who may use the chat, the groups and the images: a player who answered "yes" to being 13 or older (SQL 55, supabase/hotfix/55-chat-age.sql).
 * "No" is kept too, and closes them for the account: the player cannot change it, only an admin lifts it (chatAgeAdmin.ts).
 * The app is meant for 13 and over (the policy), but the rest of it asks nothing here: the game, the friends and their requests, blocking, reporting a player, the support.
 *
 * Every route of the chat, its images, the groups and the challenge cards asks ageRefusal right after the session, before anything
 * is read or written. No birth date is asked for or kept: only the answer and its time.
 * Closed for the age: the player also leaves every group (SQL 56), and nobody can write to them or add them, with the same refusal as for
 * any other reason. One that has not answered yet stays where they are.
 * An admin withdraws it from an account that turns out to be younger (chatAgeAdmin.ts), and it cannot be confirmed again until that is lifted.
 *
 * Before SQL 55 nobody is asked and the chat works as before: so the file runs before this code is published. Any other failure of
 * the database refuses.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { isNotThereYet } from './chatSwitches.js';

export const CHAT_AGE_ACTIONS: ReadonlySet<string> = new Set(['chat-age-confirm', 'chat-age-deny']);
export const AGE_MSG = {
  required: 'الشات والمجموعات، والصور والرسائل الصوتية إن كانت متاحة، لمن عمره 13 سنة أو أكثر. افتح الشات وأجب عن سؤال العمر مرة واحدة، وحدّث التطبيق إن لم يظهر لك السؤال',
  denied: 'الشات والمجموعات والصور والرسائل الصوتية غير متاحة لحسابك. بقية التطبيق تعمل كالمعتاد',
  withdrawn: 'الشات والمجموعات والصور والرسائل الصوتية متوقفة في هذا الحساب. بقية التطبيق تعمل كالمعتاد',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  hidden: 'المحادثات غير متاحة حالياً',
  auth: 'سجّل الدخول من جديد',
  badRequest: 'طلب غير صالح',
} as const;

/** denied: the player's own "no". withdrawn: by an admin. */
export type AgeState = 'confirmed' | 'required' | 'denied' | 'withdrawn';
export const isClosed = (state: AgeState | undefined): state is 'denied' | 'withdrawn' => state === 'denied' || state === 'withdrawn';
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
  const { data, error } = await supabaseAdmin.from('chat_age_confirmations').select('player_id, confirmed_at, withdrawn_at, withdrawn_by').in('player_id', asked);
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  if (error) return new Map(players.map((id) => [id, 'confirmed']));
  const rows = new Map((data || []).map((r: any) => [Number(r.player_id), r]));
  if (known.size > KNOWN_MAX) known.clear();
  for (const id of asked) {
    const row = rows.get(id);
    const state = row?.withdrawn_at ? (row.withdrawn_by == null ? 'denied' : 'withdrawn') : row?.confirmed_at ? 'confirmed' : 'required';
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

export const REFUSALS = {
  required: { code: 'AGE_REQUIRED', error: AGE_MSG.required },
  denied: { code: 'AGE_DENIED', error: AGE_MSG.denied },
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
