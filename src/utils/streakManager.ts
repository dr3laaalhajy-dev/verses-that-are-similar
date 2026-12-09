/**
 * Daily streak in the app: the server owns it (api/_lib/streakDay.ts, shared via ./streakDay).
 *   - +1 once per calendar day when the daily challenge is done; a missed day breaks it (0).
 *   - Days are counted at a fixed UTC+3 (Damascus), not with the device's clock zone.
 *   - The app keeps the server's stored streak and "lastStreakDay", and computes what to show.
 *
 * Status:
 *   active  = done today, kept until midnight Damascus time tomorrow.
 *   warning = done yesterday: do today's challenge before midnight Damascus time.
 *   zero    = broken (or never started).
 */
import {
  applyDailyActivity,
  msUntilStreakLost,
  normalizeStreakDay,
  streakDayOf,
  streakStatus,
} from './streakDay';

export type StreakStatus = 'active' | 'warning' | 'zero';

export interface StreakInfo {
  streak: number;
  status: StreakStatus;
  /** true while the streak is at risk (done yesterday, not yet today). */
  isGracePeriod: boolean;
  hoursRemaining: number;
  /** Time until the streak is lost (HH:MM:SS). */
  timeLeftFormatted: string;
  /** The last day (UTC+3, "YYYY-MM-DD") the daily challenge counted, '' if none. */
  lastPlayedDate: string;
  message: string;
}

export const STREAK_KEY = 'quran_streak';
/** Server "lastStreakDay": '' = none (broken). Missing key = the server does not know days yet. */
export const STREAK_DAY_KEY = 'quran_last_streak_day';
/** Old keys of the 36-hour rule: no longer used, removed when read. */
const OLD_KEYS = ['quran_last_played', 'quran_last_played_time'];

export const STREAK_DEADLINE_TEXT = 'أكمل تحدي اليوم قبل منتصف الليل بتوقيت دمشق';

/** The device's local date "YYYY-MM-DD" (used for the "daily challenge done today" flag, not the streak). */
export const getTodayLocalDateStr = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Today's streak day (UTC+3). */
export const getTodayStreakDay = (): string => streakDayOf();

/**
 * What to show. `lastStreakDay === undefined` means the server does not send days yet
 * (08 SQL not run): the stored streak is shown as it is, with no countdown.
 */
export const calculateStreakInfo = (
  savedStreak: number,
  lastStreakDay: string | null | undefined,
  nowMs: number = Date.now()
): StreakInfo => {
  const stored = Number(savedStreak) > 0 ? Math.floor(Number(savedStreak)) : 0;
  const lastDay = normalizeStreakDay(lastStreakDay) ?? '';

  if (lastStreakDay === undefined) {
    return {
      streak: stored,
      status: stored > 0 ? 'active' : 'zero',
      isGracePeriod: false,
      hoursRemaining: 0,
      timeLeftFormatted: '',
      lastPlayedDate: '',
      message: stored > 0 ? 'شعلتك مشتعلة! حافظ عليها بإكمال التحدي اليومي كل يوم.' : 'ابدأ سلسلتك اليوم بإكمال التحدي اليومي!',
    };
  }

  const today = streakDayOf(nowMs);
  const status = streakStatus(stored, lastDay, today);
  if (status === 'zero') {
    return {
      streak: 0,
      status: 'zero',
      isGracePeriod: false,
      hoursRemaining: 0,
      timeLeftFormatted: '00:00:00',
      lastPlayedDate: lastDay,
      message: stored > 0 && lastDay
        ? 'مرّ يوم كامل بلا تحدٍّ فانكسرت السلسلة. أكمل تحدي اليوم لبدء سلسلة جديدة!'
        : 'ابدأ سلسلتك اليوم بإكمال التحدي اليومي!',
    };
  }

  const remainingMs = msUntilStreakLost(stored, lastDay, nowMs);
  const atRisk = status === 'at_risk';
  return {
    streak: stored,
    status: atRisk ? 'warning' : 'active',
    isGracePeriod: atRisk,
    hoursRemaining: remainingMs / (1000 * 60 * 60),
    timeLeftFormatted: formatMilliseconds(remainingMs),
    lastPlayedDate: lastDay,
    message: atRisk
      ? `شعلتك في خطر! ${STREAK_DEADLINE_TEXT} حتى لا تنكسر السلسلة.`
      : 'أنجزت تحدي اليوم وشعلتك مشتعلة! عُد غداً لتزيدها.',
  };
};

/** The streak as kept on this device: { streak, lastStreakDay } (lastStreakDay undefined = unknown). */
export const readLocalStreak = (): { streak: number; lastStreakDay: string | null | undefined } => {
  if (typeof window === 'undefined') return { streak: 0, lastStreakDay: undefined };
  try {
    for (const k of OLD_KEYS) localStorage.removeItem(k);
    const streak = parseInt(localStorage.getItem(STREAK_KEY) || '0', 10) || 0;
    const day = localStorage.getItem(STREAK_DAY_KEY);
    return { streak, lastStreakDay: day === null ? undefined : (day || null) };
  } catch {
    return { streak: 0, lastStreakDay: undefined };
  }
};

/**
 * Keeps what the server sent (any player object: login, users/me, profile, leaderboard entry).
 * Returns the stored values, or null when the object has no streak.
 */
export const saveServerStreak = (p: any): { streak: number; lastStreakDay: string | null | undefined } | null => {
  if (!p || typeof p !== 'object') return null;
  const raw = p.streak ?? p.streakCount;
  if (typeof raw !== 'number') return null;
  const streak = raw > 0 ? Math.floor(raw) : 0;
  const hasDay = Object.prototype.hasOwnProperty.call(p, 'lastStreakDay');
  const lastStreakDay = hasDay ? normalizeStreakDay(p.lastStreakDay) : undefined;
  try {
    localStorage.setItem(STREAK_KEY, String(streak));
    if (hasDay) localStorage.setItem(STREAK_DAY_KEY, lastStreakDay ?? '');
    else localStorage.removeItem(STREAK_DAY_KEY);
  } catch {}
  return { streak, lastStreakDay };
};

/** The daily challenge was done on this device: the same rule as the server (shown at once). */
export const applyLocalDailyActivity = (): { streak: number; lastStreakDay: string } => {
  const { streak, lastStreakDay } = readLocalStreak();
  const next = applyDailyActivity(streak, lastStreakDay ?? null, getTodayStreakDay());
  try {
    localStorage.setItem(STREAK_KEY, String(next.streak));
    localStorage.setItem(STREAK_DAY_KEY, next.lastStreakDay);
  } catch {}
  return { streak: next.streak, lastStreakDay: next.lastStreakDay };
};

/** Removes everything the streak keeps on this device (logout / reset). */
export const clearLocalStreak = (): void => {
  try {
    for (const k of [STREAK_KEY, STREAK_DAY_KEY, ...OLD_KEYS]) localStorage.removeItem(k);
  } catch {}
};

export const formatMilliseconds = (ms: number): string => {
  if (ms <= 0) return '00:00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};
