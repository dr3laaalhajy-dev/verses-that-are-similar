/**
 * The image or the recording of a report "a child in danger" outlives the account it is about (SQL: supabase/hotfix/62-child-evidence.sql):
 *   closed as a true violation, or still open when the account goes: until a year after the report, then the daily deletion takes it
 *   closed as not true, and every other reason: it goes with the account, as before
 * The database keeps it, in the same moment the account is deleted. Of the account only its number and its username at the report are left.
 *
 * Part of /api/admin?action=reports, for the founder alone, whatever the permissions of the others:
 *   GET  view=kept-file &reportId                          the file. Each opening is logged
 *   POST op: 'kept-decide' { reportId, status }            reviewed: it stays to the end of its year. dismissed: it goes tonight
 * The list comes with the reports. The log names the report, never the account: the log is kept longer than the year.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { NOT_ALLOWED } from './adminPermissions.js';
import { B2Error } from './b2Storage.js';
import { evidenceBytes, mediaOf, type Media } from './chatImageEvidence.js';
import { VOICE_MIME } from './chatVoiceFile.js';
import { isNotThereYet } from './chatSwitches.js';
import { must } from './support.js';

const TABLE = 'chat_child_evidence';
const LIST_MAX = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const KEPT_MSG = {
  badRequest: 'طلب غير صالح',
  gone: 'لم يعد هذا الدليل محفوظاً',
  closed: 'أُغلق هذا البلاغ من قبل',
  unavailable: 'تعذر فتح الدليل الآن. حاول بعد قليل',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  founderReviews: 'حُذف حساب صاحبه، ودليله محفوظ عند المؤسس. يراجعه المؤسس وحده من "أدلة محفوظة بعد حذف الحساب" في البلاغات.',
} as const;

/** A year after the report, as in the SQL. */
export function evidenceUntil(reportedAt: string): string {
  const d = new Date(reportedAt);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString();
}
const yearAgo = (now = Date.now()) => { const d = new Date(now); d.setUTCFullYear(d.getUTCFullYear() - 1); return d.toISOString(); };

export interface KeptEvidence { reportId: string; kind: 'chat' | 'group'; accountId: number; username: string; messageAt: string | null; reportedAt: string; decision: 'new' | 'reviewed'; media: Media; until: string }

/** For the founder. Throws when it was not read; before SQL 62 there are none. */
export async function keptEvidence(): Promise<KeptEvidence[]> {
  const { data, error } = await supabaseAdmin.from(TABLE).select('*').eq('account_deleted', true).gt('reported_at', yearAgo()).order('reported_at', { ascending: false }).limit(LIST_MAX);
  if (error && isNotThereYet(error.code)) return [];
  if (error) throw new Error(String(error.code || 'db'));
  if (!data?.length) return [];
  const files = await must<any[]>(supabaseAdmin.from('chat_images').select('*').eq('kind', 'evidence').in('report_id', data.map((r: any) => r.report_id))) || [];
  return data.flatMap((r: any): KeptEvidence[] => {
    const file = files.find((f) => f.report_id === r.report_id && f.report_kind === r.report_kind && !f.dropped);
    return file ? [{
      reportId: r.report_id, kind: r.report_kind, accountId: Number(r.account_id), username: r.username ?? '', messageAt: r.message_at ?? null, reportedAt: r.reported_at,
      decision: r.decision, media: mediaOf(file), until: evidenceUntil(r.reported_at),
    }] : [];
  // The open ones wait for an answer
  }).sort((a, b) => Number(b.decision === 'new') - Number(a.decision === 'new'));
}

/** Is SQL 62 there? What the admins are told about the evidence depends on it. */
export async function keepsChildEvidence(): Promise<boolean> {
  const { error } = await supabaseAdmin.from(TABLE).select('report_id').limit(1);
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  return !error;
}

/** The account of this report was deleted, and its evidence waits for the founder. */
export async function waitsForFounder(reportId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from(TABLE).select('report_id').eq('report_id', reportId).eq('account_deleted', true).maybeSingle();
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  return !error && Boolean(data);
}

