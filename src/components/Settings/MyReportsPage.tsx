/**
 * Settings -> "بلاغاتي": the reports this player sent, about players,
 * questions and groups. A short card for each; a press opens the report on its own screen, as a line of time:
 * sent, reviewed, answered. Opening a report marks its reply as read.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, ChevronLeft, Clock, FileWarning, Flag, Hash, Loader2, MessageSquareReply, RefreshCw, Send, X } from 'lucide-react';
import {
  IMAGE_REASON_OPTIONS, VOICE_REASON_OPTIONS,
  atUsername,
  fetchMyReports,
  markReportSeen,
  REPORT_REASON_OPTIONS,
  type MyReportItem,
} from '../../lib/playerBlocks';
import { QUESTION_REPORT_REASON_LABELS, isQuranQuestion, quranDisplay } from '../../lib/questionReports';

export const MY_REPORTS_EMPTY_TEXT = 'لم تقم بإرسال أي بلاغات';

const REASON_LABELS: Record<string, string> = Object.fromEntries(
  [...REPORT_REASON_OPTIONS, ...IMAGE_REASON_OPTIONS, ...VOICE_REASON_OPTIONS].map((o) => [o.value, o.label])
);

type TypeFilter = 'ALL' | 'question' | 'player' | 'group';
const TYPE_FILTERS: ReadonlyArray<{ id: TypeFilter; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'question', label: 'الأسئلة' },
  { id: 'player', label: 'اللاعبون' },
  { id: 'group', label: 'المجموعات' },
];
const typeOf = (r: MyReportItem) => r.type ?? 'player';
const ABOUT = { message: 'رسالة من:', member: 'بلاغ بحق:', group: '' } as const;
const isQuestionReport = (r: MyReportItem) => r.type === 'question';

function reasonLabel(r: MyReportItem): string {
  const labels: Record<string, string> = isQuestionReport(r) ? QUESTION_REPORT_REASON_LABELS : REASON_LABELS;
  return labels[r.reason] || r.reason;
}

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
    label: 'رُفض',
    cls: 'bg-[#f5f5f4] text-[#57534e] dark:bg-zinc-800 dark:text-zinc-300',
  },
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

/** What the report is about: the question, the player, or the group. */
function ReportAbout({ report: r, short = false }: { report: MyReportItem; short?: boolean }) {
  if (isQuestionReport(r)) {
    const isQuran = Boolean(r.question?.text && isQuranQuestion(r.question.source, r.question.id));
    return (
      <p
        dir="rtl"
        data-my-report-question
        className={`${isQuran ? 'quran-text text-lg leading-loose' : 'text-sm leading-relaxed'} text-[#1c1917] dark:text-zinc-100 ${short ? 'line-clamp-1' : ''} break-words`}
      >
        {isQuran ? quranDisplay(r.question!.text) : r.question?.text || `سؤال رقم ${r.question?.id || ''}`}
      </p>
    );
  }
  if (r.type === 'group' && r.about === 'group') {
    return <p className="text-xs text-[#78716c] dark:text-zinc-400 break-words">المجموعة: <span className="font-bold text-[#1c1917] dark:text-zinc-100">{r.groupName}</span></p>;
  }
  return (
    <div className="text-xs text-[#78716c] dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
      <span>{r.type === 'group' ? ABOUT[r.about ?? 'group'] : r.aboutMessage ? 'رسالة من:' : 'بلاغ بحق:'}</span>
      <span className="font-bold text-[#1c1917] dark:text-zinc-100" dir="ltr">
        {r.reported ? atUsername(r.reported.username) || r.reported.name || 'لاعب' : 'حساب محذوف'}
      </span>
      {r.reported?.name && r.reported?.username && <span className="text-[#78716c] dark:text-zinc-400">({r.reported.name})</span>}
      {r.type === 'group' && <span className="break-words">في مجموعة {r.groupName}</span>}
    </div>
  );
}

/** Its kind and its number, for who has one. */
function ReportKind({ report: r }: { report: MyReportItem }) {
  const isQuestion = isQuestionReport(r);
  return (
    <>
      <span data-my-report-type={typeOf(r)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9a3412] dark:text-amber-300 shrink-0">
        {isQuestion ? <FileWarning className="w-3.5 h-3.5" aria-hidden="true" /> : <Flag className="w-3.5 h-3.5" aria-hidden="true" />}
        {isQuestion ? 'سؤال' : r.type === 'group' ? 'مجموعة' : 'لاعب'}
      </span>
      {r.reportNumber != null && (
        <span
          data-my-report-number={r.reportNumber}
          className="inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-lg bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-200 font-mono tabular-nums shrink-0"
          dir="ltr"
        >
          <Hash className="w-3 h-3" aria-hidden="true" />
          {r.reportNumber}
        </span>
      )}
    </>
  );
}

