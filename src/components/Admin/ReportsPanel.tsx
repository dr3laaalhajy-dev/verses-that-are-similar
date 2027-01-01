/**
 * Admin dashboard, "البلاغات": reports about players, and reports about one
 * chat message, each in its own section with its number of open ones.
 * Server: api/admin.ts action 'reports' (GET list + new count, POST
 * {reportId, status, replyText, replyTemplate?}).
 * "تمت المراجعة" closes a report and sends the reporter what is in the box. "حظر اللاعب" is apart: it uses
 * the existing users action (toggle-block), for admins who can manage users, and neither closes the report
 * nor tells the reporter; the server checks again.
 * Loads once when the tab opens and on "تحديث" (no effect depends on the data it sets).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Ban, Eye, EyeOff, Flag, Hash, ImageOff, Loader2, MessageCircle, RefreshCw, Search, Trash2, UserX, X, RotateCcw } from 'lucide-react';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';
import ChatWarnings from './ChatWarnings';
import ReportedImage from './ReportedImage';
import ReportedVoice from './ReportedVoice';
import type { VoiceShape } from '../../lib/chatVoice';
import { useChatOn } from '../../lib/chatStore';
import { HandledBy, ReviewBox, SavedReply, handledAfter, type HandledByNames, type ReplyPayload } from './ReportReplyBox';

export interface AdminReportPlayer {
  id: number;
  name: string;
  username: string;
  isBlocked?: boolean;
  /** Sends no images and no voice messages in the chat. admin: until it is lifted. auto: by two open reports about a child, until they are reviewed. kept: one of those was confirmed, and an admin has not decided yet. */
  imagesStopped?: 'admin' | 'auto' | 'kept';
  /** The chat, the groups and the images are closed for the account. admin: an admin withdrew it. player: the player's own "no" to being 13 or older. */
  ageWithdrawn?: 'admin' | 'player';
}
/** Before the answer of an admin: what it does, in words. For both panels of reports. */
export const AGE_LOCK_LABEL = { admin: 'الشات موقوف: سحبت الإدارة تأكيد العمر', player: 'الشات مقفل: أجاب اللاعب "لا" عن العمر' } as const;
export const ageButtonLabel = (lock?: 'admin' | 'player') => (lock === 'admin' ? 'رفع سحب التأكيد' : lock === 'player' ? 'رفع قفل جواب "لا"' : 'سحب تأكيد العمر');
export const AGE_CONFIRM = (name: string, withdrawn: boolean): [title: string, message: string] => (withdrawn
  ? ['سحب تأكيد العمر', `يتوقف الشات والمجموعات والصور والصوت فوراً في حساب ${name}، ولا يستطيع أن يفتحها بنفسه حتى ترفع السحب. رسائله السابقة واللعب والأصدقاء لا تتغير.`]
  : ['رفع القفل', `رفع قفل العمر عن ${name}؟ يُسأل عن عمره من جديد عند دخوله الشات، وتُفتح له الميزات إن أجاب "نعم".`]);
/** For the three panels of reports, drawn for the founder only; the server refuses everybody else. Nothing is deleted. */
export function ReportHide({ hidden = false, busy, onHide }: { hidden?: boolean; busy: boolean; onHide: (hidden: boolean) => void }) {
  return (
    <div data-report-hidden={hidden || undefined} className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => onHide(!hidden)}
        data-report-action="report-hide"
        className="min-h-9 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
      >
        {hidden ? <Eye className="w-3.5 h-3.5" aria-hidden="true" /> : <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />}
        <span>{hidden ? 'إظهار للمشرفين' : 'إخفاء عن المشرفين'}</span>
      </button>
      {hidden && <span className="text-[11px] font-bold text-[#92400e] dark:text-regalGold-300">مخفي: لا يراه إلا المؤسس</span>}
    </div>
  );
}
export const IMAGE_DELETE_CONFIRM = 'تُحذف الصورة فوراً عند كل من يراها، وتظهر مكانها عبارة "تم حذف الصورة". لا يمكن التراجع. تبقى نسخة الدليل في هذا البلاغ.';

