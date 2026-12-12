/**
 * Room invite links: /room/<code>, ?code=<code>, ?room=<code>, ?roomId=<code>.
 *
 * On a fresh page load the app rewrites the address to "/" (the view sync in AppContext) before
 * the deep-link code reads it, so the code is lost. We read it once while the app first renders
 * (before any effect), keep it in sessionStorage, and join after the player is logged in.
 * A visitor who is not logged in keeps the invite until they log in or create an account.
 */

export const PENDING_ROOM_CODE_KEY = 'matin_pending_room_code';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// A room's join code (6 letters / digits today) or a room id (UUID, used by in-app links).
const ROOM_CODE_RE = /^[A-Za-z0-9]{4,12}$/;
const ROOM_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a room id (UUID); false for a join code. The server finds them differently. */
export function isRoomId(value: string): boolean {
  return ROOM_ID_RE.test(value);
}

function clean(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  value = value.trim();
  return ROOM_CODE_RE.test(value) || ROOM_ID_RE.test(value) ? value : null;
}

/** The room code in a link, or null. */
export function readRoomCode(pathname: string, search: string): string | null {
  const segments = (pathname || '').replace(/^\/+/, '').split('/');
  if (segments[0] === 'room' && segments[1]) {
    const fromPath = clean(segments[1]);
    if (fromPath) return fromPath;
  }
  const params = new URLSearchParams(search || '');
  return clean(params.get('roomId') || params.get('room') || params.get('code'));
}

function sessionStore(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** Keep the room code of the current address (if any). Call before the address is rewritten. */
export function saveRoomCodeFromLocation(
  loc: { pathname: string; search: string } | null = typeof window !== 'undefined' ? window.location : null,
  storage: StorageLike | null = sessionStore(),
): string | null {
  if (!loc || !storage) return null;
  const code = readRoomCode(loc.pathname, loc.search);
  if (code) {
    try {
      storage.setItem(PENDING_ROOM_CODE_KEY, code);
    } catch {}
  }
  return code;
}

/** The kept room code, without removing it. */
export function peekPendingRoomCode(storage: StorageLike | null = sessionStore()): string | null {
  if (!storage) return null;
  try {
    return clean(storage.getItem(PENDING_ROOM_CODE_KEY));
  } catch {
    return null;
  }
}

/** The kept room code, removed so it is used once. */
export function takePendingRoomCode(storage: StorageLike | null = sessionStore()): string | null {
  const code = peekPendingRoomCode(storage);
  if (storage) {
    try {
      storage.removeItem(PENDING_ROOM_CODE_KEY);
    } catch {}
  }
  return code;
}
