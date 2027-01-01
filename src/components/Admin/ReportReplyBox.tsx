/**
 * The admin's reply to a report, in the cards of both reports tabs. SavedReply shows the one that was sent.
 * A template fills the box, and its text can be changed.
 * ReviewBox: a report about a player or a message. "تمت المراجعة" closes it and sends what is in the box.
 * ReportReplyBox: a question report. "إرسال الرد" also closes it, with the chosen status; it can be edited later.
 * Texts and checks: api/_lib/reportReplyRules.ts (the server checks again).
 */
import React, { useEffect, useState } from 'react';
import { Check, Edit3, MessageSquareReply, Send, UserCheck, X } from 'lucide-react';
import { ADMIN_REPLY_MAX, REPLY_TEMPLATES, type ClosedStatus } from '../../../api/_lib/reportReplyRules';

/** What the server takes besides the report's id. */
export interface ReplyPayload {
  status: ClosedStatus;
  replyTemplate?: string;
  replyText?: string;
}

const STATUS_CHOICES: ReadonlyArray<{ id: ClosedStatus; label: string }> = [
  { id: 'reviewed', label: 'تمت المراجعة' },
  { id: 'dismissed', label: 'رفض البلاغ' },
];
const CHOICE = 'px-2 py-1 rounded-lg border-[0.5px] text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50';
const CHOICE_ON = 'bg-[#d1fae5] border-[#6ee7b7] text-[#065f46] dark:bg-holyEmerald-500/15 dark:border-holyEmerald-500/40 dark:text-holyEmerald-300';
const CHOICE_OFF = 'bg-[#faf8f2] hover:bg-[#f5f0e1] border-[#e7e0cc] text-[#57534e] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 dark:border-regalGold-500/20 dark:text-regalGold-200';
const BOX = 'w-full px-2.5 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs leading-relaxed text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#78716c] outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400 resize-none disabled:opacity-60';
const LABEL = 'text-[11px] font-bold text-[#57534e] dark:text-regalGold-200';

/** Who answered and who reviewed. The server sends the names to the founder only (reportHandlers.ts): without them, nothing. */
export interface HandledByNames { repliedBy?: string; reviewedBy?: string }
export function HandledBy({ of }: { of: HandledByNames }) {
  if (!of.repliedBy && !of.reviewedBy) return null;
  return (
    <p data-report-handled-by className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#57534e] dark:text-regalGold-200">
      {([['ردّ', of.repliedBy], ['راجعه', of.reviewedBy]] as const).map(([did, name]) => name && (
        <span key={did} className="inline-flex items-center gap-1"><UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />{did}: <bdi>{name}</bdi></span>
      ))}
    </p>
  );
}
/** After an answer of the server: the one who answered before stays when this was a review alone. */
export const handledAfter = (before: HandledByNames, done: any): HandledByNames => ({ repliedBy: done?.repliedBy ?? before.repliedBy, reviewedBy: done?.reviewedBy });

export function SavedReply({ text, repliedAt, busy, onEdit }: { text: string; repliedAt?: string; busy?: boolean; onEdit?: () => void }) {
  return (
    <div data-report-saved-reply className="rounded-xl bg-[#ecfdf5] dark:bg-holyEmerald-950/35 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">
          <MessageSquareReply className="w-3.5 h-3.5" />
          <span>رد الإدارة</span>
        </span>
        {onEdit && (
          <button
            type="button"
            disabled={busy}
            onClick={onEdit}
            data-report-edit-reply
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857] dark:text-holyEmerald-300 hover:underline cursor-pointer disabled:opacity-50"
          >
            <Edit3 className="w-3 h-3" />
            <span>تعديل الرد</span>
          </button>
        )}
      </div>
      <p className="text-xs text-[#064e3b] dark:text-regalGold-100 leading-relaxed break-words whitespace-pre-line">{text}</p>
      {repliedAt && <div className="text-[10px] text-[#047857] dark:text-regalGold-300/75">{repliedAt}</div>}
    </div>
  );
}

