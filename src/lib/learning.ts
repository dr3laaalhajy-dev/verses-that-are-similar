/**
 * The results of the player for "مستواي في الحفظ" and "ملخص أسبوعي": kept on the device at once, then sent to the
 * account in batches (api/friends.ts, learning-progress). A batch stays until the server has it, and has an id, so that
 * sending it twice counts once. Until SQL 65 has run, everything stays on the device and is shown from there.
 */
import { useSyncExternalStore } from 'react';
import { ALL_QURAN_SURAHS } from '../../api/_lib/quranScope';
import { cleanLearning, isEmptyLearning, joinLearning, type DayCount, type Learning, type LearningBatch } from '../../api/_lib/learningRules';
import { addDays } from '../../api/_lib/streakDay';
import { isCompletion, surahOf } from '../services/completionBank';
import { normalizeSurahName } from '../utils/arabic';
import { getTodayStreakDay } from '../utils/streakManager';
import { postWithRetry } from './postWithRetry';

/** A surah is judged after this many answers (the shortest surahs have three verses), and is strong from this share of right ones. */
export const MIN_RESULTS = 3;
export const STRONG_FROM = 80;
const SEND_AFTER_MS = 8_000;

export interface AnswerResult { right: boolean; surahs: Array<{ id: number; right: boolean }> }

const surahId = (name: unknown): number | null => {
  const key = normalizeSurahName(String(name ?? ''));
  return key ? ALL_QURAN_SURAHS.find((s) => normalizeSurahName(s.name) === key)?.id ?? null : null;
};
/** What the challenge keeps instead of an answer. */
const NO_ANSWER = /^(تخطي السؤال|لم يتم اختيار|لا يوجد إجابة)/;

/** The result of a question of a challenge (an item of sessionMistakes, right ones too); null: it was not answered. */
export function resultOf(item: any): AnswerResult | null {
  if (!item) return null;
  const right = Boolean(item.isFullyCorrect);
  const inSurahs = (list: Array<[unknown, boolean]>) => list.flatMap(([name, ok]) => { const id = surahId(name); return id ? [{ id, right: ok }] : []; });
  if (item.type === 'AUDIO') {
    const verses: any[] = item.verses ?? [];
    return verses.some((v) => v.opened) ? { right, surahs: inSurahs(verses.map((v) => [v.surah, Boolean(v.opened)])) } : null;
  }
  if (item.type === 'AUDIO_MISS') return item.matchedCount > 0 ? { right, surahs: [] } : null;
  if (Array.isArray(item.correctSurahsList)) {
    const given = (item.userInputs ?? []).map((s: unknown) => normalizeSurahName(String(s ?? ''))).filter(Boolean);
    return given.length ? { right, surahs: inSurahs(item.correctSurahsList.map((s: unknown) => [s, given.includes(normalizeSurahName(String(s ?? '')))])) } : null;
  }
  if (NO_ANSWER.test(String(item.userAnswer ?? ''))) return null;
  return { right, surahs: isCompletion(item.challenge) ? inSurahs([[surahOf(item.challenge), right]]) : [] };
}

// ---------------------------------------------------------------------------
// Kept on the device, sent to the account
// ---------------------------------------------------------------------------
interface Kept { saved: Learning; sent: LearningBatch | null; waiting: Learning; pagesDay: string; pagesSeen: number[] }
const none = (): Learning => ({ surahs: {}, days: {} });
const fresh = (): Kept => ({ saved: none(), sent: null, waiting: none(), pagesDay: '', pagesSeen: [] });
const storageKey = (who: string) => `quran_learning_v1_${who}`;

let who = 'guest';
let playerId: string | null = null;
let kept: Kept = fresh();
let view: Learning = none();
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
const listeners = new Set<() => void>();

function read(): Kept {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(who)) || 'null');
    if (!raw) return fresh();
    const today = getTodayStreakDay();
    const sent = typeof raw.sent?.id === 'string' ? { id: raw.sent.id, ...cleanLearning(raw.sent, today) } : null;
    return { saved: cleanLearning(raw.saved, today), sent, waiting: cleanLearning(raw.waiting, today), pagesDay: String(raw.pagesDay || ''), pagesSeen: Array.isArray(raw.pagesSeen) ? raw.pagesSeen : [] };
  } catch { return fresh(); }
}
function keep(next: Kept) {
  kept = next;
  view = joinLearning(kept.saved, kept.sent ?? none(), kept.waiting);
  try { localStorage.setItem(storageKey(who), JSON.stringify(kept)); } catch { /* full or blocked: kept until the app closes */ }
  listeners.forEach((l) => l());
}
function add(part: Learning) {
  keep({ ...kept, waiting: joinLearning(kept.waiting, part) });
  clearTimeout(timer);
  timer = setTimeout(() => void send(), SEND_AFTER_MS);
}
const today = (counts: Partial<DayCount>) => ({ [getTodayStreakDay()]: { answered: 0, right: 0, pages: 0, ...counts } });

/** Old phones have no crypto.randomUUID. */
const batchId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;

