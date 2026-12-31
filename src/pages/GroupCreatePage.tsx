import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Globe, Lock, Eye, EyeOff, Mic, CheckCircle, BookOpen, HelpCircle,
  Check, ArrowLeft, Settings, X, AlertTriangle, Plus, Minus, SlidersHorizontal, Trophy, Timer, Users, Zap
} from 'lucide-react';
import { View } from '../types/challenges';
import { ScopeSelector, JuzSurahSelector } from '../components/challenge/ScopeSelector';
import { useApp, ModularRoomSettings } from '../contexts/AppContext';
import { validateSurahChallengeScope, formatScopeSummary } from '../services/JuzRepository';
import { availableCompletion, MAX_ROOM_COMPLETION, NO_COMPLETION_QUESTIONS, questionsWord } from '../services/completionBank';
import { islamicCategoriesList } from '../data/islamicCategories';
import { IslamicInfoSettingsForm } from '../components/challenge/IslamicInfoSettingsForm';
import { WhoAmISettingsModal } from '../components/WhoAmISettingsModal';
import { ROOM_MIN_QUESTIONS_WARNING, showRoomMinQuestionsWarning } from '../../api/_lib/roomRanking';
import { GroupGuideButton } from '../components/GroupGuideModal';
import { HubHeader, HubGroupLabel, HubGroup, HubBackButton } from '../components/hub/HubList';
import { useBackLayer } from '../lib/backLayers';

export interface GroupCreatePageProps {
  mode?: 'create' | 'edit';
  initialData?: any;
  onClose?: () => void;
  onSubmitEdit?: () => void;
  isSaving?: boolean;
  v1RoomName: string;
  setV1RoomName: (name: string) => void;
  v1IsPrivate: boolean;
  setV1IsPrivate: (isPrivate: boolean) => void;
  v1RoomPassword: string;
  setV1RoomPassword: (pwd: string) => void;
  v1GameModes: ('audio' | 'complete' | 'surah' | 'islamic' | 'who_am_i')[];
  setV1GameModes: React.Dispatch<React.SetStateAction<('audio' | 'complete' | 'surah' | 'islamic' | 'who_am_i')[]>>;
  systemSettings: {
    hideAudioChallenge?: boolean;
    hideCompletionChallenge?: boolean;
    hideSurahChallenge?: boolean;
    [key: string]: any;
  };
  availableSkillCounts: Record<'audio' | 'complete' | 'surah', number>;
  skillQuestionCounts: Record<'audio' | 'complete' | 'surah', number>;
  setSkillQuestionCounts: React.Dispatch<React.SetStateAction<Record<'audio' | 'complete' | 'surah', number>>>;
  whoAmIQuestionCount: number;
  selectedWhoAmICategories: string[];
  setSelectedWhoAmICategories: React.Dispatch<React.SetStateAction<string[]>>;
  whoAmIAvailableCategories: { name: string; count?: number }[];
  whoAmICategoryCounts: Record<string, number>;
  setWhoAmICategoryCounts: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  totalConfiguredQuestions: number;
  islamicRoomCategories: string[];
  islamicRoomLevels: any[];
  islamicRoomTopics: string[];
  islamicTopicQuestionCounts: Record<string, number>;
  setShowIslamicConfigModal: (show: boolean) => void;
  hasCountValidationErrors: boolean;
  v1Timer: boolean;
  setV1Timer: (timer: boolean) => void;
  v1TimePerQuestion: number;
  setV1TimePerQuestion: (time: number) => void;
  v1TransitionMode: 'SYNC' | 'ASYNC';
  setV1TransitionMode: (mode: 'SYNC' | 'ASYNC') => void;
  handleCreateV1: () => void;
  isCreatingRoom: boolean;
  setView: (view: View) => void;
  roomScopeMode?: 'juz' | 'surah';
  setRoomScopeMode?: (mode: 'juz' | 'surah') => void;
  roomSelectedJuzs?: number[];
  setRoomSelectedJuzs?: React.Dispatch<React.SetStateAction<number[]>> | ((juzs: number[] | ((prev: number[]) => number[])) => void);
  roomSelectedSurahs?: string[];
  setRoomSelectedSurahs?: React.Dispatch<React.SetStateAction<string[]>> | ((surahs: string[] | ((prev: string[]) => string[])) => void);
  roomSurahSearch?: string;
  setRoomSurahSearch?: (search: string) => void;
  roomSettings?: ModularRoomSettings;
  setRoomSettings?: React.Dispatch<React.SetStateAction<ModularRoomSettings>>;
}

/** Text field look (settings style). */
const FIELD_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 text-sm text-right outline-none focus:border-[#065f46] focus:bg-white dark:focus:bg-obsidian-900 transition-colors';

/** On / off switch, same as the notifications switch in settings. */
function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative block w-[42px] h-6 rounded-xl shrink-0 transition-colors ${on ? 'bg-[#064e3b]' : 'bg-[#d6d3d1] dark:bg-obsidian-800'}`}
    >
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all" style={on ? { left: 2 } : { right: 2 }} />
    </span>
  );
}

/** Round radio mark at the end of a choice row. */
function RadioDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
        on ? 'border-[#064e3b] bg-[#064e3b]' : 'border-[#d6d3d1] dark:border-regalGold-500/30'
      }`}
    >
      {on && <span className="w-2 h-2 rounded-full bg-white" />}
    </span>
  );
}

/**
 * One challenge skill in the room form: tapping the row opens its settings window,
 * the switch turns it on or off (handleSkillToggle).
 */
