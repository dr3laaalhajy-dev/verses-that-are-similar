import { swipePageTurn } from './mushafSwipe';

/** The quick tasbih of the home page: which dhikr is shown, and how many times it was said. */
export interface Tasbih { index: number; count: number }

const FULL = 100;
const SWIPE = 40;
/** Under this the finger only trembled: the press still counts. */
const TREMBLE = 10;

/** One more; after a hundred the next dhikr begins. */
export const countOne = ({ index, count }: Tasbih, total: number): Tasbih =>
  count >= FULL ? { index: (index + 1) % total, count: 1 } : { index, count: count + 1 };

/** The same dhikr from zero. */
export const resetCount = ({ index }: Tasbih): Tasbih => ({ index, count: 0 });

/** Another dhikr, counted from the start. The list goes round both ways. */
export const turnDhikr = ({ index }: Tasbih, turn: 'next' | 'prev', total: number): Tasbih =>
  ({ index: (index + (turn === 'next' ? 1 : total - 1)) % total, count: 0 });

/** The dhikr of a dot. The one already shown keeps its count. */
export const openDhikr = (now: Tasbih, index: number): Tasbih => index === now.index ? now : { index, count: 0 };

/** What a finger that moved (dx, dy) on the card meant. The direction is the Mushaf's own rule. */
export const readGesture = (dx: number, dy: number): 'press' | 'next' | 'prev' | 'nothing' =>
  Math.hypot(dx, dy) <= TREMBLE ? 'press' : swipePageTurn(dx, dy, SWIPE) ?? 'nothing';
