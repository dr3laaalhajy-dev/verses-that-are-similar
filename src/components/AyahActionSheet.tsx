import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  BookOpen,
  Layers,
  Volume2,
  Copy,
  Check,
  Play,
  Pause,
  ChevronLeft,
  BookMarked,
} from 'lucide-react';
import {
  getSurahName,
  getAyahText,
  getAyahTafseer,
  findSimilarAyahs,
  getAyahAudioUrl,
  RECITERS,
  SimilarAyah,
} from '../services/AyahSelectionService';
import { getPageNumber, juzStartPages } from '../services/PageRepository';
import { stopAyahAudio } from '../lib/ayahAudio';
import { renderQuranText } from '../utils/quranUtils';
import { useBackLayer } from '../lib/backLayers';

interface AyahActionSheetProps {
  selectedAyah: { surah: number; ayah: number };
  onClose: () => void;
  onNavigateToPage?: (page: number) => void;
  onOpenEncyclopedia?: (surah: number, ayah: number) => void;
  darkMode: boolean;
}

// The look of the settings screen: white cards on the app background, thin borders, soft tiles.
const CARD = 'bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800';
const DIVIDED = 'overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800';
const ROW =
  'w-full px-3.5 py-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-zinc-800/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#064e3b]';
const ROUND_BUTTON =
  'w-9 h-9 rounded-full bg-white dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all';
const GROUP_NOTE = 'mt-2.5 mx-1.5 text-xs text-[#78716c] dark:text-zinc-400';
const GREEN_TONE = 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-950/60 dark:text-emerald-300';
const GOLD_TONE = 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-950/60 dark:text-amber-300';

type TabType = 'tafseer' | 'mutashabihat' | 'audio';

