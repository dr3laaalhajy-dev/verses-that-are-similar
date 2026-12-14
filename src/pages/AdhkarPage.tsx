import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Sparkles, Settings, RotateCcw, X, Sun, Moon,
  Compass, Home, Plane, BookOpen, CheckCircle, ArrowRight,
  Shield, Heart, CloudRain, Utensils, ChevronLeft, Search
} from 'lucide-react';
import { adhkarData, resolveAdhkarCategoryId } from '../services/AdhkarRepository';
import { normalizeArabicWords } from '../utils/normalizeArabic';

export interface AdhkarPageProps {
  adhkarSearchQuery: string;
  setAdhkarSearchQuery: (query: string) => void;
  selectedAdhkarCategoryId: string | null;
  setSelectedAdhkarCategoryId: (id: string | null) => void;
  adhkarProgress: Record<string, number>;
  setAdhkarProgress: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  setIsSettingsOpen: (isOpen: boolean) => void;
  handleBackToHome: () => void;
}

const toArabicIndic = (num: number | string): string => {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => digits[Number(d)] ?? d);
};

/** Authentic Crescent & Tasbih emblem for the Adhkar header corner (adapts to light & dark themes). */
const AdhkarHeaderEmblem: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <div
    aria-hidden="true"
    className={`${className} rounded-[14px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/15 dark:border-holyEmerald-400/25 text-[#064e3b] dark:text-holyEmerald-400 flex items-center justify-center shrink-0`}
  >
    <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8">
      {/* Tasbih prayer beads loop */}
      <circle cx="24" cy="8.5" r="1.75" fill="currentColor" opacity="0.85" />
      <circle cx="30" cy="9.8" r="1.75" fill="currentColor" opacity="0.85" />
      <circle cx="35" cy="13.5" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="37.8" cy="18.8" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="38" cy="24.5" r="1.75" fill="currentColor" opacity="0.65" />
      <circle cx="35.5" cy="29.8" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="30.5" cy="33.5" r="1.75" fill="currentColor" opacity="0.85" />
      <circle cx="18" cy="9.8" r="1.75" fill="currentColor" opacity="0.85" />
      <circle cx="13" cy="13.5" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="10.2" cy="18.8" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="10" cy="24.5" r="1.75" fill="currentColor" opacity="0.65" />
      <circle cx="12.5" cy="29.8" r="1.75" fill="currentColor" opacity="0.75" />
      <circle cx="17.5" cy="33.5" r="1.75" fill="currentColor" opacity="0.85" />

      {/* Crescent Moon */}
      <path
        d="M27.2 15.8C23.8 15.8 21 18.6 21 22C21 25.4 23.8 28.2 27.2 28.2C28.3 28.2 29.3 27.9 30.2 27.4C28.6 29.4 26.1 30.6 23.3 30.6C18.7 30.6 15 26.9 15 22.3C15 17.7 18.7 14 23.3 14C24.8 14 26.1 14.4 27.2 15.8Z"
        fill="currentColor"
      />
      {/* Warm Gold Star */}
      <path
        d="M29.2 17.5L29.9 19.3L31.7 20L29.9 20.7L29.2 22.5L28.5 20.7L26.7 20L28.5 19.3L29.2 17.5Z"
        fill="#d4af37"
      />

      {/* Imam bead & tassel */}
      <circle cx="24" cy="34.8" r="2.3" fill="#d4af37" />
      <path
        d="M22.7 36.8H25.3L24.7 40.2H23.3L22.7 36.8Z"
        fill="currentColor"
      />
      <path
        d="M24 40.2V43.2M22.5 40.8L21.5 43M25.5 40.8L26.5 43"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  </div>
);

