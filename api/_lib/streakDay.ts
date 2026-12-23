/**
 * Daily streak owned by the server (shared with the app: src/utils/streakDay.ts re-exports this file).
 *
 * Rules:
 *   - A "day" is a calendar day in Makkah / Riyadh (UTC+3, no summer time), the same for every player.
 *     Computed with plain arithmetic, so it never depends on the device's time-zone data.
 *   - The daily challenge adds +1 once per day.
 *   - Last activity today or yesterday: the streak stays. A whole calendar day without activity: 0.
 *   - After a break the first activity makes it 1, then +1 each day.
 *   - A broken streak can be bought back until midnight (Makkah) of the day it broke, before the next daily challenge
 *     (restorableStreak); doing the challenge first starts from 1 and the old streak is gone.
 *   - The shown streak is computed when read (effectiveStreak): no cron, no write needed.
 *
 * Pure functions, no imports: safe for the API (Node) and the app (Vite / Capacitor).
 */

export const STREAK_UTC_OFFSET_HOURS = 3;
/**
 * The change from UTC days (offset 0) to Makkah days: a challenge done between midnight and 3 am in
 * Makkah was kept under the day before, so the same player, at the same hour of the next night, would
 * seem to have missed a day. After a last day up to this one, the old end of the day (midnight UTC,
 * 3 am in Makkah) is still accepted. Nothing is counted twice. Can be removed in 2027.
 */
export const STREAK_LAST_UTC_DAY = '2026-12-31';
/** The badge "30 days in a row". */
export const STREAK_BADGE_DAYS = 30;
/** Points to restore a broken streak, and for how many days (1: only the day it broke). */
export const STREAK_RESTORE_COST = 50;
export const STREAK_RESTORE_DAYS = 1;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const OFFSET_MS = STREAK_UTC_OFFSET_HOURS * HOUR_MS;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

export type StreakDayStatus = 'active' | 'at_risk' | 'zero';

/** The streak day ("YYYY-MM-DD", Makkah) of a moment (default: now). */
export function streakDayOf(ms: number = Date.now()): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" (also accepts a longer ISO string) -> the same day, or null if not a real date. */
export function normalizeStreakDay(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = DAY_RE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** The moment a streak day starts (midnight in Makkah). */
export function streakDayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - OFFSET_MS;
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"); negative if `to` is before `from`. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / DAY_MS);
}

/** Days since the last day done, as the rules see it (STREAK_LAST_UTC_DAY: 1 until midnight UTC, not 2). */
function daysSince(last: string, today: string, nowMs: number): number {
  const d = daysBetween(last, today);
  const oldEndOfDay = Date.parse(`${today}T00:00:00Z`);
  const stillOldDay = last <= STREAK_LAST_UTC_DAY && nowMs >= streakDayStart(today) && nowMs < oldEndOfDay;
  return d === 2 && stillOldDay ? 1 : d;
}

function cleanStreak(streak: unknown): number {
  const n = Number(streak);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * The streak to show today: the stored value if the last activity was today or yesterday,
 * otherwise 0 (a whole day was missed, or there is no last day at all).
 */
export function effectiveStreak(streak: unknown, lastDay: unknown, today: string = streakDayOf(), nowMs: number = Date.now()): number {
  const s = cleanStreak(streak);
  const last = normalizeStreakDay(lastDay);
  if (!s || !last) return 0;
  const d = daysSince(last, today, nowMs);
  return d <= 1 ? s : 0; // d < 0 (clock skew): treated as today
}

/** active = done today; at_risk = done yesterday (do today's challenge to keep it); zero = broken. */
export function streakStatus(streak: unknown, lastDay: unknown, today: string = streakDayOf(), nowMs: number = Date.now()): StreakDayStatus {
  if (effectiveStreak(streak, lastDay, today, nowMs) === 0) return 'zero';
  const last = normalizeStreakDay(lastDay)!;
  return daysBetween(last, today) <= 0 ? 'active' : 'at_risk';
}

/** The day `n` days after `day`. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Days left to restore the streak, today included. 0 = not broken, or too late. */
export function restoreDaysLeft(lastDay: unknown, today: string = streakDayOf(), nowMs: number = Date.now()): number {
  const last = normalizeStreakDay(lastDay);
  const missed = last ? daysSince(last, today, nowMs) - 1 : 0;
  return missed >= 1 ? Math.max(0, STREAK_RESTORE_DAYS + 1 - missed) : 0;
}

/** The streak that can be restored, 0 if none. */
export function restorableStreak(streak: unknown, lastDay: unknown, today: string = streakDayOf(), nowMs: number = Date.now()): number {
  return restoreDaysLeft(lastDay, today, nowMs) > 0 ? cleanStreak(streak) : 0;
}

export interface DailyActivityResult {
  streak: number;
  lastStreakDay: string;
  /** false when the activity was already counted today (nothing to write). */
  changed: boolean;
}

/** The daily challenge was done on `today`: +1 once per day, 1 after a break or the first time. */
export function applyDailyActivity(streak: unknown, lastDay: unknown, today: string = streakDayOf(), nowMs: number = Date.now()): DailyActivityResult {
  const s = cleanStreak(streak);
  const last = normalizeStreakDay(lastDay);
  if (last) {
    const d = daysSince(last, today, nowMs);
    if (d <= 0) {
      // Already counted today (or a clock ahead of ours): keep it, at least 1.
      return { streak: Math.max(1, s), lastStreakDay: last, changed: s < 1 };
    }
    if (d === 1) return { streak: s + 1, lastStreakDay: today, changed: true };
  }
  return { streak: 1, lastStreakDay: today, changed: true };
}

/**
 * Milliseconds until the streak is lost if no daily challenge is done: the end of tomorrow when
 * done today, the end of today when done yesterday (midnight in Makkah). 0 when already broken.
 */
export function msUntilStreakLost(streak: unknown, lastDay: unknown, nowMs: number = Date.now()): number {
  const today = streakDayOf(nowMs);
  const status = streakStatus(streak, lastDay, today, nowMs);
  if (status === 'zero') return 0;
  const oldEndOfDay = daysBetween(normalizeStreakDay(lastDay)!, today) === 2;
  const deadline = oldEndOfDay
    ? Date.parse(`${today}T00:00:00Z`)
    : streakDayStart(today) + (status === 'active' ? 2 : 1) * DAY_MS;
  return Math.max(0, deadline - nowMs);
}

/** Best streak ever, for the "30 days" badge: a badge once earned is never taken away. */
export function bestStreakOf(bestStreak: unknown, streak: unknown): number {
  return Math.max(cleanStreak(bestStreak), cleanStreak(streak));
}

/** The number of days in words: "12 يوماً". */
export function daysLabel(n: number): string {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  return n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوماً`;
}
