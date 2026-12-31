/**
 * Admin dashboard, "بلاغات الأسئلة": mistakes players reported in questions.
 * Server: api/admin.ts action 'question-reports' (GET ?status= list + new count, POST
 * {reportId, status, replyTemplate?, replyText?}). The question is not edited here: pressing it opens the existing edit
 * screen of that question (onOpenQuestion, in the dashboard).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, FileWarning, Loader2, PenLine, RefreshCw, X } from 'lucide-react';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';
import { ReportHide } from './ReportsPanel';
import ReportReplyBox, { HandledBy, handledAfter, type HandledByNames, type ReplyPayload } from './ReportReplyBox';
import { QUESTION_REPORT_REASON_LABELS, isQuranQuestion, quranDisplay, staticPlace } from '../../lib/questionReports';

export interface AdminQuestionReport extends HandledByNames {
  id: string;
  /** 'static': the question is in the app's code, so there is nothing to open or edit. */
  source: 'challenges' | 'who_am_i_questions' | 'static';
  questionId: string;
  questionText: string;
  /** The correct answer, static questions only. */
  answer?: string | null;
  /** Surah and ayah (challenges) or the category ("من أنا؟"). */
  place: string;
  /** The question as it is now; null when it was deleted. */
  question: any | null;
  reason: string;
  note: string | null;
  status: 'new' | 'reviewed' | 'dismissed';
  createdAt: string;
  reviewedAt: string | null;
  adminReply?: string | null;
  adminRepliedAt?: string | null;
  reporter: { id: number; name: string; username: string } | null;
  /** Sent to the founder only: nobody else sees this report. */
  hidden?: boolean;
}

type StatusFilter = 'new' | 'reviewed' | 'dismissed' | 'ALL';

const FILTERS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: 'new', label: 'جديد' },
  { id: 'reviewed', label: 'تمت المراجعة' },
  { id: 'dismissed', label: 'مرفوض' },
  { id: 'ALL', label: 'الكل' },
];
const statusLabel = (s: string) => FILTERS.find((f) => f.id === s)?.label ?? s;

const STATUS_CLASS: Record<string, string> = {
  new: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300',
  reviewed: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
  dismissed: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300/75',
};
const CARD = 'bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';

export function questionKind(r: Pick<AdminQuestionReport, 'source' | 'questionId' | 'question'>): string {
  if (r.source === 'who_am_i_questions') return 'من أنا؟';
  if (r.source === 'static') {
    return r.questionId.endsWith(':surah') ? 'اسم السورة' : r.questionId.startsWith('ayah:') ? 'تكملة الآية'
      : r.questionId.startsWith('default:') ? 'المتشابهات' : 'سؤال إسلامي';
  }
  const t = String(r.question?.type || '').toUpperCase();
  return t === 'COMPLETION' ? 'تكملة الآية' : t === 'SURAH' ? 'اسم السورة' : 'المتشابهات';
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function QuestionReportCard({ report, busy, canHandle = true, onStatus, onReply, onOpenQuestion, onHide }: {
  report: AdminQuestionReport;
  busy: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  onStatus: (r: AdminQuestionReport, status: 'reviewed' | 'dismissed') => void;
  onReply?: (r: AdminQuestionReport, reply: ReplyPayload) => void;
  onOpenQuestion: (r: AdminQuestionReport) => void;
  /** The founder only. */
  onHide?: (r: AdminQuestionReport, hidden: boolean) => void;
}) {
  const isQuran = isQuranQuestion(report.source, report.questionId) && Boolean(report.questionText);
  const text = isQuran ? quranDisplay(report.questionText) : report.questionText || `سؤال رقم ${report.questionId}`;
  // The challenge screen's Quran font: the interface font has no wasla, Quranic sukun or waqf marks.
  const textClass = isQuran ? 'quran-text text-lg leading-loose' : 'text-sm leading-relaxed';
  return (
    <div data-question-report-card={report.id} className={`${CARD} p-3.5 space-y-2.5`}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={`px-2 py-0.5 rounded-md font-bold ${STATUS_CLASS[report.status] || STATUS_CLASS.new}`}>{statusLabel(report.status)}</span>
        <span className="text-[#78716c] dark:text-regalGold-300/75">{formatTime(report.createdAt)}</span>
      </div>

      {report.source === 'static' ? (
        <div data-question-report-static>
          <p dir="rtl" className={`${textClass} font-bold text-[#1c1917] dark:text-regalGold-100 break-words`}>{text}</p>
          {report.answer && (
            <p className="text-xs leading-relaxed text-[#57534e] dark:text-regalGold-200 mt-1 break-words"><span className="font-bold">الإجابة الصحيحة:</span> <span dir="rtl" className={isQuran ? textClass : ''}>{isQuran ? quranDisplay(report.answer) : report.answer}</span></p>
          )}
          <p className="text-[11px] text-[#92400e] dark:text-regalGold-300 mt-1">هذا السؤال من الكود</p>
        </div>
      ) : report.question ? (
        <button
          type="button"
          data-question-report-link
          onClick={() => onOpenQuestion(report)}
          title="فتح تعديل السؤال"
          className="w-full text-right flex items-start gap-2 font-bold text-[#065f46] dark:text-holyEmerald-400 hover:underline cursor-pointer"
        >
          <PenLine className="w-4 h-4 mt-1 shrink-0" />
          <span dir="rtl" className={`${textClass} min-w-0 break-words`}>{text}</span>
        </button>
      ) : (
        <div data-question-report-deleted>
          <p dir="rtl" className={`${textClass} font-bold text-[#1c1917] dark:text-regalGold-100 break-words`}>{text}</p>
          <p className="text-[11px] text-[#b91c1c] dark:text-rose-400 mt-1">هذا السؤال محذوف</p>
        </div>
      )}
      <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">
        {report.source === 'static'
          ? [questionKind(report), staticPlace(report.questionId)].filter(Boolean).join(' - ')
          : report.question ? [questionKind(report), report.place].filter(Boolean).join(' - ') : ''}
      </p>

      <div className="text-xs leading-relaxed text-[#57534e] dark:text-regalGold-200 space-y-1">
        <p><span className="font-bold">السبب:</span> {(QUESTION_REPORT_REASON_LABELS as Record<string, string>)[report.reason] || report.reason}</p>
        {report.note && <p className="break-words"><span className="font-bold">الملاحظة:</span> {report.note}</p>}
        <p><span className="font-bold">المبلّغ:</span> {report.reporter ? report.reporter.name || report.reporter.username : 'حساب محذوف'}</p>
      </div>

      <HandledBy of={report} />

      {canHandle && <div className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <ReportReplyBox
          reportId={report.id}
          savedReply={report.adminReply}
          repliedAt={report.adminRepliedAt ? formatTime(report.adminRepliedAt) : ''}
          reportStatus={report.status}
          busy={busy}
          onSend={(reply) => onReply?.(report, reply)}
        />
      </div>}

      {canHandle && report.status === 'new' && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus(report, 'reviewed')}
            className="px-3 py-1.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>تمت المراجعة</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus(report, 'dismissed')}
            className="px-3 py-1.5 rounded-xl bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>رفض البلاغ</span>
          </button>
          {busy && <Loader2 className="w-4 h-4 animate-spin text-[#78716c]" />}
        </div>
      )}
      {onHide && <ReportHide hidden={report.hidden} busy={busy} onHide={(hidden) => onHide(report, hidden)} />}
    </div>
  );
}

