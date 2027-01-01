import type { VercelRequest, VercelResponse } from '@vercel/node'
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'
import { findPlayerRow, toSafePlayer, selectByAnyEq } from './_lib/playerSecurity.js'
import { verifyPlayerSession } from './_lib/playerSession.js'
import { enforcePlayerActor, enforceRoomOwner, observeRoomOwner, getActingPlayer, rejectUnlistedAction, type ActorSpec } from './_lib/playerAuth.js'
import { ABSENT_WAIT_MS } from './_lib/roomRules.js'
import { isWhoAmIRoom, rankRoomPlayers, roomQuestionCount, roomRewardQuestionCount, toLeaderboardMap, type RoomLeaderboardRow } from './_lib/roomRanking.js'
import { selectWithStreakColumns } from './_lib/playerStreak.js'
import { attachAvatarIds } from './_lib/playerAvatar.js'
import { isValidAvatarId } from './_lib/avatars.js'
import { scoreAnswer, answerFormatLogLine, roomAudioCap } from './_lib/answerJudge.js'
import { keepAnswer } from './_lib/roomAnswers.js'
import { roomForMessage } from './_lib/roomMessage.js'
import { isBlockedBetween, MSG as BLOCK_MSG } from './_lib/playerSafety.js'
import { notifyInApp } from './_lib/inAppNotification.js'
import { roomInviteText } from './_lib/dailyReminders.js'
import { readHideGroupChallenge } from './_lib/groupChallengeVisibility.js'
import { AUDIO_HIDDEN, includesAudio, isAudioType, readHideAudioChallenge } from './_lib/audioChallengeVisibility.js'
import { inLevels, roomLevels } from './_lib/questionLevel.js'
import {
  REVEAL_DURATION_MS,
  areAllOnlineRevealPlayersReady,
  buildRevealResults,
  extractCorrectSummary,
  getRoundState,
  isRevealExpired,
  isRevealPhaseActive,
  maskCurrentAnswersForQuestion,
  usesRoundReveal,
} from './_lib/roundReveal.js'

// Actions that act on behalf of a player: with playerTokenMode `enforce`, the acting player comes
// from the token; these fields (naming the actor, never another player) must match it.
export const ACTOR_SPECS: Record<string, ActorSpec> = (() => {
  const player: ActorSpec = { fields: { playerId: 'id', playerName: 'name', playerUsername: 'username' } }
  const specs: Record<string, ActorSpec> = {
    create: { fields: { player1Id: 'id', player1Name: 'name' } },
    join: {
      fields: { player2Id: 'id', player2Name: 'name', playerName: 'name' },
      headers: { 'x-player-id': 'id', 'x-player-username': 'username', 'x-player-name': 'name' },
    },
    poll: player,
    'check-active': player,
    'submit-answer': player,
    'advance-question': player,
    'submit-progress': player,
    presence: player,
    'cancel-room': player,
    reaction: player,
    // Sent by the invited player: the receiver acts, senderId is who they do not want to hear from.
    'dnd-cooldown': { fields: { receiverId: 'id' } },
    // Owner-only actions carry no identity; ownership is checked below.
    start: {},
  }
  for (const a of ['end-room', 'finish-room']) specs[a] = player
  for (const a of ['resign', 'withdraw', 'leaveRoom', 'leave']) {
    specs[a] = { fields: player.fields, headers: { 'x-player-id': 'id' } }
  }
  for (const a of ['kick', 'kick-player', 'kickPlayer']) {
    specs[a] = { fields: { hostId: 'id' }, headers: { 'x-player-id': 'id', 'x-player-username': 'username' } }
  }
  for (const a of ['update-settings', 'updateSettings', 'update-room']) specs[a] = {}
  for (const a of ['invite', 'send-invite', 'check-invite']) specs[a] = { fields: { senderId: 'id' } }
  for (const a of ['rematch', 'play-again', 'playAgain']) specs[a] = player
  for (const a of ['purchase-powerup', 'buy-powerup', 'purchasePowerup', 'buyPowerup']) specs[a] = player
  specs['use-powerup'] = player
  specs['reveal-ready'] = player
  return specs
})()

const OWNER_ONLY_ACTIONS = new Set(['start', 'update-settings', 'updateSettings', 'update-room'])

// Actions that need no player token. Anything not here and not in ACTOR_SPECS is refused when
// playerTokenMode is `enforce` (default deny).
export const PUBLIC_ACTIONS: ReadonlySet<string> = new Set(['list-rooms', 'available-counts', 'list-challenges'])

const GROUP_HIDDEN_BLOCKED_ACTIONS: ReadonlySet<string> = new Set([
  'create',
  'join',
  'start',
  'rematch',
  'play-again',
  'playAgain',
  'invite',
  'send-invite',
])

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = req.method === 'GET' ? req.query.action : req.body.action

  if (await rejectUnlistedAction(req, action, ACTOR_SPECS, PUBLIC_ACTIONS, res)) return

  const spec = typeof action === 'string' && Object.prototype.hasOwnProperty.call(ACTOR_SPECS, action)
    ? ACTOR_SPECS[action]
    : null
  if (spec) {
    const gate = await enforcePlayerActor(req, res, spec)
    if (!gate) return
    if (OWNER_ONLY_ACTIONS.has(action as string)) {
      if (gate.enforced === true) {
        if (!(await enforceRoomOwner(req.body?.roomId, gate.actor, res))) return
      } else if (gate.observed) {
        await observeRoomOwner(req, req.body?.roomId, gate.observed)
      }
    }
  }

  const actionName = typeof action === 'string' ? action : ''
  if (GROUP_HIDDEN_BLOCKED_ACTIONS.has(actionName) || actionName === 'list-rooms' || actionName === 'check-active') {
    if (await readHideGroupChallenge(supabaseAdmin)) {
      if (actionName === 'list-rooms') return res.status(200).json({ rooms: [], hidden: true })
      if (actionName === 'check-active') return res.status(200).json(null)
      return res.status(403).json({
        message: 'التحدي الجماعي غير متاح حالياً من قِبل الإدارة',
        code: 'GROUP_CHALLENGE_HIDDEN',
      })
    }
  }

  switch (action) {
    case 'create': return handleCreate(req, res)
    case 'join': return handleJoin(req, res)
    case 'list-rooms': return handleListRooms(req, res)
    case 'available-counts': return handleAvailableCounts(req, res)
    case 'poll': return handlePoll(req, res)
    case 'start': return handleStart(req, res)
    case 'submit-answer': return handleSubmitAnswer(req, res)
    case 'advance-question': return handleAdvanceQuestion(req, res)
    case 'reveal-ready': return handleRevealReady(req, res)
    case 'end-room':
    case 'finish-room':
      return handleEndRoom(req, res)
    case 'submit-progress': return handleSubmitProgress(req, res)
    case 'list-challenges': return handleListChallenges(req, res)
    case 'check-active': return handleCheckActive(req, res)
    case 'presence': return handlePresence(req, res)
    case 'cancel-room': return handleCancelRoom(req, res)
    case 'resign':
    case 'withdraw':
    case 'leaveRoom':
    case 'leave':
      return handleResign(req, res)
    case 'kick':
    case 'kick-player':
    case 'kickPlayer':
      return handleKickPlayer(req, res)
    case 'update-settings':
    case 'updateSettings':
    case 'update-room':
      return handleUpdateRoomSettings(req, res)
    case 'reaction': return handleReaction(req, res)
    case 'dnd-cooldown': return handleDndCooldown(req, res)
    case 'invite':
    case 'send-invite':
    case 'check-invite':
      return handleSendInviteAPI(req, res)
    case 'rematch':
    case 'play-again':
    case 'playAgain':
      return handleRematch(req, res)
    case 'purchase-powerup':
    case 'buy-powerup':
    case 'purchasePowerup':
    case 'buyPowerup':
      return handlePurchasePowerup(req, res)
    case 'use-powerup': return handleUsePowerup(req, res)
    default:
      return res.status(400).json({ message: 'Invalid action' })
  }
}

const mapChallenges = (challenges: any[]) => 
  (challenges || []).map(c => ({ 
    ...c, 
    verseText: c.verseText || c.keyword || c.text || '',
    text: c.verseText || c.keyword || c.text || '' 
  }));

// ── SYNC question timing: the server clock is the reference ──
// Margin for network delay before a question counts as timed out on the server.
export const QUESTION_EXPIRY_SLACK_MS = 1500

/**
 * True when the current SYNC question's time is over (server clock). Rooms without a timer: always true.
 * extraMs: a player's own extra time (the freeze power-up, see playerFreezeExtraMs).
 */
export function isQuestionTimeUp(room: any, now: number = Date.now(), extraMs: number = 0): boolean {
  const seconds = Number(room?.timePerQuestion) || 0
  if (seconds <= 0) return true
  const startedAt = Number(room?.questionStartTime) || 0
  if (!startedAt) return true
  return now - startedAt >= seconds * 1000 + QUESTION_EXPIRY_SLACK_MS + extraMs
}

// ── Freeze power-up (SYNC rooms) ──
// The app stops its own timer; the server records the use (use-powerup) and gives that player, on that
// question only, a fixed extra time. The amount is the server's, never taken from the request.
export const FREEZE_EXTRA_MS = 10_000
export const FREEZE_LIMIT_PER_ROOM = 3

/** The freezes a player used in this room: { [questionIndex]: serverTime }. */
function playerFreezes(room: any, playerKey: string): Record<string, number> {
  const f = ((room?.playersProgress as any) || {})[playerKey]?.freezes
  return f && typeof f === 'object' && !Array.isArray(f) ? f : {}
}

/** The player's extra time on this question: FREEZE_EXTRA_MS when the server recorded a freeze, else 0. */
export function playerFreezeExtraMs(room: any, playerKey: string, qIndex: number): number {
  return playerFreezes(room, String(playerKey))[String(qIndex)] ? FREEZE_EXTRA_MS : 0
}

const isActiveRoomPlayer = (p: any) => !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned'

/**
 * The current SYNC question's time is over for the room: the question's time is over and no present
 * player who froze it (and has not answered) is still inside their extra time. At most FREEZE_EXTRA_MS
 * later than isQuestionTimeUp.
 */
export function roomQuestionTimeIsOver(room: any, now: number = Date.now()): boolean {
  if (!isQuestionTimeUp(room, now)) return false
  if (room?.transitionMode === 'ASYNC') return true
  const curQ = room?.currentQuestionIndex || 0
  const answers: Record<string, any> = (room?.currentAnswers as any) || {}
  return !roomPlayerEntries(room?.playersProgress).some(([id, p]: [string, any]) => {
    if (!isActiveRoomPlayer(p) || p.isOnline === false) return false
    const a = answers[id]
    if (a && (a.questionIndex === undefined || a.questionIndex === curQ)) return false
    const extra = playerFreezeExtraMs(room, id, curQ)
    return extra > 0 && !isQuestionTimeUp(room, now, extra)
  })
}

/** Why a freeze is refused (null: allowed). The room is a fresh copy read inside the versioned write. */
export function freezeRefusal(room: any, playerKey: string, qIndex: number, now: number = Date.now()): string | null {
  if (!room || room.status !== 'PLAYING') return 'NOT_PLAYING'
  if (isRevealPhaseActive(room)) return 'IN_REVEAL'
  if (room.transitionMode === 'ASYNC') return 'NOT_SYNC'
  if (!(Number(room.timePerQuestion) > 0)) return 'NO_TIMER'
  if (!Number.isInteger(qIndex) || qIndex !== (room.currentQuestionIndex ?? 0)) return 'STALE_QUESTION'
  if (isQuestionTimeUp(room, now)) return 'TIME_UP'
  const p = ((room.playersProgress as any) || {})[playerKey]
  if (!p || typeof p !== 'object' || !isActiveRoomPlayer(p)) return 'NOT_IN_ROOM'
  const a = ((room.currentAnswers as any) || {})[playerKey]
  if (a && (a.questionIndex === undefined || a.questionIndex === qIndex)) return 'ALREADY_ANSWERED'
  const used = playerFreezes(room, playerKey)
  if (used[String(qIndex)]) return 'ALREADY_USED'
  if (Object.keys(used).length >= FREEZE_LIMIT_PER_ROOM) return 'LIMIT_REACHED'
  return null
}

/**
 * playersProgress holds players (keyed by player id) and room metadata: __lastReaction, __kicked,
 * __invited, __rematch (play again) and _firstCorrectUserId. Metadata is never a player.
 */
export function isRoomPlayerKey(key: string): boolean {
  return !String(key).startsWith('__') && key !== '_firstCorrectUserId'
}

/** A host's invite opens a private room for this long: as long as a room waits for players. */
export const INVITE_TTL_MS = 10 * 60 * 1000

/**
 * The invites of a room still open at `now`: playersProgress.__invited = { player id: time }.
 * Written by send-invite only (proven host), removed by a kick. Kept in the room's own row, so an
 * invite never opens another room.
 */
export function openInvites(progress: any, now = Date.now()): Record<string, number> {
  const stored = progress?.__invited
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(Object.entries(stored).filter(([, at]) => {
    const age = now - Number(at)
    return age >= 0 && age < INVITE_TTL_MS
  })) as Record<string, number>
}

/** The player whose session token came with the request, or null: an id in the body proves nothing. */
async function provenPlayerId(req: VercelRequest): Promise<string | null> {
  const acting = getActingPlayer(req)
  if (acting) return String(acting.id)
  const check = await verifyPlayerSession(req)
  return check.ok ? String(check.session.playerId) : null
}

/** A room can be entered while it waits or plays only; it ends as FINISHED, completed, CANCELLED or EXPIRED. */
function closedRoom(status: any): { status: number; message: string } | null {
  if (status === 'WAITING' || status === 'PLAYING') return null
  if (status === 'CANCELLED') return { status: 410, message: 'تم إلغاء هذه الغرفة من قبل المضيف' }
  if (status === 'EXPIRED') return { status: 410, message: 'انتهت صلاحية هذه الغرفة' }
  return { status: 400, message: 'هذا التحدي انتهى بالفعل' }
}

/**
 * Entering, leaving, a kick and the start are never given up for being many at once: one writer wins
 * each turn, so a full room pressing together needs more turns than updatePlayersProgress has by default.
 */
export const ROOM_WRITE_TRIES = 40
const ROOM_BUSY = 'الغرفة مشغولة الآن، حاول مرة أخرى'

/**
 * In the room: they entered it (join) and were not taken off it. The leader always belongs to it. Being
 * away or offline takes nobody off. Only who is in the room writes in it: entering is join's, with its
 * password, invite and kick rules.
 */
const isInRoom = (room: any, progress: any, playerId: string | number) =>
  Boolean(progress?.[playerId]) || String(room?.player1Id) === String(playerId)
const NOT_IN_ROOM = { message: 'لست في هذه الغرفة', code: 'NOT_IN_ROOM' }

/** The players of playersProgress (metadata removed). */
export function roomPlayerEntries(progress: any): [string, any][] {
  return Object.entries(progress || {}).filter(([k, v]) => isRoomPlayerKey(k) && v && typeof v === 'object' && !Array.isArray(v))
}

/**
 * SYNC: everyone present answered and the only players without an answer are away (presence
 * reported offline, playersProgress[id].isOnline === false). Once ABSENT_WAIT_MS has passed
 * (server clock) since the last answer and since they left, the room may move on; they simply
 * have no answer for this question and stay in the room. A player who comes back in time is no
 * longer away and is waited for. Needs at least one present player who answered.
 */
