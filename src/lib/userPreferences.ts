/**
 * Shared client user-preference defaults, normalization, clipboard copy, and DOM application helpers.
 * Pure functions keep AppContext, SettingsView, DailyAyah, and Node unit tests cleanly aligned.
 */

export type FontSizeOption = 'small' | 'medium' | 'large';
export type FontFamilyOption = 'tajawal' | 'almarai' | 'ibm-plex' | 'cairo' | 'readex-pro' | 'alexandria';
export type FontWeightOption = 'normal' | 'bold';

export interface FontFamilyMeta {
  id: FontFamilyOption;
  name: string;
  arabicLabel: string;
  description: string;
  cssFamily: string;
}

export interface UserPreferences {
  darkMode: boolean;
  fontSize: FontSizeOption;
  fontFamily: FontFamilyOption;
  fontWeight: FontWeightOption;
  receiveInvites: boolean;
  showOnlineStatus: boolean;
  showDailyAyah: boolean;
  notificationsEnabled: boolean;
  adhkarNotifications: boolean;
  occasionsNotifications: boolean;
  streakNotifications: boolean;
  friendNotifications: boolean;
  appRating?: number;
  appRatingNote?: string;
  [key: string]: unknown;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  darkMode: false,
  fontSize: 'medium',
  fontFamily: 'tajawal',
  fontWeight: 'normal',
  receiveInvites: true,
  showOnlineStatus: true,
  showDailyAyah: true,
  notificationsEnabled: true,
  adhkarNotifications: true,
  occasionsNotifications: true,
  streakNotifications: true,
  friendNotifications: true,
};

export const FONT_SIZE_LABELS: { id: FontSizeOption; label: string; previewPx: string }[] = [
  { id: 'small', label: 'صغير', previewPx: '14.5px' },
  { id: 'medium', label: 'متوسط', previewPx: '16px' },
  { id: 'large', label: 'كبير', previewPx: '17.5px' },
];

export const FONT_FAMILY_OPTIONS: FontFamilyMeta[] = [
  {
    id: 'tajawal',
    name: 'Tajawal',
    arabicLabel: 'تجول (الافتراضي)',
    description: 'الخط الأساسي المتوازن للواجهات والقراءة السريعة',
    cssFamily: '"Tajawal", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'almarai',
    name: 'Almarai',
    arabicLabel: 'المراعي',
    description: 'خط هندسي حديث ناعم الحواف ومريح للعين',
    cssFamily: '"Almarai", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'ibm-plex',
    name: 'IBM Plex Sans Arabic',
    arabicLabel: 'آي بي إم بلكس عربي',
    description: 'واضح ومنظم بدقة احترافية لقوائم الإعدادات والأرقام',
    cssFamily: '"IBM Plex Sans Arabic", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'cairo',
    name: 'Cairo',
    arabicLabel: 'القاهرة',
    description: 'خط عربي عصري واضح الحروف وبارز في العناوين',
    cssFamily: '"Cairo", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'readex-pro',
    name: 'Readex Pro',
    arabicLabel: 'ريديكس برو',
    description: 'مُصمّم لقراءة النصوص الطويلة بمسافات مريحة',
    cssFamily: '"Readex Pro", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'alexandria',
    name: 'Alexandria',
    arabicLabel: 'الإسكندرية',
    description: 'خط أنيق يجمع بين البساطة والوضوح العربي الأصيل',
    cssFamily: '"Alexandria", ui-sans-serif, system-ui, sans-serif',
  },
];

