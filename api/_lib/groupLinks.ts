/**
 * The invitation link of a group, and the requests that come from it (SQL 44). See groups.ts.
 * Only while row 15 (groupInviteLinks) says so. A link lets nobody in: it makes a request that the leader or an admin
 * answers. group_link_use would let in at once in a group whose saved settings do not say join: approve, so that is
 * written before it is called (approvalOnly), and no route can change it (groupRoles.ts).
 * The token is 24 random bytes. Saved: its SHA-256, to find it, and a copy sealed with the key of the server, so an
 * admin can see the link again. A link that is wrong, stopped, old or of a group that was deleted or stopped, and one
 * used by who was banned, refused or blocked: the same answer. The token is never logged; it travels in the body of a
 * POST, and after # in the address, which a browser does not send.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { openChat, sealChat } from './chatCrypto.js';
import { isNotThereYet } from './chatSwitches.js';
import { must, positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { notifyJoinRequest } from './groupNotifications.js';
import { GROUP_MSG, blockedBy, callGroup, people, refuse, signalGroup, type Place } from './groupCommon.js';

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
/** Tied to the group: moved to another one it does not open. */
const owner = (groupId: number) => `group-link:${groupId}`;
/** How long a link lives, in days. null: until it is stopped. */
const DAYS: readonly unknown[] = [1, 7, 30, null];

/** The leader, and the admins unless the leader kept it to themselves. The database checks again before every change. */
export const mayLink = ({ group, mine }: Place): boolean =>
  !group.suspended_at && (mine.role === 'leader' || (mine.role === 'admin' && group.settings?.link !== 'leader'));

export async function readLink(place: Place, res: VercelResponse) {
  if (!mayLink(place)) return refuse(res, { status: 'forbidden' });
  const groupId = Number(place.group.id);
  const row = await must<any>(supabaseAdmin.from('group_links').select('*').eq('group_id', groupId).is('revoked_at', null).maybeSingle());
  const alive = row && (!row.expires_at || Date.parse(row.expires_at) > Date.now());
  const token = alive ? openChat(row.token_sealed, owner(groupId)) : null;
  // One that does not open (another key) is as good as none: a new one can be made
  return res.status(200).json({ link: token && TOKEN.test(token) ? { token, expiresAt: row.expires_at ?? null } : null });
}