export function absentWaitIsOver(room: any, now: number = Date.now()): boolean {
  if (!room || room.transitionMode === 'ASYNC') return false
  const curQ = room.currentQuestionIndex || 0
  const answers: Record<string, any> = (room.currentAnswers as any) || {}
  const active = roomPlayerEntries(room.playersProgress)
    .filter(([, p]: [string, any]) => !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned')
  const answerOf = (id: string) => {
    const a = answers[id]
    return a && (a.questionIndex === undefined || a.questionIndex === curQ) ? a : null
  }
  const answered = active.filter(([id]) => answerOf(id))
  const missing = active.filter(([id]) => !answerOf(id))
  if (missing.length === 0 || answered.length === 0) return false
  if (!missing.every(([, p]: [string, any]) => p.isOnline === false)) return false
  const lastAnswerAt = Math.max(...answered.map(([id]) => Number(answerOf(id).serverTime ?? answerOf(id).timestamp) || 0))
  const leftAt = Math.max(...missing.map(([, p]: [string, any]) => Number(p.awaySince ?? p.lastSeen) || 0))
  return now - Math.max(lastAnswerAt, leftAt) >= ABSENT_WAIT_MS
}

/** True when every non-withdrawn player has an answer stored for the current SYNC question. */
export function haveAllActivePlayersAnswered(room: any): boolean {
  const curQ = room?.currentQuestionIndex || 0
  const answers: Record<string, any> = (room?.currentAnswers as any) || {}
  const progress: Record<string, any> = (room?.playersProgress as any) || {}
  const active = roomPlayerEntries(progress).filter(([, p]: [string, any]) =>
    !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned')
  return active.length > 0 && active.every(([id]) => {
    const a = answers[id]
    return Boolean(a && (a.questionIndex === undefined || a.questionIndex === curQ))
  })
}

// ── Play again: who leads the new room ──
// The leader of a room is rooms.player1Id (start / settings / cancel / kick all check it).
// The finished room keeps playersProgress.__rematch = { nextRoomId, playAgainUsers, originalHostId }.
// originalHostId is the finished room's leader. The first player to press "play again" creates the
// new room and leads it for now; as soon as originalHostId enters the new room (rematch or join),
// leadership moves to them. If they never come, the temporary leader stays.

/** The finished room's leader, who should lead the play-again room once they are in it. */
export function rematchOriginalHostId(oldRoom: any): string | null {
  const info = (oldRoom?.playersProgress as any)?.__rematch
  const id = info?.originalHostId ?? oldRoom?.player1Id
  return id === undefined || id === null ? null : String(id)
}

/** The finished room whose play-again room is `newRoomId` (or null). */
async function findRematchParent(newRoomId: string) {
  try {
    const { data } = await supabaseAdmin
      .from('rooms')
      .select('id, player1Id, playersProgress')
      .eq('playersProgress->__rematch->>nextRoomId', newRoomId)
      .limit(1)
    return Array.isArray(data) && data.length > 0 ? data[0] : null
  } catch {
    return null
  }
}

/**
 * The original leader is (back) in the play-again room: give them the lead. Only while the room
 * is still WAITING, and only if they are not leading already. Returns true when it moved.
 */
async function restoreRematchHost(newRoom: any, player: any, originalHostId: string | null): Promise<boolean> {
  if (!newRoom || !player || !originalHostId) return false
  if (String(player.id) !== String(originalHostId)) return false
  // Current row (the caller's copy may be older than its own join).
  const { data: current } = await supabaseAdmin.from('rooms').select('*').eq('id', newRoom.id).maybeSingle()
  newRoom = current || newRoom
  if (newRoom.status !== 'WAITING') return false
  if (String(newRoom.player1Id) === String(player.id)) return false

  const previousHostId = newRoom.player1Id
  const update: any = { player1Id: player.id }
  if (String(newRoom.player2Id) === String(player.id)) update.player2Id = previousHostId
  const { data: moved } = await supabaseAdmin
    .from('rooms')
    .update(update)
    .eq('id', newRoom.id)
    .eq('status', 'WAITING')
    .select('id')
  if (!Array.isArray(moved) || moved.length === 0) return false

  try {
    const full = await getFullRoom(newRoom.id)
    supabaseAdmin.channel(`room_sync_${newRoom.id}`).send({
      type: 'broadcast',
      event: 'host_changed',
      payload: { roomId: newRoom.id, player1Id: player.id, previousHostId, room: roomForMessage(full) }
    }).catch(() => {})
  } catch (_) {}
  return true
}

async function findPlayer(idOrUsernameOrName: any, nameFallback?: string) {
  if (!idOrUsernameOrName && !nameFallback) return null;
  const str = String(idOrUsernameOrName || '').trim();

  try {
    // Separate lookups instead of a string-built .or() filter (prevents filter injection).
    // Order: id -> uniquePlayerId -> username (case-insensitive, incl. legacy "@") -> name -> name fallback.
    const found = await findPlayerRow(supabaseAdmin, {
      id: idOrUsernameOrName,
      uniquePlayerId: str,
      username: str,
      name: str,
      usernameCaseInsensitive: true
    });
    if (found) return found;

    const fallback = (nameFallback || '').trim();
    if (fallback && fallback !== str) {
      return await findPlayerRow(supabaseAdmin, { name: fallback });
    }
    return null;
  } catch (err: any) {
    console.error('[findPlayer] catch:', err);
    return null;
  }
}

async function getFullRoom(roomId: string, viewerId?: string | number | null) {
  const { data: room, error: rErr } = await supabaseAdmin
    .from('rooms')
    .select('*')
    .eq('id', roomId)
    .maybeSingle();

  if (rErr || !room) return null;

  const progress: any = room.playersProgress || {};
  const playerIds: number[] = Object.keys(progress)
    .filter(isRoomPlayerKey) // __v, __rematch, __rewardsGiven... are not players
    .map(id => parseInt(id))
    .filter(id => !isNaN(id));

  if (room.player1Id && !playerIds.includes(room.player1Id)) {
    playerIds.push(room.player1Id);
  }
  if (room.player2Id && !playerIds.includes(room.player2Id)) {
    playerIds.push(room.player2Id);
  }

  let players: any[] = [];
  if (playerIds.length > 0) {
    // points / cups / streak (+ lastStreakDay after the 08 SQL): browser-readable columns, used by
    // the results screen to order players the server did not rank (same rule as the server).
    const { data: pData } = await selectWithStreakColumns(
      'id, name, username, activeFrame, seerahCompleted, generalCompleted, points, cups, streak',
      columns => supabaseAdmin.from('players').select(columns).in('id', playerIds)
    );
    players = (pData || []).map((p: any) => {
      const { bestStreak: _bestStreak, ...rest } = p;
      return rest;
    });
    // Preset pictures (09 SQL); unchanged rows when the column is missing.
    players = await attachAvatarIds(supabaseAdmin, players);
  }

  const playerMap = new Map(players.map(p => [p.id, p]));

  let orderedChallenges: any[] = [];
  if (Array.isArray(room.challengeIds) && room.challengeIds.length > 0 && typeof room.challengeIds[0] === 'object') {
    orderedChallenges = room.challengeIds as any[];
  } else if (Array.isArray(room.challengeIds) && room.challengeIds.length > 0) {
    const { data: challenges } = await supabaseAdmin
      .from('challenges')
      .select('*')
      .in('id', room.challengeIds as number[]);
    const challengeMap = new Map((challenges || []).map(c => [c.id, c]));
    orderedChallenges = (room.challengeIds as number[])
      .map(id => challengeMap.get(id))
      .filter(Boolean);
  }

  const answers: Record<string, any> = (room.currentAnswers as any) || {};
  const curQIndex = room.currentQuestionIndex || 0;
  const rawValidAnswers: Record<string, any> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (!isRoomPlayerKey(k)) continue // '_firstCorrectUserId' is not an answer
    if (v && (v.questionIndex === undefined || v.questionIndex === curQIndex)) {
      rawValidAnswers[k] = v;
    }
  }
  const roundState = getRoundState(room);
  const validAnswers = (usesRoundReveal(room) && room.status === 'PLAYING' && roundState?.phase !== 'REVEAL')
    ? maskCurrentAnswersForQuestion(rawValidAnswers, viewerId)
    : rawValidAnswers;

  const playersWithPresence = players.map(p => {
    const pProg = progress[String(p.id)] || {};
    const isAbandoned = Boolean(
      pProg.isAbandoned ||
      pProg.status === 'abandoned' ||
      pProg.isResigned ||
      pProg.hasLeft
    );
    return {
      ...p,
      activeFrame: (p.activeFrame === 'seerah' || p.activeFrame === 'general') ? p.activeFrame : null,
      isOnline: pProg.isOnline !== false,
      isAbandoned,
      status: isAbandoned ? 'abandoned' : (pProg.status || 'joined'),
      lastSeen: pProg.lastSeen || 0,
      score: pProg.score || 0
    };
  });

  const participantsCount = playersWithPresence.length || 1;
  const answeredCount = Object.keys(validAnswers).length;
  const onlineCount = playersWithPresence.filter(p => p.isOnline).length || 1;

  return {
    ...room,
    player1: playerMap.get(room.player1Id) || null,
    player2: room.player2Id ? playerMap.get(room.player2Id) || null : null,
    winner: room.winnerId ? playerMap.get(room.winnerId) || null : null,
    lastReaction: (room as any).lastReaction || progress.__lastReaction || null,
    transitionMode: (room as any).transitionMode || 'SYNC',
    currentQuestionIndex: room.currentQuestionIndex || 0,
    questionStartTime: Number(room.questionStartTime) || 0,
    roundState: roundState || null,
    answeredCount,
    onlineParticipantsCount: onlineCount,
    totalParticipants: participantsCount,
    currentAnswers: validAnswers,
    participants: playersWithPresence,
    players,
    challenges: mapChallenges(orderedChallenges),
    nextRoomId: (room as any).nextRoomId || progress.__rematch?.nextRoomId || null,
    playAgainUsers: (room as any).playAgainUsers || progress.__rematch?.playAgainUsers || []
  };
}

/** The room's questions in order: the stored objects, or rows of the challenges table (null when missing). */
async function loadRoomQuestions(room: any): Promise<any[]> {
  const ids: any[] = Array.isArray(room?.challengeIds) ? room.challengeIds : []
  if (ids.length === 0) return []
  if (typeof ids[0] === 'object') return ids
  const { data } = await supabaseAdmin.from('challenges').select('*').in('id', ids as number[])
  const byId = new Map((data || []).map((c: any) => [String(c.id), c]))
  return ids.map((id) => byId.get(String(id)) || null)
}

/**
 * A player's room points as judged by the server so far: base + bonus, plus (SYNC) the answer to the
 * current question that is not scored yet.
 */
export function judgedLiveScore(room: any, p: any, pIdStr: string): number {
  const judged = (Number(p?.basePoints) || 0) + (Number(p?.bonusPoints) || 0)
  if ((room as any)?.transitionMode === 'ASYNC') return judged
  const pending = ((room?.currentAnswers as any) || {})[pIdStr]
  const current = room?.currentQuestionIndex ?? 0
  return judged + (pending && pending.questionIndex === current ? Number(pending.pointsEarned) || 0 : 0)
}

/** A room's question count: questionCount, else its stored questions. */
function roomTotalQuestions(room: any): number {
  const n = Number(room?.questionCount)
  if (Number.isFinite(n) && n > 0) return n
  return Array.isArray(room?.challengeIds) ? room.challengeIds.length : 0
}

async function handleCreate(req: VercelRequest, res: VercelResponse) {
    const { player1Id, player1Name, category, categories, categories_config, challenge_type, level, levels, questionCount, questionIds, maxPlayers, gameMode, gameModes, timePerQuestion, customChallenges, topics, roomName, name, isPrivate, password, transitionMode, transition_mode } = req.body
    if (!player1Id && !player1Name) return res.status(400).json({ message: 'Missing player1Id' })

    const maxQuestions = Number(questionCount) || 5
    const finalIsPrivate = Boolean(isPrivate)
    const finalPassword = finalIsPrivate ? (password ? String(password).trim() : '') : null
    if (finalIsPrivate && !finalPassword) {
      return res.status(400).json({ message: 'يرجى إدخال كلمة المرور للغرفة الخاصة' })
    }
    if (includesAudio(gameMode, gameModes, customChallenges) && await readHideAudioChallenge()) {
      return res.status(403).json(AUDIO_HIDDEN)
    }
    const finalRoomName = (name && String(name).trim()) || (roomName && String(roomName).trim()) || 'غرفة التحدي'
    const finalTransitionMode = (transitionMode === 'ASYNC' || transition_mode === 'ASYNC') ? 'ASYNC' : 'SYNC'

    try {
      const acting = getActingPlayer(req)
      let player1 = acting ? acting.row : await findPlayer(player1Id, player1Name)
      
      // Auto-register if not found (never when the player comes from the session token)
      if (!acting && !player1 && player1Name) {
        const { data: newP } = await supabaseAdmin
          .from('players')
          .insert({ name: player1Name, password: null }) // null: never the column's default password
          .select()
          .single();
        player1 = newP;
      }

      if (!player1) return res.status(400).json({ message: 'اللاعب غير مسجل (Player not found)' })

      let code = ''
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
      let isUnique = false
      while (!isUnique) {
        code = ''
        for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length))
        const { data: existing } = await supabaseAdmin
          .from('rooms')
          .select('id')
          .eq('code', code)
          .maybeSingle();
        if (!existing) isUnique = true
      }

      let selectedChallenges: any[] = []
      const sent = storedOnly(customChallenges)
      if (Array.isArray(customChallenges) && customChallenges.length > 0) {
        if (sent.length === 0) return res.status(400).json({ message: NO_QUESTIONS })
        selectedChallenges = sent
      } else if (Array.isArray(questionIds) && questionIds.length > 0) {
        if (questionIds.length !== maxQuestions) {
          return res.status(400).json({ message: `يجب اختيار ${maxQuestions} أسئلة بالضبط` })
        }
        const { data: challenges } = await supabaseAdmin
          .from('challenges')
          .select('*')
          .in('id', questionIds.map(id => Number(id)));
        selectedChallenges = challenges || [];
        if (selectedChallenges.length !== questionIds.length) {
          return res.status(400).json({ message: 'بعض الأسئلة المختارة غير موجودة' })
        }
        if (includesAudio(null, null, selectedChallenges) && await readHideAudioChallenge()) {
          return res.status(403).json(AUDIO_HIDDEN)
        }
      } else {
        let query = supabaseAdmin.from('challenges').select('id');
        
        // Multi-Category Filtering (WHERE category IN (...))
        const cats = Array.isArray(categories) && categories.length > 0 
          ? categories 
          : (category && category !== "" ? [category] : []);
        if (cats.length > 0) {
          query = query.in('category', cats);
        }

        // Multi-Level Filtering (WHERE level IN (...))
        const lvls = Array.isArray(levels) && levels.length > 0
          ? levels.map(Number).filter(n => !isNaN(n))
          : (level ? [Number(level)] : []);
        if (lvls.length > 0) {
          query = query.in('level', lvls);
        }

        // Multi-Mode Filtering (WHERE type IN (...))
        const modesList: string[] = Array.isArray(gameModes) && gameModes.length > 0 
          ? gameModes 
          : (gameMode ? [gameMode] : []);

        const typeConditions: string[] = [];
        for (const m of modesList) {
          const upper = String(m).toUpperCase();
          if (upper === 'COMPLETION' || upper === 'COMPLETE') typeConditions.push('COMPLETION');
          else if (upper === 'SURAH') typeConditions.push('SURAH');
          else if (upper === 'STANDARD' || upper === 'AUDIO') typeConditions.push('STANDARD', 'AUDIO', '');
        }

        if (typeConditions.length > 0) {
          query = query.in('type', Array.from(new Set(typeConditions)));
        }

        const { data: allMatching, error: matchErr } = await query;

        // No questions of the chosen types: say so. (The old fallback took any challenges, so a
        // "complete the verse" room could get audio questions; its result was also overwritten
        // below, leaving the room with no questions at all.)
        if (matchErr || !allMatching || allMatching.length === 0) {
          return res.status(400).json({
            message: 'لا توجد أسئلة كافية من الأنواع المختارة. يرجى تقليل العدد أو اختيار نوع آخر.'
          })
        }

        const shuffledIds = allMatching.map(c => c.id).sort(() => Math.random() - 0.5)
        const chosenIds = shuffledIds.slice(0, maxQuestions)

        const { data: fetchedChallenges } = await supabaseAdmin
          .from('challenges')
          .select('*')
          .in('id', chosenIds);
        const mapById = new Map((fetchedChallenges || []).map(c => [c.id, c]))
        selectedChallenges = chosenIds.map(id => mapById.get(id)).filter(Boolean) as any[]
      }

      const selectedIds = (Array.isArray(customChallenges) && customChallenges.length > 0)
        ? sent
        : selectedChallenges.map(c => c.id)
      const finalQuestionCount = selectedChallenges.length

      const insertObj: any = {
        code,
        name: finalRoomName,
        isPrivate: finalIsPrivate,
        password: finalPassword,
        player1Id: player1.id,
        challengeIds: selectedIds,
        status: 'WAITING',
        surahFilters: categories_config || req.body?.surahFilters || (Array.isArray(categories) ? categories : []),
        categoryFilter: category || (Array.isArray(categories_config) ? categories_config.map((c: any) => c.category).join('، ') : ""),
        questionCount: finalQuestionCount,
        maxPlayers: 999,
        gameMode: gameMode || "STANDARD",
        transitionMode: finalTransitionMode,
        timePerQuestion: (timePerQuestion !== undefined && !isNaN(Number(timePerQuestion))) ? Number(timePerQuestion) : 0,
        playersProgress: {
          [String(player1.id)]: { progress: 0, name: player1.name, joinedAt: Date.now() },
          ...(finalTransitionMode !== 'ASYNC' && !isWhoAmIRoom({ gameMode })
            ? { __roundState: { phase: 'QUESTION', questionIndex: 0 } }
            : {}),
        }
      };

      if (req.body?.selected_juz) insertObj.selected_juz = req.body.selected_juz;
      if (req.body?.selected_surahs) insertObj.selected_surahs = req.body.selected_surahs;
      if (req.body?.room_settings || req.body?.roomSettings) {
        insertObj.room_settings = req.body.room_settings || req.body.roomSettings;
      }

      let { data: roomData, error: createError } = await supabaseAdmin
        .from('rooms')
        .insert(insertObj)
        .select()
        .single();

      if (createError && (createError.message.includes('selected_') || createError.message.includes('room_settings'))) {
        delete insertObj.selected_juz;
        delete insertObj.selected_surahs;
        delete insertObj.room_settings;
        const retry = await supabaseAdmin.from('rooms').insert(insertObj).select().single();
        roomData = retry.data;
        createError = retry.error;
      }

      if (createError || !roomData) {
        console.error('Failed to create room in supabaseAdmin:', createError)
        return res.status(500).json({ message: 'Failed to create room', error: createError?.message })
      }

      const fullRoom = await getFullRoom(roomData.id)
      return res.status(201).json(fullRoom)
    } catch (error: any) {
      console.error('Failed to create room:', error)
      return res.status(500).json({ message: 'Failed to create room', error: error.message })
    }
  }

  async function handleJoin(req: VercelRequest, res: VercelResponse) {
    // isInvite / invitedUserId (sent by the app) are the joiner's own claim: never read here.
    const { code, roomId, id, player2Id, playerName, password } = req.body || {}
    const targetId = String(roomId || id || '').trim()
    const cleanCode = String(code || '').trim()
    if (!targetId && !cleanCode) return res.status(400).json({ message: 'يرجى تحديد الغرفة' })

    const effectivePlayerId = player2Id || req.body?.player2Name || req.headers['x-player-id'] || req.headers['x-player-username']
    const effectivePlayerName = playerName || req.body?.player2Name || req.headers['x-player-name']
    if (!effectivePlayerId && !effectivePlayerName) return res.status(400).json({ message: 'Missing player2Id' })

    try {
      let query = supabaseAdmin.from('rooms').select('*');
      if (targetId) {
        query = query.eq('id', targetId);
      } else {
        query = query.ilike('code', cleanCode);
      }
      const { data: room, error: roomErr } = await query.maybeSingle();
      
      if (!room) return res.status(404).json({ message: 'الغرفة غير موجودة' })
      
      // Status can be WAITING or PLAYING (allow late join)
      const closed = closedRoom(room.status)
      if (closed) return res.status(closed.status).json({ message: closed.message })

      // Check 10-minute TTL for WAITING rooms
      const tenMinutesAgoMs = Date.now() - 10 * 60 * 1000
      const roomCreatedMs = room.createdAt ? new Date(room.createdAt).getTime() : 0
      if (room.status === 'WAITING' && roomCreatedMs < tenMinutesAgoMs) {
        await supabaseAdmin.from('rooms').update({ status: 'EXPIRED' }).eq('id', room.id)
        return res.status(410).json({ message: 'انتهت صلاحية هذه الغرفة (تجاوزت 10 دقائق دون بدء)' })
      }

      const acting = getActingPlayer(req)
      let player = acting ? acting.row : await findPlayer(effectivePlayerId, effectivePlayerName)
      
      // Auto-register player if not in database yet (never when the player comes from the token)
      if (acting) {
        // The token's player: no new player, no rename.
      } else if (!player) {
        const defaultName = (effectivePlayerName && String(effectivePlayerName).trim()) || 'متسابق جديد'
        const { data: newP } = await supabaseAdmin.from('players').insert({ name: defaultName, password: null }).select().single()
        player = newP
      }
      // An existing player joins under the saved name: a name sent here never renames an account.

      // Build player identifiers for the kick check
      const myIdentifiers = [
        String(player.id),
        String(player.name || '').trim().toLowerCase(),
        player.username ? String(player.username).trim().toLowerCase().replace(/^@+/, '') : null,
        player.uniquePlayerId ? String(player.uniquePlayerId).toUpperCase() : null
      ].filter(Boolean) as string[]

      // Check if the player is friend with the host:
      let isFriendWithHost = false
      try {
        const { data: friendship } = await supabaseAdmin
          .from('friendships')
          .select('id, status')
          .eq('status', 'ACCEPTED')
          .or(`and(user_id.eq.${player.id},friend_id.eq.${room.player1Id}),and(user_id.eq.${room.player1Id},friend_id.eq.${player.id})`)
          .maybeSingle()
        if (friendship) isFriendWithHost = true
      } catch (_) {}

      // An invite counts only with the invited player's own session token.
      const provenInvite = Boolean(room.isPrivate) && String(player.id) in openInvites(room.playersProgress)
        && await provenPlayerId(req) === String(player.id)

      // Who may enter is decided on the copy that is written: a kick, a start or another player
      // entering at the same moment is seen, and never erased.
      let refused: { status: number; message: string } | null = null
      const joined = await updatePlayersProgress(room.id, (playersProgress, fresh) => {
        refused = closedRoom(fresh.status)
        if (refused) return false
        const isHost = String(player.id) === String(fresh.player1Id)

        // A new invite from the host takes the player off this list when it is sent (send-invite).
        const kickedList: string[] = Array.isArray(playersProgress.__kicked) ? playersProgress.__kicked : []
        if (!isHost && myIdentifiers.some(ident => kickedList.includes(ident))) {
          refused = { status: 403, message: 'تم إخراجك من هذه الغرفة من قِبل المنشئ ولا يمكنك الانضمام إليها مجدداً' }
          return false
        }

        // Private room: the host and the host's friends enter freely; anyone else needs the right
        // password, or an open invite from the host and their own session token.
        // viaInvite (the card of the chat) only asks for more: a friend needs the invite too, unless
        // they are in the room already.
        const byInviteOnly = req.body?.viaInvite === true && !playersProgress[player.id]
        if (fresh.isPrivate && !isHost && (!isFriendWithHost || byInviteOnly)) {
          const enteredPass = password ? String(password).trim() : ''
          const actualPass = fresh.password ? String(fresh.password).trim() : ''
          const rightPassword = Boolean(enteredPass) && enteredPass === actualPass
          const invited = provenInvite && String(player.id) in openInvites(playersProgress)
          if (!rightPassword && !invited) {
            refused = { status: 403, message: 'غير مصرح لك بالدخول أو الدعوة غير صالحة' }
            return false
          }
        }

        const existingParticipant = playersProgress[player.id]
        // A player who is in the room already comes back to the same entry, never a second one.
        playersProgress[player.id] = {
          ...(existingParticipant || { progress: 0, joinedAt: Date.now() }),
          name: player.name || existingParticipant?.name,
          status: 'joined',
          isAbandoned: false,
          isResigned: false,
          isDisqualified: false,
          hasLeft: false,
          isOnline: true,
          ...(existingParticipant ? { rejoinedAt: Date.now() } : {})
        }
      }, (fresh) => ({
        // Keep player2Id compatibility for 1v1 if needed, but primary is playersProgress
        player2Id: fresh.player2Id || (fresh.player1Id !== player.id ? player.id : fresh.player2Id)
      }), ROOM_WRITE_TRIES)
      const refusal = refused as { status: number; message: string } | null
      if (refusal) return res.status(refusal.status).json({ message: refusal.message })
      if (!joined) return res.status(503).json({ message: ROOM_BUSY })

      // Broadcast player_joined so all waiting clients update their participants list immediately
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'player_joined',
        payload: {
          playerId: player.id,
          playerName: player.name,
          playerUsername: player.username || null,
          roomId: room.id,
          timestamp: Date.now()
        }
      }).catch(e => console.warn('[Join] Broadcast player_joined error:', e))

      // Play again: the finished room's leader entering its play-again room takes the lead back.
      if (joined.room.status === 'WAITING' && String(joined.room.player1Id) !== String(player.id)) {
        const parent = await findRematchParent(room.id)
        if (parent) await restoreRematchHost(room, player, rematchOriginalHostId(parent))
      }

      const fullRoom = await getFullRoom(room.id)
      return res.status(200).json(fullRoom)
    } catch (error: any) {
      console.error('Error in handleJoin:', error)
      return res.status(500).json({ message: 'فشل الانضمام للغرفة', error: error.message })
    }
  }

  async function handleListRooms(req: VercelRequest, res: VercelResponse) {
    try {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()

      // Automatically mark orphaned WAITING rooms older than 10 minutes as EXPIRED
      await supabaseAdmin
        .from('rooms')
        .update({ status: 'EXPIRED' })
        .eq('status', 'WAITING')
        .lt('createdAt', tenMinutesAgo);

      // Only return active WAITING rooms created within the last 10 minutes
      const { data: rooms, error: roomsErr } = await supabaseAdmin
        .from('rooms')
        .select('*')
        .eq('status', 'WAITING')
        .gte('createdAt', tenMinutesAgo)
        .order('createdAt', { ascending: false })
        .limit(40);

      if (roomsErr) {
        console.error('Error fetching rooms:', roomsErr);
        return res.status(500).json({ message: 'فشل جلب قائمة الغرف', error: roomsErr.message });
      }

      // Orphan play-again rooms (left by the old create-then-delete code): cancelled and hidden.
      const orphanIds = await findOrphanRematchRooms(rooms || [])
      if (orphanIds.size > 0) {
        await supabaseAdmin.from('rooms').update({ status: 'CANCELLED' }).in('id', [...orphanIds]).eq('status', 'WAITING')
      }
      const hideAudio = await readHideAudioChallenge()
      const visibleRooms = (rooms || []).filter(r => !orphanIds.has(String(r.id)) &&
        !(hideAudio && includesAudio(r.gameMode, r.gameModes, r.challengeIds)))

      const hostIds = Array.from(new Set(visibleRooms.map(r => r.player1Id).filter(Boolean)));
      let hostMap = new Map<number, any>();
      if (hostIds.length > 0) {
        const { data: hosts } = await supabaseAdmin
          .from('players')
          .select('id, name, username')
          .in('id', hostIds);
        (hosts || []).forEach(h => hostMap.set(h.id, h));
      }

      const formattedRooms = visibleRooms.map(r => {
        const progress = (r.playersProgress as any) || {}
        const participantCount = Object.keys(progress).filter(isRoomPlayerKey).length || 1
        const host = hostMap.get(r.player1Id)
        return {
          id: r.id,
          name: r.name || 'غرفة التحدي',
          isPrivate: Boolean(r.isPrivate),
          status: r.status,
          questionCount: r.questionCount,
          timePerQuestion: r.timePerQuestion,
          gameMode: r.gameMode,
          transitionMode: (r as any).transitionMode || 'SYNC',
          participantCount,
          hostId: r.player1Id,
          hostName: host?.name || 'مجهول',
          hostUsername: host?.username || null,
          createdAt: r.createdAt
        }
      })

      return res.status(200).json({ rooms: formattedRooms })
    } catch (err: any) {
      console.error('Error in handleListRooms:', err)
      return res.status(500).json({ message: 'فشل جلب قائمة الغرف', error: err.message })
    }
  }

  async function handleAvailableCounts(req: VercelRequest, res: VercelResponse) {
    try {
      const [audioRes, completeRes, surahRes] = await Promise.all([
        supabaseAdmin.from('challenges').select('*', { count: 'exact', head: true }).in('type', ['STANDARD', 'AUDIO', '']),
        supabaseAdmin.from('challenges').select('*', { count: 'exact', head: true }).eq('type', 'COMPLETION'),
        supabaseAdmin.from('challenges').select('*', { count: 'exact', head: true }).eq('type', 'SURAH')
      ]);

      return res.status(200).json({
        counts: {
          audio: audioRes.count || 0,
          complete: completeRes.count || 0,
          surah: surahRes.count || 0
        }
      });
    } catch (err: any) {
      console.error('Error in handleAvailableCounts:', err)
      return res.status(500).json({ message: 'فشل جلب الأعداد المتاحة', error: err.message })
    }
  }

