/**
 * Settings -> "بلاغاتي": reports submitted by the current player along with
 * review status and any official reply written by Administration.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flag, Hash, Loader2, MessageSquareReply, RefreshCw } from 'lucide-react';
import {
  atUsername,
  fetchMyReports,
  REPORT_REASON_OPTIONS,
  type MyReportItem,
} from '../../lib/playerBlocks';

export const MY_REPORTS_EMPTY_TEXT = 'لم تقم بإرسال أي بلاغات';

const REASON_LABELS: Record<string, string> = Object.fromEntries(
  REPORT_REASON_OPTIONS.map((o) => [o.value, o.label])
);

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  new: {
    label: 'قيد المراجعة',
    cls: 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-900/40 dark:text-amber-300',
  },
  reviewed: {
    label: 'تمت المراجعة',
    cls: 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-900/40 dark:text-emerald-300',
  },
  dismissed: {
    label: 'تم الإغلاق',
    cls: 'bg-[#f5f5f4] text-[#57534e] dark:bg-zinc-800 dark:text-zinc-300',
  },
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function MyReportsList({
  reports,
  loading,
  error,
  onRefresh,
}: {
  reports: ReadonlyArray<MyReportItem>;
  loading: boolean;
  error: string | null;
  onRefresh?: () => void;
}) {
  if (loading && reports.length === 0) {
    return (
      <div
        data-my-reports-loading
        className="py-10 flex items-center justify-center bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-[#78716c]"
      >
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div data-my-reports-list className="space-y-3">
      <div className="bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-[10px] bg-[#ffedd5] dark:bg-amber-900/40 text-[#9a3412] dark:text-amber-300 flex items-center justify-center shrink-0">
            <Flag className="w-[18px] h-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100 truncate">سجل بلاغاتي</p>
            <p className="text-xs text-[#78716c] dark:text-zinc-400 truncate">متابعة حالة البلاغات وردود الإدارة</p>
          </div>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="تحديث البلاغات"
            data-my-reports-refresh
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {error && (
        <div
          data-my-reports-error
          className="p-3 rounded-2xl bg-[#fee2e2]/70 dark:bg-rose-950/30 border-[0.5px] border-[#fecaca] dark:border-rose-700/40 text-xs font-medium text-[#b91c1c] dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {reports.length === 0 ? (
        <div
          data-my-reports-empty
          className="py-10 px-4 text-center bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800"
        >
          <span className="w-11 h-11 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#a8a29e] flex items-center justify-center mx-auto mb-2.5">
            <Flag className="w-5 h-5" />
          </span>
          <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100">{MY_REPORTS_EMPTY_TEXT}</p>
          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1 max-w-xs mx-auto leading-relaxed">
            عند إبلاغك عن أي لاعب ستظهر هنا تفاصيل البلاغ ورد الإدارة فور مراجعته.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {reports.map((r) => {
            const statusInfo = STATUS_BADGE[r.status] || STATUS_BADGE.new;
            const reportedLabel = r.reported
              ? atUsername(r.reported.username) || r.reported.name || 'لاعب'
              : 'حساب محذوف';
            return (
              <div
                key={r.id}
                data-my-report-card={r.id}
                className="bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {r.reportNumber != null && (
                      <span
                        data-my-report-number={r.reportNumber}
                        className="inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-lg bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-200 font-mono tabular-nums shrink-0"
                        dir="ltr"
                      >
                        <Hash className="w-3 h-3" />
                        {r.reportNumber}
                      </span>
                    )}
                    <span className="text-[13px] font-bold text-[#1c1917] dark:text-zinc-100 truncate">
                      {REASON_LABELS[r.reason] || r.reason}
                    </span>
                  </div>
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-lg font-bold shrink-0 ${statusInfo.cls}`}>
                    {statusInfo.label}
                  </span>
                </div>

                <div className="text-xs text-[#78716c] dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
                  <span>بلاغ بحق:</span>
                  <span className="font-bold text-[#1c1917] dark:text-zinc-100" dir="ltr">
                    {reportedLabel}
                  </span>
                  {r.reported?.name && r.reported?.username && (
                    <span className="text-[#78716c] dark:text-zinc-400">({r.reported.name})</span>
                  )}
                </div>

                {r.note && (
                  <div className="text-xs text-[#57534e] dark:text-zinc-300 bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#efeae0] dark:border-zinc-800 rounded-xl p-2.5 break-words">
                    <span className="block text-[10px] font-bold text-[#78716c] dark:text-zinc-400 mb-0.5">تفاصيل البلاغ:</span>
                    {r.note}
                  </div>
                )}

                {r.adminReply ? (
                  <div
                    data-my-report-reply={r.id}
                    className="rounded-xl bg-[#ecfdf5] dark:bg-emerald-950/35 border-[0.5px] border-[#a7f3d0] dark:border-emerald-700/40 p-3 space-y-1"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#065f46] dark:text-emerald-300">
                      <MessageSquareReply className="w-3.5 h-3.5" />
                      <span>رد الإدارة</span>
                    </div>
                    <p className="text-xs text-[#064e3b] dark:text-emerald-100 leading-relaxed break-words">
                      {r.adminReply}
                    </p>
                    {r.adminRepliedAt && (
                      <div className="text-[10px] text-[#047857]/75 dark:text-emerald-300/70">
                        {formatDate(r.adminRepliedAt)}
                      </div>
                    )}
                  </div>
                ) : r.status === 'new' ? (
                  <div
                    data-my-report-pending={r.id}
                    className="rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#efeae0] dark:border-zinc-800 px-3 py-2 flex items-center gap-2 text-[11px] text-[#78716c] dark:text-zinc-400"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#b45309] dark:text-amber-400 shrink-0" />
                    <span>بلاغك قيد المراجعة من قبل الإدارة، وسيظهر الرد هنا فور الانتهاء.</span>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#efeae0] dark:border-zinc-800 px-3 py-2 flex items-center gap-2 text-[11px] text-[#57534e] dark:text-zinc-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#065f46] dark:text-emerald-400 shrink-0" />
                    <span>تمت مراجعة البلاغ وإغلاقه من قبل الإدارة.</span>
                  </div>
                )}

                <div className="text-[10px] text-[#a8a29e] dark:text-zinc-500">
                  تاريخ الإرسال: {formatDate(r.createdAt)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MyReportsPage() {
  const [reports, setReports] = useState<MyReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const items = await fetchMyReports();
    if (items === null) {
      setError('تعذر تحميل بلاغاتك حالياً، حاول مرة أخرى');
    } else {
      setReports(items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <MyReportsList
      reports={reports}
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    />
  );
}
