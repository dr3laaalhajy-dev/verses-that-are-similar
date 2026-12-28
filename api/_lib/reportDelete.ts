/**
 * Deleting a report for good: the founder alone, whatever permissions another admin was given. Part of /api/admin, for its three kinds:
 *   POST ?action=reports | question-reports | groups   { op: 'report-delete', reportId }
 *
 * A report may hold something personal that broke no rule, and the other admins should not see it. With the report go its note, the
 * reply, and the copy of what was reported: the texts (in the same row, or by the foreign key of SQL 47) and the image.
 * What is in the chat or the group itself is not touched. The log says that a report was deleted, and nothing of what was in it.
 *
 * The report goes first: without it nobody can open its image any more (chatImageAdmin.ts). A file that B2 did not delete now keeps
 * its row, and goes with the daily cleanup, which takes every copy that has no report (chat_images_take, SQL 52).
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { B2Error, EVIDENCE_PREFIX, deleteFile } from './b2Storage.js';
import { isNotThereYet } from './chatSwitches.js';
import { removeFallbackReportReply } from './reportReplies.js';
import { must } from './support.js';

export const REPORT_DELETE_MSG = {
  founderOnly: 'حذف البلاغات متاح للمؤسس فقط',
  noReport: 'البلاغ غير موجود، أو حُذف من قبل',
  failed: 'تعذر حذف البلاغ، حاول مرة أخرى',
} as const;
export type ReportKind = 'player' | 'question' | 'group';
const KINDS = {
  player: { table: 'player_reports', action: 'delete_report', name: 'بلاغاً', image: 'chat' },
  question: { table: 'question_reports', action: 'delete_question_report', name: 'بلاغاً عن سؤال', image: null },
  group: { table: 'group_reports', action: 'delete_group_report', name: 'بلاغاً من بلاغات المجموعات', image: 'group' },
} as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The copy of the reported image. false: something is left for the daily cleanup. */
async function deleteCopies(kind: 'chat' | 'group', reportId: string): Promise<boolean> {
  try {
    const copies = await must<any[]>(supabaseAdmin.from('chat_images').select('id, version_id').eq('kind', 'evidence').eq('report_kind', kind).eq('report_id', reportId));
    for (const copy of copies || []) {
      if (copy.version_id) await deleteFile(EVIDENCE_PREFIX + copy.id, copy.version_id);
      await must(supabaseAdmin.from('chat_images').delete().eq('id', copy.id));
    }
    return true;
  } catch (e: any) {
    // Before SQL 52 no report has an image
    if (isNotThereYet(e?.message)) return true;
    console.error(`[reports] the image of a deleted report waits for the cleanup (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
    return false;
  }
}

export async function handleReportDelete(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin, kind: ReportKind) {
  if (admin.role !== 'FOUNDER') return res.status(403).json({ message: REPORT_DELETE_MSG.founderOnly });
  const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId.trim() : '';
  if (!UUID.test(reportId)) return res.status(400).json({ message: 'طلب غير صالح' });
  const { table, action, name, image } = KINDS[kind];
  try {
    const gone = await must<any[]>(supabaseAdmin.from(table).delete().eq('id', reportId).select('id'));
    if (!gone?.length) return res.status(404).json({ message: REPORT_DELETE_MSG.noReport });
  } catch (e: any) {
    console.error(`[reports] a report was not deleted (${String(e?.message).slice(0, 16)})`);
    return res.status(503).json({ message: REPORT_DELETE_MSG.failed });
  }
  const [clean] = await Promise.all([
    image ? deleteCopies(image, reportId) : true,
    kind === 'player' ? removeFallbackReportReply(reportId, supabaseAdmin) : undefined,
  ]);
  await logAdminActivity(supabaseAdmin, { actor: admin, action, summary: `حذف ${formatActorPhrase(admin)} ${name} نهائياً` });
  return res.status(200).json({ success: true, deleted: true, ...(clean ? {} : { fileLeft: true }) });
}
