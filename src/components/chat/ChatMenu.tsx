import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../../lib/backLayers';

export interface MenuPoint { x: number; y: number }
export interface MenuItem { label: string; icon: React.ReactNode; onSelect: () => void; danger?: boolean }

export const LONG_PRESS_MS = 450;

/** Opens the menu by a long press (touch) or a right click (mouse). */
export function useLongPress(open: (at: MenuPoint) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const from = useRef<MenuPoint>({ x: 0, y: 0 });
  /** The finger that opened the menu is lifted over a button: that is not a tap on it. */
  const pressed = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      pressed.current = false;
      if (e.pointerType === 'mouse') return;
      from.current = { x: e.clientX, y: e.clientY };
      cancel();
      timer.current = setTimeout(() => { pressed.current = true; open(from.current); }, LONG_PRESS_MS);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture: (e: React.MouseEvent) => {
      if (pressed.current) { pressed.current = false; e.preventDefault(); e.stopPropagation(); }
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      cancel();
      if (!pressed.current) open({ x: e.clientX, y: e.clientY });
    },
  };
}

/** A small menu where the finger or the mouse is, kept inside the screen. */
export const ChatMenu: React.FC<{ at: MenuPoint; items: MenuItem[]; onClose: () => void; children?: React.ReactNode }> = ({ at, items, onClose, children }) => {
  useBackLayer(true, onClose);
  const box = useRef<HTMLDivElement>(null);
  const armed = useRef(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current!;
    const fit = (v: number, size: number, max: number) => Math.max(8, Math.min(v, max - size - 8));
    const below = at.y + 8 + h < window.innerHeight - 8;
    setPlace({ left: fit(at.x - w / 2, w, window.innerWidth), top: fit(below ? at.y + 8 : at.y - h - 8, h, window.innerHeight) });
  }, [at]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from<HTMLButtonElement>(box.current!.querySelectorAll('button'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/15 dark:bg-black/35"
      dir="rtl"
      // Closed by a new press only, not by lifting the finger that opened it
      onPointerDown={() => { armed.current = true; }}
      onClick={() => { if (armed.current) onClose(); }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
    >
      <div
        ref={box}
        role="menu"
        style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
        className="absolute min-w-[190px] p-1 rounded-[14px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 shadow-xl"
      >
        {children}
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={(e) => { e.stopPropagation(); onClose(); item.onSelect(); }}
            className={`w-full min-h-11 px-3 flex items-center gap-2.5 rounded-[10px] text-sm font-bold text-right cursor-pointer transition-colors focus:outline-none ${
              item.danger
                ? 'text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2]/70 focus-visible:bg-[#fee2e2]/70 dark:hover:bg-rose-500/15 dark:focus-visible:bg-rose-500/15'
                : 'text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] focus-visible:bg-[#faf8f2] dark:hover:bg-obsidian-800 dark:focus-visible:bg-obsidian-800'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
};
