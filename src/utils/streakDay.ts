/**
 * The app uses the same streak rules as the server: one shared file, no copy to keep in sync.
 * See api/_lib/streakDay.ts (rules) and api/_lib/playerStreak.ts (player rows).
 */
import { isMissingStreakColumn } from '../../api/_lib/playerStreak';

export * from '../../api/_lib/streakDay';
export { badgeStreak, hasStreakColumns, isMissingStreakColumn, shownStreak, withShownStreak } from '../../api/_lib/playerStreak';

/**
 * Direct players reads: runs `withStreak` (select with "lastStreakDay", "bestStreak"); if the
 * database does not have those columns yet (08 SQL not run), runs `without` (the old select).
 * Both queries keep a literal .select('...') so tests/players-browser-columns.test.ts can read them.
 */
export async function withStreakColumnsFallback<R extends { data: any; error: any }>(
  withStreak: () => PromiseLike<R>,
  without: () => PromiseLike<R>
): Promise<R> {
  const first = await withStreak();
  if (first?.error && isMissingStreakColumn(first.error)) return without();
  return first;
}
