/** "مستواي في الحفظ" and "ملخص أسبوعي": which of the two windows is open. Opened by their rows, and /level and /week. */
import { useSyncExternalStore } from 'react';

export type LearningPage = 'level' | 'week';
let page: LearningPage | null = null;
const listeners = new Set<() => void>();
const set = (next: LearningPage | null) => { page = next; listeners.forEach((l) => l()); };

export const learningWindow = {
  getState: () => page,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  open: (next: LearningPage) => set(next),
  close: () => set(null),
};
export const useLearningPage = (): LearningPage | null => useSyncExternalStore(learningWindow.subscribe, learningWindow.getState, learningWindow.getState);
