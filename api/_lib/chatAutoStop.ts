/**
 * The images and the voice messages of a player stop by themselves after reports of "a child in danger" by different players
 * (CHILD_REPORTS_TO_STOP), until those reports are reviewed. What stops them is imageStops (chatImageEvidence.ts), from the open reports.
 * Here is what SQL 58 adds: the admins are told once, it is in their log, and one press lifts it without closing the reports.
 * Nobody is told who reported, and the player is not told that anybody did.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import type { CurrentAdmin } from './adminAuth.js';
import { can, withPermissions } from './adminPermissions.js';
import { isNotThereYet } from './chatSwitches.js';
import { CHILD_REPORTS_TO_STOP, imageStops } from './chatImageEvidence.js';
import { notifyInApp } from './inAppNotification.js';
import { must, positive } from './support.js';

export const AUTO_STOP_URL = '/settings?page=admin&section=reports';
/** Without a name: the bell is seen on a phone others may hold. */
export const AUTO_STOP_NOTICE = {
  title: 'إيقاف تلقائي للصور والصوت',
  body: 'بلاغات "خطر على طفل" من أكثر من لاعب أوقفت الصور والرسائل الصوتية في أحد الحسابات حتى تُراجع. افتح البلاغات في لوحة الإدارة.',
};
export const AUTO_STOP_MSG = {
  badRequest: 'طلب غير صالح',
  noPlayer: 'اللاعب غير موجود',
  none: 'لا يوجد إيقاف تلقائي على هذا اللاعب الآن',
  needsSql: 'هذه الميزة تحتاج تشغيل 58-chat-voice-safety.sql أولاً',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;

/** Who handles such reports, in the chat or the groups. Never the player it is about: an admin plays too. */
async function whoToTell(player: number): Promise<number[]> {
  const { data, error } = await withPermissions<{ data: any; error: any }>('player_id, role, canManageUsers', (columns) => supabaseAdmin.from('admins').select(columns).is('revoked_at', null));
  if (error) throw new Error(String(error.code || 'admins'));
  const may = (data || []).filter((a: any) => (a.role === 'FOUNDER' || a.role === 'CO_FOUNDER') && ['reports', 'groups'].some((s) => can(a, s as 'reports' | 'groups', 'handle')));
  return [...new Set<number>(may.map((a: any) => Number(a.player_id)))].filter((id) => id > 0 && id !== player);
}

/** After a report of "a child in danger" was saved. Never throws: the report is there, and what it stops is stopped without this. */
export async function noteChildReport(player: number): Promise<void> {
  try {
    if (!(await must<boolean>(supabaseAdmin.rpc('chat_auto_stop', { p_player: player, p_needed: CHILD_REPORTS_TO_STOP })))) return;
    const row = await must<any>(supabaseAdmin.from('players').select('name, username').eq('id', player).maybeSingle());
    const name = row?.name || row?.username || `#${player}`;
    await logAdminActivity(supabaseAdmin, {
      actor: { name: 'النظام', role: 'SYSTEM' }, action: 'auto_stop_player_images',
      summary: `توقف تلقائياً إرسال الصور والصوت من اللاعب: ${name}، حتى تُراجع بلاغات "خطر على طفل"`,
      targetType: 'player', targetId: player, targetName: name,
    });
    const told = await Promise.all((await whoToTell(player)).map((id) => notifyInApp(id, AUTO_STOP_NOTICE, AUTO_STOP_URL)));
    if (!told.some(Boolean)) console.error('[chatImages] nobody was told of an automatic stop');
  } catch (e: any) {
    // Before SQL 58 it stops and ends as before, untold
    if (!isNotThereYet(e?.message)) console.error(`[chatImages] an automatic stop was not told (${String(e?.message).slice(0, 20)})`);
  }
}

/** POST op: 'auto-stop-lift' { playerId }: the reports stay open, and only newer ones stop the player again. */
export async function handleAutoStopLift(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  const refuse = (status: number, message: string) => res.status(status).json({ message });
  const id = positive(req.body?.playerId);
  if (!id) return refuse(400, AUTO_STOP_MSG.badRequest);
  try {
    const player = await must<any>(supabaseAdmin.from('players').select('id, name, username').eq('id', id).maybeSingle());
    if (!player) return refuse(404, AUTO_STOP_MSG.noPlayer);
    if (!(await must<boolean>(supabaseAdmin.rpc('chat_auto_stop_lift', { p_player: id, p_admin: Number(admin.id), p_needed: CHILD_REPORTS_TO_STOP })))) return refuse(409, AUTO_STOP_MSG.none);
    const name = player.name || player.username || `#${id}`;
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action: 'lift_auto_stop', summary: `رفع ${formatActorPhrase(admin)} الإيقاف التلقائي للصور والصوت عن اللاعب: ${name}. البلاغات بقيت مفتوحة`,
      targetType: 'player', targetId: id, targetName: name,
    });
    const left = (await imageStops([id])).get(id);
    return res.status(200).json({ success: true, ...(left ? { imagesStopped: left } : {}) });
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return refuse(503, AUTO_STOP_MSG.needsSql);
    console.error(`[chatImages] lifting an automatic stop failed (${String(e?.message).slice(0, 20)})`);
    return refuse(503, AUTO_STOP_MSG.failed);
  }
}
