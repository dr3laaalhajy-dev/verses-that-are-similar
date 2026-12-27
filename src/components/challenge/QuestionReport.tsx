/**
 * "إبلاغ": the red button at the top of a results screen and its bottom sheet. In a room it asks
 * "لاعب" or "سؤال"; a player is reported with the profile's own form (PlayerSafetySheets.tsx).
 * Only on results screens, never while a question is on screen. Hidden when nothing of the game
 * can be reported.
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, Flag, HelpCircle, Loader2, UserX, X } from 'lucide-react';
import { ReportPlayerForm, type SafetyTarget } from '../profile/PlayerSafetySheets';
import {
  QUESTION_NOTE_MAX,
  QUESTION_REPORT_REASONS,
  QUESTION_REPORT_REASON_LABELS,
  isQuranQuestion,
  questionOptionLabel,
  quranDisplay,
  reportQuestion,
  type QuestionReportReason,
  type ReportableQuestion,
} from '../../lib/questionReports';
import { useBackLayer } from '../../lib/backLayers';

export const QUESTION_REPORT_TITLE = 'بلّغ عن خطأ في السؤال';
const LABEL = 'block text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 mb-1.5';
const FIELD =
  'w-full rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400';
const PRIMARY =
  'w-full py-3 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export function QuestionReportForm({ questions, roomId, onClose }: { questions: ReportableQuestion[]; roomId?: string; onClose: () => void }) {
  const [selected, setSelected] = useState(questions.length === 1 ? '0' : '');
  const [reason, setReason] = useState<QuestionReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const isQuran = (q: ReportableQuestion) => isQuranQuestion(q.source, q.questionId);
  const question = selected === '' ? undefined : questions[Number(selected)];

  const send = async () => {
    if (!question || !reason || sending) return;
    setSending(true);
    setError(null);
    const r = await reportQuestion(question, reason, note, fetch, roomId);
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
          className={`${FIELD} appearance-none pr-3 pl-9 py-2.5 truncate cursor-pointer ${questions.some(isQuran) ? 'quran-text leading-loose' : ''}`}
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
        <p
          data-question-report-text
          dir="rtl"
          className={`${isQuran(question) ? 'quran-text text-lg leading-loose max-h-36' : 'text-sm leading-relaxed max-h-24'} text-[#57534e] dark:text-regalGold-200 mb-3 overflow-y-auto break-words`}
        >
          {isQuran(question) ? quranDisplay(question.text) : question.text}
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

type Step = 'choose' | 'players' | 'question' | SafetyTarget;

const ROW =
  'w-full flex items-center gap-3 p-3 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-right text-sm font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer active:scale-[0.99] transition-transform';

/** The sheet's content: "لاعب" or "سؤال" (asked only when both are possible), then its form. */
export function ReportSteps({ questions, players, roomId, onClose }: {
  questions: ReportableQuestion[];
  players: SafetyTarget[];
  roomId?: string;
  onClose: () => void;
}) {
  const first: Step = !players.length ? 'question' : !questions.length ? 'players' : 'choose';
  const [step, setStep] = useState<Step>(first);
  const player = typeof step === 'object' ? step : null;
  const title =
    player ? `إبلاغ عن ${player.name || player.username}`
    : step === 'players' ? 'إبلاغ عن لاعب'
    : step === 'question' ? QUESTION_REPORT_TITLE
    : 'إبلاغ';

  return (
    <>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
          {step === first ? (
            <Flag className="w-4 h-4 shrink-0 text-[#b91c1c] dark:text-rose-400" />
          ) : (
            <button
              type="button"
              data-report-back
              onClick={() => setStep(player ? 'players' : first)}
              aria-label="رجوع"
              className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          <span className="truncate">{title}</span>
        </div>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] flex items-center justify-center shrink-0 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>

      {step === 'choose' && (
        <div className="space-y-2" data-report-choose>
          <button type="button" data-report-choice="player" onClick={() => setStep('players')} className={ROW}>
            <UserX className="w-5 h-5 text-[#b91c1c] dark:text-rose-400 shrink-0" />
            <span className="flex-1">إبلاغ عن لاعب</span>
            <ChevronLeft className="w-4 h-4 text-[#a8a29e] shrink-0" />
          </button>
          <button type="button" data-report-choice="question" onClick={() => setStep('question')} className={ROW}>
            <HelpCircle className="w-5 h-5 text-[#b91c1c] dark:text-rose-400 shrink-0" />
            <span className="flex-1">إبلاغ عن سؤال</span>
            <ChevronLeft className="w-4 h-4 text-[#a8a29e] shrink-0" />
          </button>
        </div>
      )}
      {step === 'players' && (
        <div className="space-y-2" data-report-players>
          <p className={LABEL}>اختر اللاعب</p>
          {players.map((p) => (
            <button key={p.id} type="button" data-report-player={p.id} onClick={() => setStep(p)} className={ROW}>
              <span className="flex-1 min-w-0 truncate">{p.name || p.username}</span>
              <ChevronLeft className="w-4 h-4 text-[#a8a29e] shrink-0" />
            </button>
          ))}
        </div>
      )}
      {player && <ReportPlayerForm key={player.id} target={player} roomId={roomId} onClose={onClose} />}
      {step === 'question' && <QuestionReportForm questions={questions} roomId={roomId} onClose={onClose} />}
    </>
  );
}

export function QuestionReportButton({ questions, players = [], roomId, className = '', onOpen }: {
  questions: ReportableQuestion[];
  /** The other players of the room; none in solo and daily. */
  players?: SafetyTarget[];
  /** The room just played; none in solo and daily. */
  roomId?: string;
  className?: string;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  if (!questions.length && !players.length) return null;
  return (
    <>
      <button
        type="button"
        data-question-report-open
        onClick={() => { onOpen?.(); setOpen(true); }}
        className={`h-9 px-3 rounded-xl bg-[#b91c1c] hover:bg-[#991b1b] text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer ${className}`}
      >
        <Flag className="w-4 h-4" />
        <span>إبلاغ</span>
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/40" onClick={() => setOpen(false)} dir="rtl">
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="إبلاغ"
            className="w-full max-w-md bg-white dark:bg-obsidian-900 rounded-t-[20px] sm:rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl max-h-[88dvh] overflow-y-auto text-right"
          >
            <ReportSteps questions={questions} players={players} roomId={roomId} onClose={() => setOpen(false)} />
          </motion.div>
        </div>,
        document.body
      )}
    </>
  );
}
