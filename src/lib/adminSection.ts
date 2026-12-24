/** The support section of the dashboard, asked for by a notification: kept while the admin types the PIN. */
import { onAppRoute, settingsQuery } from './appRoute';

let wanted: 'support' | null = null;
/** The settings have not opened the dashboard for it yet. */
let pending = false;
const listeners = new Set<() => void>();

export const isAdminSupportRoute = (route: string): boolean => {
  const query = settingsQuery(route);
  return query?.get('page') === 'admin' && query.get('section') === 'support';
};
onAppRoute((route) => {
  if (!isAdminSupportRoute(route)) return;
  wanted = 'support';
  pending = true;
  listeners.forEach((l) => l());
});

export const adminPageAsked = () => pending;
export const adminPageOpened = () => { pending = false; };
export const onAdminPageAsked = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const wantedAdminSection = () => wanted;
export const forgetAdminSection = () => { wanted = null; };
