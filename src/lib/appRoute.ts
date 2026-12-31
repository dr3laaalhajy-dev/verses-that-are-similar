/**
 * Every address a notification asks for: the one the app started with, a tap in the bell or on the phone
 * (app_navigate), and one the service worker sends to an open page. AppContext opens the view and drops what
 * follows the "?", so a window that needs it listens here. The same address can come twice.
 */
/** The address the app started with: read now, before the first page rewrites it. */
export const startAddress: string = typeof window === 'undefined' || !window.location
  ? '' : `${window.location.pathname || ''}${window.location.search || ''}${window.location.hash || ''}`;

export function onAppRoute(listener: (route: string) => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  listener(`${window.location?.pathname}${window.location?.search}`);
  window.addEventListener('app_navigate', (e) => listener(String((e as CustomEvent).detail?.route || '')));
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker?.addEventListener?.('message', (e) => {
      if (e.data?.type === 'DEEP_LINK_NAVIGATE') listener(String(e.data.data?.route || e.data.route || e.data.url || ''));
    });
  }
}

/**
 * What a /settings address asks for (with or without the site's name), or null for any other.
 * /settings/admin/support is /settings?page=admin&section=support.
 */
export function settingsQuery(route: string): URLSearchParams | null {
  const path = route.replace(/^https?:\/\/[^/]+/i, '');
  const [, page, section] = path.match(/^\/settings\/([\w-]+)(?:\/([\w-]+))?\/?(?:[?#]|$)/) ?? [];
  if (page) return new URLSearchParams({ page, ...(section ? { section } : {}) });
  return /^\/settings\/?\?/.test(path) ? new URLSearchParams(path.slice(path.indexOf('?'))) : null;
}

const FOR_LOGIN_KEY = 'matin_route_after_login';
/** The address opened while nobody is signed in: kept in this tab, and opened once after the login. '/' is not kept (false). */
export function keepRouteForLogin(route: string): boolean {
  const path = String(route || '').replace(/^https?:\/\/[^/]+/i, '');
  // A room and a group keep their own note (roomLink.ts, groupStore.ts)
  if (!path || (/^\/?(?:[?#]|$)/.test(path) && !path.includes('streak=1')) || /^\/(login|auth|room|group)(?:[/?#]|$)/.test(path)) return false;
  try { window.sessionStorage.setItem(FOR_LOGIN_KEY, path); return true; } catch { return false; }
}
export function takeRouteForLogin(): string | null {
  try {
    const route = window.sessionStorage.getItem(FOR_LOGIN_KEY);
    window.sessionStorage.removeItem(FOR_LOGIN_KEY);
    return route;
  } catch { return null; }
}