/**
 * Reads the players' global leaderboard data (points, cups, streak + lastStreakDay when the 08 SQL
 * was run) with service_role, before any room reward is given: it breaks room-score ties.
 * A failed read gives an empty map (ties then fall back to the player id).
 */
async function loadRoomLeaderboard(progress: Record<string, any>): Promise<Map<number, RoomLeaderboardRow>> {
  const ids = roomPlayerEntries(progress).map(([k]) => Number(k)).filter(id => Number.isInteger(id) && id > 0)
  if (ids.length === 0) return new Map()
  try {
    const { data, error } = await selectWithStreakColumns('id, points, cups, streak', columns =>
      supabaseAdmin.from('players').select(columns).in('id', ids)
    )
    if (error) {
      console.warn('[loadRoomLeaderboard] read failed:', error.message || error)
      return new Map()
    }
    return toLeaderboardMap(data)
  } catch (e: any) {
    console.warn('[loadRoomLeaderboard] read failed:', e?.message || e)
    return new Map()
  }
}

function calculateResults(
  room: any,
  playersProgress: Record<string, any>,
  leaderboard: Map<number, RoomLeaderboardRow> = new Map()
) {
  const totalQuestions = room.questionCount || room.totalQuestions || 1
  const updatedProgress: Record<string, any> = { ...playersProgress }

  // 1. Enforce Strict Zero Reward Policy:
  // player.answersCount === room.totalQuestions (or roundHistory.length === totalQuestions or progress === 100)
  // Any player marked as abandoned, resigned, or who did not complete all questions is disqualified: 0 cups, 0 points!
  for (const [pIdStr, pData] of Object.entries(updatedProgress)) {
    if (!isRoomPlayerKey(pIdStr) || !pData || typeof pData !== 'object') continue

    const isAbandoned = Boolean(
      pData.status === 'abandoned' ||
      pData.isAbandoned === true ||
      pData.isResigned === true ||
      pData.hasLeft === true ||
      pData.isDisqualified === true
    )

    const answersCount = typeof pData.answersCount === 'number'
      ? pData.answersCount
      : (Array.isArray(pData.roundHistory) ? pData.roundHistory.length : (pData.progress === 100 ? totalQuestions : 0))

    if (isAbandoned) {
      // Disqualified from rankings: 0 cups and 0 points ONLY for genuine explicit abandonment/resignation
      pData.isDisqualified = true
      pData.isAbandoned = true
      pData.status = 'abandoned'
      pData.score = 0
      pData.finalTotalScore = 0
      pData.basePoints = 0
      pData.bonusPoints = 0
      pData.speedBonusCount = 0
      pData.accuracyBonus = 0
      pData.completionBonus = 0
      pData.trophiesAwarded = 0
      continue
    }

    const correctCount = typeof pData.correctCount === 'number' ? pData.correctCount : 0
    const speedBonusCount = typeof pData.speedBonusCount === 'number' ? pData.speedBonusCount : 0
    const basePoints = typeof pData.basePoints === 'number'
      ? pData.basePoints
      : (typeof pData.score === 'number' ? pData.score : (correctCount * 1))
    const bonusPoints = typeof pData.bonusPoints === 'number' ? pData.bonusPoints : 0
    const accuracy = totalQuestions > 0 ? (correctCount / totalQuestions) : 0
    const accuracyBonus = accuracy > 0.90 ? 15 : 0 // Bonus +15 for >90% accuracy

    pData.basePoints = basePoints
    pData.bonusPoints = bonusPoints
    pData.speedBonusCount = speedBonusCount
    pData.accuracyBonus = accuracyBonus
    pData.accuracy = Math.round(accuracy * 100)
    pData.completionBonus = 0
  }

  // 2. Award Conditional Early Completion Bonus (+10 pts)
  // Strictly to the first qualified (non-disqualified) finisher with accuracy > 70%
  const finishers = Object.entries(updatedProgress)
    .filter(([pIdStr, p]) => isRoomPlayerKey(pIdStr) && p && !p.isDisqualified && !p.isAbandoned && p.finishTime && typeof p.finishTime === 'number')
    .sort(([_, a], [__, b]) => (a.finishTime || 0) - (b.finishTime || 0))

  for (const [_, p] of finishers) {
    const correctCount = typeof p.correctCount === 'number' ? p.correctCount : 0
    const accuracy = totalQuestions > 0 ? (correctCount / totalQuestions) : 0
    if (accuracy > 0.70) {
      p.completionBonus = 10
      break // Only the first eligible finisher gets the completion bonus
    }
  }

  // 3. Compute final total score
  for (const [pIdStr, pData] of Object.entries(updatedProgress)) {
    if (!isRoomPlayerKey(pIdStr) || !pData || typeof pData !== 'object') continue
    if (pData.isDisqualified || pData.isAbandoned) {
      pData.score = 0
      pData.finalTotalScore = 0
      pData.basePoints = 0
      pData.bonusPoints = 0
      pData.trophiesAwarded = 0
      continue
    }
    // Unified score: basePoints + bonusPoints
    const basePts = typeof pData.basePoints === 'number' ? pData.basePoints : (typeof pData.correctCount === 'number' ? pData.correctCount : 0)
    const bonusPts = typeof pData.bonusPoints === 'number' ? pData.bonusPoints : 0
    pData.score = basePts + bonusPts
    pData.finalTotalScore = basePts + bonusPts + (pData.speedBonusCount || 0) + (pData.accuracyBonus || 0) + (pData.completionBonus || 0)
  }

  // 4. Winner = first of the shared room ranking (same finishers and order as applyRoomTrophies):
  //    room points, then the global leaderboard, then the id. finishTime no longer breaks ties.
  const ranked = rankRoomPlayers(updatedProgress, totalQuestions, leaderboard)

  const winnerId = ranked.length > 0 ? ranked[0].id : null

  // 5. Award trophies strictly to qualified finishers in Top 4 positions: 1st (+4), 2nd (+3), 3rd (+2), 4th (+1), 5th+ (0)
  const TROPHY_REWARDS = [4, 3, 2, 1]
  for (let i = 0; i < Math.min(4, ranked.length); i++) {
    const pIdStr = String(ranked[i].id)
    if (updatedProgress[pIdStr]) {
      updatedProgress[pIdStr].trophiesAwarded = TROPHY_REWARDS[i]
    }
  }

  // Ensure all disqualified or abandoned players have 0 trophies and 0 score
  for (const [pIdStr, pData] of Object.entries(updatedProgress)) {
    if (!isRoomPlayerKey(pIdStr) || !pData || typeof pData !== 'object') continue
    if (pData.isDisqualified || pData.isAbandoned || pData.status === 'abandoned') {
      pData.trophiesAwarded = 0
      pData.score = 0
      pData.finalTotalScore = 0
      pData.basePoints = 0
      pData.bonusPoints = 0
    }
  }

  return { updatedProgress, winnerId }
}

const finalizeRoomScores = calculateResults

/**
 * Writes each finisher's place and rewards into playersProgress (no database). Used inside a
 * playersProgress write, so what is saved is exactly what applyRoomTrophies gives.
 */
function markRoomRanks(room: any, progress: Record<string, any>, leaderboard: Map<number, RoomLeaderboardRow>) {
  if (isWhoAmIRoom(room)) return [];
  // Fewer than 10 real questions (challengeIds): places only, no cup and no bonus.
  const ranked = rankRoomPlayers(progress, roomQuestionCount(room), leaderboard, undefined, roomRewardQuestionCount(room));
  for (const player of ranked) {
    const pKey = String(player.id);
    if (!progress[pKey]) continue;
    progress[pKey].rank = player.rank;
    progress[pKey].earnedTrophies = player.earnedTrophies;
    progress[pKey].cupNeedsAccuracy = player.cupNeedsAccuracy;
    progress[pKey].rankBonus = player.rankBonus;
    progress[pKey].balanceBonus = player.balanceBonus;
    progress[pKey].isEligibleForBonus = player.isEligibleForBonus;
    progress[pKey].finalTotalPoints = (player.score || 0) + player.rankBonus;
  }
  return ranked;
}

/**
 * Claims the room's rewards in the database, once: a versioned playersProgress write sets
 * __rewardsGiven. Two requests finishing the same room (or a room finished twice) -> only the
 * request whose write wins gives the rewards. The flag is also set on `progress`, so the caller's
 * later playersProgress write keeps it.
 */
async function claimRoomRewards(room: any, progress: Record<string, any>): Promise<boolean> {
  if (progress?.__rewardsGiven) return false
  let claimed = false
  const saved = await updatePlayersProgress(String(room.id), (current) => {
    claimed = false // a retried attempt starts again
    if (current.__rewardsGiven) return false
    current.__rewardsGiven = true
    claimed = true
  })
  progress.__rewardsGiven = true
  return claimed && !!saved
}

/**
 * Gives the room rewards once (shared rules: api/_lib/roomRanking.ts).
 *   - +1 cup to every finisher with the top room score, when the room has 10+ questions, 2+
 *     players finished and the top score is above 0 (ties at the top all get one).
 *   - 6+ finishers: +30 / +20 / +10 points for the shown places 1 / 2 / 3 (not for a score of 0).
 *   - Same condition: every finisher's speed + first finish + mastery bonuses (balanceBonus), in
 *     the same write as the place bonus.
 * Saves rank, earnedTrophies, rankBonus, balanceBonus, isEligibleForBonus in playersProgress so every screen
 * shows exactly what was given. "من أنا؟" rooms get nothing here.
 */
async function applyRoomTrophies(
  _tx: any,
  room: any,
  progress: Record<string, any>,
  leaderboard?: Map<number, RoomLeaderboardRow>
) {
  if (room && (room.rewardsDistributed || room.isRewardsApplied)) return;
  if (isWhoAmIRoom(room)) return;
  if (room) room.rewardsDistributed = true;

  // Places are written in every case (a request that loses the claim still saves the same places).
  const board = leaderboard || await loadRoomLeaderboard(progress);
  const ranked = markRoomRanks(room, progress, board);
  if (!room?.id || !(await claimRoomRewards(room, progress))) return;
  const failed: { id: number; cups: number; points: number }[] = [];

  for (const player of ranked) {
    const targetId = player.id;
    const earnedTrophy = player.earnedTrophies;
    const bonusPoints = player.rankBonus + player.balanceBonus;

    if (earnedTrophy <= 0 && bonusPoints <= 0) continue;
    const result = await grantRoomReward(targetId, earnedTrophy, bonusPoints);
    if (result === 'failed') failed.push({ id: targetId, cups: earnedTrophy, points: bonusPoints });
  }

  // The claim (__rewardsGiven) is kept: removing it could give the players who did get their
  // reward a second one. A reward that still failed is recorded in the room for a manual fix.
  if (failed.length > 0) {
    console.error(`[applyRoomTrophies] room ${room.id}: rewards not given after retries:`, JSON.stringify(failed));
    progress.__rewardsFailed = failed;
    await updatePlayersProgress(String(room.id), (current) => { current.__rewardsFailed = failed }).catch(() => null);
  }
}

/** Tries a player's room reward this many times (database / network error). */
export const ROOM_REWARD_ATTEMPTS = 3;

/**
 * Adds a room reward to a player: 'ok', 'no-row' (deleted player: nothing to give) or 'failed'
 * (every attempt hit a database error). Errors returned by Supabase are checked, not only thrown ones.
 */
async function grantRoomReward(targetId: number, cups: number, points: number): Promise<'ok' | 'no-row' | 'failed'> {
  for (let attempt = 1; attempt <= ROOM_REWARD_ATTEMPTS; attempt++) {
    try {
      const { data: p, error: readError } = await supabaseAdmin
        .from('players')
        .select('cups, points')
        .eq('id', targetId)
        .maybeSingle();
      if (readError) throw readError;
      if (!p) return 'no-row';

      const updateData: any = {};
      if (cups > 0) updateData.cups = (p.cups || 0) + cups;
      if (points > 0) updateData.points = (p.points || 0) + points;
      if (cups > 0 || points > 0) {
        const nowIso = new Date().toISOString();
        updateData.updatedAt = nowIso;
        updateData.scoreUpdatedAt = nowIso;
      }
      let { error: writeError } = await supabaseAdmin.from('players').update(updateData).eq('id', targetId);
      if (writeError && 'scoreUpdatedAt' in updateData) {
        const msg = `${writeError.message || ''} ${writeError.details || ''}`;
        if (writeError.code === '42703' || writeError.code === 'PGRST204' || msg.includes('scoreUpdatedAt')) {
          const { scoreUpdatedAt: _omit, ...fallbackPatch } = updateData;
          ({ error: writeError } = await supabaseAdmin.from('players').update(fallbackPatch).eq('id', targetId));
        }
      }
      if (writeError) throw writeError;
      return 'ok';
    } catch (e: any) {
      console.error(`[applyRoomTrophies] reward for player ${targetId}, attempt ${attempt} failed:`, e?.message || e);
      if (attempt < ROOM_REWARD_ATTEMPTS) await new Promise((r) => setTimeout(r, 100 * attempt));
    }
  }
  return 'failed';
}

function evaluateQuestionScores(
  playersProgress: Record<string, any>,
  currentAnswers: Record<string, { playerId: number; name: string; isCorrect: boolean; timestamp: number; pointsEarned?: number; basePoints?: number; bonusPoints?: number; score?: number }>,
  firstCorrectUserId?: number | null
) {
  // 1. Filter only correct answers and sort by timestamp ascending (fastest first)
  const correctSubmissions = Object.values(currentAnswers)
    .filter(ans => ans && (ans as any).isCorrect === true && typeof (ans as any).playerId === 'number')
    .sort((a, b) => (Number((a as any).serverTime ?? a.timestamp) || 0) - (Number((b as any).serverTime ?? b.timestamp) || 0))

  // The speed bonus is strictly awarded ONLY to the single first player who answered correctly
  const effectiveFirstCorrectUserId = firstCorrectUserId ?? (correctSubmissions.length > 0 ? correctSubmissions[0].playerId : null)

  const updatedProgress: Record<string, any> = { ...playersProgress }

  for (const [pIdStr, pData] of Object.entries(updatedProgress)) {
    if (!isRoomPlayerKey(pIdStr) || !pData || typeof pData !== 'object') continue
    const numId = parseInt(pIdStr)
    const ans = currentAnswers[pIdStr]

    if (typeof pData.score !== 'number') pData.score = 0
    if (typeof pData.correctCount !== 'number') pData.correctCount = 0
    if (typeof pData.speedBonusCount !== 'number') pData.speedBonusCount = 0
    if (typeof pData.basePoints !== 'number') pData.basePoints = 0
    if (typeof pData.bonusPoints !== 'number') pData.bonusPoints = 0
    if (!Array.isArray(pData.roundHistory)) pData.roundHistory = []
    pData.answersCount = (pData.answersCount || 0) + 1

    let roundPoints = 0
    let earnedSpeedBonus = false

    // Points are the ones submit-answer saved (judged or capped by the server): base + bonus.
    // pointsEarned is not read on its own any more.
    const qBasePoints = ans && typeof ans.basePoints === 'number' ? ans.basePoints : (ans?.isCorrect ? 1 : 0)
    const qBonusPoints = ans && typeof ans.bonusPoints === 'number' ? ans.bonusPoints : 0
    if (ans && (ans.isCorrect || qBasePoints + qBonusPoints > 0)) {
      roundPoints = qBasePoints + qBonusPoints
      if (ans.isCorrect) {
        pData.correctCount += 1
      }
      pData.basePoints += qBasePoints
      pData.bonusPoints += qBonusPoints

      // Speed bonus: إحصائية للسرعة مع الحفاظ على النقاط كنقطة واحدة (+1)
      if (effectiveFirstCorrectUserId !== null && numId === effectiveFirstCorrectUserId) {
        earnedSpeedBonus = true
        pData.speedBonusCount += 1
      }
    }

    // The room score is always base + bonus (the live score set while answering is replaced here).
    pData.score = (pData.basePoints || 0) + (pData.bonusPoints || 0)
    pData.lastRoundPoints = roundPoints
    pData.lastRoundBonus = earnedSpeedBonus
    pData.roundHistory.push({
      roundPoints,
      earnedSpeedBonus,
      isCorrect: ans ? Boolean(ans.isCorrect) : false,
      basePoints: ans ? ans.basePoints : 0,
      bonusPoints: ans ? ans.bonusPoints : 0,
      timestamp: ans ? ans.timestamp : null
    })
  }

  return updatedProgress
}

