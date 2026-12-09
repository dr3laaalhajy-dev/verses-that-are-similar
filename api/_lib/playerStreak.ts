/**
 * Server side of the daily streak (rules in ./streakDay.ts).
 *
 * Columns added by supabase/hotfix/08-streak-last-day.sql: "lastStreakDay" (date) and
 * "bestStreak" (int, never goes down). Until 08 is run they do not exist; everything here then
 * falls back to the old, safe behaviour: the stored streak is shown as it is and never raised.
 */
import { applyDailyActivity, bestStreakOf, effectiveStreak, streakDayOf } from './streakDay.js';

export const STREAK_COLUMNS = ['lastStreakDay', 'bestStreak'] as const;
const STREAK_SELECT = STREAK_COLUMNS.join(', ');

/** True when the row was read with the 08 columns (they exist in the database). */
export function hasStreakColumns(row: any): boolean {
  return !!row && typeof row === 'object' && Object.prototype.hasOwnProperty.call(row, 'lastStreakDay');
}

/** The streak to show: computed from the last day when known, else the stored value (before 08). */
export function shownStreak(row: any, today: string = streakDayOf()): number {
  if (!row) return 0;
  if (hasStreakColumns(row)) return effectiveStreak(row.streak, row.lastStreakDay, today);
  return Number(row.streak) > 0 ? Math.floor(Number(row.streak)) : 0;
}

/** For the "30 days" badge: the best streak ever (a badge once earned is never taken away). */
export function badgeStreak(row: any): number {
  return bestStreakOf(row?.bestStreak, row?.streak);
}

/** Same row with streak = the shown value (and bestStreak filled in). Rows without 08 columns are unchanged. */
export function withShownStreak<T extends Record<string, any>>(row: T, today: string = streakDayOf()): T {
  if (!hasStreakColumns(row)) return row;
  return { ...row, streak: effectiveStreak(row.streak, row.lastStreakDay, today), bestStreak: badgeStreak(row) };
}

/** A missing column error (the 08 SQL has not been run on this database yet). */
export function isMissingStreakColumn(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const text = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return (code === '42703' || code === 'PGRST204' || /column/i.test(text)) &&
    STREAK_COLUMNS.some(c => text.includes(c));
}

/**
 * Runs a players query with the streak columns added to `baseColumns`; if the database does not
 * have them yet, runs it again without them (old behaviour). Returns the query's { data, error }.
 */
export async function selectWithStreakColumns(
  baseColumns: string,
  run: (columns: string) => PromiseLike<{ data: any; error: any }>
): Promise<{ data: any; error: any }> {
  const withStreak = await run(`${baseColumns}, ${STREAK_SELECT}`);
  if (withStreak?.error && isMissingStreakColumn(withStreak.error)) {
    return run(baseColumns);
  }
  return withStreak;
}

/**
 * Was this POST /api/player-score body the daily challenge being done?
 *   - new app versions send dailyDone: true;
 *   - old APKs: incrementStreak sends { username, name, streak, streakCount, totalPoints } with no
 *     `score`; updateStatsAfterWin (any solo win) sends `score` / totalCups and is NOT counted.
 */
export function isDailyActivityBody(body: any): boolean {
  if (!body || typeof body !== 'object') return false;
  if (body.dailyDone === true || body.dailyDone === 'true') return true;
  const sendsStreak = body.streak !== undefined || body.streakCount !== undefined;
  if (!sendsStreak) return false;
  const soloWinShape = ['score', 'totalCups', 'trophiesCount', 'points', 'challengeId', 'rewardPoints', 'source']
    .some(k => body[k] !== undefined);
  return !soloWinShape;
}

/**
 * The columns to write for a daily activity, or null when nothing changes
 * (already counted today, or the 08 columns do not exist yet: the streak is then left as it is).
 */
export function dailyActivityUpdate(player: any, today: string = streakDayOf()):
  { streak: number; lastStreakDay: string; bestStreak: number } | null {
  if (!hasStreakColumns(player)) return null;
  const next = applyDailyActivity(player.streak, player.lastStreakDay, today);
  if (!next.changed) return null;
  return {
    streak: next.streak,
    lastStreakDay: next.lastStreakDay,
    bestStreak: bestStreakOf(player.bestStreak, Math.max(next.streak, Number(player.streak) || 0)),
  };
}
