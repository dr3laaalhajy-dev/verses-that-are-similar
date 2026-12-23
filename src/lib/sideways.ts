/**
 * The city is played sideways. Where the browser can turn the screen (Android), it is asked to. An
 * iPhone lets no page do that, so there the city itself is laid on its side on the upright screen,
 * its top towards the phone's right edge: the player only turns the phone, even with rotation locked.
 */
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

const isPhone = () =>
  Boolean(window.matchMedia?.('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
export const isIPhone = () => /iPhone|iPod/i.test(navigator.userAgent);
const mustTurn = () => isPhone() && window.innerHeight > window.innerWidth;

/** True while the city must be laid on its side: a phone or tablet whose screen stands upright. */
export function useSideways(): boolean {
  const [sideways, setSideways] = useState(mustTurn);
  useEffect(() => {
    let late: number[] = [];
    // An iPhone may tell of the turn before its new size is known, so the size is read again shortly after.
    const check = () => {
      late.forEach(clearTimeout);
      setSideways(mustTurn());
      late = [120, 400, 1000].map((ms) => window.setTimeout(() => setSideways(mustTurn()), ms));
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      late.forEach(clearTimeout);
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);
  return sideways;
}

let turnAsked = false;

/**
 * True while an iPhone player is to be asked to turn the phone (TurnPhone.tsx). Asked until the phone was
 * turned once or the player chose to go on without it; not again before the app is opened anew.
 */
export function useAskToTurn(sideways: boolean, open: boolean): [boolean, () => void] {
  const [asked, setAsked] = useState(turnAsked);
  const done = () => {
    turnAsked = true;
    setAsked(true);
  };
  useEffect(() => {
    if (open && !sideways) done();
  }, [open, sideways]);
  return [open && sideways && !asked && isIPhone(), done];
}

/** Asks for the full screen, then for it to lie sideways. Only from a tap; whatever is refused is left. */
export function askLandscape(): void {
  if (!isPhone()) return;
  const page = document.documentElement;
  const turn = () => {
    try {
      void (screen.orientation as any)?.lock?.('landscape')?.catch?.(() => {});
    } catch {}
  };
  try {
    const full = page.requestFullscreen?.();
    if (full) full.then(turn, turn);
    else turn();
  } catch {
    turn();
  }
}

export function leaveLandscape(): void {
  try {
    screen.orientation?.unlock?.();
  } catch {}
  try {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  } catch {}
}

/** The app keeps the full screen for the city and the halaqah over it; the city's page must not take it alone. */
export function keepFullScreen(city: Document | null | undefined): void {
  const page = city?.documentElement as any;
  if (page) page.requestFullscreen = page.webkitRequestFullscreen = null;
}

const inset = (edge: string) => `env(safe-area-inset-${edge}, 0px)`;

/** Place of the city's box, and where the notch and the home bar are on each of its sides (--edge-*). */
export function boxStyle(sideways: boolean): CSSProperties {
  // Laid on its side, the box has the phone's right edge above it and the phone's top on its left.
  const [top, right, bottom, left] = sideways ? ['right', 'bottom', 'left', 'top'] : ['top', 'right', 'bottom', 'left'];
  return {
    ...(sideways
      ? { top: 0, left: '100dvw', right: 'auto', bottom: 'auto', width: '100dvh', height: '100dvw', transformOrigin: '0 0', transform: 'rotate(90deg)' }
      : { inset: 0, width: '100%', height: '100dvh' }),
    '--edge-top': inset(top),
    '--edge-right': inset(right),
    '--edge-bottom': inset(bottom),
    '--edge-left': inset(left),
  } as unknown as CSSProperties;
}

/** "(min-width: 640px)" asked of a screen lying on its side is "(min-height: 640px)" of the upright one. */
export function turnQuery(query: string): string {
  const other: Record<string, string> = { width: 'height', height: 'width', portrait: 'landscape', landscape: 'portrait' };
  return query.replace(/\b(width|height|portrait|landscape)\b/g, (word) => other[word]);
}

/**
 * The halaqah's windows choose their layout by the size of the screen, which the browser still counts
 * upright. While the city lies on its side it is all there is on the screen, so the page's size queries
 * are turned with it. The returned function puts them back.
 */
export function turnQueries(doc: Document = document): () => void {
  const turned: Array<[MediaList, string]> = [];
  const visit = (rules: CSSRuleList | undefined) => {
    for (const rule of Array.from(rules ?? []) as any[]) {
      if (rule.media && typeof rule.media.mediaText === 'string' && !rule.href) {
        const before = rule.media.mediaText;
        const after = turnQuery(before);
        if (after !== before) {
          turned.push([rule.media, before]);
          rule.media.mediaText = after;
        }
      }
      if (rule.cssRules?.length) visit(rule.cssRules);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {} // a sheet of another site (the fonts) cannot be read
  }
  return () => {
    for (const [media, before] of turned) media.mediaText = before;
  };
}