export const VOICE_DELETE_CONFIRM = 'تُحذف الرسالة الصوتية فوراً عند الطرفين، وتظهر مكانها عبارة "تم حذف الرسالة الصوتية". لا يمكن التراجع. تبقى نسخة الدليل في هذا البلاغ.';
/** Under a report about a child. */
export const DO_NOT_COPY = 'لا تنسخ الصورة أو الصوت ولا تصوره ولا ترسله لأحد. إن كان الخطر حقيقياً فاحظر الحساب وأبلغ الجهة المختصة.';
export const AUTO_LIFTED = 'رُفع الإيقاف التلقائي، ولم يتغير أي بلاغ. يتوقف اللاعب من جديد إن وصلت بلاغات جديدة من لاعبين مختلفين.';
export const STOP_LABELS = { admin: 'موقوفة', auto: 'موقوفة تلقائياً حتى المراجعة', kept: 'موقوفة تلقائياً بعد مخالفة مؤكدة، وتنتظر قرارك' } as const;
export const stopButtonLabel = (stopped?: 'admin' | 'auto' | 'kept') => (stopped === 'admin' ? 'السماح بالصور والصوت' : stopped === 'kept' ? 'إيقاف دائم للصور والصوت' : 'إيقاف الصور والصوت');
/** An open report that holds the deletion of the account it is about. */
export interface ReportDeletion { daysLeft: number; closed: boolean; /** Others hold it too: closing this one alone does not delete it. */ others?: boolean }
const daysLeftText = (n: number) => (n <= 1 ? 'باقٍ يوم واحد' : n === 2 ? 'باقٍ يومان' : n <= 10 ? `باقٍ ${n} أيام` : `باقٍ ${n} يوماً`);
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { dateStyle: 'medium' });
/** evidenceUntil: about a child, whose evidence outlives the account. */
export function DeletionNotice({ deletion, evidenceUntil }: { deletion?: ReportDeletion; evidenceUntil?: string }) {
  return deletion ? (
    <div data-report-deletion={deletion.daysLeft} className="p-2.5 rounded-xl bg-[#fee2e2] dark:bg-rose-500/15 text-[11px] leading-relaxed text-[#b91c1c] dark:text-rose-300">
      <p className="font-bold">عاجل: صاحبه طلب حذف حسابه، {daysLeftText(deletion.daysLeft)}</p>
      <p>{evidenceUntil ? `بعدها يُحذف الحساب ولو بقي البلاغ مفتوحاً، ويبقى الدليل للمؤسس وحده حتى المراجعة، وأقصاه ${dayOf(evidenceUntil)}.`
        : !deletion.closed ? 'بعدها يُحذف الحساب ونسخة الدليل ولو بقي البلاغ مفتوحاً.'
          : deletion.others ? 'على الحساب بلاغات أخرى تؤخر حذفه. إغلاق آخرها يحذف الحساب ونسخ الدليل فوراً.' : 'إغلاق البلاغ يحذف الحساب ونسخة الدليل فوراً.'}</p>
    </div>
  ) : null;
}

/** What each of the two answers to a report about a child does. */
export function childVerdict({ deletion, evidenceUntil }: { deletion?: ReportDeletion; evidenceUntil?: string }): Record<'reviewed' | 'dismissed', string> {
  const account = !deletion ? '' : !deletion.closed ? 'يُحذف الحساب عند انتهاء مهلته' : deletion.others ? 'يُحذف الحساب عند إغلاق آخر بلاغ يؤخره' : 'يُحذف الحساب فوراً';
  const over = !!evidenceUntil && Date.parse(evidenceUntil) <= Date.now();
  const year = over ? 'مرّت سنة على البلاغ، فيُحذف الدليل في تنظيف الليلة.' : evidenceUntil && `يبقى الدليل حتى ${dayOf(evidenceUntil)}، أي سنة من تاريخ البلاغ`;
  return {
    reviewed: `${over ? `${account && `${account}. `}${year}` : account ? `${account}، و${year ? `${year}، ولا يفتحه إلا المؤسس.` : 'معه الدليل.'}` : year ? `${year}، ولو حُذف الحساب. وبعد حذفه لا يفتحه إلا المؤسس.` : 'يبقى الدليل سنة من تاريخ البلاغ، وإن حُذف الحساب قبلها حُذف معه.'} والإيقاف التلقائي القائم يبقى حتى تقرر.`,
    dismissed: `${account ? `${account}، ومعه الدليل.` : 'يبقى الدليل 6 أشهر من اليوم، وإن حُذف الحساب قبلها حُذف معه.'} والإيقاف التلقائي يُرفع إن لم يبق بلاغان مفتوحان من لاعبين مختلفين.`,
  };
}

