/**
 * Shared client user-preference defaults, normalization, clipboard copy, and DOM application helpers.
 * Pure functions keep AppContext, SettingsView, DailyAyah, and Node unit tests cleanly aligned.
 */

export type FontSizeOption = 'small' | 'medium' | 'large';

export interface UserPreferences {
  darkMode: boolean;
  fontSize: FontSizeOption;
  receiveInvites: boolean;
  showOnlineStatus: boolean;
  showDailyAyah: boolean;
  appRating?: number;
  appRatingNote?: string;
  [key: string]: unknown;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  darkMode: false,
  fontSize: 'medium',
  receiveInvites: true,
  showOnlineStatus: true,
  showDailyAyah: true,
};

export const FONT_SIZE_LABELS: { id: FontSizeOption; label: string }[] = [
  { id: 'small', label: 'صغير' },
  { id: 'medium', label: 'متوسط' },
  { id: 'large', label: 'كبير' },
];

export const RATING_LABELS: Record<number, string> = {
  1: 'يحتاج إلى تحسين',
  2: 'مقبول',
  3: 'جيد',
  4: 'جيد جداً',
  5: 'ممتاز ومفيد',
};

export function normalizeFontSize(value: unknown): FontSizeOption {
  if (value === 'small' || value === 'medium' || value === 'large') return value;
  return 'medium';
}

export function normalizeUserPreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    ...obj,
    darkMode: Boolean(obj.darkMode),
    fontSize: normalizeFontSize(obj.fontSize),
    receiveInvites: obj.receiveInvites !== false,
    showOnlineStatus: obj.showOnlineStatus !== false,
    showDailyAyah: obj.showDailyAyah !== false,
    ...(typeof obj.appRating === 'number' ? { appRating: obj.appRating } : {}),
    ...(typeof obj.appRatingNote === 'string' ? { appRatingNote: obj.appRatingNote } : {}),
  };
}

export function applyDocumentPreferences(
  prefs: Pick<UserPreferences, 'darkMode' | 'fontSize'>,
  root?: HTMLElement | null,
  doc?: Document | null,
): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  const targetRoot = root ?? targetDoc?.documentElement ?? null;
  if (!targetRoot) return;

  targetRoot.classList.toggle('dark', Boolean(prefs.darkMode));
  targetRoot.dataset.fontSize = normalizeFontSize(prefs.fontSize);

  const meta = targetDoc?.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', prefs.darkMode ? 'dark' : 'light');
  }
}

export function shouldBroadcastPresence(prefs: Pick<UserPreferences, 'showOnlineStatus'> | null | undefined): boolean {
  return prefs?.showOnlineStatus !== false;
}

export function shouldAcceptIncomingInvite(prefs: Pick<UserPreferences, 'receiveInvites'> | null | undefined): boolean {
  return prefs?.receiveInvites !== false;
}

export function shouldShowDailyAyah(prefs: Pick<UserPreferences, 'showDailyAyah'> | null | undefined): boolean {
  return prefs?.showDailyAyah !== false;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to legacy textarea selection copy for restricted/non-HTTPS WebViews.
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}
