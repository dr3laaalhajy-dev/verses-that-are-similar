import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { normalizeArabicText } from "../utils/arabic";
import { motion } from "framer-motion";
import {
  BookOpen, Search, ChevronLeft, ChevronRight, Settings, ZoomIn, Maximize2, Minimize2, Moon, MousePointerClick, RotateCcw, Volume2, X, ListFilter
} from "lucide-react";
import { View } from "../types/challenges";
import { quranData } from "../services/QuranRepository";
import { juzStartPages, surahStartPages, pageBoundaries } from "../services/PageRepository";
import QuranZoomViewer from "../components/QuranZoomViewer";
import { MushafTopBar, MushafBottomBar, MushafSurahSheet, MushafJuzSheet } from "../components/mushaf/MushafBars";
import { isPageTurnSoundOn, playPageTurn, setPageTurnSoundOn } from "../lib/pageTurnSound";
import { SoloSheet } from "../components/challenge/soloUi";
import UserWirdModal from "../components/UserWirdModal";
import { GuideButton } from "../components/guide/GuideModal";
import { useApp } from "../contexts/AppContext";
import { useKhatmaReading } from "../hooks/useKhatma";
import { router } from "../services/router";

// أسماء الأجزاء الثلاثين باللغة العربية
const JUZ_NAMES_ARABIC = [
  'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
  'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون',
  'الحادي والعشرون', 'الثاني والعشرون', 'الثالث والعشرون', 'الرابع والعشرون', 'الخامس والعشرون', 'السادس والعشرون', 'السابع والعشرون', 'الثامن والعشرون', 'التاسع والعشرون', 'الثلاثون'
];

const TONE_GREEN = 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-950/60 dark:text-emerald-300';
const TONE_GOLD = 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-950/60 dark:text-amber-300';
const TONE_BLUE = 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-950/60 dark:text-sky-300';

const MUSHAF_FEATURES = [
  { icon: BookOpen, tone: TONE_GREEN, title: 'رسم عثماني', sub: 'صفحات مصحف المدينة النبوية بجودة عالية.' },
  { icon: MousePointerClick, tone: TONE_GOLD, title: 'اضغط على أي آية', sub: 'يظهر التفسير الميسر والمتشابهات والاستماع.' },
  { icon: Maximize2, tone: TONE_BLUE, title: 'ملء الشاشة', sub: 'تختفي الأزرار وتبقى الصفحة. اضغط خارج الآيات لإظهارها.' },
  { icon: ZoomIn, tone: TONE_GREEN, title: 'تكبير الصفحة', sub: 'كبّر بإصبعين أو من الشريط السفلي، واسحب للتحريك.' },
  { icon: ListFilter, tone: TONE_GOLD, title: 'السور والأجزاء', sub: 'انتقل إلى أي سورة أو جزء أو رقم صفحة.' },
  { icon: Moon, tone: TONE_BLUE, title: 'الوضع الداكن', sub: 'خلفية هادئة للقراءة في الليل، من زر القمر في الأعلى.' },
  { icon: Volume2, tone: TONE_GREEN, title: 'صوت التقليب', sub: 'شغّله أو أوقفه من زر السماعة في الأعلى.' },
];

// تحويل الأرقام إلى أرقام عربية مشرقية
const toArabicIndic = (num: number | string): string => {
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num)
    .split('')
    .map((ch) => {
      const parsed = parseInt(ch, 10);
      return !isNaN(parsed) && arabicDigits[parsed] !== undefined ? arabicDigits[parsed] : ch;
    })
    .join('');
};

export interface MushafPageProps {
  isPageModeActive: boolean;
  setIsPageModeActive: (active: boolean) => void;
  selectedSurahId: any;
  setSelectedSurahId: (id: any) => void;
  selectedJuz: any;
  setSelectedJuz: (juz: any) => void;
  isSearchSubmitted: boolean;
  setIsSearchSubmitted: (submitted: boolean) => void;
  librarySettings: any;
  setIsSettingsOpen: (open: boolean) => void;
  currentPage: number;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  isMushafFeaturesModalOpen: boolean;
  setIsMushafFeaturesModalOpen: (open: boolean) => void;
  isSurahMenuOpen: boolean;
  setIsSurahMenuOpen: (open: boolean) => void;
  isJuzMenuOpen: boolean;
  setIsJuzMenuOpen: (open: boolean) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  mushafZoomScale?: number;
  setMushafZoomScale?: React.Dispatch<React.SetStateAction<number>>;
  pageTurnDirection?: "next" | "prev" | null;
  setPageTurnDirection?: (dir: any) => void;
  enterMushafFullscreen: () => void;
  selectedAyah?: any;
  setSelectedAyah?: (ayah: any) => void;
  setView: (view: View) => void;
}

