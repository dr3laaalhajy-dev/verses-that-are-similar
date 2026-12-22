/**
 * Daily streak in the app: the server owns it (api/_lib/streakDay.ts, shared via ./streakDay).
 *   - +1 once per calendar day when the daily challenge is done; a missed day breaks it (0).
 *   - Days are counted in Makkah time (UTC+3), not with the device's clock zone.
 *   - The app keeps the server's stored streak and "lastStreakDay", and computes what to show.
 *   - "Today" is the server's (serverClock), and "today's challenge is done" is only
 *     lastStreakDay === today (doneToday): there is no other flag.
 *
 * Status:
 *   active  = done today, kept until midnight (Makkah) tomorrow.
 *   warning = done yesterday: do today's challenge before midnight (Makkah).
 *   zero    = broken (or never started).
 */
import {
  addDays,
  applyDailyActivity,
  msUntilStreakLost,
  normalizeStreakDay,
  restorableStreak,
  streakDayOf,
  streakDayStart,
  streakStatus,
} from './streakDay';
import { serverNow } from '../lib/serverClock';

export type StreakStatus = 'active' | 'warning' | 'zero';

export interface StreakInfo {
  streak: number;
  status: StreakStatus;
  /** Today's daily challenge is done. The only answer to that question in the app. */
  doneToday: boolean;
  /** true while the streak is at risk (done yesterday, not yet today). */
  isGracePeriod: boolean;
  hoursRemaining: number;
  /** Time until the streak is lost (HH:MM:SS). */
  timeLeftFormatted: string;
  /** The last day (Makkah, "YYYY-MM-DD") the daily challenge counted, '' if none. */
  lastPlayedDate: string;
  /** Broken: the streak that points can still restore, else 0. */
  lostStreak: number;
  message: string;
}

export const STREAK_KEY = 'quran_streak';
/** Server "lastStreakDay": '' = none (broken). Missing key = the server does not know days yet. */
export const STREAK_DAY_KEY = 'quran_last_streak_day';
const RESTORED_DAYS_KEY = 'quran_streak_restored_days';
/** The day of a daily challenge the server has not confirmed yet (no connection): sent again that day. */
const UNSENT_KEY = 'quran_daily_unsent';
/** Old keys (36-hour rule, "daily done" flag of the device): no longer used, removed when read. */
const OLD_KEYS = ['quran_last_played', 'quran_last_played_time', 'quran_daily_completed'];

export const STREAK_DEADLINE_TEXT = 'أكمل تحدي اليوم قبل منتصف الليل بتوقيت مكة';

/** Today's streak day (Makkah, the server's clock). */
export const getTodayStreakDay = (): string => streakDayOf(serverNow());

/**
 * What to show. `lastStreakDay === undefined` means the server does not send days yet
 * (08 SQL not run): the stored streak is shown as it is, with no countdown.
 */
