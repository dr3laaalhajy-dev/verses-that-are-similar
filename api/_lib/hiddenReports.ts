/**
 * Reports the founder hid from everybody else in the administration, for the privacy of who was reported. Nothing is deleted:
 * the founder still reads and answers a hidden report, and may show it again. Part of /api/admin, for its three kinds:
 *   POST ?action=reports | question-reports | groups   { op: 'report-hide', reportId, hidden }     the founder alone
 *
 * For any other admin, whatever the permissions, a hidden report does not exist: api/admin.ts answers 404 to every request that names
 * one (its text, its image, a reply), and the lists, the numbers and the statistics leave it out.
 * Kept as ids in a row of system_settings, inside the JSON column, so no database change is needed.
 * When the row cannot be read the reports are not shown at all: a failure must not show what was hidden.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { must } from './support.js';

/** Rows 1 to 16 and 18 are taken by other features, and 17 is left for the voice messages (chatSwitches.ts). */
export const HIDDEN_REPORTS_ROW_ID = 19;
export const HIDDEN_REPORTS_MSG = {
  founderOnly: 'إخفاء البلاغات متاح للمؤسس فقط',
  noReport: 'البلاغ غير موجود',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;
export const REPORT_KINDS = {
  reports: { table: 'player_reports', target: 'report', name: 'بلاغاً' },
  'question-reports': { table: 'question_reports', target: 'question_report', name: 'بلاغاً عن سؤال' },
  groups: { table: 'group_reports', target: 'group_report', name: 'بلاغاً من بلاغات المجموعات' },
} as const;
export type ReportAction = keyof typeof REPORT_KINDS;
export type HiddenReports = ReadonlySet<string>;
export const NONE_HIDDEN: HiddenReports = new Set();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TRIES = 5;
/** The database reads an id in any case. */
export const reportKey = (id: unknown): string => String(id ?? '').trim().toLowerCase();
export const isHidden = (hidden: HiddenReports, id: unknown): boolean => hidden.has(reportKey(id));

const readRow = () => must<any>(supabaseAdmin.from('system_settings').select('*').eq('id', HIDDEN_REPORTS_ROW_ID).maybeSingle());
const idsOf = (row: any): string[] => {
  const ids = (row?.version_control ?? row?.versionControl)?.hiddenReports;
  return Array.isArray(ids) ? ids.map(reportKey) : [];
};
/** Throws when it was not read. */
export const readHiddenReports = async (): Promise<HiddenReports> => new Set(idsOf(await readRow()));

/** What this admin must not see: nothing is hidden from the founder. */
export const hiddenFrom = async (admin: { role?: string | null }): Promise<HiddenReports> => (admin.role === 'FOUNDER' ? NONE_HIDDEN : readHiddenReports());

/** How many of the open reports of a table are hidden, to take them off a number. */
export async function countHiddenOpen(table: string, hidden: HiddenReports): Promise<number> {
  const ids = [...hidden];
  let open = 0;
  for (let i = 0; i < ids.length; i += 100) {
    open += ((await must<any[]>(supabaseAdmin.from(table).select('id').eq('status', 'new').in('id', ids.slice(i, i + 100)))) || []).length;
  }
  return open;
}

/** Two changes at the same time must both stay: each one is saved only over the row it read. */
async function change(id: string, hide: boolean): Promise<void> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow();
    const ids = new Set(idsOf(row));
    if (ids.has(id) === hide) return;
    if (hide) ids.add(id); else ids.delete(id);
    const value = { hiddenReports: [...ids] };
    const updated_at = new Date(Math.max(Date.now(), (Date.parse(row?.updated_at) || 0) + 1)).toISOString();
    const save = (columns: object) => {
      if (!row) return supabaseAdmin.from('system_settings').insert({ id: HIDDEN_REPORTS_ROW_ID, updated_at, ...columns }).select('id');
      const over = supabaseAdmin.from('system_settings').update({ updated_at, ...columns }).eq('id', HIDDEN_REPORTS_ROW_ID);
      return (row.updated_at ? over.eq('updated_at', row.updated_at) : over).select('id');
    };
    let { data, error } = await save({ version_control: value, versionControl: value });
    // A database with only one of the two columns
    if (error && error.code !== '23505') ({ data, error } = await save({ version_control: value }));
    if (error && error.code !== '23505') ({ data, error } = await save({ versionControl: value }));
    if (error && error.code !== '23505') throw new Error(String(error.code || 'hidden reports'));
    if (!error && data?.length) return;
  }
  throw new Error('hidden reports: busy');
}

export async function handleReportHide(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin, action: ReportAction) {
  if (admin.role !== 'FOUNDER') return res.status(403).json({ message: HIDDEN_REPORTS_MSG.founderOnly });
  const id = reportKey(req.body?.reportId);
  const hide = req.body?.hidden;
  if (!UUID.test(id) || typeof hide !== 'boolean') return res.status(400).json({ message: 'طلب غير صالح' });
  const { table, target, name } = REPORT_KINDS[action];
  try {
    if (!await must<any>(supabaseAdmin.from(table).select('id').eq('id', id).maybeSingle())) return res.status(404).json({ message: HIDDEN_REPORTS_MSG.noReport });
    await change(id, hide);
  } catch (e: any) {
    console.error(`[reports] a report was not hidden or shown (${String(e?.message).slice(0, 24)})`);
    return res.status(503).json({ message: HIDDEN_REPORTS_MSG.failed });
  }
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: hide ? 'hide_report' : 'show_report',
    summary: hide ? `أخفى ${formatActorPhrase(admin)} ${name} عن المشرفين` : `أظهر ${formatActorPhrase(admin)} ${name} للمشرفين`,
    targetType: target, targetId: id,
  });
  return res.status(200).json({ success: true, hidden: hide });
}
