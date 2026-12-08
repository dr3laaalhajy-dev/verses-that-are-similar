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

import { normalizeArabic, normalizeArabicWords } from '../utils/normalizeArabic';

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
): Array<P & { score: number; approved: number; correct: number; firstHint: number; secondHint: number }> {
  const revealed = new Set((rounds || []).filter((r) => r?.status === 'revealed').map((r) => r.id));
  const points: Record<string, number> = {};
  const approved: Record<string, number> = {};
  // Display only (results card): correct answers, and at which hint they were sent.
  const correct: Record<string, number> = {};
  const firstHint: Record<string, number> = {};
  const secondHint: Record<string, number> = {};
  for (const a of answers || []) {
    if (!revealed.has(a?.round_id)) continue;
    const id = String(a.user_id);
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

/** Minimum similarity (1 - edit distance / correct answer's length) for the approve button. */
export const MIN_SIMILARITY = 0.6;
/** Shown (and nothing is sent) when one word is typed for an answer of several words. */
export const FULL_NAME_REQUIRED_MESSAGE = 'اكتب الاسم الكامل';
/** Fixed note under the answer box when the answer has several words. */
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

/** The accepted forms of a stored answer ("a|b"). */
const answerForms = (storedAnswer: unknown): string[] =>
  String(storedAnswer ?? '').split('|').map((f) => f.trim()).filter(Boolean);

/**
 * The correct answer has several words (after normalization) in every accepted form: then one
 * word is never sent ("اكتب الاسم الكامل").
 */
export function answerNeedsFullName(storedAnswer: unknown): boolean {
  const forms = answerForms(storedAnswer).map((f) => normalizeArabicWords(f)).filter((w) => w.length > 0);
  return forms.length > 0 && forms.every((w) => w.length > 1);
}

/**
 * Checked before sending: one word for an answer of several words is refused, whatever the word
 * (so it never tells that a first name is right). Nothing is sent and no try is used.
 * Not refused when the word IS the whole answer without spaces ("عبدالله" for "عبد الله",
 * "ابوبكر" for "أبو بكر"): that answer is correct (normalizeArabic ignores every space).
 */
export function blocksSingleWord(userAnswer: unknown, storedAnswer: unknown): boolean {
  if (normalizeArabicWords(String(userAnswer ?? '')).length !== 1 || !answerNeedsFullName(storedAnswer)) return false;
  return matchWhoAmIAnswer(userAnswer, storedAnswer) !== 'auto';
}

/**
 * How an answer compares with the stored answer, after the normalization of
 * src/utils/normalizeArabic.ts:
 * - 'auto': the same after normalization (counted correct automatically);
 * - 'review': close spelling (similarity >= MIN_SIMILARITY): the leader may approve;
 * - 'none': far: the approve button stays disabled.
 */
export type WhoAmIAnswerMatch = 'auto' | 'review' | 'none';

export function matchWhoAmIAnswer(userAnswer: unknown, storedAnswer: unknown): WhoAmIAnswerMatch {
  const u = normalizeArabic(String(userAnswer ?? ''));
  if (!u) return 'none';
  let result: WhoAmIAnswerMatch = 'none';
  for (const form of answerForms(storedAnswer)) {
    const full = normalizeArabic(form);
    if (!full) continue;
    if (u === full) return 'auto';
    // A tiny margin so 4 errors in 10 letters (exactly 0.6) still counts.
    if (answerSimilarity(u, full) >= MIN_SIMILARITY - 1e-9) result = 'review';
  }
  return result;
}

/** Why the leader may (or may not) approve an answer. */
export interface WhoAmIApproval {
  allowed: boolean;
  /** Set when not allowed. */
  reason?: 'already-correct' | 'own-answer' | 'too-far';
}

export function canApproveAnswer(opts: {
  answer: { user_id?: unknown; is_correct?: unknown; answer_text?: unknown };
  storedAnswer: unknown;
  leaderUserId: unknown;
}): WhoAmIApproval {
  const { answer } = opts;
  if (answer?.is_correct) return { allowed: false, reason: 'already-correct' };
  if (String(answer?.user_id ?? '') === String(opts.leaderUserId ?? '')) return { allowed: false, reason: 'own-answer' };
  if (matchWhoAmIAnswer(answer?.answer_text, opts.storedAnswer) !== 'review') return { allowed: false, reason: 'too-far' };
  return { allowed: true };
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