function SkillRow({
  id, icon, bg, color, title, selected, dimmed, summary, hint, onToggle, onOpen,
}: {
  id: string;
  icon: React.ReactNode;
  bg: string;
  color: string;
  title: string;
  selected: boolean;
  dimmed: boolean;
  summary: string;
  hint: string;
  onToggle: () => void;
  onOpen: () => void;
}) {
  return (
    <div
      data-room-skill={id}
      className={`flex items-center gap-1 pl-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 ${dimmed ? 'opacity-55' : ''}`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 flex items-center gap-3 pr-3.5 py-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors rounded-l-xl"
      >
        <span
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors"
          style={selected ? { background: bg, color } : { background: '#f5f5f4', color: '#a8a29e' }}
        >
          {icon}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-2 flex-wrap">
            <span className="text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">{title}</span>
            {/* Visible cue next to the name: tapping opens this skill's settings */}
            <span
              data-room-skill-customize
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-obsidian-850 border border-[#065f46]/40 dark:border-emerald-400/40 text-[#065f46] dark:text-emerald-300 text-[11px] font-medium shadow-[0_1px_0_rgba(6,95,70,0.25)]"
            >
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
              <span>تخصيص</span>
            </span>
          </span>
          <span className={`block text-xs mt-0.5 leading-relaxed ${selected ? 'text-[#065f46] dark:text-emerald-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
            {selected ? summary : hint}
          </span>
        </span>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={selected}
        aria-label={`تفعيل ${title}`}
        onClick={onToggle}
        className="p-1.5 cursor-pointer shrink-0"
      >
        <Switch on={selected} />
      </button>
    </div>
  );
}

export const GroupCreatePage: React.FC<GroupCreatePageProps> = ({
  mode = 'create',
  initialData,
  onClose,
  onSubmitEdit,
  isSaving = false,
  v1RoomName,
  setV1RoomName,
  v1IsPrivate,
  setV1IsPrivate,
  v1RoomPassword,
  setV1RoomPassword,
  v1GameModes,
  setV1GameModes,
  systemSettings,
  availableSkillCounts,
  skillQuestionCounts,
  setSkillQuestionCounts,
  whoAmIQuestionCount,
  selectedWhoAmICategories,
  setSelectedWhoAmICategories,
  whoAmIAvailableCategories,
  whoAmICategoryCounts,
  setWhoAmICategoryCounts,
  totalConfiguredQuestions,
  islamicRoomCategories,
  islamicRoomLevels,
  islamicRoomTopics,
  islamicTopicQuestionCounts,
  setShowIslamicConfigModal,
  hasCountValidationErrors,
  v1Timer,
  setV1Timer,
  v1TimePerQuestion,
  setV1TimePerQuestion,
  v1TransitionMode,
  setV1TransitionMode,
  handleCreateV1,
  isCreatingRoom,
  setView,
  roomScopeMode,
  setRoomScopeMode,
  roomSelectedJuzs,
  setRoomSelectedJuzs,
  roomSelectedSurahs,
  setRoomSelectedSurahs,
  roomSettings: propRoomSettings,
  setRoomSettings: propSetRoomSettings
}) => {
  const isEditMode = mode === 'edit';
  const { allChallenges, completionBank, roomSettings: contextRoomSettings, setRoomSettings: contextSetRoomSettings } = useApp();

  // 1. هيكل البيانات المستقل (Modular Room Settings)
  /** Covered again every time this opens. */
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [roomSettings, setLocalRoomSettings] = useState<ModularRoomSettings>(() => {
    const existing = initialData?.roomSettings || initialData?.room_settings || initialData?.surahFilters?.roomSettings;
    if (existing) {
      return {
        ayahCompletion: {
          isSelected: existing.ayahCompletion?.isSelected ?? v1GameModes.includes('complete'),
          questionsCount: existing.ayahCompletion?.questionsCount ?? (skillQuestionCounts.complete || 5),
          scopeMode: existing.ayahCompletion?.scopeMode ?? roomScopeMode ?? 'juz',
          selectedJuzRange: existing.ayahCompletion?.selectedJuzRange ?? roomSelectedJuzs ?? [],
          selectedSurahs: existing.ayahCompletion?.selectedSurahs ?? roomSelectedSurahs ?? []
        },
        surahName: {
          isSelected: existing.surahName?.isSelected ?? v1GameModes.includes('surah'),
          questionsCount: existing.surahName?.questionsCount ?? (skillQuestionCounts.surah || 5),
          scopeMode: existing.surahName?.scopeMode ?? roomScopeMode ?? 'juz',
          selectedJuzRange: existing.surahName?.selectedJuzRange ?? roomSelectedJuzs ?? [],
          selectedSurahs: existing.surahName?.selectedSurahs ?? roomSelectedSurahs ?? []
        },
        islamicQuestions: {
          isSelected: existing.islamicQuestions?.isSelected ?? v1GameModes.includes('islamic'),
          questionsCount: existing.islamicQuestions?.questionsCount ?? 5,
          categories: existing.islamicQuestions?.categories ?? (islamicRoomCategories.length ? islamicRoomCategories : ['العقيدة']),
          topics: existing.islamicQuestions?.topics ?? (islamicRoomTopics.length ? islamicRoomTopics : ['all']),
          topicCounts: existing.islamicQuestions?.topicCounts ?? (Object.keys(islamicTopicQuestionCounts).length ? islamicTopicQuestionCounts : { all: 5 }),
          levels: existing.islamicQuestions?.levels ?? (islamicRoomLevels.length ? islamicRoomLevels : [1, 2, 3])
        },
        audio: {
          isSelected: existing.audio?.isSelected ?? v1GameModes.includes('audio'),
          questionsCount: existing.audio?.questionsCount ?? (skillQuestionCounts.audio || 5)
        },
        whoAmI: {
          isSelected: existing.whoAmI?.isSelected ?? v1GameModes.includes('who_am_i'),
          questionsCount: existing.whoAmI?.questionsCount ?? (whoAmIQuestionCount || 10),
          categories: existing.whoAmI?.categories ?? selectedWhoAmICategories,
          categoryCounts: existing.whoAmI?.categoryCounts ?? whoAmICategoryCounts
        }
      };
    }

    if (contextRoomSettings) return contextRoomSettings;

    return {
      ayahCompletion: {
        isSelected: v1GameModes.includes('complete'),
        questionsCount: skillQuestionCounts.complete || 5,
        scopeMode: roomScopeMode || 'juz',
        selectedJuzRange: roomSelectedJuzs || [],
        selectedSurahs: roomSelectedSurahs || []
      },
      surahName: {
        isSelected: v1GameModes.includes('surah'),
        questionsCount: skillQuestionCounts.surah || 5,
        scopeMode: roomScopeMode || 'juz',
        selectedJuzRange: roomSelectedJuzs || [],
        selectedSurahs: roomSelectedSurahs || []
      },
      islamicQuestions: {
        isSelected: v1GameModes.includes('islamic'),
        questionsCount: 5,
        categories: islamicRoomCategories.length ? islamicRoomCategories : ['العقيدة'],
        topics: islamicRoomTopics.length ? islamicRoomTopics : ['all'],
        topicCounts: Object.keys(islamicTopicQuestionCounts).length ? islamicTopicQuestionCounts : { all: 5 },
        levels: islamicRoomLevels.length ? islamicRoomLevels : [1, 2, 3]
      },
      audio: {
        isSelected: v1GameModes.includes('audio'),
        questionsCount: skillQuestionCounts.audio || 5
      },
      whoAmI: {
        isSelected: v1GameModes.includes('who_am_i'),
        questionsCount: whoAmIQuestionCount || 10,
        categories: selectedWhoAmICategories,
        categoryCounts: whoAmICategoryCounts
      }
    };
  });

  // تحديث الـ context والـ props عند تغيّر الإعدادات
  const updateModularSettings = (newSettings: ModularRoomSettings) => {
    setLocalRoomSettings(newSettings);
    if (contextSetRoomSettings) contextSetRoomSettings(newSettings);
    if (propSetRoomSettings) propSetRoomSettings(newSettings);

    // مزامنة الأنماط القديمة لضمان التوافقية الكاملة
    const modes: ('audio' | 'complete' | 'surah' | 'islamic' | 'who_am_i')[] = [];
    if (newSettings.whoAmI?.isSelected) {
      modes.push('who_am_i');
    } else {
      if (newSettings.audio?.isSelected) modes.push('audio');
      if (newSettings.ayahCompletion.isSelected) modes.push('complete');
      if (newSettings.surahName.isSelected) modes.push('surah');
      if (newSettings.islamicQuestions.isSelected) modes.push('islamic');
    }
    setV1GameModes(modes);

    setSkillQuestionCounts({
      audio: newSettings.audio?.questionsCount || 0,
      complete: newSettings.ayahCompletion.isSelected ? newSettings.ayahCompletion.questionsCount : 0,
      surah: newSettings.surahName.isSelected ? newSettings.surahName.questionsCount : 0
    });

    if (newSettings.surahName.isSelected) {
      if (setRoomScopeMode) setRoomScopeMode(newSettings.surahName.scopeMode);
      if (setRoomSelectedJuzs) setRoomSelectedJuzs(newSettings.surahName.selectedJuzRange);
      if (setRoomSelectedSurahs) setRoomSelectedSurahs(newSettings.surahName.selectedSurahs);
    } else if (newSettings.ayahCompletion.isSelected) {
      if (setRoomScopeMode) setRoomScopeMode(newSettings.ayahCompletion.scopeMode);
      if (setRoomSelectedJuzs) setRoomSelectedJuzs(newSettings.ayahCompletion.selectedJuzRange);
      if (setRoomSelectedSurahs) setRoomSelectedSurahs(newSettings.ayahCompletion.selectedSurahs);
    }
  };

  // حالة النافذة المنبثقة المفتوحة حالياً (Modal State)
  const [activeModal, setActiveModal] = useState<'complete' | 'surah' | 'islamic' | 'audio' | 'who_am_i' | null>(null);
  useBackLayer(activeModal !== null, () => setActiveModal(null));

  // منع تمرير الخلفية عند فتح أي نافذة إعدادات
  useEffect(() => {
    if (activeModal) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [activeModal]);

  // مسودات الإعدادات المؤقتة داخل النوافذ المنبثقة
  // 1. مسودة إكمال الآية
  const [draftAyahCount, setDraftAyahCount] = useState(roomSettings.ayahCompletion.questionsCount);
  const [draftAyahScopeMode, setDraftAyahScopeMode] = useState<'juz' | 'surah'>(roomSettings.ayahCompletion.scopeMode);
  const [draftAyahJuzs, setDraftAyahJuzs] = useState<number[]>(roomSettings.ayahCompletion.selectedJuzRange);
  const [draftAyahSurahs, setDraftAyahSurahs] = useState<string[]>(roomSettings.ayahCompletion.selectedSurahs);
  const [draftAyahSearch, setDraftAyahSearch] = useState('');

  // 2. مسودة تحديد اسم السورة
  const [draftSurahCount, setDraftSurahCount] = useState(roomSettings.surahName.questionsCount);
  const [draftSurahScopeMode, setDraftSurahScopeMode] = useState<'juz' | 'surah'>(roomSettings.surahName.scopeMode);
  const [draftSurahJuzs, setDraftSurahJuzs] = useState<number[]>(roomSettings.surahName.selectedJuzRange);
  const [draftSurahSurahs, setDraftSurahSurahs] = useState<string[]>(roomSettings.surahName.selectedSurahs);
  const [draftSurahSearch, setDraftSurahSearch] = useState('');

  // 3. مسودة المعلومات الإسلامية
  const [draftIslamicTopics, setDraftIslamicTopics] = useState<string[]>(roomSettings.islamicQuestions.topics);
  const [draftIslamicTopicCounts, setDraftIslamicTopicCounts] = useState<Record<string, number>>(roomSettings.islamicQuestions.topicCounts);
  const [draftIslamicCategories, setDraftIslamicCategories] = useState<string[]>(roomSettings.islamicQuestions.categories);
  const [draftIslamicLevels, setDraftIslamicLevels] = useState<any[]>(roomSettings.islamicQuestions.levels);

  // 4. مسودة الصوت
  const [draftAudioCount, setDraftAudioCount] = useState(roomSettings.audio?.questionsCount || 5);

  // 5. مسودة من أنا؟
  const [draftWhoAmICategories, setDraftWhoAmICategories] = useState<string[]>(roomSettings.whoAmI?.categories || []);
  const [draftWhoAmIQuestionCount, setDraftWhoAmIQuestionCount] = useState<number>(roomSettings.whoAmI?.questionsCount || 10);
  const [draftWhoAmICategoryCounts, setDraftWhoAmICategoryCounts] = useState<Record<string, number>>(roomSettings.whoAmI?.categoryCounts || {});

  // فتح نافذة التحدي مع تهيئة المسودة من الإعدادات الحالية
  const openModal = (skill: 'complete' | 'surah' | 'islamic' | 'audio' | 'who_am_i') => {
    if (skill === 'complete') {
      setDraftAyahCount(roomSettings.ayahCompletion.questionsCount);
      setDraftAyahScopeMode(roomSettings.ayahCompletion.scopeMode);
      setDraftAyahJuzs(roomSettings.ayahCompletion.selectedJuzRange);
      setDraftAyahSurahs(roomSettings.ayahCompletion.selectedSurahs);
      setDraftAyahSearch('');
    } else if (skill === 'surah') {
      setDraftSurahCount(roomSettings.surahName.questionsCount);
      setDraftSurahScopeMode(roomSettings.surahName.scopeMode);
      setDraftSurahJuzs(roomSettings.surahName.selectedJuzRange);
      setDraftSurahSurahs(roomSettings.surahName.selectedSurahs);
      setDraftSurahSearch('');
    } else if (skill === 'islamic') {
      setDraftIslamicTopics(roomSettings.islamicQuestions.topics);
      setDraftIslamicTopicCounts(roomSettings.islamicQuestions.topicCounts);
      setDraftIslamicCategories(roomSettings.islamicQuestions.categories);
      setDraftIslamicLevels(roomSettings.islamicQuestions.levels);
    } else if (skill === 'audio') {
      setDraftAudioCount(roomSettings.audio?.questionsCount || 5);
    } else if (skill === 'who_am_i') {
      setDraftWhoAmICategories(roomSettings.whoAmI?.categories || []);
      setDraftWhoAmIQuestionCount(roomSettings.whoAmI?.questionsCount || 10);
      setDraftWhoAmICategoryCounts(roomSettings.whoAmI?.categoryCounts || {});
    }
    setActiveModal(skill);
  };

  // قيود الذكاء لتحدي اسم السورة (داخل المسودة)
  const draftSurahValidation = useMemo(() => {
    return validateSurahChallengeScope(
      allChallenges,
      {
        scopeMode: draftSurahScopeMode,
        selectedJuzs: draftSurahJuzs,
        selectedSurahs: draftSurahSurahs
      },
      draftSurahCount
    );
  }, [allChallenges, draftSurahScopeMode, draftSurahJuzs, draftSurahSurahs, draftSurahCount]);

  // المتوفر فعلاً في القاعدة لإكمال الآية داخل النطاق المختار (لا يُولَّد شيء)
  const draftAyahAvailableCount = useMemo(
    () => Math.min(MAX_ROOM_COMPLETION, availableCompletion(completionBank, {
      scopeMode: draftAyahScopeMode,
      selectedJuzs: draftAyahJuzs,
      selectedSurahs: draftAyahSurahs
    }).length),
    [completionBank, draftAyahScopeMode, draftAyahSurahs, draftAyahJuzs]
  );
  // إن ضاق النطاق بعد كتابة العدد نزل العدد إلى المتاح (والخانة تبقى فارغة أثناء الكتابة)
  const ayahCount = (draftAyahCount as unknown) === '' ? draftAyahCount : Math.min(draftAyahCount, draftAyahAvailableCount);

  // حساب الأسئلة المتوفرة للتحدي الصوتي
  const draftAudioAvailableCount = useMemo(() => {
    const pool = allChallenges.filter((c: any) => (c.type || '').toUpperCase() === 'STANDARD');
    return (availableSkillCounts && availableSkillCounts.audio) ? availableSkillCounts.audio : (pool.length > 0 ? pool.length : 20);
  }, [allChallenges, availableSkillCounts]);

  // التحقق من حالة التحديات المفعلة لضبط الاستبعاد المتبادل (Mutual Exclusivity)
  const isWhoAmISelected = Boolean(roomSettings.whoAmI?.isSelected);
  const isAnyOtherSkillSelected = Boolean(
    roomSettings.ayahCompletion.isSelected ||
    roomSettings.surahName.isSelected ||
    roomSettings.islamicQuestions.isSelected ||
    roomSettings.audio?.isSelected
  );

  // دالة تفعيل التحديات مع الاستبعاد المتبادل (Mutual Exclusivity) لتحدي 'من أنا؟'
  const handleSkillToggle = (skillKey: 'complete' | 'surah' | 'islamic' | 'audio' | 'who_am_i') => {
    if (skillKey === 'who_am_i') {
      const willSelect = !roomSettings.whoAmI?.isSelected;
      if (willSelect) {
        // إذا كان التحدي الذي يحاول المستخدم تفعيله هو 'who_am_i'، قم بتفريغ أي تحديات أخرى مفعلة
        updateModularSettings({
          ...roomSettings,
          ayahCompletion: {
            ...roomSettings.ayahCompletion,
            isSelected: false
          },
          surahName: {
            ...roomSettings.surahName,
            isSelected: false
          },
          islamicQuestions: {
            ...roomSettings.islamicQuestions,
            isSelected: false
          },
          audio: roomSettings.audio
            ? { ...roomSettings.audio, isSelected: false }
            : undefined,
          whoAmI: {
            isSelected: true,
            questionsCount: roomSettings.whoAmI?.questionsCount || 10,
            categories: roomSettings.whoAmI?.categories || [],
            categoryCounts: roomSettings.whoAmI?.categoryCounts || {}
          }
        });
      } else {
        updateModularSettings({
          ...roomSettings,
          whoAmI: {
            ...roomSettings.whoAmI!,
            isSelected: false
          }
        });
      }
    } else {
      // إذا كان التحدي الذي يحاول المستخدم تفعيله أي تحدي آخر، فقم فوراً بإلغاء تفعيل 'who_am_i'
      const updated: ModularRoomSettings = {
        ...roomSettings,
        whoAmI: roomSettings.whoAmI ? { ...roomSettings.whoAmI, isSelected: false } : undefined
      };

      if (skillKey === 'complete') {
        updated.ayahCompletion = {
          ...updated.ayahCompletion,
          isSelected: !roomSettings.ayahCompletion.isSelected
        };
      } else if (skillKey === 'surah') {
        updated.surahName = {
          ...updated.surahName,
          isSelected: !roomSettings.surahName.isSelected
        };
      } else if (skillKey === 'islamic') {
        updated.islamicQuestions = {
          ...updated.islamicQuestions,
          isSelected: !roomSettings.islamicQuestions.isSelected
        };
      } else if (skillKey === 'audio' && updated.audio) {
        updated.audio = {
          ...updated.audio,
          isSelected: !roomSettings.audio?.isSelected
        };
      }

      updateModularSettings(updated);
    }
  };

  // قيود الذكاء لتحدي اسم السورة الحالي المحفوظ في الشاشة الرئيسية
  const savedSurahValidation = useMemo(() => {
    if (!roomSettings.surahName.isSelected) return { isValid: true, errorMessage: null };
    return validateSurahChallengeScope(
      allChallenges,
      {
        scopeMode: roomSettings.surahName.scopeMode,
        selectedJuzs: roomSettings.surahName.selectedJuzRange,
        selectedSurahs: roomSettings.surahName.selectedSurahs
      },
      roomSettings.surahName.questionsCount
    );
  }, [roomSettings.surahName, allChallenges]);

  // إجمالي الأسئلة المحسوبة
  const totalQuestions = useMemo(() => {
    let sum = 0;
    if (roomSettings.ayahCompletion.isSelected) sum += roomSettings.ayahCompletion.questionsCount;
    if (roomSettings.surahName.isSelected) sum += roomSettings.surahName.questionsCount;
    if (roomSettings.audio?.isSelected) sum += (roomSettings.audio.questionsCount || 0);
    if (roomSettings.islamicQuestions.isSelected) {
      if (roomSettings.islamicQuestions.topics.includes('all')) {
        sum += (roomSettings.islamicQuestions.topicCounts['all'] || 5);
      } else {
        sum += roomSettings.islamicQuestions.topics.reduce((acc, t) => acc + (roomSettings.islamicQuestions.topicCounts[t] || 0), 0);
      }
    }
    if (roomSettings.whoAmI?.isSelected) {
      sum += roomSettings.whoAmI.questionsCount || roomSettings.whoAmI.categories.reduce((acc, c) => acc + (roomSettings.whoAmI?.categoryCounts[c] || 0), 0);
    }
    return sum;
  }, [roomSettings]);

  const activeSkillsCount = useMemo(() => {
    return [
      roomSettings.ayahCompletion.isSelected,
      roomSettings.surahName.isSelected,
      roomSettings.islamicQuestions.isSelected,
      roomSettings.audio?.isSelected,
      roomSettings.whoAmI?.isSelected
    ].filter(Boolean).length;
  }, [roomSettings]);

  // تعطيل زر الإنشاء عند وجود خطأ بالتحقق أو 0 أسئلة
  const isSubmitDisabled =
    isSaving ||
    isCreatingRoom ||
    activeSkillsCount === 0 ||
    totalQuestions <= 0 ||
    (roomSettings.surahName.isSelected && !savedSurahValidation.isValid);

  return (
    <motion.div
      key={isEditMode ? "group_edit" : "group_create"}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className={isEditMode ? "w-full text-right" : "w-full max-w-2xl mx-auto pt-3 pb-36 sm:pb-48 text-right"}
      dir="rtl"
    >
      <div className={isEditMode ? "space-y-1" : ""}>
        {isEditMode ? (
          <div className="flex items-center justify-between gap-3 pb-1">
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-[#fef3c7] text-[#b45309] flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5" />
              </span>
              <div className="text-right">
                <h2 className="text-lg font-bold text-[#1c1917] dark:text-regalGold-100">تعديل إعدادات الغرفة</h2>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">تُطبَّق التعديلات على الغرفة فوراً</p>
              </div>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving || isCreatingRoom}
                aria-label="إغلاق"
                className="w-9 h-9 rounded-full bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="mb-3">
              <HubBackButton label="العودة لقائمة الغرف" onClick={() => setView('group_join')} />
            </div>
            <HubHeader
              title="إنشاء غرفة تحدي جماعية"
              sub="اختر المهارات واضبط إعدادات ونطاق كل مهارة بشكل مستقل"
            >
              <GroupGuideButton />
            </HubHeader>
          </>
        )}

        {/* اسم الغرفة ونوعها */}
        <HubGroupLabel>معلومات الغرفة</HubGroupLabel>
        <HubGroup>
          <div className="px-3.5 py-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-right">
            <label htmlFor="room-name" className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5">
              اسم الغرفة (اختياري)
            </label>
            <input
              id="room-name"
              type="text"
              maxLength={40}
              value={v1RoomName}
              onChange={(e) => setV1RoomName(e.target.value)}
              placeholder="مثال: تحدي الحُفّاظ، فرسان القرآن..."
              className={FIELD_CLASS}
            />
          </div>

          {/* نوع الخصوصية */}
          <div role="radiogroup" aria-label="نوع الغرفة" className="border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            {([
              { priv: false, icon: <Globe className="w-5 h-5" />, bg: '#d1fae5', color: '#065f46', title: 'غرفة عامة', sub: 'تظهر للجميع في قائمة الغرف' },
              { priv: true, icon: <Lock className="w-5 h-5" />, bg: '#fef3c7', color: '#b45309', title: 'غرفة خاصة', sub: 'محمية بكلمة مرور' },
            ] as const).map((opt) => {
              const on = v1IsPrivate === opt.priv;
              return (
                <button
                  key={String(opt.priv)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setV1IsPrivate(opt.priv)}
                  className="w-full flex items-center gap-3 px-3.5 py-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors"
                >
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: opt.bg, color: opt.color }}>
                    {opt.icon}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">{opt.title}</span>
                    <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">{opt.sub}</span>
                  </span>
                  <RadioDot on={on} />
                </button>
              );
            })}
          </div>

          {/* كلمة المرور للغرفة الخاصة */}
          {v1IsPrivate && (
            <div className="px-3.5 py-3 text-right space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="room-password" className="text-xs text-[#78716c] dark:text-regalGold-300/75 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>كلمة مرور الغرفة (مطلوبة)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowPasswordText(!showPasswordText)}
                  className="text-xs text-[#065f46] dark:text-holyEmerald-400 flex items-center gap-1 cursor-pointer"
                >
                  {showPasswordText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showPasswordText ? 'إخفاء' : 'إظهار'}</span>
                </button>
              </div>
              <input
                id="room-password"
                type={showPasswordText ? "text" : "password"}
                maxLength={30}
                value={v1RoomPassword}
                onChange={(e) => setV1RoomPassword(e.target.value)}
                placeholder="أدخل كلمة مرور الغرفة ليتمكن أصدقاؤك من الانضمام"
                required
                className={FIELD_CLASS}
              />
            </div>
          )}
        </HubGroup>

        {/* بطاقات المهارات المستقلة: صف لكل مهارة، الضغط يفتح إعداداتها والمفتاح يفعّلها */}
        <div className="flex items-center justify-between mt-5 mb-1.5 mx-1.5">
          <span className="text-xs text-[#78716c] dark:text-regalGold-300/75">مهارات التحدي</span>
          <span className="text-[11px] px-2 py-0.5 rounded-lg bg-[#d1fae5] text-[#065f46] dark:bg-emerald-500/15 dark:text-emerald-300">
            {activeSkillsCount} مهارات مفعلة • {totalQuestions} سؤال
          </span>
        </div>
        <HubGroup>
          {!systemSettings.hideCompletionChallenge && (
            <SkillRow
              id="complete"
              icon={<CheckCircle className="w-5 h-5" />}
              bg="#dbeafe"
              color="#1d4ed8"
              title="تحدي إكمال الآية"
              selected={roomSettings.ayahCompletion.isSelected}
              dimmed={isWhoAmISelected}
              summary={`${roomSettings.ayahCompletion.questionsCount} أسئلة • ${formatScopeSummary(
                roomSettings.ayahCompletion.scopeMode,
                roomSettings.ayahCompletion.selectedJuzRange,
                roomSettings.ayahCompletion.selectedSurahs
              )}`}
              hint={isWhoAmISelected ? 'معطّل (مستبعد مع من أنا؟)' : 'توقع الكلمات المفقودة في الآيات'}
              onToggle={() => handleSkillToggle('complete')}
              onOpen={() => openModal('complete')}
            />
          )}

          {!systemSettings.hideSurahChallenge && (
            <SkillRow
              id="surah"
              icon={<BookOpen className="w-5 h-5" />}
              bg={!savedSurahValidation.isValid && roomSettings.surahName.isSelected ? '#fef3c7' : '#f3e8ff'}
              color={!savedSurahValidation.isValid && roomSettings.surahName.isSelected ? '#b45309' : '#7e22ce'}
              title="تحديد اسم السورة"
              selected={roomSettings.surahName.isSelected}
              dimmed={isWhoAmISelected}
              summary={`${roomSettings.surahName.questionsCount} أسئلة • ${formatScopeSummary(
                roomSettings.surahName.scopeMode,
                roomSettings.surahName.selectedJuzRange,
                roomSettings.surahName.selectedSurahs
              )}`}
              hint={isWhoAmISelected ? 'معطّل (مستبعد مع من أنا؟)' : 'التعرف على أسماء السور للآيات'}
              onToggle={() => handleSkillToggle('surah')}
              onOpen={() => openModal('surah')}
            />
          )}

          <SkillRow
            id="islamic"
            icon={<BookOpen className="w-5 h-5" />}
            bg="#fef3c7"
            color="#b45309"
            title="معلومات إسلامية"
            selected={roomSettings.islamicQuestions.isSelected}
            dimmed={isWhoAmISelected}
            summary={`${roomSettings.islamicQuestions.topics.includes('all')
              ? `${roomSettings.islamicQuestions.topicCounts['all'] || roomSettings.islamicQuestions.questionsCount || 5} أسئلة • جميع المواضيع`
              : `${roomSettings.islamicQuestions.topics.reduce((sum, t) => sum + (roomSettings.islamicQuestions.topicCounts[t] || 0), 0)} أسئلة • ${roomSettings.islamicQuestions.topics.length} مواضيع`} • ${roomSettings.islamicQuestions.categories?.length || 1} مجالات • ${roomSettings.islamicQuestions.levels?.length === 3
                ? 'كل المستويات'
                : (roomSettings.islamicQuestions.levels || [1]).map(l => `المستوى ${l}`).join('، ')}`}
            hint={isWhoAmISelected ? 'معطّل (مستبعد مع من أنا؟)' : 'عقيدة، فقه، سيرة وتفسير'}
            onToggle={() => handleSkillToggle('islamic')}
            onOpen={() => openModal('islamic')}
          />

          {!systemSettings.hideAudioChallenge && (
            <SkillRow
              id="audio"
              icon={<Mic className="w-5 h-5" />}
              bg="#d1fae5"
              color="#065f46"
              title="التحدي الصوتي"
              selected={!!roomSettings.audio?.isSelected}
              dimmed={isWhoAmISelected}
              summary={`${roomSettings.audio?.questionsCount || 5} أسئلة صوتية`}
              hint={isWhoAmISelected ? 'معطّل (مستبعد مع من أنا؟)' : 'تلاوة بداية الآيات بالصوت'}
              onToggle={() => handleSkillToggle('audio')}
              onOpen={() => openModal('audio')}
            />
          )}

          <SkillRow
            id="who_am_i"
            icon={<HelpCircle className="w-5 h-5" />}
            bg="#e0e7ff"
            color="#4338ca"
            title="تحدي من أنا؟"
            selected={!!roomSettings.whoAmI?.isSelected}
            dimmed={isAnyOtherSkillSelected && !roomSettings.whoAmI?.isSelected}
            summary={roomSettings.whoAmI
              ? `${roomSettings.whoAmI.questionsCount || roomSettings.whoAmI.categories.reduce((sum, c) => sum + (roomSettings.whoAmI?.categoryCounts[c] || 0), 0)} سؤال • ${roomSettings.whoAmI.categories.length} فئات (${roomSettings.whoAmI.categories.join('، ')})`
              : ''}
            hint={isAnyOtherSkillSelected ? 'تحدٍ مستقل: تفعيله يلغي التحديات الأخرى' : 'تخمين الشخصيات بالتلميحات'}
            onToggle={() => handleSkillToggle('who_am_i')}
            onOpen={() => openModal('who_am_i')}
          />
        </HubGroup>
        <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-1.5 mx-1.5">
          «تخصيص» يفتح نطاق المهارة وعدد أسئلتها، والمفتاح يفعّلها أو يوقفها.
        </p>

        {/* تنبيه تحذيري عند وجود مانع في الشاشة الرئيسية لتحدي اسم السورة */}
        {roomSettings.surahName.isSelected && !savedSurahValidation.isValid && savedSurahValidation.errorMessage && (
          <div className="mt-4 p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex items-start gap-2.5 text-right text-xs text-[#92400e] dark:text-amber-200">
            <AlertTriangle className="w-[18px] h-[18px] text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">{savedSurahValidation.errorMessage}</div>
            <button
              type="button"
              onClick={() => openModal('surah')}
              className="px-2.5 py-1.5 bg-[#b45309] hover:bg-[#92400e] text-white rounded-lg text-[11px] font-medium shrink-0 cursor-pointer"
            >
              تعديل النطاق
            </button>
          </div>
        )}

        {/* المؤقت وطريقة الانتقال */}
        <HubGroupLabel>الوقت والانتقال</HubGroupLabel>
        <HubGroup>
          {/* مؤقت الأسئلة */}
          <div className="border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <button
              type="button"
              role="switch"
              aria-checked={v1Timer}
              onClick={() => setV1Timer(!v1Timer)}
              className="w-full flex items-center gap-3 px-3.5 py-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors"
            >
              <span className="w-10 h-10 rounded-xl bg-[#ffe4e6] text-[#be123c] flex items-center justify-center shrink-0">
                <Timer className="w-5 h-5" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">الوقت لكل سؤال</span>
                <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">{v1Timer ? 'المؤقت مفعل' : 'بلا مؤقت'}</span>
              </span>
              <Switch on={v1Timer} />
            </button>
            {v1Timer && (
              <div className="px-3.5 pb-3 relative flex items-center">
                <input
                  type="number"
                  min={0}
                  max={300}
                  aria-label="عدد الثواني لكل سؤال"
                  value={v1TimePerQuestion || ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setV1TimePerQuestion('' as any);
                      return;
                    }
                    const val = parseInt(raw, 10);
                    setV1TimePerQuestion(isNaN(val) ? 0 : Math.max(0, Math.min(300, val)));
                  }}
                  onFocus={(e) => {
                    e.target.select();
                    if (e.target.value === '0') {
                      setV1TimePerQuestion('' as any);
                    }
                  }}
                  onBlur={(e) => {
                    if (e.target.value === '') {
                      setV1TimePerQuestion(0);
                    }
                  }}
                  placeholder="اكتب الثواني (مثال: 20)"
                  className={`${FIELD_CLASS} pl-14`}
                />
                <span className="absolute left-7 text-xs text-[#78716c] pointer-events-none">ثانية</span>
              </div>
            )}
          </div>

          {/* طريقة الانتقال بين الأسئلة */}
          <div role="radiogroup" aria-label="طريقة الانتقال بين الأسئلة">
            {([
              { mode: 'SYNC', icon: <Users className="w-5 h-5" />, bg: '#d1fae5', color: '#065f46', title: 'متزامن للجميع', sub: 'ينتقل الجميع سوياً عندما يجيب كل الحاضرين أو ينتهي الوقت.' },
              { mode: 'ASYNC', icon: <Zap className="w-5 h-5" />, bg: '#ffedd5', color: '#c2410c', title: 'تلقائي فردي', sub: 'ينتقل كل لاعب فور إجابته دون انتظار البقية.' },
            ] as const).map((opt) => {
              const on = v1TransitionMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setV1TransitionMode(opt.mode)}
                  className="w-full flex items-center gap-3 px-3.5 py-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 last:border-b-0"
                >
                  <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: opt.bg, color: opt.color }}>
                    {opt.icon}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">{opt.title}</span>
                    <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed">{opt.sub}</span>
                  </span>
                  <RadioDot on={on} />
                </button>
              );
            })}
          </div>
        </HubGroup>

        {/* Fewer than 10 questions: the room gives no cup (it can still be created) */}
        {showRoomMinQuestionsWarning(totalQuestions, isWhoAmISelected) && (
          <div
            data-testid="room-min-questions-warning"
            role="note"
            className="mt-4 p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 text-xs text-[#92400e] dark:text-amber-200 flex items-center gap-2.5"
          >
            <Trophy className="w-[18px] h-[18px] text-[#b45309] shrink-0" />
            <span>{ROOM_MIN_QUESTIONS_WARNING}</span>
          </div>
        )}

        {/* أزرار الحفظ والإنشاء النهائية */}
        <div className="pt-5 space-y-2">
          <button
            type="button"
            data-room-submit
            onClick={isEditMode ? (onSubmitEdit || handleCreateV1) : handleCreateV1}
            disabled={isSubmitDisabled}
            className={`w-full py-3.5 rounded-2xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${
              isSubmitDisabled
                ? 'bg-[#e7e5e4] dark:bg-obsidian-800 text-[#a8a29e] cursor-not-allowed'
                : 'bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-[0.99] cursor-pointer'
            }`}
          >
            {isSaving || isCreatingRoom ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : isEditMode ? (
              <>
                <Check className="w-4 h-4" />
                <span>حفظ التعديلات ({totalQuestions} سؤال)</span>
              </>
            ) : (
              <>
                <span>أنشئ الغرفة الآن ({totalQuestions} سؤال)</span>
                <ArrowLeft className="w-4 h-4" />
              </>
            )}
          </button>

          {isEditMode && onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isCreatingRoom}
              className="w-full py-2.5 text-[#78716c] hover:text-[#1c1917] transition-colors text-xs cursor-pointer"
            >
              إلغاء
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* النوافذ المنبثقة المستقلة (MODULAR MODALS) لكل مهارة */}
      {/* ========================================================================= */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {activeModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                className="relative w-full max-w-xl bg-white dark:bg-obsidian-900 rounded-[22px] p-4 sm:p-5 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right space-y-4 max-h-[90vh] overflow-y-auto"
                dir="rtl"
                onClick={(e) => e.stopPropagation()}
              >
              {/* ---------------- 1. نافذة تحدي إكمال الآية ---------------- */}
              {activeModal === 'complete' && (
                <>
                  <div className="flex items-center justify-between border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#dbeafe] text-[#1d4ed8] flex items-center justify-center">
                        <CheckCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">إعدادات تحدي إكمال الآية</h3>
                        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">حدد نطاق الآيات وعدد الأسئلة المطلوبة</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="w-8 h-8 rounded-full bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* عدد الأسئلة */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#44403c] dark:text-regalGold-200">
                      <span>عدد الأسئلة المطلوبة:</span>
                      <span className="text-[#065f46]">{questionsWord(Number(ayahCount) || 0)}</span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={draftAyahAvailableCount > 0 ? draftAyahAvailableCount : 1}
                        value={ayahCount}
                        disabled={draftAyahAvailableCount === 0}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setDraftAyahCount('' as any);
                            return;
                          }
                          const num = parseInt(raw, 10);
                          if (isNaN(num)) {
                            setDraftAyahCount('' as any);
                            return;
                          }
                          if (draftAyahAvailableCount > 0 && num > draftAyahAvailableCount) {
                            setDraftAyahCount(draftAyahAvailableCount);
                          } else {
                            setDraftAyahCount(num);
                          }
                        }}
                        onFocus={(e) => {
                          e.target.select();
                          if (e.target.value === '0') {
                            setDraftAyahCount('' as any);
                          }
                        }}
                        onBlur={(e) => {
                          if (e.target.value === '' || Number(e.target.value) < 1) {
                            setDraftAyahCount(1);
                          }
                        }}
                        className="w-full p-3 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-center text-lg font-bold font-mono text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] transition-all"
                        placeholder="أدخل عدد الأسئلة"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#78716c] dark:text-regalGold-300/75 px-1">
                      <span>الحد الأدنى: 1 سؤال</span>
                      <span>
                        الحد الأقصى المتاح:{' '}
                        <strong className="text-[#065f46]">
                          {questionsWord(draftAyahAvailableCount)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {draftAyahAvailableCount === 0 && (
                    <div role="status" className="p-3 rounded-2xl bg-[#fef3c7] text-[#92400e] text-xs leading-relaxed flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="flex-1">{NO_COMPLETION_QUESTIONS}</span>
                    </div>
                  )}

                  {/* مكون النطاق المستقل لإكمال الآية */}
                  <div className="pt-1">
                    <ScopeSelector
                      scopeMode={draftAyahScopeMode}
                      setScopeMode={setDraftAyahScopeMode}
                      selectedJuzs={draftAyahJuzs}
                      setSelectedJuzs={setDraftAyahJuzs}
                      selectedSurahs={draftAyahSurahs}
                      setSelectedSurahs={setDraftAyahSurahs}
                      surahSearch={draftAyahSearch}
                      setSurahSearch={setDraftAyahSearch}
                      title="نطاق أسئلة إكمال الآية"
                      description="حدد أجزاء أو سور معينة لحصر أسئلة إكمال الآية داخلها"
                    />
                  </div>

                  {/* أزرار الحفظ */}
                  <div className="pt-2 flex items-center gap-3">
                    <button
                      type="button"
                      disabled={draftAyahAvailableCount === 0}
                      onClick={() => {
                        updateModularSettings({
                          ...roomSettings,
                          ayahCompletion: {
                            isSelected: true,
                            questionsCount: Math.max(1, Number(ayahCount) || 1),
                            scopeMode: draftAyahScopeMode,
                            selectedJuzRange: draftAyahJuzs,
                            selectedSurahs: draftAyahSurahs
                          },
                          whoAmI: roomSettings.whoAmI ? { ...roomSettings.whoAmI, isSelected: false } : undefined
                        });
                        setActiveModal(null);
                      }}
                      className="flex-1 py-3 disabled:opacity-50 disabled:cursor-not-allowed bg-[#064e3b] hover:bg-[#065f46] text-white rounded-2xl font-medium text-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      <span>حفظ الإعدادات وتفعيل المهارة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="py-3 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] rounded-2xl font-medium text-sm cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </>
              )}

              {/* ---------------- 2. نافذة تحدي اسم السورة مع قيود الذكاء ---------------- */}
              {activeModal === 'surah' && (
                <>
                  <div className="flex items-center justify-between border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#f3e8ff] text-[#7e22ce] flex items-center justify-center">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">إعدادات تحدي تحديد اسم السورة</h3>
                        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">حدد نطاق السور وعدد الأسئلة مع قيود الذكاء</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="w-8 h-8 rounded-full bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* عدد الأسئلة */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#44403c] dark:text-regalGold-200">
                      <span>عدد الأسئلة المطلوبة:</span>
                      <span className="text-[#065f46]">{draftSurahCount} أسئلة</span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={draftSurahValidation.availableQuestionsCount > 0 ? draftSurahValidation.availableQuestionsCount : 1}
                        value={draftSurahCount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setDraftSurahCount('' as any);
                            return;
                          }
                          const num = parseInt(raw, 10);
                          if (isNaN(num)) {
                            setDraftSurahCount('' as any);
                            return;
                          }
                          if (draftSurahValidation.availableQuestionsCount > 0 && num > draftSurahValidation.availableQuestionsCount) {
                            setDraftSurahCount(draftSurahValidation.availableQuestionsCount);
                          } else {
                            setDraftSurahCount(num);
                          }
                        }}
                        onFocus={(e) => {
                          e.target.select();
                          if (e.target.value === '0') {
                            setDraftSurahCount('' as any);
                          }
                        }}
                        onBlur={(e) => {
                          if (e.target.value === '' || Number(e.target.value) < 1) {
                            setDraftSurahCount(1);
                          }
                        }}
                        className="w-full p-3 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-center text-lg font-bold font-mono text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] transition-all"
                        placeholder="أدخل عدد الأسئلة"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#78716c] dark:text-regalGold-300/75 px-1">
                      <span>الحد الأدنى: 1 سؤال</span>
                      <span>
                        الحد الأقصى المتاح:{' '}
                        <strong className="text-[#065f46]">
                          {draftSurahValidation.availableQuestionsCount} سؤال
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* مكون النطاق المستقل لتحدي اسم السورة */}
                  <div className="pt-1">
                    <ScopeSelector
                      scopeMode={draftSurahScopeMode}
                      setScopeMode={setDraftSurahScopeMode}
                      selectedJuzs={draftSurahJuzs}
                      setSelectedJuzs={setDraftSurahJuzs}
                      selectedSurahs={draftSurahSurahs}
                      setSelectedSurahs={setDraftSurahSurahs}
                      surahSearch={draftSurahSearch}
                      setSurahSearch={setDraftSurahSearch}
                      title="نطاق سور التحدي (منفصل تماماً)"
                      description="اختر أجزاء أو سور لحصر أسئلة اسم السورة وتفعيل مكافأة الحُفّاظ"
                    />
                  </div>

                  {/* قيود الذكاء (تحذير وتنبيه فوري داخل النافذة) */}
                  {!draftSurahValidation.isValid && draftSurahValidation.errorMessage && (
                    <motion.div
                      initial={{ opacity: 0, y: -5 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-3.5 rounded-[18px] bg-[#fffbeb] border-[0.5px] border-[#f59e0b]/40 text-[#92400e] text-xs flex items-start gap-2.5 leading-relaxed"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="flex-1">
                        {draftSurahValidation.errorMessage}
                      </div>
                    </motion.div>
                  )}

                  {/* أزرار الحفظ مع التعطيل إذا كانت الشروط غير مستوفاة */}
                  <div className="pt-2 flex items-center gap-3">
                    <button
                      type="button"
                      disabled={!draftSurahValidation.isValid}
                      onClick={() => {
                        if (!draftSurahValidation.isValid) return;
                        updateModularSettings({
                          ...roomSettings,
                          surahName: {
                            isSelected: true,
                            questionsCount: Math.max(1, draftSurahCount),
                            scopeMode: draftSurahScopeMode,
                            selectedJuzRange: draftSurahJuzs,
                            selectedSurahs: draftSurahSurahs
                          },
                          whoAmI: roomSettings.whoAmI ? { ...roomSettings.whoAmI, isSelected: false } : undefined
                        });
                        setActiveModal(null);
                      }}
                      className={`flex-1 py-3 rounded-2xl font-medium text-sm transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        !draftSurahValidation.isValid
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none border border-slate-300'
                          : 'bg-[#064e3b] hover:bg-[#065f46] text-white'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>حفظ الإعدادات وتفعيل المهارة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="py-3 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] rounded-2xl font-medium text-sm cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </>
              )}

              {/* ---------------- 3. نافذة معلومات إسلامية (المكون المستقل المتطابق) ---------------- */}
              {activeModal === 'islamic' && (
                <>
                  <div className="flex items-center justify-between border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">إعدادات المعلومات الإسلامية</h3>
                        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">حدد المجالات الإسلامية ومستويات الصعوبة والمواضيع المطلوبة</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="w-8 h-8 rounded-full bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <IslamicInfoSettingsForm
                    settings={{
                      categories: draftIslamicCategories,
                      levels: draftIslamicLevels,
                      topics: draftIslamicTopics,
                      topicCounts: draftIslamicTopicCounts,
                      questionsCount: draftIslamicTopics.includes('all')
                        ? (draftIslamicTopicCounts['all'] || 5)
                        : draftIslamicTopics.reduce((sum, t) => sum + (draftIslamicTopicCounts[t] || 0), 0)
                    }}
                    onChange={(updated) => {
                      setDraftIslamicCategories(updated.categories);
                      setDraftIslamicLevels(updated.levels);
                      setDraftIslamicTopics(updated.topics);
                      setDraftIslamicTopicCounts(updated.topicCounts);
                    }}
                    onSave={(finalSettings) => {
                      const cats = finalSettings?.categories || draftIslamicCategories;
                      const lvls = finalSettings?.levels || draftIslamicLevels;
                      const tops = finalSettings?.topics || draftIslamicTopics;
                      const counts = finalSettings?.topicCounts || draftIslamicTopicCounts;
                      const totalQ = finalSettings?.questionsCount !== undefined
                        ? finalSettings.questionsCount
                        : (tops.includes('all')
                            ? (counts['all'] || 5)
                            : tops.reduce((sum, t) => sum + (counts[t] || 0), 0));

                      setDraftIslamicCategories(cats);
                      setDraftIslamicLevels(lvls);
                      setDraftIslamicTopics(tops);
                      setDraftIslamicTopicCounts(counts);

                      updateModularSettings({
                        ...roomSettings,
                        islamicQuestions: {
                          isSelected: true,
                          questionsCount: Math.max(1, totalQ),
                          categories: cats,
                          topics: tops,
                          topicCounts: counts,
                          levels: lvls
                        },
                        whoAmI: roomSettings.whoAmI ? { ...roomSettings.whoAmI, isSelected: false } : undefined
                      });
                      setActiveModal(null);
                    }}
                    onCancel={() => setActiveModal(null)}
                    saveButtonText="حفظ الإعدادات وتفعيل المهارة"
                    showActionButtons={true}
                  />
                </>
              )}

              {/* ---------------- 4. نافذة التحدي الصوتي ---------------- */}
              {activeModal === 'audio' && (
                <>
                  <div className="flex items-center justify-between border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#d1fae5] text-[#065f46] flex items-center justify-center">
                        <Mic className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">إعدادات التحدي الصوتي</h3>
                        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">حدد عدد الأسئلة الصوتية</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="w-8 h-8 rounded-full bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] flex items-center justify-center transition-all cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#44403c] dark:text-regalGold-200">
                      <span>عدد الأسئلة:</span>
                      <span className="text-[#065f46]">{draftAudioCount} أسئلة</span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={draftAudioAvailableCount > 0 ? draftAudioAvailableCount : 1}
                        value={draftAudioCount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setDraftAudioCount('' as any);
                            return;
                          }
                          const num = parseInt(raw, 10);
                          if (isNaN(num)) {
                            setDraftAudioCount('' as any);
                            return;
                          }
                          if (draftAudioAvailableCount > 0 && num > draftAudioAvailableCount) {
                            setDraftAudioCount(draftAudioAvailableCount);
                          } else {
                            setDraftAudioCount(num);
                          }
                        }}
                        onFocus={(e) => {
                          e.target.select();
                          if (e.target.value === '0') {
                            setDraftAudioCount('' as any);
                          }
                        }}
                        onBlur={(e) => {
                          if (e.target.value === '' || Number(e.target.value) < 1) {
                            setDraftAudioCount(1);
                          }
                        }}
                        className="w-full p-3 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-center text-lg font-bold font-mono text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] transition-all"
                        placeholder="أدخل عدد الأسئلة"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#78716c] dark:text-regalGold-300/75 px-1">
                      <span>الحد الأدنى: 1 سؤال</span>
                      <span>
                        الحد الأقصى المتاح:{' '}
                        <strong className="text-[#065f46] font-black">
                          {draftAudioAvailableCount} سؤال
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        updateModularSettings({
                          ...roomSettings,
                          audio: {
                            isSelected: true,
                            questionsCount: draftAudioCount
                          },
                          whoAmI: roomSettings.whoAmI ? { ...roomSettings.whoAmI, isSelected: false } : undefined
                        });
                        setActiveModal(null);
                      }}
                      className="flex-1 py-3 bg-[#064e3b] hover:bg-[#065f46] text-white rounded-2xl font-medium text-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      <span>حفظ الإعدادات وتفعيل المهارة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="py-3 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#57534e] rounded-2xl font-medium text-sm cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </>
              )}

              {/* ---------------- 5. نافذة تحدي من أنا؟ ---------------- */}
              {activeModal === 'who_am_i' && (
                <WhoAmISettingsModal
                  isEmbedded={true}
                  selectedCategories={draftWhoAmICategories}
                  questionCount={draftWhoAmIQuestionCount}
                  availableCategories={whoAmIAvailableCategories}
                  onSave={(payload) => {
                    setDraftWhoAmICategories(payload.categories);
                    setDraftWhoAmIQuestionCount(payload.questionsCount);
                    setDraftWhoAmICategoryCounts(payload.categoryCounts);
                    // The room is created / edited from these (handleCreateV1, handleUpdateRoomSettings).
                    setSelectedWhoAmICategories(payload.categories);
                    setWhoAmICategoryCounts(payload.categoryCounts);
                    updateModularSettings({
                      ...roomSettings,
                      ayahCompletion: { ...roomSettings.ayahCompletion, isSelected: false },
                      surahName: { ...roomSettings.surahName, isSelected: false },
                      islamicQuestions: { ...roomSettings.islamicQuestions, isSelected: false },
                      audio: roomSettings.audio ? { ...roomSettings.audio, isSelected: false } : undefined,
                      whoAmI: {
                        isSelected: true,
                        questionsCount: payload.questionsCount,
                        categories: payload.categories,
                        categoryCounts: payload.categoryCounts
                      }
                    });
                    setActiveModal(null);
                  }}
                  onCancel={() => setActiveModal(null)}
                />
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>,
      document.body
    )}
    </motion.div>
  );
};

export default GroupCreatePage;
