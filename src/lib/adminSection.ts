/** The section of the dashboard asked for by an address (api/_lib/adminPlaces.ts): kept while the admin types the PIN. */
import { askPart } from './askedPart';
import { onAppRoute } from './appRoute';
import { readAdminRoute, type AdminPlace } from '../../api/_lib/adminPlaces';

let wanted: AdminPlace | null = null;
/** The settings have not opened the dashboard for it yet. */
let pending = false;
const listeners = new Set<() => void>();

export const isAdminSupportRoute = (route: string): boolean => readAdminRoute(route)?.place?.slug === 'support';
onAppRoute((route) => {
  const asked = readAdminRoute(route);
  // /admin alone is the dashboard's own address
  if (!asked || (!asked.place && /^\/admin\/?$/.test(route))) return;
  wanted = asked.place;
  // A part of the statistics, further down their page (StatsLostStreaks.tsx)
  if (wanted?.slug === 'lost-streaks') askPart('lost-streaks', '');
  pending = true;
  listeners.forEach((l) => l());
});

export const adminPageAsked = () => pending;
export const adminPageOpened = () => { pending = false; };
export const onAdminPageAsked = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const wantedAdminSection = (): string | null => wanted?.tab ?? null;
export const forgetAdminSection = () => { wanted = null; };