async function advanceRoomToNextQuestionTx(_tx: any, room: any, currentAnswers: Record<string, any>) {
  const curQ = room.currentQuestionIndex || 0
  const nextIndex = curQ + 1
  const isFinished = nextIndex >= room.questionCount
  // Read before the write: the mutator below cannot wait for the database.
  const leaderboard = isFinished ? await loadRoomLeaderboard(room.playersProgress) : undefined

  let advanced = false
  let winnerId: any = null
  // A player entering or leaving at the same moment is kept, and an answer that read the room before
  // this write cannot be saved over it. Only from the question it read: two requests advancing at
  // once move the room one question, not two.
  const saved = await updatePlayersProgress(String(room.id), (progress, fresh) => {
    advanced = false
    winnerId = fresh.winnerId
    if (fresh.status !== 'PLAYING' || (fresh.currentQuestionIndex || 0) !== curQ) return false
    const now = Date.now()

    // Requirement 3: Default Wrong Answer for all registered participants without an answer
    // (including disconnected/offline players) so their records remain synchronized.
    const completeAnswers: Record<string, any> = { ...currentAnswers, ...((fresh.currentAnswers as any) || {}) }
    for (const [pIdStr, pData] of roomPlayerEntries(progress)) {
      if (!completeAnswers[pIdStr]) {
        completeAnswers[pIdStr] = {
          playerId: parseInt(pIdStr),
          name: (pData as any)?.name || 'متسابق',
          isCorrect: false,
          timestamp: now,
          questionIndex: curQ,
          isDefaulted: true
        }
      }
      // Update playerCurrentQuestionIndex so when they reconnect, they resume on the new question
      if (pData) {
        (pData as any).playerCurrentQuestionIndex = nextIndex
      }
    }

    Object.assign(progress, evaluateQuestionScores(progress, completeAnswers, completeAnswers._firstCorrectUserId))

    if (isFinished) {
      for (const [pIdStr, ans] of Object.entries(completeAnswers)) {
        if (isRoomPlayerKey(pIdStr) && progress[pIdStr]) {
          // Server clock (when the server saved the answer), never the app's timestamp
          progress[pIdStr].finishTime = Number(ans?.serverTime) || now
          progress[pIdStr].progress = 100
        }
      }
      const finalized = finalizeRoomScores(fresh, progress, leaderboard)
      Object.assign(progress, finalized.updatedProgress)
      winnerId = finalized.winnerId
      // Saved with this write: the results screen reads the places from here.
      markRoomRanks(fresh, progress, leaderboard || new Map())
    }
    advanced = true
  }, () => ({
    currentQuestionIndex: nextIndex,
    questionStartTime: Date.now(),
    currentAnswers: {}, // Clear answers for new question
    status: isFinished ? 'completed' : 'PLAYING',
    winnerId
  }), ROOM_WRITE_TRIES)
  if (!advanced || !saved) return room // another request already moved the room on

  if (isFinished) await applyRoomTrophies(null, saved.room, saved.progress, leaderboard)
  const { data: updatedRoom } = await supabaseAdmin.from('rooms').select('*').eq('id', room.id).maybeSingle()

  // Broadcast question_advanced to all players in the room immediately
  try {
    supabaseAdmin.channel(`room_sync_${room.id}`).send({
      type: 'broadcast',
      event: 'question_advanced',
      payload: {
        roomId: room.id,
        currentQuestionIndex: nextIndex,
        isFinished,
        winnerId,
        questionStartTime: Date.now(),
        room: roomForMessage(updatedRoom || room)
      }
    }).catch(e => console.warn('[AdvanceQuestion] Broadcast error:', e))
  } catch (_) {}

  if (isFinished) {
    try {
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'room_completed',
        payload: { roomId: room.id, status: 'completed' }
      }).catch(() => {});
    } catch (_) {}
  }

  return updatedRoom || room
}

async function advanceRoomToNextQuestion(room: any, currentAnswers: Record<string, any>) {
  const updatedRoom = await advanceRoomToNextQuestionTx(null, room, currentAnswers)
  return await getFullRoom(updatedRoom.id)
}

const isRevealHostCaller = (room: any, callerId: number | null): boolean => {
  if (callerId === null) return false
  if (String(callerId) === String(room?.player1Id)) return true
  const hostProg = ((room?.playersProgress as any) || {})[String(room?.player1Id)]
  const hostUnavailable = Boolean(
    hostProg && (hostProg.hasLeft || hostProg.isResigned || hostProg.isAbandoned || hostProg.status === 'abandoned' || hostProg.isOnline === false)
  )
  if (!hostUnavailable) return false
  const onlineNonHost = roomPlayerEntries(room?.playersProgress)
    .filter(([id, p]) => id !== String(room?.player1Id) && isActiveRoomPlayer(p) && p.isOnline !== false)
  return onlineNonHost.length > 0 && onlineNonHost[0][0] === String(callerId)
}

/**
 * Phase 1 -> Phase 2 (SYNC round reveal): scores the finished question ONCE, builds
 * correctSummary + player results, stores __roundState = { phase: 'REVEAL', ... },
 * keeps status = 'PLAYING' and currentQuestionIndex unchanged, and broadcasts round_reveal.
 */
async function enterRevealPhaseTx(room: any, currentAnswersHint?: Record<string, any>) {
  if (!room?.id || !usesRoundReveal(room)) return room
  const questions = await loadRoomQuestions(room)
  let entered = false
  let nextAnswers: Record<string, any> | null = null
  let savedCurQ = room.currentQuestionIndex || 0

  const saved = await updatePlayersProgress(String(room.id), (progress, fresh) => {
    entered = false
    nextAnswers = null
    if (fresh.status !== 'PLAYING' || !usesRoundReveal(fresh) || isRevealPhaseActive(fresh)) {
      return false
    }
    const curQ = fresh.currentQuestionIndex || 0
    savedCurQ = curQ
    const now = Date.now()
    const baseAnswers = (fresh.currentAnswers && Object.keys(fresh.currentAnswers).length > 0)
      ? fresh.currentAnswers
      : (currentAnswersHint || {})
    const completeAnswers: Record<string, any> = { ...baseAnswers }
    for (const [pIdStr, pData] of roomPlayerEntries(progress)) {
      const existing = completeAnswers[pIdStr]
      if (!existing || (existing.questionIndex !== undefined && existing.questionIndex !== curQ)) {
        completeAnswers[pIdStr] = {
          playerId: parseInt(pIdStr, 10),
          name: (pData as any)?.name || 'متسابق',
          isCorrect: false,
          timestamp: now,
          questionIndex: curQ,
          isDefaulted: true,
        }
      }
    }

    const firstCorrectId = (baseAnswers as any)?._firstCorrectUserId || (completeAnswers as any)?._firstCorrectUserId || null
    const scoredProgress = evaluateQuestionScores(progress, completeAnswers, firstCorrectId)
    Object.assign(progress, scoredProgress)

    const question = questions[curQ] || null
    const correctSummary = extractCorrectSummary(question, fresh)
    const results = buildRevealResults(progress, completeAnswers)

    progress.__roundState = {
      phase: 'REVEAL',
      questionIndex: curQ,
      revealStartedAt: now,
      revealEndsAt: now + REVEAL_DURATION_MS,
      readyIds: [],
      correctSummary,
      results,
    }
    nextAnswers = completeAnswers
    entered = true
  }, () => ({ currentAnswers: nextAnswers }))

  if (entered && saved) {
    try {
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'round_reveal',
        payload: {
          roomId: room.id,
          questionIndex: savedCurQ,
          roundState: saved.progress.__roundState,
          currentAnswers: nextAnswers,
          playersProgress: saved.progress,
        },
      }).catch(e => console.warn('[EnterReveal] Broadcast error:', e))
    } catch (_) {}
    return saved.room
  }
  return saved?.room || room
}

/**
 * Phase 2 -> Next question or 'completed': advances currentQuestionIndex (or finishes the room)
 * WITHOUT re-running evaluateQuestionScores (scoring already happened upon entering REVEAL).
 */
async function advanceFromRevealTx(room: any) {
  if (!room?.id || !isRevealPhaseActive(room)) return room
  const initialCurQ = room.currentQuestionIndex || 0
  const initialNextIndex = initialCurQ + 1
  const totalQ = roomTotalQuestions(room)
  const mayFinish = initialNextIndex >= totalQ
  const leaderboard = mayFinish ? await loadRoomLeaderboard(room.playersProgress) : undefined

  let advanced = false
  let finishedNow = false
  let nextIndex = initialNextIndex
  let winner: any = null

  const saved = await updatePlayersProgress(String(room.id), (progress, fresh) => {
    advanced = false
    finishedNow = false
    winner = null
    if (fresh.status !== 'PLAYING' || !isRevealPhaseActive(fresh)) return false
    const curQ = fresh.currentQuestionIndex || 0
    if (curQ !== initialCurQ) return false

    const rs = getRoundState(fresh)
    nextIndex = curQ + 1
    finishedNow = nextIndex >= roomTotalQuestions(fresh)
    const now = Date.now()
    const freshAnswers = (fresh.currentAnswers as any) || {}

    for (const [pIdStr, pData] of roomPlayerEntries(progress)) {
      if (!pData) continue
      pData.playerCurrentQuestionIndex = nextIndex
      if (finishedNow && isActiveRoomPlayer(pData)) {
        pData.finishTime = Number(freshAnswers[pIdStr]?.serverTime) || Number(rs?.revealStartedAt) || now
        pData.progress = 100
      }
    }

    if (finishedNow) {
      delete progress.__roundState
      const finalized = finalizeRoomScores(fresh, progress, leaderboard)
      Object.assign(progress, finalized.updatedProgress)
      winner = finalized.winnerId
      markRoomRanks(fresh, progress, leaderboard || new Map())
    } else {
      progress.__roundState = { phase: 'QUESTION', questionIndex: nextIndex }
    }
    advanced = true
  }, (fresh) => ({
    currentQuestionIndex: nextIndex,
    currentAnswers: {},
    status: finishedNow ? 'completed' : 'PLAYING',
    ...(finishedNow ? { winnerId: winner } : { questionStartTime: Date.now() }),
    ...(finishedNow ? {} : { winnerId: fresh.winnerId }),
  }))

  if (!advanced || !saved) return saved?.room || room

  if (finishedNow) {
    await applyRoomTrophies(null, saved.room, saved.progress, leaderboard)
  }

  try {
    const fullAfter = finishedNow ? null : await getFullRoom(room.id)
    supabaseAdmin.channel(`room_sync_${room.id}`).send({
      type: 'broadcast',
      event: 'question_advanced',
      payload: {
        roomId: room.id,
        currentQuestionIndex: nextIndex,
        isFinished: finishedNow,
        winnerId: winner,
        questionStartTime: Date.now(),
        room: roomForMessage(fullAfter || saved.room),
      },
    }).catch(e => console.warn('[AdvanceFromReveal] Broadcast error:', e))
  } catch (_) {}

  if (finishedNow) {
    try {
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'room_completed',
        payload: { roomId: room.id, status: 'completed' },
      }).catch(() => {})
    } catch (_) {}
  }

  return saved.room
}

async function handlePoll(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId } = req.query
  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    if (!room) return res.status(404).json({ error: 'Room not found' })

    const viewer = playerId ? await findPlayer(playerId) : null
    const viewerId = viewer?.id ?? null

    if (room.status === 'CANCELLED') {
      const fullRoom = await getFullRoom(room.id, viewerId)
      return res.status(200).json(fullRoom)
    }

    // In SYNC mode: Check if REVEAL expired / all online ready, OR question timer expired / all online answered
    if (room.status === 'PLAYING' && (room as any).transitionMode !== 'ASYNC') {
      const curQ = room.currentQuestionIndex || 0
      const useReveal = usesRoundReveal(room)
      const roundState = getRoundState(room)

      if (useReveal && roundState?.phase === 'REVEAL') {
        if (isRevealExpired(roundState) || areAllOnlineRevealPlayersReady(room)) {
          try {
            const { data: freshRoom } = await supabaseAdmin.from('rooms').select('*').eq('id', room.id).maybeSingle()
            if (freshRoom && freshRoom.status === 'PLAYING' && isRevealPhaseActive(freshRoom) && (freshRoom.currentQuestionIndex || 0) === curQ) {
              await advanceFromRevealTx(freshRoom)
            }
          } catch (err) {
            console.error('Error advancing from reveal in poll:', err)
          }
        }
      } else {
        // Same rule as advance-question: the question's time (+ slack), and a player who froze it and
        // has not answered is waited for until their extra time is over.
        const isTimerExpired = room.timePerQuestion > 0 && room.questionStartTime && roomQuestionTimeIsOver(room)

        // Per player, not a count: currentAnswers also holds '_firstCorrectUserId', which used to be
        // counted as an answer (2 players, the first correct answer => "everyone answered").
        // Everyone answered, or the only ones missing are away and ABSENT_WAIT_MS has passed.
        const allActiveAnswered = haveAllActivePlayersAnswered(room) || absentWaitIsOver(room)

        if (isTimerExpired || allActiveAnswered) {
          try {
            const { data: freshRoom } = await supabaseAdmin.from('rooms').select('*').eq('id', room.id).maybeSingle()
            if (freshRoom && freshRoom.status === 'PLAYING' && freshRoom.currentQuestionIndex === curQ) {
              if (usesRoundReveal(freshRoom) && !isRevealPhaseActive(freshRoom)) {
                await enterRevealPhaseTx(freshRoom, (freshRoom.currentAnswers as any) || {})
              } else if (!usesRoundReveal(freshRoom)) {
                await advanceRoomToNextQuestionTx(null, freshRoom, (freshRoom.currentAnswers as any) || {})
              }
            }
          } catch (err) {
            console.error('Error auto-advancing in poll:', err)
          }
        }
      }
    }

    const fullRoom = await getFullRoom(roomId as string, viewerId)
    return res.status(200).json(fullRoom)
  } catch (err: any) {
    return res.status(500).json({ error: err.message })
  }
}

async function handleStart(req: VercelRequest, res: VercelResponse) {
  const { roomId } = req.body
  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    if (room && room.status === 'WAITING' && await readHideAudioChallenge() &&
      includesAudio(room.gameMode, null, await loadRoomQuestions(room))) {
      return res.status(403).json(AUDIO_HIDDEN)
    }
    // Everyone who is in the room at the moment it starts plays: a player entering then is not lost.
    const started = await updatePlayersProgress(roomId as string, (progress, fresh) => {
      // An ASYNC race already running is not started again: that would clear the answers given so far.
      if (fresh.status === 'PLAYING' && fresh.transitionMode === 'ASYNC') return false
      if ((fresh.transitionMode || 'SYNC') !== 'ASYNC' && !isWhoAmIRoom(fresh)) {
        progress.__roundState = { phase: 'QUESTION', questionIndex: 0 }
      }
    }, () => ({
      status: 'PLAYING',
      currentQuestionIndex: 0,
      questionStartTime: Date.now(),
      currentAnswers: {},
    }), ROOM_WRITE_TRIES)
    if (room && !started) return res.status(503).json({ message: ROOM_BUSY })
    const fullRoom = await getFullRoom(roomId as string)
    return res.status(200).json(fullRoom)
  } catch (err: any) {
    return res.status(500).json({ error: err.message })
  }
}

/**
 * One answer of a player to one room question.
 *   - New format (body.answer): the server judges it (api/_lib/answerJudge.ts); isCorrect / points /
 *     score sent by the app are ignored.
 *   - Legacy format (no answer: the current app, old APKs): isCorrect accepted with limits (1 point
 *     for a choice question; surah points capped by the question's surahs); pointsEarned, basePoints,
 *     bonusPoints and score are never trusted as sent. Stored with legacy: true.
 *   - One answer per (player, question): a second one changes nothing (200, the room as it is).
 *   - Times come from the server clock (timestamp / serverTime / finishTime); the app's timestamp is
 *     kept as clientTimestamp only.
 *   - SYNC: only the room's current question, and not after its time (isQuestionTimeUp + slack):
 *     409 STALE_QUESTION (reason TIME_UP when late). ASYNC: questionIndex below the room's count and
 *     never behind the player's next question: 409 OUT_OF_ORDER. (Forward only, not "equal": audio
 *     questions send no answer, so the player's next question may be further on.)
 *   - Answers and playersProgress are saved in one versioned write (__v): concurrent requests never
 *     erase each other.
 */
