import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '../../contexts/AppContext';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { clearNotes, getNotes, note, onNotes, startNote } from '../../lib/touchLog';

const SHOWN = 10;
const OF_POINTER = ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'] as const;
const OF_TOUCH = ['touchstart', 'touchend', 'touchcancel'] as const;
const OF_PAGE = ['blur', 'focus', 'pagehide', 'contextmenu', 'selectstart', 'resize', 'orientationchange'] as const;
const mic = () => document.querySelector('[data-chat-mic]');
const place = (x: number, y: number) => `left ${Math.round(x)} bottom ${Math.round(window.innerHeight - y)}`;

/** For a trial on a phone only (lib/touchLog.ts). It takes no touch but on its two buttons. */
const TouchLog: React.FC = () => {
  const lines = useSyncExternalStore(onNotes, getNotes, getNotes);
  const [where, setWhere] = useState('');
  const edges = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const measure = () => {
      const box = mic()?.getBoundingClientRect();
      const inset = edges.current && getComputedStyle(edges.current);
      const seen = window.visualViewport;
      setWhere([
        `screen ${window.screen.width}x${window.screen.height}`, `page ${window.innerWidth}x${window.innerHeight}`, seen ? `seen ${Math.round(seen.width)}x${Math.round(seen.height)}` : '',
        inset ? `safe left ${inset.paddingLeft} bottom ${inset.paddingBottom}` : '', box ? `mic ${place(box.left, box.bottom)} size ${Math.round(box.width)}` : 'no mic',
      ].filter(Boolean).join(' | '));
    };
    const pointer = (e: PointerEvent) => {
      if (e.type === 'pointerdown' && mic()?.contains(e.target as Node)) { startNote(); measure(); }
      note(`${e.type} #${e.pointerId} ${place(e.clientX, e.clientY)}`);
    };
    const touch = (e: TouchEvent) => { const t = e.changedTouches[0]; note(`${e.type} fingers ${e.touches.length}${t ? ` ${place(t.clientX, t.clientY)}` : ''}`); };
    const page = (e: Event) => { if (e.target === window || e.type === 'contextmenu' || e.type === 'selectstart') note(e.type); };
    const visible = () => note(`visibilitychange ${document.visibilityState}`);
    const keyboard = () => { note(`seen height ${Math.round(window.visualViewport?.height ?? 0)}`); measure(); };
    const options = { capture: true, passive: true };
    OF_POINTER.forEach((k) => window.addEventListener(k, pointer, options));
    OF_TOUCH.forEach((k) => window.addEventListener(k, touch, options));
    OF_PAGE.forEach((k) => window.addEventListener(k, page, options));
    document.addEventListener('visibilitychange', visible);
    window.visualViewport?.addEventListener('resize', keyboard);
    measure();
    return () => {
      OF_POINTER.forEach((k) => window.removeEventListener(k, pointer, options));
      OF_TOUCH.forEach((k) => window.removeEventListener(k, touch, options));
      OF_PAGE.forEach((k) => window.removeEventListener(k, page, options));
      document.removeEventListener('visibilitychange', visible);
      window.visualViewport?.removeEventListener('resize', keyboard);
    };
  }, []);

  const copy = async () => {
    if (await copyTextToClipboard([navigator.userAgent, where, ...lines].join('\n'))) toast.success('نُسخ السجل');
    else toast.error('تعذر النسخ، صوّر الشاشة');
  };
  const button = 'pointer-events-auto min-h-9 px-3 rounded-lg bg-white/20 font-bold';
  return createPortal(
    <div data-touch-log dir="ltr" className="fixed top-16 inset-x-2 z-[120] p-2 rounded-xl bg-black/80 text-white text-[10px] leading-snug font-mono pointer-events-none">
      <div ref={edges} className="absolute invisible pl-[env(safe-area-inset-left)] pb-[env(safe-area-inset-bottom)]" />
      <div dir="rtl" className="mb-1 flex items-center gap-2 text-xs">
        <span className="flex-1 font-bold">سجل اللمس (للتجربة فقط)</span>
        <button type="button" onClick={() => void copy()} className={button}>نسخ السجل</button>
        <button type="button" onClick={clearNotes} className={button}>مسح</button>
      </div>
      <p className="text-white/70">{where}</p>
      {lines.slice(-SHOWN).map((line, i) => <p key={i} className={/STOP|LOCKED|CLEARED|cancel/.test(line) ? 'font-bold text-amber-300' : ''}>{line}</p>)}
    </div>,
    document.body,
  );
};
export default TouchLog;
