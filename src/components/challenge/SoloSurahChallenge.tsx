/** "ما اسم السورة؟" in the solo challenge: same props and behaviour as SurahChallengeUI (rooms), new look. */
import React from 'react';
import { CheckCircle2, Lightbulb, List, Loader2, XCircle } from 'lucide-react';
import { renderQuranText } from '../../utils/quranUtils';
import { normalizeSurahName } from '../../utils/arabic';
import { quranData } from '../../services/QuranRepository';
import { filterSurahNames } from '../../utils/surahPicker';
import type { SurahChallengeUIProps } from './SurahChallengeUI';
import { SOLO_CARD, SOLO_MUTED, SOLO_PRIMARY_BUTTON, SoloSolvedCard, SoloVerdict } from './soloUi';

const withSurah = (name: string) => (name.startsWith('سورة') ? name : `سورة ${name}`);

export const SoloSurahChallenge: React.FC<SurahChallengeUIProps> = ({
  verseText,
  inputs,
  onInputChange,
  onSubmit,
  feedback,
  isComplete,
  updateStatsAfterWin,
  handlePromptNextChallenge,
  onViewTafsir,
  currentChallenge,
  surahFeedbackData,
}) => {
  // Which box the surah list is open for (a <datalist> alone shows nothing on most phones).
  const [pickerFor, setPickerFor] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (feedback) setPickerFor(null);
  }, [feedback]);

  const alsoIn = React.useMemo(() => {
    const seen = new Set<string>();
    return (surahFeedbackData?.outOfRangeAnswers || []).filter((item) => {
      const name = normalizeSurahName(item.surah);
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }, [surahFeedbackData?.outOfRangeAnswers]);

  const picks = !feedback && pickerFor !== null && pickerFor < inputs.length
    ? filterSurahNames(inputs[pickerFor], quranData as any)
    : null;
  const firstVerse = currentChallenge?.verses?.[0];

  return (
    <div className="space-y-3 w-full">
      <div className={`${SOLO_CARD} p-4 sm:p-5 space-y-4`}>
        <div data-solo-question className="quran-text leading-loose text-center text-2xl lg:text-3xl font-bold text-[#064e3b] dark:text-emerald-300 break-words">
          {renderQuranText(verseText)}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-3">
          {/* Portrait: one box per line. Landscape: side by side, as many as fit. */}
          <div className={`grid grid-cols-1 gap-2.5 ${inputs.length > 1 ? 'landscape:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]' : 'max-w-md mx-auto'}`}>
            {inputs.map((input: string, idx: number) => {
              const judged = feedback && surahFeedbackData;
              const right = Boolean(judged && surahFeedbackData.correctSurahs.some((c) => normalizeSurahName(c) === normalizeSurahName(input)));
              const look = !judged
                ? 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917] focus:border-[#064e3b] dark:bg-obsidian-850 dark:border-regalGold-500/20 dark:text-regalGold-100 dark:focus:border-emerald-500'
                : right
                  ? 'bg-[#d1fae5] border-[#059669] text-[#064e3b] dark:bg-emerald-500/20 dark:border-emerald-500 dark:text-emerald-200'
                  : 'bg-[#fee2e2] border-[#dc2626] text-[#991b1b] dark:bg-rose-500/20 dark:border-rose-500 dark:text-rose-200';
              const Mark = right ? CheckCircle2 : XCircle;
              return (
                <div key={idx} className="relative min-w-0">
                  <input
                    type="text"
                    list="surah-names-list"
                    value={input}
                    disabled={feedback}
                    onChange={(e) => onInputChange(idx, e.target.value)}
                    placeholder={inputs.length > 1 ? `اسم السورة ${idx + 1}` : 'ما اسم السورة؟'}
                    aria-label={inputs.length > 1 ? `اسم السورة ${idx + 1}` : 'اسم السورة'}
                    className={`w-full h-14 px-11 rounded-2xl border-[1.5px] outline-none text-base font-medium text-center transition-colors placeholder:text-[#a8a29e] ${look}`}
                    autoFocus={idx === 0}
                  />
                  {judged ? (
                    <Mark aria-hidden="true" className={`absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 ${right ? 'text-[#059669] dark:text-emerald-300' : 'text-[#dc2626] dark:text-rose-300'}`} />
                  ) : !feedback && (
                    <button
                      type="button"
                      onClick={() => setPickerFor(pickerFor === idx ? null : idx)}
                      aria-label="اختر السورة من القائمة"
                      aria-expanded={pickerFor === idx}
                      title="اختر من القائمة"
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-xl flex items-center justify-center text-[#065f46] dark:text-emerald-300 hover:bg-[#d1fae5] dark:hover:bg-obsidian-800 transition-colors cursor-pointer"
                    >
                      <List className="w-5 h-5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {picks && (
            <div role="listbox" aria-label="قائمة السور" className="max-h-56 overflow-y-auto rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 p-1.5 grid grid-cols-2 sm:grid-cols-3 landscape:grid-cols-4 gap-1">
              {picks.length === 0 ? (
                <span className={`col-span-full text-center text-sm py-2 ${SOLO_MUTED}`}>لا توجد سورة بهذا الاسم</span>
              ) : picks.map((s: any) => (
                <button
                  key={s.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => { onInputChange(pickerFor!, `سورة ${s.name}`); setPickerFor(null); }}
                  className="px-2 py-2 rounded-xl text-sm font-medium text-[#1c1917] dark:text-regalGold-100 hover:bg-[#d1fae5] dark:hover:bg-obsidian-800 text-center cursor-pointer transition-colors"
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}

          <datalist id="surah-names-list">
            {quranData.map((s: any) => <option key={s.id} value={`سورة ${s.name}`} />)}
            {quranData.map((s: any) => <option key={`plain-${s.id}`} value={s.name} />)}
          </datalist>

          {feedback && surahFeedbackData && (
            <SoloVerdict correct={surahFeedbackData.isFullyCorrect}>
              <span>الإجابة الصحيحة {surahFeedbackData.correctSurahs.length > 1 ? 'هي السور:' : 'هي سورة:'} </span>
              <strong className="text-sm font-bold text-[#064e3b] dark:text-emerald-200">{surahFeedbackData.correctSurahs.join('، ')}</strong>
            </SoloVerdict>
          )}

          {feedback && alsoIn.length > 0 && (
            <div className="w-full p-3.5 rounded-2xl border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 bg-[#fffbeb] dark:bg-amber-500/10 text-right text-xs text-[#92400e] dark:text-amber-200 leading-relaxed flex items-start gap-2.5">
              <Lightbulb className="w-[18px] h-[18px] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <span className="block font-medium">هل تعلم؟ هذه الآية الكريمة وردت أيضاً في:</span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {alsoIn.map((item, idx) => (
                    <span key={idx} className="px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-amber-500/15 font-medium">
                      {withSurah(item.surah)} ({item.juzText})
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          <button type="submit" disabled={feedback} className={`${SOLO_PRIMARY_BUTTON} disabled:opacity-70 disabled:cursor-default`}>
            {feedback ? <Loader2 className="w-5 h-5 animate-spin" aria-label="جاري التحقق" /> : <span>تحقق من الإجابة</span>}
          </button>
        </form>
      </div>

      {isComplete && (
        <SoloSolvedCard
          text="أحسنت القول، إجابتك صحيحة وموفقة."
          daily={false}
          onFinishDaily={() => {}}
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

export default SoloSurahChallenge;