/** What a deleted account left of a report about a child. Sent to the founder only. */
export interface KeptEvidenceItem { reportId: string; kind: 'chat' | 'group'; accountId: number; username: string; messageAt: string | null; reportedAt: string; decision: 'new' | 'reviewed'; media: 'image' | 'voice'; until: string }
export function KeptEvidenceList({ items, busyId, token, onDecide }: { items: KeptEvidenceItem[] | null; busyId: string | null; token: string; onDecide: (item: KeptEvidenceItem, status: 'reviewed' | 'dismissed') => void }) {
  const open = (items ?? []).filter((k) => k.decision === 'new').length;
  return (
    <details data-kept-evidence open={open > 0 || undefined} className="bg-white dark:bg-obsidian-900 px-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs text-[#1c1917] dark:text-regalGold-100">
      <summary className="py-3 font-bold cursor-pointer">أدلة محفوظة بعد حذف الحساب: {items ? items.length : 'تعذر تحميلها، حدّث الصفحة'}{open > 0 && `، تنتظر المراجعة: ${open}`}</summary>
      <p className="pb-2 leading-relaxed text-[#57534e] dark:text-regalGold-200">ينتقل الدليل إلى هنا عندما يُحذف حساب عليه بلاغ خطر على طفل.</p>
      {items?.length === 0 && <p className="pb-3 text-[#78716c] dark:text-regalGold-300/75">لا يوجد دليل محفوظ الآن.</p>}
      {!!items?.length && <><p className="pb-2 leading-relaxed text-[#78716c] dark:text-regalGold-300/75">تراها أنت وحدك، ويُسجَّل كل فتح باسمك. {DO_NOT_COPY}</p>
      <ul className="pb-3 space-y-3">
        {items.map((k) => (
          <li key={k.reportId} data-kept={k.reportId} className="pt-3 space-y-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <p className="font-bold"><bdi>{at(k.username) || 'بلا اسم مستخدم'}</bdi> <span className="font-normal text-[#78716c] dark:text-regalGold-300/75">(اسمه وقت البلاغ)، حساب رقم {k.accountId}</span></p>
            <p className="leading-relaxed text-[#57534e] dark:text-regalGold-200">{k.kind === 'group' ? 'من مجموعة' : 'من محادثة'}. {k.messageAt && `الرسالة: ${formatTime(k.messageAt)}. `}البلاغ: {formatTime(k.reportedAt)}. القرار: {k.decision === 'new' ? 'لم يُراجع بعد' : 'مخالفة صحيحة'}. يُحذف الدليل بعد {dayOf(k.until)}.</p>
            {k.media === 'voice' ? <ReportedVoice reportId={k.reportId} token={token} /> : <ReportedImage reportId={k.reportId} token={token} view="kept-file" />}
            {k.decision === 'new' && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busyId !== null} onClick={() => onDecide(k, 'reviewed')} data-kept-action="reviewed" className="min-h-9 px-3 rounded-xl bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold cursor-pointer disabled:opacity-50">مخالفة صحيحة</button>
                  <button type="button" disabled={busyId !== null} onClick={() => onDecide(k, 'dismissed')} data-kept-action="dismissed" className="min-h-9 px-3 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 font-bold cursor-pointer disabled:opacity-50">بلاغ غير صحيح</button>
                </div>
                <p className="leading-relaxed text-[#57534e] dark:text-regalGold-200"><b>مخالفة صحيحة:</b> يبقى الدليل حتى {dayOf(k.until)}. <b>بلاغ غير صحيح:</b> لا يُفتح الدليل بعدها، ويُحذف في تنظيف الليلة.</p>
              </div>
            )}
          </li>
        ))}
      </ul></>}
    </details>
  );
}

export interface AdminReport extends HandledByNames {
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
  deletion?: ReportDeletion;
  /** Open and about a child: how long the evidence stays when the account goes. */
  evidenceUntil?: string;
  /** Sent to the founder only: nobody else sees this report. */
  hidden?: boolean;
  /** The report is about one chat message: the server's copy of it. body null: deleted, 6 months after the review,
   *  or unreadable: the server's key does not open it. */
  message?: { body: string | null; sentAt: string | null; unreadable?: boolean; image?: { width: number; height: number; /** In the chat no more: only the copy of the report is left. */ removed?: boolean }; voice?: VoiceShape & { removed?: boolean } };
}

