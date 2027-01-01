/**
 * The groups of the chat (SQL: supabase/hotfix/43-groups-core.sql, 44-groups-roles.sql, 45-groups-add-anyone.sql and 46-groups-messages.sql, design: docs/groups-design.md).
 * Served by api/friends.ts (no new top-level function):
 *   GET  group-list                                          my groups: last message, unread, my role
 *   GET  group-info      groupId                             one group: its members and what I may do
 *   GET  group-messages  groupId, before?, until?, reveal?, polls?   one page, oldest first (groupMessages.ts)
 *   GET  group-invites                                       the invitations that wait for me, and who may add me
 *   POST group-create    { clientId, name, description?, icon?, color? }
 *   POST group-send      { groupId, clientId, body, replyTo? }   clientId: a uuid made on the device
 *                        { groupId, clientId, ayah: { surah, ayah }, replyTo? }   a verse, by its numbers only
 *                        { groupId, clientId, page, replyTo? }   a page of the Mushaf, by its number only
 *   POST group-read      { groupId, seq }
 *   POST group-prefs     { groupId, mute?, pinned?, hidden? }   for me only; mute: 8h, week, always or off
 *   POST group-leave     { groupId }                         the leader's place goes to the oldest admin, then member
 *   POST group-transfer  { groupId, playerId }               the leader only
 *   POST group-delete    { groupId }                         the leader only: hidden at once, erased after 72 hours
 *   POST group-ban       { groupId, playerId }               the leader, or an admin for a member
 *   POST group-remove    { groupId, playerId }               the same; they can be invited, or ask, again
 * One message (groupMessageActions.ts, SQL 46):
 *   POST group-react          { groupId, seq, reaction }     1 to 6, 0 takes it back; also who is muted
 *   POST group-delete-for-me  { groupId, seq }
 *   POST group-delete-for-all { groupId, seq }               mine within an hour; the leader any, an admin those of members, always
 *   POST group-pin-message    { groupId, seq, pinned }       the leader and the admins, three at most
 *   POST group-forward        { groupId, seq, to: [{ friendId | groupId, clientId }] }   to 1 to 5 friends and groups
 * Polls, and questions with a right answer (groupPolls.ts, SQL 49 and 51). How they stand comes with group-messages, in `polls`: numbers, never who:
 *   POST group-poll-create { groupId, clientId, question, options, seconds, maxChoices, answer? }   the leader and the admins; seconds null: no end; answer: the number of the right one, and then it is a question
 *   POST group-vote        { groupId, seq, choices }         all my choices now, from 1; [] takes the vote back; also who is muted
 *   POST group-poll-close  { groupId, seq }                  who made it, the leader or an admin; for good
 * Roles and settings (groupRoles.ts, SQL 44):
 *   POST group-update    { groupId, name?, description?, icon?, color? }
 *   POST group-settings  { groupId, write?, add?, slow?, join?, edit?, link?, images?, voice? }   edit, link, images (SQL 54) and voice (SQL 59): the leader only
 *   POST group-role      { groupId, playerId, role }         admin or member; the leaders
 *   POST group-co-leader { groupId, playerId, on }           another leader, or an admin again; the first leader only (SQL 64)
 *   POST group-mute-member { groupId, playerId, hours }      0, 1, 8, 24 or 168
 *   GET  group-banned    groupId                             the leader and the admins
 *   POST group-unban     { groupId, playerId }
 * The invitation link (groupLinks.ts, SQL 44), only while row 15 is on too:
 *   GET  group-link      groupId                             the link of now
 *   POST group-link-new  { groupId, days? }                  1, 7, 30 or null; the old one dies
 *   POST group-link-stop { groupId }
 *   POST group-link-preview { token }                        a POST, so the token is in no address
 *   POST group-join      { token }                           at once, or a request when the group asks for approval
 *   GET  group-requests  groupId
 *   POST group-request-answer { requestId, accept }
 *   POST group-invite    { groupId, playerId }               a friend of mine (groupInvites.ts)
 *   POST group-invite-answer { inviteId, accept }
 *   POST group-add-setting   { whoCanAdd }                   ask, friends, anyone or nobody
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
import { MUTE_FOR } from './chat.js';
import { isNotThereYet, readGroupSwitches, readImagesVisible, readVoiceVisible, type GroupSwitches } from './chatSwitches.js';
import { ageRefusal } from './chatAge.js';
import { cleanUuid, must, positive } from './support.js';
import { GROUP_COLORS, GROUP_ICONS, GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, asLeader, callGroup, channelOf, cleanDescription, cleanName, people, placeIn, playerId, refuse, signalGroup, type Place } from './groupCommon.js';
import { deleteInGroup, forwardFromGroup, hideInGroup, pinInGroup, reactInGroup } from './groupMessageActions.js';
import { markGroupRead, pageOf, playersOf, readGroupMessages, readableSince, sendToGroup, shownMessages } from './groupMessages.js';
import { closePoll, createPoll, voteInPoll } from './groupPolls.js';
import { answerInvite, invitesWaiting, inviteToGroup, myInvites, saveAddSetting } from './groupInvites.js';
import { bannedFrom, muteMember, saveGroupSettings, setCoLeader, setRole, settingsShown, unban, updateGroup } from './groupRoles.js';
import { whoSends, whyNoFile } from './groupImages.js';
import { pastGroups, reportInGroup } from './groupReports.js';
import { notifyRemoved } from './groupNotifications.js';
import { answerRequest, mayLink, newLink, readLink, readRequests, requestCounts, stopLink, useLink } from './groupLinks.js';

const READS: ReadonlySet<string> = new Set(['group-list', 'group-info', 'group-messages', 'group-invites', 'group-banned', 'group-link', 'group-requests', 'group-past']);
/** Refused while the links are off. */
const LINK_ACTIONS: ReadonlySet<string> = new Set([
  'group-link', 'group-link-new', 'group-link-stop', 'group-link-preview', 'group-join', 'group-requests', 'group-request-answer',
]);
/** Need SQL 44: until it has run they fail alone, and the groups go on. */
const ACTIONS_44: ReadonlySet<string> = new Set([...LINK_ACTIONS, 'group-update', 'group-settings', 'group-role', 'group-mute-member', 'group-unban']);
/** The same for SQL 46. */
const ACTIONS_46: ReadonlySet<string> = new Set(['group-react', 'group-pin-message', 'group-delete-for-me', 'group-delete-for-all', 'group-forward']);
/** The same for SQL 47. */
const ACTIONS_47: ReadonlySet<string> = new Set(['group-report']);
/** The same for SQL 49, and 51 after it. */
const ACTIONS_49: ReadonlySet<string> = new Set(['group-poll-create', 'group-vote', 'group-poll-close']);
/** The same for SQL 64. */
const ACTIONS_64: ReadonlySet<string> = new Set(['group-co-leader']);
export const GROUP_ACTIONS: ReadonlySet<string> = new Set([
  ...READS, ...ACTIONS_44, ...ACTIONS_46, ...ACTIONS_47, ...ACTIONS_49, ...ACTIONS_64, 'group-create', 'group-send', 'group-read', 'group-prefs', 'group-leave', 'group-transfer', 'group-delete', 'group-ban', 'group-remove',
  'group-invite', 'group-invite-answer', 'group-add-setting',
]);

