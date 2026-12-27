/**
 * The notifications of the groups: who gets one, saved in the bell and pushed to the phone in one go.
 * - Written by the server only, after what they tell of is done. None can stop it or hold it longer than three
 *   seconds, and none holds a message or who wrote it.
 * - Messages: group_claim_notifications (SQL 43) chooses the members and stamps them in one step: not the writer, not
 *   who muted or hid the group, has it open now or blocked the writer, not of a stopped group, and each at most once in
 *   five minutes (an answer to a message of theirs: one minute).
 * - The bell keeps one line of messages for each member and group, which the next one replaces and opening the group removes.
 * - Nothing to who has not confirmed the age of the chat (chatAge.ts, SQL 55), nor to who turned off the notifications of the groups (SQL 50), of the friends, or all of them.
 * The switches of the chat and the groups were read by whoever calls; the suspension comes from the admins, so it reads them.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { broadcastNotification } from './broadcastNotification.js';
import { quietly } from './chatLive.js';
import { isNotThereYet, readGroupSwitches } from './chatSwitches.js';
import { confirmedOf } from './chatAge.js';
import { must } from './support.js';
import { getOptedOutPlayerIds } from './notificationPrefs.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { signalNotifications } from './notificationSignal.js';
import { isInside, wasKicked } from './roomProgress.js';
import {
  GROUP_INVITES_ROUTE, GROUP_LIST_ROUTE, GROUP_TITLES, groupAddedText, groupCardText, groupInviteText, groupMessagesText, groupRemovedText, groupRequestsText, groupRoute, groupSuspendedText,
  type GroupNotificationText,
} from './groupNotificationText.js';

/** Many requests in a short while are one notification for each admin. */
export const REQUESTS_EVERY_MS = 30 * 60_000;
/** Above this many players one signal would go to everybody's channel (notificationSignal.ts). */
const SIGNAL_CHUNK = 20;

interface Told { text: GroupNotificationText; route: string; type: string; tag: string; replaces?: boolean; push?: string }

const rowsOf = (text: GroupNotificationText, ids: number[]) =>
  ({ receiver_id: ids.map(String), title: text.title, body: text.body });

/** Before SQL 50 nobody turned them off. */
async function turnedOff(ids: number[]): Promise<number[]> {
  const { data, error } = await supabaseAdmin.from('group_player_settings').select('player_id').eq('notify', false).in('player_id', ids);
  if (error && !isNotThereYet(error.code)) throw error;
  return (data || []).map((r: any) => Number(r.player_id));
}

const erase = (text: GroupNotificationText, ids: number[]) => {
  const row = rowsOf(text, ids);
  return must<any[]>(supabaseAdmin.from('notifications').delete().eq('title', row.title).eq('body', row.body).in('receiver_id', row.receiver_id).select('id'));
};

const signalEach = (ids: number[]) =>
  Promise.all(Array.from({ length: Math.ceil(ids.length / SIGNAL_CHUNK) }, (_, i) => signalNotifications(ids.slice(i * SIGNAL_CHUNK, (i + 1) * SIGNAL_CHUNK))));

async function tell(players: number[], { text, route, type, tag, replaces, push }: Told): Promise<void> {
  // Only to who confirmed the age of the chat
  const wanted = await confirmedOf([...new Set(players)]);
  if (!wanted.length) return;
  const [friendsOff, groupsOff] = await Promise.all([getOptedOutPlayerIds('friends', supabaseAdmin), turnedOff(wanted)]);
  const ids = wanted.filter((id) => !friendsOff.has(id) && !groupsOff.includes(id));
  if (!ids.length) return;
  if (replaces) await erase(text, ids);
  const rows = ids.map((id) => ({ ...text, receiver_id: String(id), is_read: false }));
  const { error } = await supabaseAdmin.from('notifications').insert(rows.map((r) => ({ ...r, target_url: route, sender_role: 'SYSTEM', sender_name: 'تطبيق متين' })));
  // A database without those columns: the app finds the screen from the text (notificationRouting.ts)
  if (error && isNotThereYet(error.code)) await must(supabaseAdmin.from('notifications').insert(rows));
  else if (error) throw error;
  await Promise.all([
    signalEach(ids),
    broadcastNotification({
      title: push ?? text.title, body: text.body, targetUrl: route, receiverIds: ids.map(String), preferenceCategory: 'friends',
      metadata: { type, route }, savedNotification: { saved: true }, tag,
    }),
  ]);
}

