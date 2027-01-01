import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Plus, Edit2, Trash2, Save, X, BookOpen,
  LayoutDashboard, Search, MapPin, Megaphone, Wand2, AlertCircle, ArrowRight,
  Hash, List, ChevronDown, ChevronUp, ChevronLeft, Users, Shield, Loader2, Home,
  Crown, Lock, KeyRound, Copy, Check, User, Menu, LogOut, UserX, UserCheck,
  Trophy, Star, RefreshCw, Eye, EyeOff, ShieldCheck, CheckCircle2, XCircle,
  Smartphone, Mail, ExternalLink, Clock, CheckCircle, Video, Play, Rocket,
  HelpCircle, Headset, Bell, Lightbulb, AlertTriangle, Building2, Mic, PenLine, Flag, Activity, FileWarning, BarChart3, Scissors,
  ClipboardPaste,
} from 'lucide-react';
import { searchGroupedAyahsByStart, searchGroupedAyahs, findAyahsMatchingPrefix, GroupedAyah } from '../../services/QuranRepository';
import { ALL_QURAN_SURAHS, getJuzsForSurah, formatJuzsDescription, JUZ_NAMES_AR } from '../../services/JuzRepository';
import {
  normalizeCompletionOptions,
  parseCompletionSurahAndJuz,
  completionPlaceToSave,
  juzNamedIn,
  splitAyahAtWordIndex,
  suggestSmartAyahSplitIndex,
  getRecommendedAyahSplitIndices,
  generateTieredCompletionDistractors,
  type GeneratedDistractor
} from '../../services/completionHelpers';
import { toast } from '../../contexts/AppContext';
import { INITIAL_ISLAMIC_VIDEOS, VIDEO_CATEGORIES, IslamicVideo } from '../../data/islamicVideosData';
import ConfirmModal from '../ConfirmModal';
import WhoAmIAdmin from './WhoAmIAdmin';
import NotificationAdmin from './NotificationAdmin';
import AdminPermissionsPanel from './AdminPermissionsPanel';
import ReportsPanel from './ReportsPanel';
import QuestionReportsPanel, { type AdminQuestionReport } from './QuestionReportsPanel';
import RatingsPanel from './RatingsPanel';
import SupportPanel from './SupportPanel';
import GroupReportsPanel from './GroupReportsPanel';
import { useSupportOn } from '../../lib/supportStore';
import { forgetAdminSection, wantedAdminSection } from '../../lib/adminSection';
import StatsPanel from './StatsPanel';
import CompletionStatsPanel from './CompletionStatsPanel';
import CompletionImport from './CompletionImport';
import SurahSuggestions from './SurahSuggestions';
import { versesForSurahs } from '../../services/surahSuggestions';
import CompletionVersePicker from './CompletionVersePicker';
import { questionWithStart, surahIdOf, takenStartMessage, verseAfter, verseToCut } from '../../services/completionVerses';
import type { OpenFromRoom } from './StatsRooms';
import PlayerStreakAdmin from './PlayerStreakAdmin';
import PlayerChatStop from './PlayerChatStop';
import { NOT_ALLOWED, can, questionSection, type AdminPermissions, type PermissionSection } from '../../../api/_lib/adminPermissions';
import { levelLabel, levelOf } from '../../../api/_lib/questionLevel';
import AdminActivityPanel, { type AdminActivityLogItem } from './AdminActivityPanel';
import WhatsNewAdminSection from './WhatsNewAdminSection';
import { appAlert, appConfirm } from '../../lib/appDialog';
import {
  dispatchAdminFocusTarget,
  resolveActivityNavigationTarget,
  type ActivityNavInput,
  scrollAndGlowAdminTarget,
} from '../../lib/adminActivityNavigation';
import { supabase } from '../../services/supabase';
import { useBackLayer } from '../../lib/backLayers';

interface Verse {
  id: string;
  text: string;
  surah: string;
  number: string | number;
  juz?: number;
}

interface Challenge {
  id: number;
  keyword: string;
  verses: Verse[];
  category?: string;
  level?: string;
  type?: string;
  audioUrl?: string;
  options?: any[];
  correctText?: string;
  surah?: string | null;
  juz?: number | null;
}

interface PlayerUser {
  id: number;
  name: string;
  username: string;
  uniquePlayerId?: string | null;
  points: number;
  cups: number;
  isBlocked: boolean;
  activeFrame?: string | null;
  seerahCompleted?: boolean;
  generalCompleted?: boolean;
  quranCompleted?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface AdminDashboardProps {
  token: string;
  isSuperAdmin: boolean;
  adminRole?: string;
  currentUsername?: string;
  currentName?: string;
  currentAdminId?: number | null;
  canManageUsers?: boolean;
  onPermissionsUpdated?: (canManageUsers: boolean) => void;
  systemSettings?: {
    hideAudioChallenge: boolean;
    hideCompletionChallenge: boolean;
    hideSurahChallenge: boolean;
    hideIslamicVideos?: boolean;
    hideCity?: boolean;
    hideGroupChallenge?: boolean;
  };
  onSettingsUpdated?: () => void;
  onLogout: () => void;
  onBackHome: () => void;
}

const SurahPickerDropdown: React.FC<{
  value: string;
  onChange: (surahName: string) => void;
  index: number;
}> = ({ value, onChange, index }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const filteredSurahs = useMemo(() => {
    if (!search.trim()) return ALL_QURAN_SURAHS;
    const cleanSearch = search.trim().replace(/^سورة\s+/, '');
    const normSearch = cleanSearch.replace(/[أإآ]/g, 'ا');
    return ALL_QURAN_SURAHS.filter(s => {
      const sName = s.name.replace(/^سورة\s+/, '');
      const sNorm = sName.replace(/[أإآ]/g, 'ا');
      return sName.includes(cleanSearch) || sNorm.includes(normSearch) || String(s.id).includes(cleanSearch);
    });
  }, [search]);

  const juzs = useMemo(() => {
    return value ? getJuzsForSurah(value) : [];
  }, [value]);

  const selectedSurahMeta = useMemo(() => {
    if (!value) return null;
    const clean = value.replace(/^سورة\s+/, '').trim();
    return ALL_QURAN_SURAHS.find(s => s.name === clean || s.name === value);
  }, [value]);

  return (
    <div className="space-y-2 relative" ref={dropdownRef}>
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`w-full px-5 py-4 rounded-2xl bg-white border-2 text-right font-bold text-base flex items-center justify-between transition-all ${
            isOpen 
              ? 'border-brand-emerald shadow-md ring-2 ring-brand-emerald/10' 
              : value 
                ? 'border-brand-emerald/50 bg-brand-emerald/5 text-slate-800' 
                : 'border-slate-200 text-slate-400 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center text-xs font-black shrink-0">
              {selectedSurahMeta ? selectedSurahMeta.id : index + 1}
            </span>
            <span className={`truncate ${value ? 'text-slate-900 font-black text-base md:text-lg' : 'text-slate-400 font-bold'}`}>
              {value ? `سورة ${value.replace(/^سورة\s+/, '')}` : 'اضغط لاختيار اسم السورة...'}
            </span>
          </div>
          <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>

        {isOpen && (
          <div className="absolute z-50 top-full mt-2 left-0 right-0 bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden p-3 animate-in fade-in slide-in-from-top-2 duration-150">
            {/* Search Input */}
            <div className="relative mb-2">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث باسم السورة أو رقمها (مثال: البقرة، 2، الكهف)..."
                className="w-full pr-10 pl-14 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-bold outline-none focus:border-brand-emerald focus:bg-white transition-all text-right"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                >
                  مسح
                </button>
              )}
            </div>

            {/* List */}
            <div className="max-h-60 overflow-y-auto space-y-1 custom-scrollbar pr-1">
              {filteredSurahs.map((surah) => {
                const isSelected = selectedSurahMeta?.id === surah.id;
                const sJuzs = getJuzsForSurah(surah.id);
                return (
                  <button
                    key={surah.id}
                    type="button"
                    onClick={() => {
                      onChange(surah.name);
                      setIsOpen(false);
                      setSearch('');
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-right flex items-center justify-between text-xs sm:text-sm transition-all ${
                      isSelected
                        ? 'bg-brand-emerald text-white font-black shadow-xs'
                        : 'hover:bg-brand-emerald/10 text-slate-700 hover:text-brand-emerald font-bold'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-6 h-6 rounded-lg text-xs flex items-center justify-center font-black shrink-0 ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      }`}>
                        {surah.id}
                      </span>
                      <span className="truncate">سورة {surah.name}</span>
                    </div>

                    <span className={`text-[10px] sm:text-[11px] font-bold shrink-0 mr-2 ${
                      isSelected ? 'text-white/90' : 'text-slate-400'
                    }`}>
                      {formatJuzsDescription(sJuzs)}
                    </span>
                  </button>
                );
              })}

              {filteredSurahs.length === 0 && (
                <div className="py-6 text-center text-slate-400 text-xs font-bold">
                  لم يتم العثور على سورة بهذا الاسم
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Auto-detected Juz(s) Badges Display */}
      {juzs.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3 bg-linear-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-brand-gold shrink-0" />
              يقع تلقائياً في:
            </span>
            {juzs.map((j) => (
              <span
                key={j}
                className="px-2.5 py-0.5 bg-white text-emerald-800 font-black text-xs rounded-xl border border-emerald-300/80 shadow-2xs flex items-center gap-1"
              >
                <span>الجزء {JUZ_NAMES_AR[j] || j}</span>
                <span className="text-[10px] text-emerald-600 font-bold">({j})</span>
              </span>
            ))}
          </div>

          <div className="text-[11px] font-black text-emerald-700 bg-white/70 px-2.5 py-1 rounded-xl border border-emerald-200/60 mr-auto sm:mr-0">
            {formatJuzsDescription(juzs)}
          </div>
        </motion.div>
      )}
    </div>
  );
};

