/**
 * GET /api/admin?action=stats-details: the rest of the "الإحصائيات" tab, loaded after the first numbers.
 *   - Totals only, as in adminStats.ts: no player's id, name or username is read or sent.
 *   - Counted by the database. It allows no sum or average here (PGRST123), so three reads have rows,
 *     each of one or two columns that name nobody: the balances, the two dates of an answered report,
 *     and the category of a room.
 *   - A section that cannot be read is null; the reply speed says "available: false" when its columns
 *     (SQL 23) are missing.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { DAY_MS, STARTED_ROOM, aliveStreakDay, countOf, section, noStats, sectionFor } from './adminStats.js';
import { NOT_ALLOWED, can, type PermissionHolder } from './adminPermissions.js';
import { loadPlayerTokenMode, readPlayerTokenMode } from './playerTokenMode.js';
import { countTokenWarnings } from './playerTokenWarnings.js';
import { addDays, streakDayOf, streakDayStart } from './streakDay.js';

/** Days in the charts, and the window of the other figures. */
export const SERIES_DAYS = 30;
/** The return figure looks at those who registered 8 to 37 days ago, a day at a time. */
export const RETURN_AFTER_DAYS = 7;
export const ROOM_MODES = ['COMPLETION', 'SURAH', 'STANDARD', 'ISLAMIC', 'WHO_AM_I', 'MIXED'];
export const TOP_CATEGORIES = 8;
const PAGE = 1000; // the most PostgREST sends
const MAX_PAGES = 20;
/** Counts sent to the database at the same time. */
const AT_ONCE = 12;

/** Runs the reads a few at a time; the answers keep their order. */
export async function inTurns<T>(reads: Array<() => Promise<T>>, atOnce = AT_ONCE): Promise<T[]> {
  const results: T[] = new Array(reads.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, reads.length) }, async () => {
    while (next < reads.length) {
      const i = next++;
      results[i] = await reads[i]();
    }
  }));
  return results;
}

/** One column of every row that passes, a page at a time; null when there is more than that. */
async function column(table: string, name: string, filters: (q: any) => any): Promise<any[] | null> {
  const values: any[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await filters(supabaseAdmin.from(table).select(name))
      .order('id', { ascending: true })
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error(table);
    for (const row of data || []) values.push(row[name]);
    if ((data || []).length < PAGE) return values;
  }
  return null;
}

/** "العقيدة", or the parts of "الصحابة (5) + الأنبياء (3)" without their numbers of questions. */
export function categoriesOf(text: unknown): string[] {
  const names = String(text ?? '').split(/\s\+\s|،\s*/).map((part) => part.replace(/\s*\(\d+\)\s*$/, '').trim());
  return [...new Set(names.filter(Boolean))];
}

async function replySpeed(table: 'player_reports' | 'question_reports', since: string) {
  const { data, error } = await supabaseAdmin
    .from(table)
    .select('created_at, replied_at')
    .gte('created_at', since)
    .not('replied_at', 'is', null)
    .order('replied_at', { ascending: false })
    .limit(PAGE);
  if (error) {
    if (['42703', 'PGRST204'].includes(String(error.code))) return { available: false as const };
    throw new Error(table);
  }
  const [total, replied] = await Promise.all([
    countOf(table, (q) => q.gte('created_at', since)),
    countOf(table, (q) => q.gte('created_at', since).not('replied_at', 'is', null)),
  ]);
  const minutes = (data || []).map((r: any) => Math.max(0, Date.parse(r.replied_at) - Date.parse(r.created_at)) / 60000).filter(Number.isFinite);
  return {
    available: true as const,
    total,
    replied,
    averageMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
  };
}

