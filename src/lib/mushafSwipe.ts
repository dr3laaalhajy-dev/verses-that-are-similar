/**
 * Page turning by swipe / mouse drag in the Mushaf (Arabic, right-to-left book):
 * grab the page's left edge and pull it to the right (dx > 0) = next page;
 * pull from right to left (dx < 0) = previous page.
 * Returns null for a short or mostly vertical movement (a tap, a scroll, a pan).
 */
export function swipePageTurn(dx: number, dy: number, threshold: number): 'next' | 'prev' | null {
  if (Math.abs(dx) <= threshold || Math.abs(dx) <= Math.abs(dy) * 1.3) return null;
  return dx > 0 ? 'next' : 'prev';
}

const ease = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * The turning leaf: the angle of each strip, from the spine (right edge) to the free left edge.
 * 0 = lying on the page, 180 = turned over to the right. The free edge goes first and the spine
 * follows, which is what bends the paper. Progress 0 -> 1 is "next", 1 -> 0 is "previous".
 */
export function leafAngles(progress: number, strips: number): number[] {
  const edge = 180 * ease(progress / 0.72);
  const spine = 180 * ease((progress - 0.16) / 0.84);
  return Array.from({ length: strips }, (_, i) => spine + ((edge - spine) * i) / (strips - 1));
}
