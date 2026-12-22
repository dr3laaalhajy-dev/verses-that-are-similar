import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Capacitor } from '@capacitor/core';
import { Quote, Copy, Share2, Check, BookOpen, X, RefreshCw } from 'lucide-react';
import { quranData } from '../services/QuranRepository';
import { normalizeQuranTashkeel } from '../utils/quranUtils';
import { normalizeArabicText } from '../utils/arabic';
import { AyahImagePicker } from './AyahImagePicker';
import { SOLO_CARD, SOLO_MUTED, SOLO_TEXT, SoloSheet, soloHelpClass } from './challenge/soloUi';

interface AyahData {
  text: string;
  surah: string;
  number: number;
  surahNumber?: number;
  tafsir: string;
}

// Clean and normalize Surah title so it renders seamlessly in UI fonts without font fallback
export const cleanSurahTitle = (surahStr: string, surahNumber?: number): string => {
  if (!surahStr) return '';
  // If surahNumber is known, get exact clean name from local quranData
  if (surahNumber && surahNumber >= 1 && surahNumber <= 114) {
    const found = quranData.find((s: any) => s.id === surahNumber);
    if (found) return `سورة ${found.name}`;
  }
  // Otherwise normalize and look up by simplified name
  const normalized = normalizeQuranTashkeel(surahStr);
  const simplified = normalizeArabicText(normalized).replace(/^سوره\s+/, '').trim();
  const found = quranData.find((s: any) => normalizeArabicText(s.name).trim() === simplified);
  if (found) return `سورة ${found.name}`;

  // Fallback: replace Quranic sukoon and ensure clean title
  return normalized.replace(/^سُورَةُ\s+/, 'سورة ');
};

// Helper to get local date string YYYY-MM-DD
const getTodayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

// Deterministic hash to map a date string consistently to a Quran ayah (1..6236)
const getDailyAyahNumber = (dateStr: string) => {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) & 0x7fffffff;
  }
  return (hash % 6236) + 1;
};

/** The Android app's WebView can neither share nor download a file without a native plugin. */
const CAN_SHARE_IMAGE = !Capacitor.isNativePlatform();

const ACTION = `${soloHelpClass(false)} flex-1 md:flex-none justify-center whitespace-nowrap`;
/** The verse keeps its own font and spacing. */
const VERSE = 'leading-relaxed text-center !font-quran font-normal !tracking-normal';
const VERSE_STYLE = { letterSpacing: '0', wordSpacing: 'normal', fontFeatureSettings: '"rlig" 1, "calt" 1' };

