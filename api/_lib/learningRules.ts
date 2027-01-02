/**
 * What the app keeps of a player's answers and reading, for "مستواي في الحفظ" and "ملخص أسبوعي": the last results in
 * each surah, and the counts of each day (Makkah, like the streak). The only copy of the rules, used by the server
 * (api/friends.ts, learning-progress) and the app (src/lib/learning.ts). Pure. SQL: supabase/hotfix/65-player-learning.sql
 */
import { addDays, normalizeStreakDay } from './streakDay.js';

/** Results kept for a surah, the newest last: an old mistake goes away with practice. */
export const KEEP_RESULTS = 20;
/** Days kept: this week, the whole week before it, and one more. */
export const KEEP_DAYS = 15;
const MAX_PER_DAY = 2000;
const MAX_PAGES = 604;

export interface DayCount { answered: number; right: number; pages: number }
export interface Learning {
  /** The number of the surah: its results, "1" right and "0" wrong. */
  surahs: Record<string, string>;
  /** "YYYY-MM-DD" */
  days: Record<string, DayCount>;
}
export interface LearningBatch extends Learning { id: string }

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v)) || 0));

/** What is valid in a saved or sent list; days that are over, or still to come, are left out. */
export function cleanLearning(raw: unknown, today: string): Learning {
  const out: Learning = { surahs: {}, days: {} };
  if (!isPlain(raw)) return out;
  for (const [id, results] of Object.entries(isPlain(raw.surahs) ? raw.surahs : {})) {
    if (/^([1-9]|[1-9]\d|10\d|11[0-4])$/.test(id) && typeof results === 'string' && /^[01]+$/.test(results)) out.surahs[id] = results.slice(-KEEP_RESULTS);
  }
  const first = addDays(today, 1 - KEEP_DAYS);
  for (const [day, counts] of Object.entries(isPlain(raw.days) ? raw.days : {})) {
    if (normalizeStreakDay(day) !== day || day < first || day > today || !isPlain(counts)) continue;
    const answered = whole(counts.answered, MAX_PER_DAY);
    out.days[day] = { answered, right: whole(counts.right, answered), pages: whole(counts.pages, MAX_PAGES) };
  }
  return out;
}

/** The batch of a request, or null. Its id makes sending it again harmless. */
export function cleanBatch(raw: unknown, today: string): LearningBatch | null {
  const id = isPlain(raw) ? raw.id : null;
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,40}$/.test(id)) return null;
  return { id, ...cleanLearning(raw, today) };
}

/** The older first. The SQL function learning_add does the same. */
export function joinLearning(...parts: Learning[]): Learning {
  const out: Learning = { surahs: {}, days: {} };
  for (const { surahs, days } of parts) {
    for (const [id, results] of Object.entries(surahs)) out.surahs[id] = ((out.surahs[id] ?? '') + results).slice(-KEEP_RESULTS);
    for (const [day, c] of Object.entries(days)) {
      const was = out.days[day] ?? { answered: 0, right: 0, pages: 0 };
      out.days[day] = { answered: was.answered + c.answered, right: was.right + c.right, pages: was.pages + c.pages };
    }
  }
  return out;
}

export const isEmptyLearning = ({ surahs, days }: Learning): boolean => Object.keys(surahs).length + Object.keys(days).length === 0;
