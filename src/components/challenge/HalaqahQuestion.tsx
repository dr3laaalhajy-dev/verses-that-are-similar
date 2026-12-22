/** One question of the halaqah: the ayah on one side, the answers on the other, so that a phone shows it all. */
import React, { useState } from 'react';
import { ArrowLeft, Check, Lightbulb, List, X } from 'lucide-react';
import { quranData } from '../../services/QuranRepository';
import { normalizeSurahName } from '../../utils/arabic';
import { renderQuranText } from '../../utils/quranUtils';
import { filterSurahNames } from '../../utils/surahPicker';
import { CARD, COLUMN, PRIMARY, SOFT, Tile, TWO_COLUMNS } from './HalaqahFrame';
import type { SurahFeedbackData } from './SurahChallengeUI';

const RIGHT = 'border-[#059669] bg-[#d1fae5] text-[#065f46]';
const WRONG = 'border-[#dc2626] bg-[#fee2e2] text-[#b91c1c]';
const PLAIN = 'border-[#e7e0cc] dark:border-obsidian-600 bg-white dark:bg-obsidian-900';
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

export const withSurah = (name: string) => (name.startsWith('سورة') ? name : `سورة ${name}`);

export interface QuestionSideProps {
  prompt: string;
  verseText: string;
  /** null until answered. */
  correct: boolean | null;
  /** Shown with the result: the answer and where it is. */
  answer?: React.ReactNode;
  nextLabel: string;
  onNext: () => void;
  confirmDisabled: boolean;
  onConfirm: () => void;
  children: React.ReactNode;
}

export const QuestionLayout: React.FC<QuestionSideProps> = ({
  prompt, verseText, correct, answer, nextLabel, onNext, confirmDisabled, onConfirm, children,
}) => (
  <div className={TWO_COLUMNS}>
    <div className={COLUMN}>
      <div className={`${CARD} flex-1 min-h-28 [@media(min-height:600px)]:min-h-64 flex flex-col p-3.5`}>
        <div className={`text-xs ${SOFT}`}>{prompt}</div>
        <div className="my-auto py-2 text-center font-bold quran-text text-xl leading-loose [@media(min-height:600px)]:text-3xl [@media(min-height:600px)]:leading-loose">
          {renderQuranText(verseText)}
        </div>
      </div>
      {correct !== null && (
        <div role="status" className={`${CARD} shrink-0 flex items-start gap-3 p-3`}>
          <Tile tone={correct ? 'green' : 'red'}>{correct ? <Check className="w-5 h-5" /> : <X className="w-5 h-5" />}</Tile>
          <div className="flex-1 min-w-0 text-sm leading-relaxed">
            <div className="font-bold">{correct ? 'إجابة صحيحة، أحسنت' : 'إجابة غير صحيحة'}</div>
            <div className={SOFT}>{answer}</div>
          </div>
        </div>
      )}
      {correct === null ? (
        <button type="button" disabled={confirmDisabled} onClick={onConfirm} className={`${PRIMARY} shrink-0`}>تأكيد الإجابة</button>
      ) : (
        <button type="button" onClick={onNext} className={`${PRIMARY} shrink-0`}>
          <span>{nextLabel}</span>
          <ArrowLeft className="w-4 h-4" />
        </button>
      )}
    </div>
    <div className={COLUMN}>{children}</div>
  </div>
);

export interface OptionListProps {
  options: any[];
  selected: any;
  isRight: (option: any) => boolean;
  answered: boolean;
  onSelect: (option: any) => void;
}

