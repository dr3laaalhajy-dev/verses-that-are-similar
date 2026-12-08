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
): Array<P & { score: number }> {
  const revealed = new Set((rounds || []).filter((r) => r?.status === 'revealed').map((r) => r.id));
  const points: Record<string, number> = {};
  for (const a of answers || []) {
    if (!revealed.has(a?.round_id)) continue;
    const id = String(a.user_id);
    points[id] = (points[id] || 0) + (Number(a.points) || 0);
  }
  return (players || [])
    .map((p) => ({ ...p, score: points[String(p.id)] || 0 }))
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
