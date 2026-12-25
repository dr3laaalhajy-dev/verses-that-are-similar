/**
 * The groups of the chat, phase 1 (SQL: supabase/hotfix/43-groups-core.sql, design: docs/groups-design.md).
 * Served by api/friends.ts (no new top-level function):
 *   GET  group-list                                          my groups: last message, unread, my role
 *   GET  group-info      groupId                             one group: its members and what I may do
 *   GET  group-messages  groupId, before?, reveal?           one page, oldest first (groupMessages.ts)
 *   GET  group-invites                                       the invitations that wait for me, and who may add me
 *   POST group-create    { clientId, name, description?, icon?, color? }
 *   POST group-send      { groupId, clientId, body }         clientId: a uuid made on the device
 *   POST group-read      { groupId, seq }
 *   POST group-prefs     { groupId, mute?, pinned?, hidden? }   for me only; mute: 8h, week, always or off
 *   POST group-leave     { groupId }                         the leader's place goes to the oldest admin, then member
 *   POST group-transfer  { groupId, playerId }               the leader only
 *   POST group-delete    { groupId }                         the leader only: hidden at once, erased after 72 hours
 *   POST group-ban       { groupId, playerId }               the leader, or an admin for a member
 *   POST group-invite    { groupId, playerId }               a friend of mine (groupInvites.ts)
 *   POST group-invite-answer { inviteId, accept }
 *   POST group-add-setting   { whoCanAdd }                   ask, friends or nobody
 *
 * The list also comes with chat-list when the app asks for it (groupsBeside): one request a minute, not two.
 *
 * Refused while the switch (system_settings row 14) or the chat itself (row 12) is hidden, before SQL 43 has run,
 * and without CHAT_ENCRYPTION_KEY. Always with the player's session (requirePlayer), whatever playerTokenMode
 * says: no field of a request names the acting player.
 * The role is read from the database for every action, inside the same transaction (SQL 43). A group of others, a
 * deleted one, one I left and one that does not exist get the same 404.
 * Its own tables: no route here reads the private chat or the support, and the other way round.
 * Nothing of a message, and no name of a group, is ever logged.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { chatKeyReady } from './chatCrypto.js';
import { MUTE_FOR, cleanChatBody } from './chat.js';
import { chatWordKind } from './chatWords.js';
import { isNotThereYet, readGroupsVisible } from './chatSwitches.js';
import { cleanUuid, must, positive } from './support.js';
import { GROUP_COLORS, GROUP_DESCRIPTION_MAX, GROUP_ICONS, GROUP_LIMITS, GROUP_NAME_MAX, GROUP_NAME_MIN } from './groupLimits.js';
import { GROUP_MSG, callGroup, channelOf, people, placeIn, playerId, refuse, signalGroup, type Place } from './groupCommon.js';
import { markGroupRead, playersOf, readGroupMessages, readableSince, sendToGroup, shownMessages } from './groupMessages.js';
import { answerInvite, invitesWaiting, inviteToGroup, myInvites, saveWhoCanAdd } from './groupInvites.js';

const READS: ReadonlySet<string> = new Set(['group-list', 'group-info', 'group-messages', 'group-invites']);
export const GROUP_ACTIONS: ReadonlySet<string> = new Set([
  ...READS, 'group-create', 'group-send', 'group-read', 'group-prefs', 'group-leave', 'group-transfer', 'group-delete', 'group-ban',
  'group-invite', 'group-invite-answer', 'group-add-setting',
]);

export async function handleGroupAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = READS.has(action);
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  const hidden = () => res.status(403).json({ code: 'GROUPS_HIDDEN', error: GROUP_MSG.hidden });
  if (!(await readGroupsVisible())) return hidden();
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'GROUPS_AUTH_REQUIRED', error: GROUP_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  if (!chatKeyReady()) {
    console.error('[groups] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'GROUPS_STOPPED', error: GROUP_MSG.stopped });
  }

  const input: any = isRead ? req.query : req.body;
  try {
    switch (action) {
      case 'group-list': return res.status(200).json(await listGroups(me));
      case 'group-create': return await createGroup(me, input, res);
      case 'group-send': return await sendToGroup(me, input, res);
      case 'group-invite': return await inviteToGroup(me, input, res);
      case 'group-invites': return await myInvites(me, res);
      case 'group-invite-answer': return await answerInvite(me, input, res);
      case 'group-add-setting': return await saveWhoCanAdd(me, input, res);
      case 'group-leave': return await endMembership(me, input?.groupId, me, 'left', res);
      case 'group-ban': return await endMembership(me, input?.groupId, playerId(input?.playerId), 'banned', res);
      case 'group-transfer': return await transferGroup(me, input, res);
      case 'group-delete': return await deleteGroup(me, input, res);
    }
    const place = await placeIn(positive(input?.groupId), me);
    if (!place) return refuse(res, { status: 'not_found' });
    if (action === 'group-info') return await groupInfo(me, place, res);
    if (action === 'group-messages') return await readGroupMessages(me, place, input, res);
    if (action === 'group-prefs') return await savePrefs(me, place, input, res);
    return await markGroupRead(me, place, input.seq, res);
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return hidden();
    console.error(`[groups] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'GROUPS_UNAVAILABLE', error: GROUP_MSG.failed });
  }
}

/**
 * What goes with the list of the private chats: nothing while the groups are hidden, so that answer stays as it was.
 * groupsVisible is how the app learns that they are shown, and only then does it ask for them (wanted).
 */
