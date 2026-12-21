/**
 * The Islamic knowledge question ("المعلومات الإسلامية"), in the settings look: question card and
 * answer boxes that follow the screen. Used by the solo quiz and, with a confirm button, by rooms.
 * Presentational only: no points, no game rules.
 */
import React from 'react';
import { motion } from 'framer-motion';
import { BookOpen, CheckCircle2, XCircle } from 'lucide-react';
import { superNormalizeArabic } from '../../utils/challengeHelpers';
import type { CompleteChallengeUIProps } from './CompleteChallengeUI';
import {
  SOLO_ANSWERS_GRID, SOLO_CARD, SOLO_MUTED, SOLO_PRIMARY_BUTTON, SOLO_RIGHT_BOX, SOLO_TEXT, SOLO_WRONG_BOX,
  useAnswersLayout,
} from './soloUi';

/** Room questions mix types: an Islamic one has a `category/topic/level#n` key or an id from 990000. */
export function isIslamicQuestion(q: any): boolean {
  return Boolean(q) && (/\/.+#\d+$/.test(String(q.sourceKey ?? '')) || Number(q.id) >= 990000);
}

/** Interface font, with the verses between ﴿ ﴾ in the Quran font. */
export function IslamicText({ text }: { text: string }) {
  return (
    <>
      {String(text ?? '').split(/(﴿[^﴾]*﴾)/).map((part, i) => (
        part.startsWith('﴿') ? <span key={i} className="quran-text">{part}</span> : <React.Fragment key={i}>{part}</React.Fragment>
      ))}
    </>
  );
}

const LOOK = {
  idle: 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917] hover:border-[#065f46]/40 hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-100 dark:hover:bg-obsidian-800',
  selected: 'bg-[#ecfdf5] border-[#064e3b] text-[#064e3b] dark:bg-emerald-500/10 dark:border-emerald-500 dark:text-emerald-200',
  right: 'bg-[#d1fae5] border-[#059669] text-[#064e3b] dark:bg-emerald-500/20 dark:border-emerald-500 dark:text-emerald-200',
  wrong: 'bg-[#fee2e2] border-[#dc2626] text-[#991b1b] dark:bg-rose-500/20 dark:border-rose-500 dark:text-rose-200',
  rest: 'bg-[#faf8f2] border-[#e7e0cc] text-[#78716c] opacity-60 dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-300',
} as const;

export interface IslamicQuestionProps {
  label: string;
  question: string;
  options: string[];
  selected: string | null;
  /** Show which answer is right. */
  revealed: boolean;
  isRight: (option: string, index: number) => boolean;
  onSelect: (index: number) => void;
  eliminated?: number[];
  /** Rooms are always light cards on the green screen, whatever the app theme. */
  alwaysLight?: boolean;
  /** Link to the source, next to the label. */
  aside?: React.ReactNode;
  /** Only to read (the review list): plain boxes, not buttons. */
  readOnly?: boolean;
  children?: React.ReactNode;
}

export const IslamicQuestion: React.FC<IslamicQuestionProps> = ({
  label, question, options, selected, revealed, isRight, onSelect, eliminated = [], alwaysLight = false, aside, readOnly = false, children,
}) => {
  const { gridRef, layout } = useAnswersLayout(options);
  // index.css turns every .bg-white dark in dark mode, hence the arbitrary white here.
  const tone = (cls: string) => (alwaysLight ? cls.replace(/(^|\s)dark:\S+/g, '').replace('bg-white', 'bg-[#fffffe]') : cls);

  return (
    <div data-islamic-question className={tone(`${SOLO_CARD} w-full p-3.5 sm:p-5 space-y-3 text-right`)}>
      <div className="flex items-center justify-between gap-2">
        <span className={tone(`flex items-center gap-2 text-xs min-w-0 ${SOLO_MUTED}`)}>
          <span aria-hidden="true" className={tone('w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 bg-[#fef3c7] text-[#92400e] dark:bg-obsidian-800 dark:text-amber-300')}>
            <BookOpen className="w-4 h-4" />
          </span>
          <span className="truncate">{label}</span>
        </span>
        {aside}
      </div>

      <h3 className={tone(`text-lg sm:text-xl font-bold leading-relaxed break-words ${SOLO_TEXT}`)}>
        <IslamicText text={question} />
      </h3>

      <div
        ref={gridRef}
        data-solo-answers={layout}
        className={SOLO_ANSWERS_GRID[layout]}
        style={{ '--answers': Math.max(options.length, 1) } as React.CSSProperties}
      >
        {options.map((text, idx) => {
          const gone = eliminated.includes(idx);
          const isSelected = selected !== null && selected === text;
          const look = revealed
            ? isRight(text, idx) ? 'right' : isSelected ? 'wrong' : 'rest'
            : isSelected ? 'selected' : 'idle';
          const Mark = look === 'right' ? CheckCircle2 : look === 'wrong' ? XCircle : null;
          const Box: React.ElementType = readOnly ? 'div' : 'button';
          const buttonProps = readOnly ? {} : {
            type: 'button' as const, disabled: revealed || gone, 'aria-pressed': isSelected, onClick: () => onSelect(idx),
          };
          return (
            <Box
              key={idx}
              data-answer={look}
              aria-hidden={gone || undefined}
              {...buttonProps}
              className={`relative min-w-0 min-h-12 px-6 py-2 rounded-2xl border-[1.5px] flex items-center justify-center text-center transition-colors ${
                gone ? 'invisible' : revealed || readOnly ? '' : 'cursor-pointer active:scale-[0.99]'
              } ${tone(LOOK[look])}`}
            >
              {Mark && <Mark className="absolute top-1.5 right-1.5 w-4 h-4" aria-hidden="true" />}
              <span data-answer-text className="text-[15px] sm:text-base font-medium leading-relaxed min-w-0 max-w-full break-words">
                <IslamicText text={text} />
              </span>
            </Box>
          );
        })}
      </div>
      {children}
    </div>
  );
};

/** The same question in a room: same props and behaviour as CompleteChallengeUI. */
export const IslamicRoomQuestion: React.FC<CompleteChallengeUIProps> = ({
  verseText, options, selectedOption, onOptionSelect, onConfirm, feedback, correctText, eliminatedIndices,
}) => {
  const matches = (text: string) => Boolean(correctText && superNormalizeArabic(text) === superNormalizeArabic(correctText));
  const selected = selectedOption ? String(typeof selectedOption === 'object' ? selectedOption.text : selectedOption) : null;
  const answeredRight = Boolean(selectedOption && (selectedOption.isCorrect || matches(selected || '')));
  const right = correctText || options.find((o: any) => o.isCorrect)?.text || '';
  const VerdictIcon = answeredRight ? CheckCircle2 : XCircle;

  return (
    <div className="w-full space-y-3">
      <IslamicQuestion
        label="معلومات إسلامية"
        question={verseText}
        options={options.map((o: any) => String(o?.text ?? ''))}
        selected={selected}
        revealed={feedback}
        isRight={(text, i) => Boolean(options[i]?.isCorrect) || matches(text)}
        onSelect={(i) => onOptionSelect(options[i])}
        eliminated={eliminatedIndices}
        alwaysLight
      >
        {feedback && (
          <div
            role="status"
            data-solo-verdict={answeredRight ? 'right' : 'wrong'}
            className={`w-full p-3 rounded-2xl border-[0.5px] flex items-start gap-2.5 ${(answeredRight ? SOLO_RIGHT_BOX : SOLO_WRONG_BOX).replace(/(^|\s)dark:\S+/g, '')}`}
          >
            <VerdictIcon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0 text-sm">
              <b className="block font-bold">{answeredRight ? 'إجابة صحيحة! أحسنت' : 'إجابة غير صحيحة'}</b>
              {!answeredRight && right && (
                <span className="block mt-1 text-[#57534e]">الإجابة الصحيحة: <b className="text-[#064e3b]"><IslamicText text={right} /></b></span>
              )}
            </div>
          </div>
        )}
        {selectedOption && !feedback && (
          <motion.button type="button" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onClick={onConfirm} className={SOLO_PRIMARY_BUTTON}>
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>تأكيد الإجابة</span>
          </motion.button>
        )}
      </IslamicQuestion>
    </div>
  );
};
