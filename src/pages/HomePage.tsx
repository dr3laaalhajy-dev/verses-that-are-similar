import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gamepad2, Play, Trophy, Star, CheckCircle2, Sun, Moon, Zap, ArrowLeft,
  Volume2, VolumeX, BookOpen, Share2, Check, ChevronLeft, Copy
} from 'lucide-react';
import { StreakFlame } from '../components/StreakFlame';
import { View } from '../types/challenges';
import Dashboard from '../components/Dashboard';
import { DailyChallengeEmblem, VideoLibraryIcon } from '../components/IslamicChallengeEmblems';
import { GooglePlayButton } from '../components/GooglePlayTesterModal';
import { DailyMysteryBox } from '../components/DailyMysteryBox';
import { useApp } from '../contexts/AppContext';
import { getNearestOccasion } from '../services/IslamicOccasionsService';
import { quranData } from '../services/QuranRepository';
import { pageBoundaries, juzStartPages } from '../services/PageRepository';
import { useKhatmaView } from '../hooks/useKhatma';
import { getTodayStreakDay, STREAK_DEADLINE_TEXT } from '../utils/streakManager';
import { setAddress } from '../lib/backLayers';
import { OTHER_SOUNDS } from '../lib/voicePlayer';

export interface HomePageProps {
  activeRunningRoom: any;
  handleResumeActiveRoom: (room: any) => void;
  playerName: string | null;
  isElite: boolean;
  isNameDecorated: boolean;
  currentStyle: any;
  motivationalQuote: any;
  streak: number;
  cups: number;
  totalPoints: number;
  completedChallengeIds: Set<any>;
  setIsOccasionsModalOpen: (open: boolean) => void;
  nearestOccasion: any;
  lastPlayedDate: string | null;
  dailyCompleted: boolean;
  setView: (view: View) => void;
  streakInfo: any;
  handleStartDaily: () => void;
  systemSettings: {
    hideIslamicVideos?: boolean;
    hideGroupChallenge?: boolean;
    [key: string]: any;
  };
  isNativeApp: boolean;
  testerStatus: any;
  setShowGooglePlayModal: (show: boolean) => void;
}

// Convert numbers to Arabic-Indic digits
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

// Daily Adhkar for Quick Tasbih Widget
export interface DhikrItem {
  text: string;
  desc: string;
}