export async function handleAdminStatsDetails(req: VercelRequest, res: VercelResponse, admin: PermissionHolder) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  if (noStats(admin)) return res.status(403).json({ message: NOT_ALLOWED });
  const isFounder = admin.role === 'FOUNDER';
  const part = sectionFor(admin);
  const seesPlayers = can(admin, 'stats', 'players');
  const seesRooms = can(admin, 'stats', 'rooms');

  const now = Date.now();
  const today = streakDayOf(now);
  const since = (days: number) => new Date(now - days * DAY_MS).toISOString();
  /** Midnight in Makkah, `back` days ago. */
  const midnight = (back: number) => new Date(streakDayStart(addDays(today, -back))).toISOString();
  const inDay = (back: number) => (q: any) => q.gte('createdAt', midnight(back)).lt('createdAt', midnight(back - 1));
  const month = since(SERIES_DAYS);
  // Counted in the players table, so one with several sessions counts once.
  const activeSince = (day: string, filters: (q: any) => any = (q) => q) =>
    countOf('players', (q) => filters(q).gte('player_sessions.last_used_at', day), 'id, player_sessions!inner(id)');
  const backDays = Array.from({ length: SERIES_DAYS }, (_, i) => SERIES_DAYS - 1 - i); // the oldest first

  const [active, returning, series, streakGroups, playerReplies, questionReplies, rooms, modes, categories, balances, ratings, admins, activity7, tokens] = await Promise.all([
    part('players', 'active players', async () => {
      const [day, week, last30] = await Promise.all([1, 7, 30].map((n) => activeSince(since(n))));
      return { day, week, month: last30, tokenRequired: (await readPlayerTokenMode(supabaseAdmin)) === 'enforce' };
    }),
    part('players', 'returning players', async () => {
      const cohort = backDays.map((d) => d + RETURN_AFTER_DAYS + 1);
      const [registered, returned] = await Promise.all([
        countOf('players', (q) => q.gte('createdAt', midnight(cohort[0])).lt('createdAt', midnight(RETURN_AFTER_DAYS))),
        inTurns(cohort.map((back) => () => activeSince(midnight(back - 1 - RETURN_AFTER_DAYS), inDay(back)))),
      ]);
      return { registered, returned: returned.reduce((a, b) => a + b, 0) };
    }),
    !seesPlayers && !seesRooms ? undefined : section('days', async () => {
      const none = async () => 0;
      const counts = await inTurns([
        ...backDays.map((back) => seesPlayers ? () => countOf('players', inDay(back)) : none),
        ...backDays.map((back) => seesRooms ? () => countOf('rooms', inDay(back)) : none),
        ...backDays.map((back) => seesRooms ? () => countOf('rooms', (q) => inDay(back)(q).or(STARTED_ROOM)) : none),
      ]);
      return {
        days: backDays.map((back) => addDays(today, -back)),
        newPlayers: counts.slice(0, SERIES_DAYS),
        roomsCreated: counts.slice(SERIES_DAYS, 2 * SERIES_DAYS),
        roomsStarted: counts.slice(2 * SERIES_DAYS),
      };
    }),
    part('streaks', 'streak groups', async () => {
      const alive = aliveStreakDay(now);
      const between = (from: number, below?: number) => countOf('players', (q) => {
        const some = q.gte('lastStreakDay', alive).gte('streak', from);
        return below ? some.lt('streak', below) : some;
      });
      const [total, d1, d3, d7, d30] = await Promise.all([countOf('players'), between(1, 3), between(3, 7), between(7, 30), between(30)]);
      return { zero: Math.max(0, total - d1 - d3 - d7 - d30), d1, d3, d7, d30 };
    }),
    part('reports', 'player replies', () => replySpeed('player_reports', month)),
    part('reports', 'question replies', () => replySpeed('question_reports', month)),
    part('rooms', 'rooms total', async () => {
      const [started, started30, finished30] = await Promise.all([
        countOf('rooms', (q) => q.or(STARTED_ROOM)),
        countOf('rooms', (q) => q.gte('createdAt', month).or(STARTED_ROOM)),
        countOf('rooms', (q) => q.gte('createdAt', month).in('status', ['FINISHED', 'completed'])),
      ]);
      return { started, started30, finished30 };
    }),
    part('rooms', 'modes', async () => {
      const of = (filters: (q: any) => any) => countOf('rooms', (q) => filters(q.gte('createdAt', month).or(STARTED_ROOM)));
      const [all, ...counts] = await Promise.all([of((q) => q), ...ROOM_MODES.map((mode) => of((q) => q.eq('gameMode', mode)))]);
      const list = ROOM_MODES.map((mode, i) => ({ mode, count: counts[i] }));
      list.push({ mode: 'OTHER', count: Math.max(0, all - counts.reduce((a, b) => a + b, 0)) });
      return list.filter((m) => m.count > 0).sort((a, b) => b.count - a.count);
    }),
    part('rooms', 'categories', async () => {
      const values = await column('rooms', 'categoryFilter', (q) => q.gte('createdAt', month).or(STARTED_ROOM).neq('categoryFilter', ''));
      if (!values) throw new Error('too many');
      const counts = new Map<string, number>();
      for (const value of values) for (const name of categoriesOf(value)) counts.set(name, (counts.get(name) || 0) + 1);
      return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, TOP_CATEGORIES);
    }),
    part('balances', 'balances', async () => {
      const points = await column('players', 'points', (q) => q.gt('points', 0));
      if (!points) throw new Error('too many');
      return points.reduce((sum: number, n) => sum + (Number(n) || 0), 0);
    }),
    part('ratings', 'ratings', async () => {
      const stars = await Promise.all([1, 2, 3, 4, 5].map((n) => countOf('app_ratings', (q) => q.eq('rating', n))));
      const count = stars.reduce((a, b) => a + b, 0);
      const sum = stars.reduce((a, b, i) => a + b * (i + 1), 0);
      return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, stars };
    }),
    part('admins', 'admins', () => countOf('admins', (q) => q.is('revoked_at', null))),
    isFounder ? section('activity log', () => countOf('admin_activity_logs', (q) => q.gte('created_at', since(7)))) : undefined,
    isFounder ? section('player tokens', async () => {
      const [mode, warnings] = await Promise.all([loadPlayerTokenMode(supabaseAdmin), countTokenWarnings(supabaseAdmin, now)]);
      return { mode, warnings };
    }) : undefined,
  ]);

  const details = {
    active, returning, series, streakGroups, rooms, modes, categories, balances, ratings, admins,
    replies: { players: playerReplies, questions: questionReplies },
    ...(isFounder ? { activity7, tokens } : {}),
  };
  const asked = [active, series, streakGroups, rooms, modes, balances, ratings, admins].filter((s) => s !== undefined);
  if (asked.length && asked.every((s) => s === null)) {
    return res.status(500).json({ message: 'تعذر تحميل الإحصائيات' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(details);
}
