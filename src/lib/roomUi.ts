/**
 * Small pure rules for the group room screen (used by src/contexts/AppContext.tsx and the game pages):
 *  - roomResumeIndex / roomResumeState: what a player comes back to after a reload or leaving the screen
 *  - sendRoomAnswer: a SYNC answer sent with retries; any refusal re-syncs the room quietly
 *  - roomQuestionList / roomQuestionMode / mergeRoomRow: realtime moves to the next question with
 *    the room's own question list, never another list
 *  - deleteTwoTargets: the 50/50 power-up never leaves a single option
 */
import { correctOptionIndexes } from '../../api/_lib/optionMatch';
import type { PostResult } from './postWithRetry';
import { readRoomPosition, type RoomPosition } from './roomPosition';

// ── 1. Reload / return to the room ──

/** This player's entry among the room's participants (name, or username in any letter case). */
function roomMe(room: any, playerName?: string | null, playerUsername?: string | null): any {
  return (Array.isArray(room?.participants) ? room.participants : []).find((p: any) =>
    (playerName && p?.name === playerName) ||
    (playerUsername && p?.username && String(p.username).toLowerCase() === String(playerUsername).toLowerCase())) || null;
}

/**
 * The question to show when the player comes back (reload, resume button, link, waiting screen).
 * ASYNC: the player's own next question, playersProgress[me].playerCurrentQuestionIndex (the room's
 * currentQuestionIndex is not moved in ASYNC rooms), clamped to the room's questions. Audio
 * questions send no answer, so those this device already passed (saved position) are passed again.
 * SYNC: the room's current question, as before.
 */
export function roomResumeIndex(
  room: any, playerName?: string | null, playerUsername?: string | null, total?: number,
  saved: RoomPosition | null = readRoomPosition(room?.id),
): number {
  const count = Math.max(1, Number(total) || (Array.isArray(room?.challenges) ? room.challenges.length : 0) || 1);
  const clamp = (i: number) => Math.min(Math.max(0, Math.floor(Number(i) || 0)), count - 1);
  if (room?.transitionMode !== 'ASYNC') return room?.currentQuestionIndex || 0; // SYNC: unchanged
  const me = roomMe(room, playerName, playerUsername);
  if (!me) return 0;
  let index = clamp((room?.playersProgress || {})[String(me.id)]?.playerCurrentQuestionIndex ?? 0);
  const questions = Array.isArray(room?.challenges) ? room.challenges : [];
  while (saved && index < clamp(saved.index) && questions[index] && roomQuestionMode(questions[index]) === 'audio') index++;
  return index;
}

/** Seconds a returning player has at least, so the question is not over before it is read. */
export const RESUME_MIN_SECONDS = 5;

export interface RoomResume {
  index: number;
  /** Every question is already answered: the last one is shown closed. */
  done: boolean;
  /** Seconds for the question; 0 when the room has no timer. */
  timeLeft: number;
  correct: number;
  wrong: number;
  score: number;
}

/**
 * Everything an ASYNC player comes back to: their question, the time they had left on it, and the
 * tallies the server already holds (read, never added again).
 */
export function roomResumeState(
  room: any, playerName?: string | null, playerUsername?: string | null, total?: number,
  saved: RoomPosition | null = readRoomPosition(room?.id),
): RoomResume {
  const index = roomResumeIndex(room, playerName, playerUsername, total, saved);
  const count = Number(total) || (Array.isArray(room?.challenges) ? room.challenges.length : 0);
  const me = roomMe(room, playerName, playerUsername);
  const mine = (me && (room?.playersProgress || {})[String(me.id)]) || {};
  const correct = Math.max(0, Number(mine.correctCount) || 0);
  const roomTime = Math.max(0, Number(room?.timePerQuestion) || 0);
  const left = saved && saved.index === index && saved.timeLeft > 0 ? saved.timeLeft : roomTime;
  return {
    index,
    done: Boolean(mine.finishTime) || (count > 0 && Number(mine.playerCurrentQuestionIndex) >= count),
    timeLeft: roomTime > 0 ? Math.min(roomTime, Math.max(RESUME_MIN_SECONDS, left)) : 0,
    correct,
    wrong: Math.max(0, (Number(mine.answersCount) || 0) - correct),
    score: Math.max(0, Number(mine.score) || 0),
  };
}

// ── 2. SYNC answer ──

export type RoomAnswerOutcome = 'accepted' | 'resync' | 'retry';

