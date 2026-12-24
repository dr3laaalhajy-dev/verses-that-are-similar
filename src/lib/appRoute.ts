/**
 * Every address a notification asks for: the one the app started with, a tap in the bell or on the phone
 * (app_navigate), and one the service worker sends to an open page. AppContext opens the view and drops what
 * follows the "?", so a window that needs it listens here. The same address can come twice.
 */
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

/** What follows the "?" of a /settings address (with or without the site's name), or null for any other. */
export function settingsQuery(route: string): URLSearchParams | null {
  const path = route.replace(/^https?:\/\/[^/]+/i, '');
  return /^\/settings\/?\?/.test(path) ? new URLSearchParams(path.slice(path.indexOf('?'))) : null;
}
