import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, BookOpen, Lock, Search } from 'lucide-react';
import { ALL_QURAN_SURAHS, validateSurahChallengeScope } from '../../services/JuzRepository';
import { drawHalaqahQuestions, hasScope } from '../../services/halaqahQuestions';
import { availableNotice, choiceFor, COUNT_CHOICES, countChoices, countWithin, NO_QUESTIONS, questionsWord } from '../../services/completionBank';
import { filterSurahNames } from '../../utils/surahPicker';
import { CARD, COLUMN, HalaqahFrame, PRIMARY, SOFT, TWO_COLUMNS } from './HalaqahFrame';

export interface HalaqahSetupProps {
  isSurahMode: boolean;
  title: string;
  /** null while the stored questions are still loading. */
  bank: any[] | null;
  onStart: (questions: any[]) => void;
  onClose: () => void;
  headerAction?: React.ReactNode;
}

const ALL_JUZS = Array.from({ length: 30 }, (_, i) => i + 1);
const QUICK_SURAHS = [
  { label: 'جزء عمّ', names: ALL_QURAN_SURAHS.filter((s) => s.id >= 78).map((s) => s.name) },
  { label: 'السور الطوال', names: ['البقرة', 'آل عمران', 'النساء', 'المائدة', 'الأنعام', 'الأعراف'] },
];

const toggled = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

const choice = (on: boolean) =>
  on
    ? 'bg-[#064e3b] border-[#064e3b] dark:bg-emerald-700 dark:border-emerald-700 text-white'
    : 'bg-[#faf8f2] border-[#efeae0] hover:border-[#065f46]/50 dark:bg-obsidian-850 dark:border-obsidian-700';

/** A row of choices of which one is on, like the segments in the settings. */
function Segments<T extends string | number>({ label, items, value, onChange }: {
  label: string;
  items: { value: T; label: string; locked?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`${CARD} shrink-0 flex gap-1 p-1`}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={item.value === value}
          disabled={item.locked}
          onClick={() => onChange(item.value)}
          className={`flex-1 min-h-11 rounded-[14px] text-[15px] font-bold transition-colors ${
            item.locked ? 'flex items-center justify-center gap-1 text-[#a8a29e] cursor-not-allowed' : 'cursor-pointer'
          } ${
            item.value === value ? 'bg-[#064e3b] dark:bg-emerald-700 text-white' : item.locked ? '' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
          }`}
        >
          {item.label}
          {item.locked && <Lock className="w-3 h-3" aria-label="مقفل" />}
        </button>
      ))}
    </div>
  );
}