export type ReportSection = 'players' | 'messages';
export const sectionOf = (r: Pick<AdminReport, 'message'>): ReportSection => (r.message ? 'messages' : 'players');
const SECTIONS = [
  { id: 'players', label: 'بلاغات اللاعبين', Icon: Flag },
  { id: 'messages', label: 'بلاغات الرسائل', Icon: MessageCircle },
] as const;

export const REPORT_REASON_LABELS: Record<string, string> = {
  offensive_name: 'اسم مسيء',
  offensive_behavior: 'سلوك مسيء',
  cheating: 'غش',
  other: 'أخرى',
  indecent_image: 'صورة غير لائقة',
  indecent_voice: 'صوت غير لائق',
  child_danger: 'خطر على طفل',
};
/** Open, and about a child: before every other. */
export const isUrgent = (r: Pick<AdminReport, 'reason' | 'status'>): boolean => r.reason === 'child_danger' && r.status === 'new';
/** Those first, and among the others the ones whose account is leaving. */
export const urgency = (r: Pick<AdminReport, 'reason' | 'status' | 'deletion'>): number => (isUrgent(r) ? 2 : 0) + (r.deletion ? 1 : 0);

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
  onReply,
  onBlock,
  onImagesStop, onImageDelete, onVoiceDelete, onAutoLift, onAge, onHide,
  token = '',
}: {
  report: AdminReport;
  reportNumber?: number;
  canManageUsers: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  busy: boolean;
  onReply: (r: AdminReport, reply: ReplyPayload) => void;
  onBlock: (r: AdminReport) => void;
  onImagesStop?: (player: AdminReportPlayer, stopped: boolean) => void;
  onImageDelete?: (r: AdminReport) => void;
  onVoiceDelete?: (r: AdminReport) => void;
  /** The automatic stop alone, without closing its reports. */
  onAutoLift?: (player: AdminReportPlayer) => void;
  onAge?: (player: AdminReportPlayer, withdrawn: boolean) => void;
  /** The founder only. */
  onHide?: (r: AdminReport, hidden: boolean) => void;
  /** To open a reported image or voice message. */
  token?: string;
}) {
  const reporter = report.reporter ? at(report.reporter.username) || report.reporter.name : 'حساب محذوف';
  const reported = report.reported ? at(report.reported.username) || report.reported.name : 'حساب محذوف';
  const displayNumber = reportNumber ?? report.reportNumber;
  const canBlock = canManageUsers && !!report.reported && !report.reported.isBlocked;
  const image = report.message?.image;
  const voice = report.message?.voice;
  const stopped = report.reported?.imagesStopped;
  const canDeleteImage = canHandle && !!onImageDelete && !!image && !image.removed;
  const canDeleteVoice = canHandle && !!onVoiceDelete && !!voice && !voice.removed;
  const canLift = canHandle && !!onAutoLift && (stopped === 'auto' || stopped === 'kept');
  const canAge = canHandle && !!onAge && !!report.reported;
  const canStopImages = canHandle && !!onImagesStop && !!report.reported && (!!image || !!voice || !!stopped);

  return (
    <div
      data-report-card={report.id}
      data-report-urgent={isUrgent(report) || undefined}
      className={`bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] space-y-2.5 ${isUrgent(report) ? 'border-2 border-[#b91c1c]' : 'border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20'}`}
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
      <DeletionNotice deletion={report.deletion} evidenceUntil={report.evidenceUntil} />
      {report.message && (
        <div data-reported-message className="rounded-xl p-2.5 border-r-2 border-[#b91c1c] bg-[#fee2e2]/40 dark:bg-rose-500/10 text-xs">
          <div className="mb-1 flex flex-wrap justify-between gap-1 text-[10px] font-bold text-[#78716c] dark:text-regalGold-300/75">
            <span>{image ? 'الصورة المبلَّغ عنها' : voice ? 'الرسالة الصوتية المبلَّغ عنها' : 'الرسالة المبلَّغ عنها'}</span>
            {report.message.sentAt && <span>{formatTime(report.message.sentAt)}</span>}
          </div>
          {image
            ? <ReportedImage reportId={report.id} size={image} token={token} />
            : voice
            ? <ReportedVoice reportId={report.id} voice={voice} token={token} />
            : report.message.body === null
            ? <p className="text-[#78716c] dark:text-regalGold-300/75">{report.message.unreadable ? 'تعذر فك تشفير الرسالة: تحقق من مفتاح تشفير المحادثات على الخادم' : 'حُذفت نسخة الرسالة بعد انتهاء مدة حفظها'}</p>
            : <p dir="auto" className="text-[#1c1917] dark:text-regalGold-100 whitespace-pre-wrap break-words">{report.message.body}</p>}
          {image?.removed && <p data-image-gone className="mt-1.5 text-[11px] font-bold text-[#57534e] dark:text-regalGold-200">لم تعد الصورة في المحادثة، وهذه نسخة الدليل.</p>}
          {voice?.removed && <p data-voice-gone className="mt-1.5 text-[11px] font-bold text-[#57534e] dark:text-regalGold-200">لم تعد الرسالة الصوتية في المحادثة، وهذه نسخة الدليل.</p>}
        </div>
      )}
      {isUrgent(report) && (
        <p className="text-[11px] leading-relaxed font-bold text-[#b91c1c] dark:text-rose-300">{DO_NOT_COPY}</p>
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
        {stopped && (
          <span data-images-stopped={stopped} className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] font-bold">صوره وصوته {STOP_LABELS[stopped]}</span>
        )}
        {report.reported?.ageWithdrawn && <span data-age-withdrawn={report.reported.ageWithdrawn} className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] font-bold">{AGE_LOCK_LABEL[report.reported.ageWithdrawn]}</span>}
      </div>
      <div className="text-[11px] text-[#a8a29e]">{formatTime(report.createdAt)}</div>

      {report.adminReply && <SavedReply text={report.adminReply} repliedAt={report.adminRepliedAt ? formatTime(report.adminRepliedAt) : ''} />}
      <HandledBy of={report} />

      {canHandle && report.status === 'new' && (
        <div className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <ReviewBox key={report.id} busy={busy} verdict={report.reason === 'child_danger' ? childVerdict(report) : undefined} onSend={(reply) => onReply(report, reply)} />
        </div>
      )}
      {(canBlock || canStopImages || canDeleteImage || canDeleteVoice || canLift || canAge || busy) && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          {canBlock && (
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
          {canStopImages && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onImagesStop!(report.reported!, stopped !== 'admin')}
              data-report-action="images-stop"
              className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <ImageOff className="w-3.5 h-3.5" />
              <span>{stopButtonLabel(stopped)}</span>
            </button>
          )}
          {canLift && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAutoLift!(report.reported!)}
              data-report-action="auto-stop-lift"
              className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>رفع الإيقاف التلقائي</span>
            </button>
          )}
          {canDeleteImage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onImageDelete!(report)}
              data-report-action="image-delete"
              className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#fecaca] bg-[#fee2e2]/50 text-[#b91c1c] hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الصورة</span>
            </button>
          )}
          {canDeleteVoice && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onVoiceDelete!(report)}
              data-report-action="voice-delete"
              className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#fecaca] bg-[#fee2e2]/50 text-[#b91c1c] hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الصوت</span>
            </button>
          )}
          {canAge && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAge!(report.reported!, !report.reported!.ageWithdrawn)}
              data-report-action="age-withdraw"
              className="px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>{ageButtonLabel(report.reported!.ageWithdrawn)}</span>
            </button>
          )}
          {busy && <Loader2 className="w-4 h-4 animate-spin text-[#78716c]" />}
        </div>
      )}
      {onHide && <ReportHide hidden={report.hidden} busy={busy} onHide={(hidden) => onHide(report, hidden)} />}
    </div>
  );
}