export async function handleGroupAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = READS.has(action);
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  const hidden = () => res.status(403).json({ code: 'GROUPS_HIDDEN', error: GROUP_MSG.hidden });
  const switches = await readGroupSwitches();
  if (!switches.groups) return hidden();
  if (LINK_ACTIONS.has(action) && !switches.links) return res.status(403).json({ code: 'GROUP_LINKS_OFF', error: GROUP_MSG.linksOff });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'GROUPS_AUTH_REQUIRED', error: GROUP_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  const young = await ageRefusal(me);
  if (young) return res.status(young.status).json(young.body);
  if (!chatKeyReady()) {
    console.error('[groups] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'GROUPS_STOPPED', error: GROUP_MSG.stopped });
  }

  const input: any = isRead ? req.query : req.body;
  try {
    switch (action) {
      case 'group-list': return res.status(200).json(await listGroups(me, switches));
      case 'group-create': return await createGroup(me, input, res);
      case 'group-send': return await sendToGroup(me, input, res);
      case 'group-invite': return await inviteToGroup(me, input, res);
      case 'group-invites': return await myInvites(me, res);
      case 'group-invite-answer': return await answerInvite(me, input, res);
      case 'group-add-setting': return await saveAddSetting(me, input, res);
      case 'group-leave': return await endMembership(me, input?.groupId, me, 'left', res);
      case 'group-ban': return await endMembership(me, input?.groupId, playerId(input?.playerId), 'banned', res);
      case 'group-remove': return await endMembership(me, input?.groupId, playerId(input?.playerId), 'removed', res);
      case 'group-update': return await updateGroup(me, input, res);
      case 'group-settings': return await saveGroupSettings(me, input, switches.links, res);
      case 'group-role': return await setRole(me, input, res);
      case 'group-co-leader': return await setCoLeader(me, input, res);
      case 'group-mute-member': return await muteMember(me, input, res);
      case 'group-unban': return await unban(me, input, res);
      case 'group-link-new': return await newLink(me, input, res);
      case 'group-link-stop': return await stopLink(me, input, res);
      case 'group-link-preview': return await useLink(me, input, false, res);
      case 'group-join': return await useLink(me, input, true, res);
      case 'group-request-answer': return await answerRequest(me, input, res);
      case 'group-react': return await reactInGroup(me, input, res);
      case 'group-pin-message': return await pinInGroup(me, input, res);
      case 'group-delete-for-me': return await hideInGroup(me, input, res);
      case 'group-delete-for-all': return await deleteInGroup(me, input, res);
      case 'group-poll-create': return await createPoll(me, input, res);
      case 'group-vote': return await voteInPoll(me, input, res);
      case 'group-poll-close': return await closePoll(me, input, res);
      case 'group-report': return await reportInGroup(me, input, res);
      case 'group-past': return await pastGroups(me, input, res);
      case 'group-transfer': return await transferGroup(me, input, res);
      case 'group-delete': return await deleteGroup(me, input, res);
    }
    const place = await placeIn(positive(input?.groupId), me);
    if (!place) return refuse(res, { status: 'not_found' });
    if (action === 'group-info') return await groupInfo(me, place, switches, res);
    if (action === 'group-banned') return await bannedFrom(place, res);
    if (action === 'group-link') return await readLink(place, res);
    if (action === 'group-requests') return await readRequests(me, place, res);
    if (action === 'group-messages') return await readGroupMessages(me, place, input, res);
    if (action === 'group-forward') return await forwardFromGroup(me, place, input, res);
    if (action === 'group-prefs') return await savePrefs(me, place, input, res);
    return await markGroupRead(me, place, input.seq, res);
  } catch (e: any) {
    if (isNotThereYet(e?.message) && !ACTIONS_44.has(action) && !ACTIONS_46.has(action) && !ACTIONS_47.has(action) && !ACTIONS_49.has(action) && !ACTIONS_64.has(action) && !(action === 'group-send' && input?.replyTo)) return hidden();
    console.error(`[groups] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'GROUPS_UNAVAILABLE', error: GROUP_MSG.failed });
  }
}

/**
 * What goes with the list of the private chats: nothing while the groups are hidden, so that answer stays as it was.
 * groupsVisible (and groupLinks) is how the app learns that they are shown, and only then does it ask for them (wanted).
 */
export async function groupsBeside(me: number, wanted: boolean): Promise<Record<string, unknown>> {
  try {
    const switches = await readGroupSwitches();
    if (!switches.groups) return {};
    const shown = { groupsVisible: true, ...(switches.links ? { groupLinks: true } : {}) };
    return wanted ? { ...shown, groups: await listGroups(me, switches) } : shown;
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
    // The player left it: notifications from now on
    ...(input.open === false ? { open_until: null } : {}),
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
  const name = cleanName(input.name);
  if ('error' in name) return bad(name.error);
  const description = cleanDescription(input.description);
  if ('error' in description) return bad(description.error);
  const result = await callGroup('group_create', {
    p_player: me, p_client_id: clientId, p_name: name.text, p_description: description.text, p_icon: icon, p_color: color, p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'created' && result?.status !== 'duplicate') return refuse(res, result, { rate_limited: GROUP_MSG.createRate });
  return res.status(200).json({ success: true, groupId: Number(result.group_id) });
}

/** The groups whose join requests this player may answer. */
async function whereILink(rows: any[]): Promise<number[]> {
  const staff = rows.filter((r) => r.role !== 'member' && !r.suspended);
  if (!staff.length) return [];
  const groups = await must<any[]>(supabaseAdmin.from('groups').select('id, settings').in('id', staff.map((r) => Number(r.group_id))));
  return staff.filter((r) => mayLink({ mine: r, group: groups.find((g) => Number(g.id) === Number(r.group_id)) ?? {} })).map((r) => Number(r.group_id));
}

/** group_list (SQL 43) does not know "delete for me": a group whose last message I hid shows the one before it. */
async function withoutHidden(me: number, rows: any[]): Promise<any[]> {
  const ids = rows.filter((r) => r.seq != null).map((r) => Number(r.group_id));
  if (!ids.length) return rows;
  try {
    const hidden = await must<any[]>(supabaseAdmin.from('group_hidden_messages').select('group_id, seq').eq('player_id', me)
      .in('group_id', ids).in('seq', [...new Set(rows.filter((r) => r.seq != null).map((r) => Number(r.seq)))])) || [];
    return await Promise.all(rows.map(async (r) => {
      if (!hidden.some((h) => Number(h.group_id) === Number(r.group_id) && Number(h.seq) === Number(r.seq))) return r;
      const [last] = (await pageOf(me, Number(r.group_id), 10)).filter((m) => !m.from_blocked);
      return { ...r, ...Object.fromEntries(['seq', 'kind', 'sender_id', 'body', 'event', 'actor_id', 'target_id', 'created_at'].map((k) => [k, last?.[k] ?? null])), deleted: Boolean(last?.deleted_at) };
    }));
  } catch (e: any) {
    // Before SQL 46
    if (isNotThereYet(e?.message)) return rows;
    throw e;
  }
}

/** group_list (SQL 43) says "admin" of a leader that the first one made. */
async function withCoLeads(me: number, rows: any[]): Promise<any[]> {
  const ids = rows.filter((r) => r.role === 'admin').map((r) => Number(r.group_id));
  if (!ids.length) return rows;
  const places = await must<any[]>(supabaseAdmin.from('group_members').select('*').eq('player_id', me).in('group_id', ids)) || [];
  const led = new Set(places.filter((m) => m.co_leader === true).map((m) => Number(m.group_id)));
  return rows.map((r) => (led.has(Number(r.group_id)) ? { ...r, role: 'leader' } : r));
}

async function listGroups(me: number, { links }: GroupSwitches) {
  const [found, invites] = await Promise.all([
    must<any[]>(supabaseAdmin.rpc('group_list', { p_player: me, p_since: readableSince() })), invitesWaiting(me),
  ]);
  const rows = await withoutHidden(me, await withCoLeads(me, found || []));
  const withLast = rows.filter((r) => r.seq != null);
  const last = shownMessages(withLast, me);
  const requests = links ? await requestCounts(await whereILink(rows), me) : {};
  return {
    groups: rows.map((r) => {
      const at = withLast.indexOf(r);
      return {
        groupId: Number(r.group_id), name: r.name, icon: r.icon, color: r.color, role: r.role, members: Number(r.members),
        unread: Number(r.unread) || 0, activeAt: r.active_at, lastMessage: at < 0 ? null : last[at],
        ...(requests[Number(r.group_id)] ? { requests: requests[Number(r.group_id)] } : {}),
        ...(r.pinned ? { pinned: true } : {}), ...(r.hidden ? { hidden: true } : {}), ...(r.suspended ? { suspended: true } : {}),
        ...(Date.parse(r.muted_until) > Date.now() ? { mutedUntil: r.muted_until } : {}),
      };
    }),
    players: await playersOf(withLast),
    invites,
  };
}

const activeMembers = async (groupId: number) => (await must<any[]>(
  supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('status', 'active').order('joined_at', { ascending: true })
)).map(asLeader);
const RANK: Record<string, number> = { leader: 0, admin: 1, member: 2 };

async function groupInfo(me: number, { group }: Place, { links }: GroupSwitches, res: VercelResponse) {
  const groupId = Number(group.id);
  let members = await activeMembers(groupId);
  if (!members.some((m) => m.owner)) {
    // A deletion of an account that did not end well: put right now, not tomorrow
    await callGroup('group_repair_leaders', { p_group: groupId });
    members = await activeMembers(groupId);
  }
  const mine = members.find((m) => Number(m.player_id) === me);
  if (!mine) return refuse(res, { status: 'not_found' });
  const [players, leaving, images, voice] = await Promise.all([people(members.map((m) => m.player_id)), getPendingDeletionPlayerIds(supabaseAdmin), readImagesVisible(), readVoiceVisible()]);
  const staff = mine.role !== 'member';
  const mutedUntil = Date.parse(mine.write_muted_until) > Date.now() ? mine.write_muted_until : null;
  const running = !group.suspended_at;
  const canWrite = running && !mutedUntil && (staff || group.settings?.write !== 'admins');
  const canLink = links && mayLink({ group, mine });
  return res.status(200).json({
    groupId, name: group.name, description: group.description, icon: group.icon, color: group.color, createdAt: group.created_at,
    ...(running ? {} : { suspended: true }),
    role: mine.role,
    // The first leader, or one they made. canCoLead: SQL 64 is there
    ...(mine.role === 'leader' ? { owner: mine.owner } : {}),
    ...(mine.owner && running && typeof mine.co_leader === 'boolean' ? { canCoLead: true } : {}),
    // To show or hide the buttons: the database checks again
    canWrite,
    ...(staff && canWrite ? { canPoll: true } : {}),
    canAdd: running && (staff || group.settings?.add === 'all'),
    canEdit: running && (mine.role === 'leader' || (staff && group.settings?.edit !== 'leader')),
    ...(canLink ? { canLink: true, requests: (await requestCounts([groupId], me))[groupId] ?? 0 } : {}),
    ...(images && canWrite && !whyNoFile('image', { group, mine }) ? { canImage: true } : {}),
    // To every member: who may send a recording here is said, also when it is nobody
    ...(voice ? { voice: whoSends('voice', group) } : {}),
    ...(voice && canWrite && !whyNoFile('voice', { group, mine }) ? { canVoice: true } : {}),
    ...(staff ? { settings: settingsShown(group.settings, { images, voice }) } : {}),
    ...(mutedUntil ? { writeMutedUntil: mutedUntil } : {}),
    maxMembers: GROUP_LIMITS.maxMembers,
    // An account in its three days before deletion is not shown, like in the friends list
    members: members.filter((m) => players[Number(m.player_id)] && !leaving.has(Number(m.player_id)))
      .sort((a, b) => RANK[a.role] - RANK[b.role])
      .map((m) => ({
        player: players[Number(m.player_id)], role: m.role, joinedAt: m.joined_at,
        // The group is not told who is muted
        ...(staff && Date.parse(m.write_muted_until) > Date.now() ? { mutedUntil: m.write_muted_until } : {}),
      })),
  });
}

async function endMembership(me: number, group: unknown, target: number | null, how: 'left' | 'removed' | 'banned', res: VercelResponse) {
  const groupId = positive(group);
  if (!groupId || !target || (how !== 'left' && target === me)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  // Who leaves knows the name of the channel, so the group gets another: the rest hear it on the old one
  const before = await channelOf(groupId);
  const result = await callGroup('group_end_membership', { p_group: groupId, p_actor: me, p_target: target, p_how: how });
  if (result?.status !== 'ok') return refuse(res, result);
  await Promise.all([signalGroup(groupId, before), how === 'left' ? null : notifyRemoved(groupId, target)]);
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
  // Stopped by the administration: it stays as it is until they decide. Leaving is always open
  if ((await placeIn(groupId, me))?.group.suspended_at) return refuse(res, { status: 'suspended' });
  const before = await channelOf(groupId);
  const result = await callGroup('group_delete', { p_group: groupId, p_actor: me });
  if (result?.status !== 'ok') return refuse(res, result);
  await signalGroup(groupId, before);
  return res.status(200).json({ success: true });
}