export const OptionList: React.FC<OptionListProps> = ({ options, selected, isRight, answered, onSelect }) => (
  <div role="radiogroup" aria-label="الخيارات" className="flex-1 flex flex-col gap-2.5">
    {options.map((option, i) => {
      const chosen = selected === option;
      const right = answered && isRight(option);
      const wrong = answered && chosen && !right;
      const look = right
        ? RIGHT
        : wrong
          ? WRONG
          : chosen
            ? 'border-[#064e3b] dark:border-emerald-500 bg-white dark:bg-obsidian-900 ring-1 ring-[#064e3b] dark:ring-emerald-500'
            : `${PLAIN} ${answered ? 'opacity-55' : 'hover:border-[#065f46]/50'}`;
      return (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={chosen}
          disabled={answered}
          onClick={() => onSelect(option)}
          className={`flex-1 min-h-[52px] flex items-center gap-3 px-3 py-2 rounded-2xl border text-right transition-colors ${answered ? '' : 'cursor-pointer'} ${look}`}
        >
          <span
            aria-hidden="true"
            className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 text-sm font-bold ${
              right
                ? 'bg-[#059669] text-white'
                : wrong
                  ? 'bg-[#dc2626] text-white'
                  : chosen
                    ? 'bg-[#064e3b] dark:bg-emerald-700 text-white'
                    : 'bg-[#f5f5f4] dark:bg-obsidian-800 text-[#57534e] dark:text-zinc-300'
            }`}
          >
            {right ? <Check className="w-5 h-5" /> : wrong ? <X className="w-5 h-5" /> : LETTERS[i]}
          </span>
          <span className="flex-1 min-w-0 font-bold quran-text text-lg leading-relaxed [@media(min-height:600px)]:text-xl">{renderQuranText(option.text)}</span>
        </button>
      );
    })}
  </div>
);

export interface SurahAnswersProps {
  inputs: string[];
  onInput: (index: number, value: string) => void;
  onSubmit: () => void;
  result: SurahFeedbackData | null;
}

// The keyboard of a phone held sideways hides the question: there it opens only at the player's touch.
const hasKeyboard = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;

export const SurahAnswers: React.FC<SurahAnswersProps> = ({ inputs, onInput, onSubmit, result }) => {
  const [openFor, setOpenFor] = useState<number | null>(null);
  const names = openFor === null ? [] : filterSurahNames(inputs[openFor], quranData as any);
  const seen = new Set<string>();
  const elsewhere = (result?.outOfRangeAnswers || []).filter((item) => {
    const name = normalizeSurahName(item.surah);
    return !seen.has(name) && Boolean(seen.add(name));
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="flex-1 min-h-0 flex flex-col gap-2.5"
    >
      {inputs.map((input, i) => {
        const right = result?.correctSurahs.some((name) => normalizeSurahName(name) === normalizeSurahName(input));
        return (
          <div key={i} className={`shrink-0 flex items-center gap-1 h-[52px] ps-4 pe-1.5 rounded-2xl border ${result ? (right ? RIGHT : WRONG) : `${PLAIN} focus-within:border-[#065f46]`}`}>
            <input
              type="text"
              autoComplete="off"
              value={input}
              disabled={Boolean(result)}
              onChange={(e) => {
                onInput(i, e.target.value);
                setOpenFor(e.target.value.trim() ? i : null);
              }}
              placeholder={inputs.length > 1 ? `اسم السورة ${i + 1}` : 'ما اسم السورة؟'}
              aria-label={inputs.length > 1 ? `اسم السورة ${i + 1}` : 'اسم السورة'}
              autoFocus={i === 0 && hasKeyboard()}
              className="flex-1 min-w-0 bg-transparent outline-none text-lg font-bold"
            />
            {result ? (
              <span className="w-10 flex justify-center">{right ? <Check className="w-5 h-5" /> : <X className="w-5 h-5" />}</span>
            ) : (
              <button
                type="button"
                onClick={() => setOpenFor(openFor === i ? null : i)}
                aria-label="اختر السورة من القائمة"
                aria-expanded={openFor === i}
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#d1fae5] text-[#065f46] cursor-pointer"
              >
                <List className="w-5 h-5" />
              </button>
            )}
          </div>
        );
      })}
      {openFor !== null && !result && (
        <div role="listbox" aria-label="قائمة السور" className={`${CARD} flex-1 min-h-32 max-h-72 overflow-y-auto grid grid-cols-3 content-start gap-1.5 p-2`}>
          {names.map((surah: any) => (
            <button
              key={surah.id}
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => {
                onInput(openFor, `سورة ${surah.name}`);
                setOpenFor(null);
              }}
              className="min-h-10 px-1 rounded-[10px] text-sm font-bold bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#d1fae5] dark:hover:bg-obsidian-700 cursor-pointer"
            >
              {surah.name}
            </button>
          ))}
          {names.length === 0 && <p className={`col-span-full py-3 text-center text-sm ${SOFT}`}>لا توجد سورة بهذا الاسم</p>}
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className={`${CARD} shrink-0 flex items-start gap-3 p-3`}>
          <Tile tone="amber"><Lightbulb className="w-[18px] h-[18px]" /></Tile>
          <div className="flex-1 text-sm leading-relaxed">
            <div className="font-bold">وردت أيضاً في</div>
            <div className={SOFT}>{elsewhere.map((item) => `${withSurah(item.surah)} (${item.juzText})`).join('، ')}</div>
          </div>
        </div>
      )}
      {/* Enter sends the answer from the keyboard. */}
      <button type="submit" hidden />
    </form>
  );
};