export default function QuestionReportsPanel({ token, canHandle = true, isFounder = false, onOpenQuestion, onNewCount }: {
  token: string;
  canHandle?: boolean;
  /** Hides reports from the other admins. */
  isFounder?: boolean;
  onOpenQuestion: (r: AdminQuestionReport) => void;
  onNewCount?: (n: number) => void;
}) {
  const [reports, setReports] = useState<AdminQuestionReport[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('new');
  /** Only the answer of the last request is shown (the filter can change while one loads). */
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin?action=question-reports${filter === 'ALL' ? '' : `&status=${filter}`}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (request !== requestRef.current) return;
      if (!res.ok) throw new Error(data?.message || '');
      setReports(Array.isArray(data.reports) ? data.reports : []);
      setNewCount(Number(data.newCount) || 0);
      onNewCount?.(Number(data.newCount) || 0);
    } catch (e: any) {
      if (request !== requestRef.current) return;
      setReports([]);
      setError(e?.message || 'تعذر تحميل بلاغات الأسئلة');
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
    // onNewCount is a setter from the dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, filter]);

  useEffect(() => { void load(); }, [load]);

  // Opened from the activity log: the report may have any status.
  useEffect(() => {
    const onFocus = (e: Event) => {
      if ((e as CustomEvent<ActivityNavigationTarget>)?.detail?.tab === 'question_reports') setFilter('ALL');
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, []);

  /** Changes the status, with a reply or without. */
  const update = async (r: AdminQuestionReport, reply: ReplyPayload) => {
    setBusyId(r.id);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=question-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reportId: r.id, ...reply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || '');
      const updated: AdminQuestionReport = {
        ...r,
        status: reply.status,
        reviewedAt: data.reviewedAt ?? null,
        ...(data.adminReply ? { adminReply: data.adminReply, adminRepliedAt: data.adminRepliedAt ?? null } : {}),
        ...handledAfter(r, data),
      };
      setReports((prev) =>
        filter === 'ALL' || filter === reply.status
          ? prev.map((x) => (x.id === r.id ? updated : x))
          : prev.filter((x) => x.id !== r.id)
      );
      const next = r.status === 'new' ? Math.max(0, newCount - 1) : newCount;
      setNewCount(next);
      onNewCount?.(next);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحديث البلاغ');
    } finally {
      setBusyId(null);
    }
  };
  const hide = async (r: AdminQuestionReport, hidden: boolean) => {
    setBusyId(r.id);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=question-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ op: 'report-hide', reportId: r.id, hidden }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || '');
      setReports((prev) => prev.map((x) => (x.id === r.id ? { ...x, hidden: data.hidden === true } : x)));
    } catch (e: any) {
      setError(e?.message || 'تعذر تحديث البلاغ');
    } finally {
      setBusyId(null);
    }
  };
  const setStatus = (r: AdminQuestionReport, status: 'reviewed' | 'dismissed') => update(r, { status });

  return (
    <div className="space-y-3.5" data-question-reports-panel>
      <div className={`${CARD} p-3.5 sm:p-4 space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 flex items-center justify-center shrink-0">
              <FileWarning className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">بلاغات الأسئلة</h3>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">اضغط على السؤال لفتح شاشة تعديله (إلا أسئلة الكود)</p>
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
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              data-question-reports-filter={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
                  : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4]'
              }`}
            >
              {f.label}{f.id === 'new' && newCount > 0 ? ` (${newCount})` : ''}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div data-question-reports-error className="p-3 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className={`${CARD} py-12 flex items-center justify-center text-[#78716c]`}>
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : reports.length === 0 && !error ? (
        <div data-question-reports-empty className={`${CARD} border-dashed py-12 text-center`}>
          <FileWarning className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">لا توجد بلاغات</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {reports.map((r) => (
            <QuestionReportCard key={r.id} report={r} busy={busyId === r.id} canHandle={canHandle} onStatus={setStatus} onReply={update} onOpenQuestion={onOpenQuestion} onHide={isFounder ? (x, hidden) => void hide(x, hidden) : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}
