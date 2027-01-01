/**
 * The reported groups as the admins see them: /api/admin?action=groups (SQL 47, reports made in groupReports.ts).
 * api/admin.ts has checked the admin's token and the permission: 'view' for a GET, 'handle' for a POST.
 *   GET  view=count                    open reports. available false: SQL 47 has not run
 *   GET  view=list                     the open reports and the last closed ones, without a text of a message
 *   GET  view=report  &reportId        one report with its evidence, and the group as it is now. Each opening is logged
 *   GET  view=image | voice &reportId  the reported image or voice message, from the copy of the report (chatImageAdmin.ts). Logged too
 *   POST op: close | suspend, and for the founder: delete
 *   POST op: report-hide { reportId, hidden }     the founder alone: nobody else sees the report (hiddenReports.ts, from api/admin.ts)
 *   POST op: images-stop { playerId, stopped }    no new images from this player, in the chat and in every group
 *   POST op: image-delete | voice-delete { reportId }   the original of what was reported, for the whole group (chatImageAdmin.ts)
 *   POST op: age-withdraw { playerId, withdrawn } the player turns out to be younger than 13 (chatAgeAdmin.ts)
 *
 * Only what was reported: a group without a report does not exist here, and the only messages are the copies that
 * came with the report. Stopping a player is the users action (toggle-block), with its own permission.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { NOT_ALLOWED } from './adminPermissions.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import type { CurrentAdmin } from './adminAuth.js';
import { readContent, shownVoice } from './chatContent.js';
import { chatKeyReady } from './chatCrypto.js';
import { isNotThereYet } from './chatSwitches.js';
import { must, positive } from './support.js';
import { asLeader, callGroup, channelOf, signalGroup } from './groupCommon.js';
import { openGroup } from './groupMessages.js';
import { ageLock, handleAgeWithdraw, type AgeLock } from './chatAgeAdmin.js';
import { ageStates } from './chatAge.js';
import { KEPT_MSG, evidenceUntil, keepsChildEvidence, waitsForFounder } from './childEvidence.js';
import { handleAutoStopLift, noteBeforeConfirming } from './chatAutoStop.js';
import { deleteIfReleased, getPendingDeletionPlayerIds, reportDeadlines, type ReportDeadline } from './scheduledDeletion.js';
import { handleImageDelete, handleImagesStop, handleReportImage, imagesGone } from './chatImageAdmin.js';
import { NONE_HIDDEN, isHidden, type HiddenReports } from './hiddenReports.js';
import { imageStops, type ImageStop } from './chatImageEvidence.js';
import { notifySuspended } from './groupNotifications.js';
import { notifyReporterOfReply, replyPatch } from './reportReplies.js';
import { handledNow, reportHandlers } from './reportHandlers.js';
import { parseReply } from './reportReplyRules.js';

const OPEN_MAX = 200;
const CLOSED_MAX = 100;
const EVENTS_MAX = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GROUP_ADMIN_MSG = {
  needsSql: 'بلاغات المجموعات تحتاج تشغيل ملف 47-groups-safety.sql أولاً',
  badRequest: 'طلب غير صالح',
  noReport: 'البلاغ غير موجود',
  noGroup: 'المجموعة غير موجودة، أو حُذفت',
  closed: 'أُغلق هذا البلاغ من قبل',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;

const refuse = (res: VercelResponse, status: number, message: string, code?: string) => res.status(status).json({ message, ...(code ? { code } : {}) });

export async function handleAdminGroups(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin, hidden: HiddenReports) {
  /** Left out for this admin. The founder has them all, marked. */
  const without = admin.role === 'FOUNDER' ? NONE_HIDDEN : hidden;
  if (req.method !== 'GET' && req.method !== 'POST') return refuse(res, 405, 'Method not allowed');
  res.setHeader('Cache-Control', 'no-store');
  const what = String((req.method === 'GET' ? req.query.view : req.body?.op) || '');
  try {
    if (req.method === 'GET') {
      if (what === 'count') return await count(res, without);
      if (what === 'list') return await list(admin, res, hidden, without);
      if (what === 'report') return await openReport(admin, req.query.reportId, res, hidden, without);
      if (what === 'image' || what === 'voice') return await handleReportImage(req, res, admin, 'group', what);
      return refuse(res, 400, GROUP_ADMIN_MSG.badRequest);
    }
    if (what === 'images-stop') return await handleImagesStop(req, res, admin);
    if (what === 'auto-stop-lift') return await handleAutoStopLift(req, res, admin);
    if (what === 'image-delete' || what === 'voice-delete') return await handleImageDelete(req, res, admin, 'group', what === 'voice-delete' ? 'voice' : 'image');
    if (what === 'age-withdraw') return await handleAgeWithdraw(req, res, admin);
    if (what === 'close') return await close(admin, req.body, res);
    if (what === 'suspend') return await suspend(admin, req.body, res);
    if (what === 'delete') return admin.role === 'FOUNDER' ? await remove(admin, req.body, res) : refuse(res, 403, NOT_ALLOWED);
    return refuse(res, 400, GROUP_ADMIN_MSG.badRequest);
  } catch (e: any) {
    if (isNotThereYet(e?.message) || isNotThereYet(e?.code)) {
      return what === 'count' ? res.status(200).json({ available: false, open: 0 }) : refuse(res, 503, GROUP_ADMIN_MSG.needsSql, 'GROUPS_NEED_SQL');
    }
    console.error(`[groups] admin ${what} failed: ${e?.message}`);
    return refuse(res, 503, GROUP_ADMIN_MSG.failed);
  }
}

