/**
 * What the phone did with the finger, for a trial by hand: npm run dev:test:https shows it over the chat
 * (components/chat/TouchLog.tsx). vite.config.ts sets the constant, and in every build it is false: nothing of this is there.
 * Only times, places and names of events. Never what was written or said.
 */
declare const __MATIN_TOUCH_LOG__: boolean;
export const TOUCH_LOG: boolean = typeof __MATIN_TOUCH_LOG__ !== 'undefined' && __MATIN_TOUCH_LOG__;

const KEPT = 80;
let lines: string[] = [];
let zero = 0;
const listeners = new Set<() => void>();
const set = (next: string[]) => { lines = next; listeners.forEach((l) => l()); };

/** Counted from the last touch of the microphone. */
export const startNote = (): void => { zero = performance.now(); };
export const note = (text: string): void => set([...lines, `${((performance.now() - zero) / 1000).toFixed(2)}s ${text}`].slice(-KEPT));
export const clearNotes = (): void => set([]);
export const getNotes = (): string[] => lines;
export const onNotes = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
