/**
 * Admin dashboard, "البلاغات": reports players sent about other players.
 * Server: api/admin.ts action 'reports' (GET list + new count, POST
 * {reportId, status, replyTemplate?}; the reply is one of the fixed templates).
 * Blocking the reported player uses the existing users action (toggle-block), for admins who
 * can manage users; the server checks again.
 * Loads once when the tab opens and on "تحديث" (no effect depends on the data it sets).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Ban, Check, Flag, Hash, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';
import ChatWarnings from './ChatWarnings';
import ReportReplyBox, { type ReplyPayload } from './ReportReplyBox';

export interface AdminReportPlayer {
  id: number;
  name: string;
  username: string;
  isBlocked?: boolean;
}

export interface AdminReport {
  id: string;
  reportNumber?: number;
  reason: string;
  note: string | null;
  status: 'new' | 'reviewed' | 'dismissed';
  createdAt: string;
  reviewedAt: string | null;
  adminReply?: string | null;
  adminRepliedAt?: string | null;
  reporter: AdminReportPlayer | null;
  reported: AdminReportPlayer | null;
  /** The report is about one chat message: the server's copy of it. body null: deleted, 6 months after the review. */
  message?: { body: string | null; sentAt: string | null };
}

export const REPORT_REASON_LABELS: Record<string, string> = {
  offensive_name: 'اسم مسيء',
  offensive_behavior: 'سلوك مسيء',
  cheating: 'غش',
  other: 'أخرى',
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  new: 'جديد',
  reviewed: 'تمت المراجعة',
  dismissed: 'تم التجاهل',
};

const STATUS_CLASS: Record<string, string> = {
  new: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300',
  reviewed: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
  dismissed: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300/75',
};