export const adhkarList: DhikrItem[] = [
  { text: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ', desc: 'مئة مرة تحط بها الخطايا وإن كانت مثل زبد البحر' },
  { text: 'أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ', desc: 'تفريج للهموم وتوسعة للرزق ومغفرة للذنوب' },
  { text: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ', desc: 'عشر صلوات من الله ورفع عشر درجات بكل مرة' },
  { text: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ', desc: 'حرز من الشيطان وعتق أربع رقاب وأفضل الذكر' },
  { text: 'سُبْحَانَ اللَّهِ وَالْحَمْدُ لِلَّهِ وَلَا إِلَهَ إِلَّا اللَّهُ وَاللَّهُ أَكْبَرُ', desc: 'أحب الكلام إلى الله وخير مما طلعت عليه الشمس' },
  { text: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', desc: 'كنز من كنوز الجنة ودواء للهم والغم' },
];

export const HomePage: React.FC<HomePageProps> = ({
  activeRunningRoom,
  handleResumeActiveRoom,
  playerName,
  isElite,
  isNameDecorated,
  currentStyle,
  motivationalQuote,
  streak,
  cups,
  totalPoints,
  completedChallengeIds,
  setIsOccasionsModalOpen,
  nearestOccasion,
  lastPlayedDate,
  dailyCompleted,
  setView,
  streakInfo,
  handleStartDaily,
  systemSettings,
  isNativeApp,
  testerStatus,
  setShowGooglePlayModal
}) => {
  const app = useApp();

  // Requirement 2: Live Fetch for Welcome Component
  // Fetch latest user data from /api/users/me on mount so the welcome name is always synchronized with the database
  useEffect(() => {
    app?.refreshUserProfile?.();
  }, [app?.refreshUserProfile]);

  // Audio Playback for Ayah of the Day
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isAyahPlaying, setIsAyahPlaying] = useState(false);
  const [isTextCopied, setIsTextCopied] = useState(false);
  const [isShareCopied, setIsShareCopied] = useState(false);

  // Active nearest occasion with automatic fallback
  const activeOccasion = useMemo(() => {
    return nearestOccasion || app?.nearestOccasion || getNearestOccasion();
  }, [nearestOccasion, app?.nearestOccasion]);

  // Quick Tasbih Dhikr Index State
  const [dhikrIndex, setDhikrIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('tasbihIndex');
      if (saved !== null) {
        const parsed = Number(saved);
        if (!isNaN(parsed) && parsed >= 0 && parsed < adhkarList.length) {
          return parsed;
        }
      }
    } catch {}
    return 0;
  });

  // Quick Tasbih Counter State with localStorage persistence
  const [tasbihCount, setTasbihCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('tasbihCount');
      if (saved !== null) {
        const parsed = Number(saved);
        if (!isNaN(parsed) && parsed >= 0) {
          return parsed;
        }
      }
    } catch {}
    return 0;
  });

  // Sync Tasbih counter and dhikr index with localStorage
  useEffect(() => {
    try {
      localStorage.setItem('tasbihCount', tasbihCount.toString());
      localStorage.setItem('tasbihIndex', dhikrIndex.toString());
    } catch {}
  }, [tasbihCount, dhikrIndex]);

  // Extract content object details (text, audioUrl, type, etc.)
  const currentContent = useMemo(() => {
    if (!motivationalQuote) return null;
    if (typeof motivationalQuote === 'object') {
      return {
        text: (motivationalQuote as any).text || (motivationalQuote as any).quote || '',
        audioUrl: (motivationalQuote as any).audioUrl || (motivationalQuote as any).audio || undefined,
        type: (motivationalQuote as any).type || ((motivationalQuote as any).audioUrl ? 'ayah' : 'hadith'),
        surahNumber: (motivationalQuote as any).surahNumber,
        ayahNumber: (motivationalQuote as any).ayahNumber,
        surahName: (motivationalQuote as any).surahName,
      };
    }
    return {
      text: motivationalQuote,
      audioUrl: undefined,
      type: 'hadith',
    };
  }, [motivationalQuote]);

  const defaultAyahText = "وَنُنَزِّلُ مِنَ الْقُرْآنِ مَا هُوَ شِفَاءٌ وَرَحْمَةٌ لِّلْمُؤْمِنِينَ";
  const activeDisplayText = currentContent?.text || motivationalQuote || defaultAyahText;
  const hasAudio = Boolean(currentContent?.audioUrl);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  // A voice message of the chat starts, or is being recorded
  useEffect(() => {
    const quiet = () => { audioRef.current?.pause(); setIsAyahPlaying(false); };
    window.addEventListener(OTHER_SOUNDS, quiet);
    return () => window.removeEventListener(OTHER_SOUNDS, quiet);
  }, []);

  const handleTogglePlayAyah = () => {
    if (isAyahPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsAyahPlaying(false);
    } else {
      const audioUrl = currentContent?.audioUrl;
      if (!audioUrl) return;
      try {
        if (!audioRef.current || audioRef.current.src !== audioUrl) {
          audioRef.current = new Audio(audioUrl);
          audioRef.current.onended = () => setIsAyahPlaying(false);
          audioRef.current.onerror = () => setIsAyahPlaying(false);
        }
        audioRef.current.play().then(() => {
          setIsAyahPlaying(true);
        }).catch(() => {
          setIsAyahPlaying(false);
        });
      } catch {
        setIsAyahPlaying(false);
      }
    }
  };

  const handleCopyText = async () => {
    const textToCopy = activeDisplayText;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = textToCopy;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setIsTextCopied(true);
      setTimeout(() => setIsTextCopied(false), 2000);
    } catch (err) {
      console.warn('Failed to copy text:', err);
    }
  };

  const handleOpenAyahTafsir = () => {
    if (app.handleOpenTafsir) {
      app.handleOpenTafsir(currentContent?.surahNumber || 17, currentContent?.ayahNumber || 82, activeDisplayText);
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: 'تطبيق متين',
      text: 'حمّل تطبيق متين لعلوم القرآن الكريم وابدأ تحدياتك اليومية!',
      url: 'https://your-app-url.com'
    };

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      const fallbackText = `${shareData.title}\n${shareData.text}\n${shareData.url}`;
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fallbackText);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = fallbackText;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setIsShareCopied(true);
      setTimeout(() => setIsShareCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  // Khatmah: real progress = pages read (lib/khatma), not the last page opened. The last page
  // opened (currentPage, quran_last_read_page) is only "where to continue".
  const currentPage = app.currentPage || 1;
  const khatma = useKhatmaView(app);
  const khatmahPercentage = khatma.percentage;

  const currentBoundary = useMemo(() => {
    return pageBoundaries.find((b) => b.page === currentPage) || pageBoundaries[0];
  }, [currentPage]);

  const currentSurah = useMemo(() => {
    return quranData.find((s) => s.id === currentBoundary.startSurah) || quranData[0];
  }, [currentBoundary]);

  const currentJuz = useMemo(() => {
    const found = Object.entries(juzStartPages)
      .reverse()
      .find(([_, startP]) => currentPage >= startP);
    return found ? found[0] : '1';
  }, [currentPage]);

  const currentHizb = useMemo(() => {
    const juzNum = parseInt(currentJuz, 10) || 1;
    const startOfJuz = juzStartPages[juzNum] || 1;
    return (juzNum - 1) * 2 + (currentPage - startOfJuz >= 10 ? 2 : 1);
  }, [currentJuz, currentPage]);

  // Deep Link Resume Reading Wird Handler (default: the last page opened)
  const handleResumeReadingWird = (page?: number) => {
    const targetPage = page || currentPage || 1;
    if (app.openWird) {
      app.openWird(targetPage);
    } else {
      app.setCurrentPage?.(targetPage);
      app.setIsPageModeActive?.(true);
      setView('mushaf');
      setAddress(`/mushaf?page=${targetPage}`, 'mushaf');
    }
  };

  // Tasbih increment with haptic feedback, auto dhikr switch upon reaching 100
  const handleTasbihTap = () => {
    if (tasbihCount >= 100) {
      const nextIndex = (dhikrIndex + 1) % adhkarList.length;
      setDhikrIndex(nextIndex);
      setTasbihCount(1);
      try {
        localStorage.setItem('tasbihIndex', nextIndex.toString());
        localStorage.setItem('tasbihCount', '1');
      } catch {}
    } else {
      const nextCount = tasbihCount + 1;
      setTasbihCount(nextCount);
      try {
        localStorage.setItem('tasbihCount', nextCount.toString());
      } catch {}
    }

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(25);
    }
  };

  // Manual switch to next dhikr
  const handleNextDhikr = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextIndex = (dhikrIndex + 1) % adhkarList.length;
    setDhikrIndex(nextIndex);
    setTasbihCount(0);
    try {
      localStorage.setItem('tasbihIndex', nextIndex.toString());
      localStorage.setItem('tasbihCount', '0');
    } catch {}
  };

  return (
    <motion.div
      key="home"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-3.5 w-full pt-3 sm:pt-5 pb-28 sm:pb-36 overflow-visible text-[#1c1917] dark:text-regalGold-100"
    >
      {/* Active Running Room Banner */}
      {activeRunningRoom && !systemSettings.hideGroupChallenge && (
        <div className="p-3.5 sm:p-4 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 flex items-center justify-center shrink-0">
              <Gamepad2 className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] sm:text-[11px] bg-[#fef3c7] dark:bg-amber-500/20 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg font-medium">
                  {activeRunningRoom.status === 'WAITING' ? 'غرفتك قيد الانتظار' : 'تحدي جاري الآن'}
                </span>
                <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                  {activeRunningRoom.status === 'WAITING'
                    ? 'أنت منشئ الغرفة'
                    : (activeRunningRoom.transitionMode === 'ASYNC' ? 'سباق فردي سريع' : 'متزامن')}
                </span>
              </div>
              <h3 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100 mt-1 truncate">
                {activeRunningRoom.name || 'غرفة التحدي الجماعي'}
              </h3>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">
                {activeRunningRoom.status === 'WAITING'
                  ? 'أنشأت هذه الغرفة وما زالت بانتظار المتسابقين، يمكنك إدارتها وبدء التحدي!'
                  : 'لديك تحدي قيد التشغيل لم يكتمل بعد!'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleResumeActiveRoom(activeRunningRoom)}
            className="w-full sm:w-auto px-4 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white active:scale-[0.98] rounded-xl font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>{activeRunningRoom.status === 'WAITING' ? 'دخول قاعة الانتظار (المضيف)' : 'إكمال التحدي / العودة للغرفة'}</span>
          </button>
        </div>
      )}

      {/* 1. Premium Welcome Header Section (Original Open/Boxless Header + Ayah Actions) */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center justify-center text-center space-y-4 mb-2"
      >
        <div className="flex items-center justify-center">
          <h1 className="text-3xl md:text-5xl font-black text-slate-800 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-regalGold-100 dark:via-regalGold-300 dark:to-regalGold-200 tracking-tight">
            السلام عليكم يا{' '}
            <span
              className={`underline decoration-brand-gold/30 decoration-4 underline-offset-8 transition-all ${
                isElite && isNameDecorated && currentStyle
                  ? `text-transparent bg-clip-text bg-gradient-to-r ${currentStyle.textColor}`
                  : 'text-brand-emerald dark:text-holyEmerald-400'
              }`}
            >
              {playerName || 'يا ضيفنا الكريم'}
            </span>
          </h1>
        </div>

        {/* Motivational Quote / Hadith */}
        {motivationalQuote && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="max-w-3xl mx-auto px-4 py-2 text-center"
          >
            <h3
              className="font-uthmani text-lg md:text-2xl lg:text-3xl text-emerald-950 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-regalGold-200 dark:via-regalGold-400 dark:to-regalGold-200 font-bold leading-relaxed"
              dir="rtl"
            >
              "{activeDisplayText}"
            </h3>

            {/* Action Buttons under Quote (Play if audioUrl, or Copy Text, Tafsir, Share App) */}
            <div className="flex items-center justify-center gap-2 pt-2.5 mt-1 flex-wrap">
              {hasAudio ? (
                <button
                  type="button"
                  onClick={handleTogglePlayAyah}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border transition-all text-xs font-bold shadow-xs active:scale-95 cursor-pointer ${
                    isAyahPlaying
                      ? 'bg-holyEmerald-500/30 border-holyEmerald-400 text-emerald-800 dark:text-holyEmerald-200'
                      : 'bg-white dark:bg-obsidian-850 hover:bg-slate-50 dark:hover:bg-obsidian-800 border-slate-200 dark:border-regalGold-500/25 text-slate-700 dark:text-regalGold-200'
                  }`}
                  title={isAyahPlaying ? 'إيقاف الاستماع' : 'استماع'}
                >
                  {isAyahPlaying ? (
                    <VolumeX className="w-3.5 h-3.5 text-emerald-700 dark:text-holyEmerald-300" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-holyEmerald-400" />
                  )}
                  <span>{isAyahPlaying ? 'إيقاف' : 'استماع'}</span>
                  <span className="flex items-center gap-0.5 h-3 mr-0.5">
                    <span className={`w-0.5 h-1.5 bg-holyEmerald-500 dark:bg-holyEmerald-400 rounded-full ${isAyahPlaying ? 'animate-pulse' : 'opacity-40'}`} />
                    <span className={`w-0.5 h-3 bg-holyEmerald-500 dark:bg-holyEmerald-400 rounded-full ${isAyahPlaying ? 'animate-pulse' : 'opacity-40'}`} />
                    <span className={`w-0.5 h-2 bg-holyEmerald-500 dark:bg-holyEmerald-400 rounded-full ${isAyahPlaying ? 'animate-pulse' : 'opacity-40'}`} />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCopyText}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border transition-all text-xs font-bold shadow-xs active:scale-95 cursor-pointer ${
                    isTextCopied
                      ? 'bg-holyEmerald-500/25 border-holyEmerald-400 text-emerald-800 dark:text-holyEmerald-300'
                      : 'bg-white dark:bg-obsidian-850 hover:bg-slate-50 dark:hover:bg-obsidian-800 border-slate-200 dark:border-regalGold-500/25 text-slate-700 dark:text-regalGold-200'
                  }`}
                  title="نسخ النص"
                >
                  {isTextCopied ? (
                    <Check className="w-3.5 h-3.5 text-holyEmerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-regalGold-400" />
                  )}
                  <span>{isTextCopied ? 'تم النسخ' : 'نسخ النص'}</span>
                </button>
              )}

              {(currentContent?.type === 'ayah' || currentContent?.surahNumber || hasAudio) && (
                <button
                  type="button"
                  onClick={handleOpenAyahTafsir}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-obsidian-850 hover:bg-slate-50 dark:hover:bg-obsidian-800 border border-slate-200 dark:border-regalGold-500/25 text-slate-700 dark:text-regalGold-200 active:scale-95 transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer shadow-xs"
                  title="عرض التفسير الميسر للآية الكريمة"
                >
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-regalGold-400" />
                  <span>التفسير</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleShare}
                className="w-8 h-8 rounded-xl bg-white dark:bg-obsidian-850 hover:bg-slate-50 dark:hover:bg-obsidian-800 border border-slate-200 dark:border-regalGold-500/25 text-slate-700 dark:text-regalGold-200 flex items-center justify-center active:scale-95 transition-colors cursor-pointer shadow-xs"
                aria-label="مشاركة التطبيق"
                title="مشاركة تطبيق متين"
              >
                {isShareCopied ? (
                  <Check className="w-3.5 h-3.5 text-holyEmerald-400" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </motion.div>
        )}

        <div className="h-1 w-20 bg-brand-gold/30 dark:bg-regalGold-500/40 rounded-full mx-auto mt-2" />
      </motion.div>

      {/* 2. Prayer Times & Stats Summary */}
      <div className="space-y-3">
        <Dashboard streakCount={streak} />

        <button
          type="button"
          onClick={() => {
            app.setView('scores');
          }}
          className="w-full bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3 sm:p-3.5 grid grid-cols-3 divide-x divide-x-reverse divide-[#efeae0] dark:divide-regalGold-500/15 text-right transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          title="انقر لفتح لوحة المتصدرين وقائمة الشرف"
        >
          <div className="flex items-center justify-center sm:justify-start gap-2.5 pl-2">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
              <Trophy className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums block leading-tight">
                {toArabicIndic(cups)}
              </span>
              <span className="block text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">كؤوس وبطولات</span>
            </div>
          </div>

          <div className="flex items-center justify-center sm:justify-start gap-2.5 px-2">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
              <Star className="w-[18px] h-[18px] fill-current" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums block leading-tight">
                {toArabicIndic(totalPoints)}
              </span>
              <span className="block text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">نقطة مهارة</span>
            </div>
          </div>

          <div className="flex items-center justify-center sm:justify-start gap-2.5 pr-2">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold text-[#064e3b] dark:text-holyEmerald-300 tabular-nums block leading-tight">
                {app?.userLeaderboardRank ? `#${toArabicIndic(app.userLeaderboardRank)}` : '—'}
              </span>
              <span className="block text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">في المتصدرين</span>
            </div>
          </div>
        </button>
      </div>

      {/* 3. 2x2 Grid: Wird & Daily Gift Box (kept as-is) | Progress & Occasions */}
      <div className="grid grid-cols-2 gap-3 items-stretch">
        {/* 1. ختمة الورد اليومي */}
        <div className="bg-white dark:bg-obsidian-900 p-3 rounded-[18px] flex flex-col justify-between border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right h-full">
          <div className="flex items-center justify-between w-full gap-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-[8px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                وِردُ التّلاوَة
              </span>
            </div>
            <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 shrink-0">
              الختمة
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 my-auto py-2">
            <div className="flex-1 min-w-0 text-right">
              <span className="text-xs sm:text-[13px] font-bold text-[#1c1917] dark:text-regalGold-100 truncate block">
                سُورَةُ {currentSurah.name}
              </span>
              <span className="text-[10px] font-medium text-[#065f46] dark:text-holyEmerald-400 block mt-0.5 font-mono">
                الآيَة {toArabicIndic(currentBoundary.startVerse || 1)}
              </span>
              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block mt-0.5 truncate font-mono">
                الجزء {toArabicIndic(currentJuz)} • ص {toArabicIndic(currentPage)}
              </span>
              <span className="text-[10px] text-[#065f46] dark:text-holyEmerald-400 font-medium block mt-0.5 truncate font-mono" data-testid="khatma-pages">
                قُرئ {toArabicIndic(khatma.pagesRead)} من {toArabicIndic(khatma.totalPages)} صفحة
                {khatma.completedCount > 0 ? ` • ختمات: ${toArabicIndic(khatma.completedCount)}` : ''}
              </span>
              {currentPage >= khatma.totalPages && khatma.remaining > 0 && khatma.firstUnread !== null && (
                <button
                  type="button"
                  onClick={() => handleResumeReadingWird(khatma.firstUnread!)}
                  className="text-[10px] font-bold text-[#92400e] dark:text-amber-300 underline block mt-0.5 text-right cursor-pointer"
                  data-testid="khatma-remaining"
                >
                  باقي {toArabicIndic(khatma.remaining)} صفحات • إلى ص {toArabicIndic(khatma.firstUnread)}
                </button>
              )}
            </div>

            <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
              <svg className="w-10 h-10 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                <path
                  className="stroke-[#efeae0] dark:stroke-slate-700/50"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  strokeWidth="3.4"
                />
                <path
                  className="stroke-[#065f46] dark:stroke-holyEmerald-400 transition-all duration-500"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  strokeDasharray={`${Math.min(100, Math.max(0, khatmahPercentage))}, 100`}
                  strokeLinecap="round"
                  strokeWidth="3.4"
                />
              </svg>
              <span className="absolute text-[9px] font-bold text-[#1c1917] dark:text-regalGold-200 font-mono">
                {toArabicIndic(khatmahPercentage)}٪
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleResumeReadingWird()}
            className="w-full py-2 px-2.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white dark:text-obsidian-950 font-bold text-[11px] flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer mt-auto focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>مُتَابَعَةُ القِرَاءَةِ</span>
          </button>
        </div>

        {/* 2. صندوق الهدية اليومية (preserved exact box & Lottie animation) */}
        <DailyMysteryBox className="h-full" />

        {/* 3. التقدم الكلي */}
        <div className="bg-white dark:bg-obsidian-900 p-3 rounded-[18px] flex flex-col justify-between border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 h-full">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#78716c] dark:text-regalGold-300/75">
              التقدم الكلي
            </span>
            <div className="w-7 h-7 rounded-[8px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
          </div>
          <div className="my-auto py-2 text-right">
            <span className="text-xl sm:text-2xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums leading-tight block">
              {toArabicIndic(completedChallengeIds.size)}
            </span>
            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 block mt-0.5">
              تحدياً مكتملاً
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#efeae0] dark:bg-obsidian-950/80 rounded-full overflow-hidden mt-auto">
            <div
              className="h-full bg-[#065f46] dark:bg-holyEmerald-400 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, completedChallengeIds.size * 5)}%` }}
            />
          </div>
        </div>

        {/* 4. مواسم الطاعات وسنن الأيام */}
        <button
          type="button"
          onClick={() => {
            if (app?.setSelectedOccasionId) {
              app.setSelectedOccasionId(null);
            }
            if (typeof setIsOccasionsModalOpen === 'function') {
              setIsOccasionsModalOpen(true);
            }
            if (app?.setIsOccasionsModalOpen) {
              app.setIsOccasionsModalOpen(true);
            }
            if (app?.setShowIslamicOccasionsModal) {
              app.setShowIslamicOccasionsModal(true);
            }
          }}
          className="bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 p-3 rounded-[18px] flex flex-col justify-between border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 transition-colors text-right group cursor-pointer h-full focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
          title="انقر لاستعراض أقرب مواسم الطاعات وسُنن الأيام والأحاديث الواردة فيها"
        >
          <div className="flex items-center justify-between w-full gap-2">
            <span className="text-xs font-medium text-[#78716c] dark:text-regalGold-300/75">
              مواسم الطاعات
            </span>
            <div className="w-7 h-7 rounded-[8px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
              <Moon className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            </div>
          </div>
          <div className="my-auto py-2 text-right w-full">
            <span className="text-xs sm:text-[13px] font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight block truncate">
              {activeOccasion?.title || 'مواسم الطاعات والسُنن'}
            </span>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="text-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 font-medium px-1.5 py-0.5 rounded-md shrink-0">
                {activeOccasion?.timingBadge || 'سُنّة مباركة'}
              </span>
              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/70 truncate">
                {activeOccasion?.hijriDateText || ''}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between w-full mt-auto pt-1 text-[11px] font-medium text-[#92400e] dark:text-regalGold-400">
            <span>استعراض السُنن والأحاديث</span>
            <ChevronLeft className="w-4 h-4 text-[#a8a29e] shrink-0" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* 4. Quick Dhikr & Tasbih Section */}
      <div>
        <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-1 mb-1.5 mx-1.5">
          الأذكار والتسبيح
        </div>
        <section className="w-full rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden text-right">
          <div className="px-3.5 py-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-[34px] h-[34px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />
              </span>
              <h3 className="text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">
                الأذكار والتسبيح السريع
              </h3>
            </div>
            <span className="text-[11px] font-medium text-[#065f46] dark:text-regalGold-300 bg-[#d1fae5]/70 dark:bg-regalGold-500/15 px-2.5 py-0.5 rounded-lg">
              وِرد الصباح والمساء
            </span>
          </div>

          <div className="p-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <div className="rounded-2xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3 flex items-center justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">الذِّكْرُ الحَالِي:</span>
                    <span className="text-[11px] text-[#065f46] dark:text-holyEmerald-300 font-mono font-bold bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 px-1.5 py-0.5 rounded-md">
                      {toArabicIndic(dhikrIndex + 1)} / {toArabicIndic(adhkarList.length)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleNextDhikr}
                    className="text-[11px] font-medium text-[#78716c] hover:text-[#065f46] dark:text-regalGold-300/75 dark:hover:text-holyEmerald-400 flex items-center gap-0.5 transition-colors px-2 py-1 rounded-lg hover:bg-white dark:hover:bg-obsidian-800 cursor-pointer"
                    title="التبديل إلى الذكر التالي"
                  >
                    <span>الذكر التالي</span>
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={dhikrIndex}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-0.5"
                  >
                    <p className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">
                      {adhkarList[dhikrIndex]?.text}
                    </p>
                    <p className="text-[11px] text-[#065f46] dark:text-holyEmerald-400">
                      {adhkarList[dhikrIndex]?.desc}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={handleTasbihTap}
                className="flex flex-col items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white dark:bg-obsidian-900 border border-[#e7e0cc] dark:border-holyEmerald-500/40 hover:border-[#065f46] dark:hover:border-holyEmerald-400 active:scale-95 text-[#1c1917] dark:text-regalGold-100 transition-all select-none cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
                title="انقر للتسبيح"
              >
                <span className="text-xl sm:text-2xl font-bold text-[#064e3b] dark:text-holyEmerald-300 tabular-nums">
                  {toArabicIndic(tasbihCount)}
                </span>
                <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/70 font-mono -mt-0.5">
                  / ١٠٠
                </span>
              </button>
            </div>
          </div>

          {/* Morning & Evening Adhkar Rows (Settings-row style) */}
          <div className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            <button
              type="button"
              onClick={() => {
                if (app.setSelectedAdhkarCategoryId) {
                  app.setSelectedAdhkarCategoryId('morning');
                }
                setAddress('/adhkar/morning', 'adhkar');
                setView('adhkar');
              }}
              className="w-full flex items-center gap-3 px-3.5 py-3 bg-transparent text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-[-2px]"
            >
              <span className="w-[34px] h-[34px] rounded-[10px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-400 flex items-center justify-center shrink-0">
                <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
              </span>
              <span className="flex-1 text-[15px] text-[#1c1917] dark:text-regalGold-100">
                أَذْكَارُ الصَّبَاح
                <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                  ٢٣ ذكراً مأثوراً
                </span>
              </span>
              <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (app.setSelectedAdhkarCategoryId) {
                  app.setSelectedAdhkarCategoryId('evening');
                }
                setAddress('/adhkar/evening', 'adhkar');
                setView('adhkar');
              }}
              className="w-full flex items-center gap-3 px-3.5 py-3 bg-transparent text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-[-2px]"
            >
              <span className="w-[34px] h-[34px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
              </span>
              <span className="flex-1 text-[15px] text-[#1c1917] dark:text-regalGold-100">
                أَذْكَارُ المَسَاء
                <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                  حفظ وتحصين
                </span>
              </span>
              <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] shrink-0" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* 5. Daily Challenge & Activity Info */}
      <div>
        <div className="flex items-center justify-between px-1.5 mb-1.5 text-xs text-[#78716c] dark:text-regalGold-300/75">
          <span>
            آخر نشاط:{' '}
            <strong className="text-[#1c1917] dark:text-regalGold-200 font-medium">
              {lastPlayedDate
                ? lastPlayedDate === getTodayStreakDay()
                  ? 'اليوم'
                  : lastPlayedDate
                : 'لم يبدأ بعد'}
            </strong>
          </span>
          <span className="text-[11px] text-[#065f46] dark:text-holyEmerald-400 font-medium hidden sm:inline-flex items-center gap-1">
            <span>{STREAK_DEADLINE_TEXT}</span>
            <StreakFlame className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </div>

        {dailyCompleted ? (
          <div className="p-3.5 sm:p-4 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="w-[34px] h-[34px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-sm sm:text-[15px]">
                    تم إنجاز التحدي اليومي بنجاح!
                  </h4>
                  <span className="text-[11px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 font-medium px-2 py-0.5 rounded-lg">
                    مكتمل
                  </span>
                </div>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                  شعلتك مشتعلة بأمان حتى الغد. استمر في تعاهد كتاب الله.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setView('challenges')}
              className="w-full sm:w-auto px-4 py-2 bg-[#faf8f2] dark:bg-obsidian-850 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 text-[#065f46] dark:text-regalGold-200 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl font-medium text-xs transition-colors active:scale-95 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
            >
              استكشف التحديات الأخرى
            </button>
          </div>
        ) : streakInfo?.status === 'warning' ? (
          <div className="p-3.5 sm:p-4 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/50 dark:border-regalGold-500 flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="w-[34px] h-[34px] rounded-[10px] bg-[#ffedd5] dark:bg-amber-500/20 text-[#9a3412] dark:text-amber-300 flex items-center justify-center shrink-0">
                <StreakFlame className="w-[18px] h-[18px]" aria-hidden="true" />
              </div>
              <div>
                <span className="inline-block text-[10px] bg-[#fef3c7] dark:bg-amber-500/20 text-[#92400e] dark:text-amber-300 font-medium px-2 py-0.5 rounded-lg">
                  ينتهي اليوم عند منتصف الليل بتوقيت مكة: متبقي {streakInfo?.timeLeftFormatted}
                </span>
                <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-sm sm:text-[15px] mt-1">
                  شعلتك في خطر! لم تُكمل تحدي اليوم بعد
                </h4>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/80 mt-0.5">
                  {STREAK_DEADLINE_TEXT}، وإلا تنكسر السلسلة وتبدأ من جديد.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleStartDaily}
              className="w-full sm:w-auto px-4 py-2.5 bg-[#b45309] hover:bg-[#92400e] text-white font-bold text-xs sm:text-sm rounded-xl transition-colors active:scale-95 flex items-center justify-center gap-2 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#92400e] focus-visible:outline-offset-2"
            >
              <Zap className="w-4 h-4" aria-hidden="true" />
              <span>أنقذ الشعلة الآن</span>
            </button>
          </div>
        ) : (
          <div className="p-3.5 sm:p-4 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-right">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <DailyChallengeEmblem className="w-10 h-10 shrink-0" />
              <div>
                <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                  <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-sm sm:text-[15px]">
                    التحدي اليومي: إكمال الآية
                  </h4>
                  <span className="text-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 font-medium px-2 py-0.5 rounded-lg">
                    تحدي اليوم
                  </span>
                </div>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 leading-relaxed">
                  أكمل الآية الكريمة، وحافظ على اشتعال شعلتك اليومية واكسب نقاط المهارة القرآنية
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleStartDaily}
              className="w-full sm:w-auto px-4 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white font-bold text-xs sm:text-sm rounded-xl transition-colors active:scale-95 flex items-center justify-center gap-2 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
            >
              <span>ابدأ التحدي اليومي</span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* 6. Islamic Videos Quick Entry (Settings row card style) */}
      {!systemSettings.hideIslamicVideos && (
        <button
          type="button"
          onClick={() => setView('islamic_videos')}
          className="w-full p-3.5 rounded-[18px] bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 transition-colors cursor-pointer flex items-center justify-between gap-3 text-right focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
        >
          <div className="flex items-center gap-3 min-w-0">
            <VideoLibraryIcon className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-sm sm:text-[15px]">
                  المكتبة المرئية الإسلامية
                </h4>
                <span className="text-[10px] bg-[#fef3c7] dark:bg-regalGold-500/20 text-[#92400e] dark:text-regalGold-300 font-medium px-2 py-0.5 rounded-lg">
                  جديد
                </span>
              </div>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">
                روائع المقاطع الدعوية، شروحات الحديث، الفقه، والتفسير لكبار العلماء
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 text-xs font-medium text-[#065f46] dark:text-regalGold-300">
            <span className="hidden sm:inline">استعراض المرئيات</span>
            <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e]" aria-hidden="true" />
          </div>
        </button>
      )}

      {/* Google Play Tester Button at the bottom */}
      {!isNativeApp && (
        <div className="mt-2 flex items-center justify-center">
          <GooglePlayButton
            status={testerStatus}
            onClick={() => setShowGooglePlayModal(true)}
          />
        </div>
      )}
    </motion.div>
  );
};

export default HomePage;
