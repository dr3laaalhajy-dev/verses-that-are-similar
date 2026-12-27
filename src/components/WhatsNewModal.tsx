import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BookOpen,
  Check,
  ChevronLeft,
  Clock,
  Flag,
  Gift,
  Rocket,
  Shield,
  type LucideIcon, Megaphone,
  Star,
  Users,
  X,
} from 'lucide-react';
import { useBackLayer } from '../lib/backLayers';

export interface WhatsNewHighlight {
  title: string;
  desc?: string;
}

export interface WhatsNewSlide {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  icon: string;
  highlights: WhatsNewHighlight[];
  imageUrl?: string | null;
  ctaLabel?: string | null;
  ctaRoute?: string | null;
}

export interface WhatsNewAlbum {
  id: string;
  title: string;
  versionLabel: string;
  isActive: boolean;
  revision: number;
  slides: WhatsNewSlide[];
  createdAt?: string;
  updatedAt?: string;
}

export const WHATS_NEW_ICON_OPTIONS: Array<{ id: string; label: string; Icon: LucideIcon }> = [
  { id: 'sparkles', label: 'ميزة جديدة', Icon: Megaphone },
  { id: 'book', label: 'الموسوعة / المصحف', Icon: BookOpen },
  { id: 'shield', label: 'حماية وأمان', Icon: Shield },
  { id: 'clock', label: 'المواقيت / الوقت', Icon: Clock },
  { id: 'flag', label: 'البلاغات', Icon: Flag },
  { id: 'activity', label: 'النشاط / الإحصائيات', Icon: Activity },
  { id: 'rocket', label: 'إطلاق / تحديث', Icon: Rocket },
  { id: 'gift', label: 'هدايا / تحديات', Icon: Gift },
  { id: 'users', label: 'الأصدقاء / الإدارة', Icon: Users },
  { id: 'star', label: 'تميّز / تقييم', Icon: Star },
];

export function whatsNewViewKey(album: { id: string; revision?: number } | null | undefined): string {
  if (!album?.id) return '';
  return `${album.id}:${Math.max(1, Number(album.revision) || 1)}`;
}

function getSlideIcon(iconId: string): LucideIcon {
  const found = WHATS_NEW_ICON_OPTIONS.find((item) => item.id === iconId);
  return found ? found.Icon : Megaphone;
}

