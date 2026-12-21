/**
 * "بلّغ عن خطأ في السؤال": the small flag at the top of a results screen and its bottom sheet
 * (same look as components/profile/PlayerSafetySheets.tsx). Only on results screens, never while
 * a question is on screen. Hidden when no question of the game can be reported.
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, ChevronDown, Flag, Loader2, X } from 'lucide-react';
import {
  QUESTION_NOTE_MAX,
  QUESTION_REPORT_REASONS,
  QUESTION_REPORT_REASON_LABELS,
  questionOptionLabel,
  reportQuestion,
  type QuestionReportReason,
  type ReportableQuestion,
} from '../../lib/questionReports';

export const QUESTION_REPORT_TITLE = 'بلّغ عن خطأ في السؤال';
const LABEL = 'block text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 mb-1.5';
const FIELD =
  'w-full rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400';
const PRIMARY =
  'w-full py-3 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export function QuestionReportForm({ questions, onClose }: { questions: ReportableQuestion[]; onClose: () => void }) {
  const [selected, setSelected] = useState(questions.length === 1 ? '0' : '');
  const [reason, setReason] = useState<QuestionReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const question = selected === '' ? undefined : questions[Number(selected)];

  const send = async () => {
    if (!question || !reason || sending) return;
    setSending(true);
    setError(null);
    const r = await reportQuestion(question, reason, note);
    setSending(false);
    if (!r.ok) return setError(r.message);
    setSent((prev) => [...prev, question.questionId]);
    setDone(true);
  };

  const another = () => {
    setSelected('');
    setReason(null);
    setNote('');
    setError(null);
    setDone(false);
  };

  if (done) {
    return (
      <div className="text-center py-2" data-question-report-done>
        <CheckCircle2 className="w-10 h-10 text-[#065f46] dark:text-holyEmerald-400 mx-auto mb-2" />
        <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 mb-4">شكراً لك، وصل بلاغك للإدارة</p>
        <div className="flex gap-2">
          {sent.length < questions.length && (
            <button type="button" onClick={another} className="flex-1 py-3 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer">
              الإبلاغ عن سؤال آخر
            </button>
          )}
          <button type="button" onClick={onClose} className={`${PRIMARY} flex-1`}>تم</button>
        </div>
      </div>
    );
  }

  return (
    <div data-question-report-form>
      <label htmlFor="question-report-question" className={LABEL}>السؤال</label>
      <div className="relative mb-2">
        <select
          id="question-report-question"
          value={selected}
          onChange={(e) => { setSelected(e.target.value); setError(null); }}
          className={`${FIELD} appearance-none pr-3 pl-9 py-2.5 truncate cursor-pointer`}
        >
          <option value="" disabled>اختر السؤال</option>
          {questions.map((q, i) => (
            <option key={q.questionId} value={String(i)} disabled={sent.includes(q.questionId)}>
              {questionOptionLabel(q, i)}{sent.includes(q.questionId) ? ' - تم الإبلاغ' : ''}
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#78716c] pointer-events-none" />
      </div>
      {question && (
        <p data-question-report-text className="text-sm leading-relaxed text-[#57534e] dark:text-regalGold-200 mb-3 max-h-24 overflow-y-auto break-words">
          {question.text}
        </p>
      )}

      <p className={LABEL}>سبب البلاغ</p>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {QUESTION_REPORT_REASONS.map((value) => (
          <button
            key={value}
            type="button"
            data-question-report-reason={value}
            onClick={() => setReason(value)}
            aria-pressed={reason === value}
            className={`py-2.5 rounded-xl text-xs font-bold border-[0.5px] transition-colors cursor-pointer ${
              reason === value
                ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46] text-[#065f46] dark:text-holyEmerald-400'
                : 'bg-white dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200'
            }`}
          >
            {QUESTION_REPORT_REASON_LABELS[value]}
          </button>
        ))}
      </div>

      <label htmlFor="question-report-note" className={LABEL}>ملاحظة (اختيارية)</label>
      <textarea
        id="question-report-note"
        value={note}
        maxLength={QUESTION_NOTE_MAX}
        onChange={(e) => setNote(e.target.value.slice(0, QUESTION_NOTE_MAX))}
        rows={3}
        placeholder="اشرح الخطأ أو حدّد مكانه"
        className={`${FIELD} px-3 py-2.5 resize-none`}
      />
      <div className="text-left text-[11px] text-[#a8a29e] tabular-nums mb-3" data-question-report-counter>{note.length}/{QUESTION_NOTE_MAX}</div>
      {error && <p className="text-xs font-bold text-[#b91c1c] dark:text-rose-400 mb-2" role="alert" data-question-report-error>{error}</p>}
      <button type="button" onClick={send} disabled={!question || !reason || sending} className={PRIMARY}>
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flag className="w-4 h-4" />}
        <span>إرسال البلاغ</span>
      </button>
    </div>
  );
}

export function QuestionReportButton({ questions, className = '', onOpen }: {
  questions: ReportableQuestion[];
  className?: string;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (!questions.length) return null;
  return (
    <>
      <button
        type="button"
        data-question-report-open
        onClick={() => { onOpen?.(); setOpen(true); }}
        title={QUESTION_REPORT_TITLE}
        aria-label={QUESTION_REPORT_TITLE}
        className={`w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#b91c1c] flex items-center justify-center shrink-0 cursor-pointer ${className}`}
      >
        <Flag className="w-4 h-4" />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/40" onClick={() => setOpen(false)} dir="rtl">
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={QUESTION_REPORT_TITLE}
            className="w-full max-w-md bg-white dark:bg-obsidian-900 rounded-t-[20px] sm:rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl max-h-[88dvh] overflow-y-auto text-right"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                <Flag className="w-4 h-4 text-[#b91c1c] dark:text-rose-400" />
                <span>{QUESTION_REPORT_TITLE}</span>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <QuestionReportForm questions={questions} onClose={() => setOpen(false)} />
          </motion.div>
        </div>,
        document.body
      )}
    </>
  );
}