export const AyahActionSheet: React.FC<AyahActionSheetProps> = ({
  selectedAyah,
  onClose,
  onNavigateToPage,
  onOpenEncyclopedia,
  darkMode,
}) => {
  useBackLayer(true, onClose);
  const [activeTab, setActiveTab] = useState<TabType>('tafseer');
  const [copied, setCopied] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [selectedReciter, setSelectedReciter] = useState('alafasy');
  const [audioProgress, setAudioProgress] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const { surah, ayah } = selectedAyah;
  const surahName = getSurahName(surah);
  const ayahText = getAyahText(surah, ayah);
  const tafseerText = getAyahTafseer(surah, ayah);
  const pageNumber = getPageNumber(surah, ayah);
  const [similarAyahs, setSimilarAyahs] = useState<SimilarAyah[]>([]);

  // The juz of the page, as in the bar of the Mushaf page
  let juzNumber = 30;
  while (juzNumber > 1 && pageNumber < juzStartPages[juzNumber]) juzNumber--;

  // Load similar ayahs
  useEffect(() => {
    const list = findSimilarAyahs(surah, ayah);
    setSimilarAyahs(list);
  }, [surah, ayah]);

  // Each ayah and reciter starts silent; the sound stops on a change and when the window closes
  useEffect(() => {
    setIsPlaying(false);
    setAudioLoading(false);
    setAudioProgress(0);
    setAudioError(false);
    return () => {
      stopAyahAudio(audioRef.current);
      audioRef.current = null;
    };
  }, [surah, ayah, selectedReciter]);

  const toggleAudio = () => {
    if (isPlaying) {
      audioRef.current?.pause();
      setIsPlaying(false);
      return;
    }

    setAudioLoading(true);
    setAudioError(false);

    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.onended = () => {
        setIsPlaying(false);
        setAudioProgress(0);
      };
      audioRef.current.ontimeupdate = () => {
        if (audioRef.current && audioRef.current.duration) {
          setAudioProgress(
            (audioRef.current.currentTime / audioRef.current.duration) * 100
          );
        }
      };
      audioRef.current.onerror = () => {
        setAudioLoading(false);
        setIsPlaying(false);
        setAudioError(true);
      };
    }

    const audioUrl = getAyahAudioUrl(surah, ayah, selectedReciter);
    const audio = audioRef.current;
    audio.src = audioUrl;

    audio
      .play()
      .then(() => {
        if (audioRef.current !== audio) return;
        setAudioLoading(false);
        setIsPlaying(true);
      })
      .catch(() => {
        if (audioRef.current !== audio) return;
        setAudioLoading(false);
        setIsPlaying(false);
        setAudioError(true);
      });
  };

  const handleCopy = () => {
    const textToCopy = `﴿ ${ayahText} ﴾\n[${surahName}: ${ayah}]`;
    navigator.clipboard.writeText(textToCopy).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const tabs: { id: TabType; label: string; icon: typeof BookOpen; count?: number }[] = [
    { id: 'tafseer', label: 'التفسير الميسر', icon: BookOpen },
    { id: 'mutashabihat', label: 'المتشابهات', icon: Layers, count: similarAyahs.length },
    { id: 'audio', label: 'الاستماع', icon: Volume2 },
  ];

  return (
    <div
      data-page-lock
      role="dialog"
      aria-label={`سورة ${surahName}، الآية ${ayah}`}
      onClick={(e) => e.stopPropagation()}
      className={`${darkMode ? 'dark ' : ''}fixed bottom-0 inset-x-0 sm:max-w-2xl sm:mx-auto z-[999] rounded-t-[20px] border-t-[0.5px] sm:border-x-[0.5px] border-[#e7e0cc] dark:border-zinc-800 bg-[#faf8f2] dark:bg-[#151518] shadow-[0_-8px_30px_rgba(0,0,0,0.12)] animate-in slide-in-from-bottom duration-300 max-h-[72dvh] flex flex-col text-right`}
      style={{ direction: 'rtl' }}
    >
      {/* Which ayah, copy, close */}
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-2.5">
        <span className={`min-w-[38px] h-[38px] px-1.5 rounded-[11px] text-[15px] font-bold flex items-center justify-center shrink-0 ${GREEN_TONE}`}>
          {ayah}
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-medium text-[#1c1917] dark:text-zinc-100 truncate">سورة {surahName}</h3>
          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">
            الآية {ayah} · الجزء {juzNumber} · الصفحة {pageNumber}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'تم نسخ الآية' : 'نسخ نص الآية'}
          title="نسخ نص الآية"
          className={`${ROUND_BUTTON} ${copied ? 'text-[#065f46] dark:text-emerald-400' : ''}`}
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        </button>
        <button type="button" onClick={onClose} aria-label="إغلاق" title="إغلاق" className={ROUND_BUTTON}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain flex-1 min-h-0">
        <div className={`${CARD} px-4 py-3 text-center`}>
          <div className="quran-text text-lg sm:text-xl leading-[1.9] text-[#1c1917] dark:text-zinc-100 select-text">
            {renderQuranText(ayahText)}
          </div>
        </div>

        {/* Tabs: stay in view while the text under them scrolls */}
        <div className="sticky top-0 z-10 py-2.5 bg-[#faf8f2] dark:bg-[#151518]">
          <div role="tablist" className={`${CARD} p-1 flex gap-1`}>
            {tabs.map(({ id, label, icon: Icon, count }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(id)}
                  className={`flex-auto min-h-10 px-1.5 rounded-xl text-[13px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#064e3b] ${
                    active
                      ? 'bg-[#064e3b] dark:bg-emerald-700 text-white'
                      : 'text-[#57534e] dark:text-zinc-300 hover:bg-[#faf8f2] dark:hover:bg-zinc-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  {!!count && (
                    <span className={`min-w-5 h-5 px-1 rounded-full text-[11px] flex items-center justify-center ${active ? 'bg-white/20' : GOLD_TONE}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === 'tafseer' && (
          <div className="animate-in fade-in duration-200">
            <p className={`${CARD} px-4 py-3.5 text-[15px] leading-loose text-[#1c1917] dark:text-zinc-100 select-text`}>{tafseerText}</p>
            <p className={GROUP_NOTE}>التفسير الميسر، مجمع الملك فهد. يعمل بلا إنترنت.</p>
          </div>
        )}

        {activeTab === 'mutashabihat' && (
          <div className="animate-in fade-in duration-200">
            {similarAyahs.length > 0 ? (
              <>
                <p className={`${GROUP_NOTE} mt-0 mb-1.5`}>آيات تبدأ بالبداية نفسها</p>
                <div className={`${CARD} ${DIVIDED}`}>
                  {similarAyahs.map((sim, idx) => (
                    <button
                      key={`${sim.surahNumber}_${sim.ayahNumber}_${idx}`}
                      type="button"
                      disabled={!onNavigateToPage}
                      onClick={() => {
                        onNavigateToPage?.(sim.page);
                        onClose();
                      }}
                      className={`${ROW} block`}
                    >
                      <span className="flex items-center gap-1 text-xs text-[#78716c] dark:text-zinc-400">
                        <span className="flex-1 font-medium text-[#065f46] dark:text-emerald-400">
                          سورة {sim.surahName} · الآية {sim.ayahNumber}
                        </span>
                        <span>صفحة {sim.page}</span>
                        <ChevronLeft className="w-4 h-4 text-[#a8a29e] dark:text-zinc-500" aria-hidden="true" />
                      </span>
                      <span className="quran-text block mt-1 text-lg leading-[1.9] text-[#1c1917] dark:text-zinc-100">
                        {renderQuranText(sim.text)}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className={`${CARD} px-4 py-6 text-center`}>
                <span className={`w-10 h-10 mx-auto rounded-xl flex items-center justify-center ${GREEN_TONE}`}>
                  <BookMarked className="w-5 h-5" aria-hidden="true" />
                </span>
                <p className="mt-2.5 text-[15px] text-[#1c1917] dark:text-zinc-100">لا توجد آية أخرى تبدأ بهذه البداية</p>
              </div>
            )}
            {onOpenEncyclopedia && (
              <div className={`${CARD} mt-2.5 overflow-hidden`}>
                <button type="button" onClick={() => onOpenEncyclopedia(surah, ayah)} className={`${ROW} flex items-center gap-3`}>
                  <span className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${GOLD_TONE}`}>
                    <Layers className="w-[18px] h-[18px]" aria-hidden="true" />
                  </span>
                  <span className="flex-1 text-[15px] text-[#1c1917] dark:text-zinc-100">موسوعة المتشابهات</span>
                  <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] dark:text-zinc-500" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="animate-in fade-in duration-200">
            <div className={`${CARD} px-3.5 py-3 flex items-center gap-3`}>
              <button
                type="button"
                onClick={toggleAudio}
                disabled={audioLoading}
                aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل التلاوة'}
                className="w-12 h-12 rounded-full bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shrink-0 cursor-pointer transition-all"
              >
                {audioLoading ? (
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current" />
                )}
              </button>
              <div className="flex-1 min-w-0">
                <p className="text-[15px] text-[#1c1917] dark:text-zinc-100 truncate">سورة {surahName} · الآية {ayah}</p>
                <div className="mt-2 h-1.5 rounded-full bg-[#efeae0] dark:bg-zinc-700 overflow-hidden">
                  <div className="h-full bg-[#059669] transition-all duration-150" style={{ width: `${audioProgress}%` }} />
                </div>
              </div>
            </div>
            {audioError && (
              <p role="alert" className="mt-2 mx-1.5 text-xs text-[#b91c1c] dark:text-red-400">
                تعذر تشغيل الصوت. تأكد من اتصالك بالإنترنت.
              </p>
            )}

            <p className={`${GROUP_NOTE} mb-1.5`}>القارئ</p>
            <div role="radiogroup" aria-label="القارئ" className={`${CARD} ${DIVIDED}`}>
              {RECITERS.map((r) => {
                const chosen = selectedReciter === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    onClick={() => setSelectedReciter(r.id)}
                    className={`${ROW} flex items-center gap-3 text-[15px] text-[#1c1917] dark:text-zinc-100`}
                  >
                    <span className="flex-1">{r.name}</span>
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${chosen ? 'bg-[#064e3b] dark:bg-emerald-600 text-white' : 'border border-[#d6d3d1] dark:border-zinc-600'}`}>
                      {chosen && <Check className="w-3 h-3" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AyahActionSheet;
