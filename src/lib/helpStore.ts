/** "المساعدة": is its window open, and on which part. Opened by the top bar, the settings, and /help. */
import { useSyncExternalStore } from 'react';

export const HELP_PARTS = ['questions', 'videos', 'guide'] as const;
export type HelpPart = (typeof HELP_PARTS)[number];
/** video: the one that plays over the page (content/help/videos.ts). */
export interface HelpState { isOpen: boolean; part: HelpPart; video: string | null }

/** /help, /help/videos, /help/videos/new-group */
export const helpPath = ({ part, video }: Pick<HelpState, 'part' | 'video'>): string =>
  (video ? `/help/videos/${encodeURIComponent(video)}` : part === 'questions' ? '/help' : `/help/${part}`);

let state: HelpState = { isOpen: false, part: 'questions', video: null };
const listeners = new Set<() => void>();
const set = (next: HelpState) => { state = next; listeners.forEach((l) => l()); };

export const helpStore = {
  getState: () => state,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  open: (part: HelpPart = 'questions', video: string | null = null) => set({ isOpen: true, part, video }),
  show: (part: HelpPart) => set({ ...state, part }),
  play: (video: string | null) => set({ ...state, video }),
  close: () => set({ ...state, isOpen: false, video: null }),
};
export const useHelp = (): HelpState => useSyncExternalStore(helpStore.subscribe, helpStore.getState, helpStore.getState);