export const calculateStreakInfo = (
  savedStreak: number,
  lastStreakDay: string | null | undefined,
  nowMs: number = serverNow()
): StreakInfo => {
  const stored = Number(savedStreak) > 0 ? Math.floor(Number(savedStreak)) : 0;
  const lastDay = normalizeStreakDay(lastStreakDay) ?? '';

  if (lastStreakDay === undefined) {
    return {
      streak: stored,
      status: stored > 0 ? 'active' : 'zero',
      doneToday: false,
      isGracePeriod: false,
      hoursRemaining: 0,
      timeLeftFormatted: '',
      lastPlayedDate: '',
      lostStreak: 0,
      message: stored > 0 ? 'شعلتك مشتعلة! حافظ عليها بإكمال التحدي اليومي كل يوم.' : 'ابدأ سلسلتك اليوم بإكمال التحدي اليومي!',
    };
  }

  const today = streakDayOf(nowMs);
  const status = streakStatus(stored, lastDay, today, nowMs);
  if (status === 'zero') {
    return {
      streak: 0,
      status: 'zero',
      doneToday: false,
      isGracePeriod: false,
      hoursRemaining: 0,
      timeLeftFormatted: '00:00:00',
      lastPlayedDate: lastDay,
      lostStreak: restorableStreak(stored, lastDay, today, nowMs),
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
    doneToday: !atRisk,
    isGracePeriod: atRisk,
    hoursRemaining: remainingMs / (1000 * 60 * 60),
    timeLeftFormatted: formatMilliseconds(remainingMs),
    lastPlayedDate: lastDay,
    lostStreak: 0,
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

/** The last day the server confirmed for a daily challenge sent from here (this session). */
let confirmedDay = '';

/** Today's challenge was done here and the server has not confirmed it yet. */
export const hasUnsentDaily = (): boolean => {
  try {
    const day = localStorage.getItem(UNSENT_KEY);
    if (!day) return false;
    if (day === getTodayStreakDay()) return true;
    localStorage.removeItem(UNSENT_KEY); // its day is over: the server decides, nothing is sent late
  } catch {}
  return false;
};

/** The server answered the daily challenge (player), or refused it (null). */
export const dailySent = (player: any): void => {
  confirmedDay = normalizeStreakDay(player?.lastStreakDay) ?? confirmedDay;
  try { localStorage.removeItem(UNSENT_KEY); } catch {}
};

/**
 * Keeps what the server sent (any player object: login, users/me, profile, leaderboard entry).
 * Returns the stored values, or null when the object has no streak, or was read before the daily
 * challenge just done here (an answer that comes late must not undo it).
 */
export const saveServerStreak = (p: any): { streak: number; lastStreakDay: string | null | undefined } | null => {
  if (!p || typeof p !== 'object') return null;
  const raw = p.streak ?? p.streakCount;
  if (typeof raw !== 'number') return null;
  const hasDay = Object.prototype.hasOwnProperty.call(p, 'lastStreakDay');
  const lastStreakDay = hasDay ? normalizeStreakDay(p.lastStreakDay) : undefined;
  // A broken streak comes as 0. What can still be restored is kept (the leaderboard does not send
  // it: then the number of the same last day stays), and calculateStreakInfo shows 0 anyway.
  const local = readLocalStreak();
  const known = hasUnsentDaily() ? local.lastStreakDay || '' : confirmedDay;
  if (hasDay && (lastStreakDay ?? '') < known) return null;
  const lost = Number(p.lostStreak) || (lastStreakDay && lastStreakDay === local.lastStreakDay ? local.streak : 0);
  const kept = raw > 0 ? raw : lost;
  const streak = kept > 0 ? Math.floor(kept) : 0;
  try {
    localStorage.setItem(STREAK_KEY, String(streak));
    if (hasDay) localStorage.setItem(STREAK_DAY_KEY, lastStreakDay ?? '');
    else localStorage.removeItem(STREAK_DAY_KEY);
  } catch {}
  return { streak, lastStreakDay };
};

/** The daily challenge was done on this device: the same rule as the server (shown at once), to be sent. */
export const applyLocalDailyActivity = (): { streak: number; lastStreakDay: string } => {
  const { streak, lastStreakDay } = readLocalStreak();
  const next = applyDailyActivity(streak, lastStreakDay ?? null, getTodayStreakDay(), serverNow());
  try {
    localStorage.setItem(STREAK_KEY, String(next.streak));
    localStorage.setItem(STREAK_DAY_KEY, next.lastStreakDay);
    localStorage.setItem(UNSENT_KEY, getTodayStreakDay());
  } catch {}
  return { streak: next.streak, lastStreakDay: next.lastStreakDay };
};

/** The days bought back with points, first and last (only to show them in the week). */
export const readRestoredDays = (): [string, string] | undefined => {
  try {
    const [from, to] = (localStorage.getItem(RESTORED_DAYS_KEY) || '').split(' ').map(normalizeStreakDay);
    return from && to ? [from, to] : undefined;
  } catch { return undefined; }
};

/** The streak was just restored (call before the server's answer is kept): last day + 1 to yesterday. */
export const saveRestoredDays = (): void => {
  const last = readLocalStreak().lastStreakDay;
  if (!last) return;
  try { localStorage.setItem(RESTORED_DAYS_KEY, `${addDays(last, 1)} ${addDays(getTodayStreakDay(), -1)}`); } catch {}
};

/** Time until the next daily challenge (midnight in Makkah), HH:MM:SS. */
export const timeToNextStreakDay = (nowMs: number = serverNow()): string =>
  formatMilliseconds(streakDayStart(addDays(streakDayOf(nowMs), 1)) - nowMs);

/** Removes everything the streak keeps on this device (logout / reset). */
export const clearLocalStreak = (): void => {
  confirmedDay = '';
  try {
    for (const k of [STREAK_KEY, STREAK_DAY_KEY, RESTORED_DAYS_KEY, UNSENT_KEY, ...OLD_KEYS]) localStorage.removeItem(k);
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