/** Sends what waits; with nothing waiting it only asks for what the account has. */
async function send(): Promise<void> {
  if (!playerId || sending) return;
  clearTimeout(timer);
  sending = true;
  const sender = who;
  if (!kept.sent && !isEmptyLearning(kept.waiting)) keep({ ...kept, sent: { id: batchId(), ...kept.waiting }, waiting: none() });
  const batch = kept.sent;
  const { ok, data } = await postWithRetry('/api/friends', { action: 'learning-progress', playerId, batch }, { retries: 1 });
  sending = false;
  // Another player came meanwhile: the batch of the first one is still in their own storage
  if (sender !== who) return void send();
  if (!ok || !data?.learning) return;
  keep({ ...kept, saved: cleanLearning(data.learning, getTodayStreakDay()), sent: kept.sent?.id === batch?.id ? null : kept.sent });
  if (!isEmptyLearning(kept.waiting)) timer = setTimeout(() => void send(), SEND_AFTER_MS);
}

export const learningStore = {
  getState: () => view,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  setPlayer(key: string, id: string | null) {
    clearTimeout(timer);
    who = key; playerId = id;
    keep(read());
    void send();
  },
  send,
  answered(result: AnswerResult | null) {
    if (!result) return;
    const surahs: Record<string, string> = {};
    for (const s of result.surahs) surahs[s.id] = (surahs[s.id] ?? '') + (s.right ? '1' : '0');
    add({ surahs, days: today({ answered: 1, right: result.right ? 1 : 0 }) });
  },
  /** A page of the Mushaf counted as read: once a day. */
  pageRead(page: number) {
    const day = getTodayStreakDay();
    const seen = kept.pagesDay === day ? kept.pagesSeen : [];
    if (seen.includes(page)) return;
    kept = { ...kept, pagesDay: day, pagesSeen: [...seen, page] };
    add({ surahs: {}, days: today({ pages: 1 }) });
  },
};
export const useLearning = (): Learning => useSyncExternalStore(learningStore.subscribe, learningStore.getState, learningStore.getState);

// ---------------------------------------------------------------------------
// What the two pages show
// ---------------------------------------------------------------------------
export interface SurahLevel { id: number; name: string; right: number; total: number; percent: number }

/** The judged surahs, the weakest first. */
export function surahLevels({ surahs }: Learning): { weak: SurahLevel[]; strong: SurahLevel[]; few: SurahLevel[] } {
  const all = ALL_QURAN_SURAHS.flatMap(({ id, name }) => {
    const results = surahs[id] ?? '';
    const right = results.split('1').length - 1;
    return results ? [{ id, name, right, total: results.length, percent: Math.round((right * 100) / results.length) }] : [];
  });
  const judged = all.filter((s) => s.total >= MIN_RESULTS).sort((a, b) => a.right / a.total - b.right / b.total || b.total - a.total || a.id - b.id);
  return {
    weak: judged.filter((s) => s.percent < STRONG_FROM),
    strong: judged.filter((s) => s.percent >= STRONG_FROM).reverse(),
    few: all.filter((s) => s.total < MIN_RESULTS),
  };
}

export const WEEK_DAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
export interface WeekSummary { days: Array<DayCount & { day: string; name: string }>; answered: number; right: number; pages: number; streakDays: number; best: number | null }

/** Saturday to Friday, this week or the one before. The `streak` days end at `lastDay`. */
export function weekSummary({ days }: Learning, now: string, weeksAgo: 0 | 1, streak: number, lastDay: string): WeekSummary {
  const saturday = addDays(now, -((new Date(`${now}T00:00:00Z`).getUTCDay() + 1) % 7) - weeksAgo * 7);
  const list = WEEK_DAYS.map((name, i) => { const day = addDays(saturday, i); return { name, day, ...(days[day] ?? { answered: 0, right: 0, pages: 0 }) }; });
  const sum = (of: 'answered' | 'right' | 'pages') => list.reduce((n, d) => n + d[of], 0);
  const most = Math.max(...list.map((d) => d.answered));
  const first = lastDay && streak > 0 ? addDays(lastDay, 1 - streak) : '';
  return {
    days: list, answered: sum('answered'), right: sum('right'), pages: sum('pages'),
    streakDays: first ? list.filter((d) => d.day >= first && d.day <= lastDay).length : 0,
    best: most > 0 ? list.findIndex((d) => d.answered === most) : null,
  };
}

export const arabicDigits = (n: number | string): string => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
/** The word after a number, which is written apart: 1 سؤال, 2 سؤالان, 5 أسئلة, 64 سؤالاً, 100 سؤال. */
export const wordFor = (n: number, [one, two, few, many]: readonly [string, string, string, string]): string => {
  const rest = n % 100;
  return n === 2 ? two : rest >= 3 && rest <= 10 ? few : rest >= 11 ? many : one;
};
export const QUESTIONS = ['سؤال', 'سؤالان', 'أسئلة', 'سؤالاً'] as const;
export const PAGES = ['صفحة', 'صفحتان', 'صفحات', 'صفحة'] as const;
export const DAYS = ['يوم', 'يومان', 'أيام', 'يوماً'] as const;