/** repliedTo: who wrote the message that this one answers. */
export const notifyGroupMessage = (groupId: number, senderId: number, repliedTo: number | null): Promise<void> => quietly('group notification', async () => {
  const claimed = await must<any[]>(supabaseAdmin.rpc('group_claim_notifications', { p_group: groupId, p_sender: senderId, p_reply_to: repliedTo }));
  const ids = (claimed || []).map((r: any) => Number(r?.group_claim_notifications ?? r));
  if (!ids.length) return;
  const name = await nameOf(groupId);
  // On the phone under the name of the app, like a message of a friend
  if (name) await tell(ids, { text: groupMessagesText(name), route: groupRoute(groupId), type: 'GROUP_MESSAGE', tag: `group_${groupId}`, replaces: true, push: 'متين' });
});
/**
 * A challenge card: who calls, and the group. The same members as for a message, without its five minutes (a card ends in ten, and
 * three are the most in that time), and not who is in the room already or was put out of it, or whom the host blocked: they cannot enter.
 */
export const notifyGroupCard = (groupId: number, hostId: number, roomId: string): Promise<void> => quietly('card notification', async () => {
  const [name, host, room, members, blocks, places, leaving] = await Promise.all([
    nameOf(groupId),
    must<any>(supabaseAdmin.from('players').select('id, name, username').eq('id', hostId).maybeSingle()),
    must<any>(supabaseAdmin.from('rooms').select('playersProgress').eq('id', roomId).maybeSingle()),
    must<any[]>(supabaseAdmin.from('group_members').select('player_id, hidden, muted_until, open_until').eq('group_id', groupId).eq('status', 'active')),
    Promise.all((['blocker_id', 'blocked_id'] as const).map((side) => must<any[]>(supabaseAdmin.from('player_blocks').select('blocker_id, blocked_id').eq(side, hostId)))),
    must<any[]>(supabaseAdmin.from('chat_members').select('conversation_id').eq('player_id', hostId)),
    getPendingDeletionPlayerIds(supabaseAdmin),
  ]);
  const by = String(host?.name || host?.username || '').trim();
  if (!name || !by || !room) return;
  // Blocked the host in the private chat
  const conversations = (places || []).map((p) => p.conversation_id);
  const quiet = conversations.length ? await must<any[]>(supabaseAdmin.from('chat_members').select('player_id').eq('chat_blocked', true).in('conversation_id', conversations)) : [];
  const apart = new Set([hostId, ...blocks.flat().flatMap((b) => [b.blocker_id, b.blocked_id]), ...(quiet || []).map((p) => p.player_id)].map(Number));
  const later = (value: any) => Boolean(value) && (value === 'infinity' || Date.parse(value) > Date.now());
  const ids = (members || []).filter((m) => !m.hidden && !later(m.muted_until) && !later(m.open_until)).map((m) => Number(m.player_id))
    .filter((id) => !apart.has(id) && !leaving.has(id) && !isInside(room.playersProgress, id) && !wasKicked(room.playersProgress, id));
  await tell(ids, { text: groupCardText(by, name), route: groupRoute(groupId), type: 'GROUP_CARD', tag: `group_card_${groupId}`, replaces: true, push: 'متين' });
});
const nameOf = async (groupId: number): Promise<string | undefined> =>
  (await must<any>(supabaseAdmin.from('groups').select('name').eq('id', groupId).maybeSingle()))?.name;

/** The group is in front of this player: what the bell says of its messages is over. */
export const forgetGroupMessages = (me: number, name: string): Promise<void> => quietly('group notification', async () => {
  if ((await erase(groupMessagesText(name), [me]))?.length) await signalNotifications([me]);
});