export async function groupsBeside(me: number, wanted: boolean): Promise<Record<string, unknown>> {
  try {
    if (!(await readGroupsVisible())) return {};
    if (!wanted) return { groupsVisible: true };
    return { groupsVisible: true, groups: await listGroups(me) };
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return {};
    console.error(`[groups] list beside the chats failed: ${e?.message}`);
    return { groupsVisible: true, groups: null };
  }
}

async function savePrefs(me: number, { group }: Place, input: any, res: VercelResponse) {
  const mute = typeof input.mute === 'string' && Object.hasOwn(MUTE_FOR, input.mute) ? MUTE_FOR[input.mute]() : undefined;
  const patch = {
    ...(mute !== undefined ? { muted_until: mute } : {}),
    ...(typeof input.pinned === 'boolean' ? { pinned: input.pinned } : {}),
    ...(typeof input.hidden === 'boolean' ? { hidden: input.hidden } : {}),
  };
  if (Object.keys(patch).length === 0) return res.status(400).json({ error: GROUP_MSG.badRequest });
  await must(supabaseAdmin.from('group_members').update(patch).eq('group_id', group.id).eq('player_id', me).eq('status', 'active'));
  return res.status(200).json({ success: true, ...(mute !== undefined ? { mutedUntil: mute } : {}) });
}

/** A number from 1 to max, or 1 when it was not sent. */
const shape = (value: unknown, max: number): number | null =>
  (value === undefined ? 1 : Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max ? (value as number) : null);

