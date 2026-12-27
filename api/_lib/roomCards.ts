/**
 * The challenge card: a message that calls a friend, or a group, to the room its sender is waiting in
 * (SQL: supabase/hotfix/49-groups-polls-cards.sql). Served by api/friends.ts (no new top-level function):
 *   POST card-send   { roomId, clientId, friendId | groupId }   the host only, while the room waits
 *   POST card-press  { cardId }        checks, records the invitation, and answers the number of the room
 *   GET  card-state  ids               up to ten cards, as they are now
 *
 * The message holds only the number of the card, inside its encrypted text (chatContent.ts). Neither it nor any
 * answer here holds the code of the room or its password.
 * Nobody is invited when a card is sent. Who presses it is checked at that moment (room_card_press: still a member,
 * no block, the room still waits with the same host, not kicked), and only then written in the room's own invitations
 * (playersProgress.__invited). Entering is `join` of api/1v1.ts as it was, with viaInvite and the player's session: it
 * checks the invitation, the kick and the state of the room again.
 * A card is not forwarded: chat-forward and group-forward refuse it.
 * Always with the player's session (requirePlayer). Hidden with the chat; a card of a group, with the groups too.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { broadcastNotification } from './broadcastNotification.js';
import { CHAT_MSG, deliverToFriend, readChatVisible, type Answer } from './chat.js';
import { CARD_LABEL } from './chatContent.js';
import { chatKeyReady } from './chatCrypto.js';
import { quietly } from './chatLive.js';
import { isNotThereYet, readGroupSwitches } from './chatSwitches.js';
import { readHideGroupChallenge } from './groupChallengeVisibility.js';
import { GROUP_MSG, callGroup, playerId } from './groupCommon.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { deliverToGroup } from './groupMessages.js';
import { notifyGroupCard } from './groupNotifications.js';
import { INVITE_TTL_MS, ROOM_WRITE_TRIES, isInside, updatePlayersProgress, wasKicked } from './roomProgress.js';
import { ageRefusal } from './chatAge.js';
import { cleanUuid, must, positive } from './support.js';

export const ROOM_CARD_ACTIONS: ReadonlySet<string> = new Set(['card-send', 'card-press', 'card-state']);
export const CARD_STATES_MAX = 10;
/** The app enters right after the press. A shorter life than the host's own invitation: who leaves the group cannot use it later. */
export const PRESS_LIFE_MS = 60_000;

export const CARD_MSG = {
  hidden: 'التحدي الجماعي غير متاح حالياً من قِبل الإدارة',
  notHost: 'منشئ الغرفة فقط يمكنه إرسال بطاقة التحدي',
  roomEnded: 'بدأ التحدي أو انتهت الغرفة، أنشئ غرفة جديدة',
  rate: `يمكنك إرسال ${GROUP_LIMITS.cardsPer10Minutes} بطاقات تحدٍّ كل عشر دقائق، انتظر قليلاً`,
  /** The same for a card of others, one that does not exist and a block. */
  noCard: 'هذه الدعوة غير متاحة',
  ended: 'انتهت هذه الدعوة',
  kicked: 'تم إخراجك من هذه الغرفة من قِبل المنشئ ولا يمكنك الانضمام إليها مجدداً',
  busy: 'الغرفة مشغولة الآن، حاول مرة أخرى',
} as const;

const REFUSALS: Record<string, [status: number, code: string, message: string]> = {
  invalid: [400, 'CARD_BAD_REQUEST', CHAT_MSG.badRequest],
  not_found: [404, 'GROUP_NOT_FOUND', GROUP_MSG.notFound],
  suspended: [403, 'GROUP_SUSPENDED', GROUP_MSG.suspended],
  not_friends: [403, 'CHAT_NOT_ALLOWED', CHAT_MSG.notAllowed],
  not_host: [403, 'CARD_NOT_HOST', CARD_MSG.notHost],
  room_ended: [410, 'CARD_ROOM_ENDED', CARD_MSG.roomEnded],
  rate_limited: [429, 'CARD_RATE_LIMIT', CARD_MSG.rate],
  no_card: [404, 'CARD_NOT_FOUND', CARD_MSG.noCard],
  ended: [410, 'CARD_ENDED', CARD_MSG.ended],
  kicked: [403, 'CARD_KICKED', CARD_MSG.kicked],
  busy: [503, 'CARD_ROOM_BUSY', CARD_MSG.busy],
  groups_hidden: [403, 'GROUPS_HIDDEN', GROUP_MSG.hidden],
};
/** An answer that is not listed is a failure, never a success. */
function refuse(res: VercelResponse, status: unknown) {
  const [http, code, error] = REFUSALS[String(status)] ?? [];
  if (!http) throw new Error('unknown answer');
  return res.status(http).json({ code, error });
}