async function handleSubmitAnswer(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, questionIndex, timestamp } = req.body
  if (!roomId || !playerId || questionIndex === undefined) {
    return res.status(400).json({ message: 'Missing fields' })
  }

  try {
    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ message: 'Player not found' })
    const pIdStr = String(player.id)

    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    if (!room || room.status !== 'PLAYING') {
      const fullRoom = await getFullRoom(roomId as string)
      return res.status(200).json(fullRoom)
    }

    const isAsync = (room as any).transitionMode === 'ASYNC'
    const refuse = async (code: string, reason?: string) => {
      const fullRoom = await getFullRoom(roomId as string)
      return res.status(409).json({ accepted: false, code, ...(reason ? { reason } : {}), room: fullRoom })
    }

    const qIndex = Number(questionIndex)
    const total = roomTotalQuestions(room)
    if (!Number.isInteger(qIndex) || qIndex < 0 || (total > 0 && qIndex >= total)) {
      return refuse(isAsync ? 'BAD_QUESTION' : 'STALE_QUESTION', 'BAD_QUESTION')
    }

    const questions = await loadRoomQuestions(room)
    const question = questions[qIndex] || null
    const sentId = req.body?.questionId
    if (sentId !== undefined && sentId !== null && question && question.id !== undefined && String(question.id) !== String(sentId)) {
      return refuse('STALE_QUESTION', 'QUESTION_MISMATCH')
    }

    const judged = scoreAnswer(question, room, req.body)
    // Audio hidden while this room is playing: the answer is kept with no points, never refused,
    // so the room goes on to its next question.
    const scored = isAudioType(question?.type) && await readHideAudioChallenge()
      ? { ...judged, isCorrect: false, pointsEarned: 0, basePoints: 0, bonusPoints: 0, discoveredBonusSurahs: [] }
      : judged
    const formatLine = answerFormatLogLine(scored.format, scored.kind) // once every 50 answers
    if (formatLine) console.info(formatLine)
    const away = req.body?.awayFlag === true
    // For the founder's review only; it is written beside the rest and never fails the answer.
    const keep = (late: boolean) => keepAnswer(req.body, { roomId: String(room.id), questionIndex: qIndex, playerId: player.id, wasCorrect: scored.wasCorrect, points: scored.pointsEarned, away, late })
    let kept: Promise<void> | null = null
    const clientTs = Number(timestamp)
    const makeRecord = (now: number) => ({
      playerId: player.id,
      name: player.name,
      isCorrect: scored.isCorrect,
      timestamp: now,
      serverTime: now,
      ...(Number.isFinite(clientTs) && clientTs > 0 ? { clientTimestamp: clientTs } : {}),
      questionIndex: qIndex,
      pointsEarned: scored.pointsEarned,
      basePoints: scored.basePoints,
      bonusPoints: scored.bonusPoints,
      format: scored.format,
      ...(scored.format === 'legacy' ? { legacy: true } : {}),
      ...(scored.discoveredBonusSurahs && scored.discoveredBonusSurahs.length > 0 ? { discoveredBonusSurahs: scored.discoveredBonusSurahs } : {}),
      ...(away ? { away: true, wasCorrect: scored.wasCorrect } : {}),
    })

    if (isAsync) {
      // The leaderboard (tie order) is read before the write when this answer can end the room.
      const before = ((room.playersProgress as any) || {})[pIdStr] || {}
      const mayFinish = qIndex + 1 >= total || Boolean(before.finishTime)
      const leaderboard = mayFinish ? await loadRoomLeaderboard({ ...((room.playersProgress as any) || {}), [pIdStr]: {} }) : undefined

      let outcome = 'ok' as 'ok' | 'duplicate' | 'order' | 'ended' | 'outside' // set inside the write
      let nextAnswers: any = null
      let finishedNow = false
      let winner: any = null
      const saved = await updatePlayersProgress(room.id, (progress, fresh) => {
        outcome = 'ok'
        nextAnswers = null
        finishedNow = false
        winner = null
        if (fresh.status !== 'PLAYING') { outcome = 'ended'; return false }
        if (!isInRoom(fresh, progress, pIdStr)) { outcome = 'outside'; return false }
        const answers = JSON.parse(JSON.stringify(fresh.currentAnswers || {}))
        const qKey = String(qIndex)
        if (answers[qKey] && answers[qKey][pIdStr]) { outcome = 'duplicate'; return false }

        if (!progress[pIdStr]) {
          progress[pIdStr] = { name: player.name, score: 0, correctCount: 0, speedBonusCount: 0, basePoints: 0, bonusPoints: 0 }
        }
        const pData = progress[pIdStr]
        if (qIndex < (Number(pData.playerCurrentQuestionIndex) || 0)) { outcome = 'order'; return false }

        const now = Date.now()
        answers[qKey] = answers[qKey] || {}
        answers[qKey][pIdStr] = makeRecord(now)

        pData.basePoints = (pData.basePoints || 0) + scored.basePoints
        pData.bonusPoints = (pData.bonusPoints || 0) + scored.bonusPoints
        if (scored.isCorrect) {
          pData.correctCount = (pData.correctCount || 0) + 1
          // Speed bonus: the first right answer to reach the server for this question
          if (!answers[qKey]._firstCorrectUserId) {
            answers[qKey]._firstCorrectUserId = player.id
            pData.speedBonusCount = (pData.speedBonusCount || 0) + 1
          }
        }
        pData.score = (pData.basePoints || 0) + (pData.bonusPoints || 0)
        pData.answersCount = (pData.answersCount || 0) + 1
        pData.progress = Math.round(((qIndex + 1) / (Number(fresh.questionCount) || total || 1)) * 100)
        pData.playerCurrentQuestionIndex = qIndex + 1
        pData.lastSeen = now
        pData.isOnline = true
        if (qIndex + 1 >= (Number(fresh.questionCount) || total)) {
          pData.finishTime = pData.finishTime || now
          pData.progress = 100
        }
        nextAnswers = answers

        const players = roomPlayerEntries(progress)
        const allFinished = players.length > 0 &&
          players.every(([, p]: [string, any]) => p.finishTime || p.isAbandoned || p.status === 'abandoned' || p.isResigned)
        const { updatedProgress, winnerId } = finalizeRoomScores(fresh, progress, leaderboard)
        Object.assign(progress, updatedProgress)
        if (allFinished) {
          finishedNow = true
          winner = winnerId
          // Saved with this write: the results screen reads the places from here.
          markRoomRanks(fresh, progress, leaderboard || new Map())
        }
      }, (fresh) => ({
        currentAnswers: nextAnswers,
        status: finishedNow ? 'FINISHED' : 'PLAYING',
        winnerId: finishedNow ? winner : fresh.winnerId,
      }))

      if (!saved) return res.status(503).json({ message: 'Room busy, try again' })
      if (outcome === 'outside') return res.status(403).json(NOT_IN_ROOM)
      if (outcome === 'order') return refuse('OUT_OF_ORDER')
      if (outcome === 'ok') kept = keep(false)
      if (outcome === 'ok' && finishedNow) {
        await applyRoomTrophies(null, saved.room, saved.progress, leaderboard)
      }
    } else {
      // SYNC MODE
      let outcome = 'ok' as 'ok' | 'duplicate' | 'stale' | 'timeup' | 'in_reveal' | 'ended' | 'outside' // set inside the write
      let nextAnswers: any = null
      const saved = await updatePlayersProgress(room.id, (progress, fresh) => {
        outcome = 'ok'
        nextAnswers = null
        if (fresh.status !== 'PLAYING') { outcome = 'ended'; return false }
        if (!isInRoom(fresh, progress, pIdStr)) { outcome = 'outside'; return false }
        if (isRevealPhaseActive(fresh)) { outcome = 'in_reveal'; return false }
        if (qIndex !== (fresh.currentQuestionIndex ?? 0)) { outcome = 'stale'; return false }
        const now = Date.now()
        // A player who froze this question (recorded by use-powerup) has FREEZE_EXTRA_MS more.
        if (Number(fresh.timePerQuestion) > 0 && isQuestionTimeUp(fresh, now, playerFreezeExtraMs(fresh, pIdStr, qIndex))) { outcome = 'timeup'; return false }
        const answers = JSON.parse(JSON.stringify(fresh.currentAnswers || {}))
        if (answers[pIdStr]) { outcome = 'duplicate'; return false }

        answers[pIdStr] = makeRecord(now)
        // Speed bonus (given when the question is scored): the first right answer to reach the server
        if (scored.isCorrect && !answers._firstCorrectUserId) answers._firstCorrectUserId = player.id

        if (!progress[pIdStr]) progress[pIdStr] = { name: player.name, score: 0, basePoints: 0, bonusPoints: 0 }
        const p = progress[pIdStr]
        // Shown during the question; the question's points are added for good when it is scored.
        p.score = (p.basePoints || 0) + (p.bonusPoints || 0) + scored.pointsEarned
        p.isOnline = true
        p.lastSeen = now
        nextAnswers = answers
      }, () => ({ currentAnswers: nextAnswers }))

      if (!saved) return res.status(503).json({ message: 'Room busy, try again' })
      if (outcome === 'outside') return res.status(403).json(NOT_IN_ROOM)
      if ((outcome === 'in_reveal' || outcome === 'timeup') && qIndex === (saved.room.currentQuestionIndex ?? 0) && saved.progress[pIdStr]) await keep(true)
      // A late answer is refused explicitly so the app re-syncs to the room's real question.
      if (outcome === 'in_reveal') return refuse('STALE_QUESTION', 'IN_REVEAL')
      if (outcome === 'stale') return refuse('STALE_QUESTION')
      if (outcome === 'timeup') return refuse('STALE_QUESTION', 'TIME_UP')

      if (outcome === 'ok') {
        kept = keep(false)
        const currentAnswers = nextAnswers
        const playersProgress = saved.progress
        const hideVerdicts = usesRoundReveal(saved.room)
        // Broadcast player_answered so all players in the room update answers immediately.
        // When REVEAL mode is active, never broadcast opponents' isCorrect / pointsEarned during QUESTION.
        try {
          supabaseAdmin.channel(`room_sync_${room.id}`).send({
            type: 'broadcast',
            event: 'player_answered',
            payload: hideVerdicts
              ? {
                  roomId: room.id,
                  playerId: player.id,
                  pIdStr,
                  questionIndex: qIndex,
                  currentAnswers: maskCurrentAnswersForQuestion(currentAnswers),
                }
              : {
                  roomId: room.id,
                  playerId: player.id,
                  pIdStr,
                  questionIndex: qIndex,
                  isCorrect: scored.isCorrect,
                  pointsEarned: scored.pointsEarned,
                  basePoints: scored.basePoints,
                  bonusPoints: scored.bonusPoints,
                  score: playersProgress[pIdStr]?.score,
                  currentAnswers,
                  playersProgress
                }
          }).catch(e => console.warn('[SubmitAnswer] Broadcast error:', e))
        } catch (_) {}

        // Check if all active online players have now answered the current question
        const validAnswers = Object.entries(currentAnswers).filter(([k, a]: [string, any]) => {
          if (!isRoomPlayerKey(k)) return false
          return a && (a.questionIndex === undefined || a.questionIndex === qIndex)
        })
        const activePlayers = roomPlayerEntries(playersProgress).filter(([, p]: [string, any]) => {
          return !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned'
        })
        const allActiveAnswered = activePlayers.length > 0 && validAnswers.length >= activePlayers.length

        if (allActiveAnswered) {
          const updatedSnapshot = { ...saved.room, currentAnswers, playersProgress }
          if (usesRoundReveal(updatedSnapshot)) {
            await enterRevealPhaseTx(updatedSnapshot, currentAnswers)
          } else {
            // Legacy rooms without __roundState: advance immediately as before
            await advanceRoomToNextQuestionTx(null, updatedSnapshot, currentAnswers)
          }
        }
      }
    }

    const [fullRoom] = await Promise.all([getFullRoom(roomId as string, player.id), kept])
    return res.status(200).json(fullRoom)
  } catch (error: any) {
    console.error('Error in handleSubmitAnswer:', error)
    return res.status(500).json({ message: 'Failed to submit answer', error: error.message })
  }
}

async function handleAdvanceQuestion(req: VercelRequest, res: VercelResponse) {
  const { roomId, questionIndex, playerId } = req.body
  if (!roomId || questionIndex === undefined) {
    return res.status(400).json({ message: 'Missing fields' })
  }

  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    const caller = playerId ? await findPlayer(playerId) : null
    if (!room || room.status !== 'PLAYING') {
      const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
      return res.status(200).json(fullRoom)
    }

    // Validate caller is a participant of this room
    if (caller) {
      const participants = Array.isArray(room.participants) ? room.participants : []
      // rooms has no participants column: players are the keys of playersProgress (and player2Id).
      const progressKeys = Object.keys((room.playersProgress as any) || {}).filter(isRoomPlayerKey)
      const isParticipant = (caller.id === room.player1Id) || String(caller.id) === String(room.player2Id) ||
        progressKeys.includes(String(caller.id)) || participants.some((p: any) =>
        String(p.id) === String(caller.id) ||
        p.name === caller.name ||
        (p.username && caller.username && p.username.toLowerCase() === caller.username.toLowerCase())
      )

      if (!isParticipant) {
        console.warn(`Non-participant player ${playerId} attempted to advance question`)
        const fullRoom = await getFullRoom(roomId as string, caller.id)
        return res.status(200).json(fullRoom)
      }
    }

    // Guard against race conditions / double advancement:
    if (Number(questionIndex) !== room.currentQuestionIndex) {
      const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
      return res.status(200).json(fullRoom)
    }

    // ASYNC: every player moves alone (submit-answer), the room itself has no current question to move.
    // Moving it cleared everyone's answers and sent every player back, with their counts kept: the
    // same questions were then answered and counted a second time (39 right out of 30).
    if ((room as any).transitionMode === 'ASYNC') {
      const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
      return res.status(200).json(fullRoom)
    }

    const roundState = getRoundState(room)
    if (usesRoundReveal(room) && roundState?.phase === 'REVEAL') {
      const hostCanAdvance = isRevealHostCaller(room, caller?.id ?? null)
      if (!isRevealExpired(roundState) && !areAllOnlineRevealPlayersReady(room) && !hostCanAdvance) {
        const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
        return res.status(409).json({ accepted: false, code: 'TOO_EARLY', room: fullRoom })
      }
      await advanceFromRevealTx(room)
      const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
      return res.status(200).json(fullRoom)
    }

    // SYNC: any player may ask, but only once everyone answered or the question's time is over
    // (server clock). Nobody is skipped earlier because they look offline. A present player who froze
    // the question and has not answered is waited for until their extra time is over (max FREEZE_EXTRA_MS).
    if ((room as any).transitionMode !== 'ASYNC' && !roomQuestionTimeIsOver(room) && !haveAllActivePlayersAnswered(room) && !absentWaitIsOver(room)) {
      const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
      return res.status(409).json({ accepted: false, code: 'TOO_EARLY', room: fullRoom })
    }

    const currentAnswers = (room.currentAnswers as any) || {}
    if (usesRoundReveal(room)) {
      await enterRevealPhaseTx(room, currentAnswers)
    } else {
      await advanceRoomToNextQuestionTx(null, room, currentAnswers)
    }

    const fullRoom = await getFullRoom(roomId as string, caller?.id ?? null)
    return res.status(200).json(fullRoom)
  } catch (error: any) {
    console.error('Error in handleAdvanceQuestion:', error)
    return res.status(500).json({ message: 'Failed to advance question', error: error.message })
  }
}

async function handleRevealReady(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, questionIndex, forceAdvance } = req.body || {}
  if (!roomId || !playerId) {
    return res.status(400).json({ message: 'Missing fields' })
  }

  try {
    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ message: 'Player not found' })
    const pIdStr = String(player.id)

    let outcome = 'ok' as 'ok' | 'not_found' | 'not_playing' | 'not_reveal' | 'stale' | 'forbidden'
    let shouldAdvance = false
    let readyAdded = false
    let broadcastRoundState: any = null
    let broadcastCurQ = 0

    const saved = await updatePlayersProgress(String(roomId), (progress, fresh) => {
      outcome = 'ok'
      shouldAdvance = false
      readyAdded = false
      broadcastRoundState = null
      broadcastCurQ = fresh.currentQuestionIndex || 0

      if (fresh.status !== 'PLAYING') { outcome = 'not_playing'; return false }
      if (!isRevealPhaseActive(fresh)) { outcome = 'not_reveal'; return false }
      if (questionIndex !== undefined && Number(questionIndex) !== broadcastCurQ) {
        outcome = 'stale'
        return false
      }

      const rs = progress.__roundState
      const now = Date.now()
      const isHostCaller = isRevealHostCaller(fresh, player.id)

      if (forceAdvance === true) {
        if (!isHostCaller) { outcome = 'forbidden'; return false }
        shouldAdvance = true
        return false
      }

      const readySet = new Set<string>((Array.isArray(rs.readyIds) ? rs.readyIds : []).map(String))
      if (!readySet.has(pIdStr)) {
        readySet.add(pIdStr)
        rs.readyIds = Array.from(readySet)
        readyAdded = true
      }
      if (progress[pIdStr] && typeof progress[pIdStr] === 'object') {
        progress[pIdStr].isOnline = true
        progress[pIdStr].lastSeen = now
      }
      broadcastRoundState = rs

      if (areAllOnlineRevealPlayersReady({ ...fresh, playersProgress: progress }) || isRevealExpired(rs, now)) {
        shouldAdvance = true
      } else if (!readyAdded) {
        return false
      }
    })

    if (!saved) {
      const { data: exists } = await supabaseAdmin.from('rooms').select('id').eq('id', String(roomId)).maybeSingle()
      if (!exists) return res.status(404).json({ message: 'Room not found' })
      return res.status(503).json({ message: 'Room busy, try again' })
    }
    if (outcome === 'forbidden') return res.status(403).json({ accepted: false, code: 'HOST_ONLY' })
    if (outcome === 'stale') {
      const fullRoom = await getFullRoom(String(roomId), player.id)
      return res.status(409).json({ accepted: false, code: 'STALE_QUESTION', room: fullRoom })
    }

    if (shouldAdvance) {
      await advanceFromRevealTx(saved.room)
    } else if (readyAdded && broadcastRoundState) {
      try {
        supabaseAdmin.channel(`room_sync_${roomId}`).send({
          type: 'broadcast',
          event: 'reveal_ready',
          payload: {
            roomId,
            questionIndex: broadcastCurQ,
            roundState: broadcastRoundState,
          },
        }).catch(() => {})
      } catch (_) {}
    }

    const fullRoom = await getFullRoom(String(roomId), player.id)
    return res.status(200).json(fullRoom)
  } catch (error: any) {
    console.error('Error in handleRevealReady:', error)
    return res.status(500).json({ message: 'Failed to update reveal ready state', error: error.message })
  }
}

async function handleEndRoom(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId } = req.body
  if (!roomId) {
    return res.status(400).json({ message: 'Missing roomId' })
  }

  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    if (!room) {
      return res.status(404).json({ message: 'Room not found' })
    }

    const caller = playerId ? await findPlayer(playerId) : null
    const callerId = caller?.id ?? null

    if (room.status === 'FINISHED' || (room.status as string) === 'completed') {
      const fullRoom = await getFullRoom(room.id, callerId)
      return res.status(200).json(fullRoom)
    }

    // Host / Participant validation
    if (caller && caller.id !== room.player1Id) {
      const totalQ = room.questionCount || 5
      const isAtLastQuestion = (room.currentQuestionIndex || 0) >= totalQ - 1
      const participants = Array.isArray(room.participants) ? room.participants : []
      const progressKeys = Object.keys((room.playersProgress as any) || {}).filter(isRoomPlayerKey)
      const isParticipant = progressKeys.includes(String(caller.id)) || participants.some((p: any) =>
        String(p.id) === String(caller.id) ||
        p.name === caller.name ||
        (p.username && caller.username && p.username.toLowerCase() === caller.username.toLowerCase())
      )

      if (!isAtLastQuestion && !isParticipant) {
        console.warn(`Non-participant player ${playerId} attempted to end room prematurely`)
        return res.status(403).json({ message: 'Only host can end the room' })
      }
    }

    // Round Reveal SYNC rooms: show REVEAL on the last question before finishing.
    if (room.status === 'PLAYING' && usesRoundReveal(room)) {
      const roundState = getRoundState(room)
      if (roundState?.phase !== 'REVEAL') {
        if (!roomQuestionTimeIsOver(room) && !haveAllActivePlayersAnswered(room) && !absentWaitIsOver(room)) {
          const fullRoom = await getFullRoom(room.id, callerId)
          return res.status(409).json({ accepted: false, code: 'TOO_EARLY', room: fullRoom })
        }
        await enterRevealPhaseTx(room, (room.currentAnswers as any) || {})
        const fullRoom = await getFullRoom(room.id, callerId)
        return res.status(200).json(fullRoom)
      }

      const hostCanAdvance = isRevealHostCaller(room, callerId)
      if (!isRevealExpired(roundState) && !areAllOnlineRevealPlayersReady(room) && !hostCanAdvance) {
        const fullRoom = await getFullRoom(room.id, callerId)
        return res.status(409).json({ accepted: false, code: 'TOO_EARLY', room: fullRoom })
      }
      await advanceFromRevealTx(room)
      const fullRoom = await getFullRoom(room.id, callerId)
      return res.status(200).json(fullRoom)
    }

    // SYNC: the room only ends once every non-withdrawn player answered or the question's time is
    // over (server clock), like advance-question.
    if (room.status === 'PLAYING' && (room as any).transitionMode !== 'ASYNC' && !roomQuestionTimeIsOver(room) && !haveAllActivePlayersAnswered(room)) {
      const fullRoom = await getFullRoom(room.id, callerId)
      return res.status(409).json({ accepted: false, code: 'TOO_EARLY', room: fullRoom })
    }

    const currentAnswers = (room.currentAnswers as any) || {}
    const playersProgress = (room.playersProgress as any) || {}
    const now = Date.now()

    // Ensure all players have an answer entry for the final question
    const completeAnswers: Record<string, any> = { ...currentAnswers }
    for (const [pIdStr, pData] of Object.entries(playersProgress)) {
      if (!isRoomPlayerKey(pIdStr)) continue
      if (!completeAnswers[pIdStr]) {
        completeAnswers[pIdStr] = {
          playerId: parseInt(pIdStr),
          name: (pData as any)?.name || 'متسابق',
          isCorrect: false,
          timestamp: now,
          questionIndex: room.currentQuestionIndex || 0,
          isDefaulted: true
        }
      }
    }

    const firstCorrectId = (room.currentAnswers as any)?._firstCorrectUserId || (completeAnswers as any)?._firstCorrectUserId
    const updatedProgress = evaluateQuestionScores(playersProgress, completeAnswers, firstCorrectId)

    for (const [pIdStr, ans] of Object.entries(completeAnswers)) {
      if (!isRoomPlayerKey(pIdStr)) continue
      if (updatedProgress[pIdStr]) {
        // Server clock (when the server saved the answer), never the app's timestamp
        updatedProgress[pIdStr].finishTime = Number(ans?.serverTime) || now
        updatedProgress[pIdStr].progress = 100
      }
    }

    const leaderboard = await loadRoomLeaderboard(updatedProgress)
    const finalized = finalizeRoomScores(room, updatedProgress, leaderboard)
    const finalProgress = finalized.updatedProgress
    const winnerId = finalized.winnerId

    await applyRoomTrophies(null, room, finalProgress, leaderboard)
    finalProgress.__v = randomUUID() // a late answer that read the room before cannot overwrite the results
    await supabaseAdmin.from('rooms').update({
      playersProgress: finalProgress,
      status: 'completed',
      winnerId
    }).eq('id', room.id)

    // Broadcast room_completed so all players navigate to results
    try {
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'room_completed',
        payload: { roomId: room.id, status: 'completed' }
      }).catch(() => {});
    } catch (_) {}

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json(fullRoom)
  } catch (error: any) {
    console.error('Error in handleEndRoom:', error)
    return res.status(500).json({ message: 'Failed to end room', error: error.message })
  }
}

