import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, BookOpen, X } from 'lucide-react';
import { ScopeSelector } from './ScopeSelector';
import { QuestionCountPicker } from './QuestionCountPicker';
import { validateSurahChallengeScope } from '../../services/JuzRepository';
import { drawHalaqahQuestions, hasScope } from '../../services/halaqahQuestions';

export interface HalaqahSetupProps {
  isSurahMode: boolean;
  title: string;
  /** null while the stored questions are still loading. */
  bank: any[] | null;
  onStart: (questions: any[]) => void;
  onClose: () => void;
  headerAction?: React.ReactNode;
}

const questionsWord = (n: number) =>
  n === 1 ? 'سؤال واحد' : n === 2 ? 'سؤالان' : n <= 10 ? `${n} أسئلة` : `${n} سؤالاً`;

/** Before the halaqah challenge: the same scope and count choices as the individual challenge. */
export const HalaqahSetup: React.FC<HalaqahSetupProps> = ({
  isSurahMode,
  title,
  bank,
  onStart,
  onClose,
  headerAction,
}) => {
  const [scopeMode, setScopeMode] = useState<'juz' | 'surah'>('juz');
  const [selectedJuzs, setSelectedJuzs] = useState<number[]>([]);
  const [selectedSurahs, setSelectedSurahs] = useState<string[]>([]);
  const [surahSearch, setSurahSearch] = useState('');
  const [wanted, setWanted] = useState(5);

  const scope = useMemo(
    () => ({ scopeMode, selectedJuzs, selectedSurahs }),
    [scopeMode, selectedJuzs, selectedSurahs]
  );
  const chosen = hasScope(scope);

  // One or two surahs give the answer away: same rule and wording as the individual challenge.
  const tooFewSurahs = useMemo(() => {
    if (!isSurahMode || !chosen) return null;
    const check = validateSurahChallengeScope([], scope, 0);
    return check.isTooFewSurahs ? check.errorMessage : null;
  }, [isSurahMode, chosen, scope]);

  const drawn = useMemo(
    () => (bank && chosen && !tooFewSurahs ? drawHalaqahQuestions(isSurahMode, bank, scope) : null),
    [bank, chosen, tooFewSurahs, isSurahMode, scope]
  );
  const count = drawn ? Math.min(wanted, drawn.length) : wanted;

  let notice: string | null = tooFewSurahs;
  if (drawn && drawn.length === 0) {
    notice = 'لا توجد أي أسئلة في هذا النطاق. يرجى توسيع النطاق باختيار أجزاء أو سور أخرى.';
  } else if (drawn && count < wanted) {
    notice = `المتاح في اختيارك ${questionsWord(count)} فقط، فسيكون التحدي من ${questionsWord(count)}. وسّع النطاق لأسئلة أكثر.`;
  }
  const ready = Boolean(drawn && drawn.length > 0);

  return (
    <div
      data-testid="halaqah-setup"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] bg-slate-950/75 flex items-center justify-center p-2.5 sm:p-5"
    >
      <div className="w-full max-w-2xl max-h-full flex flex-col rounded-3xl bg-[#faf8f2] dark:bg-obsidian-950 border border-amber-300/35 shadow-2xl overflow-hidden text-right">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-emerald-950 text-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-5 h-5 text-amber-300 shrink-0" />
            <h3 className="text-sm sm:text-base font-black truncate">{title}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerAction}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق والعودة للحلقة"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3">
          <ScopeSelector
            scopeMode={scopeMode}
            setScopeMode={setScopeMode}
            selectedJuzs={selectedJuzs}
            setSelectedJuzs={setSelectedJuzs}
            selectedSurahs={selectedSurahs}
            setSelectedSurahs={setSelectedSurahs}
            surahSearch={surahSearch}
            setSurahSearch={setSurahSearch}
            title="بماذا تريد أن يسألك الشيخ؟"
            description="اختر أجزاء أو سور معينة لحصر أسئلة التحدي داخلها"
            emptyText="لم تختر بعد: اختر جزءاً أو سورة على الأقل"
          />
          <div className="text-sm font-medium text-[#1c1917] dark:text-regalGold-100">عدد الأسئلة</div>
          <QuestionCountPicker value={wanted} onChange={setWanted} />
        </div>

        <div className="shrink-0 p-3 sm:px-4 border-t border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2">
          {notice && (
            <div
              role="status"
              className="p-2.5 rounded-2xl bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 flex items-start gap-2 text-xs text-[#92400e] dark:text-amber-200 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1">{notice}</div>
            </div>
          )}
          <button
            type="button"
            data-testid="halaqah-start"
            disabled={!ready}
            onClick={() => drawn && onStart(drawn.slice(0, count))}
            className={`w-full py-3 rounded-2xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${
              ready
                ? 'bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] cursor-pointer'
                : 'bg-[#e7e5e4] dark:bg-obsidian-800 text-[#78716c] cursor-not-allowed'
            }`}
          >
            <span>
              {!chosen
                ? 'اختر جزءاً أو سورة للبدء'
                : !bank
                  ? 'جاري تجهيز الأسئلة...'
                  : ready
                    ? `ابدأ التحدي (${questionsWord(count)})`
                    : 'وسّع اختيارك للبدء'}
            </span>
            {ready && <ArrowLeft className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