const reports = () => supabaseAdmin.from('group_reports').select('*');

async function count(res: VercelResponse, without: HiddenReports) {
  const open = await must<any[]>(supabaseAdmin.from('group_reports').select('id').eq('status', 'new').limit(OPEN_MAX + without.size));
  return res.status(200).json({ available: true, open: Math.min(OPEN_MAX, (open || []).filter((r) => !isHidden(without, r.id)).length) });
}

async function playersById(ids: unknown[]): Promise<Map<number, any>> {
  const wanted = [...new Set(ids.map(Number).filter((id) => id > 0))];
  if (!wanted.length) return new Map();
  const rows = await must<any[]>(supabaseAdmin.from('players').select('id, name, username, isBlocked').in('id', wanted));
  return new Map((rows || []).map((p) => [Number(p.id), { id: Number(p.id), name: p.name ?? '', username: p.username ?? '', isBlocked: Boolean(p.isBlocked) }]));
}

/** erased: more than 72 hours after it was deleted. */
const stateOf = (group: any): 'active' | 'suspended' | 'deleted' | 'erased' =>
  (!group ? 'erased' : group.deleted_at ? 'deleted' : group.suspended_at ? 'suspended' : 'active');

/** The reports are read without this too. */
const deadlinesOf = (rows: any[]): Promise<Map<string, ReportDeadline>> => reportDeadlines(supabaseAdmin, rows.filter((r) => r.status === 'new').map((r) => r.reported_id))
  .catch(() => { console.error('[groups] the accounts that are leaving were not read'); return new Map(); });

/** What is told about the evidence of a child in danger. Before SQL 62 it goes with the account. */
const keepsChild = (): Promise<boolean> => keepsChildEvidence().catch(() => { console.error('[groups] how the evidence is kept was not read'); return false; });

const shown = (r: any, players: Map<number, any>, group: any, hidden: HiddenReports, deadlines: Map<string, ReportDeadline>, keeps: boolean) => ({
  ...(keeps && r.reason === 'child_danger' && r.status === 'new' && r.reported_id != null ? { evidenceUntil: evidenceUntil(r.created_at) } : {}),
  ...(isHidden(hidden, r.id) ? { hidden: true } : {}),
  ...(deadlines.has(String(r.id)) ? { deletion: deadlines.get(String(r.id)) } : {}),
  id: String(r.id), reportNumber: Number(r.report_number), kind: r.kind, reason: r.reason, note: r.note ?? null, status: r.status,
  createdAt: r.created_at, reviewedAt: r.reviewed_at ?? null, adminReply: r.admin_reply ?? null, adminRepliedAt: r.replied_at ?? null,
  reporter: players.get(Number(r.reporter_id)) ?? null, reported: players.get(Number(r.reported_id)) ?? null, leader: players.get(Number(r.leader_id)) ?? null,
  // Its name, description and shape as they were when it was reported
  group: { groupId: Number(r.group_id), name: r.group_name, description: r.group_description, icon: r.group_icon, color: r.group_color, state: stateOf(group) },
});

