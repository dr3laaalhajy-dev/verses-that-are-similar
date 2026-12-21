/**
 * The look of the solo challenge (question, answers, result), taken from the settings screen:
 * white cards, thin borders, colored icon squares. Group rooms keep their own look and do not use
 * this file. Presentational only: no points, no game rules.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { BookOpen, CheckCircle2, ListChecks, Mic, Snowflake, Timer, Trophy, X, XCircle } from 'lucide-react';
import { HubBadge } from '../hub/HubList';

export const SOLO_CARD =
  'bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
export const SOLO_TEXT = 'text-[#1c1917] dark:text-regalGold-100';
export const SOLO_MUTED = 'text-[#78716c] dark:text-regalGold-300/75';
export const SOLO_PRIMARY_BUTTON =
  'w-full py-3 rounded-2xl text-sm font-medium bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer';
export const SOLO_SECONDARY_BUTTON =
  'w-full py-3 rounded-2xl text-sm font-medium bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer';

/** Boxes for a right / wrong answer (question screen and the answers review). */
export const SOLO_RIGHT_BOX =
  'bg-[#ecfdf5] border-[#a7f3d0] text-[#064e3b] dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200';
export const SOLO_WRONG_BOX =
  'bg-[#fef2f2] border-[#fecaca] text-[#991b1b] dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200';

const isHard = (level?: string) => level === 'hard' || level === 'صعب';
const isEasy = (level?: string) => level === 'easy' || level === 'سهل';

/** row: all side by side. pairs: two per line. lines: one per line (very long answers). */
export type SoloAnswersLayout = 'row' | 'pairs' | 'lines';

/**
 * The layout when the screen is wider than tall (portrait is always one per line, see
 * SOLO_ANSWERS_GRID). `widest` is the longest answer written on one line; `roomFor(n)` is the text
 * width inside a box when n boxes share a line.
 */
export function pickAnswersLayout(widest: number, count: number, roomFor: (perLine: number) => number): SoloAnswersLayout {
  if (widest <= roomFor(count)) return 'row';
  return widest <= roomFor(2) * 2 ? 'pairs' : 'lines'; // up to about two lines of text in a box
}

/**
 * Measures the answers with the real font and size, so the layout follows the screen and the
 * player's font settings. Mark each answer box with data-answer and its text with data-answer-text.
 */
export function useAnswersLayout(texts: string[]) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<SoloAnswersLayout>('pairs');
  const key = texts.join('|');

  const measure = useCallback(() => {
    const grid = gridRef.current;
    const box = grid?.querySelector<HTMLElement>('[data-answer]');
    if (!grid || !box || !grid.clientWidth) return;
    const spans = Array.from(grid.querySelectorAll<HTMLElement>('[data-answer-text]'));
    const px = (v: string) => parseFloat(v) || 0;
    const cs = getComputedStyle(box);
    const gap = px(getComputedStyle(grid).columnGap);
    const roomFor = (n: number) =>
      (grid.clientWidth - gap * (n - 1)) / n -
      px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth);
    const widest = Math.max(...spans.map((s) => {
      const before = s.style.cssText;
      s.style.cssText = 'width:max-content;max-width:none;flex:none;white-space:nowrap';
      const width = s.offsetWidth;
      s.style.cssText = before;
      return width;
    }));
    setLayout(pickAnswersLayout(widest + 1, spans.length, roomFor));
  }, []);

  useLayoutEffect(measure, [measure, key]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    const fonts = document.fonts;
    fonts?.addEventListener?.('loadingdone', measure);
    return () => {
      observer.disconnect();
      fonts?.removeEventListener?.('loadingdone', measure);
    };
  }, [measure]);

  return { gridRef, layout };
}

/** Portrait: always one answer per line. Landscape: by the layout. */
export const SOLO_ANSWERS_GRID: Record<SoloAnswersLayout, string> = {
  row: 'grid grid-cols-1 landscape:grid-cols-[repeat(var(--answers),minmax(0,1fr))] gap-2 w-full',
  pairs: 'grid grid-cols-1 landscape:grid-cols-2 gap-2 w-full',
  lines: 'grid grid-cols-1 gap-2 w-full',
};

function SoloTimer({ seconds, frozen, frozenSeconds }: { seconds: number; frozen: boolean; frozenSeconds: number }) {
  const low = !frozen && seconds <= 5;
  const tone = frozen
    ? 'bg-[#e0f2fe] text-[#0369a1] dark:bg-sky-500/15 dark:text-sky-300'
    : low
      ? 'bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300 animate-pulse'
      : 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-500/15 dark:text-emerald-300';
  const Icon = frozen ? Snowflake : Timer;
  return (
    <span data-solo-timer className={`h-10 px-3 rounded-xl flex items-center gap-1.5 text-base font-bold tabular-nums shrink-0 ${tone}`}>
      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
      <span>{frozen ? frozenSeconds : seconds}</span>
      <span className="text-[11px] font-medium">{frozen ? 'مجمّد' : 'ثانية'}</span>
    </span>
  );
}

/**
 * Top card: which challenge, which question, the points, the timer, then the help buttons and skip.
 * On a phone held sideways it becomes one line, so the answers stay on the screen.
 */
