/**
 * Withdrawing the confirmation of an account that turns out to be younger than 13, and opening an account again (SQL 55). Part of
 * /api/admin?action=reports and ?action=groups, whose permissions api/admin.ts has checked: 'handle' of the reports of either.
 *   POST op: 'age-withdraw' { playerId | username, withdrawn, reason? }
 * With a reason it comes from the page of the player, where it is the button that stops the whole chat (PlayerChatStop.tsx).
 * Withdrawn: the chat, the groups and the images stop for the player at once, who also leaves every group (SQL 56); their messages stay. Lifted, whether an admin
 * closed it or the player's own "no" did: the player is asked again,
 * and is not back in the groups by itself.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { ageState, forgetAge, isClosed, type AgeState } from './chatAge.js';
import { closing } from './chatAgeAnswer.js';
import { reasonInLog, sentStopReason, STOP_REASON_MSG } from './chatStopReason.js';
import { forgetPresence } from './chatPrivacy.js';
import { isNotThereYet } from './chatSwitches.js';
import { escapeLikePattern } from './playerSecurity.js';
import { must, positive } from './support.js';

export const AGE_ADMIN_MSG = {
  badRequest: 'طلب غير صالح',
  noPlayer: 'لا يوجد لاعب بهذا الاسم. اكتب اسم المستخدم كاملاً كما يظهر في ملفه',
  needsSql: 'سحب تأكيد العمر يحتاج تشغيل ملف 55-chat-age.sql أولاً',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;
const WITHDRAWN_MAX = 200;
/** Who closed it: an admin, or the player's own "no". */
export type AgeLock = 'admin' | 'player';
export const ageLock = (state: AgeState | undefined): AgeLock | undefined => (isClosed(state) ? (state === 'denied' ? 'player' : 'admin') : undefined);
const refuse = (res: VercelResponse, status: number, message: string) => res.status(status).json({ message });

async function findPlayer(body: any): Promise<any | null> {
  const wanted = () => supabaseAdmin.from('players').select('id, name, username');
  if (body.playerId !== undefined) {
    const id = positive(body.playerId);
    return id && id < 2 ** 31 ? must<any>(wanted().eq('id', id).maybeSingle()) : null;
  }
  const name = body.username.trim().replace(/^@/, '');
  if (!name) return null;
  const found = await must<any[]>(wanted().ilike('username', escapeLikePattern(name)).limit(2));
  return found?.length === 1 ? found[0] : null;
}

export async function handleAgeWithdraw(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  const { playerId, username, withdrawn } = req.body ?? {};
  // One of the two, never both
  if (typeof withdrawn !== 'boolean' || (playerId === undefined) === (typeof username !== 'string')) return refuse(res, 400, AGE_ADMIN_MSG.badRequest);
  const reason = sentStopReason(req.body);
  if (reason === null) return refuse(res, 400, STOP_REASON_MSG);
  try {
    const player = await findPlayer(req.body);
    if (!player) return refuse(res, 404, AGE_ADMIN_MSG.noPlayer);
    const id = Number(player.id);
    // For the words of the log
    forgetAge(id);
    const own = !withdrawn && await ageState(id) === 'denied';
    const change = () => must<any>(supabaseAdmin.rpc('chat_age_withdraw', { p_player: id, p_admin: Number(admin.id), p_withdrawn: withdrawn }));
    const done = withdrawn ? await closing(id, change, (r) => r === 'changed') : await change();
    if (done === 'not_found') return refuse(res, 404, AGE_ADMIN_MSG.noPlayer);
    if (done !== 'changed' && done !== 'same') throw new Error('chat_age_withdraw');
    forgetAge(id);
    if (withdrawn) await forgetPresence(id);
    const name = player.name || player.username || `#${id}`;
    if (done === 'changed') {
      const why = reasonInLog(reason);
      const words = reason
        ? withdrawn ? `أوقف ${formatActorPhrase(admin)} الشات كله عن اللاعب: ${name}` : `أعاد ${formatActorPhrase(admin)} الشات إلى اللاعب: ${name}`
        : withdrawn ? `سحب ${formatActorPhrase(admin)} تأكيد العمر من اللاعب: ${name}` : `رفع ${formatActorPhrase(admin)} ${own ? 'قفل جواب "لا" عن العمر' : 'سحب تأكيد العمر'} عن اللاعب: ${name}`;
      await logAdminActivity(supabaseAdmin, {
        actor: admin, action: withdrawn ? 'withdraw_chat_age' : 'restore_chat_age',
        summary: words + why.words, targetType: 'player', targetId: id, targetName: name, details: why.details,
      });
    }
    return res.status(200).json({ success: true, withdrawn, changed: done === 'changed', player: { id, name: player.name ?? '', username: player.username ?? '' } });
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return refuse(res, 503, AGE_ADMIN_MSG.needsSql);
    console.error(`[chatAge] withdrawing failed (${String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, AGE_ADMIN_MSG.failed);
  }
}

/** The accounts that are closed, the last first: by an admin, then by the players' own "no", each up to WITHDRAWN_MAX. Before SQL 55: nobody. */
export async function withdrawnPlayers(): Promise<{ id: number; name: string; username: string; ageWithdrawn: AgeLock }[]> {
  const closed = () => supabaseAdmin.from('chat_age_confirmations').select('player_id, withdrawn_at').not('withdrawn_at', 'is', null);
  const last = async (rows: any, by: AgeLock) => {
    const { data, error } = await rows.order('withdrawn_at', { ascending: false }).limit(WITHDRAWN_MAX);
    if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
    return (data || []).map((r: any) => ({ id: Number(r.player_id), by }));
  };
  const all: { id: number; by: AgeLock }[] = (await Promise.all([last(closed().not('withdrawn_by', 'is', null), 'admin'), last(closed().is('withdrawn_by', null), 'player')])).flat();
  if (all.length === 0) return [];
  const players = await must<any[]>(supabaseAdmin.from('players').select('id, name, username').in('id', all.map((p) => p.id))) || [];
  return all.flatMap(({ id, by }) => players.filter((p) => Number(p.id) === id).map((p) => ({ id, name: p.name ?? '', username: p.username ?? '', ageWithdrawn: by })));
}