async function list(admin: CurrentAdmin, res: VercelResponse, hidden: HiddenReports, without: HiddenReports) {
  const seen = (rows: any[] | null, max: number) => (rows || []).filter((r) => !isHidden(without, r.id)).slice(0, max);
  const [allOpen, allClosed] = await Promise.all([
    must<any[]>(reports().eq('status', 'new').order('created_at', { ascending: false }).limit(OPEN_MAX + without.size)),
    must<any[]>(reports().neq('status', 'new').order('reviewed_at', { ascending: false }).limit(CLOSED_MAX + without.size)),
  ]);
  const [open, closed] = [seen(allOpen, OPEN_MAX), seen(allClosed, CLOSED_MAX)];
  if (open.length >= OPEN_MAX) {
    // "A child in danger", or the report of an account that is leaving, is never too old for the list while it is open
    const leaving = [...await getPendingDeletionPlayerIds(supabaseAdmin)];
    const more = await Promise.all([must<any[]>(reports().eq('status', 'new').eq('reason', 'child_danger').limit(OPEN_MAX)),
      leaving.length ? must<any[]>(reports().eq('status', 'new').in('reported_id', leaving).limit(OPEN_MAX)) : []]);
    const urgent = [...new Map(more.flatMap((m) => m || []).map((r) => [r.id, r])).values()];
    open.push(...seen(urgent, urgent.length).filter((r) => !open.some((x) => x.id === r.id)));
  }
  const rows = [...open, ...closed];
  const ids = [...new Set(rows.map((r) => Number(r.group_id)))];
  const [players, groups, deadlines, keeps] = await Promise.all([
    playersById(rows.flatMap((r) => [r.reporter_id, r.reported_id, r.leader_id])),
    ids.length ? must<any[]>(supabaseAdmin.from('groups').select('id, suspended_at, deleted_at').in('id', ids)) : [],
    deadlinesOf(rows),
    keepsChild(),
  ]);
  const handlers = await reportHandlers(admin, rows);
  const byId = new Map((groups || []).map((g) => [Number(g.id), g]));
  return res.status(200).json({ openCount: open.length, reports: rows.map((r) => ({ ...shown(r, players, byId.get(Number(r.group_id)), hidden, deadlines, keeps), ...handlers(r) })) });
}

const reportById = (id: unknown): Promise<any | null> =>
  (typeof id === 'string' && UUID.test(id) ? must<any>(reports().eq('id', id).maybeSingle()) : Promise.resolve(null));

/** A report is still read when this is not. */
const stopOf = async (id: number): Promise<ImageStop | undefined> => {
  try { return (await imageStops([id])).get(id); } catch { console.error('[groups] the stopped images were not read'); return undefined; }
};

/** The same: the buttons are there without it. */
const ageLockOf = async (id: number): Promise<AgeLock | undefined> => {
  try { return ageLock((await ageStates([id])).get(id)); } catch { console.error('[groups] the age of a player was not read'); return undefined; }
};
const isImageGone = async (id: string): Promise<boolean> => {
  try { return (await imagesGone([id])).has(id); } catch { console.error('[groups] the reported image was not looked for'); return false; }
};

