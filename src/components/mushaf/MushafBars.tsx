/**
 * The bars and the two pickers of the Mushaf page, in the look of the settings screen:
 * flat white bars with a thin border, soft tiles, green for what is chosen. Presentational only.
 */
import React, { useEffect, useRef } from 'react';
import {
  ArrowRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Info, Layers, Maximize2, Minimize2,
  Moon, Sun, Volume2, VolumeX, ZoomIn, ZoomOut,
} from 'lucide-react';
import { SoloSheet } from '../challenge/soloUi';
import { quranData } from '../../services/QuranRepository';
import { juzStartPages, surahStartPages } from '../../services/PageRepository';

const BAR = 'w-full bg-white dark:bg-[#181D21] border-[#e7e0cc] dark:border-zinc-800 select-none';
const TILE_BASE =
  'border-[0.5px] transition-all active:scale-95 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#064e3b]';
const TILE_SOFT =
  'bg-[#faf8f2] dark:bg-zinc-800/60 border-[#e7e0cc] dark:border-zinc-700 text-[#1c1917] dark:text-zinc-100 hover:bg-[#f1ece0] dark:hover:bg-zinc-700';
const TILE = `${TILE_BASE} ${TILE_SOFT}`;
const ROUND =
  'w-9 h-9 rounded-full hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 text-[#1c1917] dark:text-zinc-100 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all focus-visible:outline-2 focus-visible:outline-[#064e3b]';
const CHOSEN = 'bg-[#064e3b] dark:bg-emerald-700 border-[#064e3b] dark:border-emerald-700 text-white';

function PickerChip({ label, prefix, name, onClick, className = '' }: { label: string; /** Shown where there is room. */ prefix?: string; name: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={name} aria-haspopup="dialog" className={`${TILE} h-9 px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-[13px] font-medium ${className}`}>
      <span className="truncate">{prefix && <span className="hidden sm:inline">{prefix} </span>}{label}</span>
      <ChevronDown className="w-3.5 h-3.5 shrink-0 max-[389px]:hidden text-[#a8a29e] dark:text-zinc-500" aria-hidden="true" />
    </button>
  );
}

export function MushafTopBar({ surahName, juzNumber, isFullscreen, darkMode, soundOn, onBack, onPickSurah, onPickJuz, onToggleFullscreen, onToggleDark, onToggleSound, onInfo }: {
  surahName: string;
  juzNumber: number;
  isFullscreen: boolean;
  onBack: () => void;
  onPickSurah: () => void;
  onPickJuz: () => void;
  onToggleFullscreen: () => void;
  darkMode: boolean;
  onToggleDark: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  onInfo: () => void;
}) {
  const FsIcon = isFullscreen ? Minimize2 : Maximize2;
  return (
    <header data-mushaf-top className={`${BAR} border-b pt-[env(safe-area-inset-top)]`}>
      <div className="max-w-3xl mx-auto flex items-center gap-0.5 sm:gap-1.5 px-2 sm:px-4 py-2">
        <button type="button" onClick={onBack} aria-label="العودة إلى المكتبة" title="العودة إلى المكتبة" className={ROUND}>
          <ArrowRight className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0 flex items-center gap-1 sm:gap-1.5">
          <PickerChip prefix="سورة" label={surahName} name={`سورة ${surahName}، اختر سورة`} onClick={onPickSurah} className="min-w-0" />
          <PickerChip label={`الجزء ${juzNumber}`} name={`الجزء ${juzNumber}، اختر جزءاً`} onClick={onPickJuz} className="shrink-0" />
        </div>
        <button
          type="button"
          onClick={onToggleSound}
          data-mushaf-sound
          aria-pressed={soundOn}
          aria-label="صوت تقليب الصفحة"
          title={soundOn ? 'إيقاف صوت التقليب' : 'تشغيل صوت التقليب'}
          className={ROUND}
        >
          {soundOn
            ? <Volume2 className="w-5 h-5 text-[#065f46] dark:text-emerald-400" aria-hidden="true" />
            : <VolumeX className="w-5 h-5 text-[#a8a29e] dark:text-zinc-500" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={onToggleDark}
          data-mushaf-dark
          aria-pressed={darkMode}
          aria-label="الوضع الداكن"
          title={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
          className={ROUND}
        >
          {darkMode
            ? <Sun className="w-5 h-5 text-amber-300" aria-hidden="true" />
            : <Moon className="w-5 h-5 text-[#78716c]" aria-hidden="true" />}
        </button>
        <button type="button" onClick={onInfo} aria-label="مميزات المصحف" title="مميزات المصحف" className={ROUND}>
          <Info className="w-5 h-5 text-[#78716c] dark:text-zinc-400" />
        </button>
        <button
          type="button"
          onClick={onToggleFullscreen}
          data-mushaf-fullscreen
          aria-label={isFullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}
          title={isFullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}
          className="h-9 min-w-9 px-2.5 ms-0.5 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-[13px] font-medium flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#064e3b]"
        >
          <FsIcon className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">{isFullscreen ? 'خروج' : 'ملء الشاشة'}</span>
        </button>
      </div>
    </header>
  );
}

export function MushafBottomBar({ page, scale, onPrev, onNext, onPage, onZoom, onZoomReset }: {
  page: number;
  scale: number;
  onPrev: () => void;
  onNext: () => void;
  onPage: (page: number) => void;
  /** +1 closer, -1 further. */
  onZoom: (step: 1 | -1) => void;
  onZoomReset: () => void;
}) {
  const icon = `${TILE} w-10 h-10 rounded-xl flex items-center justify-center shrink-0`;
  return (
    <footer data-mushaf-bottom className={`${BAR} border-t pb-[env(safe-area-inset-bottom)]`}>
      <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onPrev} disabled={page <= 1} aria-label="الصفحة السابقة" title="الصفحة السابقة" className={icon}>
            <ChevronRight className="w-5 h-5" />
          </button>
          <label className={`${TILE} h-10 px-2 rounded-xl flex items-center gap-1 text-xs active:scale-100 cursor-text`}>
            <input
              type="text"
              inputMode="numeric"
              value={page}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const num = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
                if (num >= 1 && num <= 604) onPage(num);
              }}
              className="w-9 text-center text-[15px] font-bold bg-transparent text-[#065f46] dark:text-emerald-400 focus:outline-none"
              aria-label="رقم الصفحة الحالية"
            />
            <span className="text-[#78716c] dark:text-zinc-400 whitespace-nowrap">من 604</span>
          </label>
          <button type="button" onClick={onNext} disabled={page >= 604} aria-label="الصفحة التالية" title="الصفحة التالية" className={icon}>
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onZoom(1)} disabled={scale >= 2.5} aria-label="تكبير الصفحة" title="تكبير الصفحة" className={icon}>
            <ZoomIn className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={onZoomReset}
            aria-label="إعادة الحجم إلى 100%"
            title="إعادة الحجم إلى 100%"
            className="w-11 h-10 rounded-xl text-xs font-medium text-[#57534e] dark:text-zinc-300 hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            {Math.round(scale * 100)}%
          </button>
          <button type="button" onClick={() => onZoom(-1)} disabled={scale <= 0.7} aria-label="تصغير الصفحة" title="تصغير الصفحة" className={icon}>
            <ZoomOut className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </footer>
  );
}

