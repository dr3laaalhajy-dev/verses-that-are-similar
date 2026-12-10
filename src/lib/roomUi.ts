/**
 * Small pure rules for the group room screen (used by src/contexts/AppContext.tsx and the game pages):
 *  - roomResumeIndex: which question a player returns to after a reload
 *  - sendRoomAnswer: a SYNC answer sent with retries; any refusal re-syncs the room quietly
 */
import type { PostResult } from './postWithRetry';

// ── 1. Reload ──

/**
 * The question to show after a reload. ASYNC: the player's own next question,
 * playersProgress[me].playerCurrentQuestionIndex as in handleResumeActiveRoom (the room's
 * currentQuestionIndex is not moved in ASYNC rooms), clamped to the room's questions. SYNC: the
 * room's current question, as before.
 */
export function roomResumeIndex(room: any, playerName?: string | null, playerUsername?: string | null, total?: number): number {
  const count = Math.max(1, Number(total) || (Array.isArray(room?.challenges) ? room.challenges.length : 0) || 1);
  const clamp = (i: number) => Math.min(Math.max(0, Math.floor(Number(i) || 0)), count - 1);
  if (room?.transitionMode !== 'ASYNC') return room?.currentQuestionIndex || 0; // SYNC: unchanged
  const me = (Array.isArray(room?.participants) ? room.participants : []).find((p: any) =>
    (playerName && p?.name === playerName) ||
    (playerUsername && p?.username && String(p.username).toLowerCase() === String(playerUsername).toLowerCase()));
  const myProg = me ? (room?.playersProgress || {})[String(me.id)] || {} : {};
  return clamp(myProg.playerCurrentQuestionIndex ?? 0);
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