export const FONT_WEIGHT_OPTIONS: { id: FontWeightOption; label: string; description: string }[] = [
  { id: 'normal', label: 'عادي', description: 'سمك متوازن ومعتدل للقراءة اليومية' },
  { id: 'bold', label: 'غامق', description: 'خط أعرض وأكثر وضوحاً في جميع الشاشات' },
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

export function normalizeFontFamily(value: unknown): FontFamilyOption {
  if (
    value === 'tajawal' ||
    value === 'almarai' ||
    value === 'ibm-plex' ||
    value === 'cairo' ||
    value === 'readex-pro' ||
    value === 'alexandria'
  ) {
    return value;
  }
  return 'tajawal';
}

export function normalizeFontWeight(value: unknown): FontWeightOption {
  if (value === 'bold' || value === 'normal') return value;
  return 'normal';
}

export function getFontFamilyMeta(id: FontFamilyOption): FontFamilyMeta {
  return FONT_FAMILY_OPTIONS.find((item) => item.id === id) ?? FONT_FAMILY_OPTIONS[0];
}

export function normalizeUserPreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    ...obj,
    darkMode: Boolean(obj.darkMode),
    fontSize: normalizeFontSize(obj.fontSize),
    fontFamily: normalizeFontFamily(obj.fontFamily),
    fontWeight: normalizeFontWeight(obj.fontWeight),
    receiveInvites: obj.receiveInvites !== false,
    showOnlineStatus: obj.showOnlineStatus !== false,
    showDailyAyah: obj.showDailyAyah !== false,
    notificationsEnabled: obj.notificationsEnabled !== false,
    adhkarNotifications: obj.adhkarNotifications !== false,
    occasionsNotifications: obj.occasionsNotifications !== false,
    streakNotifications: obj.streakNotifications !== false,
    friendNotifications: obj.friendNotifications !== false,
    ...(typeof obj.appRating === 'number' && obj.appRating >= 1 && obj.appRating <= 5
      ? { appRating: Math.round(obj.appRating) }
      : {}),
    ...(typeof obj.appRatingNote === 'string' ? { appRatingNote: obj.appRatingNote } : {}),
  };
}

/**
 * Replaces the single saved rating with the user's latest selection so only the newest rating counts.
 */
export function applyAppRating(
  prev: unknown,
  stars: number,
  note: string,
): UserPreferences {
  const normalized = normalizeUserPreferences(prev);
  const clamped = Math.max(1, Math.min(5, Math.round(stars)));
  if (!Number.isFinite(stars) || stars < 1) {
    return normalized;
  }
  return {
    ...normalized,
    appRating: clamped,
    appRatingNote: note.trim(),
  };
}

export function applyDocumentPreferences(
  prefs: Pick<UserPreferences, 'darkMode' | 'fontSize'> &
    Partial<Pick<UserPreferences, 'fontFamily' | 'fontWeight'>>,
  root?: HTMLElement | null,
  doc?: Document | null,
): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  const targetRoot = root ?? targetDoc?.documentElement ?? null;
  if (!targetRoot) return;

  targetRoot.classList.toggle('dark', Boolean(prefs.darkMode));
  targetRoot.dataset.fontSize = normalizeFontSize(prefs.fontSize);
  targetRoot.dataset.fontFamily = normalizeFontFamily(prefs.fontFamily);
  targetRoot.dataset.fontWeight = normalizeFontWeight(prefs.fontWeight);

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

export function shouldSendAdhkarNotifications(
  prefs: Partial<Pick<UserPreferences, 'notificationsEnabled' | 'adhkarNotifications'>> | null | undefined
): boolean {
  return prefs?.notificationsEnabled !== false && prefs?.adhkarNotifications !== false;
}

export function shouldSendOccasionsNotifications(
  prefs: Partial<Pick<UserPreferences, 'notificationsEnabled' | 'occasionsNotifications'>> | null | undefined
): boolean {
  return prefs?.notificationsEnabled !== false && prefs?.occasionsNotifications !== false;
}

export function shouldSendStreakNotifications(
  prefs: Partial<Pick<UserPreferences, 'notificationsEnabled' | 'streakNotifications'>> | null | undefined
): boolean {
  return prefs?.notificationsEnabled !== false && prefs?.streakNotifications !== false;
}

export function shouldSendFriendNotifications(
  prefs: Partial<Pick<UserPreferences, 'notificationsEnabled' | 'friendNotifications'>> | null | undefined
): boolean {
  return prefs?.notificationsEnabled !== false && prefs?.friendNotifications !== false;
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
