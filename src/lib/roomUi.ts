/**
 * Small pure rules for the group room screen (used by src/contexts/AppContext.tsx and the game pages):
 *  - roomResumeIndex: which question a player returns to after a reload
 */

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
