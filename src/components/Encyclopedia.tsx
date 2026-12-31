import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  Globe,
  PenLine,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Layers,
  FileText,
  CheckCircle2,
  Search,
  Check,
  RefreshCw,
  X
} from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { quranData } from '../services/QuranRepository';
import { normalizeArabicText } from '../utils/arabic';
import { useBackLayer } from '../lib/backLayers';
import { useAskedPart } from '../lib/askedPart';

interface EncyclopediaProps {
  onBack: () => void;
  darkMode?: boolean;
}

const SECTION_OPTIONS = [
  { id: 'similar', label: 'المتشابهات القرآنية', icon: Layers },
  { id: 'tafsir', label: 'التفاسير المعتمدة', icon: BookOpen },
  { id: 'meanings', label: 'معاني الكلمات', icon: FileText },
  { id: 'e3rab', label: 'إعراب الآيات', icon: PenLine },
  { id: 'qiraat', label: 'القراءات القرآنية', icon: Globe },
  { id: 'asbab', label: 'أسباب النزول', icon: CheckCircle2 },
] as const;

function formatAyahCount(count: number): string {
  if (count === 1) return 'آية واحدة';
  if (count === 2) return 'آيتان';
  if (count >= 3 && count <= 10) return `${count} آيات`;
  return `${count} آية`;
}

function surahRevelationLabel(type?: string): string {
  return type === 'medinan' ? 'مدنية' : 'مكية';
}

const QURANPEDIA_EMBED_ORIGIN = 'https://api.quranpedia.net';
const DEFAULT_IFRAME_HEIGHT = 780;

