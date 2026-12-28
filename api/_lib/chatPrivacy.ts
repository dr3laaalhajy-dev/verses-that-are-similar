/**
 * The privacy of the chat between two friends (SQL 60, docs/chat-privacy-design.md): online and last seen, "typing", and "read".
 * Part of /api/friends, always with the player's session and only about the token's own player:
 *   GET  chat-privacy                               { presence, typing, read }: true is shown
 *   POST chat-privacy-set  { setting, shown }       one of the three
 *   GET  friends-presence                           { presence }: the same as with chat-list
 *
 * Each of the three works both ways: who hides one does not see it either. Nothing of them is in the groups.
 * An answer never says why a friend has no state, and holds no exact time: chat_presence rounds it in the database.
 * A setting that cannot be read counts as hidden.
 *
 * Their switch is row 18, off at first. While it is off, or before SQL 60, no time is kept and everything is as it was.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { ageState } from './chatAge.js';
import { readPrivacyOn } from './chatSwitches.js';
import { hiddenPresenceAmong, savePlayerPresencePref } from './notificationPrefs.js';

export const PRIVACY_ACTIONS: ReadonlySet<string> = new Set(['chat-privacy', 'chat-privacy-set', 'friends-presence']);
export const PRIVACY_MSG = {
  off: 'هذا الإعداد غير متاح حالياً',
  auth: 'سجّل الدخول من جديد',
  badRequest: 'طلب غير صالح',
  failed: 'تعذر حفظ الإعداد. حاول مرة أخرى',
  notRead: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;
const SETTINGS = ['presence', 'typing', 'read'];
/** A last seen older than this is not shown, and is deleted. The same in chat_presence. */
export const PRESENCE_KEEP_DAYS = 7;

/** Only friends who may be seen are in it. seen: hours by player, 0 is less than one, whole days from 24. */
export interface Presence { online: number[]; seen: Record<string, number> }

/** Writes this player's time when it is due, and gives the states of the friends who may be seen. It never throws. */
export async function presenceOf(me: number): Promise<Presence> {
  try {
    const { data, error } = await supabaseAdmin.rpc('chat_presence', { p_player: me });
    if (error || !data || !Array.isArray(data.online)) throw new Error(String(error?.code || 'answer'));
    return { online: data.online.map(Number), seen: data.seen ?? {} };
  } catch (e: any) {
    console.warn(`[chatPrivacy] presence not read (${String(e?.message).slice(0, 20)})`);
    return { online: [], seen: {} };
  }
}

/** hide_typing is empty until the player chooses: it follows their "online" setting, as before. */
const hidesTyping = (row: any, hiddenPresence: boolean): boolean => (typeof row?.hide_typing === 'boolean' ? row.hide_typing : hiddenPresence);

/** May the two friends tell each other that they are typing? The caller knows that they are friends, and that I may use the chat. */
export async function typingAllowed(me: number, other: number): Promise<boolean> {
  try {
    const [{ data, error }, hidden, age, { data: player, error: notRead }] = await Promise.all([
      supabaseAdmin.from('chat_settings').select('player_id, hide_typing').in('player_id', [me, other]),
      hiddenPresenceAmong([me, other]),
      ageState(other),
      supabaseAdmin.from('players').select('id, scheduledDeleteAt').eq('id', other).maybeSingle(),
    ]);
    if (error || notRead || !player || player.scheduledDeleteAt || age !== 'confirmed') return false;
    return [me, other].every((id) => !hidesTyping((data || []).find((r: any) => Number(r.player_id) === id), hidden.has(id)));
  } catch {
    return false;
  }
}

async function ownSettings(me: number): Promise<{ presence: boolean; typing: boolean; read: boolean }> {
  const [{ data, error }, hidden] = await Promise.all([
    supabaseAdmin.from('chat_settings').select('hide_typing, hide_read_receipts').eq('player_id', me).maybeSingle(),
    hiddenPresenceAmong([me]),
  ]);
  if (error) throw new Error(String(error.code || 'db'));
  return { presence: !hidden.has(me), typing: !hidesTyping(data, hidden.has(me)), read: data?.hide_read_receipts !== true };
}

export async function handlePrivacyAction(action: string, req: VercelRequest, res: VercelResponse) {
  const saves = action === 'chat-privacy-set';
  if (req.method !== (saves ? 'POST' : 'GET')) return res.status(405).json({ error: 'Method not allowed' });
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: PRIVACY_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  const on = await readPrivacyOn();
  if (on === null) return res.status(503).json({ code: 'CHAT_UNAVAILABLE', error: saves ? PRIVACY_MSG.failed : PRIVACY_MSG.notRead });
  if (!on) return res.status(403).json({ code: 'CHAT_PRIVACY_OFF', error: PRIVACY_MSG.off });

  if (action === 'friends-presence') return res.status(200).json({ presence: await presenceOf(me) });
  try {
    if (saves) {
      const { setting, shown } = req.body ?? {};
      if (!SETTINGS.includes(setting) || typeof shown !== 'boolean') return res.status(400).json({ error: PRIVACY_MSG.badRequest });
      const { data, error } = await supabaseAdmin.rpc('chat_privacy_set', { p_player: me, p_setting: setting, p_shown: shown });
      if (error || data !== 'ok') throw new Error(String(error?.code || data));
    }
    return res.status(200).json(await ownSettings(me));
  } catch (e: any) {
    console.error(`[chatPrivacy] ${action} failed (${String(e?.message).slice(0, 20)})`);
    return res.status(503).json({ code: 'CHAT_UNAVAILABLE', error: saves ? PRIVACY_MSG.failed : PRIVACY_MSG.notRead });
  }
}

/**
 * The "online" setting as the apps from before SQL 60 send it, by themselves each time they start. With the switch on only "hide"
 * is taken from them: a device with an old copy of the setting must not show a player who hid. Showing goes by chat-privacy-set.
 */
export async function presenceFromOldApp(player: number, shown: boolean, db: any = supabaseAdmin): Promise<void> {
  const off = (await readPrivacyOn(db)) === false;
  if (shown && !off) return;
  await savePlayerPresencePref(player, shown, db);
  if (!shown && !off) await forgetPresence(player, db);
}

/** Deletes the time of a player who may not be seen any more. It never throws: chat_presence does not show them in any case. */
export async function forgetPresence(player: number, db: any = supabaseAdmin): Promise<void> {
  try { await db.from('player_presence').delete().eq('player_id', player); } catch { /* the daily cleanup deletes it */ }
}

/** The daily cleanup. False: it did not run (before SQL 60 too). */
export async function purgeOldPresence(db: any = supabaseAdmin, now = Date.now()): Promise<boolean> {
  try {
    const { error } = await db.from('player_presence').delete().lt('seen_at', new Date(now - PRESENCE_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString());
    return !error;
  } catch {
    return false;
  }
}