const DailyAyah: React.FC = () => {
  const [currentAyah, setCurrentAyah] = useState<AyahData | null>(null);
  const [copied, setCopied] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isOpen, setIsOpen] = useState(() => {
    try {
      const todayKey = getTodayKey();
      return localStorage.getItem('quran_daily_ayah_hidden_date') !== todayKey;
    } catch {
      return true;
    }
  });
  const [isTafsirModalOpen, setIsTafsirModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Body scroll lock when a window is open
  useEffect(() => {
    if (isTafsirModalOpen || isPickerOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isTafsirModalOpen, isPickerOpen]);

  const fetchAyah = async (ayahNumber: number, saveToStorage = true) => {
    try {
      const response = await fetch(`https://api.alquran.cloud/v1/ayah/${ayahNumber}/editions/quran-uthmani,ar.muyassar`);
      const json = await response.json();

      if (json.code === 200 && json.data && json.data.length === 2) {
        const surahNum = json.data[0].surah?.number;
        const cleanSurah = cleanSurahTitle(json.data[0].surah.name, surahNum);
        const ayahObj: AyahData = {
          text: normalizeQuranTashkeel(json.data[0].text),
          surah: cleanSurah,
          number: json.data[0].numberInSurah,
          surahNumber: surahNum,
          tafsir: json.data[1].text
        };
        setCurrentAyah(ayahObj);
        if (saveToStorage) {
          localStorage.setItem('quran_daily_ayah_date', getTodayKey());
          localStorage.setItem('quran_daily_ayah_data', JSON.stringify(ayahObj));
        }
        return true;
      }
    } catch (error) {
      console.error("Error fetching daily ayah from network:", error);
    }

    // Offline / fallback using local quranData
    try {
      let count = 0;
      for (const surah of quranData) {
        if (count + surah.verses.length >= ayahNumber) {
          const verseIdx = ayahNumber - count - 1;
          const verse = surah.verses[verseIdx] || surah.verses[0];
          const fallbackAyah: AyahData = {
            text: normalizeQuranTashkeel(verse.text),
            surah: `سورة ${surah.name}`,
            number: verse.id,
            surahNumber: surah.id,
            tafsir: 'تفسير الآية متاح عبر المصحف الشريف.'
          };
          setCurrentAyah(fallbackAyah);
          if (saveToStorage) {
            localStorage.setItem('quran_daily_ayah_date', getTodayKey());
            localStorage.setItem('quran_daily_ayah_data', JSON.stringify(fallbackAyah));
          }
          return true;
        }
        count += surah.verses.length;
      }
    } catch (e) {
      console.error("Local fallback error:", e);
    }
    return false;
  };

  useEffect(() => {
    const loadDailyAyah = async () => {
      const todayKey = getTodayKey();
      try {
        const cachedDate = localStorage.getItem('quran_daily_ayah_date');
        const cachedData = localStorage.getItem('quran_daily_ayah_data');

        if (cachedDate === todayKey && cachedData) {
          const parsed = JSON.parse(cachedData);
          parsed.text = normalizeQuranTashkeel(parsed.text);
          parsed.surah = cleanSurahTitle(parsed.surah, parsed.surahNumber);
          setCurrentAyah(parsed);
          setLoading(false);
          return;
        }

        const ayahNumber = getDailyAyahNumber(todayKey);
        await fetchAyah(ayahNumber, true);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };

    loadDailyAyah();
  }, []);

  const handleNextAyah = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    const newAyahNum = Math.floor(Math.random() * 6236) + 1;
    await fetchAyah(newAyahNum, true);
    setIsRefreshing(false);
  };

  const handleHide = () => {
    setIsOpen(false);
    try {
      localStorage.setItem('quran_daily_ayah_hidden_date', getTodayKey());
    } catch (e) {
      console.error(e);
    }
  };

  const handleCopy = () => {
    if (!currentAyah) return;
    const surahTitle = cleanSurahTitle(currentAyah.surah, currentAyah.surahNumber);
    const shareText = `"${currentAyah.text}"\n${surahTitle} - آية ${currentAyah.number}\n\nتطبيق متين`;
    navigator.clipboard.writeText(shareText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) return null;
  if (!currentAyah) return null;

  const reference = `${cleanSurahTitle(currentAyah.surah, currentAyah.surahNumber)} • آية ${currentAyah.number}`;

  return (
    <>
      <div data-refresh-hides className="sticky top-[52px] sm:top-[60px] md:top-[56px] z-30 w-full max-w-5xl mx-auto px-3 sm:px-6 py-2 pointer-events-none" dir="rtl">
        <AnimatePresence>
          {isOpen ? (
            <motion.div
              key="expanded"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              data-daily-ayah
              className={`pointer-events-auto w-full p-3.5 shadow-lg flex flex-col gap-3 ${SOLO_CARD}`}
            >
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 bg-[#d1fae5] text-[#065f46] dark:bg-obsidian-800 dark:text-emerald-300">
                  <Quote className="w-[18px] h-[18px]" />
                </span>
                <div className="flex-1 min-w-0">
                  <b className={`block text-[15px] font-medium ${SOLO_TEXT}`}>آية اليوم</b>
                  <span className={`block text-xs mt-0.5 ${SOLO_MUTED}`}>{reference}</span>
                </div>
                <button
                  type="button"
                  onClick={handleHide}
                  aria-label="إخفاء لهذا اليوم"
                  title="إخفاء لهذا اليوم"
                  className="w-8 h-8 rounded-full bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 text-[#78716c] dark:text-regalGold-300/75 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <AnimatePresence mode="wait">
                <motion.h2
                  key={currentAyah.text}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className={`!text-lg md:!text-xl lg:!text-2xl ${SOLO_TEXT} ${VERSE}`}
                  style={VERSE_STYLE}
                >
                  {currentAyah.text}
                </motion.h2>
              </AnimatePresence>

              <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                <button type="button" onClick={() => setIsTafsirModalOpen(true)} className={ACTION}>
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                  <span>التفسير</span>
                </button>
                <button type="button" onClick={handleNextAyah} disabled={isRefreshing} title="إظهار آية أخرى" className={ACTION}>
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>آية أخرى</span>
                </button>
                <button type="button" onClick={handleCopy} className={ACTION}>
                  {copied
                    ? <Check className="w-4 h-4 text-[#065f46] dark:text-emerald-300" aria-hidden="true" />
                    : <Copy className="w-4 h-4" aria-hidden="true" />}
                  <span>نسخ</span>
                </button>
                {CAN_SHARE_IMAGE && (
                  <button
                    type="button"
                    onClick={() => setIsPickerOpen(true)}
                    disabled={isRefreshing}
                    aria-label="مشاركة كصورة"
                    title="مشاركة كصورة"
                    className="h-9 px-2 md:px-3 flex-1 md:flex-none justify-center whitespace-nowrap rounded-xl text-xs font-medium flex items-center gap-1.5 bg-[#064e3b] hover:bg-[#065f46] text-white active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    <span>مشاركة</span>
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <div className="flex justify-start pointer-events-auto">
              <motion.button
                key="minimized"
                type="button"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                onClick={() => setIsOpen(true)}
                className={`h-9 px-3 rounded-xl border-[0.5px] text-xs font-medium flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95 transition-all bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 ${SOLO_TEXT}`}
                title="عرض آية اليوم"
              >
                <Quote className="w-4 h-4 text-[#065f46] dark:text-emerald-300" aria-hidden="true" />
                <span>آية اليوم</span>
              </motion.button>
            </div>
          )}
        </AnimatePresence>
      </div>

      {isPickerOpen && (
        <AyahImagePicker
          ayah={{
            text: currentAyah.text,
            surahTitle: cleanSurahTitle(currentAyah.surah, currentAyah.surahNumber),
            number: currentAyah.number,
          }}
          onClose={() => setIsPickerOpen(false)}
        />
      )}

      {isTafsirModalOpen && (
        <SoloSheet title="التفسير الميسر" icon={<BookOpen className="w-[18px] h-[18px]" />} onClose={() => setIsTafsirModalOpen(false)}>
          <p className={`!text-xl md:!text-2xl mt-3 ${SOLO_TEXT} ${VERSE}`} style={VERSE_STYLE}>{currentAyah.text}</p>
          <p className={`text-xs text-center mt-2 ${SOLO_MUTED}`}>{reference}</p>
          <p className={`mt-4 p-3.5 rounded-2xl border-[0.5px] text-base leading-relaxed bg-[#faf8f2] border-[#e7e0cc] dark:bg-obsidian-850 dark:border-regalGold-500/20 ${SOLO_TEXT}`}>
            {currentAyah.tafsir}
          </p>
        </SoloSheet>
      )}
    </>
  );
};

export default DailyAyah;