async function openReport(admin: CurrentAdmin, id: unknown, res: VercelResponse, hidden: HiddenReports, without: HiddenReports) {
  const report = await reportById(id);
  if (!report) return refuse(res, 404, GROUP_ADMIN_MSG.noReport);
  const groupId = Number(report.group_id);
  const [group, evidence, ofGroup] = await Promise.all([
    must<any>(supabaseAdmin.from('groups').select('*').eq('id', groupId).maybeSingle()),
    must<any[]>(supabaseAdmin.from('group_report_messages').select('*').eq('report_id', report.id).order('seq', { ascending: true })),
    must<any[]>(supabaseAdmin.from('group_reports').select('id, status').eq('group_id', groupId)),
  ]);
  const others = ofGroup.filter((r) => !isHidden(without, r.id));
  const [seats, events, warnings] = group ? await Promise.all([
    must<any[]>(supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('status', 'active')),
    must<any[]>(supabaseAdmin.from('group_events').select('*').eq('group_id', groupId).order('id', { ascending: false }).limit(EVENTS_MAX)),
    must<any[]>(supabaseAdmin.from('group_word_warnings').select('sender_id').eq('group_id', groupId)),
  ]) : [[], [], []];
  const players = await playersById([
    report.reporter_id, report.reported_id, report.leader_id, ...evidence.map((m) => m.sender_id), ...seats.map((m) => m.player_id), ...events.flatMap((e) => [e.actor_id, e.target_id]),
  ]);
  const ready = chatKeyReady();
  let fileId: string | undefined;
  const messages = evidence.map((m) => {
    const text = ready ? openGroup(m.body, groupId, Number(m.sender_id)) : null;
    const content = text === null ? null : readContent(text);
    if (m.is_reported === true) fileId = (content?.image ?? content?.voice)?.id;
    return {
      seq: Number(m.seq), sentAt: m.sent_at, sender: players.get(Number(m.sender_id)) ?? null, reported: m.is_reported === true, wasDeleted: m.was_deleted === true,
      body: content?.text ?? null,
      // Only the reported one can be opened. Around it: the word alone
      ...(m.is_reported === true && content?.image ? { image: { width: content.image.width, height: content.image.height } } : {}), ...(m.is_reported === true && content ? shownVoice(content) : {}),
    };
  });
  // Before the texts go out: an opening that is not in the log does not happen quietly
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: 'open_group_report', summary: `فتح ${formatActorPhrase(admin)} بلاغ المجموعات رقم ${report.report_number}`,
    targetType: 'group_report', targetId: String(report.id), targetName: report.group_name,
  });
  const RANK: Record<string, number> = { leader: 0, admin: 1, member: 2 };
  const out = shown(report, players, group, hidden, ...await Promise.all([deadlinesOf([report]), keepsChild()]));
  const [stop, young, gone] = await Promise.all([
    out.reported && fileId ? stopOf(out.reported.id) : undefined, out.reported ? ageLockOf(out.reported.id) : undefined, fileId ? isImageGone(fileId) : false,
  ]);
  return res.status(200).json({
    report: stop || young ? { ...out, reported: { ...out.reported, ...(stop ? { imagesStopped: stop } : {}), ...(young ? { ageWithdrawn: young } : {}) } } : out,
    // removed: its file is in the group no more, and only the copy of the report is left
    ...(report.reason === 'child_danger' && report.reported_id == null && await waitsForFounder(String(report.id)) ? { keptForFounder: true } : {}),
    messages: gone ? messages.map((m) => ({ ...m, ...(m.image ? { image: { ...m.image, removed: true } } : {}), ...(m.voice ? { voice: { ...m.voice, removed: true } } : {}) })) : messages,
    reports: { open: others.filter((r) => r.status === 'new').length, total: others.length },
    now: group ? {
      name: group.name, description: group.description, icon: group.icon, color: group.color, createdAt: group.created_at, suspendedAt: group.suspended_at ?? null,
      members: seats.sort((a, b) => RANK[a.role] - RANK[b.role] || Number(b.co_leader === true) - Number(a.co_leader === true)).flatMap((m) => {
        const player = players.get(Number(m.player_id));
        return player ? [{ player, role: asLeader(m).role, warnings: warnings.filter((w) => Number(w.sender_id) === player.id).length }] : [];
      }),
      events: events.map((e) => ({ kind: e.kind, at: e.created_at, actor: players.get(Number(e.actor_id)) ?? null, target: players.get(Number(e.target_id)) ?? null })),
    } : null,
  });
}