/**
 * accepted: the server stored the answer (or the room ended) and sent the room back.
 * resync: refused on purpose (409 STALE_QUESTION / TIME_UP / OUT_OF_ORDER / BAD_QUESTION, other 4xx).
 * retry: busy (503), other 5xx or no network after postWithRetry's own retries.
 */
export function classifyRoomAnswer(r: PostResult): RoomAnswerOutcome {
  if (r.ok && r.data && r.data.status) return 'accepted';
  if (r.status >= 400 && r.status < 500) return 'resync';
  return 'retry';
}

/**
 * Sends one SYNC answer. Accepted: onAccepted(room). Refused: re-sync quietly (no error shown).
 * Busy / no network: one more round of retries (the server keeps one answer per player and
 * question, so sending it again is safe), then re-sync whatever happened.
 */
export async function sendRoomAnswer(
  body: unknown,
  deps: { post: (body: unknown) => Promise<PostResult>; onAccepted: (room: any) => void; resync: () => void }
): Promise<RoomAnswerOutcome> {
  let outcome: RoomAnswerOutcome = 'retry';
  for (let round = 0; round < 2 && outcome === 'retry'; round++) {
    const r = await deps.post(body);
    outcome = classifyRoomAnswer(r);
    if (outcome === 'accepted') {
      deps.onAccepted(r.data);
      return outcome;
    }
  }
  deps.resync();
  return outcome;
}

// ── 3. Realtime: the room's own questions ──

/** The screen for a question: same rule as resetQuestionUIState. */
export function roomQuestionMode(q: any): 'surah' | 'audio' | 'complete' {
  return q?.type === 'SURAH' ? 'surah' : (q?.type === 'STANDARD' || q?.type === 'AUDIO') ? 'audio' : 'complete';
}

const isQuestionList = (list: any) => Array.isArray(list) && list.length > 0 && list.every((q) => q && typeof q === 'object');

/**
 * The room's question list: the full room's challenges, else the raw row's challengeIds when they are
 * question objects, else the list of the room this device is in (same room id). Never another list
 * (such as the general challenges list): empty when none is known.
 */
export function roomQuestionList(roomData: any, currentRoom: any): any[] {
  if (isQuestionList(roomData?.challenges)) return roomData.challenges;
  if (isQuestionList(roomData?.challengeIds)) return roomData.challengeIds;
  if (currentRoom && roomData?.id !== undefined && String(currentRoom.id) === String(roomData.id) && isQuestionList(currentRoom.challenges)) {
    return currentRoom.challenges;
  }
  return [];
}

/**
 * A realtime row (rooms table, no challenges / participants as the API serves them) applied to the
 * room the device holds: only the fields that change during the game; another room's row is ignored.
 */
export function mergeRoomRow(prev: any, row: any): any {
  if (!prev || !row || String(prev.id) !== String(row.id)) return prev;
  const next = { ...prev };
  for (const k of ['status', 'currentQuestionIndex', 'questionStartTime', 'currentAnswers', 'playersProgress', 'winnerId', 'roundState']) {
    if (row[k] !== undefined) next[k] = row[k];
  }
  if (next.playersProgress && typeof next.playersProgress === 'object' && '__roundState' in next.playersProgress) {
    next.roundState = next.playersProgress.__roundState || null;
  }
  return next;
}

// ── 4. 50/50 ──

/**
 * Wrong options to remove: 2 when there are 4 options or more, 1 when there are 3 (two stay),
 * none (null: refused, nothing deducted) with 2 options or fewer or when no wrong option is known.
 */
export function deleteTwoTargets(options: unknown[], correctText: string | null | undefined, random: () => number = Math.random): number[] | null {
  const list = Array.isArray(options) ? options : [];
  const removeCount = list.length >= 4 ? 2 : list.length === 3 ? 1 : 0;
  if (removeCount === 0) return null;
  const right = correctOptionIndexes(list, correctText ?? '');
  const wrong = list.map((_, i) => i).filter((i) => !right.includes(i));
  if (wrong.length === 0) return null;
  const shuffled = [...wrong].sort(() => random() - 0.5);
  return shuffled.slice(0, Math.min(removeCount, wrong.length));
}

/** The options the 50/50 works on (same choice as handleExecuteDeleteTwo). */
export function deleteTwoOptions(skillsOptions: unknown, challengeOptions: unknown): unknown[] {
  const list = (skillsOptions as any) || (challengeOptions as any) || [];
  return Array.isArray(list) ? list : [];
}

/** The 50/50 button can work on this question (3 options or more). */
export function canDeleteOptions(skillsOptions: unknown, challengeOptions: unknown): boolean {
  return deleteTwoOptions(skillsOptions, challengeOptions).length >= 3;
}
