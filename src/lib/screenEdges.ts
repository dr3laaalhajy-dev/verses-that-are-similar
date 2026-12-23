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