export const MushafPage: React.FC<MushafPageProps> = ({
  isPageModeActive,
  setIsPageModeActive,
  selectedSurahId,
  setSelectedSurahId,
  selectedJuz,
  setSelectedJuz,
  isSearchSubmitted,
  setIsSearchSubmitted,
  librarySettings,
  setIsSettingsOpen,
  currentPage,
  setCurrentPage,
  isMushafFeaturesModalOpen,
  setIsMushafFeaturesModalOpen,
  isSurahMenuOpen,
  setIsSurahMenuOpen,
  isJuzMenuOpen,
  setIsJuzMenuOpen,
  searchQuery,
  setSearchQuery,
  mushafZoomScale,
  setMushafZoomScale,
  pageTurnDirection,
  setPageTurnDirection,
  enterMushafFullscreen,
  selectedAyah,
  setSelectedAyah,
  setView
}) => {
  const app = useApp();
  // Khatma: the page on screen counts as read after requiredSeconds(page) while visible.
  useKhatmaReading(app, isPageModeActive ? currentPage : null);
  const mushafContainerRef = useRef<HTMLDivElement>(null);
  const isFullscreenActive = Boolean(app?.isMushafFullscreen);
  const [areFsControlsVisible, setAreFsControlsVisible] = useState(true);
  const fsControlsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [isTurnSoundOn, setIsTurnSoundOn] = useState(isPageTurnSoundOn);
  const [isWirdModalOpen, setIsWirdModalOpen] = useState(false);

  // 1. استعادة حالة الآية المحددة بأمان (الربط التلقائي مع AppContext والدعم المحلي كـ Fallback)
  const [internalSelectedAyah, setInternalSelectedAyah] = useState<any>(null);
  const activeSelectedAyah = selectedAyah !== undefined ? selectedAyah : (app?.selectedAyah !== undefined ? app.selectedAyah : internalSelectedAyah);

  const safeSetSelectedAyah = useCallback((ayah: any) => {
    setInternalSelectedAyah(ayah);
    if (typeof setSelectedAyah === 'function') {
      try {
        setSelectedAyah(ayah);
      } catch (e) {
        console.warn('[MushafPage] Error calling setSelectedAyah prop:', e);
      }
    }
    if (typeof app?.setSelectedAyah === 'function') {
      try {
        app.setSelectedAyah(ayah);
      } catch (e) {
        console.warn('[MushafPage] Error calling app.setSelectedAyah:', e);
      }
    }
  }, [setSelectedAyah, app?.setSelectedAyah]);

  // حالة نافذة مميزات وخصائص المصحف الشريف
  const [internalFeaturesModalOpen, setInternalFeaturesModalOpen] = useState(false);
  const isFeaturesOpen = typeof isMushafFeaturesModalOpen === 'boolean' ? isMushafFeaturesModalOpen : internalFeaturesModalOpen;
  const setFeaturesOpen = (val: boolean) => {
    setInternalFeaturesModalOpen(val);
    if (typeof setIsMushafFeaturesModalOpen === 'function') {
      setIsMushafFeaturesModalOpen(val);
    }
  };

  // Body scroll lock when Mushaf features modal is open
  useEffect(() => {
    if (isFeaturesOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isFeaturesOpen]);

  // Smart Verification for Daily Mystery Gift: Active Reading Time Tracker
  useEffect(() => {
    const dailyGift = app?.dailyGift;
    if (!dailyGift?.isRevealed || dailyGift?.type !== 'reading_time' || dailyGift?.isCompleted) {
      return;
    }

    const intervalId = setInterval(() => {
      // Pause if tab is inactive or hidden
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        app?.incrementDailyGiftReadingTime?.(1);
      }
    }, 1000);

    // CRITICAL CLEANUP: Stop tracking immediately when user exits MushafPage (Unmount)
    return () => {
      clearInterval(intervalId);
    };
  }, [
    app?.dailyGift?.isRevealed,
    app?.dailyGift?.type,
    app?.dailyGift?.isCompleted,
    app?.incrementDailyGiftReadingTime
  ]);

  // Full screen: the bars leave after a moment; a tap outside the ayahs brings them back.
  const showFsControls = useCallback((visible: boolean) => {
    if (fsControlsTimerRef.current) clearTimeout(fsControlsTimerRef.current);
    setAreFsControlsVisible(visible);
    if (visible) fsControlsTimerRef.current = setTimeout(() => setAreFsControlsVisible(false), 3500);
  }, []);

  const exitFullscreenRef = useRef(app?.exitMushafFullscreen);
  exitFullscreenRef.current = app?.exitMushafFullscreen;
  useEffect(() => {
    if (!isFullscreenActive) return;
    showFsControls(true);
    return () => {
      if (fsControlsTimerRef.current) clearTimeout(fsControlsTimerRef.current);
      setAreFsControlsVisible(true);
      // Also when the page is left by the system back button: the browser's full screen ends with it.
      exitFullscreenRef.current?.();
    };
  }, [isFullscreenActive, showFsControls]);
  const [internalZoomScale, setInternalZoomScale] = useState<number>(1);

  // حساب معلومات السورة والجزء ديناميكياً بناءً على رقم الصفحة الحالية
  const pageInfo = useMemo(() => {
    const pageNum = Math.max(1, Math.min(604, currentPage));

    let surahId = 1;
    for (let i = pageBoundaries.length - 1; i >= 0; i--) {
      if (pageNum >= pageBoundaries[i].page) {
        surahId = pageBoundaries[i].startSurah;
        break;
      }
    }
    const surahObj = quranData.find((s) => s.id === surahId);
    const surahName = surahObj ? surahObj.name : 'الفاتحة';

    let juzNumber = 1;
    for (let j = 30; j >= 1; j--) {
      if (pageNum >= (juzStartPages[j] || 1)) {
        juzNumber = j;
        break;
      }
    }
    const juzName = JUZ_NAMES_ARABIC[juzNumber - 1] || `${juzNumber}`;

    return {
      surahId,
      surahName,
      juzNumber,
      juzName,
      pageNum
    };
  }, [currentPage]);

  // التأكد من بدء وضع صفحات المصحف مباشرة عند الدخول
  useEffect(() => {
    if (!isPageModeActive) {
      setIsPageModeActive(true);
    }
  }, [isPageModeActive, setIsPageModeActive]);

  // إغلاق وضع المصحف والعودة إلى المكتبة
  const handleCloseMushaf = useCallback(() => {
    if (app?.exitMushafFullscreen) app.exitMushafFullscreen();
    if (typeof setMushafZoomScale === 'function') {
      setMushafZoomScale(1);
    } else {
      setInternalZoomScale(1);
    }
    setIsPageModeActive(false);
    setSelectedSurahId(null);
    setSelectedJuz(null);
    setIsSearchSubmitted(false);
    safeSetSelectedAyah(null);
    if (setView) {
      setView('library');
    } else if (app?.setView) {
      app.setView('library');
    }
    router.replace('/library');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setIsPageModeActive, setSelectedSurahId, setSelectedJuz, setIsSearchSubmitted, safeSetSelectedAyah, setView, app, setMushafZoomScale]);

  // The whole document goes full screen (not one element), so the ayah window stays visible in it.
  // Where the browser has no full screen (iPhone), the page still covers everything.
  const handleToggleFullscreen = () => {
    if (isFullscreenActive) app?.exitMushafFullscreen?.();
    else enterMushafFullscreen();
  };

  // One touch arrives as a touch and again as a mouse click: count it once.
  const lastPageTapRef = useRef(0);
  const handlePageTap = () => {
    const now = Date.now();
    if (now - lastPageTapRef.current < 600) return;
    lastPageTapRef.current = now;
    if (activeSelectedAyah) safeSetSelectedAyah(null);
    else if (isFullscreenActive) showFsControls(!areFsControlsVisible);
  };

  const safeZoomScale = typeof mushafZoomScale === 'number' && Number.isFinite(mushafZoomScale) && mushafZoomScale > 0
    ? mushafZoomScale
    : internalZoomScale;

  const isZoomed = safeZoomScale > 1.05;

  const updateZoomScale = (action: number | ((prev: number) => number)) => {
    if (typeof setMushafZoomScale === 'function') {
      setMushafZoomScale(action);
    } else {
      setInternalZoomScale(action);
    }
  };

  // Safe Page Navigation Handlers for Wird & Mushaf Reading
  const handleNextPage = () => {
    if (currentPage < 604) {
      if (typeof setPageTurnDirection === 'function') {
        try {
          setPageTurnDirection('next');
        } catch {}
      }
      setCurrentPage((prev) => Math.min(604, prev + 1));
      safeSetSelectedAyah(null);
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 1) {
      if (typeof setPageTurnDirection === 'function') {
        try {
          setPageTurnDirection('prev');
        } catch {}
      }
      setCurrentPage((prev) => Math.max(1, prev - 1));
      safeSetSelectedAyah(null);
    }
  };

  // From the surah and juz windows
  const goToPage = (targetPage: number) => {
    setCurrentPage(targetPage);
    setIsPageModeActive(true);
    setIsSurahMenuOpen(false);
    setIsJuzMenuOpen(false);
    setSelectedSurahId(null);
    setSelectedJuz(null);
    setIsSearchSubmitted(false);
    safeSetSelectedAyah(null);
    try {
      window.history.replaceState({ page: targetPage, view: 'mushaf' }, '', `/mushaf?page=${targetPage}`);
    } catch {}
  };

  // A new page starts from its top (on a short screen the page scrolls between the bars)
  useEffect(() => {
    mushafContainerRef.current?.scrollTo({ top: 0 });
  }, [currentPage]);

  // Preload neighboring pages for instant display without flickering
  useEffect(() => {
    const pages = [currentPage - 2, currentPage - 1, currentPage + 1, currentPage + 2].filter(
      (p) => p >= 1 && p <= 604
    );
    pages.forEach((p) => {
      const img = new Image();
      img.src = `/quran-pages/${p.toString().padStart(3, '0')}.webp`;
    });
  }, [currentPage]);

  // Deep Link ?page=X capture to bypass index and open page directly
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const pageParam = params.get('page');
      if (pageParam) {
        const pageNum = parseInt(pageParam, 10);
        if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
          setCurrentPage(pageNum);
          setIsPageModeActive(true);
        }
      }
    } catch {
      // ignore
    }
  }, [setCurrentPage, setIsPageModeActive]);

  // Synchronize external selection of Surah or Juz into unified Page Mode without isolated sub-views
  useEffect(() => {
    if (selectedSurahId) {
      const targetPage = surahStartPages[selectedSurahId] || 1;
      setCurrentPage(targetPage);
      setIsPageModeActive(true);
      setSelectedSurahId(null);
      try {
        window.history.replaceState({ page: targetPage, view: 'mushaf' }, '', `/mushaf?page=${targetPage}`);
      } catch {}
    }
  }, [selectedSurahId, setCurrentPage, setIsPageModeActive, setSelectedSurahId]);

  useEffect(() => {
    if (selectedJuz) {
      const targetPage = juzStartPages[selectedJuz] || 1;
      setCurrentPage(targetPage);
      setIsPageModeActive(true);
      setSelectedJuz(null);
      try {
        window.history.replaceState({ page: targetPage, view: 'mushaf' }, '', `/mushaf?page=${targetPage}`);
      } catch {}
    }
  }, [selectedJuz, setCurrentPage, setIsPageModeActive, setSelectedJuz]);

  const searchResults = useMemo(() => {
    const trimmed = (searchQuery || "").trim();
    if (!trimmed) return [];

    const normalizedQuery = normalizeArabicText(trimmed);
    if (!normalizedQuery) return [];

    const results: any[] = [];
    quranData.forEach(surah => {
      surah.verses.forEach((verse: any) => {
        const normalizedVerse = normalizeArabicText(verse.text);
        if (normalizedVerse.includes(normalizedQuery)) {
          results.push({ ...verse, surahName: surah.name, surahId: surah.id });
        }
      });
    });
    return results.sort((a, b) => a.text.length - b.text.length).slice(0, 100);
  }, [searchQuery]);

  return (
    <motion.div
      key="mushaf"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-x-0 top-0 z-50 h-[100dvh] flex flex-col overflow-hidden bg-[#fcfaf5] dark:bg-[#121619]"
    >
      {!selectedSurahId && !selectedJuz && !isSearchSubmitted ? (
        <>
          {/* 1. الشريط العلوي: في ملء الشاشة يطفو فوق الصفحة ويختفي وحده */}
          <div className={isFullscreenActive ? `absolute top-0 inset-x-0 z-40 transition-all duration-300 ${areFsControlsVisible ? '' : '-translate-y-full invisible'}` : 'shrink-0'}>
            <MushafTopBar
              surahName={pageInfo.surahName}
              juzNumber={pageInfo.juzNumber}
              isFullscreen={isFullscreenActive}
              onBack={handleCloseMushaf}
              onPickSurah={() => setIsSurahMenuOpen(true)}
              onPickJuz={() => setIsJuzMenuOpen(true)}
              onToggleFullscreen={handleToggleFullscreen}
              darkMode={Boolean(librarySettings.darkMode)}
              onToggleDark={() => {
                app?.setLibrarySettings?.((prev: any) => ({ ...prev, darkMode: !prev.darkMode }));
                if (isFullscreenActive) showFsControls(true);
              }}
              soundOn={isTurnSoundOn}
              onToggleSound={() => {
                setPageTurnSoundOn(!isTurnSoundOn);
                setIsTurnSoundOn(!isTurnSoundOn);
                if (!isTurnSoundOn) playPageTurn();
                if (isFullscreenActive) showFsControls(true);
              }}
              onInfo={() => setFeaturesOpen(true)}
            />
          </div>

          {isSurahMenuOpen && (
            <MushafSurahSheet
              currentId={pageInfo.surahId}
              onPick={(id) => goToPage(surahStartPages[id] || 1)}
              onClose={() => setIsSurahMenuOpen(false)}
            />
          )}
          {isJuzMenuOpen && (
            <MushafJuzSheet
              current={pageInfo.juzNumber}
              onPick={(juz) => goToPage(juzStartPages[juz] || 1)}
              onClose={() => setIsJuzMenuOpen(false)}
            />
          )}

          {/* 2. حاوية صفحة المصحف ومكون التكبير */}
          <div
            ref={mushafContainerRef}
            id="mushaf-reader-container"
            className={`relative w-full flex-1 min-h-0 overscroll-contain has-[[data-page-leaf]]:overflow-hidden ${isZoomed || isFullscreenActive ? 'overflow-hidden' : 'overflow-y-auto'}`}
          >
            <div className={`w-full flex items-center justify-center ${isZoomed || isFullscreenActive ? 'h-full' : 'min-h-full sm:p-3'}`}>
              <QuranZoomViewer
                pageNumber={currentPage}
                darkMode={librarySettings.darkMode}
                isFullscreen={isFullscreenActive}
                showZoomBadge={isFullscreenActive && !areFsControlsVisible}
                externalScale={safeZoomScale}
                onExternalScaleChange={updateZoomScale}
                onPageTurn={(dir) => {
                  if (dir === 'next') {
                    handleNextPage();
                  } else {
                    handlePrevPage();
                  }
                }}
                onTap={handlePageTap}
                selectedAyah={activeSelectedAyah}
                onSelectAyah={(s, a) => safeSetSelectedAyah({ surah: s, ayah: a })}
              />
            </div>
          </div>

          {/* 3. الشريط السفلي: التنقل بين الصفحات والتكبير والتصغير */}
          <div className={isFullscreenActive ? `absolute bottom-0 inset-x-0 z-40 transition-all duration-300 ${areFsControlsVisible ? '' : 'translate-y-full invisible'}` : 'shrink-0'}>
            <MushafBottomBar
              page={currentPage}
              scale={safeZoomScale}
              onPrev={handlePrevPage}
              onNext={handleNextPage}
              onPage={(num) => {
                setCurrentPage(num);
                safeSetSelectedAyah(null);
              }}
              onZoom={(step) => updateZoomScale((prev) => Math.max(0.7, Math.min(2.5, Number((prev + step * 0.15).toFixed(2)))))}
              onZoomReset={() => updateZoomScale(1)}
            />
          </div>

          {/* مخرج ظاهر دائماً من ملء الشاشة حين تختفي الأشرطة */}
          {isFullscreenActive && !areFsControlsVisible && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              data-mushaf-exit-fullscreen
              aria-label="الخروج من ملء الشاشة"
              title="الخروج من ملء الشاشة"
              className="absolute left-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 w-10 h-10 rounded-full bg-white/80 dark:bg-[#181D21]/80 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
        </>
      ) : isSearchSubmitted && searchQuery.trim().length > 0 ? (
                      <div className="space-y-10">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-brand-emerald flex items-center justify-center text-brand-gold">
                              <Search className="w-6 h-6" />
                            </div>
                            <div>
                              <h2 className="text-xl md:text-3xl font-black text-brand-emerald">نتائج البحث</h2>
                              <p className="text-slate-400 font-bold text-sm">تم العثور على {searchResults.length} نتيجة لـ "{searchQuery}"</p>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              setSearchQuery('');
                              setIsSearchSubmitted(false);
                            }}
                            className="px-8 py-3 rounded-2xl bg-slate-100 text-slate-500 font-bold hover:bg-slate-200 transition-all flex items-center gap-2"
                          >
                            <X className="w-4 h-4" />
                            إلغاء البحث
                          </button>
                        </div>

                        <div className="glass p-8 md:p-12 rounded-[3rem] border border-white/50 shadow-2xl space-y-10">
                          {searchResults.length === 0 ? (
                            <div className="text-center py-20">
                              <p className="text-slate-400 font-bold text-xl italic">لا توجد نتائج تطابق بحثك..</p>
                            </div>
                          ) : (
                            <div className="space-y-10 divide-y divide-slate-100">
                              {searchResults.map((result, idx) => (
                                <button
                                  key={idx}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    const targetPage = result.page || surahStartPages[result.surahId] || 1;
                                    setCurrentPage(targetPage);
                                    setIsPageModeActive(true);
                                    setIsSearchSubmitted(false);
                                    setSelectedSurahId(null);
                                    setSelectedJuz(null);
                                    safeSetSelectedAyah({ surah: result.surahId, ayah: result.id });
                                    try {
                                      window.history.replaceState({ page: targetPage, view: 'mushaf' }, '', `/mushaf?page=${targetPage}`);
                                    } catch {}
                                  }}
                                  className="w-full text-right pt-10 first:pt-0 group focus:outline-none"
                                >
                                  <div className="flex items-center gap-4 mb-6">
                                    <span className="w-10 h-10 rounded-xl bg-brand-emerald/5 flex items-center justify-center text-brand-emerald font-black text-xs group-hover:bg-brand-emerald group-hover:text-white transition-all">
                                      {result.surahId}
                                    </span>
                                    <span className="text-lg font-black text-slate-700">سورة {result.surahName} - آية {result.id}</span>
                                  </div>
                                  <p className="text-xl md:text-3xl quran-text text-slate-800 leading-relaxed text-center group-hover:text-brand-emerald transition-colors">
                                    {result.text}
                                  </p>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : selectedJuz ? (
                      <div className="space-y-10">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-brand-emerald flex items-center justify-center text-brand-gold">
                              <BookOpen className="w-6 h-6" />
                            </div>
                            <div>
                              <h2 className="text-xl md:text-3xl font-black text-brand-emerald">الجزء {selectedJuz}</h2>
                              <p className="text-slate-400 font-bold text-sm">عرض آيات الجزء المختار</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => setIsSettingsOpen(true)}
                              className="p-3 rounded-xl bg-white border border-slate-100 text-slate-500 hover:text-brand-emerald hover:bg-brand-emerald/5 transition-all shadow-sm"
                            >
                              <Settings className="w-5 h-5" />
                            </button>
                            <button
                              onClick={() => setSelectedJuz(null)}
                              className="px-8 py-3 rounded-2xl bg-slate-100 text-slate-500 font-bold hover:bg-slate-200 transition-all flex items-center gap-2"
                            >
                              <X className="w-4 h-4" />
                              إغلاق الجزء
                            </button>
                          </div>
                        </div>

                        <div className="w-full flex flex-col items-center gap-10 p-4 md:p-8 bg-white/40 rounded-[2.5rem] overflow-hidden min-h-[60vh]">
                          <motion.img
                            key={currentPage}
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            src={`/quran-pages/${currentPage.toString().padStart(3, '0')}.webp`}
                            alt={`صفحة ${currentPage}`}
                            className="w-full h-auto max-h-[200vh] object-contain shadow-premium rounded-2xl border border-white/60"
                          />

                          {/* Pagination controls for Juz Mode */}
                          <div className="flex flex-col items-center gap-6">
                            <div className="flex items-center justify-center gap-6 glass p-2 px-6 rounded-full shadow-lg border border-white/60 mx-auto w-fit">
                              <button
                                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                                disabled={currentPage === 1}
                                className="p-3 rounded-2xl bg-white shadow-sm border border-slate-100 text-slate-500 hover:text-brand-emerald disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                              >
                                <ChevronRight className="w-6 h-6" />
                              </button>

                              <div className="flex items-center gap-2 relative group">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={currentPage}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9]/g, '');
                                    if (val === '') return;
                                    const num = parseInt(val);
                                    if (num >= 1 && num <= 604) {
                                      setCurrentPage(num);
                                    }
                                  }}
                                  className="w-16 bg-transparent border-none text-center text-2xl font-black text-brand-emerald focus:outline-none appearance-none"
                                />
                                <span className="text-[10px] font-bold text-slate-400 absolute -top-4 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity">صفحة</span>
                              </div>

                              <button
                                onClick={() => setCurrentPage(prev => Math.min(604, prev + 1))}
                                disabled={currentPage === 604}
                                className="p-3 rounded-2xl bg-white shadow-sm border border-slate-100 text-slate-500 hover:text-brand-emerald disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                              >
                                <ChevronLeft className="w-6 h-6" />
                              </button>
                            </div>

                            <button
                              onClick={() => {
                                setSelectedJuz(null);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs md:text-sm shadow-md transition-all active:scale-95 cursor-pointer ${
                                librarySettings.darkMode
                                  ? 'bg-slate-800 text-slate-100 hover:bg-emerald-600 border border-slate-700'
                                  : 'bg-brand-emerald text-white hover:bg-emerald-700 shadow-emerald-800/20'
                              }`}
                            >
                              <RotateCcw className="w-4 h-4 text-brand-gold" />
                              <span>العودة لفهرس السور والأجزاء</span>
                            </button>
                          </div>
                          <div className="h-28 sm:h-36 w-full shrink-0" />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-8">
                        <div className="flex items-center justify-between sticky top-4 z-50 glass p-6 rounded-[2.5rem] border border-white/80 shadow-2xl">
                          <div className="flex items-center gap-6">
                            <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-brand-emerald flex items-center justify-center text-brand-gold text-xl md:text-2xl font-black shadow-lg">
                              {selectedSurahId}
                            </div>
                            <div>
                              <h2 className="text-2xl md:text-3xl font-black text-brand-emerald leading-none">
                                سورة {quranData.find(s => s.id === selectedSurahId)?.name}
                              </h2>
                              <p className="text-slate-400 font-bold text-xs md:text-sm mt-1">
                                {quranData.find(s => s.id === selectedSurahId)?.type.toLowerCase() === 'meccan' ? 'سورة مكية' : 'سورة مدنية'} • {quranData.find(s => s.id === selectedSurahId)?.verses.length} آية
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => setSelectedSurahId(null)}
                            className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 hover:text-brand-emerald hover:bg-white transition-all shadow-sm"
                          >
                            <X className="w-6 h-6" />
                          </button>
                        </div>

                        <div className="glass p-8 md:p-12 rounded-[3.5rem] md:rounded-[4rem] border border-white/50 shadow-2xl space-y-12 bg-white/40 backdrop-blur-3xl min-h-[60vh]">
                          {selectedSurahId !== 1 && selectedSurahId !== 9 && (
                            <div className="text-center py-8">
                              <p className="text-3xl md:text-4xl quran-text text-brand-emerald font-bold mb-4 opacity-80">
                                بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                              </p>
                              <div className="w-24 h-1 bg-brand-gold/20 mx-auto rounded-full" />
                            </div>
                          )}

                          <div className="w-full flex justify-center p-4 md:p-8 bg-white/40 rounded-[2.5rem] overflow-hidden">
                            <motion.img
                              key={currentPage}
                              initial={{ opacity: 0, scale: 0.95 }}
                              animate={{ opacity: 1, scale: 1 }}
                              src={`/quran-pages/${currentPage.toString().padStart(3, '0')}.webp`}
                              alt={`صفحة ${currentPage}`}
                              className="w-full h-auto max-h-[200vh] object-contain shadow-premium rounded-2xl border border-white/60"
                            />
                          </div>

                          {/* Pagination controls for Surah mode */}
                          <div className="flex flex-col items-center gap-6">
                            <div className="flex items-center justify-center gap-6 glass p-2 px-6 rounded-full shadow-lg border border-white/60 mx-auto w-fit">
                              <button
                                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                                disabled={currentPage === 1}
                                className="p-3 rounded-2xl bg-white shadow-sm border border-slate-100 text-slate-500 hover:text-brand-emerald disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                              >
                                <ChevronRight className="w-6 h-6" />
                              </button>

                              <div className="flex items-center gap-2 relative group">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={currentPage}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) => {
                                    const val = e.target.value.replace(/[^0-9]/g, '');
                                    if (val === '') return;
                                    const num = parseInt(val);
                                    if (num >= 1 && num <= 604) {
                                      setCurrentPage(num);
                                    }
                                  }}
                                  className="w-16 bg-transparent border-none text-center text-2xl font-black text-brand-emerald focus:outline-none appearance-none"
                                />
                                <span className="text-[10px] font-bold text-slate-400 absolute -top-4 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity">صفحة</span>
                              </div>

                              <button
                                onClick={() => setCurrentPage(prev => Math.min(604, prev + 1))}
                                disabled={currentPage === 604}
                                className="p-3 rounded-2xl bg-white shadow-sm border border-slate-100 text-slate-500 hover:text-brand-emerald disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                              >
                                <ChevronLeft className="w-6 h-6" />
                              </button>
                            </div>

                            <button
                              onClick={() => {
                                setSelectedSurahId(null);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black text-xs md:text-sm shadow-md transition-all active:scale-95 cursor-pointer ${
                                librarySettings.darkMode
                                  ? 'bg-slate-800 text-slate-100 hover:bg-emerald-600 border border-slate-700'
                                  : 'bg-brand-emerald text-white hover:bg-emerald-700 shadow-emerald-800/20'
                              }`}
                            >
                              <RotateCcw className="w-4 h-4 text-brand-gold" />
                              <span>العودة لفهرس السور والأجزاء</span>
                            </button>
                          </div>
                          <div className="h-28 sm:h-36 w-full shrink-0" />
                        </div>
                      </div>
                    )}

                    {/* نافذة تحديد الورد القرآني المخصص */}
                    <UserWirdModal
                      isOpen={isWirdModalOpen}
                      onClose={() => setIsWirdModalOpen(false)}
                      currentPageNumber={currentPage}
                      onNavigateToPage={(pageNum) => {
                        setCurrentPage(pageNum);
                        setIsPageModeActive(true);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    />

                    {/* نافذة مميزات وخصائص المصحف الشريف العالمية */}
                    {isFeaturesOpen && (
                      <SoloSheet title="مميزات المصحف" icon={<BookOpen className="w-4 h-4" />} onClose={() => setFeaturesOpen(false)}>
                        <div className="rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800 overflow-hidden">
                          {MUSHAF_FEATURES.map(({ icon: Icon, tone, title, sub }) => (
                            <div key={title} className="flex items-center gap-3 px-3.5 py-3">
                              <span className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${tone}`}>
                                <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                              </span>
                              <span className="flex-1 text-[15px] text-[#1c1917] dark:text-zinc-100">
                                {title}
                                <span className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5 leading-relaxed">{sub}</span>
                              </span>
                            </div>
                          ))}
                        </div>
                        {/* أزرار أسفل النافذة */}
                        <div className="flex items-center justify-between gap-3 mt-3">
                          <GuideButton topicId="reading" text="دليل الختمة" />
                          <button
                            type="button"
                            onClick={() => setFeaturesOpen(false)}
                            className="px-5 py-2.5 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-sm font-medium cursor-pointer active:scale-95 transition-all"
                          >
                            متابعة القراءة
                          </button>
                        </div>
                      </SoloSheet>
                    )}
                  </motion.div>
  );
};

export default MushafPage;