const CLOSE = 'min-h-9 px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer';
/** Give it key={reportId}. What was written stays in the box when sending fails. verdict: about a child, where the answer decides if an automatic stop stays, and what becomes of the evidence: what each button does. */
export function ReviewBox({ busy, onSend, verdict }: { busy: boolean; onSend: (reply: ReplyPayload) => void; verdict?: Record<ClosedStatus, string> }) {
  const [text, setText] = useState('');
  const chosen = REPLY_TEMPLATES.player.find((t) => t.text === text);
  const ready = text.trim() !== '';
  const send = (status: ClosedStatus) => onSend({ status, replyText: text, ...(chosen ? { replyTemplate: chosen.id } : {}) });
  /** A ready message that says the other thing is not sent with this answer. */
  const cannot = (status: ClosedStatus) => busy || !ready || (!!verdict && !!chosen && chosen.status !== status);
  return (
    <div data-report-review-box className="space-y-2">
      <span className={`flex items-center gap-1 ${LABEL}`}>
        <MessageSquareReply className="w-3.5 h-3.5 text-[#064e3b] dark:text-holyEmerald-400" />
        <span>الرد على من أبلغ</span>
      </span>
      <div className="flex flex-wrap gap-1" role="group" aria-label="رسائل جاهزة">
        {REPLY_TEMPLATES.player.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy}
            aria-pressed={chosen?.id === t.id}
            data-report-template={t.id}
            onClick={() => setText(t.text)}
            className={`${CHOICE} ${chosen?.id === t.id ? CHOICE_ON : CHOICE_OFF}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        maxLength={ADMIN_REPLY_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
        data-report-reply-input
        aria-label="نص الرد"
        placeholder="اختر رسالة جاهزة أو اكتب ردك"
        className={BOX}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="flex flex-wrap gap-1.5">
          <button type="button" disabled={cannot('reviewed')} onClick={() => send('reviewed')} data-report-action="reviewed" className={`${CLOSE} bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white`}>
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{verdict ? 'مخالفة صحيحة' : 'تمت المراجعة'}</span>
          </button>
          {verdict && (
            <button type="button" disabled={cannot('dismissed')} onClick={() => send('dismissed')} data-report-action="dismissed" className={`${CLOSE} border-[0.5px] ${CHOICE_OFF}`}>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>بلاغ غير صحيح</span>
            </button>
          )}
        </span>
        <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 tabular-nums">{text.length}/{ADMIN_REPLY_MAX}</span>
      </div>
      {verdict && (
        <ul data-report-verdict className="space-y-1 text-[11px] leading-relaxed text-[#57534e] dark:text-regalGold-200">
          <li><b>مخالفة صحيحة:</b> {verdict.reviewed}</li>
          <li><b>بلاغ غير صحيح:</b> {verdict.dismissed}</li>
        </ul>
      )}
    </div>
  );
}

export default function ReportReplyBox({ reportId, savedReply, repliedAt, reportStatus, busy, onSend }: {
  reportId: string;
  savedReply: string | null | undefined;
  /** Already formatted. */
  repliedAt?: string;
  reportStatus: string;
  busy: boolean;
  onSend: (reply: ReplyPayload) => void;
}) {
  const saved = (savedReply || '').trim();
  const [editing, setEditing] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<ClosedStatus>(reportStatus === 'dismissed' ? 'dismissed' : 'reviewed');

  // A reply was saved: back to showing it.
  useEffect(() => {
    setEditing(false);
    setTemplateId(null);
    setText('');
  }, [reportId, saved, repliedAt]);

  if (saved && !editing) {
    return <SavedReply text={saved} repliedAt={repliedAt} busy={busy} onEdit={() => { setText(saved); setEditing(true); }} />;
  }

  const ready = text.trim() !== '';
  const send = () => {
    if (!ready || busy) return;
    onSend({
      status,
      ...(templateId ? { replyTemplate: templateId } : {}),
      replyText: text,
    });
  };

  return (
    <div data-report-reply-editor className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1 ${LABEL}`}>
          <MessageSquareReply className="w-3.5 h-3.5 text-[#064e3b] dark:text-holyEmerald-400" />
          <span>الرد على البلاغ</span>
        </span>
        {editing && (
          <button type="button" onClick={() => setEditing(false)} className="text-[11px] font-bold text-[#78716c] hover:text-[#1c1917] dark:text-regalGold-300 cursor-pointer">
            إلغاء
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="قوالب الرد">
        {REPLY_TEMPLATES.question.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy}
            aria-pressed={templateId === t.id}
            data-report-template={t.id}
            onClick={() => {
              setTemplateId(t.id);
              setText(t.text);
              setStatus(t.status);
            }}
            className={`${CHOICE} ${templateId === t.id ? CHOICE_ON : CHOICE_OFF}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <textarea
        rows={3}
        maxLength={ADMIN_REPLY_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
        data-report-reply-input
        aria-label="نص الرد"
        placeholder="اختر قالباً أو اكتب الرد"
        className={BOX}
      />
      <div className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 tabular-nums">{text.length}/{ADMIN_REPLY_MAX}</div>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="حالة البلاغ بعد الرد">
        <span className={LABEL}>يُغلق بحالة:</span>
        {STATUS_CHOICES.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={busy}
            aria-pressed={status === s.id}
            data-report-reply-status={s.id}
            onClick={() => setStatus(s.id)}
            className={`${CHOICE} ${status === s.id ? CHOICE_ON : CHOICE_OFF}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={busy || !ready}
        onClick={send}
        data-report-action="reply"
        className="px-3 py-1.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
      >
        <Send className="w-3 h-3" />
        <span>{saved ? 'تحديث الرد' : 'إرسال الرد'}</span>
      </button>
    </div>
  );
}