const CARD = 'bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5';
const DONE = 'bg-[#064e3b] dark:bg-emerald-600 text-white';
const WAITING = 'bg-[#fef3c7] dark:bg-amber-900/40 text-[#92400e] dark:text-amber-300';
const LATER = 'bg-[#f5f5f4] dark:bg-zinc-800 text-[#78716c] dark:text-zinc-400';

/** One step of the line of time. The line goes on to the next step, but not from the last. */
function Step({ icon, look, title, at, last = false, children }: {
  icon: React.ReactNode; look: string; title: string; at?: string | null; last?: boolean; children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="flex flex-col items-center shrink-0" aria-hidden="true">
        <span className={`w-8 h-8 rounded-full flex items-center justify-center ${look}`}>{icon}</span>
        {!last && <span className="w-0.5 flex-1 bg-[#e7e0cc] dark:bg-zinc-700" />}
      </span>
      <div className={`flex-1 min-w-0 pt-1 ${last ? '' : 'pb-5'}`}>
        <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100">{title}</p>
        {at && <p className="text-[11px] text-[#78716c] dark:text-zinc-400 mt-0.5">{formatDate(at)}</p>}
        {children}
      </div>
    </li>
  );
}

/** The screen of one report. */
export function MyReportDetails({ report: r }: { report: MyReportItem }) {
  const waiting = r.status === 'new' && !r.adminReply;
  const icon = 'w-4 h-4';
  return (
    <div data-my-report-details={r.id} className="space-y-3">
      <div className={`${CARD} space-y-2.5`}>
        <div className="flex items-center gap-2 flex-wrap">
          <ReportKind report={r} />
          <span className="text-sm font-bold text-[#1c1917] dark:text-zinc-100 break-words">{reasonLabel(r)}</span>
        </div>
        <div className="pt-2.5 border-t-[0.5px] border-[#e7e0cc] dark:border-zinc-800"><ReportAbout report={r} /></div>
      </div>
      <ol className={CARD} aria-label="مراحل البلاغ">
        <Step icon={<Send className={icon} />} look={DONE} title="أرسلت البلاغ" at={r.createdAt}>
          {r.note && <p className="text-sm text-[#44403c] dark:text-zinc-300 leading-relaxed break-words whitespace-pre-line mt-1.5">{r.note}</p>}
        </Step>
        {waiting ? (
          <Step icon={<Clock className={icon} />} look={WAITING} title="قيد المراجعة">
            <p data-my-report-pending={r.id} className="text-xs text-[#78716c] dark:text-zinc-400 leading-relaxed mt-1">بلاغك قيد المراجعة من قبل الإدارة.</p>
          </Step>
        ) : (
          <Step
            icon={r.status === 'dismissed' ? <X className={icon} /> : <Check className={icon} />}
            look={r.status === 'dismissed' ? 'bg-[#57534e] text-white' : DONE}
            title={r.status === 'dismissed' ? 'رُفض البلاغ بعد مراجعته' : 'تمت المراجعة'}
            at={r.reviewedAt}
          />
        )}
        {r.adminReply ? (
          <Step icon={<MessageSquareReply className={icon} />} look={DONE} title="رد الإدارة" at={r.adminRepliedAt} last>
            <p
              data-my-report-reply={r.id}
              className="mt-2 rounded-xl bg-[#ecfdf5] dark:bg-emerald-950/35 border-[0.5px] border-[#a7f3d0] dark:border-emerald-700/40 p-3 text-sm font-medium text-[#064e3b] dark:text-emerald-100 leading-relaxed break-words whitespace-pre-line"
            >
              {r.adminReply}
            </p>
          </Step>
        ) : (
          <Step icon={<MessageSquareReply className={icon} />} look={LATER} title={waiting ? 'رد الإدارة' : 'أُغلق البلاغ'} last>
            <p className="text-xs text-[#78716c] dark:text-zinc-400 leading-relaxed mt-1">
              {waiting ? 'سيظهر الرد هنا، ويصلك إشعار به.' : 'راجعت الإدارة بلاغك ولم تكتب رداً عليه.'}
            </p>
          </Step>
        )}
      </ol>
    </div>
  );
}