export function SoloChallengeHeader({ mode, title, index, total, points, level, timer, children, onSkip }: {
  mode?: string;
  title: string;
  index: number;
  total: number;
  points: number;
  level?: string;
  timer?: { seconds: number; frozen: boolean; frozenSeconds: number } | null;
  /** The help buttons. */
  children?: React.ReactNode;
  onSkip?: () => void;
}) {
  const Icon = mode === 'audio' ? Mic : mode === 'surah' ? BookOpen : ListChecks;
  return (
    <div data-solo-header className={`${SOLO_CARD} p-3 flex flex-col gap-2.5 [@media(orientation:landscape)_and_(max-height:500px)]:flex-row [@media(orientation:landscape)_and_(max-height:500px)]:items-center [@media(orientation:landscape)_and_(max-height:500px)]:p-2`}>
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <span aria-hidden="true" className="[@media(orientation:landscape)_and_(max-height:500px)]:hidden w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#d1fae5] text-[#065f46] dark:bg-obsidian-800 dark:text-emerald-300">
          <Icon className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
            <h1 className={`text-[15px] font-medium ${SOLO_TEXT}`}>{title}</h1>
            {level && (
              isHard(level) ? (
                <span className="text-[11px] px-2 py-0.5 rounded-lg whitespace-nowrap bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300">صعب (20ث)</span>
              ) : (
                <HubBadge tone={isEasy(level) ? 'emerald' : 'amber'}>{isEasy(level) ? 'سهل (10ث)' : 'متوسط (15ث)'}</HubBadge>
              )
            )}
          </div>
          <p className={`text-xs mt-0.5 tabular-nums ${SOLO_MUTED}`}>السؤال {index + 1} من {total} · {points} نقطة</p>
        </div>
        {timer && <SoloTimer {...timer} />}
      </div>
      <div className="[@media(orientation:landscape)_and_(max-height:500px)]:hidden h-1.5 rounded-full bg-[#f5f5f4] dark:bg-obsidian-800 overflow-hidden" aria-hidden="true">
        <div className="h-full rounded-full bg-[#064e3b] dark:bg-emerald-500 transition-all" style={{ width: `${Math.min(100, ((index + 1) / total) * 100)}%` }} />
      </div>
      {(children || onSkip) && (
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {children}
          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              title="تخطي السؤال"
              aria-label="تخطي السؤال"
              className="ms-auto h-9 px-2.5 rounded-xl text-xs font-medium text-[#b91c1c] dark:text-rose-300 bg-[#fee2e2] hover:bg-[#fecaca] dark:bg-rose-500/15 dark:hover:bg-rose-500/25 flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <X className="hidden md:block w-4 h-4" aria-hidden="true" />
              <span>تخطي</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** One help button with how many the player has. */
export function soloHelpClass(active: boolean) {
  return `h-9 px-2 md:px-3 rounded-xl border-[0.5px] text-xs font-medium flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
    active
      ? 'bg-[#d1fae5] border-[#065f46]/30 text-[#065f46] dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300'
      : 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-100 dark:hover:bg-obsidian-800'
  }`;
}

export function SoloHelpCount({ count }: { count: number }) {
  return (
    <span className="min-w-5 px-1.5 py-0.5 rounded-md text-[11px] text-center tabular-nums bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300">
      {count}
    </span>
  );
}

/** A small window over the question (same shape as the report window): bottom sheet on phones. */
export function SoloSheet({ title, icon, onClose, children }: {
  title: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose} dir="rtl">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md bg-white dark:bg-obsidian-900 rounded-t-[20px] sm:rounded-[20px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl max-h-[88dvh] overflow-y-auto text-right"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className={`flex items-center gap-2 text-sm font-bold ${SOLO_TEXT}`}>
            <span className="text-[#065f46] dark:text-emerald-300" aria-hidden="true">{icon}</span>
            {title}
          </span>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] flex items-center justify-center shrink-0 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </div>,
    document.body
  );
}

/** Under the answers: right or wrong, and the right answer. */
export function SoloVerdict({ correct, children }: { correct: boolean; children: React.ReactNode }) {
  const Icon = correct ? CheckCircle2 : XCircle;
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      role="status"
      data-solo-verdict={correct ? 'right' : 'wrong'}
      className={`w-full p-3.5 rounded-2xl border-[0.5px] text-right flex items-start gap-2.5 ${correct ? SOLO_RIGHT_BOX : SOLO_WRONG_BOX}`}
    >
      <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <b className="block text-sm font-bold">{correct ? 'إجابة صحيحة! أحسنت' : 'إجابة غير صحيحة'}</b>
        <div className="mt-1 text-xs text-[#57534e] dark:text-regalGold-200">{children}</div>
      </div>
    </motion.div>
  );
}

/** After a solved question that waits for the player (daily, recitation): tafsir, then go on. */
export function SoloSolvedCard({ text, onTafsir, daily, onFinishDaily, onNext }: {
  text: string;
  onTafsir?: () => void;
  daily: boolean;
  onFinishDaily: () => void;
  onNext: () => void;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} data-solo-solved className={`${SOLO_CARD} w-full p-4 space-y-3`}>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#fef3c7] text-[#92400e] dark:bg-obsidian-800 dark:text-amber-300">
          <Trophy className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <h3 className={`text-[15px] font-medium ${SOLO_TEXT}`}>فتح الله عليك!</h3>
          <p className={`text-xs mt-0.5 leading-relaxed ${SOLO_MUTED}`}>{text}</p>
        </div>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        {daily ? (
          <button type="button" onClick={onFinishDaily} className={SOLO_PRIMARY_BUTTON}>
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>إنهاء التحدي اليومي</span>
          </button>
        ) : (
          <button type="button" onClick={onNext} className={SOLO_PRIMARY_BUTTON}>التحدي التالي</button>
        )}
        {!daily && onTafsir && (
          <button type="button" onClick={onTafsir} className={SOLO_SECONDARY_BUTTON}>
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>عرض التفسير</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
