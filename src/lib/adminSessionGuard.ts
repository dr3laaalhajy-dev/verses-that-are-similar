/**
 * Admin session guard (admin stage 5).
 *
 * The server now refuses an admin token whose admin was revoked, deleted, or whose token_version
 * changed (PIN change, reactivation, permission change). When any request sent WITH the current
 * admin token gets 401, the admin session is over: it is cleared once and the player goes back
 * to the settings with a short message. Requests with a player token are never touched.
 * No retry and no extra request, so no request loop.
 */

export const ADMIN_SESSION_ENDED_MESSAGE = 'انتهت جلسة الإدارة، ادخل من جديد';

/** The Authorization header a fetch call sends, if any. */
export function authorizationOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  const read = (headers: HeadersInit | undefined | null): string | null => {
    if (!headers) return null;
    try {
      return new Headers(headers).get('Authorization');
    } catch {
      return null;
    }
  };
  const fromInit = read(init?.headers);
  if (fromInit) return fromInit;
  if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get('Authorization');
  return null;
}

/** True when this answer ends the admin session: 401 to a request carrying the admin token. */
export function endsAdminSession(status: number, authorization: string | null, adminToken: string | null): boolean {
  return status === 401 && !!adminToken && authorization === `Bearer ${adminToken}`;
}

/**
 * Wraps window.fetch. getToken returns the admin token in use now; onEnded runs once per token.
 * Returns a function that removes the wrapper.
 */
export function installAdminSessionGuard(getToken: () => string | null, onEnded: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return () => {};
  const previous = window.fetch;
  let endedFor: string | null = null;

  const guarded: typeof fetch = async (input, init) => {
    const response = await previous(input, init);
    try {
      const token = getToken();
      if (token && token !== endedFor && endsAdminSession(response.status, authorizationOf(input, init), token)) {
        endedFor = token;
        onEnded();
      }
    } catch {
      // never break the caller's request
    }
    return response;
  };

  window.fetch = guarded;
  return () => {
    if (window.fetch === guarded) window.fetch = previous;
  };
}