export function MyReportsList({
  reports,
  loading,
  error,
  onRefresh,
  onOpen,
}: {
  reports: ReadonlyArray<MyReportItem>;
  loading: boolean;
  error: string | null;
  onRefresh?: () => void;
  onOpen?: (id: string) => void;
}) {
  const [filter, setFilter] = useState<TypeFilter>('ALL');
  const shown = filter === 'ALL' ? reports : reports.filter((r) => typeOf(r) === filter);
  // The word "groups" only for who has a report from one
  const filters = TYPE_FILTERS.filter((f) => f.id !== 'group' || reports.some((r) => r.type === 'group'));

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
          role="alert"
          className="p-3 rounded-2xl bg-[#fee2e2]/70 dark:bg-rose-950/30 border-[0.5px] border-[#fecaca] dark:border-rose-700/40 text-xs font-medium text-[#b91c1c] dark:text-rose-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          {onRefresh && (
            <button type="button" onClick={onRefresh} disabled={loading} className="font-bold underline cursor-pointer disabled:opacity-50 shrink-0">
              إعادة المحاولة
            </button>
          )}
        </div>
      )}

      {reports.length > 0 && (
        <div className="flex items-center gap-1.5" role="group" aria-label="نوع البلاغ">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              data-my-reports-filter={f.id}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-[#064e3b] dark:bg-emerald-600 text-white'
                  : 'bg-white dark:bg-[#181D21] border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* After a failed load there may be reports: only the error is shown, not "no reports". */}
      {reports.length === 0 && error ? null : shown.length === 0 ? (
        <div
          data-my-reports-empty
          className="py-10 px-4 text-center bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800"
        >
          <span className="w-11 h-11 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#a8a29e] flex items-center justify-center mx-auto mb-2.5">
            <Flag className="w-5 h-5" />
          </span>
          <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100">{reports.length === 0 ? MY_REPORTS_EMPTY_TEXT : 'لا توجد بلاغات من هذا النوع'}</p>
          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1 max-w-xs mx-auto leading-relaxed">
            عند إبلاغك عن لاعب أو عن خطأ في سؤال ستظهر هنا تفاصيل البلاغ ورد الإدارة فور مراجعته.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {shown.map((r) => {
            const statusInfo = r.adminReply
              ? { label: r.unread ? 'رد جديد' : 'وصل رد', cls: r.unread ? 'bg-[#064e3b] dark:bg-emerald-600 text-white' : STATUS_BADGE.reviewed.cls }
              : STATUS_BADGE[r.status] || STATUS_BADGE.new;
            return (
              <button
                key={r.id}
                type="button"
                data-my-report-card={r.id}
                onClick={() => onOpen?.(r.id)}
                className={`${CARD} w-full text-right flex items-center gap-3 cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-zinc-900 transition-colors`}
              >
                <span className="flex-1 min-w-0 space-y-1.5">
                  <span className="flex items-center gap-2 min-w-0">
                    <ReportKind report={r} />
                    <span className="text-[13px] font-bold text-[#1c1917] dark:text-zinc-100 truncate">{reasonLabel(r)}</span>
                  </span>
                  <ReportAbout report={r} short />
                  <span className="block text-[11px] text-[#78716c] dark:text-zinc-400">{formatDate(r.createdAt)}</span>
                </span>
                <span className={`text-[11px] px-2.5 py-0.5 rounded-lg font-bold shrink-0 ${statusInfo.cls}`}>{statusInfo.label}</span>
                <ChevronLeft className="w-4 h-4 text-[#78716c] dark:text-zinc-400 shrink-0" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MyReportsPage({ openId = null, onOpen, onSeen }: {
  /** The report shown on its own screen. */
  openId?: string | null;
  onOpen?: (id: string | null) => void;
  /** No reply is left unread. */
  onSeen?: () => void;
}) {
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

  const open = openId ? reports.find((r) => r.id.toLowerCase() === openId.toLowerCase()) : undefined;
  // Its reply is on the screen now. If this fails, it is unread again next time.
  const unreadId = open?.unread ? open.id : null;
  useEffect(() => {
    if (!unreadId) return;
    void markReportSeen(unreadId).then((r) => {
      if (!r.ok) return;
      setReports((all) => all.map((x) => (x.id === unreadId ? { ...x, unread: false } : x)));
      if (!reports.some((x) => x.unread && x.id !== unreadId)) onSeen?.();
    });
    // Once for each report that is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadId]);

  if (open) return <MyReportDetails report={open} />;
  if (openId && !loading && !error) {
    return (
      <div data-my-report-missing className={`${CARD} py-10 text-center`}>
        <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100">هذا البلاغ غير موجود بين بلاغاتك</p>
        <button type="button" onClick={() => onOpen?.(null)} className="mt-3 px-4 py-2 rounded-xl bg-[#064e3b] dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer">
          عرض بلاغاتي
        </button>
      </div>
    );
  }
  return (
    <MyReportsList
      reports={reports}
      loading={loading}
      error={error}
      onRefresh={() => void load()}
      onOpen={onOpen}
    />
  );
}