const at = (u?: string | null) => {
  const s = String(u || '').trim().replace(/^@+/, '');
  return s ? `@${s}` : '';
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function ReportCard({
  report,
  reportNumber,
  canManageUsers,
  canHandle = true,
  busy,
  onStatus,
  onBlock,
  onReply,
}: {
  report: AdminReport;
  reportNumber?: number;
  canManageUsers: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  busy: boolean;
  onStatus: (r: AdminReport, status: 'reviewed' | 'dismissed') => void;
  onBlock: (r: AdminReport) => void;
  onReply?: (r: AdminReport, reply: ReplyPayload) => void;
}) {
  const reporter = report.reporter ? at(report.reporter.username) || report.reporter.name : 'حساب محذوف';
  const reported = report.reported ? at(report.reported.username) || report.reported.name : 'حساب محذوف';
  const displayNumber = reportNumber ?? report.reportNumber;

  return (
    <div
      data-report-card={report.id}
      className="bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-[13px] text-[#1c1917] dark:text-regalGold-100 min-w-0">
          <span className="w-7 h-7 rounded-[8px] bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 flex items-center justify-center shrink-0">
            <Flag className="w-3.5 h-3.5" />
          </span>
          {displayNumber != null && (
            <span
              data-report-number={displayNumber}
              className="inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 font-mono tabular-nums shrink-0"
              dir="ltr"
            >
              <Hash className="w-3 h-3" />
              {displayNumber}
            </span>
          )}
          <span className="truncate">{REPORT_REASON_LABELS[report.reason] || report.reason}</span>
        </div>
        <span data-report-status={report.status} className={`text-[10px] px-2 py-0.5 rounded-lg font-bold shrink-0 ${STATUS_CLASS[report.status] || STATUS_CLASS.dismissed}`}>
          {REPORT_STATUS_LABELS[report.status] || report.status}
        </span>
      </div>
      {report.message && (
        <div data-reported-message className="rounded-xl p-2.5 border-r-2 border-[#b91c1c] bg-[#fee2e2]/40 dark:bg-rose-500/10 text-xs">
          <div className="mb-1 flex flex-wrap justify-between gap-1 text-[10px] font-bold text-[#78716c] dark:text-regalGold-300/75">
            <span>الرسالة المبلَّغ عنها</span>
            {report.message.sentAt && <span>{formatTime(report.message.sentAt)}</span>}
          </div>
          {report.message.body === null
            ? <p className="text-[#78716c] dark:text-regalGold-300/75">حُذفت نسخة الرسالة بعد انتهاء مدة حفظها</p>
            : <p dir="auto" className="text-[#1c1917] dark:text-regalGold-100 whitespace-pre-wrap break-words">{report.message.body}</p>}
        </div>
      )}
      {report.note && (
        <p className="text-xs text-[#57534e] dark:text-regalGold-200 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 rounded-xl p-2.5 break-words">
          {report.note}
        </p>
      )}
      <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 flex flex-wrap items-center gap-1" dir="rtl">
        <span className="text-[#1c1917] dark:text-regalGold-100 font-medium" dir="ltr">{reporter}</span>
        <span>أبلغ عن</span>
        <span className="text-[#1c1917] dark:text-regalGold-100 font-medium" dir="ltr">{reported}</span>
        {report.reported?.isBlocked && (
          <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fee2e2] text-[#b91c1c] font-bold">محظور</span>
        )}
      </div>
      <div className="text-[11px] text-[#a8a29e]">{formatTime(report.createdAt)}</div>

      {canHandle && <div data-report-reply-section className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <ReportReplyBox
          kind="player"
          reportId={report.id}
          savedReply={report.adminReply}
          repliedAt={report.adminRepliedAt ? formatTime(report.adminRepliedAt) : ''}
          reportStatus={report.status}
          busy={busy}
          onSend={(reply) => onReply?.(report, reply)}
        />
      </div>}

      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        {canHandle && report.status === 'new' && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStatus(report, 'reviewed')}
              data-report-action="reviewed"
              className="px-3 py-1.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>تمت المراجعة</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStatus(report, 'dismissed')}
              data-report-action="dismissed"
              className="px-3 py-1.5 rounded-xl bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>تجاهل</span>
            </button>
          </>
        )}
        {canManageUsers && report.reported && !report.reported.isBlocked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onBlock(report)}
            data-report-action="block"
            className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#fecaca] bg-[#fee2e2]/50 text-[#b91c1c] hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>حظر اللاعب</span>
          </button>
        )}
        {busy && <Loader2 className="w-4 h-4 animate-spin text-[#78716c]" />}
      </div>
    </div>
  );
}