/** The chosen one is in view when the window opens. */
function useChosenInView() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center' }); }, []);
  return ref;
}

export function MushafSurahSheet({ currentId, onPick, onClose }: { currentId: number; onPick: (id: number) => void; onClose: () => void }) {
  const chosenRef = useChosenInView();
  return (
    <SoloSheet title="اختر السورة" icon={<BookOpen className="w-4 h-4" />} onClose={onClose}>
      <div className="grid grid-cols-2 gap-1.5">
        {quranData.map((surah: any) => {
          const chosen = surah.id === currentId;
          return (
            <button
              key={surah.id}
              ref={chosen ? chosenRef : undefined}
              type="button"
              aria-current={chosen || undefined}
              onClick={() => onPick(surah.id)}
              className={`${TILE_BASE} ${chosen ? CHOSEN : TILE_SOFT} min-h-11 px-2.5 py-1.5 rounded-xl flex items-center gap-2 text-right`}
            >
              <span className={`w-7 h-7 rounded-lg text-[11px] font-medium flex items-center justify-center shrink-0 ${chosen ? 'bg-white/15' : 'bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300'}`}>
                {surah.id}
              </span>
              <span className="min-w-0">
                <span className="block text-sm truncate">{surah.name}</span>
                <span className={`block text-[11px] ${chosen ? 'text-white/80' : 'text-[#78716c] dark:text-zinc-400'}`}>صفحة {surahStartPages[surah.id] || 1}</span>
              </span>
            </button>
          );
        })}
      </div>
    </SoloSheet>
  );
}

export function MushafJuzSheet({ current, onPick, onClose }: { current: number; onPick: (juz: number) => void; onClose: () => void }) {
  return (
    <SoloSheet title="اختر الجزء" icon={<Layers className="w-4 h-4" />} onClose={onClose}>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: 30 }, (_, i) => i + 1).map((juz) => {
          const chosen = juz === current;
          return (
            <button
              key={juz}
              type="button"
              aria-label={`الجزء ${juz}`}
              aria-current={chosen || undefined}
              onClick={() => onPick(juz)}
              className={`${TILE_BASE} ${chosen ? CHOSEN : TILE_SOFT} py-2 rounded-xl flex flex-col items-center`}
            >
              <span className="text-[15px] font-medium">{juz}</span>
              <span className={`text-[10px] ${chosen ? 'text-white/80' : 'text-[#78716c] dark:text-zinc-400'}`}>ص {juzStartPages[juz] || 1}</span>
            </button>
          );
        })}
      </div>
    </SoloSheet>
  );
}