/** WebM begins with its own mark; the other kind the server takes is MP4. */
const voiceMime = (bytes: Buffer) => VOICE_MIME[bytes.subarray(0, 4).toString('hex') === '1a45dfa3' ? 'webm' : 'mp4'];

export async function handleKeptFile(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  const refuse = (status: number, message: string) => res.status(status).json({ message });
  res.setHeader('Cache-Control', 'private, no-store');
  if (admin.role !== 'FOUNDER') return refuse(403, NOT_ALLOWED);
  const reportId = String(req.query.reportId || '');
  if (!UUID.test(reportId)) return refuse(400, KEPT_MSG.badRequest);
  try {
    const kept = await must<any>(supabaseAdmin.from(TABLE).select('*').eq('report_id', reportId).eq('account_deleted', true).maybeSingle());
    const file = kept && Date.parse(evidenceUntil(kept.reported_at)) > Date.now()
      ? await must<any>(supabaseAdmin.from('chat_images').select('*').eq('kind', 'evidence').eq('report_kind', kept.report_kind).eq('report_id', reportId).maybeSingle()) : null;
    if (!file?.version_id || file.dropped || Number(file.sender_id) !== Number(kept.account_id)) return refuse(410, KEPT_MSG.gone);
    const bytes = await evidenceBytes(file);
    const voice = mediaOf(file) === 'voice';
    // Before it goes out
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action: voice ? 'open_kept_voice' : 'open_kept_image',
      summary: `${voice ? 'استمع' : 'فتح'} ${formatActorPhrase(admin)} ${voice ? 'إلى دليل صوتي محفوظ' : 'صورة محفوظة كدليل'} بعد حذف الحساب، من البلاغ (${reportId})`, targetType: 'kept_evidence', targetId: reportId,
    });
    res.setHeader('Content-Type', voice ? voiceMime(bytes) : 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(bytes);
  } catch (e: any) {
    if ((e instanceof B2Error && e.kind === 'missing') || isNotThereYet(e?.message)) return refuse(410, KEPT_MSG.gone);
    console.error(`[childEvidence] did not open (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 20)})`);
    return refuse(503, KEPT_MSG.unavailable);
  }
}

export async function handleKeptDecide(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  const refuse = (status: number, message: string) => res.status(status).json({ message });
  if (admin.role !== 'FOUNDER') return refuse(403, NOT_ALLOWED);
  const reportId = String(req.body?.reportId || '');
  const status = req.body?.status;
  if (!UUID.test(reportId) || (status !== 'reviewed' && status !== 'dismissed')) return refuse(400, KEPT_MSG.badRequest);
  try {
    const done = await must<string>(supabaseAdmin.rpc('chat_child_decide', { p_report: reportId, p_decision: status, p_admin: Number(admin.id) }));
    if (done === 'not_found') return refuse(410, KEPT_MSG.gone);
    if (done === 'closed') return refuse(409, KEPT_MSG.closed);
    if (done !== 'ok') return refuse(400, KEPT_MSG.badRequest);
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action: status === 'reviewed' ? 'confirm_kept_evidence' : 'drop_kept_evidence',
      summary: `أغلق ${formatActorPhrase(admin)} بلاغاً بقي بعد حذف الحساب (${reportId}): ${status === 'reviewed' ? 'مخالفة صحيحة، ويبقى الدليل حتى نهاية مدته' : 'بلاغ غير صحيح، ويُحذف الدليل'}`,
      targetType: 'kept_evidence', targetId: reportId,
    });
    return res.status(200).json({ success: true, status });
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return refuse(410, KEPT_MSG.gone);
    console.error(`[childEvidence] not decided (${String(e?.message).slice(0, 20)})`);
    return refuse(503, KEPT_MSG.failed);
  }
}

/** In the night: after the year the last trace goes too. Its file goes by itself (chat_images_take). */
export const forgetOldEvidence = (db: any, now: number): PromiseLike<{ data?: any; error: any }> => db.from(TABLE).delete().lt('reported_at', yearAgo(now));