/** The chat was closed for this player: nothing of the groups stays in the bell. */
export const forgetGroupNotifications = (me: number): Promise<void> => quietly('group notification', async () => {
  const gone = await must<any[]>(supabaseAdmin.from('notifications').delete().eq('receiver_id', String(me)).in('title', [...GROUP_TITLES]).select('id'));
  if (gone?.length) await signalNotifications([me]);
});

/** added: in at once, without being asked. */
export const notifyInvited = (groupId: number, inviterId: number, playerId: number, added: boolean): Promise<void> => quietly('group notification', async () => {
  const [name, inviter] = await Promise.all([
    nameOf(groupId), must<any>(supabaseAdmin.from('players').select('id, name, username').eq('id', inviterId).maybeSingle()),
  ]);
  const by = String(inviter?.name || inviter?.username || '').trim();
  if (!name || !by) return;
  await tell([playerId], {
    text: added ? groupAddedText(by, name) : groupInviteText(by, name), route: added ? groupRoute(groupId) : GROUP_INVITES_ROUTE,
    type: added ? 'GROUP_ADDED' : 'GROUP_INVITE', tag: `group_invite_${groupId}`, replaces: true,
  });
});

/** Out of the group by its leader or an admin. */
export const notifyRemoved = (groupId: number, playerId: number): Promise<void> => quietly('group notification', async () => {
  const name = await nameOf(groupId);
  if (name) await tell([playerId], { text: groupRemovedText(name), route: GROUP_LIST_ROUTE, type: 'GROUP_REMOVED', tag: `group_${groupId}`, replaces: true });
});

/** Stopped by the administration. */
export const notifySuspended = (groupId: number): Promise<void> => quietly('group notification', async () => {
  if (!(await readGroupSwitches()).groups) return;
  const [name, members] = await Promise.all([
    nameOf(groupId), must<any[]>(supabaseAdmin.from('group_members').select('player_id').eq('group_id', groupId).eq('status', 'active')),
  ]);
  if (name) await tell((members || []).map((m) => Number(m.player_id)), { text: groupSuspendedText(name), route: groupRoute(groupId), type: 'GROUP_SUSPENDED', tag: `group_${groupId}`, replaces: true });
});

/** To those who may answer it, unless they muted or hid the group (a link refuses who one of them blocked). One that was made earlier is not told again. */
export const notifyJoinRequest = (linkHash: string, playerId: number): Promise<void> => quietly('group notification', async () => {
  const link = await must<any>(supabaseAdmin.from('group_links').select('group_id').eq('token_hash', linkHash).maybeSingle());
  const groupId = Number(link?.group_id);
  if (!groupId) return;
  const [group, request, staff] = await Promise.all([
    must<any>(supabaseAdmin.from('groups').select('name, settings').eq('id', groupId).maybeSingle()),
    must<any>(supabaseAdmin.from('group_join_requests').select('created_at').eq('group_id', groupId).eq('player_id', playerId).eq('status', 'pending').maybeSingle()),
    must<any[]>(supabaseAdmin.from('group_members').select('player_id, role, muted_until, hidden').eq('group_id', groupId).eq('status', 'active').in('role', ['leader', 'admin'])),
  ]);
  if (!group?.name || !request || Date.parse(request.created_at) < Date.now() - 60_000) return;
  const text = groupRequestsText(group.name);
  const ids = (staff || []).filter((m) => (m.role === 'leader' || group.settings?.link !== 'leader') && !m.hidden
    && !(m.muted_until && Date.parse(m.muted_until) > Date.now())).map((m) => Number(m.player_id));
  if (!ids.length) return;
  const row = rowsOf(text, ids);
  const told = await must<any[]>(supabaseAdmin.from('notifications').select('receiver_id').eq('title', row.title).eq('body', row.body)
    .in('receiver_id', row.receiver_id).gt('created_at', new Date(Date.now() - REQUESTS_EVERY_MS).toISOString()));
  const known = new Set((told || []).map((r) => Number(r.receiver_id)));
  await tell(ids.filter((id) => !known.has(id)), { text, route: groupRoute(groupId), type: 'GROUP_REQUEST', tag: `group_requests_${groupId}`, replaces: true });
});
