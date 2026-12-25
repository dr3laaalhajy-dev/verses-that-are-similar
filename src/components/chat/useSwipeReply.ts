import type React from 'react';
import { useRef } from 'react';
import { LONG_PRESS_MS } from './ChatMenu';

/** How far the message follows the finger, and from where letting go is a reply. */
const FAR = 72;
const ENOUGH = 48;

/**
 * Pulling a message to either side answers it, whoever wrote it: many pull every message to the right, and a pull
 * to the left from the edge of the screen is the phone's own "back". The element moves by two CSS variables, so
 * nothing is drawn again while the finger is on it. Up and down stays scrolling; a long press stays the menu.
 * data-side says which side it went to. onReply: undefined when it cannot be answered.
 */
export function useSwipeReply(onReply?: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const pulling = useRef(false);
  /** 1 to the right, -1 to the left. Set when the pull starts. */
  const way = useRef<1 | -1>(1);
  const enough = useRef(false);
  /** The click that follows the pull is not a tap on what is under it. */
  const pulled = useRef(false);

  const show = (px: number) => {
    box.current?.style.setProperty('--pull', `${px * way.current}px`);
    box.current?.style.setProperty('--pulled', String(Math.min(1, px / ENOUGH)));
  };
  const end = (reply: boolean) => {
    from.current = null;
    if (!pulling.current) return;
    pulling.current = false;
    delete box.current?.dataset.pulling;
    show(0);
    if (reply && enough.current) onReply?.();
  };

  const handlers = onReply ? {
    onPointerDown: (e: React.PointerEvent) => {
      pulled.current = false;
      from.current = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const start = from.current;
      if (!start || start.id !== e.pointerId) return;
      const moved = e.clientX - start.x;
      if (!pulling.current) {
        const y = Math.abs(e.clientY - start.y);
        if (Math.max(Math.abs(moved), y) < 10) return;
        // Up or down, or after the menu opened: not a pull
        if (Math.abs(moved) < y * 1.5 || e.timeStamp - start.at > LONG_PRESS_MS) { from.current = null; return; }
        pulling.current = true; pulled.current = true; enough.current = false;
        way.current = moved > 0 ? 1 : -1;
        if (box.current) { box.current.dataset.pulling = ''; box.current.dataset.side = moved > 0 ? 'right' : 'left'; }
        e.currentTarget.setPointerCapture(e.pointerId);
        window.getSelection()?.removeAllRanges();
      }
      const px = Math.max(0, Math.min(FAR, moved * way.current));
      if (!enough.current && px >= ENOUGH) navigator.vibrate?.(10);
      enough.current = px >= ENOUGH;
      show(px);
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    onClickCapture: (e: React.MouseEvent) => {
      if (pulled.current) { pulled.current = false; e.preventDefault(); e.stopPropagation(); }
    },
  } : {};
  return { box, handlers };
}