/** Before the halaqah challenge: what to be asked about, and how many questions. */
export const HalaqahSetup: React.FC<HalaqahSetupProps> = ({ isSurahMode, title, bank, onStart, onClose, headerAction }) => {
  const [scopeMode, setScopeMode] = useState<'juz' | 'surah'>('juz');
  const [selectedJuzs, setSelectedJuzs] = useState<number[]>([]);
  const [selectedSurahs, setSelectedSurahs] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [wanted, setWanted] = useState(5);

  const scope = useMemo(
    () => ({ scopeMode, selectedJuzs, selectedSurahs }),
    [scopeMode, selectedJuzs, selectedSurahs]
  );
  const chosen = hasScope(scope);

  // One or two surahs give the answer away: same rule and wording as the individual challenge.
  const tooFewSurahs = useMemo(() => {
    if (!isSurahMode || !chosen) return null;
    const check = validateSurahChallengeScope([], scope);
    return check.isTooFewSurahs ? check.errorMessage : null;
  }, [isSurahMode, chosen, scope]);

  const drawn = useMemo(
    () => (bank && chosen && !tooFewSurahs ? drawHalaqahQuestions(isSurahMode, bank, scope) : null),
    [bank, chosen, tooFewSurahs, isSurahMode, scope]
  );
  // Both take the stored questions alone, so the choices follow how many the scope really holds.
  const available = drawn ? drawn.length : null;
  const count = countWithin(wanted, drawn?.length);

  let notice: string | null = tooFewSurahs;
  if (drawn && drawn.length === 0) {
    notice = NO_QUESTIONS;
  } else if (drawn && count < wanted) {
    notice = availableNotice(count);
  }
  const ready = Boolean(drawn && drawn.length > 0);

  const byJuz = scopeMode === 'juz';
  const picked = byJuz ? selectedJuzs.length : selectedSurahs.length;
  const clear = () => (byJuz ? setSelectedJuzs([]) : setSelectedSurahs([]));
  const surahs = filterSurahNames(search, ALL_QURAN_SURAHS);
  const link = 'min-h-9 px-3 rounded-[10px] text-[13px] font-bold text-[#065f46] dark:text-emerald-400 bg-[#d1fae5]/60 dark:bg-emerald-500/15 cursor-pointer';

  return (
    <HalaqahFrame testId="halaqah-setup" title={title} icon={<BookOpen className="w-[18px] h-[18px]" />} actions={headerAction} onClose={onClose}>
      <div className={TWO_COLUMNS}>
        <div className={COLUMN}>
          <div className={`text-xs mx-1.5 ${SOFT}`}>بماذا يسألك الشيخ؟</div>
          <Segments<'juz' | 'surah'>
            label="بماذا يسألك الشيخ؟"
            items={[{ value: 'juz', label: 'أجزاء' }, { value: 'surah', label: 'سور' }]}
            value={scopeMode}
            onChange={setScopeMode}
          />
          <div className={`text-xs mx-1.5 mt-1 ${SOFT}`}>
            عدد الأسئلة{available ? ` (المتاح في اختيارك: ${questionsWord(available)})` : ''}
          </div>
          {available !== 0 && (
            <Segments<number>
              label="عدد الأسئلة"
              items={COUNT_CHOICES.map((n) => ({ value: n, label: String(n), locked: !countChoices(available).includes(n) }))}
              value={choiceFor(wanted, available)}
              onChange={setWanted}
            />
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 p-2.5 rounded-[14px] bg-[#fef3c7] text-[#92400e] text-[13px] leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1">{notice}</span>
            </div>
          )}
          <button
            type="button"
            data-testid="halaqah-start"
            disabled={!ready}
            onClick={() => drawn && onStart(drawn.slice(0, count))}
            className={`${PRIMARY} mt-auto shrink-0`}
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

        <div className={`${CARD} min-h-0 min-w-0 flex flex-col [@media(min-height:600px)]:h-[430px]`}>
          <div className="shrink-0 flex flex-wrap items-center gap-2 p-2.5 border-b border-[#efeae0] dark:border-obsidian-700">
            {byJuz ? (
              <span className="flex-1 px-1.5 text-sm font-bold">{picked ? `الأجزاء المختارة: ${picked}` : 'اختر الأجزاء'}</span>
            ) : (
              <label className="flex-1 min-w-32 flex items-center gap-2 h-9 px-3 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850">
                <Search className={`w-4 h-4 shrink-0 ${SOFT}`} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث عن سورة"
                  aria-label="ابحث عن سورة"
                  className="w-full min-w-0 bg-transparent outline-none text-sm"
                />
              </label>
            )}
            {picked > 0 ? (
              <button type="button" onClick={clear} className={link}>{byJuz ? 'إلغاء التحديد' : `إلغاء (${picked})`}</button>
            ) : byJuz ? (
              <button type="button" onClick={() => setSelectedJuzs(ALL_JUZS)} className={link}>كل القرآن</button>
            ) : (
              QUICK_SURAHS.map((quick) => (
                <button key={quick.label} type="button" onClick={() => setSelectedSurahs(quick.names)} className={link}>{quick.label}</button>
              ))
            )}
          </div>
          <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain grid content-start gap-2 p-2.5 ${byJuz ? 'grid-cols-5' : 'grid-cols-2 md:grid-cols-3'}`}>
            {byJuz
              ? ALL_JUZS.map((juz) => (
                  <button
                    key={juz}
                    type="button"
                    aria-pressed={selectedJuzs.includes(juz)}
                    aria-label={`الجزء ${juz}`}
                    onClick={() => setSelectedJuzs(toggled(selectedJuzs, juz).sort((a, b) => a - b))}
                    className={`min-h-11 [@media(min-height:600px)]:min-h-[52px] rounded-xl border text-base font-bold transition-colors cursor-pointer ${choice(selectedJuzs.includes(juz))}`}
                  >
                    {juz}
                  </button>
                ))
              : surahs.map((surah) => (
                  <button
                    key={surah.id}
                    type="button"
                    aria-pressed={selectedSurahs.includes(surah.name)}
                    onClick={() => setSelectedSurahs(toggled(selectedSurahs, surah.name))}
                    className={`min-h-11 px-2 rounded-xl border text-sm font-bold truncate transition-colors cursor-pointer ${choice(selectedSurahs.includes(surah.name))}`}
                  >
                    {surah.name}
                  </button>
                ))}
            {!byJuz && surahs.length === 0 && (
              <p className={`col-span-full py-6 text-center text-sm ${SOFT}`}>لا توجد سورة بهذا الاسم</p>
            )}
          </div>
        </div>
      </div>
    </HalaqahFrame>
  );
};