export interface WhatsNewModalProps {
  isOpen: boolean;
  album: WhatsNewAlbum | null;
  darkMode?: boolean;
  onClose: () => void;
  onNavigateRoute?: (route: string) => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  album,
  darkMode = false,
  onClose,
  onNavigateRoute,
}) => {
  useBackLayer(isOpen && Boolean(album?.slides?.length), onClose);
  const [slideIndex, setSlideIndex] = useState(0);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSlideIndex(0);
    }
  }, [isOpen, album?.id, album?.revision]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        if (album && slideIndex < album.slides.length - 1) {
          setSlideIndex((prev) => prev + 1);
        }
      } else if (e.key === 'ArrowRight') {
        if (slideIndex > 0) {
          setSlideIndex((prev) => prev - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, album, slideIndex]);

  if (!isOpen || !album || !Array.isArray(album.slides) || album.slides.length === 0) {
    return null;
  }

  const slides = album.slides;
  const safeIndex = Math.max(0, Math.min(slideIndex, slides.length - 1));
  const slide = slides[safeIndex];
  const isLast = safeIndex === slides.length - 1;
  const SlideIcon = getSlideIcon(slide.icon);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX == null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (endX == null) return;
    const deltaX = endX - startX;
    if (Math.abs(deltaX) < 45) return;
    // RTL swipe intuition: swipe right -> next, swipe left -> prev (or reverse); allow smooth stepping
    if (deltaX > 45 && !isLast) {
      setSlideIndex((prev) => Math.min(slides.length - 1, prev + 1));
    } else if (deltaX < -45 && safeIndex > 0) {
      setSlideIndex((prev) => Math.max(0, prev - 1));
    }
  };

  const surfaceGradientStyle: React.CSSProperties = darkMode
    ? {
        background:
          'radial-gradient(120% 210px at 50% -20px, rgba(16, 185, 129, 0.28) 0%, rgba(6, 78, 59, 0.16) 45%, rgba(24, 29, 33, 0) 80%), linear-gradient(180deg, #102a22 0%, #152220 18%, #181d21 44%, #181d21 100%)',
      }
    : {
        background:
          'radial-gradient(120% 210px at 50% -20px, rgba(6, 78, 59, 0.22) 0%, rgba(16, 185, 129, 0.11) 42%, rgba(255, 255, 255, 0) 78%), linear-gradient(180deg, #e7f6ef 0%, #f5fbf8 18%, #ffffff 42%, #ffffff 100%)',
      };

  const content = (
    <div
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[9999] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-modal-title"
        data-whats-new-modal
        style={surfaceGradientStyle}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`w-full max-w-md rounded-[26px] overflow-hidden border shadow-2xl relative max-h-[90vh] flex flex-col my-auto animate-in zoom-in-95 duration-200 ${
          darkMode ? 'border-[#d4af37]/30 text-[#fdf8ed]' : 'border-[#e7e0cc] text-[#1c1917]'
        }`}
      >
        {/* Subtle 4px top accent line */}
        <div className="h-1 w-full bg-gradient-to-l from-[#064e3b] via-[#10b981] to-[#d4af37] opacity-85 shrink-0" />

        {/* Compact seamless header (blends cleanly into surface below) */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2 shrink-0">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border ${
              darkMode
                ? 'border-[#34d399]/30 bg-[#064e3b]/50 text-[#a7f3d0]'
                : 'border-[#064e3b]/20 bg-white/75 text-[#064e3b]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${darkMode ? 'bg-[#34d399]' : 'bg-[#064e3b]'}`} />
            <span className="text-[11px] font-black">
              تحديث جديد{album.versionLabel ? ` • ${album.versionLabel}` : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التحديثات الجديدة"
            data-whats-new-close-x
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              darkMode
                ? 'bg-white/10 hover:bg-white/20 text-[#f2dcab]'
                : 'bg-white/75 hover:bg-white text-[#57534e] border border-[#e7e0cc]'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Release title + compact progress pills (zero horizontal divider) */}
        <div className="px-5 pb-3 flex items-center justify-between gap-3 shrink-0">
          <h2 id="whats-new-modal-title" className="text-sm sm:text-base font-black leading-snug truncate">
            {album.title}
          </h2>
          {slides.length > 1 && (
            <div className="flex items-center gap-1 shrink-0" role="tablist" aria-label="شرائح التحديث">
              {slides.map((s, i) => (
                <button
                  key={s.id || i}
                  type="button"
                  role="tab"
                  aria-selected={i === safeIndex}
                  aria-label={`الشريحة ${i + 1}`}
                  onClick={() => setSlideIndex(i)}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    i === safeIndex
                      ? darkMode
                        ? 'w-5 bg-[#34d399]'
                        : 'w-5 bg-[#064e3b]'
                      : darkMode
                        ? 'w-1.5 bg-white/25 hover:bg-white/40'
                        : 'w-1.5 bg-[#064e3b]/20 hover:bg-[#064e3b]/40'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Slide Content Area */}
        <div className="px-5 pb-5 pt-1 flex-1 overflow-y-auto space-y-4">
          <div key={slide.id || safeIndex} className="space-y-3.5 min-h-[220px]">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                  darkMode
                    ? 'bg-[#064e3b]/45 border-[#34d399]/30 text-[#a7f3d0]'
                    : 'bg-white border-[#a7f3d0] text-[#064e3b] shadow-xs'
                }`}
              >
                <SlideIcon className="w-6 h-6" aria-hidden="true" />
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <span
                  className={`inline-block text-[11px] px-2.5 py-0.5 rounded-lg font-bold ${
                    darkMode ? 'bg-[#d4af37]/20 text-[#f2dcab]' : 'bg-[#fef3c7] text-[#92400e]'
                  }`}
                >
                  {slide.tag}
                </span>
                <h3 className="text-base sm:text-lg font-black leading-snug">{slide.title}</h3>
              </div>
            </div>

            {slide.imageUrl && (
              <div
                className={`rounded-2xl border overflow-hidden p-2 flex items-center justify-center ${
                  darkMode ? 'bg-[#1e2428]/90 border-[#d4af37]/20' : 'bg-[#faf8f2] border-[#e7e0cc]'
                }`}
              >
                <img
                  src={slide.imageUrl}
                  alt={slide.title}
                  className="max-h-52 w-auto rounded-xl object-contain"
                />
              </div>
            )}

            {slide.subtitle && (
              <p className={`text-xs sm:text-sm leading-relaxed ${darkMode ? 'text-[#f2dcab]/85' : 'text-[#57534e]'}`}>
                {slide.subtitle}
              </p>
            )}

            {slide.highlights.length > 0 && (
              <div
                className={`rounded-2xl border divide-y overflow-hidden ${
                  darkMode
                    ? 'bg-[#1e2428]/90 border-[#d4af37]/20 divide-[#d4af37]/15'
                    : 'bg-white/85 border-[#e7e0cc] divide-[#efeae0] shadow-xs'
                }`}
              >
                {slide.highlights.map((h, hIdx) => (
                  <div key={`${h.title}-${hIdx}`} className="p-3 flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-[#064e3b] text-white">
                      <Check className="w-3 h-3" strokeWidth={2.8} />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-black">{h.title}</div>
                      {h.desc && <div className="text-[11px] sm:text-xs opacity-75 mt-0.5 leading-relaxed">{h.desc}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {slide.ctaRoute && slide.ctaLabel && onNavigateRoute && (
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => onNavigateRoute(slide.ctaRoute!)}
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                    darkMode
                      ? 'border-[#34d399]/30 bg-[#064e3b]/35 text-[#a7f3d0] hover:bg-[#064e3b]/55'
                      : 'border-[#064e3b]/25 bg-[#ecfdf5] text-[#064e3b] hover:bg-[#d1fae5]'
                  }`}
                >
                  <span>{slide.ctaLabel}</span>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div
            className={`pt-3.5 border-t flex items-center justify-between gap-2.5 ${
              darkMode ? 'border-[#d4af37]/20' : 'border-[#efeae0]'
            }`}
          >
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => setSlideIndex((prev) => Math.max(0, prev - 1))}
              data-whats-new-prev
              className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                darkMode
                  ? 'bg-[#1e2428] border-[#d4af37]/25 text-[#f2dcab]'
                  : 'bg-[#faf8f2] border-[#e7e0cc] text-[#57534e] hover:bg-[#f1ece0]'
              }`}
            >
              السابق
            </button>

            <span className="text-xs font-bold tabular-nums opacity-70">
              {safeIndex + 1} / {slides.length}
            </span>

            {isLast ? (
              <button
                type="button"
                onClick={onClose}
                data-whats-new-done
                className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#064e3b] to-[#059669] hover:opacity-95 text-white text-xs sm:text-sm font-black shadow-md shadow-[#064e3b]/20 transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
              >
                <span>إغلاق</span>
                <Check className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSlideIndex((prev) => Math.min(slides.length - 1, prev + 1))}
                data-whats-new-next
                className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#064e3b] to-[#059669] hover:opacity-95 text-white text-xs sm:text-sm font-black shadow-md shadow-[#064e3b]/20 transition-all active:scale-95 cursor-pointer flex items-center gap-1.5"
              >
                <span>التالي</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};

export default WhatsNewModal;
