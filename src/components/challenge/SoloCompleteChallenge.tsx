/** "أكمل الآية" in the solo challenge: same props and behaviour as CompleteChallengeUI (rooms), new look. */
import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle } from 'lucide-react';
import { renderQuranText } from '../../utils/quranUtils';
import { superNormalizeArabic } from '../../utils/challengeHelpers';
import type { CompleteChallengeUIProps } from './CompleteChallengeUI';
import { SOLO_CARD, SOLO_PRIMARY_BUTTON, SoloSolvedCard, SoloVerdict, SOLO_ANSWERS_GRID, useAnswersLayout } from './soloUi';

const ANSWER_LOOK = {
  idle: 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917] hover:border-[#065f46]/40 hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-100 dark:hover:bg-obsidian-800',
  selected: 'bg-[#ecfdf5] border-[#064e3b] text-[#064e3b] dark:bg-emerald-500/10 dark:border-emerald-500 dark:text-emerald-200',
  right: 'bg-[#d1fae5] border-[#059669] text-[#064e3b] dark:bg-emerald-500/20 dark:border-emerald-500 dark:text-emerald-200',
  wrong: 'bg-[#fee2e2] border-[#dc2626] text-[#991b1b] dark:bg-rose-500/20 dark:border-rose-500 dark:text-rose-200',
  rest: 'bg-[#faf8f2] border-[#e7e0cc] text-[#78716c] opacity-60 dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-300',
} as const;

export const SoloCompleteChallenge: React.FC<CompleteChallengeUIProps> = ({
  verseText,
  options,
  selectedOption,
  onOptionSelect,
  onConfirm,
  feedback,
  isComplete,
  challengeMode,
  saveScore,
  KEYWORD,
  score = 0,
  setDailyCompleted,
  updateStatsAfterWin,
  handlePromptNextChallenge,
  onViewTafsir,
  currentChallenge,
  onFinishDaily,
  correctText,
  eliminatedIndices,
}) => {
  const { gridRef, layout } = useAnswersLayout(options.map((o: any) => String(o?.text ?? '')));

  const selectedText = selectedOption ? (typeof selectedOption === 'object' ? selectedOption.text : selectedOption) : null;
  const matchesCorrect = (text: string) => Boolean(correctText && superNormalizeArabic(text) === superNormalizeArabic(correctText));
  const answeredRight = Boolean(selectedOption && (selectedOption.isCorrect || matchesCorrect(selectedText)));
  const firstVerse = currentChallenge?.verses?.[0];

  const finishDaily = () => {
    if (saveScore && KEYWORD) saveScore(KEYWORD, score);
    localStorage.setItem('quran_daily_completed', new Date().toISOString().split('T')[0]);
    setDailyCompleted?.(true);
    updateStatsAfterWin?.();
    onFinishDaily?.();
  };

  return (
    <div className="space-y-3 w-full">
      <div className={`${SOLO_CARD} p-3 sm:p-4 space-y-2.5`}>
        <div data-solo-question className="quran-text leading-loose text-center text-xl sm:text-2xl lg:text-3xl font-bold text-[#064e3b] dark:text-emerald-300 break-words">
          {renderQuranText(verseText)}
        </div>

        <div
          ref={gridRef}
          data-solo-answers={layout}
          className={SOLO_ANSWERS_GRID[layout]}
          style={{ '--answers': Math.max(options.length, 1) } as React.CSSProperties}
        >
          {options.map((opt: any, idx: number) => {
            const eliminated = Array.isArray(eliminatedIndices) && eliminatedIndices.includes(idx);
            const isSelected = selectedOption === opt || (selectedText !== null && selectedText === opt.text);
            const isRight = Boolean(opt.isCorrect) || matchesCorrect(opt.text);
            const look = feedback
              ? isRight ? 'right' : isSelected ? 'wrong' : 'rest'
              : isSelected ? 'selected' : 'idle';
            const Mark = look === 'right' ? CheckCircle2 : look === 'wrong' ? XCircle : null;
            return (
              <button
                key={idx}
                type="button"
                data-answer={look}
                disabled={feedback || eliminated}
                aria-hidden={eliminated || undefined}
                aria-pressed={isSelected}
                onClick={() => onOptionSelect(opt)}
                className={`relative min-w-0 min-h-12 px-5 py-1 rounded-2xl border-[1.5px] flex items-center justify-center text-center transition-colors ${
                  eliminated ? 'invisible' : feedback ? '' : 'cursor-pointer active:scale-[0.99]'
                } ${ANSWER_LOOK[look]}`}
              >
                {Mark && <Mark className="absolute top-1.5 right-1 w-3.5 h-3.5" aria-hidden="true" />}
                <span data-answer-text className="quran-text text-lg sm:text-xl font-bold leading-[1.8] min-w-0 max-w-full break-words">
                  {renderQuranText(opt.text)}
                </span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <SoloVerdict correct={answeredRight}>
            <span>الإجابة الصحيحة (تكملة الآية):</span>
            <strong className="quran-text block text-lg font-bold leading-loose text-[#064e3b] dark:text-emerald-200 break-words">
              {correctText || options.find((o: any) => o.isCorrect)?.text || ''}
            </strong>
            {firstVerse?.surah && (
              <span className="block">سورة {firstVerse.surah}{firstVerse.juz ? ` · الجزء ${firstVerse.juz}` : ''}</span>
            )}
          </SoloVerdict>
        )}

        {selectedOption && !feedback && (
          <motion.button type="button" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onClick={onConfirm} className={SOLO_PRIMARY_BUTTON}>
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>تأكيد الإجابة</span>
          </motion.button>
        )}
      </div>

      {isComplete && (
        <SoloSolvedCard
          text="أحسنت التوقع، إجابة صحيحة بارك الله فيك."
          daily={challengeMode === 'daily'}
          onFinishDaily={finishDaily}
          onTafsir={onViewTafsir && (() => {
            if (firstVerse) onViewTafsir(firstVerse.surah_number, firstVerse.verse_number, firstVerse.text);
          })}
          onNext={() => {
            handlePromptNextChallenge?.();
            updateStatsAfterWin?.();
          }}
        />
      )}
    </div>
  );
};

export default SoloCompleteChallenge;