export async function newLink(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const days = input?.days === undefined ? 7 : input.days;
  if (!groupId || !DAYS.includes(days)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const token = randomBytes(24).toString('base64url');
  const result = await callGroup('group_link_set', {
    p_group: groupId, p_actor: me, p_hash: hashOf(token), p_sealed: sealChat(token, owner(groupId)), p_days: days, p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'ok') return refuse(res, result, { rate_limited: GROUP_MSG.linkRate });
  return res.status(200).json({ link: { token, expiresAt: result.expires_at ?? null } });
}

export async function stopLink(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  if (!groupId) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const result = await callGroup('group_link_stop', { p_group: groupId, p_actor: me });
  if (result?.status !== 'ok') return refuse(res, result);
  return res.status(200).json({ success: true });
}

/**
 * The group of this link asks for approval, from now on. Written only over the settings that were read, so a change made
 * at the same moment is not lost. Throws when it could not be written: then the link is not used at all.
 */
async function approvalOnly(hash: string): Promise<void> {
  const link = await must<any>(supabaseAdmin.from('group_links').select('group_id').eq('token_hash', hash).maybeSingle());
  if (!link) return;
  for (let i = 0; i < 5; i++) {
    const group = await must<any>(supabaseAdmin.from('groups').select('settings').eq('id', link.group_id).maybeSingle());
    if (!group || group.settings?.join === 'approve') return;
    await must(supabaseAdmin.from('groups').update({ settings: { ...group.settings, join: 'approve' } })
      .eq('id', link.group_id).eq('settings', JSON.stringify(group.settings)));
  }
  throw new Error('the group could not be made to ask for approval');
}

/** join false: what the link is for, before asking. true: the request. */
export async function useLink(me: number, input: any, join: boolean, res: VercelResponse) {
  const token = typeof input?.token === 'string' ? input.token : '';
  // One that cannot be a token is a wrong link like any other, and is counted like one
  const hash = hashOf(TOKEN.test(token) ? token : `not a token ${me}`);
  await approvalOnly(hash);
  const result = await callGroup('group_link_use', { p_player: me, p_hash: hash, p_join: join, p_limits: GROUP_LIMITS });
  if (join && result?.status === 'requested') await notifyJoinRequest(hash, me);
  if (result?.status === 'already_member') return res.status(200).json({ status: 'member', groupId: Number(result.group_id) });
  if (result?.status === 'ok' || result?.status === 'requested') {
    return res.status(200).json({ status: result.status === 'ok' ? 'open' : 'requested', group: result.group });
  }
  return refuse(res, result, { rate_limited: GROUP_MSG.linkTries });
}

/** Not those of an account that waits for its deletion, nor of a player this admin blocked. */
async function waiting(groupIds: number[], me: number): Promise<any[]> {
  if (!groupIds.length) return [];
  const rows = await must<any[]>(supabaseAdmin.from('group_join_requests').select('*').in('group_id', groupIds).eq('status', 'pending')
    .gt('expires_at', new Date().toISOString()).order('id', { ascending: true }).limit(500));
  if (!rows?.length) return [];
  const ids = [...new Set(rows.map((r) => Number(r.player_id)))];
  const [leaving, blocked, places] = await Promise.all([
    getPendingDeletionPlayerIds(supabaseAdmin), blockedBy(me),
    must<any[]>(supabaseAdmin.from('group_members').select('group_id, player_id, status').in('group_id', groupIds).in('player_id', ids)),
  ]);
  return rows.flatMap((r) => {
    const id = Number(r.player_id);
    const past = places.find((p) => Number(p.group_id) === Number(r.group_id) && Number(p.player_id) === id)?.status;
    // Joined by an invitation meanwhile, or banned
    return leaving.has(id) || blocked.includes(id) || past === 'active' || past === 'banned' ? [] : [{ ...r, past }];
  });
}
/** How many wait in each group, for the list. Before SQL 44, or when it fails: none, and the list goes on. */
export async function requestCounts(groupIds: number[], me: number): Promise<Record<number, number>> {
  try {
    const counts: Record<number, number> = {};
    for (const r of await waiting(groupIds, me)) counts[Number(r.group_id)] = (counts[Number(r.group_id)] ?? 0) + 1;
    return counts;
  } catch (e: any) {
    if (!isNotThereYet(e?.message)) console.error(`[groups] join requests not counted: ${e?.message}`);
    return {};
  }
}

export async function readRequests(me: number, place: Place, res: VercelResponse) {
  if (!mayLink(place)) return refuse(res, { status: 'forbidden' });
  const rows = await waiting([Number(place.group.id)], me);
  const players = await people(rows.map((r) => r.player_id));
  return res.status(200).json({
    requests: rows.flatMap((r) => {
      const player = players[Number(r.player_id)];
      return player ? [{ requestId: Number(r.id), createdAt: r.created_at, player, ...(r.past === 'removed' ? { wasRemoved: true } : {}) }] : [];
    }),
  });
}

export async function answerRequest(me: number, input: any, res: VercelResponse) {
  const requestId = positive(input?.requestId);
  if (!requestId || typeof input.accept !== 'boolean') return res.status(400).json({ error: GROUP_MSG.badRequest });
  const result = await callGroup('group_request_answer', { p_request: requestId, p_actor: me, p_accept: input.accept, p_limits: GROUP_LIMITS });
  if (result?.status === 'joined') {
    if (!result.again) await signalGroup(Number(result.group_id));
    return res.status(200).json({ success: true });
  }
  if (result?.status === 'declined') return res.status(200).json({ success: true });
  // A request of another group and one that never was: the same answer
  return refuse(res, result?.status === 'not_found' ? { status: 'request_gone' } : result);
}
