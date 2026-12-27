import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag, ImageOff, Loader2, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useBackLayer } from '../../lib/backLayers';
import { WHOLE, keepIn, zoomAt, type ImageSize, type View } from '../../lib/chatImage';
import { useImage, type LoadImage } from './ChatImage';

const CLOSER = 2.5;
const DOUBLE_TAP_MS = 300;
const BUTTON = 'w-11 h-11 rounded-full bg-black/45 text-white flex items-center justify-center cursor-pointer';

/** One image over the whole screen. Two fingers, a double tap, the wheel or the button bring it closer. */
export const ImageViewer: React.FC<{ seq: number; size: ImageSize; name: string; load: LoadImage; onClose: () => void; /** undefined: mine. */ onReport?: () => void }> = ({ seq, size, name, load, onClose, onReport }) => {
  useBackLayer(true, onClose);
  const thumb = useImage(load, seq, 'thumb', true);
  const full = useImage(load, seq, 'full', true);
  const [view, setView] = useState<View>(WHOLE);
  const [moving, setMoving] = useState(false);
  const picture = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef({ at: 0, x: 0, y: 0, moved: false });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  /** The room of the picture without the zoom, and a point from its middle. */
  const sizeNow = () => ({ width: picture.current?.offsetWidth ?? 0, height: picture.current?.offsetHeight ?? 0 });
  const fromMiddle = (p: { x: number; y: number }) => ({ x: p.x - window.innerWidth / 2, y: p.y - window.innerHeight / 2 });
  const closer = (factor: number, at = { x: 0, y: 0 }) => setView((v) => zoomAt(v, factor, at, sizeNow()));
  const turn = (at?: { x: number; y: number }) => setView((v) => (v.k > 1 ? WHOLE : zoomAt(v, CLOSER, at ?? { x: 0, y: 0 }, sizeNow())));

  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size > 1) tap.current.moved = true;
    else tap.current = { ...tap.current, moved: false };
    setMoving(true);
  };
  const move = (e: React.PointerEvent) => {
    const from = fingers.current.get(e.pointerId);
    if (!from) return;
    const to = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (Math.hypot(to.x - from.x, to.y - from.y) > 3) tap.current.moved = true;
    fingers.current.set(e.pointerId, to);
    if (other) {
      const apart = (p: { x: number; y: number }) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      closer(apart(to) / apart(from), fromMiddle({ x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 }));
    } else setView((v) => keepIn({ k: v.k, x: v.x + to.x - from.x, y: v.y + to.y - from.y }, sizeNow()));
  };
  const up = (e: React.PointerEvent) => {
    if (!fingers.current.delete(e.pointerId)) return;
    if (fingers.current.size === 0) setMoving(false);
    if (e.type !== 'pointerup' || tap.current.moved) return;
    const now = Date.now();
    const last = tap.current;
    if (now - last.at < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
      tap.current = { ...last, at: 0 };
      turn(fromMiddle({ x: e.clientX, y: e.clientY }));
    } else tap.current = { at: now, x: e.clientX, y: e.clientY, moved: false };
  };

  const src = full.url ?? thumb.url;
  return createPortal(
    <div
      role="dialog" aria-modal="true" aria-label={onReport ? `صورة من ${name}` : 'صورتك'} data-chat-image-viewer dir="rtl"
      className="fixed inset-0 z-[100] bg-black text-white flex items-center justify-center overflow-hidden touch-none select-none"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onWheel={(e) => closer(e.deltaY < 0 ? 1.2 : 1 / 1.2, fromMiddle({ x: e.clientX, y: e.clientY }))}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
        if (e.key !== 'Tab') return;
        // The conversation under it is not reached
        const all = Array.from<HTMLButtonElement>(e.currentTarget.querySelectorAll('button:not(:disabled)'));
        const i = all.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
      }}
    >
      <div
        ref={picture}
        style={{
          aspectRatio: `${size.width} / ${size.height}`, width: `min(100vw, calc(100dvh * ${size.width / size.height}))`,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transition: moving ? 'none' : 'transform 150ms',
        }}
      >
        {src && <img src={src} alt="صورة" draggable={false} className={`w-full h-full pointer-events-none ${full.url ? '' : 'blur-xs'}`} />}
      </div>
      {!full.url && !full.failed && <Loader2 role="status" aria-label="جاري تحميل الصورة" className="absolute w-9 h-9 animate-spin" />}
      {full.failed && (
        <div role="alert" className="absolute mx-6 px-5 py-4 rounded-[16px] bg-black/70 flex flex-col items-center gap-2 text-center text-sm font-bold">
          <ImageOff className="w-7 h-7 opacity-80" aria-hidden="true" />
          <span>{full.failed.error}</span>
          {!full.failed.gone && <button type="button" onClick={full.again} className="min-h-10 px-4 rounded-[12px] bg-white/15 text-xs inline-flex items-center gap-1.5 cursor-pointer"><RotateCw className="w-4 h-4" aria-hidden="true" />إعادة المحاولة</button>}
        </div>
      )}
      <div className="absolute top-0 inset-x-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between">
        <button ref={close} type="button" onClick={onClose} aria-label="إغلاق الصورة" className={BUTTON}><X className="w-5 h-5" aria-hidden="true" /></button>
        <span className="flex gap-2">
          {full.url && <button type="button" onClick={() => turn()} aria-label={view.k > 1 ? 'تصغير' : 'تكبير'} className={BUTTON}>{view.k > 1 ? <ZoomOut className="w-5 h-5" aria-hidden="true" /> : <ZoomIn className="w-5 h-5" aria-hidden="true" />}</button>}
          {onReport && <button type="button" onClick={onReport} aria-label="إبلاغ عن الصورة" className={BUTTON}><Flag className="w-5 h-5" aria-hidden="true" /></button>}
        </span>
      </div>
    </div>,
    document.body
  );
};