const CompletionSurahJuzPicker: React.FC<{
  value: string;
  onChange: (category: string) => void;
}> = ({ value, onChange }) => {
  const [isSurahOpen, setIsSurahOpen] = useState(false);
  const [isJuzOpen, setIsJuzOpen] = useState(false);
  const [surahSearch, setSurahSearch] = useState('');
  const [showManualEdit, setShowManualEdit] = useState(false);

  const surahDropdownRef = React.useRef<HTMLDivElement>(null);
  const juzDropdownRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (surahDropdownRef.current && !surahDropdownRef.current.contains(e.target as Node)) {
        setIsSurahOpen(false);
      }
      if (juzDropdownRef.current && !juzDropdownRef.current.contains(e.target as Node)) {
        setIsJuzOpen(false);
      }
    };
    if (isSurahOpen || isJuzOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isSurahOpen, isJuzOpen]);

  // Parse current value to extract surah and juz
  const parsed = useMemo(() => {
    if (!value || !value.trim()) return { surah: null, juz: null };

    // Surah extraction
    let foundSurah: typeof ALL_QURAN_SURAHS[0] | null = null;
    for (const s of ALL_QURAN_SURAHS) {
      if (value.includes(`سورة ${s.name}`) || value.includes(s.name)) {
        if (!foundSurah || s.name.length > foundSurah.name.length) {
          foundSurah = s;
        }
      }
    }

    // Juz extraction
    return { surah: foundSurah, juz: juzNamedIn(value) };
  }, [value]);

  const selectedSurah = parsed.surah;
  const selectedJuz = parsed.juz;

  const filteredSurahs = useMemo(() => {
    if (!surahSearch.trim()) return ALL_QURAN_SURAHS;
    const cleanSearch = surahSearch.trim().replace(/^سورة\s+/, '');
    const normSearch = cleanSearch.replace(/[أإآ]/g, 'ا');
    return ALL_QURAN_SURAHS.filter(s => {
      const sName = s.name.replace(/^سورة\s+/, '');
      const sNorm = sName.replace(/[أإآ]/g, 'ا');
      return sName.includes(cleanSearch) || sNorm.includes(normSearch) || String(s.id).includes(cleanSearch);
    });
  }, [surahSearch]);

  const surahJuzs = useMemo(() => {
    return selectedSurah ? getJuzsForSurah(selectedSurah.id) : [];
  }, [selectedSurah]);

  const handleSelectSurah = (surah: typeof ALL_QURAN_SURAHS[0]) => {
    setIsSurahOpen(false);
    setSurahSearch('');

    const potentialJuzs = getJuzsForSurah(surah.id);
    let newJuz = selectedJuz;
    if (!newJuz || !potentialJuzs.includes(newJuz)) {
      newJuz = potentialJuzs[0] || null;
    }

    let result = `سورة ${surah.name}`;
    if (newJuz) {
      result += ` - الجزء ${JUZ_NAMES_AR[newJuz] || newJuz}`;
    }
    onChange(result);
  };

  const handleSelectJuz = (juzNum: number) => {
    setIsJuzOpen(false);
    let result = '';
    if (selectedSurah) {
      result = `سورة ${selectedSurah.name} - الجزء ${JUZ_NAMES_AR[juzNum] || juzNum}`;
    } else {
      result = `الجزء ${JUZ_NAMES_AR[juzNum] || juzNum}`;
    }
    onChange(result);
  };

  const handleClear = () => {
    onChange('');
    setIsSurahOpen(false);
    setIsJuzOpen(false);
  };

  return (
    <div className="bg-white p-5 md:p-6 rounded-3xl border-2 border-slate-100 shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <label className="text-xs md:text-sm font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-brand-emerald" />
            <span>بأي سورة وبأي جزء</span>
          </label>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-500 border border-slate-200">
            اختياري
          </span>
        </div>

        {value && (
          <button
            type="button"
            onClick={handleClear}
            className="text-xs font-black text-rose-500 hover:text-rose-600 hover:bg-rose-50 px-2.5 py-1 rounded-xl transition-all flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            <span>مسح التحديد</span>
          </button>
        )}
      </div>

      {/* Two action buttons: Choose Surah & Choose Juz */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* 1. Button Choose Surah */}
        <div className="relative" ref={surahDropdownRef}>
          <label className="block text-[10px] font-black text-slate-400 uppercase mb-1.5 mr-1">
            اختيار السورة
          </label>
          <button
            type="button"
            onClick={() => {
              setIsSurahOpen(!isSurahOpen);
              setIsJuzOpen(false);
            }}
            className={`w-full px-4 py-3.5 rounded-2xl border-2 text-right font-bold text-sm flex items-center justify-between transition-all ${
              isSurahOpen
                ? 'border-brand-emerald shadow-md ring-2 ring-brand-emerald/10 bg-white'
                : selectedSurah
                  ? 'border-brand-emerald/40 bg-brand-emerald/5 text-slate-900'
                  : 'border-slate-200 bg-slate-50/50 text-slate-400 hover:border-slate-300 hover:bg-white'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                selectedSurah ? 'bg-brand-emerald text-white shadow-xs' : 'bg-slate-200 text-slate-500'
              }`}>
                {selectedSurah ? selectedSurah.id : <BookOpen className="w-3.5 h-3.5" />}
              </span>
              <span className={`truncate ${selectedSurah ? 'text-slate-800 font-black' : 'text-slate-500 font-bold'}`}>
                {selectedSurah ? `سورة ${selectedSurah.name}` : 'اضغط لاختيار السورة'}
              </span>
            </div>
            <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isSurahOpen ? 'rotate-180' : ''}`} />
          </button>

          {isSurahOpen && (
            <div className="absolute z-50 top-full mt-2 left-0 right-0 bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden p-3 animate-in fade-in slide-in-from-top-2 duration-150 min-w-[280px]">
              {/* Search */}
              <div className="relative mb-2">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={surahSearch}
                  onChange={(e) => setSurahSearch(e.target.value)}
                  placeholder="ابحث عن سورة (مثال: الفاتحة، الكهف، 18)..."
                  className="w-full pr-10 pl-14 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none focus:border-brand-emerald focus:bg-white transition-all text-right"
                />
                {surahSearch && (
                  <button
                    type="button"
                    onClick={() => setSurahSearch('')}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                  >
                    مسح
                  </button>
                )}
              </div>

              {/* Surah List */}
              <div className="max-h-56 overflow-y-auto space-y-1 custom-scrollbar pr-1">
                {filteredSurahs.map((surah) => {
                  const isSelected = selectedSurah?.id === surah.id;
                  const sJuzs = getJuzsForSurah(surah.id);
                  return (
                    <button
                      key={surah.id}
                      type="button"
                      onClick={() => handleSelectSurah(surah)}
                      className={`w-full px-3 py-2 rounded-xl text-right flex items-center justify-between text-xs transition-all ${
                        isSelected
                          ? 'bg-brand-emerald text-white font-black shadow-xs'
                          : 'hover:bg-brand-emerald/10 text-slate-700 hover:text-brand-emerald font-bold'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-5 h-5 rounded-md text-[10px] flex items-center justify-center font-black shrink-0 ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {surah.id}
                        </span>
                        <span className="truncate">سورة {surah.name}</span>
                      </div>
                      <span className={`text-[10px] font-bold shrink-0 ${isSelected ? 'text-white/90' : 'text-slate-400'}`}>
                        {formatJuzsDescription(sJuzs)}
                      </span>
                    </button>
                  );
                })}
                {filteredSurahs.length === 0 && (
                  <div className="py-4 text-center text-slate-400 text-xs font-bold">لا توجد نتائج</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 2. Button Choose Juz */}
        <div className="relative" ref={juzDropdownRef}>
          <label className="block text-[10px] font-black text-slate-400 uppercase mb-1.5 mr-1">
            اختيار الجزء
          </label>
          <button
            type="button"
            onClick={() => {
              setIsJuzOpen(!isJuzOpen);
              setIsSurahOpen(false);
            }}
            className={`w-full px-4 py-3.5 rounded-2xl border-2 text-right font-bold text-sm flex items-center justify-between transition-all ${
              isJuzOpen
                ? 'border-brand-emerald shadow-md ring-2 ring-brand-emerald/10 bg-white'
                : selectedJuz
                  ? 'border-brand-emerald/40 bg-brand-emerald/5 text-slate-900'
                  : 'border-slate-200 bg-slate-50/50 text-slate-400 hover:border-slate-300 hover:bg-white'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                selectedJuz ? 'bg-teal-600 text-white shadow-xs' : 'bg-slate-200 text-slate-500'
              }`}>
                {selectedJuz ? selectedJuz : <Hash className="w-3.5 h-3.5" />}
              </span>
              <span className={`truncate ${selectedJuz ? 'text-slate-800 font-black' : 'text-slate-500 font-bold'}`}>
                {selectedJuz ? `الجزء ${JUZ_NAMES_AR[selectedJuz] || selectedJuz}` : 'اضغط لاختيار الجزء'}
              </span>
            </div>
            <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isJuzOpen ? 'rotate-180' : ''}`} />
          </button>

          {isJuzOpen && (
            <div className="absolute z-50 top-full mt-2 left-0 right-0 sm:left-auto sm:right-0 sm:w-80 bg-white rounded-3xl border border-slate-200 shadow-2xl p-4 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                <span className="text-xs font-black text-slate-700">اختر رقم الجزء (1 - 30)</span>
                {surahJuzs.length > 0 && (
                  <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-100">
                    أجزاء {selectedSurah?.name}: {surahJuzs.join(', ')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-5 gap-1.5 max-h-56 overflow-y-auto custom-scrollbar p-0.5">
                {Array.from({ length: 30 }, (_, i) => i + 1).map((juzNum) => {
                  const isSelected = selectedJuz === juzNum;
                  const isSurahMatch = surahJuzs.includes(juzNum);
                  return (
                    <button
                      key={juzNum}
                      type="button"
                      onClick={() => handleSelectJuz(juzNum)}
                      className={`p-2 rounded-xl text-center flex flex-col items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-brand-emerald text-white font-black shadow-md scale-105'
                          : isSurahMatch
                            ? 'bg-emerald-50 text-emerald-800 font-black border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-50 text-slate-700 font-bold border border-slate-100 hover:bg-slate-100'
                      }`}
                      title={`الجزء ${JUZ_NAMES_AR[juzNum] || juzNum}`}
                    >
                      <span className="text-xs font-black">{juzNum}</span>
                      <span className="text-[8px] opacity-75 truncate max-w-full">
                        {JUZ_NAMES_AR[juzNum]?.split(' ')[0] || ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Selected Result Badge */}
      {value ? (
        <div className="p-3 bg-linear-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-slate-500 font-bold">الموضع المحدد:</span>
            <span className="text-emerald-900 font-black quran-text text-sm">
              {value}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowManualEdit(!showManualEdit)}
            className="text-[11px] font-bold text-slate-500 hover:text-slate-700 underline mr-2"
          >
            {showManualEdit ? 'إخفاء التعديل' : 'تعديل يدوياً'}
          </button>
        </div>
      ) : (
        <p className="text-[11px] text-slate-400 font-medium mr-1 flex items-start gap-1">
          <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" /> يمكنك ترك هذا الحقل فارغاً أو تحديد السورة ورقم الجزء ليظهرا للاعبين عند حل السؤال.
        </p>
      )}

      {/* Optional Manual override input */}
      {showManualEdit && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="pt-2 border-t border-slate-100 space-y-1.5"
        >
          <label className="block text-[10px] font-bold text-slate-400">
            النص النهائي الذي سيُحفظ في الحقل:
          </label>
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="مثال: سورة البقرة - الجزء الأول"
            className="w-full px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 focus:border-brand-emerald focus:bg-white outline-none font-bold text-xs transition-all text-right"
          />
        </motion.div>
      )}
    </div>
  );
};

export default function AdminDashboard({ 
  token, 
  isSuperAdmin, 
  adminRole, 
  currentUsername, 
  currentName,
  currentAdminId,
  canManageUsers,
  onPermissionsUpdated,
  systemSettings,
  onSettingsUpdated,
  onLogout, 
  onBackHome 
}: AdminDashboardProps) {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [challengesRead, setChallengesRead] = useState(false);
  const [activeTab, setActiveTab] = useState<'STANDARD' | 'COMPLETION' | 'SURAH' | 'videos' | 'who_am_i' | 'admins' | 'users' | 'testers' | 'app_update' | 'whats_new' | 'notifications' | 'reports' | 'question_reports' | 'ratings' | 'activity' | 'stats' | 'support' | 'groups'>('STANDARD');
  /** Requests that wait and unread conversations of mine (badge on the support tab). */
  const [supportCount, setSupportCount] = useState(0);
  /** Open reports about groups. null: not asked yet, or their tables are not there (SQL 47), and then the section is not shown. */
  const [groupReportsCount, setGroupReportsCount] = useState<number | null>(null);
  /** Asked for by a notification: opened once the permissions are known. */
  const [wantedTab, setWantedTab] = useState(wantedAdminSection);
  const [permissionsKnown, setPermissionsKnown] = useState(false);
  // New player reports (badge on the reports tab): read once per token, then kept by ReportsPanel.
  const [reportsNewCount, setReportsNewCount] = useState(0);
  const [questionReportsNewCount, setQuestionReportsNewCount] = useState(0);
  /** "من أنا؟" question to open in its edit window (pressed in "بلاغات الأسئلة"). */
  const [whoAmIEdit, setWhoAmIEdit] = useState<any>(null);
  // New app ratings (badge on the ratings tab): read once per token, then kept by RatingsPanel.
  const [ratingsNewCount, setRatingsNewCount] = useState(0);
  
  // App Version Control state
  const [versionControlData, setVersionControlData] = useState<{
    latestAndroidVersionCode: number;
    latestVersionCode?: number;
    updateNotes: string;
    isForceUpdate: boolean;
    isUpdateActive: boolean;
    playStoreLink: string;
    apkLink: string;
    updatedAt?: number;
  }>({
    latestAndroidVersionCode: 1,
    latestVersionCode: 1,
    updateNotes: '',
    isForceUpdate: false,
    isUpdateActive: true,
    playStoreLink: 'https://play.google.com/store/apps/details?id=com.mateen.game',
    apkLink: ''
  });
  const [isPublishingUpdate, setIsPublishingUpdate] = useState(false);
  const [publishSuccessMessage, setPublishSuccessMessage] = useState<string | null>(null);
  const [publishErrorMessage, setPublishErrorMessage] = useState<string | null>(null);
  const [isPreviewUpdateModalOpen, setIsPreviewUpdateModalOpen] = useState(false);
  useBackLayer(isPreviewUpdateModalOpen, () => setIsPreviewUpdateModalOpen(false));

  const fetchVersionControl = useCallback(async () => {
    try {
      const res = await fetch('/api/version-control');
      if (res.ok) {
        const data = await res.json();
        if (data) {
          const code = Number(data.latestAndroidVersionCode || data.latestVersionCode) || 1;
          setVersionControlData({
            latestAndroidVersionCode: code,
            latestVersionCode: code,
            updateNotes: data.updateNotes || '',
            isForceUpdate: Boolean(data.isForceUpdate),
            isUpdateActive: data.isUpdateActive !== false,
            playStoreLink: data.playStoreLink || 'https://play.google.com/store/apps/details?id=com.mateen.game',
            apkLink: data.apkLink || '',
            updatedAt: data.updatedAt
          });
        }
      }
    } catch (err) {
      console.error('Error fetching version control:', err);
    }
  }, []);

  const handleToggleUpdateActive = async (newActiveState: boolean) => {
    if (!token) return;
    setIsPublishingUpdate(true);
    setPublishSuccessMessage(null);
    setPublishErrorMessage(null);

    try {
      const payload = {
        ...versionControlData,
        isUpdateActive: newActiveState
      };
      const res = await fetch('/api/version-control', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setVersionControlData(prev => ({ ...prev, isUpdateActive: newActiveState }));
        setPublishSuccessMessage(newActiveState ? 'تم تفعيل ظهور نافذة التحديث للمستخدمين بنجاح' : 'تم إيقاف وإلغاء ظهور نافذة التحديث للمستخدمين فوراً');
      } else {
        setPublishErrorMessage(data.message || 'فشل تحديث حالة التنبيه');
      }
    } catch (err: any) {
      setPublishErrorMessage('حدث خطأ في الاتصال: ' + err.message);
    } finally {
      setIsPublishingUpdate(false);
    }
  };

  const handlePublishAppUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setIsPublishingUpdate(true);
    setPublishSuccessMessage(null);
    setPublishErrorMessage(null);

    try {
      const payload = {
        ...versionControlData,
        isUpdateActive: true // إعادة التفعيل التلقائي عند نشر إصدار جديد
      };
      const res = await fetch('/api/version-control', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setPublishSuccessMessage('تم نشر التحديث وتفعيل نافذة التنبيه بنجاح في Firebase');
        fetchVersionControl();
      } else {
        setPublishErrorMessage(data.message || 'فشل نشر التحديث');
      }
    } catch (err: any) {
      setPublishErrorMessage('حدث خطأ في الاتصال: ' + err.message);
    } finally {
      setIsPublishingUpdate(false);
    }
  };
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  useBackLayer(isMobileSidebarOpen, () => setIsMobileSidebarOpen(false));
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  /** The form is above the list: each press of an edit button brings it into view, the same question again too. */
  const formRef = useRef<HTMLDivElement>(null);
  const [editPresses, setEditPresses] = useState(0);
  useEffect(() => {
    if (editPresses) formRef.current?.scrollIntoView({ block: 'start' });
  }, [editPresses]);
  const [loading, setLoading] = useState(true);
  const [isSavingChallenge, setIsSavingChallenge] = useState(false);
  const [isDeletingChallenge, setIsDeletingChallenge] = useState(null as number | null);

  // Active permissions state for Co-Founder to allow real-time instant sync
  const [activeCanManageUsers, setActiveCanManageUsers] = useState<boolean>(() => {
    if (typeof canManageUsers === 'boolean') return canManageUsers;
    return localStorage.getItem('quran_admin_can_manage_users') === 'true';
  });
  const [activeCanAddAdmins, setActiveCanAddAdmins] = useState<boolean>(() => {
    return localStorage.getItem('quran_admin_can_add_admins') === 'true';
  });

  /** What the founder chose for this admin; null: all their role has. The server checks it on every call. */
  const [activePermissions, setActivePermissions] = useState<AdminPermissions | null>(null);

  useEffect(() => {
    if (typeof canManageUsers === 'boolean') {
      setActiveCanManageUsers(canManageUsers);
    }
  }, [canManageUsers]);

  // Permissions
  // Founder by role only (the server reads the role from the admins table).
  const isCurrentUserFounder = adminRole === 'FOUNDER';
  const isCurrentUserCoFounder = adminRole === 'CO_FOUNDER';
  // Founder sees all; delegated CO_FOUNDER sees admins panel (add ADMIN only); plain ADMIN sees questions/challenges only.
  const canSeeAdminsTab = isCurrentUserFounder || (isCurrentUserCoFounder && !!activeCanAddAdmins);
  const canManageUsersTab = isCurrentUserFounder || (isCurrentUserCoFounder && !!activeCanManageUsers);
  const canManageTestersTab = isCurrentUserFounder;
  const canManageAppUpdateTab = isCurrentUserFounder;
  const canManageWhatsNewTab = isCurrentUserFounder;
  const canSeeActivityLogTab = isCurrentUserFounder;
  const canSeeSystemSection = isCurrentUserFounder || isCurrentUserCoFounder;
  const allows = (section: PermissionSection, item: string) =>
    can({ role: adminRole || 'ADMIN', canManageUsers: canManageUsersTab, permissions: activePermissions }, section, item);
  const sees = (item: string) => allows('stats', item);
  const canSeeStatsTab = canSeeSystemSection && ['players', 'streaks', 'rooms', 'reports', 'ratings', 'balances', 'admins'].some(sees);
  const canSeeReportsTab = canSeeSystemSection && allows('reports', 'view');
  const canSeeQuestionReportsTab = canSeeSystemSection && allows('question_reports', 'view');
  const canSeeRatingsTab = canSeeSystemSection && allows('ratings', 'view');
  // Not before the service is shown (system_settings row 13)
  const supportOn = useSupportOn();
  const canSeeSupportTab = supportOn && allows('support', 'view');
  const mayReadGroups = canSeeSystemSection && allows('groups', 'view');
  const canSeeGroupsTab = mayReadGroups && groupReportsCount !== null;
  const canSeeNotificationsTab = canSeeSystemSection && allows('notifications', 'send');

  // Founder-only controls (challenge visibility): the FOUNDER role, not a name or an id.
  const isFounderAlaa = isCurrentUserFounder;

  // Google Play Testers state
  const [testersList, setTestersList] = useState<{
    id: number;
    email: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPORTED' | 'ADDED';
    approvedAt?: string | null;
    createdAt: string;
  }[]>([]);
  const [testersLoading, setTestersLoading] = useState(false);
  const [testersError, setTestersError] = useState<string | null>(null);
  const [testersSearch, setTestersSearch] = useState('');
  const [testerActionLoading, setTesterActionLoading] = useState<number | string | null>(null);
  const [approvedCommaSeparated, setApprovedCommaSeparated] = useState('');
  const [copiedEmailsSuccess, setCopiedEmailsSuccess] = useState(false);
  const [manualTesterEmail, setManualTesterEmail] = useState('');
  const [isAddingManualTester, setIsAddingManualTester] = useState(false);

  const fetchTesters = useCallback(async () => {
    if (!token) return;
    setTestersLoading(true);
    setTestersError(null);
    try {
      const res = await fetch('/api/admin?action=testers', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setTestersList(data.testers || []);
        setApprovedCommaSeparated(data.approvedCommaSeparated || '');
      } else {
        setTestersError(data?.message || 'فشل في جلب طلبات المختبرين');
      }
    } catch (err) {
      console.error('Fetch testers error:', err);
      setTestersError('تعذر الاتصال بالخادم لجلب طلبات المختبرين');
    } finally {
      setTestersLoading(false);
    }
  }, [token, canSeeSystemSection, canSeeReportsTab, canSeeQuestionReportsTab, canSeeRatingsTab]);

  useEffect(() => {
    if (canManageTestersTab && token) {
      fetchTesters();
    }
  }, [canManageTestersTab, token, fetchTesters]);

  useEffect(() => {
    if (!canManageTestersTab || !token || activeTab !== 'testers') return;
    const timer = setInterval(() => {
      fetchTesters();
    }, 15000);
    return () => clearInterval(timer);
  }, [canManageTestersTab, token, activeTab, fetchTesters]);

  const handleTesterAction = async (subAction: 'approve' | 'reject' | 'delete' | 'reset-status' | 'approve-all' | 'mark-copied' | 'clear-approved' | 'delete-approved' | 'delete-rejected' | 'reset-to-approved', testerId?: number) => {
    if (!token) return;
    setTesterActionLoading(testerId ?? subAction);
    try {
      const res = await fetch('/api/admin?action=testers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ subAction, testerId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await fetchTesters();
      } else {
        await appAlert(data.message || 'حدث خطأ أثناء تنفيذ الإجراء', { tone: 'danger' });
      }
    } catch (err: any) {
      await appAlert(err.message || 'حدث خطأ في الاتصال', { tone: 'danger' });
    } finally {
      setTesterActionLoading(null);
    }
  };

  const handleAddManualTester = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualTesterEmail.trim().toLowerCase();
    if (!token || !clean) return;
    setIsAddingManualTester(true);
    try {
      const res = await fetch('/api/admin?action=testers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ subAction: 'add-manual', email: clean })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setManualTesterEmail('');
        await fetchTesters();
      } else {
        await appAlert(data.message || 'حدث خطأ أثناء إضافة البريد', { tone: 'danger' });
      }
    } catch (err: any) {
      await appAlert(err.message || 'حدث خطأ في الاتصال', { tone: 'danger' });
    } finally {
      setIsAddingManualTester(false);
    }
  };

  const [showExportedTesters, setShowExportedTesters] = useState(false);
  const [showRejectedTesters, setShowRejectedTesters] = useState(false);
  const [isClearingApproved, setIsClearingApproved] = useState(false);

  const pendingTestersList = useMemo(() => {
    return testersList.filter(t => String(t.status || 'PENDING').trim().toUpperCase() === 'PENDING');
  }, [testersList]);

  // Newly approved testers waiting to be copied into Google Play Console
  const approvedTestersList = useMemo(() => {
    return testersList.filter(t => String(t.status || '').trim().toUpperCase() === 'APPROVED');
  }, [testersList]);

  // Already copied / added to Google Play Console previously
  const exportedTestersList = useMemo(() => {
    return testersList.filter(t => {
      const s = String(t.status || '').trim().toUpperCase();
      return s === 'EXPORTED' || s === 'ADDED';
    });
  }, [testersList]);

  const rejectedTestersList = useMemo(() => {
    return testersList.filter(t => String(t.status || '').trim().toUpperCase() === 'REJECTED');
  }, [testersList]);

  const activeTestersCount =
    pendingTestersList.length + approvedTestersList.length + exportedTestersList.length;

  const approvedEmailsCsv = useMemo(() => {
    const emails = testersList.filter(t => t.status === 'APPROVED').map(t => t.email);
    return emails.join(', ');
  }, [testersList]);

  const copyApprovedEmails = async () => {
    if (!approvedEmailsCsv) return;
    try {
      await navigator.clipboard.writeText(approvedEmailsCsv);
    } catch {
      // Fallback
    }
    setCopiedEmailsSuccess(true);
    setTimeout(() => setCopiedEmailsSuccess(false), 3500);

    // Automatically remove them from the active list below so Google Play Console won't reject duplicate emails!
    setIsClearingApproved(true);
    try {
      await handleTesterAction('mark-copied');
    } finally {
      setIsClearingApproved(false);
    }
  };

  const filteredPendingTesters = useMemo(() => {
    return testersList.filter(
      t =>
        String(t.status || 'PENDING').trim().toUpperCase() === 'PENDING' &&
        (!testersSearch || (t.email || '').toLowerCase().includes(testersSearch.toLowerCase()))
    );
  }, [testersList, testersSearch]);

  const filteredApprovedTesters = useMemo(() => {
    return testersList.filter(t => t.status === 'APPROVED' && (!testersSearch || t.email.toLowerCase().includes(testersSearch.toLowerCase())));
  }, [testersList, testersSearch]);

  const filteredExportedTesters = useMemo(() => {
    return testersList.filter(t => (t.status === 'EXPORTED' || t.status === 'ADDED') && (!testersSearch || t.email.toLowerCase().includes(testersSearch.toLowerCase())));
  }, [testersList, testersSearch]);

  // Global settings state
  const [localSettings, setLocalSettings] = useState({
    hideAudioChallenge: systemSettings?.hideAudioChallenge ?? false,
    hideCompletionChallenge: systemSettings?.hideCompletionChallenge ?? false,
    hideSurahChallenge: systemSettings?.hideSurahChallenge ?? false,
    hideIslamicVideos: systemSettings?.hideIslamicVideos ?? false,
    hideCity: systemSettings?.hideCity ?? false,
    hideGroupChallenge: systemSettings?.hideGroupChallenge ?? false,
  });
  const [isUpdatingSettings, setIsUpdatingSettings] = useState(false);
  const [isSettingsDropdownOpen, setIsSettingsDropdownOpen] = useState(false);

  // Users management state
  const [usersList, setUsersList] = useState<PlayerUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersSearch, setUsersSearch] = useState('');
  const [usersFilter, setUsersFilter] = useState<'all' | 'active' | 'blocked'>('all');

  // Video Management State
  const [videoAdminSearch, setVideoAdminSearch] = useState('');
  const [videoAdminCategory, setVideoAdminCategory] = useState('all');

  const filteredAdminVideos = useMemo(() => {
    return INITIAL_ISLAMIC_VIDEOS.filter((v: IslamicVideo) => {
      const matchCat = videoAdminCategory === 'all' || v.category === videoAdminCategory;
      const matchQuery = !videoAdminSearch.trim() ||
        v.title.toLowerCase().includes(videoAdminSearch.toLowerCase()) ||
        v.sheikh.toLowerCase().includes(videoAdminSearch.toLowerCase());
      return matchCat && matchQuery;
    });
  }, [videoAdminSearch, videoAdminCategory]);

  // Modals for Users
  const [editingUser, setEditingUser] = useState<PlayerUser | null>(null);
  useBackLayer(editingUser !== null, () => setEditingUser(null));
  const [editUserName, setEditUserName] = useState('');
  const [editUserUsername, setEditUserUsername] = useState('');
  const [editUserPoints, setEditUserPoints] = useState(0);
  const [editUserCups, setEditUserCups] = useState(0);
  const [isSavingUser, setIsSavingUser] = useState(false);

  const [resetPasswordUser, setResetPasswordUser] = useState<PlayerUser | null>(null);
  useBackLayer(resetPasswordUser !== null, () => setResetPasswordUser(null));
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const [isTogglingBlock, setIsTogglingBlock] = useState<number | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState<number | null>(null);

  useEffect(() => {
    if (systemSettings) {
      setLocalSettings({
        hideAudioChallenge: !!systemSettings.hideAudioChallenge,
        hideCompletionChallenge: !!systemSettings.hideCompletionChallenge,
        hideSurahChallenge: !!systemSettings.hideSurahChallenge,
        hideIslamicVideos: !!systemSettings.hideIslamicVideos,
        hideCity: !!systemSettings.hideCity,
        hideGroupChallenge: !!systemSettings.hideGroupChallenge,
      });
    }
  }, [systemSettings]);

  // Prevent unauthorized access to tabs
  useEffect(() => {
    if (activeTab === 'admins' && !canSeeAdminsTab) {
      setActiveTab('STANDARD');
    }
    if (activeTab === 'users' && !canManageUsersTab) {
      setActiveTab('STANDARD');
    }
    if (activeTab === 'testers' && !canManageTestersTab) {
      setActiveTab('STANDARD');
    }
    if (activeTab === 'app_update' && !canManageAppUpdateTab) {
      setActiveTab('STANDARD');
    }
    if (activeTab === 'whats_new' && !canManageWhatsNewTab) {
      setActiveTab('STANDARD');
    }
    if (activeTab === 'activity' && !canSeeActivityLogTab) {
      setActiveTab('STANDARD');
    }
    if ((activeTab === 'reports' || activeTab === 'question_reports' || activeTab === 'ratings' || activeTab === 'notifications' || activeTab === 'stats') && !canSeeSystemSection) {
      setActiveTab('STANDARD');
    }
  }, [activeTab, canSeeAdminsTab, canManageUsersTab, canManageTestersTab, canManageAppUpdateTab, canManageWhatsNewTab, canSeeActivityLogTab, canSeeSystemSection]);

  /** The section the founder left for this admin, and that is not hidden from everyone. */
  const tabAllowed = (tab: string): boolean => {
    switch (tab) {
      case 'STANDARD': return allows('questions', tab) && (isFounderAlaa || !localSettings.hideAudioChallenge);
      case 'COMPLETION': return allows('questions', tab) && (isFounderAlaa || !localSettings.hideCompletionChallenge);
      case 'SURAH': return allows('questions', tab) && (isFounderAlaa || !localSettings.hideSurahChallenge);
      case 'videos': return allows('questions', tab) && (isFounderAlaa || !localSettings.hideIslamicVideos);
      case 'who_am_i': return allows('questions', tab);
      case 'stats': return canSeeStatsTab;
      case 'reports': return canSeeReportsTab;
      case 'question_reports': return canSeeQuestionReportsTab;
      case 'ratings': return canSeeRatingsTab;
      case 'support': return canSeeSupportTab;
      case 'groups': return canSeeGroupsTab;
      case 'notifications': return canSeeNotificationsTab;
      default: return true; // the others have their own check above
    }
  };
  const seesAnyQuestions = ['STANDARD', 'COMPLETION', 'SURAH', 'videos', 'who_am_i'].some(tabAllowed);
  const activeTabAllowed = tabAllowed(activeTab);
  useEffect(() => {
    if (activeTabAllowed) return;
    const first = (['STANDARD', 'COMPLETION', 'SURAH', 'videos', 'who_am_i', 'stats', 'reports', 'question_reports', 'ratings', 'support', 'groups', 'notifications'] as const).find(tabAllowed);
    if (first) setActiveTab(first);
    else if (canManageUsersTab) setActiveTab('users');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabAllowed, activePermissions, localSettings, canManageUsersTab]);

  const wantedTabAllowed = (() => {
    switch (wantedTab) {
      case 'admins': return canSeeAdminsTab;
      case 'users': return canManageUsersTab;
      case 'testers': return canManageTestersTab;
      case 'app_update': return canManageAppUpdateTab;
      case 'whats_new': return canManageWhatsNewTab;
      case 'activity': return canSeeActivityLogTab;
      default: return wantedTab !== null && tabAllowed(wantedTab);
    }
  })();
  useEffect(() => forgetAdminSection(), []);
  useEffect(() => {
    if (!wantedTab) return;
    if (wantedTabAllowed) setActiveTab(wantedTab as typeof activeTab);
    // The groups are known one answer later than the permissions
    const isAsking = wantedTab === 'groups' && mayReadGroups && groupReportsCount === null;
    if (wantedTabAllowed || (permissionsKnown && !isAsking)) setWantedTab(null);
  }, [wantedTab, wantedTabAllowed, permissionsKnown, mayReadGroups, groupReportsCount]);

  // Asking also gives back to the list what an admin left without a word (api/_lib/support.ts)
  useEffect(() => {
    if (!token || !canSeeSupportTab) return;
    let alive = true;
    const ask = () => {
      if (document.hidden) return;
      fetch('/api/admin?action=support&view=count', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (alive && d) setSupportCount((Number(d.waiting) || 0) + (Number(d.unread) || 0)); })
        .catch(() => { /* asked again */ });
    };
    ask();
    const timer = setInterval(ask, 30_000);
    return () => { alive = false; clearInterval(timer); };
  }, [token, canSeeSupportTab]);

  // Synchronize activeTab if current tab is hidden and user is not viewing it intentionally
  useEffect(() => {
    if (!isFounderAlaa && activeTab !== 'admins' && activeTab !== 'users' && activeTab !== 'testers') {
      const isCurrentHidden = 
        (activeTab === 'STANDARD' && localSettings.hideAudioChallenge) ||
        (activeTab === 'COMPLETION' && localSettings.hideCompletionChallenge) ||
        (activeTab === 'SURAH' && localSettings.hideSurahChallenge);

      if (isCurrentHidden) {
        if (!localSettings.hideAudioChallenge) setActiveTab('STANDARD');
        else if (!localSettings.hideCompletionChallenge) setActiveTab('COMPLETION');
        else if (!localSettings.hideSurahChallenge) setActiveTab('SURAH');
        else if (canManageTestersTab) setActiveTab('testers');
        else if (canManageUsersTab) setActiveTab('users');
        else if (canSeeAdminsTab) setActiveTab('admins');
      }
    }
  }, [localSettings, isFounderAlaa, activeTab, canSeeAdminsTab, canManageUsersTab, canManageTestersTab]);

  const handleToggleSetting = async (key: 'hideAudioChallenge' | 'hideCompletionChallenge' | 'hideSurahChallenge' | 'hideIslamicVideos' | 'hideGroupChallenge' | 'hideCity', nextVal: boolean) => {
    setIsUpdatingSettings(true);
    const updated = { ...localSettings, [key]: nextVal };
    setLocalSettings(updated);

    // If hiding the currently active tab, automatically switch activeTab to first visible tab
    if (nextVal) {
      if (key === 'hideAudioChallenge' && activeTab === 'STANDARD') {
        if (!updated.hideCompletionChallenge) setActiveTab('COMPLETION');
        else if (!updated.hideSurahChallenge) setActiveTab('SURAH');
        else if (canSeeAdminsTab) setActiveTab('admins');
      } else if (key === 'hideCompletionChallenge' && activeTab === 'COMPLETION') {
        if (!updated.hideAudioChallenge) setActiveTab('STANDARD');
        else if (!updated.hideSurahChallenge) setActiveTab('SURAH');
        else if (canSeeAdminsTab) setActiveTab('admins');
      } else if (key === 'hideSurahChallenge' && activeTab === 'SURAH') {
        if (!updated.hideAudioChallenge) setActiveTab('STANDARD');
        else if (!updated.hideCompletionChallenge) setActiveTab('COMPLETION');
        else if (canSeeAdminsTab) setActiveTab('admins');
      } else if (key === 'hideIslamicVideos' && activeTab === 'videos') {
        if (!updated.hideAudioChallenge) setActiveTab('STANDARD');
        else if (!updated.hideCompletionChallenge) setActiveTab('COMPLETION');
        else if (!updated.hideSurahChallenge) setActiveTab('SURAH');
        else if (canSeeAdminsTab) setActiveTab('admins');
      }
    }

    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'فشل تحديث الإعدادات');
      if (onSettingsUpdated) onSettingsUpdated();
      showAlert('نجاح', data.message || 'تم تحديث ظهور التحديات بنجاح');
    } catch (err: any) {
      setLocalSettings(localSettings); // Revert on failure
      showAlert('خطأ', err.message);
    } finally {
      setIsUpdatingSettings(false);
    }
  };

  // Body scroll lock when any admin modal is open
  useEffect(() => {
    const isAnyModalOpen = Boolean(
      isPreviewUpdateModalOpen ||
      editingUser ||
      resetPasswordUser
    );
    if (isAnyModalOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [
    isPreviewUpdateModalOpen,
    editingUser,
    resetPasswordUser
  ]);

  // Custom Modal States
  const [modalConfig, setModalConfig] = useState({
    isOpen: false,
    title: '',
    message: '',
    isAlert: false,
    onConfirm: () => {}
  });

  const showAlert = (title: string, message: string, onConfirmCallback?: () => void) => {
    setModalConfig({
      isOpen: true,
      title,
      message,
      isAlert: true,
      onConfirm: () => {
        setModalConfig(prev => ({ ...prev, isOpen: false }));
        if (onConfirmCallback) {
          onConfirmCallback();
        }
      }
    });
  };

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setModalConfig({
      isOpen: true,
      title,
      message,
      isAlert: false,
      onConfirm
    });
  };

  // Form states
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [type, setType] = useState<'STANDARD' | 'COMPLETION' | 'SURAH'>('STANDARD');
  const [audioUrl, setAudioUrl] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [correctText, setCorrectText] = useState('');
  const [completionSurah, setCompletionSurah] = useState('');
  const [completionJuz, setCompletionJuz] = useState<number | null>(null);
  const [splitterAyahText, setSplitterAyahText] = useState('');
  const [splitterCutIndex, setSplitterCutIndex] = useState(1);
  const [selectedAyahMeta, setSelectedAyahMeta] = useState<{
    id: string;
    surah: string;
    surahId: number;
    verseNumber: number;
    juz: number;
  } | null>(null);
  /** Adding from the verses of a surah: which surah, and the verse to show first in its list. */
  const [verseList, setVerseList] = useState<{ surahId: number; at: number } | null>(null);
  const choosingVerse = type === 'COMPLETION' && verseList !== null && selectedAyahMeta === null;
  const [quickSaveNotice, setQuickSaveNotice] = useState<string | null>(null);
  const [optionSources, setOptionSources] = useState<Record<number, GeneratedDistractor>>({});

  const keywordAmbiguity = useMemo(() => {
    if (!isAdding || type !== 'COMPLETION') {
      return { otherCount: 0, sampleSurahs: [] as string[] };
    }
    const clean = keyword.replace(/\s*\.\.\.\s*$/, '').trim();
    if (clean.split(/\s+/).filter(Boolean).length < 2) {
      return { otherCount: 0, sampleSurahs: [] as string[] };
    }
    const matches = findAyahsMatchingPrefix(clean);
    if (matches.length <= 1) {
      return { otherCount: 0, sampleSurahs: [] as string[] };
    }
    const others = selectedAyahMeta
      ? matches.filter(
          (m) => !(m.surahId === selectedAyahMeta.surahId && m.verseNumber === selectedAyahMeta.verseNumber)
        )
      : matches.slice(1);
    return {
      otherCount: others.length,
      sampleSurahs: others.slice(0, 3).map((o) => `سورة ${o.surah} (${o.verseNumber})`),
    };
  }, [isAdding, type, keyword, selectedAyahMeta]);
  const [correctSurahs, setCorrectSurahs] = useState<string[]>(['']);
  const [verses, setVerses] = useState<Verse[]>([]);
  const [suggestions, setSuggestions] = useState<GroupedAyah[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [completionSearchAttempted, setCompletionSearchAttempted] = useState(false);

  // Automatically calculate and sync Juzs (category) when in SURAH mode
  useEffect(() => {
    if (type === 'SURAH') {
      const allJuzs = Array.from(new Set(
        correctSurahs.filter(s => s && s.trim()).flatMap(s => getJuzsForSurah(s))
      )).sort((a, b) => a - b);
      if (allJuzs.length > 0) {
        setCategory(formatJuzsDescription(allJuzs));
      }
    }
  }, [correctSurahs, type]);

  // The parent passes new onLogout / onPermissionsUpdated functions on every render. Kept in a
  // ref so checkMyPermissions (and the effect below) depend on the token only; before, each
  // render restarted the effect, which sent one more "me" request every time.
  const onPermissionsUpdatedRef = React.useRef(onPermissionsUpdated);
  onPermissionsUpdatedRef.current = onPermissionsUpdated;

  const checkMyPermissions = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin?action=me', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      // 401: the admin-session guard (AppContext) clears the session and opens the settings.
      if (res.status === 401) return;
      if (res.ok) {
        const data = await res.json();
        const serverCanManage = Boolean(data.canManageUsers);
        const serverCanAddAdmins = Boolean(data.canAddAdmins);
        localStorage.setItem('quran_admin_can_add_admins', String(serverCanAddAdmins));
        setActiveCanAddAdmins(serverCanAddAdmins);
        const permissions: AdminPermissions | null = data.permissions ?? null;
        setPermissionsKnown(true);
        setActivePermissions((prev) => (JSON.stringify(prev) === JSON.stringify(permissions) ? prev : permissions));
        setActiveCanManageUsers(prev => {
          if (prev !== serverCanManage) {
            localStorage.setItem('quran_admin_can_manage_users', String(serverCanManage));
            onPermissionsUpdatedRef.current?.(serverCanManage);
          }
          return serverCanManage;
        });
      }
    } catch {
      // ignore network errors
    }
  }, [token]);

  useEffect(() => {
    // 1. Check immediately on mount/refresh
    checkMyPermissions();

    // 2. Poll every 2.5s for instant sync across tabs or devices
    const interval = setInterval(() => {
      if (!document.hidden) {
        checkMyPermissions();
      }
    }, 2500);

    const handleVisibility = () => {
      if (!document.hidden) {
        checkMyPermissions();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'quran_admin_can_manage_users' || e.key === 'quran_admin_can_add_admins') {
        checkMyPermissions();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    window.addEventListener('storage', handleStorage);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      window.removeEventListener('storage', handleStorage);
    };
  }, [checkMyPermissions]);

  useEffect(() => {
    fetchChallenges();
    if (canManageUsersTab) {
      fetchUsers();
    }
  }, [canManageUsersTab]);

  useEffect(() => {
    if (!token || !mayReadGroups) { setGroupReportsCount(null); return; }
    let alive = true;
    fetch('/api/admin?action=groups&view=count', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.available) setGroupReportsCount(Number(d.open) || 0); })
      .catch(() => { /* the section stays as it is */ });
    return () => { alive = false; };
  }, [token, mayReadGroups]);

  // Badges of the reports and ratings tabs: only for Founder and Co-Founder (plain ADMIN sees challenges only).
  useEffect(() => {
    if (!token || !canSeeSystemSection) return;
    let alive = true;
    if (canSeeReportsTab) fetch('/api/admin?action=reports', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setReportsNewCount(Number(d.newCount) || 0); })
      .catch(() => {});
    if (canSeeQuestionReportsTab) fetch('/api/admin?action=question-reports&status=new', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setQuestionReportsNewCount(Number(d.newCount) || 0); })
      .catch(() => {});
    if (canSeeRatingsTab) fetch('/api/admin?action=ratings', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setRatingsNewCount(Number(d.newCount) || 0); })
      .catch(() => {});
    return () => { alive = false; };
  }, [token, canSeeSystemSection]);

  const fetchChallenges = async () => {
    try {
      const res = await fetch('/api/challenges');
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Failed to fetch challenges: ${text.substring(0, 100)}`);
      }
      const data = await res.json();
      setChallenges(data);
      setChallengesRead(true);
    } catch (err: any) {
      console.error(err);
      showAlert('خطأ', err.message || 'حدث خطأ أثناء تحميل البيانات');
    } finally {
      setLoading(false);
    }
  };
  const [importing, setImporting] = useState(false);
  /** The suggestions of the mushaf, in the tab of the surah names. */
  const [suggesting, setSuggesting] = useState(false);
  const closeImport = (unsaved: number) => {
    const close = () => { setImporting(false); setSuggesting(false); };
    if (!unsaved) return close();
    showConfirm('الخروج دون حفظ', `هنا أسئلة لم تُحفظ، عددها ${unsaved}. هل تخرج دون حفظها؟`, close);
  };

  const handleFetchMatches = () => {
    if (!keyword.trim()) return;
    setIsSearching(true);
    try {
      const groupedMatches = searchGroupedAyahsByStart(keyword);
      setSuggestions(groupedMatches);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSearchCompletionAyahs = () => {
    if (!searchQuery.trim()) {
      setSuggestions([]);
      setCompletionSearchAttempted(false);
      return;
    }
    setIsSearching(true);
    try {
      const groupedMatches = searchGroupedAyahs(searchQuery, 40, verseList?.surahId);
      setSuggestions(groupedMatches);
      setCompletionSearchAttempted(true);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    if (!isAdding || type !== 'COMPLETION') return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSuggestions([]);
      setCompletionSearchAttempted(false);
      return;
    }
    if (trimmed.length < 2) return;

    const timer = setTimeout(() => {
      try {
        const groupedMatches = searchGroupedAyahs(trimmed, 40, verseList?.surahId);
        setSuggestions(groupedMatches);
        setCompletionSearchAttempted(true);
      } catch (err) {
        console.error(err);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, type, isAdding, verseList?.surahId]);

  const addSuggestion = (s: GroupedAyah) => {
    // Check if already in list by text
    if (verses.some(v => v.text === s.text)) return;
    
    // Combine occurrences
    const surahNames = s.occurrences.map(o => o.surah).join('، ');
    const verseNumbers = s.occurrences.map(o => o.verseNumber).join('، ');
    
    setVerses([...verses, {
      id: s.occurrences[0].id, // Use first occurrence ID
      text: s.text,
      surah: surahNames,
      number: verseNumbers
    }]);
  };

  const removeVerse = (id: string) => {
    setVerses(verses.filter(v => v.id !== id));
  };

  const handleVerseChange = (index: number, field: keyof Verse, value: any) => {
    const updated = [...verses];
    updated[index] = { ...updated[index], [field]: value };
    setVerses(updated);
  };

  const addManualVerse = () => {
    setVerses([...verses, {
      id: `manual-${Date.now()}`,
      text: '',
      surah: '',
      number: ''
    }]);
  };

  const applyAyahSplit = (ayahText: string, cutIndex: number) => {
    const split = splitAyahAtWordIndex(ayahText, cutIndex);
    setSplitterCutIndex(split.splitIndex);
    setKeyword(split.keyword);

    if (split.correctText) {
      const targetIdx = correctIndex !== null && correctIndex >= 0 && correctIndex < 4 ? correctIndex : 0;
      setOptions((prev) => {
        const next = [0, 1, 2, 3].map((i) => {
          const item: any = prev[i];
          return typeof item === 'string' ? item : String(item?.text ?? '');
        });
        next[targetIdx] = split.correctText;
        return next;
      });
      setCorrectIndex(targetIdx);
      setCorrectText(split.correctText);
      setOptionSources((prev) => {
        const next = { ...prev };
        delete next[targetIdx];
        return next;
      });
    }
  };

  const handleSelectCompletionSuggestion = (s: GroupedAyah) => {
    const occ = s.occurrences[0];
    if (occ) {
      const surahName = String(occ.surah || '').replace(/^سورة\s+/, '').trim();
      const juzNum = occ.juz || null;
      const autoCat = surahName
        ? juzNum
          ? `سورة ${surahName} - الجزء ${JUZ_NAMES_AR[juzNum] || juzNum}`
          : `سورة ${surahName}`
        : '';
      setCompletionSurah(surahName);
      setCompletionJuz(juzNum);
      setCategory(autoCat);
      setSelectedAyahMeta(occ);
    }

    const words = String(s.text || '').trim().split(/\s+/).filter(Boolean);
    setSplitterAyahText(s.text);
    if (words.length >= 2) {
      const defaultCut = suggestSmartAyahSplitIndex(s.text);
      applyAyahSplit(s.text, defaultCut);
    } else {
      setKeyword(s.text);
    }

    setSuggestions([]);
    setSearchQuery('');
    setCompletionSearchAttempted(false);
  };

  // The list of a long surah is not drawn again with every change of this page: its onPick stays the same
  const pickVerseRef = useRef(handleSelectCompletionSuggestion);
  pickVerseRef.current = handleSelectCompletionSuggestion;

  const handleGenerateDistractors = () => {
    const optionTexts = [0, 1, 2, 3].map((i) => {
      const item: any = options[i];
      return typeof item === 'string' ? item : String(item?.text ?? '');
    });

    const activeIdx =
      correctIndex !== null && correctIndex >= 0 && correctIndex < 4
        ? correctIndex
        : (() => {
            const found = optionTexts.findIndex((t) => t.trim() !== '' && t.trim() === correctText.trim());
            return found !== -1 ? found : 0;
          })();

    const effectiveCorrect = (correctText.trim() || optionTexts[activeIdx]?.trim() || '').trim();
    if (!effectiveCorrect) {
      showAlert('تنبيه', 'يرجى كتابة الإجابة الصحيحة أو تقسيم الآية أولاً قبل توليد الخيارات الخاطئة');
      return;
    }

    const existingWrong = optionTexts.filter((t, i) => i !== activeIdx && t.trim() !== '');
    const distractors = generateTieredCompletionDistractors({
      correctText: effectiveCorrect,
      keyword,
      selectedAyahMeta,
      dbChallenges: challenges,
      excludeTexts: existingWrong,
      count: 3,
    });
    if (distractors.length < 3) {
      showAlert('تنبيه', 'تعذر العثور على 3 نهايات آيات مناسبة، يمكنك تعديل الخيارات يدوياً');
      return;
    }

    const nextOptions = [...optionTexts];
    const nextSources: Record<number, GeneratedDistractor> = {};
    nextOptions[activeIdx] = effectiveCorrect;
    let dIdx = 0;
    for (let i = 0; i < 4; i++) {
      if (i !== activeIdx && dIdx < distractors.length) {
        const picked = distractors[dIdx++];
        nextOptions[i] = picked.text;
        nextSources[i] = picked;
      }
    }

    setOptions(nextOptions);
    setOptionSources(nextSources);
    setCorrectIndex(activeIdx);
    setCorrectText(effectiveCorrect);
  };

  const handleSave = async (addAnother = false) => {
    if (!keyword.trim()) {
      showAlert('تنبيه', type === 'STANDARD' ? 'يرجى إدخال الكلمة المفتاحية (بداية الآيات)' : 'يرجى إدخال نص الآية');
      return;
    }

    // Type-specific validations
    if (type === 'STANDARD') {
      if (verses.length === 0) {
        showAlert('تنبيه', 'يرجى إضافة آية واحدة على الأقل للتحدي');
        return;
      }
      const invalidVerses = verses.filter(v => !v.text.trim() || !v.surah.trim());
      if (invalidVerses.length > 0) {
        showAlert('تنبيه', 'يرجى التأكد من ملء نص الآية واسم السورة لجميع الآيات المضافة');
        return;
      }
    }

    const optionTexts = [0, 1, 2, 3].map((i) => {
      const opt: any = options[i];
      return typeof opt === 'string' ? opt : String(opt?.text ?? '');
    });

    let resolvedCorrectIdx = correctIndex;
    let resolvedCorrectText = correctText;
    if (type === 'COMPLETION') {
      if (optionTexts.some(opt => !opt.trim())) {
        showAlert('تنبيه', 'يرجى إدخال جميع الخيارات الأربعة لتكملة الآية');
        return;
      }
      if (resolvedCorrectIdx === null || !optionTexts[resolvedCorrectIdx]?.trim()) {
        const normalized = normalizeCompletionOptions(optionTexts, correctText);
        resolvedCorrectIdx = normalized.correctIndex;
      }
      if (resolvedCorrectIdx === null || !optionTexts[resolvedCorrectIdx]?.trim()) {
        showAlert('تنبيه', 'يرجى اختيار أحد الخيارات كإجابة صحيحة');
        return;
      }
      resolvedCorrectText = optionTexts[resolvedCorrectIdx];
    }
    if (type === 'SURAH' && correctSurahs.filter(s => s.trim()).length === 0) {
      showAlert('تنبيه', 'يرجى اختيار اسم سورة صحيح واحد على الأقل');
      return;
    }

    // A surah question keeps its places in the mushaf, so its juz is that of the verse.
    const surahNames = correctSurahs.filter(s => s.trim());
    const payloadVerses: any[] = type === 'STANDARD' ? verses : type === 'SURAH' ? versesForSurahs(keyword, surahNames) : [];

    const method = editingId ? 'PUT' : 'POST';
    const url = editingId ? `/api/challenges/${editingId}` : '/api/challenges';

    const finalCorrectText = type === 'SURAH' 
      ? JSON.stringify(correctSurahs.filter(s => s.trim())) 
      : resolvedCorrectText;

    const finalOptions = type === 'COMPLETION' 
      ? optionTexts.map((optText, i) => ({
          text: optText,
          isCorrect: i === resolvedCorrectIdx
        }))
      : options;

    let finalCategory = category;
    let payloadSurah: string | null | undefined;
    let payloadJuz: number | null | undefined;
    let versePlace: { surah_id: number | null; verse_number: number | null } | null = null;
    if (type === 'SURAH') {
      const allJuzs: number[] = Array.from(new Set<number>(
        payloadVerses.length ? payloadVerses.map((v) => v.juz) : surahNames.flatMap(s => getJuzsForSurah(s))
      )).sort((a, b) => a - b);
      // Written each time: the surah of before an edit would stay among the right answers.
      payloadSurah = surahNames[0];
      payloadJuz = payloadVerses[0]?.juz ?? null;
      if (allJuzs.length > 0) {
        finalCategory = formatJuzsDescription(allJuzs);
      }
    } else if (type === 'COMPLETION') {
      const before: any = editingId ? challenges.find((c) => c.id === editingId) : null;
      const place = completionPlaceToSave({
        category,
        surah: completionSurah,
        juz: completionJuz,
        picked: selectedAyahMeta,
        keyword,
        correctText: finalCorrectText,
        saved: before?.surah_id ? { surahId: before.surah_id, verseNumber: before.verse_number } : null,
      });
      versePlace = { surah_id: place.surah_id, verse_number: place.verse_number };
      payloadSurah = place.surah;
      payloadJuz = place.juz;
      finalCategory = place.category;
    }
    const finalLevel = level || 'medium';

    const payload: Record<string, any> = { 
      keyword, 
      verses: payloadVerses, 
      category: finalCategory, 
      level: finalLevel, 
      type, 
      audioUrl, 
      options: finalOptions, 
      correctText: finalCorrectText 
    };
    if (type === 'COMPLETION' || type === 'SURAH') {
      payload.surah = payloadSurah ?? null;
      payload.juz = payloadJuz ?? null;
    }
    if (type === 'COMPLETION') {
      Object.assign(payload, versePlace);
      const taken = questionWithStart(keyword, challenges, editingId);
      if (taken) {
        showAlert('البداية مستعملة', takenStartMessage(taken));
        return;
      }
    }

    setIsSavingChallenge(true);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const responseData = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (responseData.taken && type === 'COMPLETION') throw new Error(takenStartMessage(responseData.taken));
        throw new Error(responseData.message || `فشل الحفظ (كود الخطأ: ${res.status})`);
      }

      fetchChallenges();
      if (verseList && selectedAyahMeta) {
        backToVerses(verseAfter(verseList.surahId, selectedAyahMeta.verseNumber));
        toast.success(`تم حفظ سؤال الآية ${selectedAyahMeta.verseNumber}`);
      } else if (addAnother && type === 'COMPLETION') {
        resetForNextCompletion();
        toast.success('تم حفظ السؤال بنجاح! يمكنك إضافة السؤال التالي');
        setQuickSaveNotice('تم حفظ السؤال بنجاح — أضف السؤال التالي مع بقاء السورة/الجزء والمستوى');
        setTimeout(() => setQuickSaveNotice(null), 3500);
      } else {
        showAlert('نجاح', 'تم حفظ التحدي بنجاح!');
        resetForm();
      }
    } catch (err: any) {
      console.error('Save error detail:', err);
      showAlert('خطأ', err.message || 'حدث خطأ غير متوقع أثناء الحفظ');
    } finally {
      setIsSavingChallenge(false);
    }
  };

  /** "إدارة المستخدمين": the button stays, and what is not allowed is refused here and by the server. */
  const denied = (item: string): boolean => {
    if (allows('users', item)) return false;
    showAlert('غير مسموح', `${NOT_ALLOWED}. اطلبها من المؤسس.`);
    return true;
  };

  const handleDelete = async (id: number) => {
    showConfirm('تأكيد الحذف', 'هل أنت متأكد من الحذف؟', async () => {
      setIsDeletingChallenge(id);
      try {
        const res = await fetch(`/api/challenges/${id}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Delete failed: ${text.substring(0, 100)}`);
        }

        fetchChallenges();
      } catch (err: any) {
        console.error(err);
        showAlert('خطأ', err.message || 'حدث خطأ أثناء الحذف');
      } finally {
        setIsDeletingChallenge(null);
      }
    });
  };

  const fetchUsers = async (searchVal = '') => {
    if (!canManageUsersTab) return;
    setUsersLoading(true);
    try {
      const q = searchVal.trim();
      const url = q ? `/api/admin?action=users&search=${encodeURIComponent(q)}` : `/api/admin?action=users`;
      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        if (res.status === 403) {
          checkMyPermissions();
        }
        throw new Error('فشل جلب قائمة المستخدمين');
      }
      const data = await res.json();
      setUsersList(data);
    } catch (err: any) {
      console.error(err);
    } finally {
      setUsersLoading(false);
    }
  };

  const handleToggleBlockUser = async (user: PlayerUser) => {
    if (denied('block')) return;
    const nextStatus = !user.isBlocked;
    const actionText = nextStatus ? 'حظر هذا المستخدم ومنعه من تسجيل الدخول' : 'إلغاء حظر المستخدم والسماح له بالدخول';
    showConfirm(
      nextStatus ? 'تأكيد الحظر' : 'تأكيد إلغاء الحظر',
      `هل أنت متأكد من رغبتك في ${actionText}؟`,
      async () => {
        setIsTogglingBlock(user.id);
        try {
          const res = await fetch('/api/admin?action=users', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              subAction: 'toggle-block',
              id: user.id,
              isBlocked: nextStatus
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || 'فشلت العملية');
          setUsersList(prev => prev.map(u => u.id === user.id ? { ...u, isBlocked: nextStatus } : u));
          showAlert('نجاح', data.message, () => fetchUsers(usersSearch));
        } catch (err: any) {
          showAlert('خطأ', err.message);
        } finally {
          setIsTogglingBlock(null);
        }
      }
    );
  };

  const handleDeleteUser = (user: PlayerUser) => {
    if (denied('delete')) return;
    showConfirm(
      'حذف حساب المستخدم',
      `هل أنت متأكد تماماً من حذف حساب اللاعب (${user.name} - @${user.username})؟ سيتم حذف جميع نقاطه وغرفه نهائياً ولا يمكن التراجع عن هذا الإجراء!`,
      async () => {
        setIsDeletingUser(user.id);
        try {
          const res = await fetch(`/api/admin?action=users&id=${user.id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || 'فشل حذف المستخدم');
          setUsersList(prev => prev.filter(u => u.id !== user.id));
          showAlert('نجاح', data.message, () => fetchUsers(usersSearch));
        } catch (err: any) {
          showAlert('خطأ', err.message);
        } finally {
          setIsDeletingUser(null);
        }
      }
    );
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setIsSavingUser(true);
    try {
      const parsedPoints = Math.max(0, parseInt(String(editUserPoints), 10) || 0);
      const parsedCups = Math.max(0, parseInt(String(editUserCups), 10) || 0);

      const res = await fetch('/api/admin?action=users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          subAction: 'update-info',
          id: Number(editingUser.id),
          ...(allows('users', 'name') ? { name: editUserName.trim() } : {}),
          ...(allows('users', 'username') ? { username: editUserUsername.replace(/^@+/, '').trim() } : {}),
          ...(allows('users', 'points') ? { points: parsedPoints } : {}),
          ...(allows('users', 'cups') ? { cups: parsedCups } : {})
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'فشل تحديث البيانات');
      setUsersList(prev => prev.map(u => u.id === editingUser.id ? {
        ...u,
        name: editUserName.trim(),
        username: editUserUsername.replace(/^@+/, '').trim(),
        points: parsedPoints,
        cups: parsedCups
      } : u));
      setEditingUser(null);
      try {
        supabase.channel('realtime_leaderboard_updates').send({
          type: 'broadcast',
          event: 'leaderboard_updated',
          payload: { updatedUserId: editingUser.id }
        });
        supabase.channel('realtime_user_updates').send({
          type: 'broadcast',
          event: 'user_profile_updated',
          payload: {
            userId: editingUser.id,
            uniquePlayerId: editingUser.uniquePlayerId,
            username: editUserUsername.replace(/^@+/, '').trim(),
            name: editUserName.trim(),
            points: parsedPoints,
            cups: parsedCups
          }
        });
      } catch (e) {
        console.warn('Realtime broadcast failed:', e);
      }
      showAlert('نجاح', data.message || 'تم تحديث بيانات المستخدم بنجاح', () => fetchUsers(usersSearch));
    } catch (err: any) {
      showAlert('خطأ', err.message);
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleResetUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordUser || !newUserPassword.trim()) return;
    setIsResettingPassword(true);
    try {
      const res = await fetch('/api/admin?action=users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          subAction: 'reset-password',
          id: resetPasswordUser.id,
          newPassword: newUserPassword.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'فشل إعادة تعيين كلمة المرور');
      setResetPasswordUser(null);
      setNewUserPassword('');
      showAlert('نجاح', data.message || 'تم إعادة تعيين كلمة المرور بنجاح', () => fetchUsers(usersSearch));
    } catch (err: any) {
      showAlert('خطأ', err.message);
    } finally {
      setIsResettingPassword(false);
    }
  };

  const resetForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setKeyword('');
    setCategory('');
    setLevel('');
    setVerses([]);
    setSuggestions([]);
    setType(activeTab === 'admins' || activeTab === 'users' || activeTab === 'testers' || activeTab === 'reports' || activeTab === 'question_reports' || activeTab === 'ratings' || activeTab === 'videos' || activeTab === 'app_update' || activeTab === 'whats_new' || activeTab === 'who_am_i' || activeTab === 'notifications' || activeTab === 'activity' || activeTab === 'stats' || activeTab === 'support' || activeTab === 'groups' ? 'STANDARD' : activeTab);
    setAudioUrl('');
    setOptions(['', '', '', '']);
    setCorrectIndex(null);
    setCorrectText('');
    setCompletionSurah('');
    setCompletionJuz(null);
    setSplitterAyahText('');
    setSplitterCutIndex(1);
    setSelectedAyahMeta(null);
    setVerseList(null);
    setQuickSaveNotice(null);
    setOptionSources({});
    setCorrectSurahs(['']);
    setSearchQuery('');
    setCompletionSearchAttempted(false);
  };

  /** From the numbers above the list: the same form as "إضافة تكملة", at the verses of that surah. */
  const addCompletionFrom = (surah: string) => {
    resetForm();
    setType('COMPLETION');
    setCategory(`سورة ${surah}`);
    setCompletionSurah(surah);
    setIsAdding(true);
    setEditPresses((n) => n + 1);
    openVersesOf(surah);
  };

  const openVersesOf = (surah: string) => {
    const surahId = surahIdOf(surah);
    setVerseList(surahId ? { surahId, at: 1 } : null);
  };

  /** Leaves the verse that is open, saved or not, and shows the list at this one. */
  const backToVerses = (at: number) => {
    resetForNextCompletion();
    setVerseList((list) => list && { ...list, at });
    setEditPresses((n) => n + 1);
  };

  const pickVerse = useCallback((verse: number) => {
    if (!verseList) return;
    pickVerseRef.current(verseToCut(verseList.surahId, verse));
    setEditPresses((n) => n + 1);
  }, [verseList]);

  const resetForNextCompletion = () => {
    setIsAdding(true);
    setEditingId(null);
    setType('COMPLETION');
    setKeyword('');
    setOptions(['', '', '', '']);
    setCorrectIndex(null);
    setCorrectText('');
    setOptionSources({});
    setSplitterAyahText('');
    setSplitterCutIndex(1);
    setSelectedAyahMeta(null);
    setSearchQuery('');
    setSuggestions([]);
    setCompletionSearchAttempted(false);
  };

  const startEdit = (c: any) => {
    setEditingId(c.id);
    setKeyword(c.keyword || '');
    const cType = (c.type === 'AUDIO' || !c.type) ? 'STANDARD' : c.type;
    const parsedMeta = parseCompletionSurahAndJuz(c.category, c.surah, c.juz, c.verses);
    setCategory(cType === 'COMPLETION' ? parsedMeta.category : (c.category || ''));
    setCompletionSurah(cType === 'COMPLETION' ? (parsedMeta.surah || '') : '');
    setCompletionJuz(cType === 'COMPLETION' ? parsedMeta.juz : null);
    setSplitterAyahText('');
    setSplitterCutIndex(1);
    setSelectedAyahMeta(null);
    setVerseList(null);
    setQuickSaveNotice(null);
    setOptionSources({});
    setLevel(levelOf(c));
    setActiveTab(cType);
    setType(cType as 'STANDARD' | 'COMPLETION' | 'SURAH');
    setAudioUrl(c.audioUrl || '');

    if (cType === 'COMPLETION') {
      const normalized = normalizeCompletionOptions(c.options, c.correctText);
      setOptions(normalized.options);
      setCorrectIndex(normalized.correctIndex);
      setCorrectText(normalized.correctText);
    } else {
      const rawOpts = Array.isArray(c.options)
        ? [0, 1, 2, 3].map((i) => {
            const o = c.options[i];
            return typeof o === 'string' ? o : String(o?.text ?? '');
          })
        : ['', '', '', ''];
      setOptions(rawOpts);
      setCorrectIndex(null);
      setCorrectText(c.correctText || '');
    }

    // Parse correctSurahs if it's a JSON string
    if (cType === 'SURAH') {
      try {
        if (c.correctText?.startsWith('[')) {
          setCorrectSurahs(JSON.parse(c.correctText));
        } else {
          setCorrectSurahs([c.correctText || '']);
        }
      } catch (e) {
        setCorrectSurahs([c.correctText || '']);
      }
    }

    // Ensure verses is an array (backwards compat)
    setVerses(Array.isArray(c.verses) ? c.verses.map((v: any) => ({
      ...v,
      number: v.number || v.verseNumber
    })) : []);
    setIsAdding(true);
    setEditPresses((n) => n + 1);
  };

  /** Opens the edit screen of a reported question, with the same limits as its own tab. */
  const openReportedQuestion = (report: AdminQuestionReport) => {
    const q = report.question;
    if (!q) return;
    if (!allows('questions', 'edit') || !allows('questions', report.source === 'who_am_i_questions' ? 'who_am_i' : questionSection(q.type))) {
      showAlert('غير مسموح', `${NOT_ALLOWED}. اطلبها من المؤسس.`);
      return;
    }
    if (report.source === 'who_am_i_questions') {
      setWhoAmIEdit(q);
      setActiveTab('who_am_i');
    } else {
      const hidden =
        q.type === 'COMPLETION' ? localSettings.hideCompletionChallenge
        : q.type === 'SURAH' ? localSettings.hideSurahChallenge
        : localSettings.hideAudioChallenge;
      if (hidden && !isFounderAlaa) {
        showAlert('تنبيه', 'قسم هذا السؤال مخفي حالياً، ولا يفتحه إلا المؤسس');
        return;
      }
      startEdit(q);
    }
    window.scrollTo({ top: 0 });
  };

  // Filtered users for users management tab
  const filteredUsers = useMemo(() => {
    return usersList.filter(user => {
      if (usersFilter === 'active' && user.isBlocked) return false;
      if (usersFilter === 'blocked' && !user.isBlocked) return false;
      if (usersSearch.trim()) {
        const q = usersSearch.trim().toLowerCase();
        const matchName = user.name?.toLowerCase().includes(q);
        const matchUser = user.username?.toLowerCase().includes(q.replace(/^@+/, ''));
        if (!matchName && !matchUser) return false;
      }
      return true;
    });
  }, [usersList, usersFilter, usersSearch]);

  const highlightCleanupRef = React.useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      highlightCleanupRef.current?.();
    };
  }, []);

  /** From an opened challenge of the statistics: to the report, or to the question's own card. */
  const openFromRoom: OpenFromRoom = (kind, id) => {
    const challenge = kind === 'challenge' ? challenges.find((c) => String(c.id) === id) : null;
    if (kind === 'challenge' && !challenge) {
      showAlert('تنبيه', loading ? 'الأسئلة قيد التحميل، حاول بعد لحظات' : 'هذا السؤال محذوف، فلا بطاقة له');
      return;
    }
    const entry: ActivityNavInput = { targetType: kind, targetId: id, details: challenge ? { type: questionSection(challenge.type) } : null };
    const target = resolveActivityNavigationTarget(entry);
    if (target && !tabAllowed(target.tab)) {
      showAlert('غير مسموح', `${NOT_ALLOWED}. اطلبها من المؤسس.`);
      return;
    }
    handleNavigateFromActivity(entry);
  };

  const handleNavigateFromActivity = (entry: ActivityNavInput) => {
    const target = resolveActivityNavigationTarget(entry);
    if (!target) return;

    highlightCleanupRef.current?.();
    setActiveTab(target.tab);

    if (target.tab === 'users') {
      setUsersFilter('all');
      const hasLoadedUser = target.targetId
        ? usersList.some((u) => String(u.id) === String(target.targetId))
        : false;
      if (!hasLoadedUser && target.fallbackSearch) {
        const cleanQ = target.fallbackSearch.replace(/^@+/, '').trim();
        setUsersSearch(cleanQ);
        void fetchUsers(cleanQ);
      } else {
        setUsersSearch('');
        if (usersList.length === 0) void fetchUsers('');
      }
    } else if (target.tab === 'STANDARD' || target.tab === 'COMPLETION' || target.tab === 'SURAH') {
      setSearchQuery('');
    }

    if (typeof window !== 'undefined') {
      window.setTimeout(() => dispatchAdminFocusTarget(target), 60);
    }
    if (target.highlightSelector) {
      highlightCleanupRef.current = scrollAndGlowAdminTarget(target.highlightSelector, {
        durationMs: 2800,
        maxWaitMs: 8000, // the section loads its list first
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#fdfbf7] dark:bg-obsidian-950 text-[#1c1917] dark:text-regalGold-100 font-sans flex flex-col lg:flex-row relative" dir="rtl">
      {/* Mobile & iPad Top Navbar (shown below lg breakpoint) */}
      <div className="lg:hidden bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-3.5 py-2.5 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] flex items-center justify-center transition-colors active:scale-95 cursor-pointer shrink-0"
            aria-label="القائمة الجانبية"
          >
            <Menu className="w-[18px] h-[18px]" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
              <LayoutDashboard className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight truncate">لوحة الإدارة</h1>
              <span className="text-[11px] text-[#065f46] dark:text-holyEmerald-400 font-medium block truncate">
                {activeTab === 'STANDARD' ? 'المتشابهات' : activeTab === 'COMPLETION' ? 'تكملة الآية' : activeTab === 'SURAH' ? 'اسم السورة' : activeTab === 'videos' ? 'المكتبة المرئية' : activeTab === 'who_am_i' ? 'تحدي من أنا؟' : activeTab === 'users' ? 'إدارة المستخدمين' : activeTab === 'testers' ? 'طلبات Google Play' : activeTab === 'reports' ? 'البلاغات' : activeTab === 'question_reports' ? 'بلاغات الأسئلة' : activeTab === 'ratings' ? 'التقييم والملاحظات' : activeTab === 'app_update' ? 'نظام تحديث التطبيق' : activeTab === 'whats_new' ? 'التحديثات الجديدة' : activeTab === 'notifications' ? 'نظام إرسال التنبيهات' : activeTab === 'activity' ? 'سجل نشاط الإدارة' : activeTab === 'stats' ? 'الإحصائيات' : activeTab === 'support' ? 'محادثات الدعم' : activeTab === 'groups' ? 'بلاغات المجموعات' : 'المشرفين'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`hidden sm:inline-flex text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] ${
            isCurrentUserFounder
              ? 'bg-[#fef3c7] text-[#92400e] border-[#e7e0cc]'
              : isCurrentUserCoFounder
                ? 'bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe]'
                : 'bg-[#d1fae5] text-[#065f46] border-[#a7f3d0]'
          }`}>
            {isCurrentUserFounder ? 'المؤسس' : isCurrentUserCoFounder ? 'مساعد مؤسس' : 'مشرف'}
          </span>
          <button
            type="button"
            onClick={onBackHome}
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#f5f5f4] flex items-center justify-center transition-colors cursor-pointer"
            title="الرئيسية"
            aria-label="الرئيسية"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-9 h-9 rounded-xl bg-[#fee2e2]/60 dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2] flex items-center justify-center transition-colors cursor-pointer"
            title="خروج"
            aria-label="خروج"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Backdrop for Mobile & iPad Sidebar Drawer */}
      <AnimatePresence>
        {isMobileSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsMobileSidebarOpen(false)}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar (Right-hand in RTL) */}
      <aside className={`
        fixed lg:sticky top-0 right-0 z-50 lg:z-30 h-dvh lg:h-screen
        w-72 lg:w-64 xl:w-72 bg-white dark:bg-obsidian-900 border-l-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20
        flex flex-col justify-between transition-transform duration-300 ease-in-out
        ${isMobileSidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'}
      `}>
        {/* Top Header of Sidebar */}
        <div className="p-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-[10px] bg-[#064e3b] dark:bg-holyEmerald-600 text-white flex items-center justify-center shrink-0">
                <LayoutDashboard className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight truncate">إدارة متين</h2>
                <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">لوحة التحكم المركزية</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(false)}
              className="lg:hidden w-8 h-8 text-[#78716c] hover:text-[#1c1917] rounded-full hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="إغلاق القائمة"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Current Logged In Admin Profile Card (Settings-style) */}
          <div className="flex items-center gap-2.5 p-2.5 rounded-[14px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
            <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
              isCurrentUserFounder
                ? 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-400'
                : isCurrentUserCoFounder
                ? 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-500/15 dark:text-sky-300'
                : 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400'
            }`}>
              {isCurrentUserFounder ? <Crown className="w-[18px] h-[18px]" /> : isCurrentUserCoFounder ? <Shield className="w-[18px] h-[18px]" /> : <Users className="w-[18px] h-[18px]" />}
            </div>
            <div className="flex flex-col text-right leading-tight min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                  {currentName || (currentUsername ? (currentUsername.startsWith('@') ? currentUsername : `@${currentUsername}`) : 'المشرف')}
                </span>
                <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold shrink-0 ${
                  isCurrentUserFounder
                    ? 'bg-[#fef3c7] text-[#92400e]'
                    : isCurrentUserCoFounder
                      ? 'bg-[#dbeafe] text-[#1e3a8a]'
                      : 'bg-[#d1fae5] text-[#065f46]'
                }`}>
                  {isCurrentUserFounder ? 'المؤسس' : isCurrentUserCoFounder ? 'مساعد مؤسس' : 'مشرف'}
                </span>
              </div>
              {currentUsername && (
                <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 font-mono truncate mt-0.5" dir="ltr">
                  {currentUsername.startsWith('@') ? currentUsername : `@${currentUsername}`}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Sections (Settings Grouped List Style) */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Section 1: Challenges & Questions */}
          {seesAnyQuestions && <div>
            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 px-1.5 mb-1.5 block">
              أقسام الأسئلة والتحديات
            </span>
            <div className="bg-white dark:bg-obsidian-900 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
              {/* المتشابهات */}
              {allows('questions', 'STANDARD') && (!localSettings.hideAudioChallenge || (isFounderAlaa && activeTab === 'STANDARD')) && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('STANDARD');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'STANDARD'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'STANDARD' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                    }`}>
                      <BookOpen className="w-3.5 h-3.5" />
                    </span>
                    <span>المتشابهات</span>
                  </div>
                  {localSettings.hideAudioChallenge && isFounderAlaa && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold inline-flex items-center gap-0.5">مخفي <Lock className="w-2.5 h-2.5" /></span>
                  )}
                </button>
              )}

              {/* تكملة الآية */}
              {allows('questions', 'COMPLETION') && (!localSettings.hideCompletionChallenge || (isFounderAlaa && activeTab === 'COMPLETION')) && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('COMPLETION');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'COMPLETION'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'COMPLETION' ? 'bg-white/15 text-white' : 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400'
                    }`}>
                      <Edit2 className="w-3.5 h-3.5" />
                    </span>
                    <span>تكملة الآية</span>
                  </div>
                  {localSettings.hideCompletionChallenge && isFounderAlaa && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold inline-flex items-center gap-0.5">مخفي <Lock className="w-2.5 h-2.5" /></span>
                  )}
                </button>
              )}

              {/* اسم السورة */}
              {allows('questions', 'SURAH') && (!localSettings.hideSurahChallenge || (isFounderAlaa && activeTab === 'SURAH')) && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('SURAH');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'SURAH'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'SURAH' ? 'bg-white/15 text-white' : 'bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300'
                    }`}>
                      <Hash className="w-3.5 h-3.5" />
                    </span>
                    <span>اسم السورة</span>
                  </div>
                  {localSettings.hideSurahChallenge && isFounderAlaa && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold inline-flex items-center gap-0.5">مخفي <Lock className="w-2.5 h-2.5" /></span>
                  )}
                </button>
              )}

              {/* المكتبة المرئية الإسلامية */}
              {allows('questions', 'videos') && (!localSettings.hideIslamicVideos || (isFounderAlaa && activeTab === 'videos')) && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('videos');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'videos'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'videos' ? 'bg-white/15 text-white' : 'bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300'
                    }`}>
                      <Video className="w-3.5 h-3.5" />
                    </span>
                    <span>المكتبة المرئية</span>
                  </div>
                  {localSettings.hideIslamicVideos && isFounderAlaa && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold inline-flex items-center gap-0.5">مخفي <Lock className="w-2.5 h-2.5" /></span>
                  )}
                </button>
              )}

              {/* تحدي من أنا؟ */}
              {allows('questions', 'who_am_i') && <button
                type="button"
                onClick={() => {
                  resetForm();
                  setActiveTab('who_am_i');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'who_am_i'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'who_am_i' ? 'bg-white/15 text-white' : 'bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300'
                  }`}>
                    <HelpCircle className="w-3.5 h-3.5" />
                  </span>
                  <span>تحدي من أنا؟</span>
                </div>
                <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold ${
                  activeTab === 'who_am_i' ? 'bg-white/20 text-white' : 'bg-[#dbeafe] text-[#1e3a8a]'
                }`}>
                  جديد
                </span>
              </button>}
            </div>
          </div>}

          {/* Section 2: Management & System (Founder and Co-Founder only; ADMIN sees challenges only) */}
          {(canSeeSystemSection || canSeeSupportTab) && (
          <div>
            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 px-1.5 mb-1.5 block">
              الإدارة والنظام
            </span>
            <div className="bg-white dark:bg-obsidian-900 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
              {/* الإحصائيات: أرقام مجمّعة فقط، بنفس صلاحية البلاغات */}
              {canSeeStatsTab && <button
                type="button"
                data-admin-tab="stats"
                onClick={() => {
                  resetForm();
                  setActiveTab('stats');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'stats'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'stats' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                  }`}>
                    <BarChart3 className="w-3.5 h-3.5" />
                  </span>
                  <span>الإحصائيات</span>
                </div>
              </button>}

              {/* إدارة المستخدمين */}
              {canManageUsersTab && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('users');
                    setIsMobileSidebarOpen(false);
                    fetchUsers(usersSearch);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'users'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'users' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                    }`}>
                      <Users className="w-3.5 h-3.5" />
                    </span>
                    <span>إدارة المستخدمين</span>
                  </div>
                  {usersList.length > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold tabular-nums ${
                      activeTab === 'users' ? 'bg-white/20 text-white' : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c]'
                    }`}>
                      {usersList.length}
                    </span>
                  )}
                </button>
              )}

              {/* المشرفين والصلاحيات */}
              {canSeeAdminsTab && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('admins');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'admins'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'admins' ? 'bg-white/15 text-white' : 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400'
                    }`}>
                      <Shield className="w-3.5 h-3.5" />
                    </span>
                    <span>المشرفين والصلاحيات</span>
                  </div>
                </button>
              )}

              {/* محادثات الدعم: لمن أعطاه المؤسس الصلاحية فقط */}
              {canSeeSupportTab && <button
                type="button"
                data-admin-tab="support"
                onClick={() => {
                  resetForm();
                  setActiveTab('support');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'support'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'support' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                  }`}>
                    <Headset className="w-3.5 h-3.5" />
                  </span>
                  <span>محادثات الدعم</span>
                </div>
                {supportCount > 0 && (
                  <span data-support-badge className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#b91c1c] text-white tabular-nums">
                    {supportCount}
                  </span>
                )}
              </button>}

              {/* بلاغات اللاعبين: لكل مشرف */}
              {canSeeReportsTab && <button
                type="button"
                data-admin-tab="reports"
                onClick={() => {
                  resetForm();
                  setActiveTab('reports');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'reports'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'reports' ? 'bg-white/15 text-white' : 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400'
                  }`}>
                    <Flag className="w-3.5 h-3.5" />
                  </span>
                  <span>البلاغات</span>
                </div>
                {reportsNewCount > 0 && (
                  <span data-reports-badge className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#b91c1c] text-white tabular-nums">
                    {reportsNewCount}
                  </span>
                )}
              </button>}

              {/* بلاغات المجموعات: لمن أعطاه المؤسس الصلاحية فقط */}
              {canSeeGroupsTab && <button
                type="button"
                data-admin-tab="groups"
                onClick={() => {
                  resetForm();
                  setActiveTab('groups');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'groups'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'groups' ? 'bg-white/15 text-white' : 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400'
                  }`}>
                    <Users className="w-3.5 h-3.5" />
                  </span>
                  <span>بلاغات المجموعات</span>
                </div>
                {(groupReportsCount ?? 0) > 0 && (
                  <span data-group-reports-badge className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#b91c1c] text-white tabular-nums">
                    {groupReportsCount}
                  </span>
                )}
              </button>}

              {/* بلاغات اللاعبين عن أخطاء الأسئلة: بنفس صلاحية البلاغات */}
              {canSeeQuestionReportsTab && <button
                type="button"
                data-admin-tab="question_reports"
                onClick={() => {
                  resetForm();
                  setActiveTab('question_reports');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'question_reports'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'question_reports' ? 'bg-white/15 text-white' : 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300'
                  }`}>
                    <FileWarning className="w-3.5 h-3.5" />
                  </span>
                  <span>بلاغات الأسئلة</span>
                </div>
                {questionReportsNewCount > 0 && (
                  <span data-question-reports-badge className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#b91c1c] text-white tabular-nums">
                    {questionReportsNewCount}
                  </span>
                )}
              </button>}

              {/* تقييمات التطبيق وملاحظات اللاعبين: لكل مشرف */}
              {canSeeRatingsTab && <button
                type="button"
                data-admin-tab="ratings"
                onClick={() => {
                  resetForm();
                  setActiveTab('ratings');
                  setIsMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                  activeTab === 'ratings'
                    ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                    : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                    activeTab === 'ratings' ? 'bg-white/15 text-white' : 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#b45309] dark:text-regalGold-400'
                  }`}>
                    <Star className="w-3.5 h-3.5" />
                  </span>
                  <span>التقييم والملاحظات</span>
                </div>
                {ratingsNewCount > 0 && (
                  <span data-ratings-badge className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#d97706] text-white tabular-nums">
                    {ratingsNewCount}
                  </span>
                )}
              </button>}

              {/* طلبات تجربة Google Play */}
              {canManageTestersTab && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('testers');
                    setIsMobileSidebarOpen(false);
                    fetchTesters();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'testers'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'testers' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                    }`}>
                      <Smartphone className="w-3.5 h-3.5" />
                    </span>
                    <span>طلبات Google Play</span>
                  </div>
                  {pendingTestersList.length > 0 ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#fef3c7] text-[#92400e]">
                      {pendingTestersList.length} معلّق
                    </span>
                  ) : activeTestersCount > 0 ? (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold tabular-nums ${
                      activeTab === 'testers' ? 'bg-white/20 text-white' : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c]'
                    }`}>
                      {activeTestersCount}
                    </span>
                  ) : null}
                </button>
              )}

              {/* نظام تحديث التطبيق وإصداراته: للمؤسس فقط */}
              {canManageAppUpdateTab && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('app_update');
                    setIsMobileSidebarOpen(false);
                    fetchVersionControl();
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'app_update'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'app_update' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                    }`}>
                      <Rocket className="w-3.5 h-3.5" />
                    </span>
                    <span>تحديثات التطبيق</span>
                  </div>
                  {versionControlData.isForceUpdate && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded-md font-bold bg-[#b91c1c] text-white">
                      إجباري
                    </span>
                  )}
                </button>
              )}

              {/* واجهة عرض التحديثات الجديدة للمستخدمين: للمؤسس فقط */}
              {canManageWhatsNewTab && (
                <button
                  type="button"
                  data-admin-tab="whats_new"
                  onClick={() => {
                    resetForm();
                    setActiveTab('whats_new');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'whats_new'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'whats_new' ? 'bg-white/15 text-white' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
                    }`}>
                      <Megaphone className="w-3.5 h-3.5" />
                    </span>
                    <span>عرض التحديثات الجديدة</span>
                  </div>
                </button>
              )}

              {/* نظام إرسال التنبيهات والإشعارات */}
              {canSeeNotificationsTab && (
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setActiveTab('notifications');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'notifications'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'notifications' ? 'bg-white/15 text-white' : 'bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300'
                    }`}>
                      <Bell className="w-3.5 h-3.5" />
                    </span>
                    <span>إرسال التنبيهات</span>
                  </div>
                  {isCurrentUserFounder && <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold ${
                    activeTab === 'notifications' ? 'bg-white/20 text-white' : 'bg-[#fef3c7] text-[#92400e]'
                  }`}>
                    للمؤسس
                  </span>}
                </button>
              )}

              {/* سجل نشاط الإدارة: للمؤسس فقط */}
              {canSeeActivityLogTab && (
                <button
                  type="button"
                  data-admin-tab="activity"
                  onClick={() => {
                    resetForm();
                    setActiveTab('activity');
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 text-[13px] transition-colors cursor-pointer ${
                    activeTab === 'activity'
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${
                      activeTab === 'activity' ? 'bg-white/15 text-white' : 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400'
                    }`}>
                      <Activity className="w-3.5 h-3.5" />
                    </span>
                    <span>سجل نشاط المؤسس</span>
                  </div>
                </button>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center justify-center gap-1.5 py-2.5 px-2 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#065f46] dark:text-holyEmerald-400 rounded-xl font-bold text-xs hover:bg-[#f5f5f4] transition-colors cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            <span>الرئيسية</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center justify-center gap-1.5 py-2.5 px-2 bg-[#fee2e2]/60 dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2] rounded-xl font-bold text-xs transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-screen p-3 sm:p-4 lg:p-6 overflow-x-hidden">
        {/* Top Action Bar in Main Area (when viewing Questions tabs) */}
        {activeTabAllowed && activeTab !== 'admins' && activeTab !== 'users' && activeTab !== 'testers' && activeTab !== 'reports' && activeTab !== 'question_reports' && activeTab !== 'ratings' && activeTab !== 'videos' && activeTab !== 'app_update' && activeTab !== 'whats_new' && activeTab !== 'who_am_i' && activeTab !== 'notifications' && activeTab !== 'activity' && activeTab !== 'stats' && activeTab !== 'support' && activeTab !== 'groups' && (
          <div className="max-w-5xl mx-auto mb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                {activeTab === 'STANDARD' ? <BookOpen className="w-[18px] h-[18px]" /> : activeTab === 'COMPLETION' ? <Edit2 className="w-[18px] h-[18px]" /> : <Hash className="w-[18px] h-[18px]" />}
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                  {activeTab === 'STANDARD' ? 'تحدي المتشابهات القرآنية' : activeTab === 'COMPLETION' ? 'تحدي تكملة الآية' : 'تحدي معرفة اسم السورة'}
                </h2>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">
                  إدارة بنك الأسئلة والآيات وتعديلها أو حذفها
                </p>
              </div>
            </div>

            {allows('questions', 'add') && <button
              type="button"
              onClick={() => {
                setType(activeTab as any);
                setIsAdding(true);
              }}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white rounded-xl font-bold text-xs transition-colors active:scale-[0.98] whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                إضافة {activeTab === 'STANDARD' ? 'متشابهات' : activeTab === 'COMPLETION' ? 'تكملة' : 'سورة'}
              </span>
            </button>}
          </div>
        )}

        <main className="max-w-5xl mx-auto">
        {!activeTabAllowed ? (
          <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
            <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
            <p className="text-[#1c1917] dark:text-regalGold-100 font-bold text-sm">هذا القسم غير متاح في صلاحياتك</p>
          </div>
        ) : activeTab === 'users' ? (
          canManageUsersTab ? (
            <div className="space-y-3.5">
              {/* Top Banner / Header */}
              <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                    <Users className="w-[18px] h-[18px]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">إدارة المستخدمين وحسابات اللاعبين</h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 font-bold">
                        خاص بالمؤسس والمساعدين المصرح لهم
                      </span>
                    </div>
                    <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                      تعديل بيانات اللاعبين، النقاط والكؤوس، كلمات المرور، والحظر أو الحذف
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => fetchUsers(usersSearch)}
                  disabled={usersLoading}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#f5f5f4] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-xl font-bold text-xs transition-colors active:scale-95 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400 ${usersLoading ? 'animate-spin' : ''}`} />
                  <span>تحديث القائمة</span>
                </button>
              </div>

              {/* Compact Stats Cards (3 cols across mobile/tablet/desktop) */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="bg-white dark:bg-obsidian-900 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-base sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-tight">{usersList.length}</div>
                    <div className="text-[10px] sm:text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">الإجمالي</div>
                  </div>
                </div>

                <div className="bg-white dark:bg-obsidian-900 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-base sm:text-xl font-bold text-[#065f46] dark:text-holyEmerald-400 tabular-nums leading-tight">
                      {usersList.filter(u => !u.isBlocked).length}
                    </div>
                    <div className="text-[10px] sm:text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">نشط</div>
                  </div>
                </div>

                <div className="bg-white dark:bg-obsidian-900 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 flex items-center justify-center shrink-0">
                    <UserX className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-base sm:text-xl font-bold text-[#b91c1c] dark:text-rose-400 tabular-nums leading-tight">
                      {usersList.filter(u => u.isBlocked).length}
                    </div>
                    <div className="text-[10px] sm:text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">محظور</div>
                  </div>
                </div>
              </div>

              {/* Search and Filters */}
              <div className="bg-white dark:bg-obsidian-900 p-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#78716c]" />
                  <input
                    type="text"
                    value={usersSearch}
                    onChange={(e) => setUsersSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') fetchUsers(usersSearch);
                    }}
                    placeholder="ابحث بالاسم أو اسم المستخدم (@username)..."
                    className="w-full pr-9 pl-3 py-2 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-xs sm:text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                  />
                </div>

                <div className="flex items-center gap-1 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setUsersFilter('all')}
                    className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      usersFilter === 'all' ? 'bg-[#064e3b] text-white' : 'text-[#57534e] dark:text-regalGold-200 hover:text-[#1c1917]'
                    }`}
                  >
                    الكل ({usersList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUsersFilter('active')}
                    className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      usersFilter === 'active' ? 'bg-[#064e3b] text-white' : 'text-[#57534e] dark:text-regalGold-200 hover:text-[#1c1917]'
                    }`}
                  >
                    النشطة ({usersList.filter(u => !u.isBlocked).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUsersFilter('blocked')}
                    className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      usersFilter === 'blocked' ? 'bg-[#b91c1c] text-white' : 'text-[#57534e] dark:text-regalGold-200 hover:text-[#1c1917]'
                    }`}
                  >
                    المحظورة ({usersList.filter(u => u.isBlocked).length})
                  </button>
                </div>
              </div>

              {/* Users List Container */}
              {usersLoading ? (
                <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                  <Loader2 className="w-7 h-7 animate-spin text-[#065f46] mx-auto mb-2" />
                  <p className="text-[#78716c] text-xs font-medium">جاري تحميل بيانات المستخدمين...</p>
                </div>
              ) : filteredUsers.length === 0 ? (
                <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
                  <Users className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
                  <p className="text-[#1c1917] dark:text-regalGold-100 font-bold text-sm">لا يوجد مستخدمون مطابقون</p>
                  <p className="text-[#78716c] text-xs mt-1">تأكد من دقة البحث أو الفلاتر المحددة</p>
                </div>
              ) : (
                <>
                  {/* Desktop View: Clean Settings-Aligned Table (hidden lg:block) */}
                  <div className="hidden lg:block bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-right border-collapse">
                        <thead>
                          <tr className="bg-[#faf8f2] dark:bg-obsidian-850 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-[#78716c] dark:text-regalGold-300/75 font-bold text-[11px]">
                            <th className="py-3 px-4">المستخدم</th>
                            <th className="py-3 px-3">الحالة</th>
                            <th className="py-3 px-3 text-center"><span className="inline-flex items-center gap-1">النقاط <Star className="w-3 h-3 shrink-0" /></span></th>
                            <th className="py-3 px-3 text-center"><span className="inline-flex items-center gap-1">الكؤوس <Trophy className="w-3 h-3 shrink-0" /></span></th>
                            <th className="py-3 px-3">الإنجازات</th>
                            <th className="py-3 px-3">تاريخ الانضمام</th>
                            <th className="py-3 px-4 text-center">الإجراءات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15 text-xs">
                          {filteredUsers.map(user => (
                            <tr
                              key={user.id}
                              data-user-item={user.id}
                              className={`hover:bg-[#faf8f2]/70 dark:hover:bg-obsidian-850/60 transition-colors ${user.isBlocked ? 'bg-[#fee2e2]/20' : ''}`}
                            >
                              {/* User Info */}
                              <td className="py-2.5 px-4">
                                <div className="flex items-center gap-2.5">
                                  <div className="relative shrink-0">
                                    <div className={`w-8 h-8 rounded-[9px] flex items-center justify-center font-bold text-xs ${
                                      user.isBlocked ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'
                                    }`}>
                                      {user.name?.charAt(0) || 'م'}
                                    </div>
                                    {user.activeFrame && (
                                      <div className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#d4af37] border border-white" title="إطار مخصص مفعّل" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[13px] truncate leading-tight">
                                      {user.name}
                                    </div>
                                    <div className="text-[11px] font-mono text-[#78716c] dark:text-regalGold-300/75 truncate mt-0.5" dir="ltr">
                                      @{user.username?.replace(/^@+/, '')}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* Status */}
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold inline-flex items-center ${
                                  user.isBlocked
                                    ? 'bg-[#fee2e2] text-[#b91c1c]'
                                    : 'bg-[#d1fae5] text-[#065f46]'
                                }`}>
                                  {user.isBlocked ? 'محظور' : 'نشط'}
                                </span>
                              </td>

                              {/* Points */}
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span className="font-bold font-mono text-[#065f46] dark:text-holyEmerald-400 text-[13px] tabular-nums">
                                  {user.points.toLocaleString('ar-EG')}
                                </span>
                              </td>

                              {/* Cups */}
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span className="font-bold font-mono text-[#92400e] dark:text-regalGold-400 text-[13px] tabular-nums">
                                  {user.cups.toLocaleString('ar-EG')}
                                </span>
                              </td>

                              {/* Achievements */}
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap items-center gap-1">
                                  {user.seerahCompleted && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#d1fae5] text-[#065f46] font-bold whitespace-nowrap inline-flex items-center gap-0.5">
                                      <Trophy className="w-2.5 h-2.5" /> السيرة
                                    </span>
                                  )}
                                  {user.generalCompleted && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#dbeafe] text-[#1e3a8a] font-bold whitespace-nowrap inline-flex items-center gap-0.5">
                                      <Star className="w-2.5 h-2.5" /> عامة
                                    </span>
                                  )}
                                  {user.quranCompleted && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold whitespace-nowrap inline-flex items-center gap-0.5">
                                      <BookOpen className="w-2.5 h-2.5" /> قرآن
                                    </span>
                                  )}
                                  {!user.seerahCompleted && !user.generalCompleted && !user.quranCompleted && (
                                    <span className="text-[#a8a29e] text-xs">-</span>
                                  )}
                                </div>
                              </td>

                              {/* Joined Date */}
                              <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-[#78716c]">
                                {user.createdAt ? new Date(user.createdAt).toLocaleDateString('ar-EG') : '-'}
                              </td>

                              {/* Actions */}
                              <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingUser(user);
                                      setEditUserName(user.name);
                                      setEditUserUsername(user.username?.replace(/^@+/, '') || '');
                                      setEditUserPoints(user.points);
                                      setEditUserCups(user.cups);
                                    }}
                                    className="w-8 h-8 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:text-[#064e3b] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                                    title="تعديل بيانات الحساب والنقاط"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (denied('password')) return;
                                      setResetPasswordUser(user);
                                      setNewUserPassword('');
                                      setShowPasswordText(false);
                                    }}
                                    className="w-8 h-8 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:text-[#92400e] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                                    title="إعادة تعيين كلمة المرور"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleBlockUser(user)}
                                    disabled={isTogglingBlock === user.id}
                                    className={`w-8 h-8 rounded-lg border-[0.5px] flex items-center justify-center transition-colors cursor-pointer ${
                                      user.isBlocked
                                        ? 'bg-[#d1fae5]/70 border-[#a7f3d0] text-[#065f46]'
                                        : 'bg-[#fef3c7]/70 border-[#fde68a] text-[#92400e]'
                                    }`}
                                    title={user.isBlocked ? 'إلغاء الحظر والسماح بالدخول' : 'حظر اللاعب ومنعه من تسجيل الدخول'}
                                  >
                                    {isTogglingBlock === user.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : user.isBlocked ? (
                                      <UserCheck className="w-3.5 h-3.5" />
                                    ) : (
                                      <UserX className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(user)}
                                    disabled={isDeletingUser === user.id}
                                    className="w-8 h-8 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2] flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer"
                                    title="حذف الحساب نهائياً"
                                  >
                                    {isDeletingUser === user.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile & iPad View: Compact Cards Grid (block lg:hidden) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 lg:hidden">
                    {filteredUsers.map(user => (
                      <div
                        key={user.id}
                        data-user-item={user.id}
                        className={`bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] flex flex-col justify-between gap-2.5 ${
                          user.isBlocked
                            ? 'border-[#fecaca] bg-[#fee2e2]/15'
                            : 'border-[#e7e0cc] dark:border-regalGold-500/20'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="relative shrink-0">
                                <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center font-bold text-sm ${
                                  user.isBlocked ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'
                                }`}>
                                  {user.name?.charAt(0) || 'م'}
                                </div>
                                {user.activeFrame && (
                                  <div className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#d4af37] border border-white" title="إطار مخصص مفعّل" />
                                )}
                              </div>

                              <div className="min-w-0">
                                <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[14px] truncate leading-tight">
                                  {user.name}
                                </h4>
                                <span className="text-[11px] font-mono text-[#78716c] truncate block mt-0.5" dir="ltr">
                                  @{user.username?.replace(/^@+/, '')}
                                </span>
                              </div>
                            </div>

                            <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold shrink-0 ${
                              user.isBlocked
                                ? 'bg-[#fee2e2] text-[#b91c1c]'
                                : 'bg-[#d1fae5] text-[#065f46]'
                            }`}>
                              {user.isBlocked ? 'محظور' : 'نشط'}
                            </span>
                          </div>

                          {/* Compact Score Bar */}
                          <div className="grid grid-cols-2 gap-2 bg-[#faf8f2] dark:bg-obsidian-850 px-2.5 py-1.5 rounded-xl border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs">
                            <div className="flex items-center gap-1.5 text-[#57534e] dark:text-regalGold-200">
                              <Star className="w-3.5 h-3.5 text-[#92400e] dark:text-regalGold-400 shrink-0" />
                              <span>النقاط:</span>
                              <span className="text-[#065f46] dark:text-holyEmerald-400 font-bold font-mono tabular-nums">{user.points}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[#57534e] dark:text-regalGold-200">
                              <Trophy className="w-3.5 h-3.5 text-[#92400e] dark:text-regalGold-400 shrink-0" />
                              <span>الكؤوس:</span>
                              <span className="text-[#92400e] dark:text-regalGold-400 font-bold font-mono tabular-nums">{user.cups}</span>
                            </div>
                          </div>

                          {(user.seerahCompleted || user.generalCompleted || user.quranCompleted || user.createdAt) && (
                            <div className="flex flex-wrap items-center gap-1">
                              {user.seerahCompleted && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#d1fae5] text-[#065f46] font-bold inline-flex items-center gap-0.5">
                                  <Trophy className="w-2.5 h-2.5" /> السيرة
                                </span>
                              )}
                              {user.generalCompleted && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#dbeafe] text-[#1e3a8a] font-bold inline-flex items-center gap-0.5">
                                  <Star className="w-2.5 h-2.5" /> عامة
                                </span>
                              )}
                              {user.quranCompleted && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-[#fef3c7] text-[#92400e] font-bold inline-flex items-center gap-0.5">
                                  <BookOpen className="w-2.5 h-2.5" /> قرآن
                                </span>
                              )}
                              {user.createdAt && (
                                <span className="text-[10px] text-[#a8a29e] mr-auto">
                                  {new Date(user.createdAt).toLocaleDateString('ar-EG')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Action Buttons Row */}
                        <div className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUser(user);
                              setEditUserName(user.name);
                              setEditUserUsername(user.username?.replace(/^@+/, '') || '');
                              setEditUserPoints(user.points);
                              setEditUserCups(user.cups);
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                            title="تعديل بيانات الحساب والنقاط"
                          >
                            <Edit2 className="w-3 h-3 text-[#065f46]" />
                            <span>تعديل</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (denied('password')) return;
                              setResetPasswordUser(user);
                              setNewUserPassword('');
                              setShowPasswordText(false);
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                            title="إعادة تعيين كلمة المرور"
                          >
                            <KeyRound className="w-3 h-3 text-[#92400e]" />
                            <span>كلمة المرور</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleBlockUser(user)}
                            disabled={isTogglingBlock === user.id}
                            className={`w-8 h-8 rounded-lg border-[0.5px] flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                              user.isBlocked
                                ? 'bg-[#d1fae5]/70 border-[#a7f3d0] text-[#065f46]'
                                : 'bg-[#fef3c7]/70 border-[#fde68a] text-[#92400e]'
                            }`}
                            title={user.isBlocked ? 'إلغاء الحظر والسماح بالدخول' : 'حظر اللاعب ومنعه من تسجيل الدخول'}
                          >
                            {isTogglingBlock === user.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : user.isBlocked ? (
                              <UserCheck className="w-3.5 h-3.5" />
                            ) : (
                              <UserX className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteUser(user)}
                            disabled={isDeletingUser === user.id}
                            className="w-8 h-8 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2] flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer shrink-0"
                            title="حذف الحساب نهائياً"
                          >
                            {isDeletingUser === user.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
              <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <p className="text-[#1c1917] dark:text-regalGold-100 font-bold text-sm">ليس لديك صلاحية للوصول إلى قسم إدارة المستخدمين</p>
              <p className="text-[#78716c] text-xs mt-1">يتطلب هذا القسم تفويضاً خاصاً من المؤسس</p>
            </div>
          )
        ) : activeTab === 'testers' ? (
          canManageTestersTab ? (
            <div className="space-y-3.5">
              {/* Top Banner / Header */}
              <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-[18px] h-[18px]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">طلبات تجربة Google Play</h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 font-bold">
                        خاص بالمؤسس ومساعد المؤسس
                      </span>
                    </div>
                    <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                      مراجعة طلبات الاختبار الداخلي وتصدير قائمة المختبرين لـ Google Play Console
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={() => fetchTesters()}
                    disabled={testersLoading}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#f5f5f4] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-xl font-bold text-xs transition-colors shrink-0 cursor-pointer"
                    title="تحديث القائمة"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#065f46] ${testersLoading ? 'animate-spin' : ''}`} />
                    <span>تحديث</span>
                  </button>

                  {filteredPendingTesters.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleTesterAction('approve-all')}
                      disabled={testerActionLoading !== null}
                      className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#064e3b] hover:bg-[#053e2f] text-white rounded-xl font-bold text-xs transition-colors shrink-0 cursor-pointer"
                    >
                      {testerActionLoading === 'approve-all' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>قبول جميع المعلقين ({filteredPendingTesters.length})</span>
                    </button>
                  )}
                </div>
              </div>

              {testersError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-[#fee2e2]/80 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-bold flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{testersError}</span>
                </div>
              )}

              {/* Compact 3-Column Stats Cards */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base sm:text-xl font-bold text-[#92400e] dark:text-regalGold-400 tabular-nums leading-tight">{pendingTestersList.length}</p>
                    <p className="text-[10px] sm:text-xs text-[#78716c] truncate">قيد المراجعة</p>
                  </div>
                </div>

                <div className="bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base sm:text-xl font-bold text-[#065f46] dark:text-holyEmerald-400 tabular-nums leading-tight">{approvedTestersList.length}</p>
                    <p className="text-[10px] sm:text-xs text-[#78716c] truncate">مقبولون</p>
                  </div>
                </div>

                <div className="bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-2.5 sm:p-3.5 rounded-[14px] sm:rounded-[16px] flex items-center gap-2.5">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] bg-[#f5f5f4] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-tight">{activeTestersCount}</p>
                    <p className="text-[10px] sm:text-xs text-[#78716c] truncate">الإجمالي</p>
                  </div>
                </div>
              </div>

              {/* Search Bar & Manual Add Form */}
              <div className="bg-white dark:bg-obsidian-900 p-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#78716c] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={testersSearch}
                    onChange={(e) => setTestersSearch(e.target.value)}
                    placeholder="البحث بالبريد الإلكتروني..."
                    className="w-full pr-9 pl-3 py-2 text-xs sm:text-[13px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors font-medium text-[#1c1917] dark:text-regalGold-100"
                    dir="ltr"
                  />
                </div>

                <form onSubmit={handleAddManualTester} className="flex items-center gap-2 shrink-0">
                  <input
                    type="email"
                    value={manualTesterEmail}
                    onChange={(e) => setManualTesterEmail(e.target.value)}
                    placeholder="إضافة بريد مختبر يدوياً..."
                    className="flex-1 md:w-56 px-3 py-2 text-xs bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors text-[#1c1917] dark:text-regalGold-100"
                    dir="ltr"
                  />
                  <button
                    type="submit"
                    disabled={isAddingManualTester || !manualTesterEmail.trim()}
                    className="px-3.5 py-2 bg-[#064e3b] hover:bg-[#053e2f] disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {isAddingManualTester ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>إضافة وقبول</span>
                  </button>
                </form>
              </div>

              {/* SECTION 1: Pending Requests */}
              <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
                <div className="p-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-[8px] bg-[#fef3c7] text-[#92400e] flex items-center justify-center">
                      <Clock className="w-3.5 h-3.5" />
                    </div>
                    <h4 className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100">
                      طلبات الانضمام بانتظار الموافقة ({filteredPendingTesters.length})
                    </h4>
                  </div>
                  {filteredPendingTesters.length > 0 && (
                    <span className="text-[11px] text-[#92400e] font-bold bg-[#fef3c7]/70 px-2.5 py-0.5 rounded-lg">
                      اضغط «قبول» لنقل البريد لقائمة Google Play
                    </span>
                  )}
                </div>

                {filteredPendingTesters.length === 0 ? (
                  <div className="py-10 text-center text-[#78716c]">
                    <CheckCircle2 className="w-9 h-9 text-[#065f46] mx-auto mb-2 opacity-75" />
                    <p className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100">لا توجد طلبات معلقة حالياً</p>
                    <p className="text-xs text-[#78716c] mt-0.5">كافة طلبات الانضمام تمت مراجعتها واعتمادها</p>
                  </div>
                ) : (
                  <div className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                    {filteredPendingTesters.map((tester) => (
                      <div key={tester.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-[9px] bg-[#fef3c7] text-[#92400e] flex items-center justify-center shrink-0">
                            <Mail className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs sm:text-[13px] text-[#1c1917] dark:text-regalGold-100 select-all truncate" dir="ltr">
                                {tester.email}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-lg font-bold bg-[#fef3c7] text-[#92400e]">
                                طلب جديد
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78716c] mt-0.5">
                              {new Date(tester.createdAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 self-end sm:self-auto shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTesterAction('approve', tester.id)}
                            disabled={testerActionLoading === tester.id}
                            className="px-3 py-1.5 bg-[#064e3b] hover:bg-[#053e2f] text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1 active:scale-95 cursor-pointer"
                          >
                            {testerActionLoading === tester.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle className="w-3.5 h-3.5" />
                            )}
                            <span>قبول</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTesterAction('reject', tester.id)}
                            disabled={testerActionLoading === tester.id}
                            className="w-8 h-8 bg-[#faf8f2] border-[0.5px] border-[#e7e0cc] hover:bg-[#fef3c7] text-[#57534e] hover:text-[#92400e] rounded-xl flex items-center justify-center transition-colors cursor-pointer"
                            title="رفض الطلب"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTesterAction('delete', tester.id)}
                            disabled={testerActionLoading === tester.id}
                            className="w-8 h-8 bg-[#faf8f2] border-[0.5px] border-[#e7e0cc] hover:bg-[#fee2e2] text-[#78716c] hover:text-[#b91c1c] rounded-xl flex items-center justify-center transition-colors cursor-pointer"
                            title="حذف نهائي"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION 2: Approved Testers & Google Play Console Email List */}
              <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
                <div className="p-3.5 sm:p-4 bg-[#064e3b] text-white space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-white">
                          قائمة البريد لـ Google Play Console
                        </h4>
                        <span className="text-[10px] px-2 py-0.5 rounded-lg font-bold bg-[#fef3c7] text-[#92400e]">
                          {approvedTestersList.length} معتمد جديد
                        </span>
                        {exportedTestersList.length > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-lg font-bold bg-white/15 text-white">
                            {exportedTestersList.length} أُضيفوا سابقاً
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-white/80 mt-1 flex items-start gap-1">
                        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" /> انسخ القائمة والصقها في Google Play Console؛ سيتم نسخها وحذفها تلقائياً من هنا لتجنب التكرار.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={copyApprovedEmails}
                      disabled={!approvedEmailsCsv || isClearingApproved}
                      className={`px-4 py-2 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer ${
                        copiedEmailsSuccess
                          ? 'bg-[#10b981] text-white'
                          : 'bg-[#fef3c7] hover:bg-[#fde68a] text-[#1c1917] active:scale-95 disabled:opacity-50'
                      }`}
                    >
                      {isClearingApproved ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري النسخ والحذف...</span>
                        </>
                      ) : copiedEmailsSuccess ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تم النسخ وحذفها!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ الإيميلات وحذفها</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Comma-separated preview box */}
                  <div className="bg-black/25 border border-white/15 rounded-xl p-3">
                    <textarea
                      readOnly
                      value={approvedEmailsCsv || 'لا توجد إيميلات مقبولة جديدة بانتظار الإضافة.'}
                      className="w-full bg-transparent text-xs text-white/90 font-mono resize-none focus:outline-none select-all"
                      rows={3}
                      dir="ltr"
                    />
                  </div>

                  {/* Opt-in Link */}
                  <div className="pt-2 border-t border-white/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 text-white/85 flex-wrap">
                      <span>رابط الاختبار:</span>
                      <code className="bg-black/25 text-[#fde68a] px-2 py-0.5 rounded-lg font-mono select-all" dir="ltr">
                        https://play.google.com/apps/testing/com.mateen.game
                      </code>
                    </div>
                    <a
                      href="https://play.google.com/apps/testing/com.mateen.game"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#fde68a] hover:underline font-bold flex items-center gap-1 shrink-0"
                    >
                      <span>فتح الرابط</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                {/* Approved Testers List */}
                <div className="p-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between">
                  <div>
                    <h5 className="font-bold text-xs sm:text-[13px] text-[#1c1917] dark:text-regalGold-100">
                      المختبرون المقبولون الجدد ({filteredApprovedTesters.length})
                    </h5>
                    <p className="text-[11px] text-[#78716c] mt-0.5">
                      تُحذف تلقائياً فور النسخ لتفادي إرسالها أكثر من مرة
                    </p>
                  </div>
                  <span className="text-[11px] text-[#065f46] font-bold bg-[#d1fae5] px-2.5 py-0.5 rounded-lg hidden sm:inline-block">
                    الوصول مفعل
                  </span>
                </div>

                {filteredApprovedTesters.length === 0 ? (
                  <div className="py-10 text-center text-[#78716c]">
                    <CheckCircle className="w-8 h-8 text-[#065f46] mx-auto mb-2 opacity-60" />
                    <p className="font-bold text-xs text-[#1c1917] dark:text-regalGold-100">لا توجد إيميلات مقبولة جديدة</p>
                    <p className="text-[11px] text-[#78716c] mt-0.5">تم نسخ كافة الإيميلات السابقة بنجاح</p>
                  </div>
                ) : (
                  <div className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15 max-h-80 overflow-y-auto">
                    {filteredApprovedTesters.map((tester) => (
                      <div key={tester.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-[9px] bg-[#d1fae5] text-[#065f46] flex items-center justify-center shrink-0">
                            <CheckCircle className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs sm:text-[13px] text-[#1c1917] dark:text-regalGold-100 select-all truncate" dir="ltr">
                                {tester.email}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-lg font-bold bg-[#d1fae5] text-[#065f46]">
                                جديد
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78716c] mt-0.5">
                              {tester.approvedAt
                                ? `تاريخ القبول: ${new Date(tester.approvedAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                                : `تاريخ التسجيل: ${new Date(tester.createdAt).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' })}`}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTesterAction('reset-status', tester.id)}
                            disabled={testerActionLoading === tester.id}
                            className="px-2.5 py-1 text-[11px] text-[#92400e] bg-[#fef3c7]/70 hover:bg-[#fef3c7] rounded-lg font-bold transition-colors cursor-pointer"
                            title="إعادة حالة الطلب للانتظار"
                          >
                            إلغاء القبول
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTesterAction('delete', tester.id)}
                            disabled={testerActionLoading === tester.id}
                            className="w-7 h-7 text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2] rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                            title="حذف من القائمة نهائياً"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Collapsible Archive: Exported / Already Added Testers */}
                {exportedTestersList.length > 0 && (
                  <div className="border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 bg-[#faf8f2] dark:bg-obsidian-850 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowExportedTesters(!showExportedTesters)}
                        className="flex items-center gap-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100 hover:text-[#065f46] cursor-pointer"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${showExportedTesters ? 'rotate-180' : ''}`} />
                        <span>سجل المختبرين المضافين مسبقاً ({exportedTestersList.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (await appConfirm('هل أنت متأكد من رغبتك في حذف جميع المختبرين المضافين مسبقاً نهائياً من قاعدة البيانات؟', { title: 'تأكيد الحذف النهائي', tone: 'danger', confirmLabel: 'حذف السجل نهائياً', cancelLabel: 'إلغاء' })) {
                            handleTesterAction('delete-approved');
                          }
                        }}
                        disabled={testerActionLoading === 'delete-approved'}
                        className="text-[11px] text-[#b91c1c] font-bold hover:underline cursor-pointer"
                      >
                        حذف السجل نهائياً
                      </button>
                    </div>

                    {showExportedTesters && (
                      <div className="mt-2.5 divide-y-[0.5px] divide-[#efeae0] bg-white dark:bg-obsidian-900 rounded-xl border-[0.5px] border-[#e7e0cc] overflow-hidden max-h-64 overflow-y-auto">
                        {filteredExportedTesters.map((tester) => (
                          <div key={tester.id} className="p-2.5 sm:p-3 flex items-center justify-between gap-2.5 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#78716c] shrink-0" />
                              <span className="font-mono text-[#1c1917] dark:text-regalGold-100 select-all truncate" dir="ltr">{tester.email}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#f5f5f4] text-[#57534e] shrink-0">
                                مضاف
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTesterAction('reset-to-approved', tester.id)}
                                className="text-[11px] text-[#065f46] hover:underline font-bold cursor-pointer"
                                title="إعادة إلى قائمة النسخ إذا أردت نسخه مجدداً"
                              >
                                إعادة للنسخ
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTesterAction('delete', tester.id)}
                                className="p-1 text-[#78716c] hover:text-[#b91c1c] cursor-pointer"
                                title="حذف نهائي"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible Archive: Rejected / Cancelled Testers */}
                {rejectedTestersList.length > 0 && (
                  <div className="border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 bg-[#faf8f2] dark:bg-obsidian-850 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRejectedTesters(!showRejectedTesters)}
                        className="flex items-center gap-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100 hover:text-[#b91c1c] cursor-pointer"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${showRejectedTesters ? 'rotate-180' : ''}`} />
                        <span>طلبات مرفوضة / ملغاة ({rejectedTestersList.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (await appConfirm('هل أنت متأكد من حذف جميع الطلبات المرفوضة نهائياً من قاعدة البيانات؟', { title: 'تأكيد الحذف النهائي', tone: 'danger', confirmLabel: 'حذف المرفوضين نهائياً', cancelLabel: 'إلغاء' })) {
                            handleTesterAction('delete-rejected');
                          }
                        }}
                        disabled={testerActionLoading === 'delete-rejected'}
                        className="text-[11px] text-[#b91c1c] font-bold hover:underline cursor-pointer"
                      >
                        حذف المرفوضين نهائياً
                      </button>
                    </div>

                    {showRejectedTesters && (
                      <div className="mt-2.5 divide-y-[0.5px] divide-[#efeae0] bg-white dark:bg-obsidian-900 rounded-xl border-[0.5px] border-[#e7e0cc] overflow-hidden max-h-64 overflow-y-auto">
                        {rejectedTestersList.map((tester) => (
                          <div key={tester.id} className="p-2.5 sm:p-3 flex items-center justify-between gap-2.5 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#b91c1c] shrink-0" />
                              <span className="font-mono text-[#1c1917] dark:text-regalGold-100 select-all truncate" dir="ltr">{tester.email}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-md font-bold bg-[#fee2e2] text-[#b91c1c] shrink-0">
                                مرفوض
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTesterAction('reset-status', tester.id)}
                                disabled={testerActionLoading === tester.id}
                                className="text-[11px] text-[#065f46] hover:underline font-bold cursor-pointer"
                              >
                                إعادة للانتظار
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTesterAction('delete', tester.id)}
                                disabled={testerActionLoading === tester.id}
                                className="p-1 text-[#78716c] hover:text-[#b91c1c] cursor-pointer"
                                title="حذف نهائي"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
              <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <p className="text-[#1c1917] dark:text-regalGold-100 font-bold text-sm">ليس لديك صلاحية للوصول إلى قسم تجربة Google Play</p>
              <p className="text-[#78716c] text-xs mt-1">هذا القسم متاح للمؤسس فقط</p>
            </div>
          )
        ) : activeTab === 'app_update' ? (
          canManageAppUpdateTab ? (
            <div className="space-y-3.5">
              {/* Header Card */}
              <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                    <Rocket className="w-[18px] h-[18px]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">نظام إدارة ونشر تحديثات التطبيق</h3>
                      <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 font-bold inline-flex items-center gap-1">
                        خاص بالمؤسس <Crown className="w-3 h-3" />
                      </span>
                    </div>
                    <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                      التحكم في إرسال التحديثات لجميع مستخدمي التطبيق وحفظها في Firebase Realtime Database
                    </p>
                  </div>
                </div>

                {versionControlData.updatedAt && (
                  <div className="text-[11px] text-[#78716c] bg-[#faf8f2] dark:bg-obsidian-850 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shrink-0">
                    آخر تحديث: {new Date(versionControlData.updatedAt).toLocaleDateString('ar-EG')} - {new Date(versionControlData.updatedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}
              </div>

              {/* Status Banner Messages */}
              {publishSuccessMessage && (
                <div className="p-3 bg-[#d1fae5]/70 border-[0.5px] border-[#a7f3d0] text-[#065f46] rounded-xl flex items-center gap-2.5 font-medium text-xs">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>{publishSuccessMessage}</span>
                </div>
              )}

              {publishErrorMessage && (
                <div className="p-3 bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] rounded-xl flex items-center gap-2.5 font-medium text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{publishErrorMessage}</span>
                </div>
              )}

              {/* Alert Active Toggle Control Card */}
              <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-[36px] h-[36px] rounded-[10px] flex items-center justify-center shrink-0 ${
                    versionControlData.isUpdateActive ? 'bg-[#d1fae5] text-[#065f46]' : 'bg-[#fee2e2] text-[#b91c1c]'
                  }`}>
                    {versionControlData.isUpdateActive ? (
                      <CheckCircle className="w-[18px] h-[18px]" />
                    ) : (
                      <AlertCircle className="w-[18px] h-[18px]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[13px] sm:text-sm">حالة ظهور تنبيه التحديث للمستخدمين:</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                        versionControlData.isUpdateActive
                          ? 'bg-[#d1fae5] text-[#065f46]'
                          : 'bg-[#fee2e2] text-[#b91c1c]'
                      }`}>
                        {versionControlData.isUpdateActive ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> نشط ويظهر للمستخدمين</span> : <span className="inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> معطل ومخفي</span>}
                      </span>
                    </div>
                    <p className="text-xs text-[#78716c] mt-0.5 leading-relaxed">
                      {versionControlData.isUpdateActive
                        ? 'تظهر نافذة التحديث فوراً لأي مستخدم يملك إصداراً أقل من الرقم المنشور.'
                        : 'تم إيقاف النافذة بالكامل؛ لن تظهر لأي مستخدم.'}
                    </p>
                  </div>
                </div>

                <div className="w-full sm:w-auto shrink-0">
                  {versionControlData.isUpdateActive ? (
                    <button
                      type="button"
                      disabled={isPublishingUpdate}
                      onClick={() => handleToggleUpdateActive(false)}
                      className="w-full sm:w-auto px-4 py-2 bg-[#b91c1c] hover:bg-[#991b1b] text-white rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" /><span>إيقاف نافذة التحديث</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isPublishingUpdate}
                      onClick={() => handleToggleUpdateActive(true)}
                      className="w-full sm:w-auto px-4 py-2 bg-[#064e3b] hover:bg-[#053e2f] text-white rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" /><span>تفعيل نافذة التحديث</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Update Form Card */}
              <form onSubmit={handlePublishAppUpdate} className="bg-white dark:bg-obsidian-900 p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* Version Code Input */}
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                      رقم إصدار الأندرويد الأحدث (latestAndroidVersionCode) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={versionControlData.latestAndroidVersionCode}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 1;
                        setVersionControlData({ ...versionControlData, latestAndroidVersionCode: val, latestVersionCode: val });
                      }}
                      onFocus={(e) => e.target.select()}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] focus:bg-white outline-hidden font-bold text-[#1c1917] dark:text-regalGold-100 text-sm transition-colors"
                      placeholder="مثال: 2 أو 3 أو 10"
                    />
                    <p className="text-[11px] text-[#78716c]">
                      يتم مقارنته حصرياً مع BuildConfig.VERSION_CODE في تطبيق الأندرويد.
                    </p>
                  </div>

                  {/* Force Update Toggle Switch */}
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                      نوع التحديث (إجباري أم اختياري)
                    </label>
                    <div
                      onClick={() => setVersionControlData({ ...versionControlData, isForceUpdate: !versionControlData.isForceUpdate })}
                      className={`p-2.5 rounded-xl border-[0.5px] flex items-center justify-between cursor-pointer transition-colors select-none ${
                        versionControlData.isForceUpdate
                          ? 'bg-[#fee2e2]/60 border-[#fecaca] text-[#b91c1c]'
                          : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-xs sm:text-[13px] flex items-center gap-1.5">
                          {versionControlData.isForceUpdate ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-[#065f46]" />}
                          <span>{versionControlData.isForceUpdate ? 'تحديث إجباري (إلزامي)' : 'تحديث اختياري'}</span>
                        </div>
                        <p className="text-[11px] opacity-80 mt-0.5">
                          {versionControlData.isForceUpdate
                            ? 'يمنع المستخدم من إغلاق التنبيه حتى يقوم بالتحديث'
                            : 'يتيح للمستخدم النقر على "لاحقاً" والاستمرار باللعب'}
                        </p>
                      </div>

                      <div
                        dir="ltr"
                        className={`w-11 h-6 rounded-xl p-0.5 flex items-center transition-colors shrink-0 ${
                          versionControlData.isForceUpdate ? 'bg-[#b91c1c]' : 'bg-[#d6d3d1]'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                          versionControlData.isForceUpdate ? 'translate-x-5' : 'translate-x-0'
                        }`} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Update Notes Multi-line */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                    نص التحديث ("ما الجديد في هذا الإصدار؟") <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={versionControlData.updateNotes}
                    onChange={(e) => setVersionControlData({ ...versionControlData, updateNotes: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] focus:bg-white outline-hidden font-medium text-[#1c1917] dark:text-regalGold-100 text-sm transition-colors leading-relaxed"
                    placeholder="مثال:&#10;• ميزة جديدة: نظام التفاعلات الحية أثناء التحدي الجماعي&#10;• تحسين سرعة المزامنة والانتقال بين الأسئلة"
                  />
                  <p className="text-[11px] text-[#78716c]">
                    سيظهر هذا النص في نافذة التنبيه المنبثقة ليقرأ المستخدم تفاصيل التحسينات الجديدة.
                  </p>
                </div>

                {/* Google Play Link */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                    رابط التطبيق الرسمي على متجر Google Play
                  </label>
                  <input
                    type="url"
                    value={versionControlData.playStoreLink}
                    onChange={(e) => setVersionControlData({ ...versionControlData, playStoreLink: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] focus:bg-white outline-hidden font-medium text-[#1c1917] dark:text-regalGold-100 text-sm transition-colors"
                    placeholder="https://play.google.com/store/apps/details?id=com.mateen.game"
                  />
                </div>

                {/* Actions */}
                <div className="pt-3 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex flex-col sm:flex-row items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPreviewUpdateModalOpen(true)}
                    className="w-full sm:w-auto px-4 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>معاينة نافذة التنبيه</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isPublishingUpdate}
                    className="w-full sm:w-auto px-5 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isPublishingUpdate ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري نشر التحديث...</span>
                      </>
                    ) : (
                      <>
                        <Rocket className="w-4 h-4" />
                        <span>نشر التحديث الآن</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Preview Modal for Founder */}
              {isPreviewUpdateModalOpen && (
                <div
                  className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-xs transition-all"
                  dir="rtl"
                  onClick={() => setIsPreviewUpdateModalOpen(false)}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white dark:bg-obsidian-900 w-full max-w-md rounded-t-[24px] sm:rounded-[20px] border-t sm:border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-5 text-center space-y-3.5 max-h-[92vh] overflow-y-auto relative"
                  >
                    <div className="w-10 h-1 bg-[#e7e0cc] rounded-full mx-auto mb-1" />

                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-[#fef3c7] text-[#92400e]">
                      <Eye className="w-3 h-3" /><span>وضع المعاينة الحية للمؤسس</span>
                    </div>

                    <div className="mx-auto w-14 h-14 rounded-2xl bg-[#d1fae5] text-[#064e3b] flex items-center justify-center">
                      <Rocket className="w-7 h-7" />
                    </div>

                    <div>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#faf8f2] border-[0.5px] border-[#e7e0cc] text-[#065f46]">
                        إصدار جديد متوفر v{versionControlData.latestAndroidVersionCode}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-bold text-[#1c1917] dark:text-regalGold-100">
                        تحديث جديد متاح
                      </h3>
                      <p className="text-xs text-[#78716c] mt-0.5">
                        قم بالتحديث الآن للحصول على أفضل تجربة وأحدث الميزات
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right space-y-1.5">
                      <div className="text-xs text-[#065f46] font-bold">ما الجديد في هذا التحديث:</div>
                      <div className="max-h-36 overflow-y-auto pr-1">
                        <p className="text-xs text-[#1c1917] dark:text-regalGold-100 whitespace-pre-wrap leading-relaxed">
                          {versionControlData.updateNotes || '• تحسينات شاملة في استقرار الغرف وسرعة التزامن.\n• تجربة لعب أسرع وأكثر مرونة.'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      {versionControlData.playStoreLink && (
                        <button
                          type="button"
                          onClick={() => window.open(versionControlData.playStoreLink, '_blank')}
                          className="w-full py-2.5 px-4 bg-[#064e3b] hover:bg-[#053e2f] text-white rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <span>متجر Google Play</span>
                          <ExternalLink className="w-4 h-4" />
                        </button>
                      )}

                      {!versionControlData.isForceUpdate ? (
                        <button
                          type="button"
                          onClick={() => setIsPreviewUpdateModalOpen(false)}
                          className="w-full py-2 text-[#78716c] hover:text-[#1c1917] text-xs font-bold cursor-pointer transition-colors"
                        >
                          إغلاق نافذة المعاينة
                        </button>
                      ) : (
                        <div className="space-y-1.5 pt-1">
                          <div className="bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] rounded-xl py-2 px-3 text-[#b91c1c] text-[11px] font-bold flex items-center justify-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /><span>هذا التحديث إجباري: لن يتمكن المستخدم من إغلاق النافذة.</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsPreviewUpdateModalOpen(false)}
                            className="w-full py-1.5 text-[#78716c] hover:text-[#1c1917] text-xs font-bold cursor-pointer hover:underline"
                          >
                            (إغلاق المعاينة كمسؤول)
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] p-6">
              <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <p className="text-[#1c1917] font-bold text-sm">ليس لديك صلاحية للوصول إلى نظام تحديثات التطبيق</p>
              <p className="text-[#78716c] text-xs mt-1">هذا القسم متاح للمؤسس فقط</p>
            </div>
          )
        ) : activeTab === 'whats_new' ? (
          canManageWhatsNewTab ? (
            <WhatsNewAdminSection token={token} askConfirm={showConfirm} />
          ) : (
            <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] p-6">
              <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <p className="text-[#1c1917] dark:text-regalGold-100 font-bold text-sm">ليس لديك صلاحية للوصول إلى إدارة عرض التحديثات الجديدة</p>
              <p className="text-[#78716c] text-xs mt-1">هذا القسم متاح للمؤسس فقط</p>
            </div>
          )
        ) : activeTab === 'reports' ? (
          canSeeSystemSection ? (
            <ReportsPanel isFounder={isCurrentUserFounder} canHandle={allows('reports', 'handle')} token={token} canManageUsers={canManageUsersTab} askConfirm={showConfirm} onNewCount={setReportsNewCount} />
          ) : null
        ) : activeTab === 'question_reports' ? (
          canSeeSystemSection ? (
            <QuestionReportsPanel isFounder={isCurrentUserFounder} canHandle={allows('question_reports', 'handle')} token={token} onOpenQuestion={openReportedQuestion} onNewCount={setQuestionReportsNewCount} />
          ) : null
        ) : activeTab === 'ratings' ? (
          canSeeSystemSection ? (
            <RatingsPanel canHandle={allows('ratings', 'handle')} token={token} onNewCount={setRatingsNewCount} />
          ) : null
        ) : activeTab === 'support' ? (
          <SupportPanel token={token} isFounder={isCurrentUserFounder} canHandle={allows('support', 'handle')} onCount={setSupportCount} />
        ) : activeTab === 'groups' ? (
          <GroupReportsPanel token={token} isFounder={isCurrentUserFounder} canHandle={allows('groups', 'handle')} canBlock={canManageUsersTab && allows('users', 'block')} askConfirm={showConfirm} onCount={setGroupReportsCount} />
        ) : activeTab === 'stats' ? (
          canSeeSystemSection ? <StatsPanel token={token} isFounder={isCurrentUserFounder} canEditPlayers={canManageUsersTab && allows('users', 'streak')} seesRoomDetails={allows('room_details', 'view')} sees={sees} onGo={openFromRoom} /> : null
        ) : activeTab === 'activity' ? (
          canSeeActivityLogTab ? (
            <AdminActivityPanel token={token} onNavigateEntry={handleNavigateFromActivity} />
          ) : null
        ) : activeTab === 'notifications' ? (
          (isCurrentUserFounder || isCurrentUserCoFounder) ? (
            <NotificationAdmin token={token} isFounder={isCurrentUserFounder} isCoFounder={isCurrentUserCoFounder} />
          ) : (
            <div className="py-14 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] p-6">
              <Shield className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <p className="text-[#1c1917] font-bold text-sm">ليس لديك صلاحية للوصول إلى نظام إرسال التنبيهات</p>
              <p className="text-[#78716c] text-xs mt-1">هذا القسم متاح للمؤسس ومساعد المؤسس فقط</p>
            </div>
          )
        ) : activeTab !== 'admins' ? (
          <>
            {/* Founder Alaa's Global Challenge Visibility Control - Collapsible Dropdown */}
            {isFounderAlaa && (
              <div className="mb-3.5 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setIsSettingsDropdownOpen(prev => !prev)}
                  className="w-full p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-right hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer select-none"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
                      <Crown className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">إدارة ظهور التحديات للعامة</h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 font-bold">
                          خاص بالمؤسس
                        </span>
                      </div>
                      <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                        إخفاء أو إظهار التحديات مع بقاء كافة البيانات المضافة محفوظة
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                    <div className="hidden md:flex items-center gap-1 text-[10px] font-bold">
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideAudioChallenge ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        الصوتي: {localSettings.hideAudioChallenge ? 'مخفي' : 'ظاهر'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideCompletionChallenge ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        التكملة: {localSettings.hideCompletionChallenge ? 'مخفي' : 'ظاهر'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideSurahChallenge ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        السورة: {localSettings.hideSurahChallenge ? 'مخفي' : 'ظاهر'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideIslamicVideos ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        المرئية: {localSettings.hideIslamicVideos ? 'مخفية' : 'ظاهرة'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideGroupChallenge ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        الجماعي: {localSettings.hideGroupChallenge ? 'مخفي' : 'ظاهر'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${localSettings.hideCity ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#d1fae5] text-[#065f46]'}`}>
                        المدينة: {localSettings.hideCity ? 'مخفية' : 'ظاهرة'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 text-xs font-bold">
                      <span>{isSettingsDropdownOpen ? 'طي' : 'خيارات الظهور'}</span>
                      <motion.div
                        animate={{ rotate: isSettingsDropdownOpen ? 180 : 0 }}
                        transition={{ duration: 0.2 }}
                      >
                        <ChevronDown className="w-3.5 h-3.5 text-[#78716c]" />
                      </motion.div>
                    </div>
                  </div>
                </button>

                <AnimatePresence>
                  {isSettingsDropdownOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 p-3.5 bg-[#faf8f2]/50 dark:bg-obsidian-850/40"
                    >
                      <div className="mb-3 p-2.5 rounded-xl bg-[#fef3c7]/60 dark:bg-regalGold-500/10 border-[0.5px] border-[#e7e0cc] text-[#92400e] dark:text-regalGold-300 text-[11px] flex items-center justify-between gap-2">
                        <span className="flex items-start gap-1.5">
                          <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" /> <span><strong>تنبيه:</strong> عند إخفاء أي تحدي يختفي من الشاشات للعامة وتبقى جميع الأسئلة محفوظة بالكامل.</span>
                        </span>
                        {isUpdatingSettings && (
                          <div className="flex items-center gap-1 shrink-0">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>جاري الحفظ...</span>
                          </div>
                        )}
                      </div>

                      {/* Compact Toggles Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {/* Audio / Similar Challenge Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideAudioChallenge
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <Mic className="w-3.5 h-3.5 shrink-0" /> إظهار التحدي الصوتي للاعبين
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={!localSettings.hideAudioChallenge}
                                aria-label="إظهار التحدي الصوتي للاعبين"
                                disabled={isUpdatingSettings}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideAudioChallenge', !localSettings.hideAudioChallenge);
                                }}
                                className={`w-10 h-5 shrink-0 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideAudioChallenge ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideAudioChallenge ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideAudioChallenge ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفي عن العامة</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاح وظاهر</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setActiveTab('STANDARD');
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] hover:bg-[#f5f5f4] text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3 text-[#065f46]" />
                            <span>إدارة الأسئلة</span>
                          </button>
                        </div>

                        {/* Completion Challenge Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideCompletionChallenge
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <PenLine className="w-3.5 h-3.5" /> إكمال الآية
                              </span>
                              <button
                                type="button"
                                disabled={isUpdatingSettings}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideCompletionChallenge', !localSettings.hideCompletionChallenge);
                                }}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideCompletionChallenge ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideCompletionChallenge ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideCompletionChallenge ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفي عن العامة</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاح وظاهر</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setActiveTab('COMPLETION');
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] hover:bg-[#f5f5f4] text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3 text-[#92400e]" />
                            <span>إدارة الأسئلة</span>
                          </button>
                        </div>

                        {/* Surah Challenge Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideSurahChallenge
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <Hash className="w-3.5 h-3.5" /> اسم السورة
                              </span>
                              <button
                                type="button"
                                disabled={isUpdatingSettings}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideSurahChallenge', !localSettings.hideSurahChallenge);
                                }}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideSurahChallenge ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideSurahChallenge ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideSurahChallenge ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفي عن العامة</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاح وظاهر</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setActiveTab('SURAH');
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] hover:bg-[#f5f5f4] text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Hash className="w-3 h-3 text-[#1e3a8a]" />
                            <span>إدارة الأسئلة</span>
                          </button>
                        </div>

                        {/* Islamic Videos Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideIslamicVideos
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <Video className="w-3.5 h-3.5" /> المكتبة المرئية
                              </span>
                              <button
                                type="button"
                                disabled={isUpdatingSettings}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideIslamicVideos', !localSettings.hideIslamicVideos);
                                }}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideIslamicVideos ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideIslamicVideos ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideIslamicVideos ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفية عن العامة</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاحة وظاهرة</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setActiveTab('videos');
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] hover:bg-[#f5f5f4] text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Video className="w-3 h-3 text-[#9a3412]" />
                            <span>إدارة الفيديوهات</span>
                          </button>
                        </div>

                        {/* Group Challenge Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideGroupChallenge
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5" /> التحدي الجماعي
                              </span>
                              <button
                                type="button"
                                disabled={isUpdatingSettings}
                                aria-label="إخفاء أو إظهار التحدي الجماعي"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideGroupChallenge', !localSettings.hideGroupChallenge);
                                }}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideGroupChallenge ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideGroupChallenge ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideGroupChallenge ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفي عن العامة</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاح وظاهر</span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              resetForm();
                              setActiveTab('who_am_i');
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] hover:bg-[#f5f5f4] text-[#1c1917] dark:text-regalGold-100 text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Users className="w-3 h-3 text-[#065f46]" />
                            <span>إدارة «من أنا؟»</span>
                          </button>
                        </div>

                        {/* 3D City Toggle */}
                        <div className={`p-3 rounded-[14px] border-[0.5px] flex flex-col justify-between gap-2 ${
                          localSettings.hideCity
                            ? 'bg-[#fee2e2]/40 border-[#fecaca] text-[#b91c1c]'
                            : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
                        }`}>
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5" /> المدينة ثلاثية الأبعاد
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={!localSettings.hideCity}
                                aria-label="ظهور المدينة ثلاثية الأبعاد في التحديات"
                                disabled={isUpdatingSettings}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSetting('hideCity', !localSettings.hideCity);
                                }}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  localSettings.hideCity ? 'bg-[#b91c1c]' : 'bg-[#064e3b]'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                  localSettings.hideCity ? '-translate-x-5' : 'translate-x-0'
                                }`} />
                              </button>
                            </div>
                            <div className="text-[11px]">
                              {localSettings.hideCity ? (
                                <span className="text-[#b91c1c] inline-flex items-center gap-1"><XCircle className="w-3 h-3 shrink-0" /> مخفية من التحديات</span>
                              ) : (
                                <span className="text-[#065f46] inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> متاحة وظاهرة</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t-[0.5px] border-[#efeae0] flex justify-center">
                        <button
                          type="button"
                          onClick={() => setIsSettingsDropdownOpen(false)}
                          className="px-3.5 py-1 rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] text-[#57534e] text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>طي القائمة</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {activeTab === 'videos' ? (
              <div className="space-y-3.5">
                {/* Videos Header Card */}
                <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-[36px] h-[36px] rounded-[10px] bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 flex items-center justify-center shrink-0">
                      <Video className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">إدارة المكتبة المرئية الإسلامية</h3>
                        <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold ${
                          localSettings.hideIslamicVideos
                            ? 'bg-[#fee2e2] text-[#b91c1c]'
                            : 'bg-[#d1fae5] text-[#065f46]'
                        }`}>
                          {localSettings.hideIslamicVideos ? <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3 shrink-0" /> مخفية</span> : <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3 shrink-0" /> معروضة</span>}
                        </span>
                      </div>
                      <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                        استعراض وتصنيف المقاطع الدعوية والشروحات الفقهية والحديثية
                      </p>
                    </div>
                  </div>

                  {isFounderAlaa && (
                    <button
                      type="button"
                      disabled={isUpdatingSettings}
                      onClick={() => handleToggleSetting('hideIslamicVideos', !localSettings.hideIslamicVideos)}
                      className={`px-3.5 py-2 rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shrink-0 ${
                        localSettings.hideIslamicVideos
                          ? 'bg-[#064e3b] text-white hover:bg-[#053e2f]'
                          : 'bg-[#fee2e2]/70 text-[#b91c1c] hover:bg-[#fee2e2] border-[0.5px] border-[#fecaca]'
                      }`}
                    >
                      {localSettings.hideIslamicVideos ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{localSettings.hideIslamicVideos ? 'إظهار المكتبة' : 'إخفاء المكتبة'}</span>
                    </button>
                  )}
                </div>

                {/* Categories & Search */}
                <div className="bg-white dark:bg-obsidian-900 p-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
                  <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                    <div className="relative w-full sm:w-80">
                      <Search className="w-4 h-4 text-[#78716c] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={videoAdminSearch}
                        onChange={(e) => setVideoAdminSearch(e.target.value)}
                        placeholder="ابحث بالعنوان أو اسم الشيخ..."
                        className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-medium outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                      />
                    </div>
                    <span className="text-[11px] text-[#78716c]">
                      المقاطع المعروضة: {filteredAdminVideos.length} من {INITIAL_ISLAMIC_VIDEOS.length}
                    </span>
                  </div>

                  {/* Category Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                    {VIDEO_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setVideoAdminCategory(cat.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap border-[0.5px] cursor-pointer shrink-0 ${
                          videoAdminCategory === cat.id
                            ? 'bg-[#064e3b] text-white border-[#064e3b]'
                            : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#f5f5f4]'
                        }`}
                      >
                        {cat.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Videos List Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredAdminVideos.map((video) => (
                    <div
                      key={video.id}
                      className="bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden flex flex-col justify-between"
                    >
                      <div className="relative aspect-video bg-slate-900 group">
                        <img
                          src={`https://img.youtube.com/vi/${video.youtubeId}/hqdefault.jpg`}
                          alt={video.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <a
                            href={`https://www.youtube.com/watch?v=${video.youtubeId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-9 h-9 rounded-full bg-[#b91c1c] text-white flex items-center justify-center hover:scale-105 transition-transform"
                            title="مشاهدة على يوتيوب"
                          >
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </a>
                        </div>
                        <span className="absolute bottom-2 left-2 bg-black/75 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                          {video.duration}
                        </span>
                        <span className="absolute top-2 right-2 bg-[#064e3b] text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                          {video.categoryLabel}
                        </span>
                      </div>

                      <div className="p-3 flex-1 flex flex-col justify-between">
                        <div>
                          <h4 className="font-bold text-[13px] text-[#1c1917] dark:text-regalGold-100 line-clamp-2 mb-1 leading-snug">
                            {video.title}
                          </h4>
                          <p className="text-[11px] text-[#065f46] dark:text-holyEmerald-400 font-medium mb-1">
                            الشيخ: {video.sheikh}
                          </p>
                          {video.description && (
                            <p className="text-[11px] text-[#78716c] line-clamp-2 leading-relaxed">
                              {video.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-2.5 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between text-[11px]">
                          <span className="text-[10px] text-[#78716c]">معتمد</span>
                          <a
                            href={`https://www.youtube.com/watch?v=${video.youtubeId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#065f46] dark:text-holyEmerald-400 hover:underline font-bold flex items-center gap-1"
                          >
                            <span>فتح الرابط</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : activeTab === 'who_am_i' ? (
              <WhoAmIAdmin canAdd={allows('questions', 'add')} canEdit={allows('questions', 'edit')} canDelete={allows('questions', 'delete')} editQuestion={whoAmIEdit} onEditOpened={() => setWhoAmIEdit(null)} />
            ) : (
              <>
            {activeTab === 'COMPLETION' && (
              // Hidden, not removed, while the form is open: its tab and filter stay as they were
              <div className={isAdding || importing ? 'hidden' : undefined}>
                <CompletionStatsPanel
                  challenges={challengesRead ? challenges : loading ? undefined : null}
                  onAdd={allows('questions', 'add') ? addCompletionFrom : undefined}
                />
                {isCurrentUserFounder && challengesRead && (
                  <button
                    type="button"
                    onClick={() => setImporting(true)}
                    className="w-full sm:w-auto mb-3.5 inline-flex items-center justify-center gap-2 px-5 min-h-11 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                    <span>استيراد أسئلة كثيرة دفعة واحدة</span>
                  </button>
                )}
              </div>
            )}
            {activeTab === 'COMPLETION' && isCurrentUserFounder && importing && (
              <div className={isAdding ? 'hidden' : undefined}>
                <CompletionImport challenges={challenges} token={token} onSaved={fetchChallenges} onClose={closeImport} />
              </div>
            )}
            {activeTab === 'SURAH' && allows('questions', 'add') && challengesRead && (
              <div className={isAdding ? 'hidden' : undefined}>
                {suggesting
                  ? <SurahSuggestions challenges={challenges} token={token} onSaved={fetchChallenges} onClose={closeImport} />
                  : (
                    <button
                      type="button"
                      onClick={() => setSuggesting(true)}
                      className="w-full sm:w-auto mb-3.5 inline-flex items-center justify-center gap-2 px-5 min-h-11 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" aria-hidden="true" />
                      <span>مقترحات من المصحف</span>
                    </button>
                  )}
              </div>
            )}
            <AnimatePresence>
              {isAdding && (
                <motion.div
                  ref={formRef}
                  data-question-form
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  className="scroll-mt-20 bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-sm mb-6 overflow-hidden"
                >
                  <div className="px-4 sm:px-6 py-4 border-b border-[#efeae0] dark:border-regalGold-500/15 bg-[#faf8f2] dark:bg-obsidian-850 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={resetForm}
                        className="flex items-center gap-1.5 text-[#78716c] dark:text-regalGold-200/70 hover:text-[#064e3b] dark:hover:text-regalGold-200 transition-colors py-1 font-bold text-xs shrink-0 group"
                      >
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                        <span>رجوع</span>
                      </button>
                      <div className="w-px h-5 bg-[#e7e0cc] dark:bg-regalGold-500/20 shrink-0" />
                      <h3 className="text-sm sm:text-base font-black text-[#1c1917] dark:text-regalGold-100 flex items-center gap-2 truncate">
                        <span className="w-[30px] h-[30px] rounded-[9px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                          <Edit2 className="w-4 h-4" />
                        </span>
                        <span className="truncate">
                          {editingId ? 'تعديل التحدي' : `إضافة تحدي ${type === 'STANDARD' ? 'متشابهات' : type === 'COMPLETION' ? 'تكملة آية' : 'اسم سورة'}`}
                        </span>
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={resetForm}
                      className="w-8 h-8 rounded-[10px] text-[#78716c] hover:text-[#1c1917] dark:hover:text-regalGold-100 hover:bg-white dark:hover:bg-obsidian-900 flex items-center justify-center transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-4 sm:p-6 space-y-6">
                    {/* STANDARD FORM (Mutashabihat) */}
                    {type === 'STANDARD' && (
                      <div className="space-y-5">
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mb-1.5 mr-1">
                              الكلمة المفتاحية (بداية الآيات)
                            </label>
                            <input
                              type="text"
                              value={keyword}
                              onChange={(e) => setKeyword(e.target.value)}
                              placeholder="مثل: يا أيها الذين آمنوا"
                              className="w-full px-3.5 py-2.5 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] focus:bg-white dark:focus:bg-obsidian-900 outline-none font-bold text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors"
                            />
                          </div>
                          <div className="flex items-end">
                            <button
                              type="button"
                              onClick={handleFetchMatches}
                              disabled={!keyword.trim() || isSearching}
                              className="w-full sm:w-auto h-[42px] px-4 bg-[#fef3c7] text-[#92400e] border-[0.5px] border-[#fde68a] dark:bg-regalGold-500/20 dark:text-regalGold-200 dark:border-regalGold-500/30 rounded-[12px] font-extrabold text-xs hover:brightness-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                              {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                              <span>بحث عن تطابقات</span>
                            </button>
                          </div>
                        </div>

                        {suggestions.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[14px] p-4"
                          >
                            <h4 className="text-xs font-extrabold text-[#065f46] dark:text-holyEmerald-300 mb-3 flex items-center gap-2">
                              <List className="w-3.5 h-3.5" />
                              اقتراحات من المصحف الشريف ({suggestions.length})
                            </h4>
                            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
                              {suggestions.map((s, idx) => (
                                <button
                                  type="button"
                                  key={idx}
                                  onClick={() => addSuggestion(s)}
                                  disabled={verses.some(v => v.text === s.text)}
                                  className="px-3 py-2 bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-[10px] text-xs font-bold hover:border-[#064e3b] hover:bg-[#064e3b] hover:text-white transition-all disabled:opacity-40 quran-text text-right"
                                >
                                  <div className="font-bold mb-0.5 truncate max-w-[200px]">{s.text}</div>
                                  <div className="text-[10px] opacity-65">
                                    {s.occurrences.map(o => `${o.surah} (${o.verseNumber})`).join('، ')}
                                  </div>
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        )}

                        {/* Verses List */}
                        <div className="space-y-4 pt-4 border-t border-[#efeae0] dark:border-regalGold-500/15">
                          <div className="flex items-center justify-between px-1">
                            <h4 className="text-xs font-extrabold text-[#78716c] dark:text-regalGold-200/70 flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>الآيات المضافة ({verses.length})</span>
                            </h4>
                            <button
                              type="button"
                              onClick={addManualVerse}
                              className="text-xs font-extrabold text-[#064e3b] dark:text-holyEmerald-300 hover:underline flex items-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة آية يدوياً</span>
                            </button>
                          </div>

                          <div className="space-y-3">
                            <AnimatePresence>
                              {verses.map((v, idx) => (
                                <motion.div
                                  key={v.id}
                                  layout
                                  initial={{ opacity: 0, x: -8 }}
                                  animate={{ opacity: 1, x: 0 }}
                                  exit={{ opacity: 0, x: 8 }}
                                  className="bg-[#faf8f2] dark:bg-obsidian-850 p-3.5 sm:p-4 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 group relative"
                                >
                                  <button
                                    type="button"
                                    onClick={() => removeVerse(v.id)}
                                    className="w-7 h-7 bg-[#fee2e2] text-[#b91c1c] border-[0.5px] border-[#fecaca] rounded-[8px] flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-all active:scale-95 absolute top-2.5 left-2.5"
                                    title="حذف الآية"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>

                                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_180px_90px] gap-3">
                                    <div>
                                      <label className="block text-[10px] font-bold text-[#78716c] dark:text-regalGold-200/70 mb-1">نص الآية</label>
                                      <textarea
                                        value={v.text}
                                        onChange={(e) => handleVerseChange(idx, 'text', e.target.value)}
                                        className="w-full h-20 px-3 py-2 rounded-[10px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 outline-none focus:border-[#065f46] transition-colors quran-text text-sm text-[#1c1917] dark:text-regalGold-100"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-bold text-[#78716c] dark:text-regalGold-200/70 mb-1">اسم السورة</label>
                                      <input
                                        type="text"
                                        value={v.surah}
                                        onChange={(e) => handleVerseChange(idx, 'surah', e.target.value)}
                                        className="w-full px-3 py-2 rounded-[10px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 outline-none focus:border-[#065f46] transition-colors font-bold text-xs text-[#1c1917] dark:text-regalGold-100"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-bold text-[#78716c] dark:text-regalGold-200/70 mb-1">الرقم</label>
                                      <input
                                        type="number"
                                        value={v.number}
                                        onChange={(e) => handleVerseChange(idx, 'number', parseInt(e.target.value) || 0)}
                                        onFocus={(e) => e.target.select()}
                                        className="w-full px-3 py-2 rounded-[10px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 outline-none focus:border-[#065f46] transition-colors font-black text-xs tabular-nums text-[#1c1917] dark:text-regalGold-100"
                                      />
                                    </div>
                                  </div>
                                </motion.div>
                              ))}
                            </AnimatePresence>

                            {verses.length === 0 && (
                              <div className="py-8 text-center bg-[#faf8f2] dark:bg-obsidian-850 border border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[14px]">
                                <AlertCircle className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
                                <p className="text-[#78716c] dark:text-regalGold-200/70 font-bold text-xs">لم يتم إضافة أي آيات بعد</p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* COMPLETION FORM */}
                    {type === 'COMPLETION' && (
                      <div className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 sm:p-5 rounded-[16px] space-y-5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h4 className="text-xs font-black text-[#065f46] dark:text-holyEmerald-300 flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>نموذج تكملة الآية</span>
                          </h4>
                          {quickSaveNotice && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-200 text-[11px] font-extrabold animate-in fade-in">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{quickSaveNotice}</span>
                            </span>
                          )}
                        </div>

                        {!editingId && !(verseList && selectedAyahMeta) && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
                                اختر سورة لعرض آياتها
                              </label>
                              {verseList && (
                                <button
                                  type="button"
                                  onClick={() => setVerseList(null)}
                                  className="text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300 px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-obsidian-900 cursor-pointer"
                                >
                                  البحث في كل القرآن
                                </button>
                              )}
                            </div>
                            <SurahPickerDropdown
                              value={verseList ? ALL_QURAN_SURAHS[verseList.surahId - 1].name : ''}
                              index={0}
                              onChange={(surah) => { resetForNextCompletion(); openVersesOf(surah); }}
                            />
                          </div>
                        )}

                        {choosingVerse && verseList && (
                          <CompletionVersePicker
                            key={verseList.surahId}
                            surahId={verseList.surahId}
                            challenges={challenges}
                            at={verseList.at}
                            onPick={pickVerse}
                          />
                        )}

                        {verseList && selectedAyahMeta && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                              سورة {selectedAyahMeta.surah}، الآية {selectedAyahMeta.verseNumber}، الجزء {JUZ_NAMES_AR[selectedAyahMeta.juz]}
                            </p>
                            <button
                              type="button"
                              onClick={() => backToVerses(selectedAyahMeta.verseNumber)}
                              disabled={isSavingChallenge}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#065f46] dark:text-holyEmerald-300 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span>آيات السورة</span>
                            </button>
                          </div>
                        )}

                        {!choosingVerse && <>
                        {/* Search Ayah Tool */}
                        <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
                          <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
                            {verseList ? 'البحث في هذه السورة (ابحث بأي كلمة أو جزء من الآية)' : 'البحث السريع في القرآن (ابحث بأي كلمة أو جزء من الآية)'}
                          </label>
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#a8a29e]" />
                              <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSearchCompletionAyahs();
                                  }
                                }}
                                placeholder="ابحث بأي كلمة في الآية (مثال: إن الله غفور، قل هو الله)..."
                                className="w-full pl-9 pr-10 py-2.5 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] focus:bg-white dark:focus:bg-obsidian-900 outline-none font-bold text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors"
                              />
                              {searchQuery && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSearchQuery('');
                                    setSuggestions([]);
                                    setCompletionSearchAttempted(false);
                                  }}
                                  aria-label="مسح البحث"
                                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#a8a29e] hover:text-[#1c1917] p-1"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={handleSearchCompletionAyahs}
                              disabled={!searchQuery.trim() || isSearching}
                              className="px-4 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] font-bold text-xs transition-all disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                            >
                              {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                              <span>بحث</span>
                            </button>
                          </div>

                          {suggestions.length > 0 && type === 'COMPLETION' && (
                            <div className="pt-3 border-t border-[#efeae0] dark:border-regalGold-500/15">
                              <h5 className="text-[11px] font-extrabold text-[#065f46] dark:text-holyEmerald-300 mb-2">
                                نتائج البحث ({suggestions.length}) - اضغط لاختيار الآية وتقسيمها تلقائياً
                              </h5>
                              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                                {suggestions.map((s, idx) => (
                                  <button
                                    type="button"
                                    key={idx}
                                    onClick={() => handleSelectCompletionSuggestion(s)}
                                    className="px-3 py-2 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 rounded-[10px] text-xs font-bold hover:border-[#065f46] hover:bg-[#d1fae5]/30 transition-colors quran-text text-right max-w-full"
                                  >
                                    <div>{s.text}</div>
                                    {s.occurrences[0] && (
                                      <div className="text-[10px] font-sans text-[#78716c] dark:text-regalGold-200/70 mt-0.5">
                                        {s.occurrences.slice(0, 2).map(o => `سورة ${o.surah} (${o.verseNumber})`).join(' • ')}
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {completionSearchAttempted && !isSearching && suggestions.length === 0 && searchQuery.trim() !== '' && type === 'COMPLETION' && (
                            <p className="text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 pt-2 border-t border-[#efeae0] dark:border-regalGold-500/15">
                              لا توجد آيات مطابقة لـ «{searchQuery.trim()}» في {verseList ? 'هذه السورة' : 'المصحف الشريف'}. جرّب كلمة أخرى أو بدون همزات/تشكيل.
                            </p>
                          )}
                        </div>

                        {/* Interactive Ayah Splitter */}
                        {splitterAyahText && (() => {
                          const splitterWords = splitterAyahText.trim().split(/\s+/).filter(Boolean);
                          if (splitterWords.length < 2) return null;
                          const recommendedCuts = getRecommendedAyahSplitIndices(splitterAyahText);
                          return (
                            <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[14px] border border-[#065f46]/25 dark:border-holyEmerald-500/30 space-y-3 shadow-xs">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2">
                                  <span className="w-6 h-6 rounded-lg bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-300 flex items-center justify-center text-xs font-black">
                                    <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                                  </span>
                                  <div>
                                    <h5 className="text-xs font-black text-[#1c1917] dark:text-regalGold-100">
                                      أداة تقسيم الآية التفاعلية
                                    </h5>
                                    <p className="text-[10px] font-bold text-[#78716c] dark:text-regalGold-200/70">
                                      اضغط على الكلمة لتحديد نهاية البداية، أو حرّك المؤشر لاختيار موضع القطع
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSplitterAyahText('')}
                                  className="text-[11px] font-bold text-[#78716c] hover:text-[#1c1917] px-2 py-1 rounded-lg hover:bg-[#faf8f2]"
                                >
                                  إغلاق الأداة
                                </button>
                              </div>

                              {recommendedCuts.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] font-extrabold text-[#065f46] dark:text-holyEmerald-300">
                                    مواضع قطع مقترحة (اكتمال المعنى):
                                  </span>
                                  {recommendedCuts.map((cutIdx) => {
                                    const isActive = splitterCutIndex === cutIdx;
                                    const label = `بعد «${splitterWords[cutIdx - 1]}»`;
                                    return (
                                      <button
                                        key={cutIdx}
                                        type="button"
                                        onClick={() => applyAyahSplit(splitterAyahText, cutIdx)}
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold transition-colors cursor-pointer border ${
                                          isActive
                                            ? 'bg-[#064e3b] text-white border-[#064e3b] dark:bg-holyEmerald-600'
                                            : 'bg-[#d1fae5]/50 text-[#065f46] border-[#065f46]/25 hover:bg-[#d1fae5] dark:bg-holyEmerald-500/15 dark:hover:bg-holyEmerald-500/25 dark:text-holyEmerald-300'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-1.5 p-3 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 leading-loose">
                                {splitterWords.map((word, wIdx) => {
                                  const isInPrompt = wIdx < splitterCutIndex;
                                  const isCutBoundary = wIdx === splitterCutIndex - 1;
                                  const nextCut = Math.max(1, Math.min(splitterWords.length - 1, wIdx + 1));
                                  return (
                                    <React.Fragment key={wIdx}>
                                      <button
                                        type="button"
                                        onClick={() => applyAyahSplit(splitterAyahText, nextCut)}
                                        className={`px-2 py-1 rounded-[8px] text-sm font-bold quran-text transition-all cursor-pointer border ${
                                          isInPrompt
                                            ? 'bg-[#d1fae5]/75 border-[#065f46]/35 text-[#064e3b] dark:bg-holyEmerald-500/20 dark:border-holyEmerald-500/40 dark:text-holyEmerald-200'
                                            : 'bg-[#fef3c7]/85 border-[#d97706]/35 text-[#92400e] dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                                        }`}
                                        title={`قطع الآية بعد: ${word}`}
                                      >
                                        {word}
                                      </button>
                                      {isCutBoundary && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-[#064e3b] text-white text-[10px] font-black select-none">
                                          | القطع
                                        </span>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              </div>

                              <div className="space-y-1.5">
                                <input
                                  type="range"
                                  min={1}
                                  max={splitterWords.length - 1}
                                  value={splitterCutIndex}
                                  onChange={(e) => applyAyahSplit(splitterAyahText, Number(e.target.value))}
                                  aria-label="موضع قطع الآية"
                                  className="w-full accent-[#064e3b] cursor-pointer"
                                />
                                <div className="flex items-center justify-between text-[11px] font-bold">
                                  <span className="text-[#065f46] dark:text-holyEmerald-300">
                                    بداية الآية: {splitterCutIndex} كلمات
                                  </span>
                                  <span className="text-[#92400e] dark:text-amber-300">
                                    التكملة الصحيحة: {splitterWords.length - splitterCutIndex} كلمات
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">نص بداية الآية</label>
                          <textarea
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                            placeholder="نص الآية الذي سيظهر للمستخدم..."
                            className="w-full px-3.5 py-2.5 h-24 rounded-[12px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] outline-none font-bold text-sm text-[#1c1917] dark:text-regalGold-100 quran-text transition-colors"
                          />
                          {keywordAmbiguity.otherCount > 0 && (
                            <div className="flex items-start gap-2 px-3 py-2 rounded-[10px] bg-[#fffbeb] dark:bg-amber-500/10 border border-[#f59e0b]/35 text-[#92400e] dark:text-amber-200 text-[11px] font-bold leading-relaxed">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#d97706] dark:text-amber-400" />
                              <div>
                                <span>
                                  ملاحظة: هذه البداية مشتركة مع{' '}
                                  {keywordAmbiguity.otherCount === 1
                                    ? 'آية واحدة أخرى'
                                    : keywordAmbiguity.otherCount === 2
                                      ? 'آيتين أخريين'
                                      : keywordAmbiguity.otherCount <= 10
                                        ? `${keywordAmbiguity.otherCount} آيات أخرى`
                                        : `${keywordAmbiguity.otherCount} آية أخرى`}{' '}
                                  في المصحف؛ يُفضل تمديد بداية الآية كلمة أو كلمتين لتمييز الآية المقصودة.
                                </span>
                                {keywordAmbiguity.sampleSurahs.length > 0 && (
                                  <span className="block text-[10px] opacity-80 mt-0.5">
                                    (منها: {keywordAmbiguity.sampleSurahs.join(' • ')})
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Difficulty Level Selector */}
                        <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
                          <label className="block text-xs font-black text-[#1c1917] dark:text-regalGold-100">
                            مستوى الصعوبة
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            {[
                              { id: 'easy', label: 'سهل', desc: 'آيات مشهورة وسهلة', activeClass: 'border-[#065f46] bg-[#d1fae5]/70 text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-200' },
                              { id: 'medium', label: 'متوسط', desc: 'متوسطة الصعوبة', activeClass: 'border-[#92400e] bg-[#fef3c7]/80 text-[#92400e] dark:bg-amber-500/20 dark:text-amber-200' },
                              { id: 'hard', label: 'صعب', desc: 'متشابهات دقيقة', activeClass: 'border-[#b91c1c] bg-[#fee2e2]/80 text-[#b91c1c] dark:bg-rose-500/20 dark:text-rose-200' }
                            ].map((diff) => {
                              const isSelected = level === diff.id || (!level && diff.id === 'medium');
                              return (
                                <button
                                  key={diff.id}
                                  type="button"
                                  onClick={() => setLevel(diff.id)}
                                  className={`p-2.5 rounded-[11px] border-[0.5px] transition-all flex flex-col items-center justify-center text-center gap-0.5 ${
                                    isSelected
                                      ? diff.activeClass
                                      : 'border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] dark:text-regalGold-200/70 hover:text-[#1c1917]'
                                  }`}
                                >
                                  <span className="font-black text-xs">{diff.label}</span>
                                  <span className="text-[10px] font-bold opacity-80 hidden sm:block">{diff.desc}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Category / Juz + Surah Picker (Optional) */}
                        {!(verseList && selectedAyahMeta) && <CompletionSurahJuzPicker
                          value={category}
                          onChange={(newCat) => {
                            setCategory(newCat);
                            const parsed = parseCompletionSurahAndJuz(newCat);
                            setCompletionSurah(parsed.surah || '');
                            setCompletionJuz(parsed.juz);
                          }}
                        />}

                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
                              خيارات التكملة (حدد الإجابة الصحيحة)
                            </label>
                            <button
                              type="button"
                              onClick={handleGenerateDistractors}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#fef3c7] hover:bg-[#fde68a]/80 text-[#92400e] border-[0.5px] border-[#fde68a] dark:bg-regalGold-500/20 dark:text-regalGold-200 dark:border-regalGold-500/30 font-extrabold text-[11px] transition-all active:scale-95 cursor-pointer"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>توليد خيارات خاطئة تلقائياً</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {[0, 1, 2, 3].map((index) => {
                              const rawOpt: any = options[index];
                              const optValue = typeof rawOpt === 'object' && rawOpt !== null ? String(rawOpt.text ?? '') : String(rawOpt ?? '');
                              const isCorrectSlot = correctIndex === index || (optValue === correctText && correctText !== '');
                              const srcMeta = !isCorrectSlot ? optionSources[index] : undefined;
                              const badgeClass =
                                srcMeta?.source === 'mutashabihat'
                                  ? 'bg-[#d1fae5]/80 text-[#065f46] border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300'
                                  : srcMeta?.source === 'quran_template'
                                    ? 'bg-[#dbeafe]/80 text-[#1e3a8a] border-[#bfdbfe] dark:bg-sky-500/15 dark:text-sky-300'
                                    : 'bg-[#fef3c7]/80 text-[#92400e] border-[#fde68a] dark:bg-amber-500/15 dark:text-amber-300';
                              return (
                                <div key={index} className="space-y-1">
                                  <div className="relative group">
                                    <input
                                      type="text"
                                      value={optValue}
                                      onChange={(e) => {
                                        const newVal = e.target.value;
                                        const oldVal = optValue;
                                        const newOptions = [0, 1, 2, 3].map((i) => {
                                          const item: any = options[i];
                                          return typeof item === 'string' ? item : String(item?.text ?? '');
                                        });
                                        newOptions[index] = newVal;
                                        setOptions(newOptions);
                                        setOptionSources((prev) => {
                                          if (!prev[index]) return prev;
                                          const next = { ...prev };
                                          delete next[index];
                                          return next;
                                        });

                                        if (correctIndex === index || (correctText === oldVal && oldVal !== '')) {
                                          setCorrectText(newVal);
                                        }
                                      }}
                                      placeholder={`الخيار ${index + 1}`}
                                      className={`w-full pl-11 pr-3.5 py-2.5 rounded-[12px] bg-white dark:bg-obsidian-900 border-[0.5px] outline-none font-bold text-sm quran-text transition-colors text-[#1c1917] dark:text-regalGold-100 ${
                                        isCorrectSlot
                                          ? 'border-[#065f46] bg-[#d1fae5]/25 dark:border-holyEmerald-400'
                                          : 'border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46]'
                                      }`}
                                    />
                                    <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center">
                                      <input
                                        type="radio"
                                        name="correctOption"
                                        checked={correctIndex === index}
                                        onChange={() => {
                                          setCorrectIndex(index);
                                          setCorrectText(optValue);
                                          setOptionSources((prev) => {
                                            if (!prev[index]) return prev;
                                            const next = { ...prev };
                                            delete next[index];
                                            return next;
                                          });
                                        }}
                                        className="w-4 h-4 cursor-pointer accent-[#064e3b]"
                                        title="تحديد كإجابة صحيحة"
                                      />
                                    </div>
                                  </div>
                                  {isCorrectSlot && optValue.trim() !== '' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#d1fae5]/70 text-[#065f46] border border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300">
                                      الإجابة الصحيحة
                                    </span>
                                  )}
                                  {srcMeta && (
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border max-w-full truncate ${badgeClass}`}
                                      title={srcMeta.detail || srcMeta.sourceLabel}
                                    >
                                      <span>{srcMeta.sourceLabel}</span>
                                      {srcMeta.detail && <span className="opacity-75 truncate">• {srcMeta.detail}</span>}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        </>}
                      </div>
                    )}

                    {/* SURAH FORM */}
                    {type === 'SURAH' && (
                      <div className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 sm:p-5 rounded-[16px] space-y-5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-black text-[#065f46] dark:text-holyEmerald-300 flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>نموذج إضافة تحدي اسم السورة</span>
                          </h4>
                          {category && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 bg-[#d1fae5] text-[#065f46] rounded-full">
                              {category}
                            </span>
                          )}
                        </div>

                        {/* Difficulty Level Selector - ONLY Difficulty at the top */}
                        <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
                          <label className="block text-xs font-black text-[#1c1917] dark:text-regalGold-100">
                            مستوى الصعوبة
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            {[
                              { id: 'easy', label: 'سهل', desc: 'آيات مشهورة وواضحة', activeClass: 'border-[#065f46] bg-[#d1fae5]/70 text-[#065f46] dark:bg-holyEmerald-500/20 dark:text-holyEmerald-200' },
                              { id: 'medium', label: 'متوسط', desc: 'متوسطة التعرف', activeClass: 'border-[#92400e] bg-[#fef3c7]/80 text-[#92400e] dark:bg-amber-500/20 dark:text-amber-200' },
                              { id: 'hard', label: 'صعب', desc: 'متشابهات متقاربة ودقيقة', activeClass: 'border-[#b91c1c] bg-[#fee2e2]/80 text-[#b91c1c] dark:bg-rose-500/20 dark:text-rose-200' }
                            ].map((diff) => {
                              const isSelected = level === diff.id || (!level && diff.id === 'medium') || (level === diff.label);
                              return (
                                <button
                                  key={diff.id}
                                  type="button"
                                  onClick={() => setLevel(diff.id)}
                                  className={`p-2.5 rounded-[11px] border-[0.5px] transition-all flex flex-col items-center justify-center text-center gap-0.5 ${
                                    isSelected
                                      ? diff.activeClass
                                      : 'border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] dark:text-regalGold-200/70 hover:text-[#1c1917]'
                                  }`}
                                >
                                  <span className="font-black text-xs">{diff.label}</span>
                                  <span className="text-[10px] font-bold opacity-80 hidden sm:block">{diff.desc}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Verse Text Area */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
                            نص الآية الكريمة
                          </label>
                          <textarea
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                            placeholder="اكتب نص الآية الكريمة هنا كاملة..."
                            className="w-full px-3.5 py-2.5 h-24 rounded-[12px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46] outline-none font-bold text-sm text-[#1c1917] dark:text-regalGold-100 quran-text transition-colors leading-relaxed"
                          />
                        </div>

                        {/* Surah Selection (Dropdown instead of text input) */}
                        <div className="space-y-3 pt-1">
                          <div className="flex items-center justify-between">
                            <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
                              أسماء السور الصحيحة (اختر من القائمة)
                            </label>
                            <button
                              type="button"
                              onClick={() => setCorrectSurahs([...correctSurahs, ''])}
                              className="flex items-center gap-1.5 text-xs font-extrabold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/60 hover:bg-[#d1fae5] dark:bg-holyEmerald-500/15 dark:hover:bg-holyEmerald-500/25 px-3 py-1.5 rounded-[10px] transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة سورة أخرى</span>
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            {correctSurahs.map((surah, index) => (
                              <div key={index} className="bg-white dark:bg-obsidian-900 p-3.5 rounded-[14px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-[#78716c] dark:text-regalGold-200/70 flex items-center gap-1.5">
                                    <span className="w-5 h-5 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#1c1917] dark:text-regalGold-100 flex items-center justify-center text-[10px] font-black">
                                      {index + 1}
                                    </span>
                                    <span>اسم السورة الصحيحة {index + 1}:</span>
                                  </span>
                                  {correctSurahs.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => setCorrectSurahs(correctSurahs.filter((_, i) => i !== index))}
                                      className="p-1.5 text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2] rounded-[8px] transition-colors"
                                      title="حذف هذا الخيار"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>

                                <SurahPickerDropdown
                                  value={surah}
                                  index={index}
                                  onChange={(chosenName) => {
                                    const newSurahs = [...correctSurahs];
                                    newSurahs[index] = chosenName;
                                    setCorrectSurahs(newSurahs);
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="px-4 sm:px-6 py-4 bg-[#faf8f2] dark:bg-obsidian-850 border-t border-[#efeae0] dark:border-regalGold-500/15 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={resetForm}
                      disabled={isSavingChallenge}
                      className="px-5 py-2.5 rounded-[12px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200/80 font-bold text-xs hover:text-[#1c1917] transition-colors disabled:opacity-40"
                    >
                      إلغاء التعديلات
                    </button>
                    {type === 'COMPLETION' && !verseList && (
                      <button
                        type="button"
                        onClick={() => handleSave(true)}
                        disabled={isSavingChallenge}
                        className="flex items-center justify-center gap-2 px-5 py-2.5 bg-[#fef3c7] hover:bg-[#fde68a]/90 text-[#92400e] border-[0.5px] border-[#fde68a] dark:bg-regalGold-500/20 dark:text-regalGold-200 dark:border-regalGold-500/30 rounded-[12px] font-bold text-xs transition-all active:scale-95 disabled:opacity-50"
                      >
                        {isSavingChallenge ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        <span>حفظ وإضافة سؤال آخر</span>
                      </button>
                    )}
                    {!choosingVerse && <button
                      type="button"
                      onClick={() => handleSave(false)}
                      disabled={isSavingChallenge}
                      className="flex items-center justify-center gap-2 px-6 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] font-bold text-xs transition-all active:scale-95 disabled:opacity-50"
                    >
                      {isSavingChallenge ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      <span>{verseList ? 'حفظ والعودة إلى الآيات' : 'حفظ التحدي بالكامل'}</span>
                    </button>}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {loading ? (
                <div className="col-span-full py-16 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
                  <Loader2 className="w-8 h-8 animate-spin text-[#064e3b] dark:text-holyEmerald-400 mx-auto mb-3" />
                  <p className="text-[#78716c] dark:text-regalGold-200/70 font-bold text-xs">جاري تحميل البيانات...</p>
                </div>
              ) : challenges.filter(c => ((c.type === 'AUDIO' || !c.type) ? 'STANDARD' : c.type) === activeTab).map(c => (
                <motion.div
                  key={c.id}
                  data-challenge-card={c.id}
                  layout
                  className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:border-[#064e3b]/40 transition-colors flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="bg-[#faf8f2] dark:bg-obsidian-850 px-2 py-0.5 rounded-[7px] text-[#78716c] dark:text-regalGold-200/70 text-[10px] font-bold border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 tabular-nums">
                          #{c.id}
                        </span>
                        {activeTab === 'STANDARD' && (
                          <span className="px-2 py-0.5 bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300 rounded-[7px] font-bold text-[10px]">{levelLabel(c)}</span>
                        )}
                        {activeTab === 'STANDARD' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 font-bold text-[10px]">
                            <List className="w-3 h-3" />
                            <span>{c.verses.length} آيات</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {allows('questions', 'edit') && <button
                          type="button"
                          onClick={() => startEdit(c)}
                          disabled={isDeletingChallenge !== null}
                          className="w-7 h-7 rounded-[8px] bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] hover:text-[#064e3b] hover:bg-[#d1fae5]/60 flex items-center justify-center transition-colors disabled:opacity-30"
                          title="تعديل"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>}
                        {allows('questions', 'delete') && <button
                          type="button"
                          onClick={() => handleDelete(c.id)}
                          disabled={isDeletingChallenge !== null}
                          className="w-7 h-7 rounded-[8px] bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2] flex items-center justify-center transition-colors disabled:opacity-30"
                          title="حذف"
                        >
                          {isDeletingChallenge === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                        </button>}
                      </div>
                    </div>

                    <h3 className="text-sm sm:text-[15px] font-black text-[#1c1917] dark:text-regalGold-100 quran-text leading-relaxed line-clamp-2 min-h-[2.6rem]">
                      {c.keyword}
                    </h3>

                    {activeTab === 'SURAH' && (
                      <div className="space-y-1.5 mt-2.5 pt-2.5 border-t border-[#efeae0] dark:border-regalGold-500/15 text-[11px]">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-[#78716c] font-bold text-[10px]">السورة:</span>
                          {(() => {
                            let list: string[] = [];
                            try {
                              if (c.correctText?.startsWith('[')) {
                                list = JSON.parse(c.correctText);
                              } else if (c.correctText) {
                                list = [c.correctText];
                              }
                            } catch {
                              list = [c.correctText || ''];
                            }
                            return list.filter(Boolean).map((s, i) => (
                              <span key={i} className="px-2 py-0.5 bg-[#dbeafe] text-[#1e3a8a] dark:bg-blue-500/15 dark:text-blue-200 rounded-[6px] font-bold text-[10px]">
                                {s.startsWith('سورة') ? s : `سورة ${s}`}
                              </span>
                            ));
                          })()}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {c.category && (
                            <span className="px-2 py-0.5 bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 rounded-[6px] font-bold text-[10px]">
                              {c.category}
                            </span>
                          )}
                          <span className="px-2 py-0.5 bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300 rounded-[6px] font-bold text-[10px]">
                            {levelLabel(c)}
                          </span>
                        </div>
                      </div>
                    )}

                    {activeTab === 'COMPLETION' && (
                      <div className="space-y-1.5 mt-2.5 pt-2.5 border-t border-[#efeae0] dark:border-regalGold-500/15 text-[11px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(c.category || c.surah || (Array.isArray(c.verses) && c.verses[0]?.surah)) && (
                            <span className="px-2 py-0.5 bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 rounded-[6px] font-bold text-[10px]">
                              {c.category || (c.surah
                                ? `سورة ${c.surah}${c.juz ? ` - الجزء ${JUZ_NAMES_AR[c.juz] || c.juz}` : ''}`
                                : `سورة ${c.verses[0].surah}${c.verses[0].juz ? ` - الجزء ${JUZ_NAMES_AR[c.verses[0].juz] || c.verses[0].juz}` : ''}`)}
                            </span>
                          )}
                          <span className="px-2 py-0.5 bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300 rounded-[6px] font-bold text-[10px]">
                            {levelLabel(c)}
                          </span>
                        </div>

                        {(() => {
                          let answer = c.correctText;
                          if (!answer && Array.isArray(c.options)) {
                            const corr = c.options.find((o: any) => typeof o === 'object' && o.isCorrect);
                            if (corr) answer = corr.text;
                          }
                          return answer ? (
                            <div className="flex items-center gap-1 text-[#1c1917] dark:text-regalGold-100 font-bold text-[11px] flex-wrap">
                              <span className="text-[#78716c] font-bold text-[10px]">التكملة:</span>
                              <span className="px-2 py-0.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#065f46] dark:text-holyEmerald-300 rounded-[6px] font-bold quran-text truncate max-w-full">
                                {answer}
                              </span>
                            </div>
                          ) : null;
                        })()}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#efeae0] dark:border-regalGold-500/15">
                    <span className="text-[10px] font-bold text-[#a8a29e]">
                      {activeTab === 'STANDARD' ? 'تحدي المتشابهات' : activeTab === 'COMPLETION' ? 'تكملة الآية' : 'اسم السورة'}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(c)}
                      className="text-[11px] font-extrabold text-[#064e3b] dark:text-holyEmerald-300 hover:underline flex items-center gap-1"
                    >
                      <span>عرض / تعديل</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              ))}

              {!loading && challenges.filter(c => ((c.type === 'AUDIO' || !c.type) ? 'STANDARD' : c.type) === activeTab).length === 0 && (
                <div className="col-span-full py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
                  <BookOpen className="w-10 h-10 text-[#a8a29e] mx-auto mb-2.5" />
                  <p className="text-[#1c1917] dark:text-regalGold-100 font-black text-sm">لا توجد أسئلة أو تحديات في هذا القسم حالياً</p>
                  <p className="text-[#78716c] dark:text-regalGold-200/70 font-medium text-xs mt-1">كافة البيانات والأسئلة محفوظة بأمان في قاعدة البيانات، ويمكنك الضغط على زر الإضافة لإضافة المزيد.</p>
                </div>
              )}
            </div>
            </>
            )}
          </>
        ) : canSeeAdminsTab ? (
          <div className="space-y-5">
            {/* Admins Header with Action Buttons */}
            <div className="bg-white dark:bg-obsidian-900 p-4 sm:p-5 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-[#1c1917] dark:text-regalGold-100">إدارة المشرفين والصلاحيات</h3>
                  <p className="text-xs text-[#78716c] dark:text-regalGold-200/70 font-medium mt-0.5">
                    التحكم في حسابات المشرفين وصلاحياتهم
                  </p>
                </div>
              </div>
            </div>

            {/* Admin rights granted to player accounts (founder, or co-founder with canAddAdmins: ADMINs, and co-founders with the founder's tick) */}
            {canSeeAdminsTab && <AdminPermissionsPanel token={token} isFounder={isCurrentUserFounder} granter={{ role: adminRole || 'ADMIN', canManageUsers: activeCanManageUsers, permissions: activePermissions }} />}

          </div>
        ) : (
          <div className="py-16 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border border-dashed border-[#e7e0cc] dark:border-regalGold-500/20 p-6">
            <Shield className="w-10 h-10 text-[#a8a29e] mx-auto mb-2.5" />
            <p className="text-[#1c1917] dark:text-regalGold-100 font-black text-sm">ليس لديك صلاحية للوصول إلى إدارة المشرفين</p>
          </div>
        )}
      </main>
      </div>

      {/* Edit User Modal */}
      <AnimatePresence>
        {editingUser && (
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer overflow-y-auto"
            onClick={() => setEditingUser(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-obsidian-900 rounded-[20px] p-5 sm:p-6 max-w-md w-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-xl cursor-default max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-5 pb-3.5 border-b border-[#efeae0] dark:border-regalGold-500/15">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-[12px] bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                    <Edit2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-black text-[#1c1917] dark:text-regalGold-100 text-base">تعديل بيانات المستخدم</h4>
                    <p className="text-[11px] text-[#78716c] dark:text-regalGold-200/70 font-medium">تعديل الاسم، المعرف، النقاط والكؤوس</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="w-8 h-8 rounded-[10px] text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEditUser} className="space-y-3.5 [&_input:disabled]:opacity-50 [&_input:disabled]:cursor-not-allowed">
                {['name', 'username', 'points', 'cups'].some((item) => !allows('users', item)) && (
                  <p className="text-[11px] font-bold text-[#92400e] dark:text-regalGold-300">الخانات الباهتة غير متاحة في صلاحياتك</p>
                )}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">الاسم الكامل / المستعار</label>
                  <input
                    type="text"
                    value={editUserName}
                      disabled={!allows('users', 'name')}
                    onChange={(e) => setEditUserName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-bold text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">اسم المستخدم (@username)</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={editUserUsername}
                      disabled={!allows('users', 'username')}
                      onChange={(e) => setEditUserUsername(e.target.value)}
                      dir="ltr"
                      className="w-full px-3.5 py-2.5 pl-8 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-bold font-mono text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors text-left"
                      required
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a8a29e] font-mono text-xs">@</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1 flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      <span>النقاط</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editUserPoints}
                      disabled={!allows('users', 'points')}
                      onChange={(e) => setEditUserPoints(Number(e.target.value))}
                      onFocus={(e) => {
                        e.target.select();
                        if (e.target.value === '0') {
                          setEditUserPoints('' as any);
                        }
                      }}
                      onBlur={(e) => {
                        if (e.target.value === '') {
                          setEditUserPoints(0);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-black text-sm tabular-nums text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1 flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5 text-amber-500" />
                      <span>الكؤوس</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editUserCups}
                      disabled={!allows('users', 'cups')}
                      onChange={(e) => setEditUserCups(Number(e.target.value))}
                      onFocus={(e) => {
                        e.target.select();
                        if (e.target.value === '0') {
                          setEditUserCups('' as any);
                        }
                      }}
                      onBlur={(e) => {
                        if (e.target.value === '') {
                          setEditUserCups(0);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-black text-sm tabular-nums text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                      required
                    />
                  </div>
                </div>

                <div className="flex gap-2.5 pt-3">
                  <button
                    type="submit"
                    disabled={isSavingUser}
                    className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] font-bold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isSavingUser ? <Loader2 className="w-4 h-4 animate-spin" /> : 'حفظ التغييرات'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200/80 rounded-[12px] font-bold text-xs hover:text-[#1c1917] transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </form>

              <PlayerStreakAdmin key={editingUser.id} token={token} player={editingUser} allowed={allows('users', 'streak')} />
              {canSeeReportsTab && allows('reports', 'handle') && <PlayerChatStop key={`stop-${editingUser.id}`} token={token} player={editingUser} />}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Reset Password Modal */}
      <AnimatePresence>
        {resetPasswordUser && (
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer overflow-y-auto"
            onClick={() => setResetPasswordUser(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-obsidian-900 rounded-[20px] p-5 sm:p-6 max-w-md w-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-xl cursor-default max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-5 pb-3.5 border-b border-[#efeae0] dark:border-regalGold-500/15">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[12px] bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-black text-[#1c1917] dark:text-regalGold-100 text-base">إعادة تعيين كلمة المرور</h4>
                    <p className="text-[11px] text-[#78716c] dark:text-regalGold-200/70 font-medium truncate">
                      للمستخدم: {resetPasswordUser.name} (@{resetPasswordUser.username?.replace(/^@+/, '')})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setResetPasswordUser(null)}
                  className="w-8 h-8 rounded-[10px] text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleResetUserPassword} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">كلمة المرور الجديدة</label>
                  <div className="relative">
                    <input
                      type={showPasswordText ? "text" : "password"}
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="أدخل كلمة المرور الجديدة"
                      className="w-full px-3.5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-bold text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46] focus:bg-white transition-colors pl-11"
                      required
                      minLength={4}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasswordText(p => !p)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#78716c] hover:text-[#1c1917] rounded-[8px]"
                    >
                      {showPasswordText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex gap-2.5 pt-3">
                  <button
                    type="submit"
                    disabled={isResettingPassword || !newUserPassword.trim()}
                    className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] font-bold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isResettingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : 'تحديث كلمة المرور'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetPasswordUser(null)}
                    className="px-5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200/80 rounded-[12px] font-bold text-xs hover:text-[#1c1917] transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={modalConfig.isOpen}
        onClose={() => setModalConfig({ ...modalConfig, isOpen: false })}
        onConfirm={modalConfig.onConfirm}
        title={modalConfig.title}
        message={modalConfig.message}
        isAlert={modalConfig.isAlert}
      />
    </div>
  );
}
