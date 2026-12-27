/**
 * The answer to "are you 13 or older?", and what the groups see when the chat is closed for a player (SQL 55 and 56). See chatAge.ts.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { AGE_MSG, REFUSALS } from './chatAge.js';
import { quietly, sendChanged } from './chatLive.js';
import { isNotThereYet, readChatSwitches } from './chatSwitches.js';
import { groupChannel } from './groupCommon.js';
import { forgetGroupNotifications } from './groupNotifications.js';
import { must } from './support.js';

/**
 * close() closes the account. The database takes the player out of every group in the same step (the trigger of SQL 56); here the rest
 * of those groups are told that something changed, on the channel they listen to (leaving gives each group another), and what the bell
 * of the player says of groups goes. None of this can stop the closing.
 */
export async function closing<T>(player: number, close: () => Promise<T>, closed: (result: T) => boolean): Promise<T> {
  let channels: string[] = [];
  await quietly('groups of a player', async () => {
    const places = await must<any[]>(supabaseAdmin.from('group_members').select('group_id').eq('player_id', player).eq('status', 'active')) || [];
    if (!places.length) return;
    const groups = await must<any[]>(supabaseAdmin.from('groups').select('*').in('id', places.map((p) => p.group_id)));
    channels = (groups || []).flatMap((g) => groupChannel(g) ?? []);
  });
  const result = await close();
  if (closed(result)) {
    await Promise.all([quietly('group signals', () => Promise.all(channels.map(sendChanged))), forgetGroupNotifications(player)]);
  }
  return result;
}

/**
 * POST chat-age-confirm { confirm: true }: "yes". POST chat-age-deny { deny: true }: "no". Once: the first answer stays. The player is
 * the one of the token. A "no" after a "yes" (from another device) changes nothing, and is told: confirmed.
 */
export async function handleChatAgeAction(action: string, req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!(await readChatSwitches()).chatVisible) return res.status(403).json({ code: 'CHAT_HIDDEN', error: AGE_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: AGE_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const isNo = action === 'chat-age-deny';
  if (req.body?.[isNo ? 'deny' : 'confirm'] !== true) return res.status(400).json({ error: AGE_MSG.badRequest });
  const answer = async () => supabaseAdmin.rpc(isNo ? 'chat_age_deny' : 'chat_age_confirm', { p_player: session.playerId });
  const { data, error } = isNo ? await closing(session.playerId, answer, (r) => !r.error && r.data === 'denied') : await answer();
  if (isNo && !error && data === 'denied') return res.status(200).json({ success: true });
  if (isNo && !error && data === 'confirmed') return res.status(200).json({ success: true, confirmed: true });
  // Before SQL 55 nobody is asked. A "no" that was not kept is never told as kept
  if (!isNo && (!error ? data === 'ok' : isNotThereYet(error.code))) return res.status(200).json({ success: true });
  if (!error && (data === 'withdrawn' || data === 'denied')) return res.status(403).json(REFUSALS[data as 'denied' | 'withdrawn']);
  console.error(`[chatAge] the answer was not kept (${String(error?.code || data).slice(0, 16)})`);
  return res.status(503).json({ code: 'AGE_UNAVAILABLE', error: AGE_MSG.failed });
}