export async function handleRoomCardAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = action === 'card-state';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  if (!(await readChatVisible())) return res.status(403).json({ code: 'CHAT_HIDDEN', error: CHAT_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: CHAT_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  const young = await ageRefusal(me);
  if (young) return res.status(young.status).json(young.body);
  if (!chatKeyReady()) {
    console.error('[cards] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'CHAT_STOPPED', error: CHAT_MSG.stopped });
  }
  try {
    if (await readHideGroupChallenge()) return res.status(403).json({ code: 'CARD_HIDDEN', error: CARD_MSG.hidden });
    if (action === 'card-send') return await sendCard(me, req.body, res);
    if (action === 'card-press') return await pressCard(me, req.body, res);
    return await cardStates(me, req.query.ids, res);
  } catch (e: any) {
    // Before SQL 49: no cards
    if (isNotThereYet(e?.message)) return res.status(403).json({ code: 'CARD_HIDDEN', error: CARD_MSG.hidden });
    console.error(`[cards] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'CARD_UNAVAILABLE', error: CHAT_MSG.failed });
  }
}

const groupsShown = async () => (await readGroupSwitches()).groups;

async function sendCard(me: number, input: any, res: VercelResponse) {
  const roomId = cleanUuid(input?.roomId);
  const clientId = cleanUuid(input?.clientId);
  const friendId = playerId(input?.friendId);
  const groupId = positive(input?.groupId);
  const both = input?.friendId !== undefined && input?.groupId !== undefined;
  if (!roomId || !clientId || both || (!friendId && !groupId) || friendId === me) return refuse(res, 'invalid');
  if (groupId && !(await groupsShown())) return refuse(res, 'groups_hidden');

  const card = await callGroup('room_card_create', {
    p_host: me, p_room: roomId, p_recipient: friendId, p_group: groupId, p_client_id: clientId, p_limits: GROUP_LIMITS,
  });
  if (card?.status !== 'ok' && card?.status !== 'duplicate') return refuse(res, card?.status);
  if (Date.parse(card.expires_at) <= Date.now()) return refuse(res, 'room_ended');

  // The mute, the role, the slow mode, the block and the rate of messages are checked there, as for any message
  const content = { text: CARD_LABEL, card: String(card.card_id) };
  const answer: Answer = groupId
    ? await deliverToGroup(me, { groupId, clientId }, content, undefined, () => notifyGroupCard(groupId, me, roomId))
    : await deliverToFriend(me, { friendId: friendId!, clientId }, content, undefined, () => notifyFriendCard(me, friendId!, roomId));
  // A card nobody received does not count among the three. A repeat leaves it: the first request may have sent it
  if (answer.status !== 200 && card.status === 'ok') {
    await must(supabaseAdmin.from('room_cards').delete().eq('id', card.card_id).eq('host_id', me));
  }
  return res.status(answer.status).json({ ...answer.body, ...(answer.status === 200 ? { expiresAt: card.expires_at } : {}) });
}

/** Says who calls, never the room. Not to who is in the room already, or was put out of it. */
const notifyFriendCard = (hostId: number, friendId: number, roomId: string): Promise<void> => quietly('card notification', async () => {
  const [host, room] = await Promise.all([
    must<any>(supabaseAdmin.from('players').select('id, name, username').eq('id', hostId).maybeSingle()),
    must<any>(supabaseAdmin.from('rooms').select('playersProgress').eq('id', roomId).maybeSingle()),
  ]);
  const name = String(host?.name || host?.username || '').trim();
  if (!name || !room || isInside(room.playersProgress, friendId) || wasKicked(room.playersProgress, friendId)) return;
  const route = `/friends?chat=${hostId}`;
  await broadcastNotification({
    title: 'متين', body: `صديقك ${name} يدعوك إلى التحدي`, targetUrl: route, receiverId: String(friendId), preferenceCategory: 'friends',
    // Not kept in the bell, like any message of a friend: the chat counts it
    metadata: { type: 'CHAT_CARD', route }, savedNotification: { transient: true }, tag: `card_${hostId}`,
  });
});

const cardRow = (id: string) => must<any>(supabaseAdmin.from('room_cards').select('id, group_id').eq('id', id).maybeSingle());

async function pressCard(me: number, input: any, res: VercelResponse) {
  const cardId = cleanUuid(input?.cardId);
  if (!cardId) return refuse(res, 'invalid');
  const row = await cardRow(cardId);
  if (!row) return refuse(res, 'no_card');
  if (row.group_id !== null && !(await groupsShown())) return refuse(res, 'groups_hidden');
  const pressed = await callGroup('room_card_press', { p_card: cardId, p_player: me });
  if (pressed?.status !== 'ok') return refuse(res, pressed?.status);

  const roomId = String(pressed.room_id);
  const refused = Number(pressed.host_id) === me ? null : await openRoomTo(me, roomId, Number(pressed.host_id));
  if (refused) return refuse(res, refused);
  return res.status(200).json({ success: true, roomId, expiresAt: pressed.expires_at });
}

/** Writes the invitation in the room. Decided on the copy that is written: a kick, a start or a new host at the same moment is seen. */
async function openRoomTo(me: number, roomId: string, hostId: number): Promise<'ended' | 'kicked' | 'busy' | null> {
  let refused: 'ended' | 'kicked' | null = null;
  const saved = await updatePlayersProgress(roomId, (progress, room) => {
    refused = room.status !== 'WAITING' || Number(room.player1Id) !== hostId ? 'ended' : wasKicked(progress, me) ? 'kicked' : null;
    // An open room asks for no invitation, nor does who is in it
    if (refused || !room.isPrivate || isInside(progress, me)) return false;
    const known = progress.__invited && typeof progress.__invited === 'object' && !Array.isArray(progress.__invited) ? progress.__invited : {};
    // join accepts an invitation of the last INVITE_TTL_MS: dated back, this one ends in a minute. A longer one of the host stays
    progress.__invited = { ...known, [String(me)]: Math.max(Number(known[String(me)]) || 0, Date.now() - INVITE_TTL_MS + PRESS_LIFE_MS) };
  }, undefined, ROOM_WRITE_TRIES);
  return refused ?? (saved ? null : 'busy');
}

/** What the card shows. Of the room only this, and only while the card works for this player. */
async function cardStates(me: number, value: unknown, res: VercelResponse) {
  const asked = typeof value === 'string' ? value.split(',') : [];
  const ids = [...new Set(asked.map(cleanUuid))];
  if (!ids.length || ids.length > CARD_STATES_MAX || ids.includes(null)) return refuse(res, 'invalid');
  const [rows, groups] = await Promise.all([
    must<any[]>(supabaseAdmin.from('room_cards').select('id, room_id, group_id, expires_at').in('id', ids as string[])), groupsShown(),
  ]);
  const found = (rows || []).filter((r) => groups || r.group_id === null);
  const states = await Promise.all(found.map((r) => callGroup('room_card_check', { p_card: r.id, p_player: me })));
  const open = found.filter((_, i) => states[i] === 'ok');
  const rooms = open.length ? await must<any[]>(supabaseAdmin.from('rooms')
    .select('id, name, gameMode, questionCount, timePerQuestion, playersProgress').in('id', [...new Set(open.map((r) => r.room_id))])) : [];
  return res.status(200).json({
    cards: ids.map((id) => {
      const i = found.findIndex((r) => r.id === id);
      const room = states[i] === 'ok' ? rooms.find((r) => r.id === found[i].room_id) : null;
      if (!room) return { cardId: id, state: i < 0 ? 'no_card' : states[i] === 'ok' ? 'ended' : states[i] };
      return {
        cardId: id, state: 'ok', expiresAt: found[i].expires_at, roomName: room.name, gameMode: room.gameMode, questionCount: room.questionCount, timePerQuestion: room.timePerQuestion,
        // Every number is a player; what starts otherwise is about the room
        players: Object.keys(room.playersProgress ?? {}).filter((key) => /^\d+$/.test(key)).length, inside: isInside(room.playersProgress, me),
      };
    }),
  });
}
