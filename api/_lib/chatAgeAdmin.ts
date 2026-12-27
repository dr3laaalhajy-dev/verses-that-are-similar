/**
 * Withdrawing the confirmation of an account that turns out to be younger than 13, and lifting that (SQL 55). Part of
 * /api/admin?action=reports and ?action=groups, whose permissions api/admin.ts has checked: 'handle' of the reports of either.
 *   POST op: 'age-withdraw' { playerId | username, withdrawn }
 * Withdrawn: the chat, the groups and the images stop for the player at once, and their messages stay. Lifted: the player is asked again.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { forgetAge } from './chatAge.js';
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
  try {
    const player = await findPlayer(req.body);
    if (!player) return refuse(res, 404, AGE_ADMIN_MSG.noPlayer);
    const id = Number(player.id);
    const done = await must<any>(supabaseAdmin.rpc('chat_age_withdraw', { p_player: id, p_admin: Number(admin.id), p_withdrawn: withdrawn }));
    if (done === 'not_found') return refuse(res, 404, AGE_ADMIN_MSG.noPlayer);
    if (done !== 'changed' && done !== 'same') throw new Error('chat_age_withdraw');
    forgetAge(id);
    const name = player.name || player.username || `#${id}`;
    if (done === 'changed') {
      await logAdminActivity(supabaseAdmin, {
        actor: admin, action: withdrawn ? 'withdraw_chat_age' : 'restore_chat_age',
        summary: withdrawn ? `سحب ${formatActorPhrase(admin)} تأكيد العمر من اللاعب: ${name}` : `رفع ${formatActorPhrase(admin)} سحب تأكيد العمر عن اللاعب: ${name}`,
        targetType: 'player', targetId: id, targetName: name,
      });
    }
    return res.status(200).json({ success: true, withdrawn, player: { id, name: player.name ?? '', username: player.username ?? '' } });
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return refuse(res, 503, AGE_ADMIN_MSG.needsSql);
    console.error(`[chatAge] withdrawing failed (${String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, AGE_ADMIN_MSG.failed);
  }
}

/** Those whose confirmation is withdrawn, the last first. Before SQL 55: nobody. */
export async function withdrawnPlayers(): Promise<{ id: number; name: string; username: string }[]> {
  const { data, error } = await supabaseAdmin.from('chat_age_confirmations').select('player_id, withdrawn_at').not('withdrawn_at', 'is', null)
    .order('withdrawn_at', { ascending: false }).limit(WITHDRAWN_MAX);
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  const ids = (data || []).map((r: any) => Number(r.player_id));
  if (ids.length === 0) return [];
  const players = await must<any[]>(supabaseAdmin.from('players').select('id, name, username').in('id', ids)) || [];
  return ids.flatMap((id) => players.filter((p) => Number(p.id) === id).map((p) => ({ id, name: p.name ?? '', username: p.username ?? '' })));
}
