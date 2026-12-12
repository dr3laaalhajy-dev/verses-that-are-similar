import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBackButton } from '../components/hub/HubList';
import { View } from '../types/challenges';
import { ScopeSelector, JuzSurahSelector } from '../components/challenge/ScopeSelector';
import { useApp } from '../contexts/AppContext';
import { validateSurahChallengeScope } from '../services/JuzRepository';

export interface SkillsCountSelectionPageProps {
  skillsType: any;
  selectedSkillCount: number;
  setSelectedSkillCount: (count: number) => void;
  skillsScopeMode: 'juz' | 'surah';
  setSkillsScopeMode: (mode: 'juz' | 'surah') => void;
  selectedSkillJuzs: number[];
  setSelectedSkillJuzs: React.Dispatch<React.SetStateAction<number[]>>;
  skillSurahSearch: string;
  setSkillSurahSearch: (search: string) => void;
  selectedSkillSurahs: string[];
  setSelectedSkillSurahs: React.Dispatch<React.SetStateAction<string[]>>;
  filteredSurahsList: any[];
  handleStartSkillsSession: (count: number, juzs?: number[], surahs?: string[]) => void;
  setView: (view: View) => void;
}

export const SkillsCountSelectionPage: React.FC<SkillsCountSelectionPageProps> = ({
  skillsType,
  selectedSkillCount,
  setSelectedSkillCount,
  skillsScopeMode,
  setSkillsScopeMode,
  selectedSkillJuzs,
  setSelectedSkillJuzs,
  skillSurahSearch,
  setSkillSurahSearch,
  selectedSkillSurahs,
  setSelectedSkillSurahs,
  filteredSurahsList,
  handleStartSkillsSession,
  setView
}) => {
  const { allChallenges } = useApp();

  const surahValidation = useMemo(() => {
    if (skillsType !== 'surah') return { isValid: true, errorMessage: null };
    return validateSurahChallengeScope(
      allChallenges,
      {
        scopeMode: skillsScopeMode,
        selectedJuzs: selectedSkillJuzs,
        selectedSurahs: selectedSkillSurahs
      },
      selectedSkillCount
    );
  }, [skillsType, allChallenges, skillsScopeMode, selectedSkillJuzs, selectedSkillSurahs, selectedSkillCount]);

  if (skillsType === 'complete' || skillsType === 'surah') {
    const isSurah = skillsType === 'surah';
    const blocked = isSurah && !surahValidation.isValid;
    return (
      <motion.div
        key={isSurah ? 'skills_surah_selection' : 'skills_complete_selection'}
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        dir="rtl"
      >
        <HubScreen>
          <div className="mb-3">
            <HubBackButton label="العودة للأنماط" onClick={() => setView('skills_menu')} />
          </div>
          <HubHeader
            title={isSurah ? 'تحدي تحديد اسم السورة' : 'تحدي إكمال الآية'}
            sub={isSurah
              ? 'حدد عدد الأسئلة ونطاق الأجزاء أو السور لاختبار معرفتك بمواضع الآيات'
              : 'حدد عدد الأسئلة والأجزاء التي تود التحدي في آياتها'}
          />

          {/* 1. عدد الأسئلة */}
          <HubGroupLabel>عدد الأسئلة</HubGroupLabel>
          <HubGroup>
            <div className="p-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="عدد الأسئلة">
              {[5, 10, 15, 20].map((num) => {
                const on = selectedSkillCount === num;
                return (
                  <button
                    key={num}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setSelectedSkillCount(num)}
                    className={`py-2.5 rounded-xl text-center transition-colors cursor-pointer ${
                      on
                        ? 'bg-[#064e3b] text-white'
                        : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800'
                    }`}
                  >
                    <span className="text-lg font-bold block leading-tight">{num}</span>
                    <span className={`text-[11px] ${on ? 'text-white/80' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>أسئلة</span>
                  </button>
                );
              })}
            </div>
          </HubGroup>

          {/* 2. نطاق التحدي (الأجزاء أو السور) */}
          <HubGroupLabel>نطاق الأسئلة</HubGroupLabel>
          <JuzSurahSelector
            scopeMode={skillsScopeMode}
            setScopeMode={setSkillsScopeMode}
            selectedJuzs={selectedSkillJuzs}
            setSelectedJuzs={setSelectedSkillJuzs}
            selectedSurahs={selectedSkillSurahs}
            setSelectedSurahs={setSelectedSkillSurahs}
            surahSearch={skillSurahSearch}
            setSurahSearch={setSkillSurahSearch}
            title="الأجزاء أو سور معينة"
            description="اختر أجزاء أو سور معينة لحصر أسئلة التحدي داخلها"
          />

          {/* تنبيه عند عدم استيفاء شروط تحدي اسم السورة */}
          {isSurah && !surahValidation.isValid && surahValidation.errorMessage && (
            <div className="mt-4 p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex items-start gap-2.5 text-right text-xs text-[#92400e] dark:text-amber-200 leading-relaxed">
              <AlertTriangle className="w-[18px] h-[18px] text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1">{surahValidation.errorMessage}</div>
            </div>
          )}

          <button
            type="button"
            data-skills-start
            disabled={blocked}
            onClick={() => {
              if (blocked) return;
              if (skillsScopeMode === 'juz') {
                handleStartSkillsSession(selectedSkillCount, selectedSkillJuzs, undefined);
              } else {
                handleStartSkillsSession(selectedSkillCount, undefined, selectedSkillSurahs);
              }
            }}
            className={`mt-5 w-full py-3.5 rounded-2xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${
              blocked
                ? 'bg-[#e7e5e4] dark:bg-obsidian-800 text-[#a8a29e] cursor-not-allowed'
                : 'bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] cursor-pointer'
            }`}
          >
            <span>
              ابدأ التحدي ({selectedSkillCount} أسئلة)
              {skillsScopeMode === 'surah' && selectedSkillSurahs.length > 0
                ? ` • ${selectedSkillSurahs.length} سور`
                : skillsScopeMode === 'juz' && selectedSkillJuzs.length > 0 && selectedSkillJuzs.length < 30
                  ? ` • ${selectedSkillJuzs.length} أجزاء`
                  : ' • كامل القرآن'}
            </span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </HubScreen>
      </motion.div>
    );
  }

  return (
    <motion.div
      key="skills_count_selection"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      dir="rtl"
    >
      <HubScreen>
        <div className="mb-3">
          <HubBackButton label="العودة للأنماط" onClick={() => setView('skills_menu')} />
        </div>
        <HubHeader title="اختر عدد الأسئلة" sub="كم عدد الأسئلة التي تود التحدي فيها؟ يبدأ التحدي مباشرة عند الاختيار" />

        <HubGroupLabel>عدد الأسئلة</HubGroupLabel>
        <HubGroup>
          {[5, 10, 15, 20].map((count) => (
            <HubRow
              key={count}
              id={`skills-count-${count}`}
              icon={<span className="text-sm font-bold">{count}</span>}
              bg="#d1fae5"
              color="#065f46"
              title={`${count} أسئلة`}
              onClick={() => handleStartSkillsSession(count)}
            />
          ))}
        </HubGroup>
      </HubScreen>
    </motion.div>
  );
};

export default SkillsCountSelectionPage;
