/**
 * GET /api/admin?action=stats: the numbers of the "الإحصائيات" tab. Read only.
 *   - Any admin adminAuth accepts (api/admin.ts), as for the reports.
 *   - Totals only: no player's id, name or username is read or sent, nor who reported a question.
 *   - Counted by the database (head: true, no rows). Two reads have rows: the best streak (one
 *     number) and the question reports of the last 30 days (source and id only, grouped here).
 *   - A section that cannot be read is null, so one missing table does not hide the others.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { addDays, streakDayOf } from './streakDay.js';
import { questionPlace } from './questionReportRules.js';
import { countHiddenOpen, hiddenFrom, isHidden, type HiddenReports } from './hiddenReports.js';
import { NOT_ALLOWED, PERMISSION_SECTIONS, can, type PermissionHolder } from './adminPermissions.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const TOP_QUESTIONS = 10;
/** Reports read for the top questions: pages of 1000 (the most PostgREST sends), 5 at most. */
const PAGE = 1000;
const MAX_PAGES = 5;

/**
 * A room whose challenge began. api/1v1.ts ends a room as 'completed' or 'FINISHED'; one cancelled by
 * its host after the start is 'CANCELLED', and only its questionStartTime (set by the start) tells.
 */
export const STARTED_ROOM = 'status.in.(PLAYING,FINISHED,completed),questionStartTime.gt.0';

/** How many rows of `table` pass the filters. */
export async function countOf(table: string, filters: (q: any) => any = (q) => q, columns = 'id'): Promise<number> {
  const { count, error } = await filters(supabaseAdmin.from(table).select(columns, { count: 'exact', head: true }));
  if (error || typeof count !== 'number') throw new Error(table);
  return count;
}

export async function section<T>(name: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    console.error(`[adminStats] ${name} failed`);
    return null;
  }
}

/** Reads a section only for who may see it; undefined: hidden, so it is not sent. */
export const sectionFor = (admin: PermissionHolder) => <T>(item: string, name: string, read: () => Promise<T>): Promise<T | null | undefined> =>
  can(admin, 'stats', item) ? section(name, read) : Promise.resolve(undefined);

/** Every item of the statistics is hidden from this admin. */
export const noStats = (admin: PermissionHolder): boolean =>
  !PERMISSION_SECTIONS.find((x) => x.id === 'stats')!.items.some(([item]) => can(admin, 'stats', item));

/** The oldest last day whose streak is still alive: yesterday (Makkah). */
export function aliveStreakDay(now: number): string {
  return addDays(streakDayOf(now), -1);
}

async function topQuestions(since: string, without: HiddenReports) {
  const groups = new Map<string, { source: string; questionId: string; count: number }>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabaseAdmin
      .from('question_reports')
      .select('id, question_source, question_id')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error('question_reports');
    for (const r of data || []) {
      if (isHidden(without, r.id)) continue;
      const key = `${r.question_source}|${r.question_id}`;
      const group = groups.get(key);
      if (group) group.count++;
      else groups.set(key, { source: String(r.question_source), questionId: String(r.question_id), count: 1 });
    }
    if ((data || []).length < PAGE) break;
  }
  // Equal counts: the question reported last comes first (the order of the rows).
  const top = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, TOP_QUESTIONS);

  return Promise.all(top.map(async (q) => {
    const isStatic = q.source === 'static';
    const [report, row] = await Promise.all([
      supabaseAdmin.from('question_reports').select('question_text')
        .eq('question_source', q.source).eq('question_id', q.questionId)
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
      isStatic ? null : supabaseAdmin.from(q.source).select(q.source === 'challenges' ? '*' : 'id, category')
        .eq('id', q.source === 'challenges' ? Number(q.questionId) : q.questionId).maybeSingle(),
    ]);
    if (report.error || row?.error) throw new Error('question');
    const question: any = row?.data ?? null;
    return {
      ...q,
      text: String(report.data?.question_text ?? ''),
      type: q.source === 'challenges' ? question?.type ?? null : null,
      place: !question ? '' : q.source === 'challenges' ? questionPlace(question) : String(question.category ?? ''),
      deleted: !isStatic && !question,
    };
  }));
}

export async function handleAdminStats(req: VercelRequest, res: VercelResponse, admin: PermissionHolder & { role?: string | null }) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  if (noStats(admin)) return res.status(403).json({ message: NOT_ALLOWED });
  const part = sectionFor(admin);

  const now = Date.now();
  const daysAgo = (n: number) => new Date(now - n * DAY_MS).toISOString();
  const today = streakDayOf(now);
  // Read once. What the founder hid is in no number; when it is not read, the numbers of the reports are not sent
  let reading: Promise<HiddenReports> | undefined;
  const without = () => (reading ??= hiddenFrom(admin));
  const openReports = async (table: string) => {
    const hidden = await without();
    return Math.max(0, await countOf(table, (q) => q.eq('status', 'new')) - await countHiddenOpen(table, hidden));
  };
  const yesterday = addDays(today, -1);
  const aliveSince = aliveStreakDay(now);
  const streakOf = (n: number) => countOf('players', (q) => q.gte('streak', n).gte('lastStreakDay', aliveSince));

  const [players, daily, streaks, rooms, playerReports, questionReports, reportedQuestions] = await Promise.all([
    part('players', 'players', async () => {
      const [total, new7, new30] = await Promise.all([
        countOf('players'),
        countOf('players', (q) => q.gte('createdAt', daysAgo(7))),
        countOf('players', (q) => q.gte('createdAt', daysAgo(30))),
      ]);
      return { total, new7, new30 };
    }),
    part('streaks', 'daily', async () => {
      // Only the last day is kept: whoever did today's challenge with a streak of 2 or more did yesterday's too.
      const [doneToday, lastYesterday, bothDays] = await Promise.all([
        countOf('players', (q) => q.gte('lastStreakDay', today)),
        countOf('players', (q) => q.eq('lastStreakDay', yesterday)),
        countOf('players', (q) => q.gte('lastStreakDay', today).gte('streak', 2)),
      ]);
      return { today: doneToday, yesterday: lastYesterday + bothDays };
    }),
    part('streaks', 'streaks', async () => {
      const [from3, from7, best] = await Promise.all([
        streakOf(3),
        streakOf(7),
        supabaseAdmin.from('players').select('bestStreak').order('bestStreak', { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (best.error) throw new Error('best');
      return { from3, from7, best: Number((best.data as any)?.bestStreak) || 0 };
    }),
    part('rooms', 'rooms', async () => {
      // Every room is a group challenge; the played ones are those the host started.
      const [created7, played7] = await Promise.all([
        countOf('rooms', (q) => q.gte('createdAt', daysAgo(7))),
        countOf('rooms', (q) => q.gte('createdAt', daysAgo(7)).or(STARTED_ROOM)),
      ]);
      return { created7, played7 };
    }),
    part('reports', 'player reports', () => openReports('player_reports')),
    part('reports', 'question reports', () => openReports('question_reports')),
    part('reports', 'top questions', async () => topQuestions(daysAgo(30), await without())),
  ]);

  const stats = { players, daily, streaks, rooms, openReports: { players: playerReports, questions: questionReports }, topQuestions: reportedQuestions };
  const asked = [players, daily, streaks, rooms, playerReports, questionReports, reportedQuestions].filter((s) => s !== undefined);
  if (asked.length && asked.every((s) => s === null)) {
    return res.status(500).json({ message: 'تعذر تحميل الإحصائيات' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(stats);
}
