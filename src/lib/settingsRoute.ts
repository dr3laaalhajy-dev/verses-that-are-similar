/**
 * The inner page of the settings that an address names (/settings?page=myReports). Opening the settings puts "/settings" in the
 * address, so what follows the "?" is kept here until the settings are on the screen.
 */
import { onAppRoute, settingsQuery } from './appRoute';

export const SETTINGS_ROUTE_PAGES = ['profile', 'password', 'blocked', 'myReports', 'avatar', 'frames', 'certificates', 'fontSettings', 'notifications', 'admin'] as const;
export type SettingsRoutePage = (typeof SETTINGS_ROUTE_PAGES)[number];

/** null for any other address, and for a page that does not exist. */
export const settingsPageOf = (route: string): SettingsRoutePage | null => {
  const page = settingsQuery(route)?.get('page');
  return SETTINGS_ROUTE_PAGES.find((p) => p === page) ?? null;
};
export const settingsAddress = (page: SettingsRoutePage | 'main'): string => (page === 'main' ? '/settings' : `/settings?page=${page}`);

let wanted: SettingsRoutePage | null = null;
const listeners = new Set<() => void>();
onAppRoute((route) => {
  const page = settingsPageOf(route);
  // Another place was asked for since: the settings opened later start at their list
  if (!page) { if (route && !/^\/settings\/?$/.test(route)) wanted = null; return; }
  wanted = page;
  listeners.forEach((l) => l());
});

/** The page asked for, once. */
export const takeSettingsPage = (): SettingsRoutePage | null => { const page = wanted; wanted = null; return page; };
export const onSettingsPageAsked = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
