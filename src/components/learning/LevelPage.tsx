/** "مستواي في الحفظ": the weakest surah first, then the ones to go over, then the strongest; and the list of all. */
import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { ALL_QURAN_SURAHS } from '../../../api/_lib/quranScope';
import { useApp } from '../../contexts/AppContext';
import { arabicDigits, MIN_RESULTS, surahLevels, useLearning, type SurahLevel } from '../../lib/learning';
import { learningWindow } from '../../lib/learningWindow';
import { availableCompletion } from '../../services/completionBank';
import { surahStartPages } from '../../services/PageRepository';
import { CARD, LABEL, LINES, MAIN_BUTTON, SOFT } from './LearningWindow';

const SHOWN = 3;
type Tone = 'start' | 'weak' | 'strong' | 'few';
const BAR: Record<Tone, string> = {
  start: 'bg-[#c0392f] dark:bg-[#ef8a7e]', weak: 'bg-[#a8552f] dark:bg-[#e08a5f]',
  strong: 'bg-[#065f46] dark:bg-holyEmerald-400', few: 'bg-[#a8a29e]',
};

const SurahRow: React.FC<{ surah: SurahLevel; tone: Tone }> = ({ surah, tone }) => (
  <div data-surah-level={surah.id} className="px-4 py-3">
    <div className="flex items-baseline justify-between gap-3">
      <b className="text-xl leading-relaxed font-bold" style={{ fontFamily: 'var(--font-quran)' }}>{surah.name}</b>
      <span className={`shrink-0 text-[13px] ${SOFT}`}>{arabicDigits(surah.right)} صحيحة من {arabicDigits(surah.total)}</span>
    </div>
    <div aria-hidden="true" className="mt-1 h-[5px] rounded-full overflow-hidden bg-[#efeae0] dark:bg-obsidian-800">
      <div className={`h-full rounded-full ${BAR[tone]}`} style={{ width: `${surah.percent}%` }} />
    </div>
  </div>
);
const Group: React.FC<{ title: string; surahs: SurahLevel[]; tone: Tone }> = ({ title, surahs, tone }) => surahs.length === 0 ? null : (
  <section>
    <h3 className={LABEL}>{title}</h3>
    <div className={`${CARD} ${LINES}`}>{surahs.map((s) => <SurahRow key={s.id} surah={s} tone={tone} />)}</div>
  </section>
);

export const LevelPage: React.FC<{ all: boolean; onAll: () => void }> = ({ all, onAll }) => {
  const app = useApp();
  const learning = useLearning();
  const { weak, strong, few } = surahLevels(learning);
  const start = weak[0];

  if (all) {
    const seen = new Set([...weak, ...strong, ...few].map((s) => s.id));
    return (
      <>
        <Group title="تحتاج مراجعة" surahs={weak} tone="weak" />
        <Group title="قوية" surahs={strong} tone="strong" />
        <Group title={`نحتاج ${arabicDigits(MIN_RESULTS)} إجابات لنعرف مستواك فيها`} surahs={few} tone="few" />
        <section>
          <h3 className={LABEL}>لم تُختبر بعد</h3>
          <p className={`${CARD} px-4 py-3 text-lg leading-loose ${SOFT}`} style={{ fontFamily: 'var(--font-quran)' }}>{ALL_QURAN_SURAHS.filter((s) => !seen.has(s.id)).map((s) => s.name).join('، ')}</p>
        </section>
      </>
    );
  }

  // The questions of the surah, when there are any; else its page in the Mushaf
  const hasQuestions = start && !app.systemSettings?.hideCompletionChallenge
    && availableCompletion(app.completionBank, { scopeMode: 'surah', selectedSurahs: [start.name], selectedJuzs: [] }).length > 0;
  const train = () => {
    learningWindow.close();
    if (hasQuestions) {
      app.setIsSpeedMode(false);
      app.setSkillsType('complete');
      app.setSkillsScopeMode('surah');
      app.setSelectedSkillJuzs([]);
      app.setSelectedSkillSurahs([start.name]);
      app.setSkillSurahSearch('');
      app.setView('skills_count_selection');
    } else {
      app.setCurrentPage(surahStartPages[start.id]);
      app.setIsPageModeActive(true);
      app.setView('mushaf');
    }
  };

  return (
    <>
      {start && (
        <section>
          <h3 className={LABEL}>ابدأ بهذه السورة</h3>
          <div data-level-start className="rounded-[18px] border-[0.5px] border-[#f0c9c2] dark:border-[#6b3a35] bg-[linear-gradient(100deg,#fff_25%,#fbdcd7)] dark:bg-[linear-gradient(100deg,#181D21_25%,#4a2623)]">
            <SurahRow surah={start} tone="start" />
            <div className="px-4 pb-3.5">
              <button type="button" data-level-train onClick={train} className="w-full min-h-11 rounded-xl text-[15px] font-bold text-white bg-[#a93226] hover:bg-[#932b20] dark:bg-[#b5443a] active:scale-[0.99] transition-all cursor-pointer">
                {hasQuestions ? 'تدرّب عليها' : 'راجعها في المصحف'}
              </button>
            </div>
          </div>
        </section>
      )}
      <Group title="تحتاج مراجعة" surahs={weak.slice(1, 1 + SHOWN)} tone="weak" />
      <Group title="أقوى سورك" surahs={strong.slice(0, SHOWN)} tone="strong" />
      {!start && strong.length === 0 && (
        <div className={`${CARD} px-5 py-6 text-center`}>
          <b className="text-[17px]">لم نعرف مستواك بعد</b>
          <p className={`mt-1.5 mb-4 text-[15px] leading-relaxed ${SOFT}`}>أجب عن {arabicDigits(MIN_RESULTS)} أسئلة من سورة ليظهر مستواك فيها هنا. يبدأ الحساب من إجاباتك الجديدة.</p>
          <button type="button" className={MAIN_BUTTON} onClick={() => { learningWindow.close(); app.setIsSpeedMode(false); app.setView('skills_menu'); }}>ابدأ تحدي المهارات</button>
        </div>
      )}
      {!start && strong.length > 0 && <p className={`${CARD} px-4 py-3.5 text-[15px]`}>ما شاء الله، كل السور التي اختبرتها قوية.</p>}
      <button type="button" data-level-all onClick={onAll} className={`${CARD} w-full min-h-[54px] px-4 flex items-center justify-between text-[15px] font-bold cursor-pointer`}>
        كل السور<ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e]" aria-hidden="true" />
      </button>
    </>
  );
};
