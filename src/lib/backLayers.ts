/**
 * What the back button (browser or Android) does. The app is a stack of layers:
 *   the home screen, a section, a page inside it, a level inside the page, a window over them.
 * One press takes one layer off the top; on the bare home screen it leaves the app.
 *
 * The browser history is kept exactly as long as the stack: one entry per layer, numbered in
 * history.state.layer (0 = home). Walking between sections does not make it longer, so there is
 * never a trail of old screens to go back through.
 *
 * This file is the only one that writes to window.history. Screens declare their layers with
 * useBackLayer, and change the address with setAddress.
 */
import { useEffect, useRef } from 'react';

/** Closes the top of a layer. `false`: it stays (it asks first, or it cannot be closed). */
export type OnBack = () => void | false;

export interface BackWindow {
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>;
  location: Pick<Location, 'pathname' | 'search' | 'hash'>;
  addEventListener: (type: 'popstate', listener: () => void) => void;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: any) => void;
}

interface Layer {
  depth: number;
  onBack: OnBack;
  /** Presses already answered that the screen has not reported yet. */
  pressed: number;
}

/** Changes that come together (a tap that closes a window and changes the page) are one move. */
const SETTLE_MS = 30;
/** After a press: the time a closing screen has to go (its exit animation included). */
const AFTER_PRESS_MS = 450;
/** A move that the browser never reports (entries that no longer exist). */
const LOST_MOVE_MS = 600;

export function createBackLayers(win: BackWindow) {
  const here = () => `${win.location.pathname}${win.location.search}${win.location.hash}`;
  const position = () => Number(win.history.state?.layer) || 0;
  const view: Layer = { depth: 0, onBack: () => {}, pressed: 0 };
  let started = false;
  let windows: Layer[] = [];
  let address = here();
  /** The screen the address belongs to (AppContext reads it after a reload). */
  let screen: string | undefined = win.history.state?.view;
  /** Our own history.go: its popstate is not a press. */
  let moving: unknown = null;
  let timer: unknown = null;

  const left = (l: Layer) => Math.max(0, l.depth - l.pressed);
  const total = () => windows.reduce((sum, l) => sum + left(l), left(view));

  const later = (ms: number) => {
    if (timer) win.clearTimeout(timer);
    timer = win.setTimeout(() => {
      timer = null;
      for (const l of [view, ...windows]) l.pressed = 0;
      sync();
    }, ms);
  };

  /** Makes the history as long as the stack, and the address the one of this screen. */
  function sync() {
    if (moving || !started) return;
    const want = total();
    const at = position();
    if (want < at) {
      moving = win.setTimeout(() => {
        moving = null;
        win.history.replaceState({ layer: want, view: screen }, '', address);
        sync();
      }, LOST_MOVE_MS);
      win.history.go(want - at);
      return;
    }
    for (let i = at + 1; i <= want; i += 1) win.history.pushState({ layer: i, view: screen }, '', address);
    if (here() !== address || win.history.state?.layer === undefined) {
      win.history.replaceState({ layer: want, view: screen }, '', address);
    }
  }

  win.addEventListener('popstate', () => {
    if (moving) {
      win.clearTimeout(moving);
      moving = null;
      sync();
      return;
    }
    if (!started) return;
    // Forward, or an entry from before: nothing to close
    if (position() >= total()) { later(0); return; }
    let top = view;
    for (const l of windows) if (left(l) > 0) top = l;
    // The entry is given back at once: the next press must find it
    if (top.onBack() === false) { sync(); return; }
    top.pressed += 1;
    later(AFTER_PRESS_MS);
  });

  /** The address of the screen shown now. It never adds a step for the back button. */
  const setAddress = (next: string, ofScreen?: string) => {
    address = next;
    screen = ofScreen;
    if (moving) return;
    try { win.history.replaceState({ layer: position(), view: screen }, '', next); } catch { /* an address the browser refuses */ }
    address = here();
  };

  return {
    setAddress,
    /** The address of a window while it is open. Returns how to give the one under it back: not when the screen changed meanwhile. */
    lendAddress(next: string): () => void {
      const under = address;
      const ofScreen = screen;
      setAddress(next, ofScreen);
      const lent = address;
      return () => { if (address === lent) setAddress(under, ofScreen); };
    },
    /** The depth of the screen itself (home = 0), under every window. */
    setView(depth: number, onBack: OnBack) {
      const changed = !started || view.depth !== depth;
      started = true;
      view.onBack = onBack;
      if (!changed) return;
      view.depth = depth;
      view.pressed = 0;
      later(SETTLE_MS);
    },
    /** A window or an inner level, on top of what is open now. Returns how to take it off. */
    open(depth: number, onBack: OnBack): () => void {
      const layer: Layer = { depth, onBack, pressed: 0 };
      windows = [...windows, layer];
      later(SETTLE_MS);
      return () => {
        windows = windows.filter((l) => l !== layer);
        later(SETTLE_MS);
      };
    },
  };
}

type BackLayers = ReturnType<typeof createBackLayers>;
let shared: BackLayers | null = null;
/** null outside a browser (tests, server). */
export function backLayers(): BackLayers | null {
  if (shared) return shared;
  if (typeof window === 'undefined' || !window.history || typeof window.addEventListener !== 'function') return null;
  shared = createBackLayers({
    history: window.history,
    location: window.location,
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    setTimeout: (run, ms) => window.setTimeout(run, ms),
    clearTimeout: (timer) => window.clearTimeout(timer),
  });
  return shared;
}

export const setAddress = (path: string, ofScreen?: string): void => backLayers()?.setAddress(path, ofScreen);

/** A window with an address of its own: shown while it is open, and the address under it comes back after. */
export function useWindowAddress(path: string): void {
  useEffect(() => backLayers()?.lendAddress(path), [path]);
}

/**
 * While `depth` is true (or a number of levels), one press of back calls onBack instead of leaving
 * the screen. The layer opened last is the first to close.
 */
export function useBackLayer(depth: boolean | number, onBack: OnBack): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  const levels = Number(depth) || 0;
  useEffect(() => {
    if (levels <= 0) return;
    return backLayers()?.open(levels, () => latest.current());
  }, [levels]);
}

/** The same for a window that is a piece of JSX with no hooks of its own. */
export function BackLayer({ onBack }: { onBack: OnBack }): null {
  useBackLayer(true, onBack);
  return null;
}