export default function ReportsPanel({
  token,
  canManageUsers,
  canHandle = true,
  isFounder = false,
  askConfirm,
  onNewCount,
}: {
  token: string;
  canManageUsers: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  /** Hides reports from the other admins. */
  isFounder?: boolean;
  /** The dashboard's own confirmation dialog (never the browser's confirm). */
  askConfirm: (title: string, message: string, onYes: () => void) => void;
  onNewCount?: (n: number) => void;
}) {
  const chatOn = useChatOn();
  const [reports, setReports] = useState<AdminReport[]>([]);
  /** Whose images an admin stopped, also when their report is no longer in the list. */
  const [stoppedImages, setStoppedImages] = useState<AdminReportPlayer[]>([]);
  const [kept, setKept] = useState<KeptEvidenceItem[] | null | undefined>();
  /** Stopped by themselves, and a report of them was confirmed. */
  const [waitingStops, setWaitingStops] = useState<AdminReportPlayer[]>([]);
  /** The accounts closed for the age, by an admin or by their own answer. */
  const [withdrawnAges, setWithdrawnAges] = useState<AdminReportPlayer[]>([]);
  const [ageName, setAgeName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'new' | 'closed'>('ALL');
  const [section, setSection] = useState<ReportSection>('players');
  /** The report the activity log jumps to: its section opens once the list is here. */
  const [focusId, setFocusId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=reports', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحميل البلاغات');
      setReports(Array.isArray(data.reports) ? data.reports : []);
      setStoppedImages(Array.isArray(data.stoppedImages) ? data.stoppedImages : []);
      // Sent to the founder alone. null: it was not read
      setKept(data.keptEvidence);
      setWaitingStops(Array.isArray(data.waitingStops) ? data.waitingStops : []);
      setWithdrawnAges(Array.isArray(data.withdrawnAges) ? data.withdrawnAges : []);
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
        setFocusId(detail.targetId);
      }
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, []);

  useEffect(() => {
    const target = focusId && reports.find((r) => r.id === focusId);
    if (!target) return;
    setSection(sectionOf(target));
    setFocusId(null);
  }, [focusId, reports]);

  /** Closes the report and sends the reply, in one request. */
  const close = async (r: AdminReport, reply: ReplyPayload) => {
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
                ...handledAfter(x, data),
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

  /** One change by the server, then what the reports say now. */
  const act = async (busyWith: string, body: object, done?: (data: any) => string | null) => {
    setBusyId(busyWith);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin?action=reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تنفيذ الطلب');
      await load();
      setNotice(done?.(data) ?? null);
    } catch (e: any) {
      setError(e?.message || 'تعذر تنفيذ الطلب');
    } finally {
      setBusyId(null);
    }
  };
  const stopImages = (player: AdminReportPlayer, stopped: boolean) => {
    const name = at(player.username) || player.name;
    askConfirm(
      stopped ? 'إيقاف الصور والصوت' : 'السماح بالصور والصوت',
      stopped ? `لن يستطيع ${name} إرسال صور ولا رسائل صوتية في المحادثات ولا في المجموعات حتى ترفع الإيقاف. رسائله النصية تستمر.` : `رفع الإيقاف عن ${name}، فيستطيع إرسال الصور والرسائل الصوتية من جديد؟`,
      () => act(`images-${player.id}`, { op: 'images-stop', playerId: player.id, stopped })
    );
  };
  /** One press: it can be stopped again beside it, and the reports stay open. */
  const liftAuto = (player: AdminReportPlayer) => void act(`images-${player.id}`, { op: 'auto-stop-lift', playerId: player.id }, () => AUTO_LIFTED);
  const decideKept = (k: KeptEvidenceItem, status: 'reviewed' | 'dismissed') => askConfirm(
    status === 'reviewed' ? 'مخالفة صحيحة' : 'بلاغ غير صحيح',
    status === 'reviewed' ? `يبقى الدليل حتى ${dayOf(k.until)}، ثم يُحذف تلقائياً.` : 'لا يستطيع أحد فتح الدليل بعدها، ويُحذف في تنظيف الليلة. لا يمكن التراجع.',
    () => act(`kept-${k.reportId}`, { op: 'kept-decide', reportId: k.reportId, status })
  );
  const deleteImage = (r: AdminReport) => askConfirm('حذف الصورة', IMAGE_DELETE_CONFIRM, () => act(r.id, { op: 'image-delete', reportId: r.id }, (d) => (
    d.fileLeft ? 'اختفت الصورة من المحادثة، ويُحذف ملفها في تنظيف الليلة.' : 'حُذفت الصورة، وبقيت نسخة الدليل.')));
  const deleteVoice = (r: AdminReport) => askConfirm('حذف الصوت', VOICE_DELETE_CONFIRM, () => act(r.id, { op: 'voice-delete', reportId: r.id }, (d) => (
    d.fileLeft ? 'اختفت الرسالة الصوتية من المحادثة، ويُحذف ملفها في تنظيف الليلة.' : 'حُذف الصوت، وبقيت نسخة الدليل.')));
  const hideReport = (r: AdminReport, hidden: boolean) => void act(r.id, { op: 'report-hide', reportId: r.id, hidden }, () => (hidden ? 'أُخفي البلاغ عن المشرفين ومساعدي المؤسس.' : 'عاد البلاغ ظاهراً للمشرفين.'));
  const changeAge = (player: AdminReportPlayer, withdrawn: boolean) => askConfirm(...AGE_CONFIRM(at(player.username) || player.name, withdrawn), () => act(`age-${player.id}`, { op: 'age-withdraw', playerId: player.id, withdrawn }));
  /** Of an account without a report: a parent who wrote to the support, for example. */
  const changeAgeByName = (withdrawn: boolean) => {
    const username = ageName.trim().replace(/^@/, '');
    if (!username) return;
    askConfirm(...AGE_CONFIRM(at(username), withdrawn), () => act('age-name', { op: 'age-withdraw', username, withdrawn }, (d) => {
      setAgeName('');
      const name = d.player?.name || at(username);
      return !d.changed ? `لم يتغير شيء: حساب ${name} ${withdrawn ? 'مسحوب من قبل' : 'ليس عليه قفل'}.` : withdrawn ? `سُحب تأكيد العمر من ${name}.` : `رُفع القفل عن ${name}، ويُسأل عن عمره من جديد.`;
    }));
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

  const numberedReports = useMemo(
    () =>
      reports.map((r, idx) => ({
        ...r,
        reportNumber: r.reportNumber ?? Math.max(1, reports.length - idx),
      })),
    [reports]
  );

  const openIn = (id: ReportSection) => reports.filter((r) => r.status === 'new' && sectionOf(r) === id).length;

  /** Of both sections: a search by number says when the report is in the other one. */
  const matching = useMemo(() => {
    const raw = searchQuery.trim();
    const numericClean = raw.replace(/^#/, '').trim();
    const isNumericSearch = /^\d+$/.test(numericClean);
    const q = raw.toLowerCase();

    return numberedReports.filter((r) => {
      if (statusFilter !== 'ALL' && (r.status === 'new') !== (statusFilter === 'new')) return false;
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
  const filteredReports = matching.filter((r) => sectionOf(r) === section).sort((a, b) => urgency(b) - urgency(a));
  const other = SECTIONS.find((s) => s.id !== section)!;
  const inOther = matching.length - filteredReports.length;
  const filtering = !!searchQuery || statusFilter !== 'ALL';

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
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">بلاغات عن لاعبين، وبلاغات عن رسائل المحادثات</p>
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

        <div role="group" aria-label="أقسام البلاغات" className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          {SECTIONS.map(({ id, label, Icon }) => {
            const open = openIn(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={section === id}
                data-reports-section={id}
                onClick={() => setSection(id)}
                className={`min-w-0 px-2 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${section === id ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f0e1] dark:hover:bg-obsidian-800'}`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
                {open > 0 && (
                  <span data-open-count={open} aria-label={`${open} مفتوح`} className="min-w-5 px-1.5 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] text-[10px] leading-none tabular-nums shrink-0">{open}</span>
                )}
              </button>
            );
          })}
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
                { id: 'closed', label: 'تمت المراجعة' },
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

      {chatOn && <ChatWarnings token={token} />}

      {kept !== undefined && <KeptEvidenceList items={kept} busyId={busyId} token={token} onDecide={decideKept} />}

      {waitingStops.length > 0 && (
        <section data-waiting-stops className="bg-white dark:bg-obsidian-900 px-3.5 rounded-[16px] border-[0.5px] border-[#fde68a] dark:border-regalGold-500/40 text-xs text-[#1c1917] dark:text-regalGold-100">
          <h4 className="py-3 font-bold">إيقاف تلقائي ينتظر قرارك: {waitingStops.length}</h4>
          <ul className="pb-2">
            {waitingStops.map((p) => (
              <li key={p.id} className="min-h-11 py-1 flex flex-wrap items-center justify-between gap-x-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <span dir="ltr" className="truncate">{at(p.username) || p.name}</span>
                {canHandle && (
                  <span className="flex gap-1">
                    <button type="button" disabled={busyId !== null} onClick={() => stopImages(p, true)} className="min-h-9 px-2 font-bold text-[#b91c1c] dark:text-rose-300 cursor-pointer disabled:opacity-50">إيقاف دائم</button>
                    <button type="button" disabled={busyId !== null} onClick={() => liftAuto(p)} className="min-h-9 px-2 font-bold text-[#047857] dark:text-holyEmerald-300 cursor-pointer disabled:opacity-50">رفع الإيقاف التلقائي</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {stoppedImages.length > 0 && (
        <details data-stopped-images className="bg-white dark:bg-obsidian-900 px-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs text-[#1c1917] dark:text-regalGold-100">
          <summary className="py-3 font-bold cursor-pointer">لاعبون أوقفت الإدارة صورهم وصوتهم: {stoppedImages.length}</summary>
          <ul className="pb-2">
            {stoppedImages.map((p) => (
              <li key={p.id} className="min-h-11 flex items-center justify-between gap-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <span dir="ltr" className="truncate">{at(p.username) || p.name}</span>
                {canHandle && <button type="button" disabled={busyId !== null} onClick={() => stopImages(p, false)} className="min-h-9 px-2 font-bold text-[#047857] dark:text-holyEmerald-300 cursor-pointer disabled:opacity-50">السماح بالصور والصوت</button>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {canHandle && (
        <details data-withdrawn-ages className="bg-white dark:bg-obsidian-900 px-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs text-[#1c1917] dark:text-regalGold-100">
          <summary className="py-3 font-bold cursor-pointer">قفل العمر{withdrawnAges.length > 0 && `: ${withdrawnAges.length}`}</summary>
          <div className="pb-3 space-y-2.5">
            <p className="leading-relaxed text-[#78716c] dark:text-regalGold-300/75">اسحب التأكيد من حساب تبيّن أن صاحبه أصغر من 13 سنة: يتوقف له الشات والمجموعات والصور والصوت، ويبقى اللعب والأصدقاء. وارفع القفل إن كان فيه خطأ، سواء سحبته الإدارة أو أجاب اللاعب "لا".</p>
            <form className="flex flex-wrap gap-2" onSubmit={(e) => e.preventDefault()}>
              <input dir="ltr" value={ageName} onChange={(e) => setAgeName(e.target.value)} maxLength={60} autoComplete="off" aria-label="اسم المستخدم" placeholder="username" className="basis-full sm:basis-0 flex-1 min-w-0 min-h-11 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20" />
              <button type="button" onClick={() => changeAgeByName(true)} disabled={busyId !== null || !ageName.trim()} className="min-h-11 px-3 rounded-xl bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold cursor-pointer disabled:opacity-50">سحب التأكيد</button>
              <button type="button" onClick={() => changeAgeByName(false)} disabled={busyId !== null || !ageName.trim()} className="min-h-11 px-3 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 font-bold cursor-pointer disabled:opacity-50">رفع القفل</button>
            </form>
            {withdrawnAges.length > 0 && (
              <ul>
                {withdrawnAges.map((p) => (
                  <li key={p.id} className="min-h-11 flex items-center justify-between gap-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                    <span className="min-w-0"><bdi className="block truncate">{at(p.username) || p.name}</bdi><span data-age-lock={p.ageWithdrawn} className="block text-[10px] text-[#78716c] dark:text-regalGold-300/75">{p.ageWithdrawn === 'player' ? 'أجاب "لا" بنفسه' : 'سحبته الإدارة'}</span></span>
                    <button type="button" disabled={busyId !== null} onClick={() => changeAge(p, false)} className="min-h-9 px-2 font-bold text-[#047857] dark:text-holyEmerald-300 cursor-pointer disabled:opacity-50">رفع القفل</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      {notice && <div role="status" data-reports-notice className="p-3 rounded-xl bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 text-[#065f46] dark:text-holyEmerald-300 text-xs font-medium">{notice}</div>}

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
      ) : filteredReports.length === 0 && !filtering ? (error && reports.length === 0 ? null :
        <div data-reports-empty className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
          <Flag className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">{section === 'messages' ? 'لا توجد بلاغات عن رسائل' : 'لا توجد بلاغات عن لاعبين'}</p>
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
          <Flag className="w-8 h-8 text-[#a8a29e] mx-auto" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">لا توجد بلاغات مطابقة للبحث</p>
          {inOther > 0 && (
            <button type="button" data-reports-in-other onClick={() => setSection(other.id)} className="block mx-auto text-xs font-bold text-[#047857] dark:text-holyEmerald-300 underline cursor-pointer">
              {`في ${other.label}: ${inOther}`}
            </button>
          )}
          {filtering && (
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
              busy={busyId === r.id || (r.reported !== null && (busyId === `images-${r.reported.id}` || busyId === `age-${r.reported.id}`))}
              token={token}
              onImagesStop={stopImages}
              onImageDelete={deleteImage} onVoiceDelete={deleteVoice} onAutoLift={liftAuto}
              onAge={changeAge}
              onReply={(x, reply) => void close(x, reply)}
              onBlock={block}
              onHide={isFounder ? hideReport : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
