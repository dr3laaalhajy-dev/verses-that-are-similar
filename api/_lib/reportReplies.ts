import { supabaseAdmin } from './supabaseAdmin.js';
import { signalNotifications } from './notificationSignal.js';

const REPORT_REPLIES_FALLBACK_ROW_ID = 6;
const MAX_FALLBACK_REPLIES = 400;

export interface ReportReplyFallbackEntry {
  reply: string;
  repliedAt: string;
}

/** The columns of SQL 23 for a reply. A new reply is unread again. */
export function replyPatch(reply: { text: string; template: string | null }, adminId: unknown, nowIso: string) {
  return {
    admin_reply: reply.text,
    reply_template: reply.template,
    replied_at: nowIso,
    replied_by: Number(adminId),
    reply_seen_at: null,
  };
}

/** The table is not there yet (its SQL file was not run). */
export function isMissingTableError(err: any): boolean {
  return ['42P01', 'PGRST205'].includes(String(err?.code || ''));
}

export function isReportReplyColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('admin_reply') ||
    msg.includes('admin_replied_at') ||
    msg.includes('report_number') ||
    msg.includes('column') ||
    msg.includes('schema cache')
  );
}

export async function readFallbackReportReplies(
  db: any = supabaseAdmin
): Promise<Record<string, ReportReplyFallbackEntry>> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', REPORT_REPLIES_FALLBACK_ROW_ID)
      .maybeSingle();
    if (error || !data) return {};
    const map =
      data?.version_control?.reportReplies ??
      data?.versionControl?.reportReplies;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
    return map as Record<string, ReportReplyFallbackEntry>;
  } catch {
    return {};
  }
}

export async function writeFallbackReportReply(
  reportId: string,
  entry: ReportReplyFallbackEntry,
  db: any = supabaseAdmin
): Promise<void> {
  const existing = await readFallbackReportReplies(db);
  const next: Record<string, ReportReplyFallbackEntry> = {
    ...existing,
    [reportId]: entry,
  };

  // Bound stored map size while retaining newest entries.
  const entries = Object.entries(next);
  if (entries.length > MAX_FALLBACK_REPLIES) {
    entries.sort((a, b) => String(b[1]?.repliedAt || '').localeCompare(String(a[1]?.repliedAt || '')));
    for (const [k] of entries.slice(MAX_FALLBACK_REPLIES)) {
      delete next[k];
    }
  }

  await saveFallbackReplies(next, db);
}

/** With a deleted report goes its reply. */
export async function removeFallbackReportReply(reportId: string, db: any = supabaseAdmin): Promise<void> {
  const { [reportId]: gone, ...rest } = await readFallbackReportReplies(db);
  if (gone) await saveFallbackReplies(rest, db);
}

async function saveFallbackReplies(next: Record<string, ReportReplyFallbackEntry>, db: any): Promise<void> {
  const payload = { reportReplies: next };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: REPORT_REPLIES_FALLBACK_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isReportReplyColumnError(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: REPORT_REPLIES_FALLBACK_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ));
  }

  if (error) {
    console.warn(`[reportReplies] fallback write warning (${String(error.code || 'err')})`);
  }
}

export async function notifyReporterOfReply(params: {
  reporterId: unknown;
  reportNumber?: number | null;
  replyText: string;
  db?: any;
}): Promise<void> {
  const pid = Number(params.reporterId);
  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  const replyText = String(params.replyText || '').trim();
  if (!replyText) return;

  const db = params.db || supabaseAdmin;
  const numPart = params.reportNumber != null ? ` #${params.reportNumber}` : '';
  const title = `رد الإدارة على بلاغك${numPart}`;
  const body = replyText.length > 220 ? `${replyText.slice(0, 217)}...` : replyText;
  const receiverId = String(pid);

  try {
    let savedRow: any = null;
    const { data, error } = await db
      .from('notifications')
      .insert({
        title,
        body,
        receiver_id: receiverId,
        is_read: false,
        target_url: '/settings?page=myReports',
        sender_role: 'FOUNDER',
        sender_name: 'الإدارة',
      })
      .select()
      .maybeSingle();

    if (error && isReportReplyColumnError(error)) {
      const retry = await db
        .from('notifications')
        .insert({
          title,
          body,
          receiver_id: receiverId,
          is_read: false,
        })
        .select()
        .maybeSingle();
      if (!retry.error) savedRow = retry.data;
    } else if (!error) {
      savedRow = data;
    }

    if (savedRow) await signalNotifications([receiverId], db);
  } catch {
    // Notification delivery must never fail the admin's report action.
  }
}
