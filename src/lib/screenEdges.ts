/**
 * The city fills the whole screen of an iPhone held sideways, under the notch too. Without
 * viewport-fit=cover, Safari leaves a dark band on each side. Only while the city is open: the other
 * pages are laid out for the space between the bands.
 */

/** Asks for the whole screen; the returned function gives the page back as it was. */
export function fillScreen(doc: Document = document): () => void {
  const meta = doc.querySelector('meta[name="viewport"]');
  const before = meta?.getAttribute('content');
  if (!meta || before == null || before.includes('viewport-fit')) return () => {};
  meta.setAttribute('content', `${before}, viewport-fit=cover`);
  return () => meta.setAttribute('content', before);
}

/** The colour behind the city's own page. */
export const CITY_BACK = '#0f151c';

/**
 * While the city is open the browser's bars and what lies beside the page are dark like the city: Safari
 * paints them in the page's own colours, which showed as a strip beside it. Returns the way back.
 */
export function darkEdges(doc: Document = document): () => void {
  const old = doc.querySelector('meta[name="theme-color"]');
  const before = old?.getAttribute('content') ?? null;
  const meta = old ?? doc.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', CITY_BACK);
  if (!old) doc.head.appendChild(meta);
  const pages = [doc.documentElement, doc.body];
  const styles = pages.map(({ style }) => [style.getPropertyValue('background'), style.getPropertyPriority('background')]);
  for (const { style } of pages) style.setProperty('background', CITY_BACK, 'important');
  return () => {
    if (!old) meta.remove();
    else if (before !== null) meta.setAttribute('content', before);
    pages.forEach(({ style }, i) => {
      style.removeProperty('background');
      if (styles[i][0]) style.setProperty('background', ...(styles[i] as [string, string]));
    });
  };
}

/** True in the app opened from the home screen, where the phone paints the bar of the clock itself. */
export const fromHomeScreen = () =>
  Boolean((navigator as any).standalone || window.matchMedia?.('(display-mode: standalone)').matches);

/**
 * An iPhone gives that bar the colour of the fixed box at the top of the screen, if it is wide, opaque and
 * more than ten pixels high. The city lying on its side is not seen as one, and the bar kept the green of
 * the app: this narrow band under the bar is what the phone finds instead.
 */
export const BAND = { position: 'fixed', top: 0, left: 0, right: 0, height: 12, zIndex: 60, background: CITY_BACK, pointerEvents: 'none' } as const;

export const EDGES = ['top', 'right', 'bottom', 'left'] as const;
/** Style of an unseen element as large as the part of the screen free of the notch and the home bar.
 *  --edge-*: the side of the phone each side of the city is on (sideways.ts). */
export const FREE_AREA = Object.fromEntries(EDGES.map((edge) => [edge, `var(--edge-${edge}, env(safe-area-inset-${edge}, 0px))`]));

/**
 * Tells the city's own page how wide the notch is on each side, for its buttons to stay clear of it
 * (--safe-* in durub-al-fajr/css/style.css): some browsers do not say so inside a frame.
 */
export function passEdges(freeArea: Element, city: Document | null | undefined): void {
  const style = getComputedStyle(freeArea);
  for (const edge of EDGES) {
    if (/^[\d.]+px$/.test(style[edge])) city?.documentElement?.style.setProperty(`--safe-${edge}`, style[edge]);
  }
}