async function createGroup(me: number, input: any, res: VercelResponse) {
  const bad = (error: string) => res.status(400).json({ error });
  const clientId = cleanUuid(input?.clientId);
  const icon = shape(input?.icon, GROUP_ICONS);
  const color = shape(input?.color, GROUP_COLORS);
  if (!clientId || !icon || !color) return bad(GROUP_MSG.badRequest);
  // On one line, and no invisible characters: they can make one name look like another
  const name = cleanChatBody(input.name).replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
  if ([...name].length < GROUP_NAME_MIN || [...name].length > GROUP_NAME_MAX) return bad(GROUP_MSG.badName);
  const description = cleanChatBody(input.description);
  if ([...description].length > GROUP_DESCRIPTION_MAX) return bad(GROUP_MSG.badDescription);
  // Refused, not only warned about as in a message: players who are not in the group yet read them
  if (chatWordKind(name) || chatWordKind(description)) return bad(GROUP_MSG.badWords);
  const result = await callGroup('group_create', {
    p_player: me, p_client_id: clientId, p_name: name, p_description: description, p_icon: icon, p_color: color, p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'created' && result?.status !== 'duplicate') return refuse(res, result, { rate_limited: GROUP_MSG.createRate });
  return res.status(200).json({ success: true, groupId: Number(result.group_id) });
}

async function listGroups(me: number) {
  const [found, invites] = await Promise.all([
    must<any[]>(supabaseAdmin.rpc('group_list', { p_player: me, p_since: readableSince() })), invitesWaiting(me),
  ]);
  const rows = found || [];
  const withLast = rows.filter((r) => r.seq != null);
  const last = shownMessages(withLast, me);
  return {
    groups: rows.map((r) => {
      const at = withLast.indexOf(r);
      return {
        groupId: Number(r.group_id), name: r.name, icon: r.icon, color: r.color, role: r.role, members: Number(r.members),
        unread: Number(r.unread) || 0, activeAt: r.active_at, lastMessage: at < 0 ? null : last[at],
        ...(r.pinned ? { pinned: true } : {}), ...(r.hidden ? { hidden: true } : {}), ...(r.suspended ? { suspended: true } : {}),
        ...(Date.parse(r.muted_until) > Date.now() ? { mutedUntil: r.muted_until } : {}),
      };
    }),
    players: await playersOf(withLast),
    invites,
  };
}

const activeMembers = (groupId: number) => must<any[]>(
  supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('status', 'active').order('joined_at', { ascending: true })
);
const RANK: Record<string, number> = { leader: 0, admin: 1, member: 2 };

async function groupInfo(me: number, { group }: Place, res: VercelResponse) {
  const groupId = Number(group.id);
  let members = await activeMembers(groupId);
  if (!members.some((m) => m.role === 'leader')) {
    // A deletion of an account that did not end well: put right now, not tomorrow
    await callGroup('group_repair_leaders', { p_group: groupId });
    members = await activeMembers(groupId);
  }
  const mine = members.find((m) => Number(m.player_id) === me);
  if (!mine) return refuse(res, { status: 'not_found' });
  const [players, leaving] = await Promise.all([people(members.map((m) => m.player_id)), getPendingDeletionPlayerIds(supabaseAdmin)]);
  const staff = mine.role !== 'member';
  const mutedUntil = Date.parse(mine.write_muted_until) > Date.now() ? mine.write_muted_until : null;
  const running = !group.suspended_at;
  return res.status(200).json({
    groupId, name: group.name, description: group.description, icon: group.icon, color: group.color, createdAt: group.created_at,
    ...(running ? {} : { suspended: true }),
    role: mine.role,
    // To show or hide the buttons: the database checks again
    canWrite: running && !mutedUntil && (staff || group.settings?.write !== 'admins'),
    canAdd: running && (staff || group.settings?.add === 'all'),
    ...(mutedUntil ? { writeMutedUntil: mutedUntil } : {}),
    maxMembers: GROUP_LIMITS.maxMembers,
    // An account in its three days before deletion is not shown, like in the friends list
    members: members.filter((m) => players[Number(m.player_id)] && !leaving.has(Number(m.player_id)))
      .sort((a, b) => RANK[a.role] - RANK[b.role])
      .map((m) => ({ player: players[Number(m.player_id)], role: m.role, joinedAt: m.joined_at })),
  });
}

async function endMembership(me: number, group: unknown, target: number | null, how: 'left' | 'banned', res: VercelResponse) {
  const groupId = positive(group);
  if (!groupId || !target || (how === 'banned' && target === me)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  // Who leaves knows the name of the channel, so the group gets another: the rest hear it on the old one
  const before = await channelOf(groupId);
  const result = await callGroup('group_end_membership', { p_group: groupId, p_actor: me, p_target: target, p_how: how });
  if (result?.status !== 'ok') return refuse(res, result);
  await signalGroup(groupId, before);
  return res.status(200).json({ success: true, ...(result.closed ? { closed: true } : {}) });
}

async function transferGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const target = playerId(input?.playerId);
  if (!groupId || !target || target === me) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const result = await callGroup('group_transfer', { p_group: groupId, p_actor: me, p_target: target, p_limits: GROUP_LIMITS });
  if (result?.status !== 'ok') return refuse(res, result, { not_allowed: GROUP_MSG.cannotLead });
  await signalGroup(groupId);
  return res.status(200).json({ success: true });
}

async function deleteGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  if (!groupId) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const before = await channelOf(groupId);
  const result = await callGroup('group_delete', { p_group: groupId, p_actor: me });
  if (result?.status !== 'ok') return refuse(res, result);
  await signalGroup(groupId, before);
  return res.status(200).json({ success: true });
}