export default function ReportsPanel({
  token,
  canManageUsers,
  canHandle = true,
  askConfirm,
  onNewCount,
}: {
  token: string;
  canManageUsers: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  /** The dashboard's own confirmation dialog (never the browser's confirm). */
  askConfirm: (title: string, message: string, onYes: () => void) => void;
  onNewCount?: (n: number) => void;
}) {
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'new' | 'reviewed' | 'dismissed'>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=reports', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحميل البلاغات');
      setReports(Array.isArray(data.reports) ? data.reports : []);
      onNewCount?.(Number(data.newCount) || 0);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل البلاغات');
    } finally {
      setLoading(false);
    }
    // token only: onNewCount is a setter from the dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onFocus = (e: Event) => {
      const detail = (e as CustomEvent<ActivityNavigationTarget>)?.detail;
      if (detail?.tab === 'reports') {
        setStatusFilter('ALL');
        setSearchQuery('');
      }
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, []);

  /** Changes the status, with a reply or without. */
  const update = async (r: AdminReport, reply: ReplyPayload) => {
    setBusyId(r.id);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reportId: r.id, ...reply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحديث البلاغ');
      setReports((prev) => {
        const next = prev.map((x) =>
          x.id === r.id
            ? {
                ...x,
                status: reply.status,
                reviewedAt: data.reviewedAt ?? new Date().toISOString(),
                ...(data.adminReply ? { adminReply: data.adminReply, adminRepliedAt: data.adminRepliedAt ?? null } : {}),
              }
            : x
        );
        onNewCount?.(next.filter((x) => x.status === 'new').length);
        return next;
      });
    } catch (e: any) {
      setError(e?.message || 'تعذر تحديث البلاغ');
    } finally {
      setBusyId(null);
    }
  };

  const setStatus = (r: AdminReport, status: 'reviewed' | 'dismissed') => update(r, { status });

  const block = (r: AdminReport) => {
    const target = r.reported;
    if (!target) return;
    askConfirm('حظر اللاعب', `حظر ${at(target.username) || target.name} ومنعه من تسجيل الدخول؟`, async () => {
      setBusyId(r.id);
      setError(null);
      try {
        const res = await fetch('/api/admin?action=users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ subAction: 'toggle-block', id: target.id, isBlocked: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || 'تعذر حظر اللاعب');
        setReports((prev) => prev.map((x) => (x.reported?.id === target.id ? { ...x, reported: { ...x.reported!, isBlocked: true } } : x)));
      } catch (e: any) {
        setError(e?.message || 'تعذر حظر اللاعب');
      } finally {
        setBusyId(null);
      }
    });
  };

  const numberedReports = useMemo(
    () =>
      reports.map((r, idx) => ({
        ...r,
        reportNumber: r.reportNumber ?? Math.max(1, reports.length - idx),
      })),
    [reports]
  );

  const filteredReports = useMemo(() => {
    const raw = searchQuery.trim();
    const numericClean = raw.replace(/^#/, '').trim();
    const isNumericSearch = /^\d+$/.test(numericClean);
    const q = raw.toLowerCase();

    return numberedReports.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!raw) return true;
      if (isNumericSearch && String(r.reportNumber) === numericClean) return true;
      const hay = [
        String(r.reportNumber),
        `#${r.reportNumber}`,
        r.id,
        REPORT_REASON_LABELS[r.reason] || r.reason,
        r.note || '',
        r.adminReply || '',
        r.reporter?.name || '',
        r.reporter?.username || '',
        r.reported?.name || '',
        r.reported?.username || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [numberedReports, searchQuery, statusFilter]);

  return (
    <div className="space-y-3.5" data-reports-panel>
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 flex items-center justify-center shrink-0">
              <Flag className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">البلاغات</h3>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">بلاغات اللاعبين عن لاعبين آخرين</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث"
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Search box + status filter */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#78716c]" />
            <input
              type="text"
              data-reports-search
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم البلاغ (مثال: 12) أو اسم اللاعب أو التفاصيل..."
              className="w-full pr-9 pl-8 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs sm:text-sm font-medium text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78716c] hover:text-[#1c1917] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'ALL', label: 'الكل' },
                { id: 'new', label: 'جديد' },
                { id: 'reviewed', label: 'تمت المراجعة' },
                { id: 'dismissed', label: 'تم التجاهل' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
                    : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <ChatWarnings token={token} />

      {error && (
        <div data-reports-error className="p-3 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && reports.length === 0 ? (
        <div data-reports-loading className="py-12 flex items-center justify-center text-[#78716c] bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : reports.length === 0 && !error ? (
        <div data-reports-empty className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
          <Flag className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">لا توجد بلاغات</p>
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
          <Flag className="w-8 h-8 text-[#a8a29e] mx-auto" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">لا توجد بلاغات مطابقة للبحث</p>
          {(searchQuery || statusFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('ALL');
              }}
              className="px-4 py-1.5 rounded-xl bg-[#064e3b] text-white text-xs font-bold cursor-pointer"
            >
              عرض كل البلاغات
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filteredReports.map((r) => (
            <ReportCard
              key={r.id}
              report={r}
              reportNumber={r.reportNumber}
              canManageUsers={canManageUsers}
              canHandle={canHandle}
              busy={busyId === r.id}
              onStatus={setStatus}
              onBlock={block}
              onReply={update}
            />
          ))}
        </div>
      )}
    </div>
  );
}
