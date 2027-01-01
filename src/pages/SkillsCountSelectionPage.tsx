import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AlertTriangle, Lock } from 'lucide-react';
import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBackButton } from '../components/hub/HubList';
import { View } from '../types/challenges';
import { ScopeSelector, JuzSurahSelector } from '../components/challenge/ScopeSelector';
import { QuestionCountPicker } from '../components/challenge/QuestionCountPicker';
import { useApp } from '../contexts/AppContext';
import { validateSurahChallengeScope } from '../services/JuzRepository';
import { availableCompletion, availableNotice, COUNT_CHOICES, countChoices, countWithin, NO_QUESTIONS, questionsWord } from '../services/completionBank';
import { availableAudio, availableSurah, countByLevel } from '../services/storedQuestions';
import { DifficultyPicker } from '../components/challenge/DifficultyPicker';
import { ALL_LEVELS, type Level } from '../../api/_lib/questionLevel';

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
  handleStartSkillsSession: (count: number, juzs?: number[], surahs?: string[], levels?: Level[]) => void;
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
  const { allChallenges, completionBank } = useApp();

  // Every challenge takes its questions from the database alone: how many the choice really holds.
  const [levels, setLevels] = useState<Level[]>([...ALL_LEVELS]);
  const held = useMemo(() => (chosen: Level[]) => {
    const scope = { scopeMode: skillsScopeMode, selectedJuzs: selectedSkillJuzs, selectedSurahs: selectedSkillSurahs, levels: chosen };
    if (skillsType === 'complete') return availableCompletion(completionBank, scope);
    if (skillsType === 'surah') return availableSurah(allChallenges, scope);
    return availableAudio(allChallenges, chosen);
  }, [skillsType, completionBank, allChallenges, skillsScopeMode, selectedSkillJuzs, selectedSkillSurahs]);
  const levelCounts = useMemo(() => countByLevel(held), [held]);
  const available = useMemo(() => held(levels).length, [held, levels]);
  const count = countWithin(selectedSkillCount, available);

  // One or two surahs give the answer away.
  const surahValidation = useMemo(() => {
    if (skillsType !== 'surah') return { isValid: true, errorMessage: null };
    return validateSurahChallengeScope(allChallenges, {
      scopeMode: skillsScopeMode,
      selectedJuzs: selectedSkillJuzs,
      selectedSurahs: selectedSkillSurahs,
      levels
    });
  }, [skillsType, allChallenges, skillsScopeMode, selectedSkillJuzs, selectedSkillSurahs, levels]);

  if (skillsType === 'complete' || skillsType === 'surah') {
    const isSurah = skillsType === 'surah';
    const blocked = available === 0 || !surahValidation.isValid;
    const warning = surahValidation.errorMessage || NO_QUESTIONS;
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

          {/* 1. الصعوبة */}
          <HubGroupLabel>صعوبة الأسئلة</HubGroupLabel>
          <DifficultyPicker value={levels} onChange={setLevels} counts={levelCounts} />

          {/* 2. عدد الأسئلة */}
          {available !== 0 && (
            <>
              <HubGroupLabel>
                عدد الأسئلة{available ? ` (المتاح في اختيارك: ${questionsWord(available)})` : ''}
              </HubGroupLabel>
              <QuestionCountPicker value={selectedSkillCount} onChange={setSelectedSkillCount} available={available} />
            </>
          )}

          {/* 3. نطاق التحدي (الأجزاء أو السور) */}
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

          {/* تنبيه عند عدم استيفاء شروط تحدي اسم السورة، أو عند خلوّ الاختيار من الأسئلة */}
          {blocked && warning && (
            <div className="mt-4 p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex items-start gap-2.5 text-right text-xs text-[#92400e] dark:text-amber-200 leading-relaxed">
              <AlertTriangle className="w-[18px] h-[18px] text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1">{warning}</div>
            </div>
          )}

          <button
            type="button"
            data-skills-start
            disabled={blocked}
            onClick={() => {
              if (blocked) return;
              if (skillsScopeMode === 'juz') {
                handleStartSkillsSession(count, selectedSkillJuzs, undefined, levels);
              } else {
                handleStartSkillsSession(count, undefined, selectedSkillSurahs, levels);
              }
            }}
            className={`mt-5 w-full py-3.5 rounded-2xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${
              blocked
                ? 'bg-[#e7e5e4] dark:bg-obsidian-800 text-[#a8a29e] cursor-not-allowed'
                : 'bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] cursor-pointer'
            }`}
          >
            <span>
              ابدأ التحدي{blocked ? '' : ` (${questionsWord(count)})`}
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

        <HubGroupLabel>صعوبة الأسئلة</HubGroupLabel>
        <DifficultyPicker value={levels} onChange={setLevels} counts={levelCounts} />

        <HubGroupLabel>عدد الأسئلة{available ? ` (المتاح في اختيارك: ${questionsWord(available)})` : ''}</HubGroupLabel>
        <HubGroup>
          {COUNT_CHOICES.map((n) => {
            const locked = !countChoices(available).includes(n);
            return (
              <HubRow
                key={n}
                id={`skills-count-${n}`}
                icon={<span className="text-sm font-bold">{n}</span>}
                bg="#d1fae5"
                color="#065f46"
                title={questionsWord(n)}
                sub={!locked && n > available ? availableNotice(available) : undefined}
                disabled={locked}
                dim={locked}
                trailing={locked ? <Lock className="w-4 h-4 text-[#a8a29e]" aria-label="مقفل" /> : undefined}
                onClick={() => handleStartSkillsSession(countWithin(n, available), undefined, undefined, levels)}
              />
            );
          })}
        </HubGroup>
        {available === 0 && (
          <p role="status" className="mt-3 px-1.5 text-[13px] text-[#78716c] dark:text-regalGold-300/75">{NO_QUESTIONS}</p>
        )}
      </HubScreen>
    </motion.div>
  );
};

export default SkillsCountSelectionPage;
