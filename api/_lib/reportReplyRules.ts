/**
 * The admins' replies to reports: the fixed texts and the checks. The only copy, used by the
 * server and by the dashboard. Pure functions, no database, no imports.
 * The ids are also in the CHECK constraints of supabase/hotfix/23-report-replies.sql.
 */
export const ADMIN_REPLY_MAX = 500;

export type ReportKind = 'player' | 'question';
export type ClosedStatus = 'reviewed' | 'dismissed';

export interface ReplyTemplate {
  id: string;
  label: string;
  text: string;
  /** The status proposed with it; the admin can choose the other. */
  status: ClosedStatus;
}

export const REPLY_TEMPLATES: Record<ReportKind, ReadonlyArray<ReplyTemplate>> = {
  question: [
    { id: 'fixed', label: 'تم التصحيح', status: 'reviewed', text: 'شكراً لك، راجعنا السؤال ووجدنا الخطأ الذي أشرت إليه وقمنا بتصحيحه. نقدّر مساهمتك.' },
    { id: 'no_error', label: 'لا يوجد خطأ', status: 'dismissed', text: 'شكراً لك، راجعنا السؤال بعناية ولم نجد فيه خطأً. نقدّر حرصك وأهلاً بأي ملاحظة أخرى.' },
    { id: 'in_review', label: 'قيد المراجعة', status: 'reviewed', text: 'شكراً لملاحظتك، سنراجع السؤال ونعدّله إن لزم.' },
  ],
  player: [
    { id: 'reviewed', label: 'وُجدت مخالفة', status: 'reviewed', text: 'شكراً لك، راجعنا بلاغك واتخذنا الإجراء المناسب.' },
    { id: 'no_action', label: 'لم توجد مخالفة', status: 'dismissed', text: 'شكراً لك، راجعنا بلاغك ولم نجد ما يستدعي إجراءً حالياً.' },
  ],
};

/** Plain text: no control or text-direction characters (line breaks stay), no repeated spaces. */
export function cleanAdminReply(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/(?!\n)[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s || null;
}

export type ParsedReply =
  | { ok: true; text: string; template: string | null; status: ClosedStatus }
  | { ok: false; message: string };

/** True when the request is a reply (and not only a change of status). */
export const isReplyRequest = (body: any): boolean =>
  ['replyTemplate', 'replyText', 'adminReply'].some((k) => body?.[k] !== undefined && body?.[k] !== null);

/**
 * Checks { status, replyTemplate?, replyText? }. The text wins, and the template is kept only when its
 * text was not changed.
 */
export function parseReply(kind: ReportKind, body: any): ParsedReply {
  const no = (message: string): ParsedReply => ({ ok: false, message });
  const status = body?.status;
  if (status !== 'reviewed' && status !== 'dismissed') return no('اختر حالة البلاغ');
  // 'adminReply' is what an old dashboard sent: refused, never dropped silently.
  if (body.adminReply != null) return no('حدّث الصفحة ثم أرسل الرد من جديد');
  const template = body.replyTemplate == null ? null : REPLY_TEMPLATES[kind].find((t) => t.id === body.replyTemplate);
  if (template === undefined) return no('قالب الرد غير معروف');
  const text = body.replyText == null ? template?.text ?? null : cleanAdminReply(body.replyText);
  if (!text) return no('اكتب الرد أو اختر قالباً');
  if (Array.from(text).length > ADMIN_REPLY_MAX) return no(`رد الإدارة يجب ألا يزيد على ${ADMIN_REPLY_MAX} حرفاً`);
  return { ok: true, text, template: template && template.text === text ? template.id : null, status };
}

/** The notification of a reply opens "بلاغاتي". Without a saved place the app knows it from the title (notificationRouting.ts). */
export const REPORT_REPLY_TITLE = 'رد الإدارة على بلاغك';
export const MY_REPORTS_URL = '/settings?page=myReports';
export const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One report, on its own screen. The app looks for it among the player's own reports only. */
export const myReportUrl = (id: unknown): string => (REPORT_ID.test(String(id ?? '')) ? `/settings/my-reports/${id}` : MY_REPORTS_URL);
