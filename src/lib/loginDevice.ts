/**
 * A random id for this device, sent with login requests (loginDeviceId) so the server can
 * lock repeated wrong logins per device and let a device that logged in before keep
 * logging in during an attack (api/_lib/loginThrottle.ts).
 *
 * Created once and kept in localStorage under matin_login_device. It is never cleared on
 * logout or account deletion: clearLocalStorageKeepingLoginDevice() keeps it.
 * It identifies nothing but this browser / app install.
 */
export const LOGIN_DEVICE_KEY = 'matin_login_device';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function newUuid(): string | null {
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (!c) return null;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  if (typeof c.getRandomValues !== 'function') return null;
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** This device's login id, created on first use; null if storage or crypto is unavailable. */
export function getLoginDeviceId(): string | null {
  const s = storage();
  if (!s) return null;
  try {
    const saved = s.getItem(LOGIN_DEVICE_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = newUuid();
    if (!id) return null;
    s.setItem(LOGIN_DEVICE_KEY, id);
    return id;
  } catch {
    return null;
  }
}

/** The login body field: { loginDeviceId } when there is one, else nothing. */
export function loginDeviceField(): { loginDeviceId?: string } {
  const id = getLoginDeviceId();
  return id ? { loginDeviceId: id } : {};
}

/** localStorage.clear() that keeps this device's login id. */
export function clearLocalStorageKeepingLoginDevice(): void {
  const s = storage();
  if (!s) return;
  let kept: string | null = null;
  try {
    kept = s.getItem(LOGIN_DEVICE_KEY);
  } catch {}
  s.clear();
  if (kept && UUID.test(kept)) {
    try {
      s.setItem(LOGIN_DEVICE_KEY, kept);
    } catch {}
  }
}