async function handleSubmitProgress(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, progress, isFinished, score } = req.body
  if (!roomId || !playerId || progress === undefined) return res.status(400).json({ message: 'Missing fields' })

  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', roomId as string).maybeSingle()
    if (!room || room.status === 'FINISHED') return res.status(404).json({ message: 'Room not found or finished' })

    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ message: 'Player not found' })

    // Safe read-modify-write: never erases other keys written meanwhile (__rematch, answers...).
    let finishedNow = false
    let winner: any = null
    // Read before the write: the mutator below cannot wait for the database.
    const leaderboard = isFinished
      ? await loadRoomLeaderboard({ ...((room.playersProgress as any) || {}), [String(player.id)]: {} })
      : undefined
    // The score sent by the app is not trusted: it may only add the room's audio questions (whose
    // verses the app checks) to the points the server judged, up to their verses.
    const sentScore = typeof score === 'number' && Number.isFinite(score) ? Math.floor(score) : null
    const audioCap = sentScore !== null ? roomAudioCap(await loadRoomQuestions(room), room) : 0
    let inRoom = true
    const saved = await updatePlayersProgress(room.id, (playersProgress, fresh) => {
      inRoom = isInRoom(fresh, playersProgress, player.id)
      if (!inRoom) return false
      if (!playersProgress[player.id]) playersProgress[player.id] = { name: player.name }
      playersProgress[player.id].progress = progress
      if (sentScore !== null) {
        const judged = judgedLiveScore(fresh, playersProgress[player.id], String(player.id))
        playersProgress[player.id].score = audioCap > 0 ? Math.max(0, Math.min(sentScore, judged + audioCap)) : judged
      }
      finishedNow = false
      winner = null
      if (isFinished) {
        playersProgress[player.id].finishTime = playersProgress[player.id].finishTime || Date.now()
        playersProgress[player.id].progress = 100
        playersProgress[player.id].answersCount = fresh.questionCount || 5
        // A room another request already finished is not finished (and rewarded) a second time.
        finishedNow = fresh.status !== 'FINISHED' && roomPlayerEntries(playersProgress)
          .every(([_, p]: [string, any]) => p && (p.finishTime || p.isAbandoned || p.status === 'abandoned' || p.isResigned))
        const { updatedProgress, winnerId } = calculateResults(fresh, playersProgress, leaderboard)
        Object.assign(playersProgress, updatedProgress)
        winner = winnerId
        // Saved with this write: the results screen reads the places from here.
        if (finishedNow && leaderboard) markRoomRanks(fresh, playersProgress, leaderboard)
      }
    }, () => ({
      ...(finishedNow ? { status: 'FINISHED' } : {}),
      ...(winner ? { winnerId: winner } : {})
    }))
    if (!inRoom) return res.status(403).json(NOT_IN_ROOM)
    if (saved && finishedNow) {
      await applyRoomTrophies(null, saved.room, saved.progress, leaderboard)
    }

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json(fullRoom)
  } catch (error: any) {
    return res.status(500).json({ message: 'Failed', error: error.message })
  }
}

async function handleListChallenges(req: VercelRequest, res: VercelResponse) {
  const { type } = req.query
  if ((!type || isAudioType(type)) && await readHideAudioChallenge()) return res.status(200).json([])
  try {
    let query = supabaseAdmin.from('challenges').select('id, keyword, category, level, type, options, correctText, verses');
    if (type === 'COMPLETION') query = query.eq('type', 'COMPLETION');
    else if (type === 'SURAH') query = query.eq('type', 'SURAH');
    else if (type === 'STANDARD' || !type) query = query.in('type', ['STANDARD', 'AUDIO', '']);

    const { data: challenges, error } = await query.order('keyword', { ascending: true });
    if (error) {
      console.error('Error fetching challenges:', error);
      return res.status(500).json({ error: error.message });
    }
    return res.status(200).json(mapChallenges(challenges || []))
  } catch (err: any) {
    return res.status(500).json({ error: err.message })
  }
}

async function handleCheckActive(req: VercelRequest, res: VercelResponse) {
  const { playerId } = req.query
  if (!playerId) return res.status(400).json({ error: 'Player ID required' })

  try {
    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ error: 'Player not found' })

    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()

    // 1. Check if user is host or participant of an active WAITING room (< 10 mins old)
    const { data: waitingRooms } = await supabaseAdmin
      .from('rooms')
      .select('*')
      .eq('status', 'WAITING')
      .gte('createdAt', tenMinutesAgo)
      .order('createdAt', { ascending: false })
      .limit(10);

    const pIdStr = String(player.id);
    const activeWaitingRoom = (waitingRooms || []).find(r => {
      if (r.player1Id === player.id) return true;
      const participants = Array.isArray(r.participants) ? r.participants : [];
      return participants.some((p: any) =>
        String(p.id) === pIdStr ||
        p.name === player.name ||
        (p.username && player.username && p.username.toLowerCase() === player.username.toLowerCase())
      );
    });

    if (activeWaitingRoom) {
      const fullRoom = await getFullRoom(activeWaitingRoom.id);
      return res.status(200).json(fullRoom);
    }

    // 2. Check if user is participant or host of an ongoing PLAYING room (< 2 hours old)
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { data: rooms } = await supabaseAdmin
      .from('rooms')
      .select('*')
      .eq('status', 'PLAYING')
      .gte('createdAt', twoHoursAgo)
      .order('createdAt', { ascending: false })
      .limit(25);

    const activeRoom = (rooms || []).find(r => {
      const progress = (r.playersProgress as any) || {};
      const pData = progress[pIdStr];

      // إذا كان اللاعب قد انسحب (hasLeft أو isResigned) أو أنهى التحدي في هذه الغرفة، يتم استبعادها فوراً
      if (pData && (pData.hasLeft || pData.isResigned || pData.isAbandoned || pData.status === 'abandoned' || pData.finishTime)) {
        return false;
      }

      if (r.player1Id === player.id) {
        return true;
      }

      const participants = Array.isArray(r.participants) ? r.participants : [];
      const inParticipants = participants.some((p: any) =>
        String(p.id) === pIdStr ||
        p.name === player.name ||
        (p.username && player.username && p.username.toLowerCase() === player.username.toLowerCase())
      );
      if (inParticipants) {
        return true;
      }

      if (pData) {
        return !pData.finishTime && !pData.hasLeft && !pData.isResigned;
      }
      return false;
    });

    if (activeRoom) {
      const fullRoom = await getFullRoom(activeRoom.id);
      return res.status(200).json(fullRoom);
    }

    // 3. Fallback: check room_participants table for active rooms
    // Separate parameterized .eq() lookups instead of a string-built .or() containing the player name
    const participantRecords = await selectByAnyEq(
      supabaseAdmin,
      'room_participants',
      'room_id',
      [['user_id', player.id], ['name', player.name]],
      5,
      'room_id'
    );

    if (participantRecords && participantRecords.length > 0) {
      for (const rec of participantRecords) {
        if (!rec.room_id) continue;
        const { data: r } = await supabaseAdmin.from('rooms').select('*').eq('id', rec.room_id).maybeSingle();
        if (r && (r.status === 'PLAYING' || r.status === 'WAITING')) {
          const progress = (r.playersProgress as any) || {};
          const pData = progress[pIdStr];
          if (!pData || (!pData.hasLeft && !pData.isResigned && !pData.finishTime)) {
            const fullRoom = await getFullRoom(r.id);
            return res.status(200).json(fullRoom);
          }
        }
      }
    }

    return res.status(200).json(null);
  } catch (err: any) {
    return res.status(500).json({ error: err.message })
  }
}

async function handlePresence(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, isOnline } = req.body
  if (!roomId || !playerId) return res.status(400).json({ message: 'Missing roomId or playerId' })

  try {
    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ message: 'Player not found' })

    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', String(roomId)).maybeSingle()
    if (!room) return res.status(404).json({ message: 'Room not found' })

    const pIdStr = String(player.id)
    const onlineStatus = isOnline !== false
    let inRoom = true
    // Safe read-modify-write: never erases other keys written meanwhile (__rematch, answers...).
    await updatePlayersProgress(room.id, (playersProgress, fresh) => {
      inRoom = isInRoom(fresh, playersProgress, pIdStr)
      if (!inRoom) return false
      if (!playersProgress[pIdStr]) {
        playersProgress[pIdStr] = { name: player.name }
      }
      // awaySince (server clock): when the player became away; the absent-player wait counts from it.
      if (!onlineStatus && playersProgress[pIdStr].isOnline !== false) playersProgress[pIdStr].awaySince = Date.now()
      if (onlineStatus) delete playersProgress[pIdStr].awaySince
      playersProgress[pIdStr].isOnline = onlineStatus
      playersProgress[pIdStr].lastSeen = Date.now()
    })
    if (!inRoom) return res.status(403).json(NOT_IN_ROOM)

    // Note: Do NOT cancel WAITING rooms if the host goes offline!
    // Rooms are only cancelled when the host explicitly clicks "إلغاء الغرفة"
    // or when the 10-minute TTL expires while in WAITING status.
    // Temporary window blur / tab switches / app pauses do NOT advance or forfeit the round.
    // Progression is strictly governed by all active participants answering OR timer expiration.

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json(fullRoom)
  } catch (err: any) {
    console.error('Error in handlePresence:', err)
    return res.status(500).json({ message: 'Failed to update presence', error: err.message })
  }
}

async function handleCancelRoom(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId } = req.body
  if (!roomId || !playerId) return res.status(400).json({ message: 'Missing roomId or playerId' })

  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', String(roomId)).maybeSingle()
    // Idempotent: a room that no longer exists is already "cancelled".
    if (!room) return res.status(200).json({ success: true, alreadyGone: true })

    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ message: 'Player not found' })

    // Security check: Only the host can cancel the room
    if (player.id !== room.player1Id) {
      return res.status(403).json({ message: 'غير مصرح لك بإلغاء الغرفة. المضيف فقط يمكنه الإلغاء.' })
    }

    await supabaseAdmin.from('rooms').update({ status: 'CANCELLED' }).eq('id', room.id)

    // Clean up "Who am I" data of this room (was done from the browser before). Best effort.
    await Promise.allSettled([
      supabaseAdmin.from('who_am_i_submissions').delete().eq('room_id', String(room.id)),
      supabaseAdmin.from('who_am_i_answers').delete().eq('room_id', String(room.id)),
      supabaseAdmin.from('who_am_i_rounds').delete().eq('room_id', String(room.id)),
    ])

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json(fullRoom)
  } catch (err: any) {
    console.error('Error in handleCancelRoom:', err)
    return res.status(500).json({ message: 'Failed to cancel room', error: err.message })
  }
}

async function handleResign(req: VercelRequest, res: VercelResponse) {
  const { roomId, id, playerId, playerUsername, playerName } = req.body || {}
  const targetRoomId = String(roomId || id || '').trim()
  const targetPlayerId = playerId || playerUsername || playerName || req.headers['x-player-id']
  if (!targetRoomId || !targetPlayerId) {
    return res.status(400).json({ error: 'Room ID and Player ID required' })
  }

  try {
    const player = await findPlayer(targetPlayerId, playerName)
    if (!player) return res.status(404).json({ error: 'Player not found' })

    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', targetRoomId).maybeSingle()
    if (!room) return res.status(404).json({ error: 'Room not found' })

    // Decided on the copy that is written: a player entering, a kick or an answer at the same moment
    // is seen, and never erased.
    let patch: any = {}
    let advanceAfter = false
    let over = false
    const saved = await updatePlayersProgress(room.id, (playersProgress, fresh) => {
      patch = {}
      advanceAfter = false
      // If room is already over (FINISHED / completed / CANCELLED), change nothing: return current state
      over = fresh.status === 'FINISHED' || fresh.status === 'CANCELLED' || String(fresh.status).toLowerCase() === 'completed'
      if (over) return false
      const isHost = player.id === fresh.player1Id

      // -------------------------------------------------------------------------
      // 1. قبل بدء التحدي (status === 'WAITING'):
      // إذا انسحب المالك، يتم نقل القيادة (Host Migration) لأول متسابق متبقٍ
      // وتظل الغرفة في حالة WAITING لتستمر قاعة الانتظار بدون توقف.
      // إذا لم يتبق أي متسابق آخر في الغرفة، يتم إلغاؤها.
      // -------------------------------------------------------------------------
      if (fresh.status === 'WAITING') {
        const remainingGuestIds = Object.keys(playersProgress)
          .filter(isRoomPlayerKey)
          .map(gid => parseInt(gid))
          .filter(gid => !isNaN(gid) && gid !== player.id)

        if (isHost && remainingGuestIds.length === 0) {
          patch = { status: 'CANCELLED' }
          return
        }

        // حذف اللاعب المنسحب من مصفوفة التقدم والمشاركين
        delete playersProgress[String(player.id)]

        // إشعار المتواجدين بحدث خروج المتسابق (Socket/Realtime Event)
        const leaveNotification = {
          type: 'LEAVE',
          action: 'player_left',
          playerId: player.id,
          playerName: player.name,
          timestamp: Date.now()
        }
        playersProgress.__lastReaction = leaveNotification

        // الحفاظ على حالة الغرفة كـ WAITING حصراً وعدم إنهائها أبداً
        patch = { status: 'WAITING', lastReaction: leaveNotification }
        if (isHost) {
          // تدوير القيادة (Host Migration): نقل قيادة الغرفة إلى اللاعب التالي
          patch.player1Id = remainingGuestIds[0]
          patch.player2Id = remainingGuestIds.length > 1 ? remainingGuestIds[1] : null
        } else if (fresh.player2Id === player.id) {
          // إعادة ضبط player2Id إذا كان الضيف هو player2
          patch.player2Id = remainingGuestIds.length > 0 ? remainingGuestIds[0] : null
        }
        return
      }

      // -------------------------------------------------------------------------
      // 2. أثناء التحدي (status === 'PLAYING'):
      // إذا انسحب أي لاعب، يُحوّل إلى abandoned (منسحب) ولا يُنهى التحدي للبقية.
      // قانون الحرمان الصارم من الجوائز (Zero Reward Policy):
      // 0 كؤوس و 0 نقاط واستبعاد تام من الترتيب، ومنع ثغرة تجميع النقاط والهروب.
      // التحدي ينتهي فقط عندما ينهي اللاعبون المتبقون جميع الأسئلة.
      // -------------------------------------------------------------------------
      const abandonTime = Date.now()
      playersProgress[player.id] = {
        ...(playersProgress[player.id] || {}),
        name: player.name,
        isAbandoned: true,
        status: 'abandoned',
        isResigned: true,
        hasLeft: true,
        isOnline: false,
        isDisqualified: true,
        finishTime: abandonTime,
        score: 0,
        finalTotalScore: 0,
        basePoints: 0,
        speedBonusCount: 0,
        accuracyBonus: 0,
        completionBonus: 0,
        trophiesAwarded: 0
      }

      // إشعار المتواجدين بانسحاب اللاعب أثناء اللعب
      const abandonNotification = {
        type: 'ABANDON',
        action: 'player_abandoned',
        playerId: player.id,
        playerName: player.name,
        timestamp: abandonTime
      }
      playersProgress.__lastReaction = abandonNotification
      patch = { lastReaction: abandonNotification }

      // فحص اللاعبين النشطين المتبقين (الذين لم ينسحبوا)
      const remainingActivePlayers = roomPlayerEntries(playersProgress).filter(([id, p]: [string, any]) => {
        if (id === String(player.id)) return false
        const isPlayerAbandoned = Boolean(
          p?.isAbandoned ||
          p?.status === 'abandoned' ||
          p?.isResigned ||
          p?.hasLeft
        )
        return !isPlayerAbandoned
      })

      // التحدي ينتهي فقط إذا لم يتبق أي لاعب نشط
      if (remainingActivePlayers.length === 0) {
        patch.status = 'FINISHED'
        const finalized = calculateResults(fresh, playersProgress)
        Object.assign(playersProgress, finalized.updatedProgress)
        patch.winnerId = finalized.winnerId
        return
      }

      // لا ننهي التحدي للبقية أبداً ويستمر اللعب
      patch.status = 'PLAYING'

      // تدوير القيادة (Host Migration): إذا كان المنسحب هو المضيف، نقل القيادة لأول لاعب نشط متبقٍ
      if (isHost) {
        const firstActiveId = parseInt(remainingActivePlayers[0][0])
        if (!isNaN(firstActiveId)) patch.player1Id = firstActiveId
      }

      // في وضع التزامن SYNC: إذا كان باقي اللاعبين النشطين قد أجابوا بالفعل على السؤال الحالي،
      // ننتقل فوراً للسؤال التالي دون تركهم معلقين بانتظار المنسحب
      if (fresh.transitionMode !== 'ASYNC') {
        const curQ = fresh.currentQuestionIndex || 0
        const curAnswers: Record<string, any> = (fresh.currentAnswers as any) || {}
        advanceAfter = remainingActivePlayers.every(([id]) => {
          const a = curAnswers[id]
          return a && (a.questionIndex === undefined || a.questionIndex === curQ)
        })
      }
    }, () => patch, ROOM_WRITE_TRIES)
    if (!saved) return res.status(503).json({ error: ROOM_BUSY, message: ROOM_BUSY })

    if (!over) {
      // حذف السجل من جدول room_participants
      await supabaseAdmin.from('room_participants').delete().match({ room_id: room.id, user_id: player.id })
      await supabaseAdmin.from('room_participants').delete().match({ room_id: room.id, name: player.name })
    }

    if (advanceAfter) {
      const { data: freshRoom } = await supabaseAdmin.from('rooms').select('*').eq('id', room.id).maybeSingle()
      if (freshRoom && freshRoom.status === 'PLAYING') {
        await advanceRoomToNextQuestionTx(null, freshRoom, (saved.room.currentAnswers as any) || {})
      }
    }

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json(fullRoom)
  } catch (err: any) {
    console.error('Error in handleResign:', err)
    return res.status(500).json({ error: err.message })
  }
}

