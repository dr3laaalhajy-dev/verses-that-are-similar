import React, { useState, useRef, useEffect, useCallback } from 'react';
import { RotateCcw } from 'lucide-react';
import QuranAyahOverlay from './QuranAyahOverlay';
import PageLeaf from './mushaf/PageLeaf';
import { swipePageTurn } from '../lib/mushafSwipe';
import { playPageTurn, preparePageTurnSound } from '../lib/pageTurnSound';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface QuranZoomViewerProps {
  pageNumber: number;
  darkMode: boolean;
  isFullscreen?: boolean;
  /** The zoom level over the page, for when the bottom bar (which shows it) is hidden. */
  showZoomBadge?: boolean;
  externalScale?: number;
  onExternalScaleChange?: (scale: number) => void;
  onPageTurn?: (direction: 'next' | 'prev') => void;
  onTap?: () => void;
  onInteraction?: () => void;
  selectedAyah?: { surah: number; ayah: number } | null;
  onSelectAyah?: (surah: number, ayah: number) => void;
}

export const QuranZoomViewer: React.FC<QuranZoomViewerProps> = ({
  pageNumber,
  darkMode,
  isFullscreen = false,
  showZoomBadge = false,
  externalScale,
  onExternalScaleChange,
  onPageTurn,
  onTap,
  onInteraction,
  selectedAyah,
  onSelectAyah,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [internalScale, setInternalScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const ayahTapTriggeredRef = useRef(false);

  const rawScale = externalScale !== undefined ? externalScale : internalScale;
  const scale = typeof rawScale === 'number' && Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;

  const setScale = useCallback(
    (newScaleOrFn: number | ((prev: number) => number)) => {
      const currentValid = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
      let next = typeof newScaleOrFn === 'function' ? newScaleOrFn(currentValid) : newScaleOrFn;
      if (typeof next !== 'number' || !Number.isFinite(next) || isNaN(next)) {
        next = 1;
      }
      const clamped = Math.max(0.6, Math.min(3.5, Number(next.toFixed(2))));
      if (onExternalScaleChange) onExternalScaleChange(clamped);
      else setInternalScale(clamped);
    },
    [scale, onExternalScaleChange]
  );

  // Going to the page beside this one turns a leaf; a jump to a far page just shows it.
  const [shownPage, setShownPage] = useState(pageNumber);
  const [turn, setTurn] = useState<{ from: number; to: number; direction: 'next' | 'prev' } | null>(null);
  const [jumps, setJumps] = useState(0);
  if (shownPage !== pageNumber) {
    const step = pageNumber - shownPage;
    setShownPage(pageNumber);
    if (Math.abs(step) !== 1) setJumps(jumps + 1);
    setTurn(Math.abs(step) === 1 && scale <= 1.05 && !prefersReducedMotion()
      ? { from: shownPage, to: pageNumber, direction: step === 1 ? 'next' : 'prev' }
      : null);
  }
  // Next: the new page waits under the leaf. Previous: the leaf is the new page, coming over the old one.
  const basePage = turn?.direction === 'prev' ? turn.from : pageNumber;

  useEffect(() => {
    const ready = () => { void preparePageTurnSound(); };
    window.addEventListener('pointerdown', ready);
    window.addEventListener('pointerup', ready); // on a phone only the lifted finger counts
    return () => {
      window.removeEventListener('pointerdown', ready);
      window.removeEventListener('pointerup', ready);
    };
  }, []);

  const lastPageRef = useRef(pageNumber);
  useEffect(() => {
    if (Math.abs(pageNumber - lastPageRef.current) === 1) playPageTurn();
    lastPageRef.current = pageNumber;
  }, [pageNumber]);

  // Gesture Tracking Refs
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const posStartRef = useRef({ x: 0, y: 0 });
  const initialPinchDistRef = useRef<number | null>(null);
  const initialPinchScaleRef = useRef(1);
  const lastTapTimeRef = useRef(0);
  const movedDistanceRef = useRef(0);

  // Reset zoom & pan when page changes
  useEffect(() => {
    setPosition({ x: 0, y: 0 });
    setScale(1);
  }, [pageNumber]);

  // Preload neighboring pages for instant, flicker-free 3D page flip
  useEffect(() => {
    const pages = [pageNumber - 2, pageNumber - 1, pageNumber + 1, pageNumber + 2].filter(
      (p) => p >= 1 && p <= 604
    );
    pages.forEach((p) => {
      const img = new Image();
      img.src = `/quran-pages/${p.toString().padStart(3, '0')}.webp`;
    });
  }, [pageNumber]);

  // Keep pan within sensible boundaries based on scale
  const clampPosition = useCallback(
    (x: number, y: number, currentScale: number) => {
      if (!containerRef.current || currentScale <= 1.02) {
        return { x: 0, y: 0 };
      }
      const rect = containerRef.current.getBoundingClientRect();
      const maxDeltaX = ((currentScale - 1) * rect.width) / 1.8;
      const maxDeltaY = ((currentScale - 1) * rect.height) / 1.8;

      return {
        x: Math.max(-maxDeltaX, Math.min(maxDeltaX, x)),
        y: Math.max(-maxDeltaY, Math.min(maxDeltaY, y)),
      };
    },
    []
  );

  // Touch Handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    onInteraction?.();

    if (e.touches.length === 2) {
      // Pinch to Zoom start
      isDraggingRef.current = false;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      if (dist > 5) {
        initialPinchDistRef.current = dist;
        initialPinchScaleRef.current = typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
      }
    } else if (e.touches.length === 1) {
      // 1 Finger Drag / Tap / Double Tap
      const touch = e.touches[0];
      isDraggingRef.current = true;
      dragStartRef.current = { x: touch.clientX, y: touch.clientY };
      posStartRef.current = { ...position };
      movedDistanceRef.current = 0;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    onInteraction?.();

    if (e.touches.length === 2 && initialPinchDistRef.current && initialPinchDistRef.current > 5) {
      // Pinch to Zoom move
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      if (dist > 0) {
        const ratio = dist / initialPinchDistRef.current;
        const base = typeof initialPinchScaleRef.current === 'number' && Number.isFinite(initialPinchScaleRef.current) && initialPinchScaleRef.current > 0
          ? initialPinchScaleRef.current
          : 1;
        const rawNextScale = base * ratio;
        if (Number.isFinite(rawNextScale)) {
          const nextScale = Math.max(0.6, Math.min(3.5, rawNextScale));
          setScale(nextScale);
          if (nextScale <= 1.05) {
            setPosition({ x: 0, y: 0 });
          } else {
            setPosition((prev) => clampPosition(prev.x, prev.y, nextScale));
          }
        }
      }
    } else if (e.touches.length === 1 && isDraggingRef.current) {
      const touch = e.touches[0];
      const dx = touch.clientX - dragStartRef.current.x;
      const dy = touch.clientY - dragStartRef.current.y;
      movedDistanceRef.current = Math.hypot(dx, dy);

      if (scale > 1.05) {
        // Pan freely in 2D
        const nextX = posStartRef.current.x + dx;
        const nextY = posStartRef.current.y + dy;
        setPosition(clampPosition(nextX, nextY, scale));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    onInteraction?.();

    if (e.touches.length < 2) {
      initialPinchDistRef.current = null;
    }

    if (isDraggingRef.current && e.touches.length === 0) {
      isDraggingRef.current = false;

      // Handle swipe page turn if scale is 1
      if (scale <= 1.05) {
        const touch = e.changedTouches[0];
        const dx = touch.clientX - dragStartRef.current.x;
        const dy = touch.clientY - dragStartRef.current.y;
        // Arabic book: pull the left edge to the right = next, right to left = previous.
        const turn = swipePageTurn(dx, dy, 40);
        if (turn) {
          if (turn === 'next' && pageNumber < 604) onPageTurn?.('next');
          if (turn === 'prev' && pageNumber > 1) onPageTurn?.('prev');
          return;
        }
      }

      // Check for tap / double tap
      if (movedDistanceRef.current < 8) {
        const now = Date.now();
        const diff = now - lastTapTimeRef.current;
        lastTapTimeRef.current = now;

        if (diff < 320) {
          // Double Tap: Toggle Zoom (1x <-> 2.2x)
          if (scale > 1.2) {
            setScale(1);
            setPosition({ x: 0, y: 0 });
          } else {
            setScale(2.2);
          }
        } else {
          // Single Tap (suppressed if an Ayah was clicked)
          setTimeout(() => {
            const sinceLast = Date.now() - lastTapTimeRef.current;
            if (sinceLast >= 300 && !ayahTapTriggeredRef.current) {
              onTap?.();
            }
          }, 300);
        }
      }
    }
  };

  // Mouse Handlers for Desktop Panning & Swipe Page Turning
  const handleMouseDown = (e: React.MouseEvent) => {
    onInteraction?.();
    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    posStartRef.current = { ...position };
    movedDistanceRef.current = 0;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingRef.current) return;
    onInteraction?.();
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    movedDistanceRef.current = Math.hypot(dx, dy);

    if (scale > 1.05) {
      const nextX = posStartRef.current.x + dx;
      const nextY = posStartRef.current.y + dy;
      setPosition(clampPosition(nextX, nextY, scale));
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;

      // Desktop Mouse Swipe Page Turning
      if (scale <= 1.05) {
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        // Same rule as touch: drag to the right = next, to the left = previous.
        const turn = swipePageTurn(dx, dy, 50);
        if (turn) {
          if (turn === 'next' && pageNumber < 604) onPageTurn?.('next');
          if (turn === 'prev' && pageNumber > 1) onPageTurn?.('prev');
          return;
        }
      }

      // An ayah answers by its own click, which comes after this: not a tap on the page too.
      const onAyah = (e.target as Element).tagName === 'path';
      if (movedDistanceRef.current < 6 && !ayahTapTriggeredRef.current && !onAyah) {
        onTap?.();
      }
    }
  };

  // Desktop Wheel with Ctrl / Cmd to Zoom
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      onInteraction?.();
      const delta = e.deltaY * -0.01;
      const nextScale = Math.max(1, Math.min(3.5, scale + delta));
      setScale(nextScale);
      if (nextScale <= 1.05) {
        setPosition({ x: 0, y: 0 });
      } else {
        setPosition((prev) => clampPosition(prev.x, prev.y, nextScale));
      }
    }
  };

  const resetZoom = () => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
    onInteraction?.();
  };

  const isZoomed = scale > 1.05;

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onWheel={handleWheel}
      className={`relative w-full h-full flex items-center justify-center select-none ${isFullscreen
          ? (isZoomed ? 'touch-none overflow-hidden cursor-grab active:cursor-grabbing' : 'touch-pan-y overflow-hidden cursor-default')
          : (isZoomed ? 'touch-none overflow-hidden cursor-grab active:cursor-grabbing' : 'touch-pan-y overflow-visible cursor-default')
        }`}
    >
      <div
        className="w-full h-full flex items-center justify-center transition-transform duration-75 ease-out will-change-transform"
        style={{
          transform: `translate3d(${position.x}px, ${position.y}px, 0px) scale(${scale})`,
          transformOrigin: 'center center',
        }}
      >
          <div key={jumps} className="relative inline-block max-w-full animate-in fade-in duration-300">
            <img
              src={`/quran-pages/${basePage.toString().padStart(3, '0')}.webp`}
              alt={`صفحة ${basePage}`}
              decoding="sync"
              draggable={false}
              className={`block pointer-events-none select-none transition-filter duration-300 ${isFullscreen
                  ? 'w-auto h-auto max-h-[100dvh] max-w-full object-contain drop-shadow-2xl'
                  : 'w-full sm:w-auto h-auto sm:max-h-[calc(100dvh-9rem)] max-w-full object-contain rounded-none sm:rounded-2xl'
                }`}
              style={{
                filter: darkMode
                  ? 'invert(0.92) hue-rotate(180deg) brightness(0.88) contrast(1.12)'
                  : 'none',
              }}
            />

            {turn && (
              <PageLeaf
                key={`${turn.from}-${turn.to}`}
                page={turn.direction === 'next' ? turn.from : turn.to}
                direction={turn.direction}
                darkMode={darkMode}
                onDone={() => setTurn(null)}
              />
            )}

            {onSelectAyah && !turn && (
              <QuranAyahOverlay
                pageNumber={pageNumber}
                selectedAyah={selectedAyah || null}
                onSelectAyah={(surah, ayah) => {
                  ayahTapTriggeredRef.current = true;
                  setTimeout(() => {
                    ayahTapTriggeredRef.current = false;
                  }, 500);
                  if (movedDistanceRef.current < 35) {
                    onSelectAyah(surah, ayah);
                  }
                }}
                darkMode={darkMode}
              />
            )}
          </div>
      </div>

      {/* Floating Zoom Controls Badge when Zoomed In */}
      {isZoomed && showZoomBadge && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/75 text-white backdrop-blur-xl border border-white/20 shadow-2xl text-xs font-black animate-in fade-in zoom-in-95 duration-200"
        >
          <span className="text-brand-gold">{Math.round(scale * 100)}%</span>
          <span className="text-white/30">•</span>
          <span className="text-[11px] text-white/80 font-bold hidden sm:inline">اسحب للتحريك في كل الاتجاهات</span>
          <button
            onClick={resetZoom}
            className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-[11px] font-black transition-all active:scale-95"
            title="إعادة التكبير إلى 100%"
          >
            <RotateCcw className="w-3 h-3 text-brand-gold" />
            <span>100%</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default QuranZoomViewer;

