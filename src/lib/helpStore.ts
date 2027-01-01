/** "المساعدة": is its window open, and on which part. Opened by the top bar, the settings, and /help. */
import { useSyncExternalStore } from 'react';

export const HELP_PARTS = ['questions', 'videos', 'guide'] as const;
export type HelpPart = (typeof HELP_PARTS)[number];
export interface HelpState { isOpen: boolean; part: HelpPart }

let state: HelpState = { isOpen: false, part: 'questions' };
const listeners = new Set<() => void>();
const set = (next: HelpState) => { state = next; listeners.forEach((l) => l()); };

export const helpStore = {
  getState: () => state,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  open: (part: HelpPart = 'questions') => set({ isOpen: true, part }),
  show: (part: HelpPart) => set({ ...state, part }),
  close: () => set({ ...state, isOpen: false }),
};
export const useHelp = (): HelpState => useSyncExternalStore(helpStore.subscribe, helpStore.getState, helpStore.getState);
