/** The daily "done" screen: this week's days (Saturday to Friday, Makkah like the streak) and the ring. */
import { effectiveStreak, normalizeStreakDay } from '../../api/_lib/streakDay';

export { daysLabel } from '../../api/_lib/streakDay';

const DAY_MS = 86_400_000;
const NAMES = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];

export interface WeekDay {
  name: string;
  today: boolean;
  /** missed: after the last day done, and over. none: still to come, or before the streak. */
  state: 'done' | 'restored' | 'missed' | 'none';
}

/** Days are "YYYY-MM-DD". The `streak` days end at `lastDay`; restored days (first, last) are among them, not counted. */
export function streakWeek(streak: number, lastDay: string, today: string, restoredDays?: [string, string]): WeekDay[] {
  const now = Date.parse(today);
  const last = Date.parse(lastDay || today);
  const [from, to] = (restoredDays ?? ['', '']).map((d) => Date.parse(d)); // NaN: none
  let first = last - (Math.max(streak, lastDay ? 1 : 0) - 1) * DAY_MS;
  if (to <= last && to >= first) first -= to - from + DAY_MS;
  const saturday = now - ((new Date(now).getUTCDay() + 1) % 7) * DAY_MS;
  return NAMES.map((name, i) => {
    const day = saturday + i * DAY_MS;
    const state = day >= first && day <= last ? (day >= from && day <= to ? 'restored' : 'done')
      : lastDay && day > last && day < now ? 'missed' : 'none';
    return { name, state, today: day === now };
  });
}

/** How much of the day has passed (0 to 1), from the time left "HH:MM:SS". */
export function dayPassed(timeLeft: string): number {
  const [h = 0, m = 0, s = 0] = timeLeft.split(':').map(Number);
  const left = (h * 3600 + m * 60 + s) / 86_400;
  return timeLeft && left >= 0 && left <= 1 ? 1 - left : 0;
}

export function streakLabel(n: number): string {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان متتاليان';
  return n >= 3 && n <= 10 ? `${n} أيام متتالية` : `${n} يوماً متتالياً`;
}

/** lit: done today. fading: not yet today. broken: can be restored. out: over. */
export type FlameState = 'lit' | 'fading' | 'broken' | 'out';

export function flameState(status: 'active' | 'warning' | 'zero', lostStreak: number): FlameState {
  if (status === 'active') return 'lit';
  if (status === 'warning') return 'fading';
  return lostStreak > 0 ? 'broken' : 'out';
}

/** A player of the leaderboard, on `today`: the list may have been kept since yesterday. */
export function playerFlame(streak: unknown, lastStreakDay: unknown, today: string): { days: number; state: FlameState } {
  // Without the day (an old list) the number is shown, and nothing is said about today.
  if (lastStreakDay === undefined) return { days: Math.max(0, Math.floor(Number(streak) || 0)), state: Number(streak) > 0 ? 'fading' : 'out' };
  const days = effectiveStreak(streak, lastStreakDay, today);
  return { days, state: days === 0 ? 'out' : (normalizeStreakDay(lastStreakDay) ?? '') >= today ? 'lit' : 'fading' };
}