async function handleKickPlayer(req: VercelRequest, res: VercelResponse) {
  const { roomId, hostId, targetPlayerId, targetPlayerName } = req.body || {}
  const targetRoomId = String(roomId || '').trim()
  const targetHostId = hostId || req.headers['x-player-id'] || req.headers['x-player-username']

  if (!targetRoomId || !targetHostId || (!targetPlayerId && !targetPlayerName)) {
    return res.status(400).json({ error: 'Room ID, host ID, and target player ID required' })
  }

  try {
    // Load room first so we can verify host by player1Id directly
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', targetRoomId).maybeSingle()
    if (!room) return res.status(404).json({ error: 'Room not found' })

    // Resolve host player (supports numeric id, username, name, uniquePlayerId)
    const host = await findPlayer(targetHostId)
    if (!host) {
      console.warn('[Kick] Host not found for hostId:', targetHostId)
      return res.status(404).json({ error: 'Host not found' })
    }

    // Security check: Only room creator / host can kick players
    // Use loose string comparison to handle type mismatches (number vs string from JSON)
    if (String(host.id) !== String(room.player1Id)) {
      console.warn('[Kick] Host mismatch — host.id:', host.id, 'room.player1Id:', room.player1Id)
      return res.status(403).json({ error: 'فقط منشئ الغرفة يمتلك صلاحية طرد اللاعبين' })
    }

    // Resolve target player
    const targetPlayer = await findPlayer(targetPlayerId, targetPlayerName)
    if (!targetPlayer) {
      console.warn('[Kick] Target player not found — targetPlayerId:', targetPlayerId, 'targetPlayerName:', targetPlayerName)
      return res.status(404).json({ error: 'Target player not found' })
    }

    // Cannot kick the host
    if (String(targetPlayer.id) === String(room.player1Id)) {
      return res.status(400).json({ error: 'لا يمكن طرد منشئ الغرفة' })
    }

    const newIdentifiers: string[] = [
      String(targetPlayer.id),
      String(targetPlayer.name || '').trim().toLowerCase(),
      targetPlayer.username ? String(targetPlayer.username).trim().toLowerCase().replace(/^@+/, '') : null,
      targetPlayer.uniquePlayerId ? String(targetPlayer.uniquePlayerId).toUpperCase() : null
    ].filter(Boolean) as string[]
    const kickEventPayload = {
      type: 'KICK',
      action: 'player_kicked',
      event: 'player_kicked',
      roomId: room.id,
      playerId: targetPlayer.id,
      targetPlayerId: targetPlayer.id,
      playerName: targetPlayer.name,
      playerUsername: targetPlayer.username,
      timestamp: Date.now()
    }

    // The copy that is written is the one read here: a player leaving or entering at the same moment is kept.
    let stillHost = true
    let newPlayer2Id: any = null
    const saved = await updatePlayersProgress(room.id, (playersProgress, fresh) => {
      // The lead may have moved since the check above.
      stillHost = String(host.id) === String(fresh.player1Id)
      if (!stillHost) return false

      // 1. Remove kicked player from active progress entries
      delete playersProgress[String(targetPlayer.id)]
      if (targetPlayer.name) delete playersProgress[targetPlayer.name]

      // 2. Add all identifiers to __kicked ban-list so they can never rejoin
      const kickedList: string[] = Array.isArray(playersProgress.__kicked) ? playersProgress.__kicked : []
      playersProgress.__kicked = Array.from(new Set([...kickedList, ...newIdentifiers]))
      // An invite sent before the kick no longer opens the room.
      if (playersProgress.__invited) delete playersProgress.__invited[String(targetPlayer.id)]

      // 3. Reassign player2Id if the kicked player was occupying that slot
      newPlayer2Id = fresh.player2Id
      if (fresh.player2Id != null && String(fresh.player2Id) === String(targetPlayer.id)) {
        const remainingGuestIds = Object.keys(playersProgress)
          .filter(isRoomPlayerKey)
          .map(gid => parseInt(gid))
          .filter(gid => !isNaN(gid) && String(gid) !== String(fresh.player1Id))
        newPlayer2Id = remainingGuestIds.length > 0 ? remainingGuestIds[0] : null
      }
      playersProgress.__lastReaction = kickEventPayload
    }, () => ({ player2Id: newPlayer2Id, lastReaction: kickEventPayload }), ROOM_WRITE_TRIES)

    if (!stillHost) return res.status(403).json({ error: 'فقط منشئ الغرفة يمتلك صلاحية طرد اللاعبين' })
    if (!saved) {
      console.error('[Kick] Failed to update room')
      return res.status(503).json({ error: ROOM_BUSY, message: ROOM_BUSY })
    }

    // 5a. Clean up auxiliary tables — errors here are non-fatal
    await Promise.allSettled([
      supabaseAdmin.from('room_participants').delete().eq('room_id', room.id).eq('user_id', String(targetPlayer.id)),
      supabaseAdmin.from('room_participants').delete().eq('room_id', room.id).eq('player_id', String(targetPlayer.id)),
    ]).catch(e => console.warn('[Kick] Cleanup room_participants error:', e))

    // 5b. Invalidate any pending room-invite notifications for the kicked player
    try {
      const { error: nErr } = await supabaseAdmin
        .from('notifications')
        .delete()
        .eq('user_id', targetPlayer.id)
        .like('data', `%"roomId":"${room.id}"%`)
      if (nErr) console.warn('[Kick] Notification cleanup error:', nErr.message)
    } catch (e) {
      console.warn('[Kick] Notification cleanup catch:', e)
    }

    // 5c. Broadcast kick event over all relevant Realtime channels
    const broadcastKick = async () => {
      const channels = [
        `room_sync_${room.id}`,
        `room_sync_app_${room.id}`
      ]
      const targetIdent = (targetPlayer.username || targetPlayer.name || '').toLowerCase().replace(/^@+/, '')
      if (targetIdent) channels.push(`player-invites:${targetIdent}`)

      await Promise.allSettled(
        channels.map(ch =>
          supabaseAdmin.channel(ch).send({
            type: 'broadcast',
            event: 'player_kicked',
            payload: kickEventPayload
          })
        )
      )
    }
    broadcastKick().catch(e => console.warn('[Kick] Broadcast error:', e))

    const fullRoom = await getFullRoom(room.id)
    return res.status(200).json({ success: true, message: 'تم طرد اللاعب بنجاح', room: fullRoom })

  } catch (error: any) {
    console.error('[Kick] Unhandled error in handleKickPlayer:', error)
    return res.status(500).json({ error: 'فشل طرد اللاعب', message: error?.message || String(error) })
  }
}

/**
 * Room columns the host may change from the room settings screen (the payloads built in
 * AppContext). Anything else (status, player1Id, playersProgress, scores...) is refused.
 */
export const ROOM_SETTINGS_COLUMNS: ReadonlySet<string> = new Set([
  'name',
  'isPrivate',
  'password',
  'gameMode',
  'roomSettings',
  'room_settings',
  'surahFilters',
  'categoryFilter',
  'questionCount',
  'timePerQuestion',
  'transitionMode',
  'challengeIds',
  'selected_juz',
  'selected_surahs',
  'scopeMode',
])

/** Columns of the payload that are not allowed (empty = payload is fine). */
export function disallowedRoomSettingsColumns(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return ['(payload)']
  return Object.keys(payload).filter((k) => !ROOM_SETTINGS_COLUMNS.has(k))
}

async function handleUpdateRoomSettings(req: VercelRequest, res: VercelResponse) {
  const { roomId, updatePayload } = req.body || {}
  if (!roomId || !updatePayload) {
    return res.status(400).json({ error: 'Missing roomId or updatePayload' })
  }
  const notAllowed = disallowedRoomSettingsColumns(updatePayload)
  if (notAllowed.length > 0) {
    return res.status(400).json({ code: 'COLUMN_NOT_ALLOWED', columns: notAllowed })
  }
  if (includesAudio(updatePayload.gameMode, null, updatePayload.challengeIds) && await readHideAudioChallenge()) {
    return res.status(403).json(AUDIO_HIDDEN)
  }
  if (Array.isArray(updatePayload.challengeIds)) {
    const stored = storedOnly(updatePayload.challengeIds)
    if (stored.length < updatePayload.challengeIds.length) {
      if (stored.length === 0) return res.status(400).json({ message: NO_QUESTIONS, error: NO_QUESTIONS })
      updatePayload.challengeIds = stored
      updatePayload.questionCount = stored.length
    }
  }

  try {
    let { error: updateErr } = await supabaseAdmin
      .from('rooms')
      .update(updatePayload)
      .eq('id', roomId);

    if (updateErr && (updateErr.message.includes('selected_') || updateErr.message.includes('room_settings'))) {
      const safePayload = { ...updatePayload };
      delete safePayload.selected_juz;
      delete safePayload.selected_surahs;
      delete safePayload.scopeMode;
      delete safePayload.room_settings;
      delete safePayload.roomSettings;
      const retry = await supabaseAdmin.from('rooms').update(safePayload).eq('id', roomId);
      updateErr = retry.error;
    }

    if (updateErr) {
      console.error('Failed to update room settings in supabaseAdmin:', updateErr)
      return res.status(500).json({ error: updateErr.message })
    }

    const fullRoom = await getFullRoom(roomId)
    return res.status(200).json({ success: true, room: fullRoom })
  } catch (err: any) {
    console.error('Error in handleUpdateRoomSettings:', err)
    return res.status(500).json({ error: err?.message || String(err) })
  }
}

async function handleReaction(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, playerName, emoji, type, textLine1, textLine2 } = req.body || {}
  if (!roomId || (!emoji && !type)) {
    return res.status(400).json({ error: 'Missing roomId or reaction payload' })
  }

  try {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', String(roomId)).maybeSingle()
    if (!room) return res.status(404).json({ error: 'Room not found' })

    const reactionData = {
      senderId: String(playerId || ''),
      senderName: String(playerName || 'متسابق'),
      emoji: emoji ? String(emoji) : '',
      type: type ? String(type) : 'emoji',
      textLine1: textLine1 ? String(textLine1) : '',
      textLine2: textLine2 ? String(textLine2) : '',
      timestamp: Date.now()
    }

    // Safe read-modify-write: never erases other keys written meanwhile (__rematch, answers...).
    await updatePlayersProgress(room.id, (playersProgress) => {
      playersProgress.__lastReaction = reactionData
    })

    return res.status(200).json({ success: true, reaction: reactionData })
  } catch (err: any) {
    console.error('Reaction error:', err)
    return res.status(500).json({ error: err.message })
  }
}

// In-memory cache for Do Not Disturb cooldowns: `${senderId}_${receiverId}` => expiry timestamp
const dndCooldowns: Map<string, number> = new Map()

export function setDndCooldown(senderId: string | number, receiverId: string | number, durationSeconds: number = 300) {
  const cleanSender = String(senderId || '').trim().toLowerCase()
  const cleanReceiver = String(receiverId || '').trim().toLowerCase()
  if (!cleanSender || !cleanReceiver) return
  const key = `${cleanSender}_${cleanReceiver}`
  dndCooldowns.set(key, Date.now() + durationSeconds * 1000)
}

export function isDndActive(senderId: string | number, receiverId: string | number): { active: boolean; remainingSeconds: number } {
  const cleanSender = String(senderId || '').trim().toLowerCase()
  const cleanReceiver = String(receiverId || '').trim().toLowerCase()
  const key = `${cleanSender}_${cleanReceiver}`
  const expiry = dndCooldowns.get(key)
  if (!expiry) return { active: false, remainingSeconds: 0 }
  const diff = expiry - Date.now()
  if (diff <= 0) {
    dndCooldowns.delete(key)
    return { active: false, remainingSeconds: 0 }
  }
  return { active: true, remainingSeconds: Math.ceil(diff / 1000) }
}

async function handleDndCooldown(req: VercelRequest, res: VercelResponse) {
  const { senderId, receiverId, durationSeconds = 300 } = req.body || req.query || {}
  if (!senderId || !receiverId) {
    return res.status(400).json({ message: 'Missing senderId or receiverId' })
  }

  const senderPlayer = await findPlayer(senderId).catch(() => null)
  const receiverPlayer = await findPlayer(receiverId).catch(() => null)

  const senderKeys = [
    String(senderId),
    senderPlayer?.id ? String(senderPlayer.id) : null,
    senderPlayer?.username ? senderPlayer.username.toLowerCase().replace(/^@+/, '') : null,
    senderPlayer?.uniquePlayerId ? senderPlayer.uniquePlayerId.toUpperCase() : null
  ].filter(Boolean) as string[]

  const receiverKeys = [
    String(receiverId),
    receiverPlayer?.id ? String(receiverPlayer.id) : null,
    receiverPlayer?.username ? receiverPlayer.username.toLowerCase().replace(/^@+/, '') : null,
    receiverPlayer?.uniquePlayerId ? receiverPlayer.uniquePlayerId.toUpperCase() : null
  ].filter(Boolean) as string[]

  // Five minutes at most, whatever the request says.
  const expiry = Date.now() + Math.min(Math.max(Number(durationSeconds) || 300, 1), 300) * 1000
  for (const s of senderKeys) {
    for (const r of receiverKeys) {
      dndCooldowns.set(`${s.toLowerCase()}_${r.toLowerCase()}`, expiry)
    }
  }

  return res.status(200).json({ success: true, message: 'DND cooldown recorded' })
}

async function handleSendInviteAPI(req: VercelRequest, res: VercelResponse) {
  const { senderId, receiverId, friendId, targetId, roomId } = req.body || req.query || {}
  const targetReceiver = receiverId || friendId || targetId
  if (!senderId || !targetReceiver) {
    return res.status(400).json({ message: 'Missing senderId or receiverId' })
  }

  const senderPlayer = await findPlayer(senderId).catch(() => null)
  const receiverPlayer = await findPlayer(targetReceiver).catch(() => null)

  // A block either way: a plain refusal that does not say there is a block.
  if (senderPlayer?.id && receiverPlayer?.id && await isBlockedBetween(senderPlayer.id, receiverPlayer.id)) {
    return res.status(403).json({ message: BLOCK_MSG.cannotSend })
  }

  const senderKeys = [
    String(senderId),
    senderPlayer?.id ? String(senderPlayer.id) : null,
    senderPlayer?.username ? senderPlayer.username.toLowerCase().replace(/^@+/, '') : null,
    senderPlayer?.uniquePlayerId ? senderPlayer.uniquePlayerId.toUpperCase() : null
  ].filter(Boolean) as string[]

  const receiverKeys = [
    String(targetReceiver),
    receiverPlayer?.id ? String(receiverPlayer.id) : null,
    receiverPlayer?.username ? receiverPlayer.username.toLowerCase().replace(/^@+/, '') : null,
    receiverPlayer?.uniquePlayerId ? receiverPlayer.uniquePlayerId.toUpperCase() : null
  ].filter(Boolean) as string[]

  for (const s of senderKeys) {
    for (const r of receiverKeys) {
      const key = `${s.toLowerCase()}_${r.toLowerCase()}`
      const expiry = dndCooldowns.get(key)
      if (expiry) {
        const remaining = Math.ceil((expiry - Date.now()) / 1000)
        if (remaining > 0) {
          return res.status(429).json({
            message: 'اللاعب مفعّل لوضع عدم الإزعاج حالياً، لا يمكن إرسال دعوة له.',
            cooldownRemaining: remaining,
            doNotDisturb: true
          })
        } else {
          dndCooldowns.delete(key)
        }
      }
    }
  }

  // When inviting into a specific room, only the room creator is permitted to send invites.
  if (roomId && senderPlayer?.id) {
    try {
      const { data: room } = await supabaseAdmin.from('rooms').select('id, name, player1Id, playersProgress').eq('id', String(roomId)).maybeSingle()
      if (room && room.player1Id != null && String(room.player1Id) !== String(senderPlayer.id)) {
        return res.status(403).json({ message: 'منشئ الغرفة فقط يمكنه دعوة الأصدقاء قبل بدء التحدي.' })
      }
      if (room && receiverPlayer?.id && String(room.player1Id) === String(senderPlayer.id)) {
        // Build all identifiers for the invited (receiver) player
        const receiverIdentifiers = [
          String(receiverPlayer.id),
          String(receiverPlayer.name || '').trim().toLowerCase(),
          receiverPlayer.username ? String(receiverPlayer.username).trim().toLowerCase().replace(/^@+/, '') : null,
          receiverPlayer.uniquePlayerId ? String(receiverPlayer.uniquePlayerId).toUpperCase() : null
        ].filter(Boolean) as string[]

        // Only the host's own session opens the room: senderId is a claim anyone can make. Without
        // it (an app from before tokens) the invite still goes out: a friend of the host enters as a
        // friend, anyone else types the password.
        if (await provenPlayerId(req) === String(room.player1Id)) {
          await updatePlayersProgress(room.id, (progress) => {
            // Inviting a kicked player again pardons them.
            if (Array.isArray(progress.__kicked)) {
              progress.__kicked = progress.__kicked.filter((k: string) => !receiverIdentifiers.includes(k))
            }
            progress.__invited = { ...openInvites(progress), [String(receiverPlayer.id)]: Date.now() }
          })
          // In the friend's bell. Only when asked: an app from before this writes the row by itself.
          if (req.body?.notify === true) {
            const text = roomInviteText(senderPlayer.name || senderPlayer.username || 'صديق', room.name || 'غرفة التحدي')
            await notifyInApp(Number(receiverPlayer.id), text, null, null)
          }
        }
      }
    } catch (e) {
      // Non-fatal: the invite still goes out, and a friend of the host enters as a friend
      console.warn('[Invite] Could not record the invite:', e)
    }
  }

  return res.status(200).json({ success: true, message: 'Invite allowed' })
}

async function handleRematch(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, playerName } = req.body;
  if (!roomId) {
    return res.status(400).json({ message: 'Missing roomId' });
  }

  try {
    const { data: room, error: fetchErr } = await supabaseAdmin
      .from('rooms')
      .select('*')
      .eq('id', roomId as string)
      .maybeSingle();

    if (fetchErr || !room) {
      return res.status(404).json({ message: 'Room not found' });
    }

    let player = await findPlayer(playerId, playerName);
    if (!player && playerName) {
      const { data: newP } = await supabaseAdmin
        .from('players')
        .insert({ name: playerName, password: null })
        .select()
        .single();
      player = newP;
    }

    if (!player) {
      return res.status(400).json({ message: 'Player not found' });
    }

    const userInfo = {
      id: player.id,
      name: player.name,
      username: player.username || null,
      avatar: (player as any).avatar || null,
      avatarId: isValidAvatarId((player as any).avatarId) ? (player as any).avatarId : null,
      timestamp: Date.now()
    };

    const roomProgress = (room.playersProgress as any) || {};
    let nextRoomId = (room as any).nextRoomId || roomProgress.__rematch?.nextRoomId || null;
    let playAgainUsers: any[] = Array.isArray((room as any).playAgainUsers)
      ? (room as any).playAgainUsers
      : (Array.isArray(roomProgress.__rematch?.playAgainUsers) ? roomProgress.__rematch.playAgainUsers : []);

    // ─────────────────────────────────────────────────────────────────
    // CASE A: Next Room Already Exists (Join Next Room)
    // A play-again room that is gone (everyone left: CANCELLED, or EXPIRED / already played) is
    // replaced by a new one below instead of sending everyone to a dead room.
    // ─────────────────────────────────────────────────────────────────
    let deadNextRoomId: string | null = null;
    if (nextRoomId) {
      const { data: nextRow } = await supabaseAdmin.from('rooms').select('id, status').eq('id', nextRoomId).maybeSingle();
      if (!nextRow) {
        // Claimed but not inserted yet: the winner is creating it right now. Wait for it.
        return await joinWinnerRematchRoom(room.id, player, userInfo, res);
      }
      if (nextRow.status === 'WAITING') {
        return await joinExistingRematchRoom(nextRoomId, room, player, userInfo, res);
      }
      deadNextRoomId = String(nextRoomId);
      playAgainUsers = [];
    }

    // ─────────────────────────────────────────────────────────────────
    // CASE B: First Player Clicks — Create Brand New Rematch Room
    // ─────────────────────────────────────────────────────────────────
    // The new round has exactly the types and counts of the round that just finished (the host's
    // choice). The old code queried the challenges table by gameMode: for a mixed room ('MIXED')
    // there was no type filter at all, and with no match it fell back to any challenges, mostly
    // audio (STANDARD).
    const selectedIds = await buildRematchQuestions(room);
    if (includesAudio(room.gameMode, null, selectedIds) && await readHideAudioChallenge()) {
      return res.status(403).json({ success: false, ...AUDIO_HIDDEN });
    }
    if (selectedIds.length === 0) {
      return res.status(409).json({ success: false, message: 'تعذّر تجهيز أسئلة الجولة الجديدة، يرجى إنشاء غرفة جديدة' });
    }

    let code = '';
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let isUnique = false;
    while (!isUnique) {
      code = '';
      for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
      const { data: existing } = await supabaseAdmin
        .from('rooms')
        .select('id')
        .eq('code', code)
        .maybeSingle();
      if (!existing) isUnique = true;
    }

    const baseName = (room.name || 'غرفة التحدي').replace(/\s*\(جولة.*?\)/, '').trim();
    const originalHostId = rematchOriginalHostId(room);

    // Claim the finished room FIRST (atomic: the update only matches while nobody else has set
    // __rematch, or while it still points to the dead room we replace), with the new room's id
    // chosen here. Only the winner creates a room; everyone else joins it. (The old code created
    // a room per press and deleted the losers' rooms afterwards; when that delete failed (its
    // error was never checked, supabase-js does not throw) the losers' rooms stayed as orphans.)
    const newRoomId = randomUUID();
    playAgainUsers = [userInfo];
    const claimedProgress = {
      ...roomProgress,
      __rematch: { nextRoomId: newRoomId, playAgainUsers, originalHostId },
      __v: randomUUID() // writers that read before this claim must re-read (updatePlayersProgress)
    };
    let claim = supabaseAdmin.from('rooms').update({ playersProgress: claimedProgress }).eq('id', room.id);
    claim = deadNextRoomId
      ? claim.eq('playersProgress->__rematch->>nextRoomId', deadNextRoomId)
      : claim.is('playersProgress->__rematch', null);
    const { data: claimed } = await claim.select('id');
    if (!Array.isArray(claimed) || claimed.length === 0) {
      return await joinWinnerRematchRoom(room.id, player, userInfo, res);
    }

    const newRoomInsert: any = {
      id: newRoomId,
      code,
      name: `${baseName} (جولة جديدة)`,
      isPrivate: Boolean(room.isPrivate),
      password: room.password || null,
      player1Id: player.id,
      challengeIds: selectedIds,
      status: 'WAITING',
      surahFilters: room.surahFilters || [],
      categoryFilter: room.categoryFilter || "",
      questionCount: selectedIds.length,
      maxPlayers: 999,
      gameMode: room.gameMode || "STANDARD",
      transitionMode: room.transitionMode || "SYNC",
      timePerQuestion: Number(room.timePerQuestion || 0),
      playersProgress: {
        [String(player.id)]: {
          progress: 0,
          name: player.name,
          joinedAt: Date.now(),
          isOnline: true,
          status: 'joined'
        },
        ...((room.transitionMode || 'SYNC') !== 'ASYNC' && !isWhoAmIRoom(room)
          ? { __roundState: { phase: 'QUESTION', questionIndex: 0 } }
          : {}),
      }
    };

    const { data: newRoom, error: createError } = await supabaseAdmin
      .from('rooms')
      .insert(newRoomInsert)
      .select()
      .single();

    if (createError || !newRoom) {
      console.error('Failed to create rematch room:', createError);
      // Give the claim back (only if it is still ours) so the next press can try again.
      const { __rematch: _ours, ...withoutClaim } = claimedProgress as any;
      const restored = roomProgress.__rematch ? { ...withoutClaim, __rematch: roomProgress.__rematch } : withoutClaim;
      await supabaseAdmin.from('rooms').update({ playersProgress: restored })
        .eq('id', room.id).eq('playersProgress->__rematch->>nextRoomId', newRoomId);
      return res.status(500).json({ message: 'Failed to create rematch room', error: createError?.message });
    }

    try {
      supabaseAdmin.channel(`room_sync_${room.id}`).send({
        type: 'broadcast',
        event: 'rematch_created',
        payload: {
          roomId: room.id,
          nextRoomId: newRoom.id,
          playAgainUsers,
          creator: userInfo
        }
      }).catch(() => {});
    } catch (_) {}

    const fullNewRoom = await getFullRoom(newRoom.id);
    return res.status(200).json({
      success: true,
      isCreator: true,
      nextRoomId: newRoom.id,
      room: fullNewRoom,
      playAgainUsers
    });
  } catch (err: any) {
    console.error('Error in handleRematch:', err);
    return res.status(500).json({ message: 'Internal Server Error', error: err.message });
  }
}

