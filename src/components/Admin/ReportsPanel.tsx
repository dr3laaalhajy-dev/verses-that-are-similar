/**
 * Admin dashboard, "البلاغات": reports players sent about other players.
 * Server: api/admin.ts action 'reports' (GET list + new count, POST {reportId, status}).
 * Blocking the reported player uses the existing users action (toggle-block), for admins who
 * can manage users; the server checks again.
 * Loads once when the tab opens and on "تحديث" (no effect depends on the data it sets).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Ban, Check, Flag, Loader2, RefreshCw, X } from 'lucide-react';

export interface AdminReportPlayer {
  id: number;
  name: string;
  username: string;
  isBlocked?: boolean;
}

export interface AdminReport {
  id: string;
  reason: string;
  note: string | null;
  status: 'new' | 'reviewed' | 'dismissed';
  createdAt: string;
  reviewedAt: string | null;
  reporter: AdminReportPlayer | null;
  reported: AdminReportPlayer | null;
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
  new: 'bg-amber-100 text-amber-800',
  reviewed: 'bg-emerald-100 text-emerald-800',
  dismissed: 'bg-slate-100 text-slate-600',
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
  canManageUsers,
  busy,
  onStatus,
  onBlock,
}: {
  report: AdminReport;
  canManageUsers: boolean;
  busy: boolean;
  onStatus: (r: AdminReport, status: 'reviewed' | 'dismissed') => void;
  onBlock: (r: AdminReport) => void;
}) {
  const reporter = report.reporter ? at(report.reporter.username) || report.reporter.name : 'حساب محذوف';
  const reported = report.reported ? at(report.reported.username) || report.reported.name : 'حساب محذوف';
  return (
    <div data-report-card={report.id} className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-black text-sm text-slate-800 dark:text-slate-100">
          <Flag className="w-4 h-4 text-red-500" />
          <span>{REPORT_REASON_LABELS[report.reason] || report.reason}</span>
        </div>
        <span data-report-status={report.status} className={`text-[10px] px-2 py-0.5 rounded-full font-black ${STATUS_CLASS[report.status] || STATUS_CLASS.dismissed}`}>
          {REPORT_STATUS_LABELS[report.status] || report.status}
        </span>
      </div>
      {report.note && (
        <p className="text-xs text-slate-600 dark:text-slate-300 font-bold bg-slate-50 dark:bg-slate-800 rounded-xl p-2.5 break-words">{report.note}</p>
      )}
      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1" dir="rtl">
        <span className="text-slate-700 dark:text-slate-200" dir="ltr">{reporter}</span>
        <span>أبلغ عن</span>
        <span className="text-slate-700 dark:text-slate-200" dir="ltr">{reported}</span>
        {report.reported?.isBlocked && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-black">محظور</span>}
      </div>
      <div className="text-[11px] text-slate-400 font-bold">{formatTime(report.createdAt)}</div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {report.status === 'new' && (
          <>
            <button type="button" disabled={busy} onClick={() => onStatus(report, 'reviewed')} data-report-action="reviewed"
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              <Check className="w-3.5 h-3.5" />
              <span>تمت المراجعة</span>
            </button>
            <button type="button" disabled={busy} onClick={() => onStatus(report, 'dismissed')} data-report-action="dismissed"
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              <X className="w-3.5 h-3.5" />
              <span>تجاهل</span>
            </button>
          </>
        )}
        {canManageUsers && report.reported && !report.reported.isBlocked && (
          <button type="button" disabled={busy} onClick={() => onBlock(report)} data-report-action="block"
            className="px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-black flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
            <Ban className="w-3.5 h-3.5" />
            <span>حظر اللاعب</span>
          </button>
        )}
        {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
      </div>
    </div>
  );
}

export default function ReportsPanel({
  token,
  canManageUsers,
  askConfirm,
  onNewCount,
}: {
  token: string;
  canManageUsers: boolean;
  /** The dashboard's own confirmation dialog (never the browser's confirm). */
  askConfirm: (title: string, message: string, onYes: () => void) => void;
  onNewCount?: (n: number) => void;
}) {
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const setStatus = async (r: AdminReport, status: 'reviewed' | 'dismissed') => {
    setBusyId(r.id);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reportId: r.id, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحديث البلاغ');
      setReports((prev) => {
        const next = prev.map((x) => (x.id === r.id ? { ...x, status, reviewedAt: data.reviewedAt ?? new Date().toISOString() } : x));
        onNewCount?.(next.filter((x) => x.status === 'new').length);
        return next;
      });
    } catch (e: any) {
      setError(e?.message || 'تعذر تحديث البلاغ');
    } finally {
      setBusyId(null);
    }
  };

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

  return (
    <div className="space-y-4" data-reports-panel>
      <div className="bg-white dark:bg-slate-900 p-5 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Flag className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base md:text-lg font-black text-slate-800 dark:text-slate-100">البلاغات</h3>
            <p className="text-xs text-slate-400 font-bold mt-0.5">بلاغات اللاعبين عن لاعبين آخرين</p>
          </div>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-label="تحديث"
          className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center disabled:opacity-50 cursor-pointer">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div data-reports-error className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-black flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && reports.length === 0 ? (
        <div data-reports-loading className="py-16 flex items-center justify-center text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : reports.length === 0 && !error ? (
        <div data-reports-empty className="py-16 text-center bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-slate-200 dark:border-slate-700">
          <Flag className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 font-black text-sm">لا توجد بلاغات</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {reports.map((r) => (
            <ReportCard key={r.id} report={r} canManageUsers={canManageUsers} busy={busyId === r.id} onStatus={setStatus} onBlock={block} />
          ))}
        </div>
      )}
    </div>
  );
}