/** Closes the report and sends the reporter the reply, with the rules of the reports of players. */
async function close(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const reply = parseReply('player', body);
  if (reply.ok === false) return refuse(res, 400, reply.message);
  const report = await reportById(body?.reportId);
  if (!report) return refuse(res, 404, GROUP_ADMIN_MSG.noReport);
  // The founder answers it where the evidence is
  if (report.reason === 'child_danger' && report.reported_id == null && await waitsForFounder(String(report.id))) return refuse(res, 409, KEPT_MSG.founderReviews);
  if (report.status === 'new') await noteBeforeConfirming(report, reply.status);
  const now = new Date().toISOString();
  const done = await must<any>(supabaseAdmin.from('group_reports')
    .update({ status: reply.status, reviewed_at: now, reviewed_by: Number(admin.id), ...replyPatch(reply, admin.id, now) })
    .eq('id', report.id).eq('status', 'new').select('id').maybeSingle());
  if (!done) return refuse(res, 409, GROUP_ADMIN_MSG.closed);
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: 'close_group_report', summary: `رد ${formatActorPhrase(admin)} على بلاغ المجموعات رقم ${report.report_number} وأغلقه: "${reply.text.slice(0, 80)}"`,
    targetType: 'group_report', targetId: String(report.id), targetName: report.group_name, details: { adminReply: reply.text },
  });
  if (report.reporter_id) await notifyReporterOfReply({ reporterId: report.reporter_id, reportId: report.id, replyText: reply.text, db: supabaseAdmin });
  if (report.reported_id) await deleteIfReleased(supabaseAdmin, Number(report.reported_id));
  const stop = report.reported_id ? await stopOf(Number(report.reported_id)) : undefined;
  return res.status(200).json({ id: String(report.id), status: reply.status, reviewedAt: now, adminReply: reply.text, adminRepliedAt: now, ...handledNow(admin, true), ...(stop ? { imagesStopped: stop } : {}) });
}

const nameOf = async (groupId: number): Promise<string> => (await must<any>(supabaseAdmin.from('groups').select('name').eq('id', groupId).maybeSingle()))?.name ?? '';

async function suspend(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const groupId = positive(body?.groupId);
  if (!groupId || typeof body.suspended !== 'boolean') return refuse(res, 400, GROUP_ADMIN_MSG.badRequest);
  const result = await callGroup('group_admin_suspend', { p_group: groupId, p_admin: Number(admin.id), p_suspended: body.suspended });
  if (result?.status === 'not_found') return refuse(res, 404, GROUP_ADMIN_MSG.noGroup);
  if (result?.status !== 'ok') throw new Error('group_admin_suspend');
  if (result.changed) {
    const name = await nameOf(groupId);
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action: body.suspended ? 'suspend_group' : 'resume_group',
      summary: body.suspended ? `أوقف ${formatActorPhrase(admin)} المجموعة: ${name}` : `رفع ${formatActorPhrase(admin)} الإيقاف عن المجموعة: ${name}`,
      targetType: 'group', targetId: String(groupId), targetName: name,
    });
    await Promise.all([signalGroup(groupId), body.suspended ? notifySuspended(groupId) : null]);
  }
  return res.status(200).json({ success: true, suspended: body.suspended });
}

/** Gone for its members at once, and erased after 72 hours, like a group its leader deleted. The reports and their copies stay. */
async function remove(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const groupId = positive(body?.groupId);
  if (!groupId) return refuse(res, 400, GROUP_ADMIN_MSG.badRequest);
  const [name, before] = await Promise.all([nameOf(groupId), channelOf(groupId)]);
  const result = await callGroup('group_admin_delete', { p_group: groupId });
  if (result?.status === 'not_found') return refuse(res, 404, GROUP_ADMIN_MSG.noGroup);
  if (result?.status !== 'ok') throw new Error('group_admin_delete');
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: 'delete_group', summary: `حذف ${formatActorPhrase(admin)} المجموعة: ${name}`, targetType: 'group', targetId: String(groupId), targetName: name,
  });
  await signalGroup(groupId, before);
  return res.status(200).json({ success: true });
}
