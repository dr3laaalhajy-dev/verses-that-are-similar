/**
 * Admin access from the player's own account (admin stage 4).
 *
 * - The server says whether this player is an admin: GET /api/admin?action=status, sent with
 *   the player's session by the /api fetch wrapper (src/lib/playerSession.ts, unchanged).
 * - An admin token issued to a player (player-login / activate) carries playerId and exp; it is
 *   used directly only while it is not expired and belongs to the player signed in now.
 * - The admin token and its data live under the same keys the dashboard already reads
 *   (quran_admin_*), so the rest of the code works unchanged.
 */

export interface PlayerAdminStatus {
  admin: boolean;
  role?: string;
  activated?: boolean;
}

export const NOT_ADMIN: PlayerAdminStatus = { admin: false };

/** Every key the admin dashboard keeps in localStorage. */
export const ADMIN_STORAGE_KEYS = [
  'quran_admin_token',
  'quran_admin_super',
  'quran_admin_role',
  'quran_admin_username',
  'quran_admin_name',
  'quran_admin_id',
  'quran_admin_can_manage_users',
  'quran_admin_can_add_admins',
] as const;

export const PIN_MIN_LENGTH = 6;
export const ADMIN_PIN_NOTE = 'هذا الرمز السري خاص بلوحة الإدارة وليس كلمة مرور حسابك. احفظه جيداً.';
export const ADMIN_FORGOT_PIN = 'نسيت الرمز؟ تواصل مع المؤسس لإعادة التفعيل';
export const PIN_CHANGED_MESSAGE = 'تم تغيير الرمز، ادخل من جديد';

type StorageLike = Pick<Storage, 'getItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * The server's answer for this player. Any failure (401, network, odd body) is simply
 * "not an admin": nothing is shown to the player.
 */
export async function fetchPlayerAdminStatus(fetchImpl: typeof fetch = fetch): Promise<PlayerAdminStatus> {
  try {
    const res = await fetchImpl('/api/admin?action=status');
    if (!res.ok) return NOT_ADMIN;
    const data = await res.json().catch(() => null);
    if (!data || data.admin !== true) return NOT_ADMIN;
    return { admin: true, role: typeof data.role === 'string' ? data.role : undefined, activated: data.activated === true };
  } catch {
    return NOT_ADMIN;
  }
}

/** Subtitle of the "لوحة الإدارة" row. */
export function adminRowSubtitle(status: PlayerAdminStatus | null | undefined): string {
  return status?.activated ? 'ادخل برمزك السري' : 'فعّل حسابك برمز التفعيل';
}

/** The claims of a JWT (not verified: the server checks it on every call). */
export function readTokenClaims(token: string | null | undefined): Record<string, any> | null {
  if (!token || typeof token !== 'string') return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = typeof atob === 'function'
      ? decodeURIComponent(Array.from(atob(padded), (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''))
      : Buffer.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(json);
    return claims && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

/** An admin token issued to a player account (it names the player). */
export function isPlayerAdminToken(token: string | null | undefined): boolean {
  const claims = readTokenClaims(token);
  return claims != null && claims.playerId != null;
}

/** True when the saved admin token belongs to this player and has not expired. */
export function canUseSavedAdminToken(token: string | null | undefined, playerId: unknown, now = Date.now()): boolean {
  const claims = readTokenClaims(token);
  if (!claims || claims.playerId == null || playerId == null || playerId === '') return false;
  if (String(claims.playerId) !== String(playerId)) return false;
  const exp = Number(claims.exp);
  return Number.isFinite(exp) && exp * 1000 > now;
}

/** Removes the admin token and its data (keeps everything else). */
export function clearStoredAdminSession(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  for (const key of ADMIN_STORAGE_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

/** XXXX-XXXX while typing: capitals, letters and digits only, the dash added after 4. */
export function formatActivationCodeInput(raw: string): string {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function isCompleteActivationCode(code: string): boolean {
  return /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);
}

/** The first problem with the activation form, or null. */
export function activationFormError(code: string, pin: string, confirm: string): string | null {
  if (!isCompleteActivationCode(code)) return 'اكتب رمز التفعيل كاملاً (8 خانات)';
  if (pin.length < PIN_MIN_LENGTH) return 'الرمز السري يجب ألا يقل عن 6 خانات';
  if (pin !== confirm) return 'الرمزان السريان غير متطابقين';
  return null;
}

/** The first problem with the change-PIN form, or null. */
export function changePinFormError(current: string, next: string, confirm: string): string | null {
  if (!current) return 'اكتب الرمز السري الحالي';
  if (next.length < PIN_MIN_LENGTH) return 'الرمز السري الجديد يجب ألا يقل عن 6 خانات';
  if (next !== confirm) return 'الرمزان السريان الجديدان غير متطابقين';
  return null;
}