const Encyclopedia: React.FC<EncyclopediaProps> = ({ onBack, darkMode = false }) => {
  const isNative = Capacitor.isNativePlatform();

  const [selectedSurahId, setSelectedSurahId] = useState<number>(2); // Default to Al-Baqarah
  const [selectedAyahNumber, setSelectedAyahNumber] = useState<number>(255); // Default to Ayat al-Kursi
  const [activeType, setActiveType] = useState<string>('similar');
  const [isLoadingIframe, setIsLoadingIframe] = useState<boolean>(true);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [iframeHeight, setIframeHeight] = useState<number>(DEFAULT_IFRAME_HEIGHT);

  // Searchable Surah picker state
  const [isSurahMenuOpen, setIsSurahMenuOpen] = useState<boolean>(false);
  useBackLayer(isSurahMenuOpen, () => setIsSurahMenuOpen(false));
  const [surahSearch, setSurahSearch] = useState<string>('');
  const surahPickerRef = useRef<HTMLDivElement>(null);
  const surahSearchInputRef = useRef<HTMLInputElement>(null);

  const currentSurah = quranData.find((s) => s.id === selectedSurahId) || quranData[0];
  const maxAyahs = currentSurah?.verses?.length || 286;
  const currentVerse = currentSurah?.verses?.find((v: any) => Number(v.id) === selectedAyahNumber) || currentSurah?.verses?.[0];
  const activeOption = SECTION_OPTIONS.find((opt) => opt.id === activeType) || SECTION_OPTIONS[0];
  const ActiveContentIcon = activeOption.icon;

  // Listen to QuranPedia's ResizeObserver postMessage so Search Controls, full Ayah, and QuranPedia scroll together seamlessly
  useEffect(() => {
    const handleEmbedMessage = (event: MessageEvent) => {
      if (event.origin !== QURANPEDIA_EMBED_ORIGIN) return;
      const payload = event.data;
      if (
        payload &&
        typeof payload === 'object' &&
        payload.source === 'quranpedia-embed' &&
        payload.type === 'resize'
      ) {
        const nextHeight = Number(payload.height);
        if (Number.isFinite(nextHeight) && nextHeight > 0) {
          setIframeHeight(Math.max(520, Math.ceil(nextHeight) + 16));
        }
      }
    };
    window.addEventListener('message', handleEmbedMessage);
    return () => window.removeEventListener('message', handleEmbedMessage);
  }, []);

  const filteredSurahs = useMemo(() => {
    const raw = surahSearch.trim();
    if (!raw) return quranData;
    const normQuery = normalizeArabicText(raw).replace(/^سورة\s+/, '').trim();
    return quranData.filter((s: any) => {
      if (String(s.id) === raw) return true;
      const normName = normalizeArabicText(s.name || '');
      return normName.includes(normQuery);
    });
  }, [surahSearch]);

  // Close Surah picker on outside pointerdown or Escape
  useEffect(() => {
    if (!isSurahMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (surahPickerRef.current && !surahPickerRef.current.contains(e.target as Node)) {
        setIsSurahMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSurahMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isSurahMenuOpen]);

  useEffect(() => {
    if (isSurahMenuOpen) {
      const id = window.setTimeout(() => surahSearchInputRef.current?.focus(), 20);
      return () => window.clearTimeout(id);
    }
  }, [isSurahMenuOpen]);

  const handleSurahChange = (newSurahId: number) => {
    const clampedSurah = Math.max(1, Math.min(114, newSurahId));
    setSelectedSurahId(clampedSurah);
    setSelectedAyahNumber(1);
    setIsLoadingIframe(true);
    setIframeHeight(DEFAULT_IFRAME_HEIGHT);
    setIsSurahMenuOpen(false);
    setSurahSearch('');
  };

  const handleAyahChange = (newAyah: number) => {
    const clamped = Math.max(1, Math.min(maxAyahs, newAyah));
    setSelectedAyahNumber(clamped);
    setIsLoadingIframe(true);
    setIframeHeight(DEFAULT_IFRAME_HEIGHT);
  };

  const handleContentTypeChange = (newType: string) => {
    setActiveType(newType);
    setIsLoadingIframe(true);
    setIframeHeight(DEFAULT_IFRAME_HEIGHT);
  };

  useAskedPart('encyclopedia', (id) => { if (SECTION_OPTIONS.some((o) => o.id === id)) handleContentTypeChange(id); });

  const handleReloadEmbed = () => {
    setIsLoadingIframe(true);
    setIframeHeight(DEFAULT_IFRAME_HEIGHT);
    setReloadNonce((n) => n + 1);
  };

  const handleOpenExternal = async () => {
    const url = `https://quranpedia.net/surah/${selectedSurahId}?ayah_id=${selectedAyahNumber}`;
    try {
      if (isNative) {
        await Browser.open({
          url,
          presentationStyle: 'fullscreen',
          toolbarColor: darkMode ? '#181d21' : '#064e3b',
        });
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  // Embed URL using Quranpedia's official iframe-enabled API endpoint
  const embedUrl = `https://api.quranpedia.net/embed?surah=${selectedSurahId}&ayah=${selectedAyahNumber}&type=${activeType}&theme=${darkMode ? 'dark' : 'light'}&primary=064e3b`;

  return (
    <div
      className="w-full flex-1 min-h-0 flex flex-col overflow-hidden text-[#1c1917] dark:text-regalGold-100 transition-colors"
      dir="rtl"
    >
      {/* Fixed Encyclopedia Title Card */}
      <div className="shrink-0 w-full max-w-5xl mx-auto px-3 sm:px-6 pt-2.5 sm:pt-3 pb-2">
        <div
          className={`p-2.5 sm:p-3.5 rounded-[18px] border-[0.5px] flex items-center justify-between gap-2 transition-colors ${
            darkMode
              ? 'bg-obsidian-900 border-regalGold-500/20'
              : 'bg-white border-[#e7e0cc]'
          }`}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-bold border transition-all active:scale-95 shrink-0 cursor-pointer ${
                darkMode
                  ? 'bg-obsidian-800 border-regalGold-500/20 text-regalGold-200 hover:bg-obsidian-700'
                  : 'bg-[#faf8f2] border-[#e7e0cc] text-[#44403c] hover:bg-[#f5f0e4]'
              }`}
            >
              <ArrowRight className="w-4 h-4" />
              <span className="hidden sm:inline">العودة للمكتبة</span>
              <span className="sm:hidden">رجوع</span>
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  darkMode
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-[#ecfdf5] border-[#a7f3d0] text-[#064e3b]'
                }`}
              >
                <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <h1
                  className={`text-sm sm:text-base font-black truncate ${
                    darkMode ? 'text-regalGold-100' : 'text-[#1c1917]'
                  }`}
                >
                  الموسوعة القرآنية
                </h1>
                <p
                  className={`text-[10px] sm:text-xs font-medium truncate ${
                    darkMode ? 'text-regalGold-300/75' : 'text-[#78716c]'
                  }`}
                >
                  موسوعة المتشابهات وعلوم القرآن عبر QuranPedia
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleReloadEmbed}
              aria-label="تحديث محتوى الموسوعة"
              title="تحديث المحتوى"
              className={`p-2 rounded-xl border transition-all active:scale-95 cursor-pointer ${
                darkMode
                  ? 'bg-obsidian-800 border-regalGold-500/20 text-regalGold-200 hover:bg-obsidian-700'
                  : 'bg-[#faf8f2] border-[#e7e0cc] text-[#57534e] hover:bg-[#f5f0e4]'
              }`}
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingIframe ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleOpenExternal}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold text-xs transition-all active:scale-95 cursor-pointer ${
                darkMode
                  ? 'bg-obsidian-800 border-regalGold-500/25 text-emerald-300 hover:bg-obsidian-700'
                  : 'bg-[#064e3b] border-[#064e3b] text-white hover:bg-[#053f30]'
              }`}
              title="فتح في نافذة متصفح مستقلة"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">نافذة خارجية</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unified Scroll Area: Search Controls + Full Unclipped Tafsir Ayah + QuranPedia scroll together */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-clip">
        <div className="w-full max-w-5xl mx-auto px-3 sm:px-6 pb-4 space-y-2.5">
          {/* Search Controls */}
          <section
            aria-label="أدوات البحث في الموسوعة"
            className={`p-2.5 sm:p-3.5 rounded-[18px] border-[0.5px] transition-colors ${
              darkMode
                ? 'bg-obsidian-900 border-regalGold-500/20'
                : 'bg-white border-[#e7e0cc]'
            }`}
          >
          <div className="grid grid-cols-12 gap-2 sm:gap-3 items-end">
            {/* 1. Surah Selector (Enhanced Display & Searchable Dropdown) */}
            <div className="col-span-12 md:col-span-5 flex flex-col gap-1 relative" ref={surahPickerRef}>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="encyclopedia-surah-trigger"
                  className={`text-xs font-bold ${
                    darkMode ? 'text-regalGold-300/80' : 'text-[#57534e]'
                  }`}
                >
                  السورة (114 سورة)
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleSurahChange(selectedSurahId - 1)}
                    disabled={selectedSurahId <= 1}
                    title="السورة السابقة"
                    aria-label="السورة السابقة"
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer ${
                      darkMode
                        ? 'bg-obsidian-800 border-regalGold-500/20 text-regalGold-200 hover:bg-obsidian-700'
                        : 'bg-[#faf8f2] border-[#e7e0cc] text-[#57534e] hover:bg-[#f1ece0]'
                    }`}
                  >
                    السابقة
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSurahChange(selectedSurahId + 1)}
                    disabled={selectedSurahId >= 114}
                    title="السورة التالية"
                    aria-label="السورة التالية"
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer ${
                      darkMode
                        ? 'bg-obsidian-800 border-regalGold-500/20 text-regalGold-200 hover:bg-obsidian-700'
                        : 'bg-[#faf8f2] border-[#e7e0cc] text-[#57534e] hover:bg-[#f1ece0]'
                    }`}
                  >
                    التالية
                  </button>
                </div>
              </div>

              <button
                id="encyclopedia-surah-trigger"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isSurahMenuOpen}
                onClick={() => setIsSurahMenuOpen((prev) => !prev)}
                className={`w-full min-h-10 sm:min-h-11 py-1 px-2.5 sm:px-3 rounded-xl border flex items-center justify-between gap-2 text-right transition-all cursor-pointer ${
                  darkMode
                    ? 'bg-obsidian-850 border-regalGold-500/25 hover:border-emerald-500/60 text-regalGold-100'
                    : 'bg-[#faf8f2] border-[#e7e0cc] hover:border-[#064e3b] hover:bg-white text-[#1c1917]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                      darkMode
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-[#064e3b] text-white'
                    }`}
                  >
                    {currentSurah.id}
                  </span>
                  <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                    <span className="font-black text-sm truncate">سورة {currentSurah.name}</span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${
                        darkMode
                          ? 'bg-obsidian-800 text-regalGold-300'
                          : 'bg-[#f1ece0] text-[#57534e]'
                      }`}
                    >
                      {surahRevelationLabel(currentSurah.type)} • {formatAyahCount(maxAyahs)}
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                    isSurahMenuOpen ? 'rotate-180' : ''
                  } ${darkMode ? 'text-regalGold-300' : 'text-[#78716c]'}`}
                />
              </button>

              {isSurahMenuOpen && (
                <div
                  role="listbox"
                  aria-label="قائمة سور القرآن الكريم"
                  className={`absolute top-full right-0 left-0 mt-1.5 z-50 rounded-2xl border shadow-2xl overflow-hidden ${
                    darkMode
                      ? 'bg-obsidian-900 border-regalGold-500/25'
                      : 'bg-white border-[#e7e0cc]'
                  }`}
                >
                  <div
                    className={`p-2.5 border-b ${
                      darkMode ? 'border-regalGold-500/15 bg-obsidian-850' : 'border-[#efeae0] bg-[#faf8f2]'
                    }`}
                  >
                    <div className="relative">
                      <Search
                        className={`w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 ${
                          darkMode ? 'text-regalGold-300/70' : 'text-[#78716c]'
                        }`}
                      />
                      <input
                        ref={surahSearchInputRef}
                        type="text"
                        value={surahSearch}
                        onChange={(e) => setSurahSearch(e.target.value)}
                        placeholder="ابحث باسم السورة أو رقمها..."
                        className={`w-full pr-9 pl-8 py-2 rounded-xl text-xs sm:text-sm font-bold border outline-none ${
                          darkMode
                            ? 'bg-obsidian-900 border-regalGold-500/20 text-regalGold-100 placeholder:text-regalGold-300/50 focus:border-emerald-500'
                            : 'bg-white border-[#e7e0cc] text-[#1c1917] placeholder:text-[#a8a29e] focus:border-[#064e3b]'
                        }`}
                      />
                      {surahSearch && (
                        <button
                          type="button"
                          onClick={() => setSurahSearch('')}
                          aria-label="مسح البحث"
                          className={`absolute left-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer ${
                            darkMode ? 'text-regalGold-300 hover:text-white' : 'text-[#78716c] hover:text-[#1c1917]'
                          }`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
                    {filteredSurahs.length === 0 ? (
                      <p
                        className={`text-center py-6 text-xs font-bold ${
                          darkMode ? 'text-regalGold-300/70' : 'text-[#78716c]'
                        }`}
                      >
                        لا توجد سورة مطابقة للبحث
                      </p>
                    ) : (
                      filteredSurahs.map((s: any) => {
                        const isSelected = s.id === selectedSurahId;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => handleSurahChange(s.id)}
                            className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-right transition-colors cursor-pointer ${
                              isSelected
                                ? darkMode
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-[#ecfdf5] text-[#064e3b]'
                                : darkMode
                                  ? 'text-regalGold-100 hover:bg-obsidian-800'
                                  : 'text-[#1c1917] hover:bg-[#faf8f2]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-[#064e3b] text-white'
                                    : darkMode
                                      ? 'bg-obsidian-800 text-regalGold-300'
                                      : 'bg-[#f5f0e4] text-[#57534e]'
                                }`}
                              >
                                {s.id}
                              </span>
                              <span className="font-bold text-sm truncate">سورة {s.name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                                  darkMode
                                    ? 'bg-obsidian-800 text-regalGold-300/80'
                                    : 'bg-[#f5f5f4] text-[#57534e]'
                                }`}
                              >
                                {surahRevelationLabel(s.type)} • {formatAyahCount(s.verses.length)}
                              </span>
                              {isSelected && <Check className="w-4 h-4 shrink-0" />}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Content Type Dropdown (نوع المحتوى المطلوب - قائمة منسدلة) */}
            <div className="col-span-7 md:col-span-4 flex flex-col gap-1 min-w-0">
              <label
                htmlFor="encyclopedia-content-type"
                className={`text-[11px] sm:text-xs font-bold truncate ${
                  darkMode ? 'text-regalGold-300/80' : 'text-[#57534e]'
                }`}
              >
                نوع المحتوى المطلوب
              </label>
              <div className="relative">
                <ActiveContentIcon
                  aria-hidden="true"
                  className={`w-4 h-4 absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 pointer-events-none z-10 ${
                    darkMode ? 'text-emerald-400' : 'text-[#064e3b]'
                  }`}
                />
                <select
                  id="encyclopedia-content-type"
                  name="contentType"
                  value={activeType}
                  onChange={(e) => handleContentTypeChange(e.target.value)}
                  className={`encyclopedia-select ${darkMode ? 'is-dark' : ''} w-full h-10 sm:h-11 pr-8 sm:pr-9 pl-2 sm:pl-3 rounded-xl font-bold text-xs sm:text-sm border outline-none transition-all cursor-pointer ${
                    darkMode
                      ? 'bg-obsidian-850 border-regalGold-500/25 text-regalGold-100 focus:border-emerald-500'
                      : 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917] focus:border-[#064e3b] focus:bg-white'
                  }`}
                >
                  {SECTION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 3. Ayah Number Stepper */}
            <div className="col-span-5 md:col-span-3 flex flex-col gap-1 min-w-0">
              <label
                htmlFor="encyclopedia-ayah-input"
                className={`text-[11px] sm:text-xs font-bold truncate ${
                  darkMode ? 'text-regalGold-300/80' : 'text-[#57534e]'
                }`}
              >
                رقم الآية (1 - {maxAyahs})
              </label>
              <div className="flex items-center gap-1 sm:gap-1.5 h-10 sm:h-11">
                <button
                  type="button"
                  onClick={() => handleAyahChange(selectedAyahNumber - 1)}
                  disabled={selectedAyahNumber <= 1}
                  className={`h-10 sm:h-11 w-9 sm:w-10 rounded-xl border flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shrink-0 cursor-pointer ${
                    darkMode
                      ? 'bg-obsidian-850 border-regalGold-500/25 text-regalGold-200 hover:bg-obsidian-800'
                      : 'bg-[#faf8f2] border-[#e7e0cc] text-[#44403c] hover:bg-[#f1ece0]'
                  }`}
                  title="الآية السابقة"
                  aria-label="الآية السابقة"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <input
                  id="encyclopedia-ayah-input"
                  type="number"
                  min={1}
                  max={maxAyahs}
                  value={selectedAyahNumber}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val)) handleAyahChange(val);
                  }}
                  onFocus={(e) => {
                    e.target.select();
                  }}
                  onBlur={(e) => {
                    if (e.target.value === '' || Number(e.target.value) < 1) {
                      handleAyahChange(1);
                    }
                  }}
                  className={`flex-1 min-w-0 h-10 sm:h-11 rounded-xl text-center font-black text-sm sm:text-base border outline-none transition-all ${
                    darkMode
                      ? 'bg-obsidian-850 border-regalGold-500/25 text-emerald-400 focus:border-emerald-500'
                      : 'bg-[#faf8f2] border-[#e7e0cc] text-[#064e3b] focus:border-[#064e3b] focus:bg-white'
                  }`}
                />

                <button
                  type="button"
                  onClick={() => handleAyahChange(selectedAyahNumber + 1)}
                  disabled={selectedAyahNumber >= maxAyahs}
                  className={`h-10 sm:h-11 w-9 sm:w-10 rounded-xl border flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shrink-0 cursor-pointer ${
                    darkMode
                      ? 'bg-obsidian-850 border-regalGold-500/25 text-regalGold-200 hover:bg-obsidian-800'
                      : 'bg-[#faf8f2] border-[#e7e0cc] text-[#44403c] hover:bg-[#f1ece0]'
                  }`}
                  title="الآية التالية"
                  aria-label="الآية التالية"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

          {/* Show full Ayah without clipping only in Tafsir because QuranPedia omits the Ayah text in tafsir view */}
          {activeType === 'tafsir' && currentVerse?.text && (
            <p
              aria-label="نص الآية للتفسير"
              className={`font-quran text-base sm:text-xl leading-loose px-3.5 py-2.5 rounded-[18px] border-[0.5px] transition-colors ${
                darkMode
                  ? 'bg-obsidian-900 border-regalGold-500/20 text-regalGold-100'
                  : 'bg-white border-[#e7e0cc] text-[#1c1917]'
              }`}
            >
              ﴿{currentVerse.text}﴾
            </p>
          )}

          {/* Open QuranPedia Frame: full card width on desktop & mobile, expands dynamically with unified scroll */}
          <div className="relative w-full min-w-0">
            {isLoadingIframe && (
              <div className="absolute inset-x-0 top-0 h-[420px] z-10 flex flex-col items-center justify-center gap-3 backdrop-blur-xs">
                <div className="w-10 h-10 border-4 border-[#064e3b] dark:border-emerald-400 border-t-transparent rounded-full animate-spin" />
                <p
                  className={`text-xs sm:text-sm font-bold ${
                    darkMode ? 'text-emerald-300' : 'text-[#064e3b]'
                  }`}
                >
                  جاري تحميل {activeOption.label} — سورة {currentSurah.name}...
                </p>
              </div>
            )}

            <iframe
              key={`${embedUrl}&reload=${reloadNonce}`}
              src={embedUrl}
              aria-label={`موسوعة المتشابهات - سورة ${currentSurah.name} آية ${selectedAyahNumber}`}
              width="100%"
              scrolling="auto"
              style={{
                width: '100%',
                minWidth: '100%',
                maxWidth: '100%',
                height: `${iframeHeight}px`,
                display: 'block',
                border: 0,
              }}
              onLoad={() => setIsLoadingIframe(false)}
              allow="fullscreen"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Encyclopedia;
