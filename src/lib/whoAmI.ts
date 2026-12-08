/**
 * "Who am I?" group game rules shared by every device (src/components/WhoAmIGame.tsx).
 *
 * - The leader is the room's host (rooms.player1Id), compared by numeric player id. Another
 *   player leads only after the host was really absent (presence) HOST_ABSENT_MS in a row, and
 *   the host gets it back as soon as they return. One leader at a time.
 * - The question list is chosen once by the leader at the start and saved in the room
 *   (rooms.challengeIds, an existing jsonb column). Round N always uses item N-1, so every
 *   device that creates round N creates the same question.
 * - The game ends from the database's truth: the highest round_no, never a device's local count.
 */

import { normalizeArabicWords } from '../utils/normalizeArabic';

/** The host must be missing from presence this long, without a break, before a substitute leads. */
export const HOST_ABSENT_MS = 15_000;

// ---------------------------------------------------------------------------
// Leader
// ---------------------------------------------------------------------------

const idOf = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

/** Numeric player ids found in a Supabase presence state ({ key: [{ playerId, ... }] }). */
export function presencePlayerIds(state: unknown): Set<string> {
  const ids = new Set<string>();
  if (!state || typeof state !== 'object') return ids;
  for (const list of Object.values(state as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    for (const p of list as any[]) {
      const id = idOf(p?.playerId);
      if (/^\d+$/.test(id)) ids.add(id);
    }
  }
  return ids;
}

/**
 * Since when the host is absent (null = present or not known yet). `synced` = presence has
 * answered at least once; before that nobody is considered absent.
 */
export function nextHostAbsentSince(
  prev: number | null,
  opts: { synced: boolean; hostOnline: boolean; now: number }
): number | null {
  if (!opts.synced || opts.hostOnline) return null;
  return prev ?? opts.now;
}

export interface WhoAmILeader {
  /** This device's player is the room's host. */
  isHost: boolean;
  /** This device leads now (the host, or the substitute while the host is away). */
  isLeader: boolean;
  /** This device leads only because the host is away. */
  isSubstitute: boolean;
  /** The player id that leads now. */
  leaderId: string;
}

/**
 * Who leads. The host always, unless absent HOST_ABSENT_MS in a row; then the online player with
 * the smallest id (the same answer on every device).
 */
export function resolveWhoAmILeader(opts: {
  myPlayerId: unknown;
  hostId: unknown;
  onlinePlayerIds: ReadonlySet<string>;
  hostAbsentSince: number | null;
  now: number;
}): WhoAmILeader {
  const me = idOf(opts.myPlayerId);
  const host = idOf(opts.hostId);
  const isHost = me !== '' && me === host;
  if (isHost || !host) return { isHost, isLeader: isHost, isSubstitute: false, leaderId: host };

  const hostAway = opts.hostAbsentSince !== null && opts.now - opts.hostAbsentSince >= HOST_ABSENT_MS;
  if (!hostAway) return { isHost: false, isLeader: false, isSubstitute: false, leaderId: host };

  const candidates = new Set(opts.onlinePlayerIds);
  if (me) candidates.add(me); // this device is here even if its own presence is late
  candidates.delete(host);
  const substitute = [...candidates].filter((id) => /^\d+$/.test(id)).sort((a, b) => Number(a) - Number(b))[0] ?? '';
  const isLeader = substitute !== '' && substitute === me;
  return { isHost: false, isLeader, isSubstitute: isLeader, leaderId: substitute || host };
}

// ---------------------------------------------------------------------------
// Question list (saved in rooms.challengeIds)
// ---------------------------------------------------------------------------

export interface WhoAmIListItem {
  id: number;
  type: 'WHO_AM_I';
  keyword: string;
  text: string;
  /** who_am_i_questions.id */
  questionId: string;
  /** The room the list was chosen for (a "play again" room copies it and must choose again). */
  roomId: string;
}

/** The list to save: unique question ids, at most `max`, in the given order. */
export function buildWhoAmIList(roomId: unknown, questionIds: unknown[], max?: number): WhoAmIListItem[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const q of questionIds) {
    const id = idOf(q);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  const limit = typeof max === 'number' && max > 0 ? Math.floor(max) : ids.length;
  return ids.slice(0, limit).map((questionId, i) => ({
    id: i + 1,
    type: 'WHO_AM_I',
    keyword: 'من أنا؟',
    text: 'من أنا؟',
    questionId,
    roomId: idOf(roomId),
  }));
}

/**
 * The question ids saved for THIS room, in round order, or null when the room has none yet
 * (placeholders from room creation, or a list copied from another room by "play again").
 */
export function savedQuestionIds(challengeIds: unknown, roomId: unknown): string[] | null {
  if (!Array.isArray(challengeIds) || challengeIds.length === 0) return null;
  const room = idOf(roomId);
  const ids: string[] = [];
  for (const item of challengeIds) {
    if (!item || typeof item !== 'object') return null;
    const q = idOf((item as any).questionId);
    if (!q || idOf((item as any).roomId) !== room) return null;
    ids.push(q);
  }
  return ids;
}

/** Question of round `roundNo` (1-based), or null when the list has no such round. */
export function questionForRound(questionIds: readonly string[], roundNo: number): string | null {
  return Number.isInteger(roundNo) && roundNo >= 1 ? questionIds[roundNo - 1] ?? null : null;
}

// ---------------------------------------------------------------------------
// Rounds and the end of the game
// ---------------------------------------------------------------------------

/** The round with the highest round_no (the database's current round), or null. */
export function latestRound<T extends { round_no?: unknown }>(rounds: readonly T[] | null | undefined): T | null {
  let best: T | null = null;
  for (const r of rounds || []) {
    const n = Number(r?.round_no);
    if (!Number.isFinite(n)) continue;
    if (!best || n > Number(best.round_no)) best = r;
  }
  return best;
}

/** How many rounds the game has: the saved list's length when there is one, else the room's count. */
export function totalRoundsFor(questionIds: readonly string[] | null, questionCount: unknown, fallback = 10): number {
  if (questionIds && questionIds.length > 0) return questionIds.length;
  const n = Math.floor(Number(questionCount));
  return n > 0 ? n : fallback;
}

export type WhoAmINextStep = { kind: 'end' } | { kind: 'next'; roundNo: number; questionId: string };

/**
 * What "next" does, from the database's highest round_no: create the next round with its saved
 * question, or end the game (last round done, or no question left).
 */
export function decideNextStep(latestRoundNo: number, total: number, questionIds: readonly string[]): WhoAmINextStep {
  const done = Math.max(0, Math.floor(Number(latestRoundNo) || 0));
  if (done >= total) return { kind: 'end' };
  const questionId = questionForRound(questionIds, done + 1);
  return questionId ? { kind: 'next', roundNo: done + 1, questionId } : { kind: 'end' };
}

/**
 * Scoreboard: points of the answers of revealed rounds, per player, highest first. Read from the
 * answers as they are now, so a VAR approval (is_correct + points) made after the reveal counts.
 */
export function scoreWhoAmI<P extends { id: string | number }>(
  answers: readonly any[],
  rounds: readonly any[],
  players: readonly P[]
): Array<P & { score: number; approved: number; correct: number; firstHint: number; secondHint: number; noAnswer: number }> {
  const revealed = new Set((rounds || []).filter((r) => r?.status === 'revealed').map((r) => r.id));
  const points: Record<string, number> = {};
  const approved: Record<string, number> = {};
  // Display only (results card): correct answers, and at which hint they were sent.
  const correct: Record<string, number> = {};
  const firstHint: Record<string, number> = {};
  const secondHint: Record<string, number> = {};
  // Rounds with a real answer ("لا أعرف" / nothing sent = "لم يجب").
  const answered: Record<string, number> = {};
  for (const a of answers || []) {
    if (!revealed.has(a?.round_id)) continue;
    const id = String(a.user_id);
    if (!isSkippedAnswer(a)) answered[id] = (answered[id] || 0) + 1;
    points[id] = (points[id] || 0) + (Number(a.points) || 0);
    if (a.overridden && a.is_correct) approved[id] = (approved[id] || 0) + 1;
    if (a.is_correct) {
      correct[id] = (correct[id] || 0) + 1;
      if (Number(a.phase) === 1) firstHint[id] = (firstHint[id] || 0) + 1;
      else if (Number(a.phase) === 2) secondHint[id] = (secondHint[id] || 0) + 1;
    }
  }
  return (players || [])
    .map((p) => {
      const id = String(p.id);
      return {
        ...p,
        score: points[id] || 0,
        approved: approved[id] || 0,
        correct: correct[id] || 0,
        firstHint: firstHint[id] || 0,
        secondHint: secondHint[id] || 0,
        noAnswer: Math.max(0, revealed.size - (answered[id] || 0)),
      };
    })
    .sort((x, y) => y.score - x.score);
}

/** The room is over: the game shows the results, never a question again. */
export function isRoomFinished(status: unknown): boolean {
  const s = String(status ?? '').toLowerCase();
  return s === 'completed' || s === 'finished';
}

/** Duplicate key: another device created the same round first. Not a failure. */
export const UNIQUE_VIOLATION = '23505';

/**
 * Runs one write at most once per key. On a failure the key is released (the next try is
 * allowed) and the state is read again; `okCodes` are errors that mean "already done".
 * Returns true when the write succeeded or was already done.
 */
export async function guardedWrite(
  ref: { current: string | null },
  key: string,
  write: () => PromiseLike<{ error?: any } | null | undefined>,
  refresh: () => unknown,
  okCodes: readonly string[] = []
): Promise<boolean> {
  if (ref.current === key) return false;
  ref.current = key;
  let error: any = null;
  try {
    const result = await write();
    error = result?.error ?? null;
  } catch (err) {
    error = err ?? new Error('write failed');
  }
  const ok = !error || okCodes.includes(String(error?.code ?? ''));
  if (!ok && ref.current === key) ref.current = null;
  try {
    refresh();
  } catch {
    // reading again is best effort
  }
  return ok;
}

// ---------------------------------------------------------------------------
// Question counts when a room is created / edited
// ---------------------------------------------------------------------------

export interface WhoAmICategoryCount {
  category: string;
  count: number;
}

/**
 * Caps each category's count at the questions it really has. Categories with none are dropped.
 * `available` = null means "unknown" (keep the request as it is).
 */
export function capWhoAmICounts(
  config: readonly WhoAmICategoryCount[],
  available: Readonly<Record<string, number>> | null
): WhoAmICategoryCount[] {
  return config
    .map((c) => {
      const wanted = Math.max(1, Math.floor(Number(c.count) || 1));
      if (!available) return { category: c.category, count: wanted };
      const have = Math.max(0, Math.floor(Number(available[c.category]) || 0));
      return { category: c.category, count: Math.min(wanted, have) };
    })
    .filter((c) => c.count > 0);
}

/**
 * Questions each category really has (exact category name, like the game's own queries).
 * null when it cannot be read (then counts are not capped).
 */
export async function fetchWhoAmICategoryCounts(client: any, categories: readonly string[]): Promise<Record<string, number> | null> {
  try {
    const out: Record<string, number> = {};
    for (const category of categories) {
      const { count, error } = await client
        .from('who_am_i_questions')
        .select('id', { count: 'exact', head: true })
        .eq('category', category);
      if (error || typeof count !== 'number') return null;
      out[category] = count;
    }
    return out;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Category choice (room create / edit screens)
// ---------------------------------------------------------------------------

/** Shown when no category has any question (create / edit refuse the room). */
export const NO_WHO_AM_I_QUESTIONS_MESSAGE = 'لا توجد أسئلة متوفرة حالياً في تحدي "من أنا؟"';

/** The chosen categories that the screen shows (a hidden one is never counted nor saved). */
export function visibleWhoAmISelection(selected: readonly string[] | null | undefined, shown: readonly string[]): string[] {
  const visible = new Set(shown);
  return [...new Set((selected || []).filter((c) => visible.has(c)))];
}

/**
 * The categories and counts a room asks for: the player's choice, or, with no choice, the first
 * category of the database (who_am_i_categories) that has questions. [] = no question anywhere.
 */
export function resolveWhoAmIConfig(
  selected: readonly string[] | null | undefined,
  counts: Readonly<Record<string, number>> | null | undefined,
  available: readonly { name: string; count?: number }[] | null | undefined,
  defaultCount: number
): WhoAmICategoryCount[] {
  const chosen = [...new Set((selected || []).filter((c) => typeof c === 'string' && c.trim() !== ''))];
  if (chosen.length > 0) {
    return chosen.map((category) => ({ category, count: Math.max(1, Math.floor(Number(counts?.[category])) || 1) }));
  }
  const first = (available || []).find((c) => c && c.name && Number(c.count) > 0);
  if (!first) return [];
  const wanted = Math.max(1, Math.floor(Number(defaultCount)) || 10);
  return [{ category: first.name, count: Math.min(wanted, Math.floor(Number(first.count))) }];
}

// ---------------------------------------------------------------------------
// Points and answer review (leader's "اعتماد الإجابة")
// ---------------------------------------------------------------------------

/** Points of a correct answer by the hint it was sent at: the first hint 2, the second 1. */
export const WHO_AM_I_POINTS: Readonly<Record<number, number>> = { 1: 2, 2: 1 };

/** Points for a correct answer sent at `phase` (an approval keeps the same value). */
export function pointsForPhase(phase: unknown): number {
  return WHO_AM_I_POINTS[Number(phase)] ?? 0;
}

/** Minimum similarity (1 - edit distance / length of the name or title) for the approve button. */
export const MIN_SIMILARITY = 0.5;
/** Shown once for one word that is not accepted automatically (name of several words); the second press sends it. */
export const FULL_NAME_REQUIRED_MESSAGE = 'يرجى كتابة الاسم الكامل للشخص';
/** Fixed note under the answer box when the name has several words. */
export const FULL_NAME_HINT = 'اكتب الاسم الكامل (مثل: فلان بن فلان)';

/** Levenshtein distance (insert, delete, replace = 1 each). */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/** 1 - edit distance / length of the correct answer (both already normalized). */
export function answerSimilarity(answer: string, correct: string): number {
  const len = [...correct].length;
  if (len === 0) return 0;
  return 1 - editDistance(answer, correct) / len;
}

/**
 * The stored answer as the admin writes it: "الاسم الكامل / لقب / لقب آخر". The first part is the
 * name, the rest are titles. The old separator "|" means the same; no separator = the name only.
 */
export function parseWhoAmIAnswer(storedAnswer: unknown): { name: string; titles: string[] } {
  const parts = String(storedAnswer ?? '').split(/[|/]/).map((f) => f.trim()).filter(Boolean);
  return { name: parts[0] ?? '', titles: parts.slice(1) };
}

/** The admin's two fields as one stored answer: "الاسم الكامل / لقب / لقب آخر" (titles optional). */
export function composeWhoAmIAnswer(name: unknown, titles: unknown): string {
  const clean = (v: unknown) => String(v ?? '').split(/[|/]/).map((x) => x.replace(/\s+/g, ' ').trim());
  // A "/" typed in the name field starts the titles; an empty name stays empty (required check).
  const [n = '', ...more] = clean(name);
  if (!n) return '';
  return [n, ...more, ...clean(titles)].filter(Boolean).join(' / ');
}

/** Shown (and nothing saved) when the admin leaves the full name empty. */
export const WHO_AM_I_NAME_REQUIRED_MESSAGE = 'الاسم الكامل إلزامي: اكتب اسم الشخص قبل حفظ السؤال (اللقب اختياري)';

/** The name to show at the reveal (the part before "/" or "|"). */
export function whoAmIDisplayName(storedAnswer: unknown): string {
  return parseWhoAmIAnswer(storedAnswer).name;
}

/** Lineage words (after normalization): never counted as words on their own. */
const LINEAGE_WORDS = new Set(['بن', 'ابو', 'ابي', 'ام', 'بنت', 'عبد']);

/** "ال" removed from the start of a word, but never from "الله". */
function stripAl(word: string): string {
  return word !== 'الله' && word.startsWith('ال') && word.length > 3 ? word.slice(2) : word;
}

/** Normalized words (normalizeArabicWords) without "ال". */
const answerWords = (text: unknown): string[] => normalizeArabicWords(String(text ?? '')).map(stripAl);
/** The whole text normalized, spaces ignored, without "ال". */
const joinedKey = (text: unknown): string => answerWords(text).join('');
/** The words that count in the partial comparison (no lineage words). */
const contentWords = (words: readonly string[]): string[] => words.filter((w) => !LINEAGE_WORDS.has(w));

/**
 * A player word as words of the name / titles: as it is, or a lineage word glued to the next one
 * ("عبدالله" -> عبد + الله, "ابوبكر" -> ابو + بكر). null = not a word of the answer.
 */
function asKnownWords(word: string, known: ReadonlySet<string>): string[] | null {
  if (known.has(word)) return [word];
  // "ابن" glued to a word is "بن" too ("ابنعباس").
  for (const [prefix, l] of [['ابن', 'بن'], ...[...LINEAGE_WORDS].map((w) => [w, w])]) {
    const rest = stripAl(word.slice(prefix.length));
    if (word.startsWith(prefix) && rest && known.has(rest)) return [l, rest];
  }
  return null;
}

/**
 * The name has several words (lineage words included): then the note "اكتب الاسم الكامل (مثل: …)"
 * is shown under the answer box.
 */
export function answerNeedsFullName(storedAnswer: unknown): boolean {
  return normalizeArabicWords(parseWhoAmIAnswer(storedAnswer).name).length > 1;
}

/**
 * How an answer compares with the stored "الاسم / لقب / لقب" (normalization of
 * src/utils/normalizeArabic.ts, then "ال" removed except in "الله", spaces ignored):
 * - 'auto' (correct with no leader): the whole name; or a title alone; or words of the name with a
 *   title ("عمر الفاروق"): every word of the player is a word of the name or of a title, and they
 *   hold a whole title or the whole name. Lineage words (بن، أبو، عبد…) do not count on their own.
 * - 'review' (the leader's "اعتماد الإجابة ✓"): (a) only words of the name / titles, a part of the
 *   name ("عمر", "الخطاب"), with at least one word of 3 letters or more; or (b) a close spelling of
 *   the name or a title (similarity >= MIN_SIMILARITY).
 * - 'none': anything else ("عمر بن عبد العزيز": "العزيز" is not in the name).
 */
export type WhoAmIAnswerMatch = 'auto' | 'review' | 'none';

export function matchWhoAmIAnswer(userAnswer: unknown, storedAnswer: unknown): WhoAmIAnswerMatch {
  const { name, titles } = parseWhoAmIAnswer(storedAnswer);
  const forms = [name, ...titles].filter((f) => joinedKey(f));
  const u = joinedKey(userAnswer);
  if (!u || forms.length === 0) return 'none';

  // 1) The whole name or a whole title (spaces ignored).
  if (forms.some((f) => joinedKey(f) === u)) return 'auto';

  // Words of the name and the titles. Lineage words never count on their own, but a whole title
  // or name needs them too ("بكر" alone is not "أبو بكر").
  const formWords = forms.map((f) => answerWords(f));
  const known = new Set(formWords.flat());
  const typed = answerWords(userAnswer).map((w) => asKnownWords(w, known));
  const typedWords = typed.every((w) => w !== null) ? (typed as string[][]).flat() : null;
  const typedContent = typedWords ? contentWords(typedWords) : [];

  if (typedWords && typedContent.length > 0) {
    const have = new Set(typedWords);
    // 1) A mix: every word is from the name / titles, and they hold a whole title or the whole name.
    if (formWords.some((ws) => contentWords(ws).length > 0 && ws.every((w) => have.has(w)))) return 'auto';
    // 2a) A part of the name, with a word (not a lineage word) of 3 letters or more.
    if (typedContent.some((w) => [...w].length >= 3)) return 'review';
  }

  // 2b) Close spelling of the name or a title. A tiny margin keeps an exact 0.5 in.
  if (forms.some((f) => answerSimilarity(u, joinedKey(f)) >= MIN_SIMILARITY - 1e-9)) return 'review';
  return 'none';
}

/** A correct answer by the rules above (no leader needed). */
export function isWhoAmIAnswerCorrect(userAnswer: unknown, storedAnswer: unknown): boolean {
  return matchWhoAmIAnswer(userAnswer, storedAnswer) === 'auto';
}

/**
 * Checked before sending: one word that is not accepted automatically, for a name of several words,
 * gets FULL_NAME_REQUIRED_MESSAGE the first time (nothing is sent, no try is used); a title alone
 * ("الفاروق") and a one-word name ("حمزة") are never warned.
 * `alreadyWarned` = the message is already shown for this text: then the second press sends it.
 */
export function blocksSingleWord(userAnswer: unknown, storedAnswer: unknown, alreadyWarned = false): boolean {
  if (alreadyWarned || !answerNeedsFullName(storedAnswer)) return false;
  if (normalizeArabicWords(String(userAnswer ?? '')).length !== 1) return false;
  return matchWhoAmIAnswer(userAnswer, storedAnswer) !== 'auto';
}

/** Why the leader may (or may not) approve an answer. */
export interface WhoAmIApproval {
  allowed: boolean;
  /** Set when not allowed. */
  reason?: 'already-correct' | 'too-far';
}

export function canApproveAnswer(opts: {
  answer: { user_id?: unknown; is_correct?: unknown; answer_text?: unknown };
  storedAnswer: unknown;
}): WhoAmIApproval {
  const { answer } = opts;
  if (answer?.is_correct) return { allowed: false, reason: 'already-correct' };
  if (matchWhoAmIAnswer(answer?.answer_text, opts.storedAnswer) !== 'review') return { allowed: false, reason: 'too-far' };
  return { allowed: true };
}

// ---------------------------------------------------------------------------
// "لا أعرف" and "تعديل الإجابة"
// ---------------------------------------------------------------------------

/** "لا أعرف" is stored as an empty answer: it counts as answered, 0 points, shown as "لم يجب". */
export const WHO_AM_I_SKIP_TEXT = '';

export function isSkippedAnswer(answer: { answer_text?: unknown } | null | undefined): boolean {
  return String(answer?.answer_text ?? '').trim() === '';
}

/** The hint of `round` at `nowMs` (server time): 1 before `phaseSeconds`, else 2. */
export function phaseAt(round: { started_at?: unknown } | null | undefined, nowMs: number, phaseSeconds: number): 1 | 2 {
  const start = Date.parse(String(round?.started_at ?? ''));
  if (!Number.isFinite(start)) return 1;
  return (nowMs - start) / 1000 < phaseSeconds ? 1 : 2;
}

/**
 * The answer's scored fields: automatic check (matchWhoAmIAnswer) and the points of the hint it is
 * sent at. "لا أعرف" (empty) is never correct and gets 0. An edit is scored again the same way, at
 * the hint of the edit, and loses any earlier approval.
 */
export function scoreAnswerText(text: unknown, storedAnswer: unknown, phase: unknown) {
  const answer_text = String(text ?? '').trim();
  const is_correct = answer_text !== '' && isWhoAmIAnswerCorrect(answer_text, storedAnswer);
  return { answer_text, phase: Number(phase) === 2 ? 2 : 1, is_correct, points: is_correct ? pointsForPhase(phase) : 0, overridden: false };
}

/** Why an edit was (not) written. */
export interface WhoAmIEditResult {
  ok: boolean;
  /** Set when not written. */
  reason?: 'revealed' | 'missing' | 'error';
}

/**
 * "تعديل الإجابة": replaces the player's own answer of the round (UPDATE of the row kept by
 * UNIQUE(round_id, user_id), never a new INSERT, so the "أجاب" count does not change).
 * Checked at write time, not only on screen: the round is read again and an edit of a revealed
 * round (or one no longer found) is refused for everyone, the leader too. The phase / points are
 * those of the moment of the edit.
 */
export async function editWhoAmIAnswer(
  client: any,
  opts: { roundId: unknown; userId: unknown; text: unknown; storedAnswer: unknown; nowMs: number; phaseSeconds: number }
): Promise<WhoAmIEditResult> {
  const { data: fresh, error: readError } = await client
    .from('who_am_i_rounds')
    .select('id, status, started_at')
    .eq('id', opts.roundId)
    .maybeSingle();
  if (readError) return { ok: false, reason: 'error' };
  if (!fresh) return { ok: false, reason: 'missing' };
  if (fresh.status !== 'active') return { ok: false, reason: 'revealed' };
  const row = scoreAnswerText(opts.text, opts.storedAnswer, phaseAt(fresh, opts.nowMs, opts.phaseSeconds));
  const { error } = await client
    .from('who_am_i_answers')
    .update(row)
    .eq('round_id', opts.roundId)
    .eq('user_id', String(opts.userId));
  return error ? { ok: false, reason: 'error' } : { ok: true };
}

// ---------------------------------------------------------------------------
// Automatic start (no second "ابدأ التحدي" button)
// ---------------------------------------------------------------------------

/**
 * The leader's device starts the first round by itself once, when the game opens with no round
 * yet. A substitute is a leader only after the host was away HOST_ABSENT_MS (resolveWhoAmILeader),
 * so it starts only then. Others never start anything.
 */
export function shouldAutoStartFirstRound(opts: {
  isLeader: boolean;
  hasRound: boolean;
  finished: boolean;
  attempted: boolean;
}): boolean {
  return opts.isLeader && !opts.hasRound && !opts.finished && !opts.attempted;
}

/**
 * The automatic start only ever creates round 1: when the database already has a round (page
 * opened again, a late join, another tab), it reads that round and creates nothing.
 */
export function firstRoundStep(
  latestRoundNo: number | null,
  total: number,
  questionIds: readonly string[]
): WhoAmINextStep | { kind: 'exists' } {
  if (latestRoundNo !== null && Number(latestRoundNo) >= 1) return { kind: 'exists' };
  return decideNextStep(0, total, questionIds);
}

/**
 * Players who answered round `roundId` (an answer or a submission row), read from the current
 * data: the bottom bar's "أجاب" badges follow it live. Other rounds never count.
 */
export function whoAnswered(
  submissions: readonly any[] | null | undefined,
  answers: readonly any[] | null | undefined,
  roundId: unknown
): Set<string> {
  const ids = new Set<string>();
  if (roundId === undefined || roundId === null) return ids;
  for (const row of [...(submissions || []), ...(answers || [])]) {
    if (row && row.round_id === roundId && row.user_id !== undefined && row.user_id !== null) ids.add(String(row.user_id));
  }
  return ids;
}