interface AdhkarTab {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADHKAR_TABS: AdhkarTab[] = [
  { id: 'all', label: 'جميع الأذكار', icon: Sparkles },
  { id: 'daily', label: 'أذكار اليوم', icon: Sun },
  { id: 'prayer', label: 'الصلاة والمساجد', icon: Compass },
  { id: 'protection', label: 'التحصين والأدعية', icon: Shield },
  { id: 'home', label: 'المنزل واليوميات', icon: Home },
  { id: 'travel', label: 'السفر والتنقل', icon: Plane },
  { id: 'occasions', label: 'المناسبات والأحوال', icon: Moon }
];

function categoryMatchesTab(cat?: { id?: string; title?: string } | null, tabId = 'all'): boolean {
  if (tabId === 'all') return true;
  if (!cat) return false;
  const t = (cat.title || '').toLowerCase();
  const id = (cat.id || '').toLowerCase();

  switch (tabId) {
    case 'daily':
      return (
        id === 'morning' || id === 'evening' || id === 'hisn_2' || id === 'hisn_3' || id === 'hisn_27' ||
        t.includes('صباح') || t.includes('مساء') || t.includes('نوم') || t.includes('استيقاظ') || t.includes('اليوم')
      );
    case 'prayer':
      return (
        t.includes('صلاة') || t.includes('مسجد') || t.includes('آذان') || t.includes('اذان') ||
        t.includes('تشهد') || t.includes('ركوع') || t.includes('سجود') || t.includes('وتر') ||
        t.includes('استخارة') || t.includes('سلام') || t.includes('استفتاح') || id === 'hisn_27'
      );
    case 'protection':
      return (
        t.includes('كرب') || t.includes('هم') || t.includes('حزن') || t.includes('شيطان') ||
        t.includes('وسوس') || t.includes('يعصم') || t.includes('يعوذ') || t.includes('دين') ||
        t.includes('خوف') || t.includes('مبتلى') || t.includes('غضب') || t.includes('فزع') ||
        t.includes('عدو') || t.includes('كيد') || t.includes('شرك') || t.includes('طيرة')
      );
    case 'home':
      return (
        t.includes('منزل') || t.includes('خلاء') || t.includes('وضوء') || t.includes('ثوب') ||
        t.includes('طعام') || t.includes('مجلس') || t.includes('عطاس') || t.includes('زوج') ||
        t.includes('أكل') || t.includes('ضيف')
      );
    case 'travel':
      return (
        t.includes('سفر') || t.includes('ركوب') || t.includes('سوق') || t.includes('قرية') ||
        t.includes('بلدة') || t.includes('مسافر') || t.includes('مركوب') || t.includes('رجوع')
      );
    case 'occasions':
      return (
        t.includes('مطر') || t.includes('ريح') || t.includes('رعد') || t.includes('هلال') ||
        t.includes('صائم') || t.includes('إفطار') || t.includes('مريض') || t.includes('عيادة') ||
        t.includes('مصيبة') || t.includes('ميت') || t.includes('قبر') || t.includes('جنازة') ||
        t.includes('حج') || t.includes('عمرة') || t.includes('عرف') || t.includes('صفا') ||
        t.includes('مولود') || t.includes('استسقاء') || t.includes('ذبح') || t.includes('توبة')
      );
    default:
      return true;
  }
}

interface CategoryMeta {
  iconBg: string;
  iconNode: React.ReactNode;
}

const ICON_SIZE = 'w-[18px] h-[18px]';

/** Maps category topics to Settings-aligned pastel RowIcon colors. */
function getCategoryMeta(cat?: { id?: string; title?: string; icon?: string } | null): CategoryMeta {
  if (!cat) {
    return {
      iconBg: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300',
      iconNode: <BookOpen className={ICON_SIZE} />
    };
  }
  const id = (cat.id || '').toLowerCase();
  const t = (cat.title || '').toLowerCase();

  if (id === 'morning' || t.includes('الصباح')) {
    return {
      iconBg: 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-400',
      iconNode: <Sun className={ICON_SIZE} />
    };
  }

  if (id === 'evening' || t.includes('المساء')) {
    return {
      iconBg: 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-500/15 dark:text-sky-300',
      iconNode: <Moon className={ICON_SIZE} />
    };
  }

  if (id === 'hisn_27' || (t.includes('بعد السلام') && t.includes('صلاة'))) {
    return {
      iconBg: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
      iconNode: <Compass className={ICON_SIZE} />
    };
  }

  if (id === 'hisn_2' || t.includes('نوم')) {
    return {
      iconBg: 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-indigo-500/15 dark:text-indigo-300',
      iconNode: <Moon className={ICON_SIZE} />
    };
  }

  if (t.includes('صلاة') || t.includes('مسجد') || t.includes('آذان') || t.includes('تشهد')) {
    return {
      iconBg: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
      iconNode: <Compass className={ICON_SIZE} />
    };
  }

  if (t.includes('شيطان') || t.includes('كرب') || t.includes('هم') || t.includes('حزن') || t.includes('يعصم')) {
    return {
      iconBg: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-400',
      iconNode: <Shield className={ICON_SIZE} />
    };
  }

  if (t.includes('سفر') || t.includes('ركوب')) {
    return {
      iconBg: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
      iconNode: <Plane className={ICON_SIZE} />
    };
  }

  if (t.includes('منزل') || t.includes('خلاء') || t.includes('ثوب')) {
    return {
      iconBg: 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-500/15 dark:text-sky-300',
      iconNode: <Home className={ICON_SIZE} />
    };
  }

  if (t.includes('طعام') || t.includes('إفطار') || t.includes('أكل')) {
    return {
      iconBg: 'bg-[#ffedd5] text-[#9a3412] dark:bg-orange-500/15 dark:text-orange-300',
      iconNode: <Utensils className={ICON_SIZE} />
    };
  }

  if (t.includes('مطر') || t.includes('ريح') || t.includes('رعد')) {
    return {
      iconBg: 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-cyan-500/15 dark:text-cyan-300',
      iconNode: <CloudRain className={ICON_SIZE} />
    };
  }

  if (t.includes('سلام') || t.includes('أحبك') || t.includes('معروف')) {
    return {
      iconBg: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-pink-500/15 dark:text-pink-300',
      iconNode: <Heart className={ICON_SIZE} />
    };
  }

  return {
    iconBg: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300',
    iconNode: <BookOpen className={ICON_SIZE} />
  };
}

export const AdhkarPage: React.FC<AdhkarPageProps> = ({
  adhkarSearchQuery,
  setAdhkarSearchQuery,
  selectedAdhkarCategoryId,
  setSelectedAdhkarCategoryId,
  adhkarProgress,
  setAdhkarProgress,
  setIsSettingsOpen,
  handleBackToHome
}) => {
  const [activeTab, setActiveTab] = useState<string>('all');

  // Deep-link synchronization on mount only
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const pathname = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    let matchedType: string | null = null;

    if (pathname.startsWith('/library/adhkar/')) {
      const sub = (pathname || '').replace('/library/adhkar/', '').split('/')[0]?.split('?')[0]?.trim() || '';
      if (sub) matchedType = sub;
    } else if (pathname.startsWith('/adhkar/')) {
      const sub = (pathname || '').replace('/adhkar/', '').split('/')[0]?.split('?')[0]?.trim() || '';
      if (sub) matchedType = sub;
    }
    if (!matchedType) {
      matchedType = params.get('type') || params.get('category') || params.get('id');
    }

    if (matchedType) {
      const resolvedId = resolveAdhkarCategoryId(matchedType);
      if (resolvedId) {
        setSelectedAdhkarCategoryId(resolvedId);
      }
    }
  }, []);

  const activeCategory = selectedAdhkarCategoryId
    ? (adhkarData[selectedAdhkarCategoryId] || adhkarData[resolveAdhkarCategoryId(selectedAdhkarCategoryId)] || adhkarData['morning'])
    : null;

  const displayedCategories = useMemo(() => {
    const rawCategories = Object.values(adhkarData).filter(
      cat =>
        cat.id !== 'hisn_1' &&
        !cat.id.startsWith('hisn_1_') &&
        !cat.id.includes('_morning') &&
        !cat.id.includes('_evening') &&
        cat.title !== 'أذكار الصباح والمساء'
    );

    const rawQuery = adhkarSearchQuery.trim();
    const normQuery = normalizeArabicWords(rawQuery).join(' ');

    return rawCategories
      .filter(cat => {
        const matchesQuery =
          !rawQuery ||
          cat.title.toLowerCase().includes(rawQuery.toLowerCase()) ||
          (normQuery.length > 0 && normalizeArabicWords(cat.title).join(' ').includes(normQuery));
        const matchesTabFilter = categoryMatchesTab(cat, activeTab);
        return matchesQuery && matchesTabFilter;
      })
      .sort((a, b) => {
        const aPriority = a.id === 'morning' ? 2 : a.id === 'evening' ? 1 : a.id === 'hisn_27' ? 0.5 : 0;
        const bPriority = b.id === 'morning' ? 2 : b.id === 'evening' ? 1 : b.id === 'hisn_27' ? 0.5 : 0;
        return bPriority - aPriority;
      });
  }, [adhkarSearchQuery, activeTab]);

  const activeTabLabel = useMemo(
    () => ADHKAR_TABS.find((t) => t.id === activeTab)?.label || 'جميع الأذكار',
    [activeTab]
  );

  const navigateBackToList = () => {
    setSelectedAdhkarCategoryId(null);
    if (typeof window !== 'undefined' && window.history) {
      window.history.pushState({ view: 'adhkar' }, '', '/adhkar');
    }
  };

  return (
    <motion.div
      key="adhkar"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      className="w-full max-w-3xl mx-auto space-y-3.5 pb-28 sm:pb-36 px-0.5 sm:px-2 text-right text-[#1c1917] dark:text-regalGold-100"
      dir="rtl"
    >
      {/* 1. Settings-Aligned Header Card with Top-Corner Adhkar Logo */}
      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AdhkarHeaderEmblem className="w-12 h-12 sm:w-13 sm:h-13" />
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
              أذكار المسلم
            </h2>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
              حصن المسلم اليومي ومأثورات الأدعية
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 hover:text-[#064e3b] dark:hover:text-holyEmerald-400 flex items-center justify-center transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
            title="إعدادات القراءة"
            aria-label="إعدادات القراءة"
          >
            <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedAdhkarCategoryId(null);
              handleBackToHome();
            }}
            className="h-9 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 font-bold text-xs flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          >
            <ArrowRight className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
            <span>الرئيسية</span>
          </button>
        </div>
      </div>

      {!activeCategory ? (
        /* =================== القائمة الرئيسية للتصنيفات =================== */
        <div className="space-y-3.5">
          {/* 2. Unified Search & Quick Navigation Card */}
          <search className="block">
            <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3 space-y-2.5">
              {/* Search Box */}
              <div className="relative flex items-center bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl focus-within:bg-white dark:focus-within:bg-obsidian-900 focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400 focus-within:ring-2 focus-within:ring-[#064e3b]/10 dark:focus-within:ring-holyEmerald-500/15 transition-all group">
                <label htmlFor="adhkar-search" className="sr-only">
                  ابحث في أبواب الأذكار والأدعية
                </label>
                <div
                  aria-hidden="true"
                  className="pointer-events-none pr-3.5 pl-2 flex items-center text-[#78716c] dark:text-regalGold-300/70 group-focus-within:text-[#065f46] dark:group-focus-within:text-holyEmerald-400 transition-colors shrink-0"
                >
                  <Search className="w-[18px] h-[18px]" />
                </div>
                <input
                  id="adhkar-search"
                  name="adhkarSearch"
                  type="search"
                  enterKeyHint="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={adhkarSearchQuery}
                  onChange={(e) => setAdhkarSearchQuery(e.target.value)}
                  placeholder="ابحث في أبواب الأذكار... (الصباح، النوم، المسجد، السفر)"
                  className="w-full min-h-[44px] bg-transparent pl-10 py-2 text-sm sm:text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] dark:placeholder:text-regalGold-300/50 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
                />
                {adhkarSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setAdhkarSearchQuery('')}
                    aria-label="مسح البحث"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#78716c] hover:text-[#b91c1c] hover:bg-[#fee2e2]/60 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Quick Navigation Chips directly beneath Search */}
              <div className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <div
                  role="tablist"
                  aria-label="تصنيفات الأذكار السريعة"
                  className="w-full flex items-center gap-1.5 overflow-x-auto scrollbar-none scroll-smooth snap-x snap-proximity py-0.5"
                >
                  {ADHKAR_TABS.map((tab) => {
                    const TabIcon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={(e) => {
                          setActiveTab(tab.id);
                          e.currentTarget.scrollIntoView({
                            behavior: 'smooth',
                            block: 'nearest',
                            inline: 'nearest'
                          });
                        }}
                        className={`snap-start min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 shrink-0 transition-all cursor-pointer active:scale-95 focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2 ${
                          isActive
                            ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white border-[0.5px] border-[#064e3b] dark:border-holyEmerald-500'
                            : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 hover:text-[#1c1917] dark:hover:text-regalGold-100'
                        }`}
                      >
                        <TabIcon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive
                              ? 'text-[#fde68a] dark:text-amber-200'
                              : 'text-[#065f46] dark:text-holyEmerald-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </search>

          {/* 3. Section Label */}
          <div className="flex items-center justify-between text-xs text-[#78716c] dark:text-regalGold-300/75 mx-1.5 pt-0.5">
            <span>{adhkarSearchQuery.trim() ? 'نتائج البحث' : activeTabLabel}</span>
            <span className="font-mono">{toArabicIndic(displayedCategories.length)} باباً</span>
          </div>

          {/* 4. Categories Grid in Settings-Row Card Style */}
          {displayedCategories.length === 0 ? (
            <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-6 space-y-3">
              <div className="w-11 h-11 rounded-[12px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 mx-auto flex items-center justify-center">
                <Search className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">
                لم يتم العثور على أذكار مطابقة
              </h3>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 max-w-sm mx-auto">
                تأكد من كتابة الكلمات بشكل صحيح أو اختر تصنيفاً آخر من شريط التنقل السريع
              </p>
              {(adhkarSearchQuery || activeTab !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setAdhkarSearchQuery('');
                    setActiveTab('all');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#f5f5f4] cursor-pointer transition-colors"
                >
                  عرض جميع الأذكار
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {displayedCategories.map((cat) => {
                const meta = getCategoryMeta(cat);
                const totalItems = cat.items?.length || 0;
                const completedItems = (cat.items || []).filter(
                  (item) => (adhkarProgress[item.id] ?? item.count) === 0
                ).length;
                const isAllDone = totalItems > 0 && completedItems === totalItems;

                return (
                  <button
                    type="button"
                    key={cat.id}
                    onClick={() => {
                      setSelectedAdhkarCategoryId(cat.id);
                      setAdhkarSearchQuery('');
                      if (typeof window !== 'undefined' && window.history) {
                        window.history.pushState({ view: 'adhkar', category: cat.id }, '', `/adhkar/${cat.id}`);
                      }
                    }}
                    className="w-full px-3.5 py-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 hover:border-[#065f46]/40 dark:hover:border-holyEmerald-400/40 text-right flex items-center justify-between gap-3 transition-colors cursor-pointer group active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        className={`w-[36px] h-[36px] rounded-[10px] flex items-center justify-center shrink-0 ${meta.iconBg}`}
                        aria-hidden="true"
                      >
                        {meta.iconNode}
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[14px] sm:text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100 leading-snug line-clamp-2">
                          {cat.title}
                        </h3>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            isAllDone
                              ? 'text-[#065f46] dark:text-holyEmerald-400 font-bold'
                              : 'text-[#78716c] dark:text-regalGold-300/75'
                          }`}
                        >
                          {isAllDone
                            ? `مكتمل (${toArabicIndic(totalItems)})`
                            : completedItems > 0
                            ? `${toArabicIndic(completedItems)} من ${toArabicIndic(totalItems)} ذكراً`
                            : `${toArabicIndic(totalItems)} ${totalItems === 1 ? 'ذكر' : totalItems <= 10 ? 'أذكار' : 'ذكراً'}`}
                        </span>
                      </div>
                    </div>

                    <ChevronLeft
                      className="w-[18px] h-[18px] text-[#a8a29e] shrink-0 group-hover:-translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* =================== واجهة الأذكار المخصصة والتفاصيل =================== */
        <div className="flex flex-col space-y-3.5 animate-fade-in">
          {/* Sub-page Bar matching SettingsPageBar */}
          <div className="bg-white dark:bg-obsidian-900 px-3.5 py-2.5 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={navigateBackToList}
                aria-label="الرجوع إلى كافة الأذكار"
                className="w-9 h-9 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
              >
                <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
              <span
                className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${getCategoryMeta(activeCategory).iconBg}`}
                aria-hidden="true"
              >
                {getCategoryMeta(activeCategory).iconNode}
              </span>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                  {activeCategory.title}
                </h3>
                <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                  إجمالي الأذكار: {toArabicIndic(activeCategory.items?.length || 0)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={navigateBackToList}
              className="px-3 py-1.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-xs font-bold shrink-0 transition-colors cursor-pointer"
            >
              كافة الأذكار
            </button>
          </div>

          {/* Cards List for active Dhikr */}
          <div className="grid gap-3">
            {(activeCategory.items || []).map((dhikr) => {
              const currentRemaining = adhkarProgress[dhikr.id] ?? dhikr.count;
              const isCompleted = currentRemaining === 0;

              return (
                <div
                  key={dhikr.id}
                  role="button"
                  tabIndex={0}
                  aria-disabled={isCompleted}
                  className={`p-4 sm:p-5 rounded-[18px] border-[0.5px] relative overflow-hidden transition-colors cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2 ${
                    isCompleted
                      ? 'bg-[#faf8f2] dark:bg-obsidian-900/50 border-[#e7e0cc]/70 dark:border-regalGold-500/15 opacity-70'
                      : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#faf8f2]/70 dark:hover:bg-obsidian-850 active:scale-[0.995]'
                  }`}
                  onClick={() => {
                    if (isCompleted) return;
                    setAdhkarProgress(prev => ({ ...prev, [dhikr.id]: Math.max(0, currentRemaining - 1) }));
                    if (typeof window !== 'undefined' && window.navigator.vibrate) {
                      window.navigator.vibrate(40);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isCompleted) return;
                      setAdhkarProgress(prev => ({ ...prev, [dhikr.id]: Math.max(0, currentRemaining - 1) }));
                    }
                  }}
                >
                  {/* Subtle Progress Line */}
                  <div className="absolute bottom-0 right-0 left-0 h-1 bg-[#efeae0] dark:bg-obsidian-950">
                    <motion.div
                      className="h-full bg-[#065f46] dark:bg-holyEmerald-400"
                      initial={{ width: '100%' }}
                      animate={{ width: `${(currentRemaining / dhikr.count) * 100}%` }}
                    />
                  </div>

                  <div className="flex items-start justify-between gap-4 sm:gap-6 relative z-10">
                    <div className="flex-1 space-y-3 min-w-0">
                      <p className="quran-text text-[#1c1917] dark:text-regalGold-100 leading-[1.85] text-lg sm:text-xl md:text-2xl">
                        {dhikr.text}
                      </p>

                      {(dhikr.description || dhikr.reference) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {dhikr.description && (
                            <p className="px-2.5 py-1 rounded-lg bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[11px] font-medium text-[#065f46] dark:text-holyEmerald-300">
                              {dhikr.description}
                            </p>
                          )}
                          {dhikr.reference && (
                            <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-2.5 py-0.5 rounded-lg">
                              {dhikr.reference}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Counter Box matching Home Tasbih Widget */}
                    <div className="flex flex-col items-center gap-1.5 shrink-0">
                      <motion.div
                        key={currentRemaining}
                        initial={{ scale: 0.9, opacity: 0.7 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.14 }}
                        className={`w-15 h-15 sm:w-16 sm:h-16 rounded-2xl flex flex-col items-center justify-center border-[0.5px] transition-colors ${
                          isCompleted
                            ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white border-[#064e3b] dark:border-holyEmerald-500'
                            : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#064e3b] dark:text-holyEmerald-300 border-[#e7e0cc] dark:border-holyEmerald-500/35'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle className="w-7 h-7 text-white" aria-hidden="true" />
                        ) : (
                          <>
                            <span className="text-xl font-bold tabular-nums font-mono">
                              {toArabicIndic(currentRemaining)}
                            </span>
                            <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/70">
                              تكرار
                            </span>
                          </>
                        )}
                      </motion.div>
                      <span
                        className={`text-[10px] font-medium ${
                          isCompleted
                            ? 'text-[#065f46] dark:text-holyEmerald-400'
                            : 'text-[#78716c] dark:text-regalGold-300/70'
                        }`}
                      >
                        {isCompleted ? 'تم الإنجاز ✓' : 'انقر للعد'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Back Button */}
          <button
            type="button"
            onClick={() => {
              navigateBackToList();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="w-full py-3.5 bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 font-bold text-xs sm:text-sm rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
            <span>الرجوع إلى قائمة الأذكار</span>
          </button>
        </div>
      )}

      {/* Global Reset Button */}
      <div className="text-center pt-3 pb-2">
        <button
          type="button"
          onClick={() => setAdhkarProgress({})}
          className="group inline-flex items-center gap-2 px-5 py-2.5 rounded-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 hover:text-[#065f46] dark:hover:text-holyEmerald-400 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors active:scale-95 cursor-pointer bg-white dark:bg-obsidian-900"
        >
          <RotateCcw className="w-3.5 h-3.5 group-hover:-rotate-180 transition-transform duration-500 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
          <span>إعادة تصفير جميع عدادات اليوم</span>
        </button>
      </div>
    </motion.div>
  );
};

export default AdhkarPage;
