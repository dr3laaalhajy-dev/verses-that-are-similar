/**
 * The rules of "pull to refresh", without React or the document, so that they can be tested.
 * A refresh needs a clear, straight pull that starts with the page resting at its very top.
 */

/** The main pages. Everything else (a challenge, a room, the mushaf, the admin screen...) has no refresh. */
export const REFRESH_PAGES: ReadonlySet<string> = new Set(['home', 'challenges', 'scores', 'library', 'settings']);

/** The indicator moves half as much as the finger. */
export const RESISTANCE = 0.5;
/** Pull (after the resistance) from which letting go refreshes: 200px of the finger. */
export const THRESHOLD = 100;
export const MAX_PULL = 130;
/** Finger movement before the direction is judged. */
const SLOP = 10;
/** Down at least this many times more than sideways. */
const STRAIGHT = 2;
/** The page must have been still for this long: not just brought to the top by a fling. */
export const SETTLE_MS = 250;
export const COOLDOWN_MS = 3000;

export interface PullStart {
  x: number;
  y: number;
  fingers: number;
  /** Where the page is scrolled to. */
  scrollY: number;
  /** A main page, no window open, and not inside something that scrolls by itself. */
  allowed: boolean;
  now: number;
}

export function createPull() {
  let from: { x: number; y: number } | null = null;
  let pulling = false;
  let distance = 0;
  let refreshing = false;
  let lastScroll = -Infinity;
  let lastRefresh = -Infinity;

  const cancel = () => {
    from = null;
    pulling = false;
    distance = 0;
  };

  return {
    scrolled(now: number) { lastScroll = now; },

    start({ x, y, fingers, scrollY, allowed, now }: PullStart) {
      cancel();
      if (!allowed || refreshing || fingers !== 1 || scrollY > 0) return;
      if (now - lastScroll < SETTLE_MS || now - lastRefresh < COOLDOWN_MS) return;
      from = { x, y };
    },

    /** Returns how far the indicator is pulled. */
    move(x: number, y: number, fingers = 1): number {
      if (!from) return 0;
      if (fingers !== 1) { cancel(); return 0; }
      const down = y - from.y;
      const sideways = Math.abs(x - from.x);
      if (!pulling) {
        if (Math.max(Math.abs(down), sideways) < SLOP) return 0;
        // Judged once: a sideways, slanted or upward move is never a pull, whatever it does next.
        if (down < sideways * STRAIGHT) { cancel(); return 0; }
        pulling = true;
      }
      distance = Math.min(MAX_PULL, Math.max(0, down * RESISTANCE));
      return distance;
    },

    /** The finger is lifted: true when this refreshes (then call `finished` at the end of it). */
    end(): boolean {
      const refresh = pulling && distance >= THRESHOLD;
      cancel();
      if (refresh) refreshing = true;
      return refresh;
    },

    cancel,

    finished(now: number) {
      refreshing = false;
      lastRefresh = now;
    },
  };
}