/** A play-again room this old with nobody really in it is an orphan. */
export const ORPHAN_REMATCH_AGE_MS = 60_000

/**
 * Orphan play-again rooms among `waitingRooms`. Deliberately narrow, so no real room is touched:
 *  - a play-again room (named "... (جولة جديدة)"), still WAITING, older than ORPHAN_REMATCH_AGE_MS;
 *  - and nobody is really in it: no players, or every player listed in it is also a player of
 *    another WAITING / PLAYING room with MORE players (they went to the room everyone joined).
 *    Two one-player rooms of the same player are both kept (we cannot tell which one is real).
 * A host waiting alone in their own play-again room is NOT an orphan (they are in no other room).
 */
export async function findOrphanRematchRooms(waitingRooms: any[], now: number = Date.now()): Promise<Set<string>> {
  const candidates = (waitingRooms || []).filter((r: any) =>
    r && r.status === 'WAITING' &&
    /\(جولة جديدة\)\s*$/.test(String(r.name || '')) &&
    r.createdAt && now - new Date(r.createdAt).getTime() > ORPHAN_REMATCH_AGE_MS)
  const orphans = new Set<string>()
  if (candidates.length === 0) return orphans

  const activePlayers = (r: any) => roomPlayerEntries(r.playersProgress)
    .filter(([, p]: [string, any]) => !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned')
    .map(([id]) => id)

  const since = new Date(now - 30 * 60 * 1000).toISOString()
  const { data: active } = await supabaseAdmin
    .from('rooms')
    .select('id, status, playersProgress')
    .in('status', ['WAITING', 'PLAYING'])
    .gte('createdAt', since)
    .limit(500)
  for (const r of candidates) {
    const ids = activePlayers(r)
    const inBiggerRoom = (pid: string) => (active || []).some((o: any) => {
      if (String(o.id) === String(r.id)) return false
      const others = activePlayers(o)
      return others.includes(pid) && others.length > ids.length
    })
    if (ids.every(inBiggerRoom)) orphans.add(String(r.id))
  }
  return orphans
}

/**
 * Read-modify-write of rooms.playersProgress that never erases another writer's change (for example
 * __rematch, the play-again link): compare-and-set on playersProgress.__v (metadata), re-read and
 * re-apply on conflict. `mutate` changes the fresh copy (return false to write nothing) and may run
 * again: whatever it decides, it decides from that copy. `extra` adds other columns to the same
 * update. Returns the written progress (and the room as it was read), or null.
 */
export async function updatePlayersProgress(
  roomId: string,
  mutate: (progress: any, room: any) => void | false,
  extra?: (room: any, progress: any) => Record<string, any>,
  tries = 8
): Promise<{ room: any; progress: any } | null> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', String(roomId)).maybeSingle()
    if (!room) return null
    const current = (room.playersProgress as any) || {}
    const version = current.__v ?? null
    const next = JSON.parse(JSON.stringify(current))
    if (mutate(next, room) === false) return { room, progress: current }
    next.__v = randomUUID()
    let write = supabaseAdmin.from('rooms').update({ ...(extra ? extra(room, next) : {}), playersProgress: next }).eq('id', room.id)
    write = version === null ? write.is('playersProgress->__v', null) : write.eq('playersProgress->>__v', version)
    const { data: written } = await write.select('id')
    if (Array.isArray(written) && written.length > 0) return { room: { ...room, playersProgress: next }, progress: next }
    await new Promise((r) => setTimeout(r, 10 + Math.floor(Math.random() * 40)))
  }
  return null
}

/** Question type family: the types a room's question can be shown as. */
export function questionTypeFamily(q: any): string {
  const t = String(q?.type ?? '').toUpperCase()
  if (t === 'STANDARD' || t === 'AUDIO' || t === '') return 'AUDIO'
  return t
}

const NO_QUESTIONS = 'لا توجد أسئلة كافية في هذا الاختيار'

/** An audio question that an older app sends as a "surah name" one: it gave it the id 50000 + its own (dbId). */
const isBorrowedAudio = (q: any): boolean =>
  String(q?.type ?? '').toUpperCase() === 'SURAH' && q.dbId != null && Number(q.id) === 50000 + Number(q.dbId)

/**
 * Without the questions an app made up from the mushaf (their key is the verse), and without the audio
 * ones under "surah name": players are asked what the admins stored for each challenge alone. Versions
 * of the app from before this still send both.
 */
export const storedOnly = (questions: unknown): any[] =>
  (Array.isArray(questions) ? questions : []).filter((q) => !String((q as any)?.sourceKey ?? '').startsWith('ayah:') && !isBorrowedAudio(q))

const shuffled = <T,>(list: T[]): T[] => [...list].sort(() => Math.random() - 0.5)

/**
 * Questions for a "play again" round: the same types and the same count per type as the room's
 * previous round, never another type. Fresh questions of the same type come from the challenges
 * table where that is safe (audio; "complete the verse" / "surah name" only when the room has no
 * juz/surah scope, which the server cannot apply); the rest are the previous round's questions of
 * that type, reshuffled. Returns question objects (getFullRoom serves them as they are).
 */
export async function buildRematchQuestions(room: any): Promise<any[]> {
  // The previous round's questions (objects as the app built them, or ids of the challenges table).
  let previous: any[] = Array.isArray(room?.challengeIds) ? room.challengeIds : []
  if (previous.length > 0 && typeof previous[0] !== 'object') {
    const { data } = await supabaseAdmin.from('challenges').select('*').in('id', previous as any[])
    const byId = new Map((data || []).map((c: any) => [String(c.id), c]))
    previous = previous.map((id: any) => byId.get(String(id))).filter(Boolean)
  }
  previous = previous.filter((q: any) => q && typeof q === 'object')
  if (previous.length === 0) return []

  const filters: any = room?.surahFilters && typeof room.surahFilters === 'object' && !Array.isArray(room.surahFilters) ? room.surahFilters : {}
  const scopeActive = (Array.isArray(filters.selected_surahs) && filters.selected_surahs.length > 0) ||
    (Array.isArray(filters.selected_juz) && filters.selected_juz.length > 0 && filters.selected_juz.length < 30)
  const freshTypes: Record<string, string[]> = { AUDIO: ['STANDARD', 'AUDIO'] }
  if (!scopeActive) {
    freshTypes.COMPLETION = ['COMPLETION']
    freshTypes.SURAH = ['SURAH']
  }

  const groups = new Map<string, any[]>()
  for (const q of previous) {
    const family = questionTypeFamily(q)
    if (!groups.has(family)) groups.set(family, [])
    groups.get(family)!.push(q)
  }

  const usedIds = new Set(previous.map((q: any) => String(q.id)))
  const result: any[] = []
  for (const [family, list] of groups) {
    const count = list.length
    let fresh: any[] = []
    if (freshTypes[family]) {
      const { data } = await supabaseAdmin.from('challenges').select('*').in('type', freshTypes[family])
      const levels = roomLevels(room, family === 'AUDIO' ? 'audio' : family === 'SURAH' ? 'surahName' : 'ayahCompletion')
      fresh = shuffled((data || []).filter((c: any) => questionTypeFamily(c) === family && inLevels(c, levels) && !usedIds.has(String(c.id)) && (family !== 'COMPLETION' || (Array.isArray(c.options) && c.options.length > 1)))).slice(0, count)
    }
    fresh.forEach((c: any) => usedIds.add(String(c.id)))
    result.push(...fresh, ...shuffled(storedOnly(list)).slice(0, count - fresh.length))
  }
  return shuffled(result)
}

/** How long a player who lost the claim waits for the winner's room to appear. */
export const REMATCH_WAIT = { tries: 12, delayMs: 250 }

/**
 * Someone else claimed the finished room: join their play-again room, waiting briefly while it is
 * being created. Never creates a room.
 */
async function joinWinnerRematchRoom(oldRoomId: string, player: any, userInfo: any, res: VercelResponse) {
  for (let attempt = 0; attempt < REMATCH_WAIT.tries; attempt++) {
    const { data: oldRow } = await supabaseAdmin.from('rooms').select('*').eq('id', oldRoomId).maybeSingle()
    const winnerId = (oldRow?.playersProgress as any)?.__rematch?.nextRoomId
    if (winnerId) {
      const { data: winnerRoom } = await supabaseAdmin.from('rooms').select('id, status').eq('id', winnerId).maybeSingle()
      if (winnerRoom) {
        if (winnerRoom.status !== 'WAITING') {
          return res.status(409).json({ success: false, message: 'بدأت الجولة الجديدة بالفعل' })
        }
        return await joinExistingRematchRoom(winnerId, oldRow, player, userInfo, res)
      }
    }
    await new Promise((r) => setTimeout(r, REMATCH_WAIT.delayMs))
  }
  return res.status(409).json({ success: false, message: 'حاول مرة أخرى' })
}

async function joinExistingRematchRoom(
  targetNextRoomId: string,
  oldRoom: any,
  player: any,
  userInfo: any,
  res: VercelResponse
) {
  const { data: existingNextRoom } = await supabaseAdmin
    .from('rooms')
    .select('*')
    .eq('id', targetNextRoomId)
    .maybeSingle();

  if (!existingNextRoom || existingNextRoom.status === 'CANCELLED') {
    return res.status(404).json({ success: false, message: 'غرفة إعادة اللعب غير متاحة' });
  }

  const roomProgress = (oldRoom.playersProgress as any) || {};
  let playAgainUsers: any[] = Array.isArray((oldRoom as any).playAgainUsers)
    ? (oldRoom as any).playAgainUsers
    : (Array.isArray(roomProgress.__rematch?.playAgainUsers) ? roomProgress.__rematch.playAgainUsers : []);

  const alreadyInList = playAgainUsers.some(
    (u: any) => String(u.id) === String(player.id) || u.name === player.name
  );
  if (!alreadyInList) {
    playAgainUsers.push(userInfo);
    // Safe read-modify-write on the finished room: add this player to the list, keep the link.
    const saved = await updatePlayersProgress(oldRoom.id, (progress) => {
      const info = progress.__rematch || {}
      if (info.nextRoomId && String(info.nextRoomId) !== String(targetNextRoomId)) return false
      const list: any[] = Array.isArray(info.playAgainUsers) ? info.playAgainUsers : []
      if (list.some((u: any) => String(u.id) === String(player.id))) return false
      progress.__rematch = { ...info, nextRoomId: targetNextRoomId, playAgainUsers: [...list, userInfo], originalHostId: info.originalHostId ?? rematchOriginalHostId(oldRoom) }
    });
    if (saved?.progress?.__rematch?.playAgainUsers) playAgainUsers = saved.progress.__rematch.playAgainUsers;

    try {
      supabaseAdmin.channel(`room_sync_${oldRoom.id}`).send({
        type: 'broadcast',
        event: 'play_again_updated',
        payload: {
          roomId: oldRoom.id,
          nextRoomId: targetNextRoomId,
          playAgainUsers,
          player: userInfo
        }
      }).catch(() => {});
    } catch (_) {}
  }

  // Add the player with a compare-and-set on playersProgress.__v (a version stamp; metadata,
  // never a player): players joining at the same moment would otherwise each write the whole
  // playersProgress and drop one another. A write that lost the race matches no row: re-read, retry.
  let joinedNow = false;
  let inRoom = false;
  let current: any = existingNextRoom;
  for (let attempt = 0; attempt < ROOM_WRITE_TRIES; attempt++) {
    const prog = { ...((current?.playersProgress as any) || {}) };
    if (prog[player.id]) { inRoom = true; break; }
    const version = prog.__v ?? null;
    prog[player.id] = {
      progress: 0,
      name: player.name,
      joinedAt: Date.now(),
      status: 'joined',
      isOnline: true
    };
    prog.__v = randomUUID();
    let write = supabaseAdmin.from('rooms').update({
      playersProgress: prog,
      player2Id: current.player2Id || (current.player1Id !== player.id ? player.id : current.player2Id)
    }).eq('id', existingNextRoom.id);
    write = version === null ? write.is('playersProgress->__v', null) : write.eq('playersProgress->>__v', version);
    const { data: written } = await write.select('id');
    if (Array.isArray(written) && written.length > 0) {
      joinedNow = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 20 + Math.floor(Math.random() * 60)));
    const { data: reread } = await supabaseAdmin.from('rooms').select('*').eq('id', existingNextRoom.id).maybeSingle();
    current = reread || current;
  }
  if (!joinedNow && !inRoom) return res.status(409).json({ success: false, message: 'حاول مرة أخرى' });
  if (joinedNow) {
    try {
      supabaseAdmin.channel(`room_sync_${existingNextRoom.id}`).send({
        type: 'broadcast',
        event: 'player_joined',
        payload: {
          playerId: player.id,
          playerName: player.name,
          playerUsername: player.username || null,
          roomId: existingNextRoom.id
        }
      }).catch(() => {});
    } catch (_) {}
  }

  // The finished room's leader is back: they lead the play-again room again.
  await restoreRematchHost(existingNextRoom, player, rematchOriginalHostId(oldRoom));

  const fullNextRoom = await getFullRoom(existingNextRoom.id);
  return res.status(200).json({
    success: true,
    isCreator: false,
    nextRoomId: existingNextRoom.id,
    room: fullNextRoom,
    playAgainUsers
  });
}

async function handlePurchasePowerup(req: VercelRequest, res: VercelResponse) {
  const { playerId, playerName, playerUsername, powerupType, roomId } = req.body;

  if (!powerupType || (powerupType !== 'freeze' && powerupType !== 'fiftyFifty')) {
    return res.status(400).json({ success: false, message: 'نوع وسيلة المساعدة غير صالح' });
  }

  // Authoritative server-side pricing
  const cost = powerupType === 'freeze' ? 30 : 50;

  try {
    const player = await findPlayer(playerId || playerUsername, playerName);
    if (!player) {
      return res.status(404).json({ success: false, message: 'اللاعب غير مسجل (Player not found)' });
    }

    const currentPoints = Number(player.points) || 0;
    if (currentPoints < cost) {
      return res.status(400).json({
        success: false,
        message: `نقاطك غير كافية لإتمام الشراء! رصيدك الحالي ${currentPoints} نقطة وتكلفة الأداة ${cost} نقطة`,
        currentPoints,
        cost
      });
    }

    const remainingPoints = Math.max(0, currentPoints - cost);

    // 1. Immediate DB update to players table
    const { data: updatedPlayer, error: updateErr } = await supabaseAdmin
      .from('players')
      .update({ points: remainingPoints })
      .eq('id', player.id)
      .select('id, name, points, cups')
      .single();

    if (updateErr) {
      console.error('[PurchasePowerup] DB update error:', updateErr);
      return res.status(500).json({
        success: false,
        message: 'فشل خصم النقاط من قاعدة البيانات',
        error: updateErr.message
      });
    }

    // 2. If roomId provided, record spentPoints in room progress
    if (roomId) {
      try {
        const { data: room } = await supabaseAdmin
          .from('rooms')
          .select('id, playersProgress')
          .eq('id', roomId)
          .maybeSingle();

        if (room && room.playersProgress) {
          // Safe read-modify-write: never erases other keys written meanwhile.
          await updatePlayersProgress(room.id, (progress, fresh) => {
            if (!isInRoom(fresh, progress, player.id)) return false;
            const pProg = progress[player.id] || progress[String(player.id)] || {};
            pProg.spentPoints = (pProg.spentPoints || 0) + cost;
            progress[player.id] = pProg;
          });
        }
      } catch (rErr) {
        console.warn('[PurchasePowerup] Room spentPoints update warning:', rErr);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'تم خصم النقاط بنجاح من قاعدة البيانات',
      powerupType,
      cost,
      remainingPoints,
      player: updatedPlayer || toSafePlayer({ ...player, points: remainingPoints })
    });
  } catch (err: any) {
    console.error('Error in handlePurchasePowerup:', err);
    return res.status(500).json({
      success: false,
      message: 'حدث خطأ في الخادم أثناء الشراء',
      error: err.message
    });
  }
}

/**
 * Freeze power-up in a SYNC room: { roomId, playerId, questionIndex, type: 'freeze' }. Accepted only for
 * the room's current question before its time is over, once per player and question, at most
 * FREEZE_LIMIT_PER_ROOM per player in the room, and not after the player answered. Recorded as
 * playersProgress[player].freezes[questionIndex] = server time, in the versioned write (__v). That
 * player's time on that question is then FREEZE_EXTRA_MS longer (submit-answer, moving on).
 * Refused: 409 { accepted: false, code } and nothing is written. Apps that never send it are unchanged.
 */
async function handleUsePowerup(req: VercelRequest, res: VercelResponse) {
  const { roomId, playerId, questionIndex, type } = req.body || {}
  if (type !== 'freeze') return res.status(400).json({ accepted: false, code: 'BAD_TYPE' })
  if (!roomId || !playerId || questionIndex === undefined) return res.status(400).json({ accepted: false, code: 'MISSING_FIELDS' })

  try {
    const player = await findPlayer(playerId)
    if (!player) return res.status(404).json({ accepted: false, code: 'PLAYER_NOT_FOUND' })
    const pIdStr = String(player.id)
    const qIndex = Number(questionIndex)

    let outcome = 'ROOM_NOT_FOUND' as string // set inside the write
    let used = 0
    const saved = await updatePlayersProgress(String(roomId), (progress, fresh) => {
      const now = Date.now()
      outcome = freezeRefusal(fresh, pIdStr, qIndex, now) || 'ok'
      if (outcome !== 'ok') return false
      const p = progress[pIdStr]
      p.freezes = { ...(p.freezes && typeof p.freezes === 'object' ? p.freezes : {}), [String(qIndex)]: now }
      used = Object.keys(p.freezes).length
    })

    if (outcome === 'ROOM_NOT_FOUND') return res.status(404).json({ accepted: false, code: outcome })
    if (outcome !== 'ok') return res.status(409).json({ accepted: false, code: outcome })
    if (!saved) return res.status(503).json({ accepted: false, code: 'BUSY' })
    return res.status(200).json({
      accepted: true,
      type: 'freeze',
      questionIndex: qIndex,
      extraSeconds: FREEZE_EXTRA_MS / 1000,
      freezesLeft: Math.max(0, FREEZE_LIMIT_PER_ROOM - used),
    })
  } catch (error: any) {
    console.error('Error in handleUsePowerup:', error)
    return res.status(500).json({ accepted: false, code: 'SERVER_ERROR' })
  }
}
