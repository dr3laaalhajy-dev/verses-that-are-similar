/**
 * Joining a group: by the invitation of a friend who may add, or at once for a player who lets friends, or anyone, add them.
 * Every check is made in group_invite and group_invite_answer (SQL 43 and 45), and all of them again when the invitation
 * is accepted. A refusal that would tell of a block, a setting, a ban or an earlier refusal is always the same one.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { must, positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, blockedBy, callGroup, people, playerId, refuse, signalGroup } from './groupCommon.js';

/** ask: an invitation. friends: a friend adds me at once. anyone: any player does (SQL 45). nobody: no invitations. */
const WHO_CAN_ADD: readonly unknown[] = ['ask', 'friends', 'anyone', 'nobody'];

export async function inviteToGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const target = playerId(input?.playerId);
  if (!groupId || !target || target === me) return res.status(400).json({ error: GROUP_MSG.badRequest });
  // Also before the columns of the scheduled deletion are there: it is kept elsewhere then
  const leaving = (await getPendingDeletionPlayerIds(supabaseAdmin)).has(target);
  const result = leaving && (await isMember(groupId, me))
    ? { status: 'not_allowed' }
    : await callGroup('group_invite', { p_group: groupId, p_actor: me, p_target: target, p_limits: GROUP_LIMITS });
  if (result?.status === 'invited') return res.status(200).json({ success: true, invited: true });
  if (result?.status === 'joined') {
    await signalGroup(groupId);
    return res.status(200).json({ success: true, added: true });
  }
  return refuse(res, result, { rate_limited: GROUP_MSG.inviteRate });
}
const isMember = async (groupId: number, me: number): Promise<boolean> => Boolean(await must(
  supabaseAdmin.from('group_members').select('player_id').eq('group_id', groupId).eq('player_id', me).eq('status', 'active').maybeSingle()
));

export async function answerInvite(me: number, input: any, res: VercelResponse) {
  const inviteId = positive(input?.inviteId);
  if (!inviteId || typeof input.accept !== 'boolean') return res.status(400).json({ error: GROUP_MSG.badRequest });
  const result = await callGroup('group_invite_answer', { p_invite: inviteId, p_player: me, p_accept: input.accept, p_limits: GROUP_LIMITS });
  if (result?.status === 'joined') {
    await signalGroup(Number(result.group_id));
    return res.status(200).json({ success: true, groupId: Number(result.group_id) });
  }
  if (result?.status === 'declined') return res.status(200).json({ success: true });
  // An invitation of another player, an old one and one that never was: the same answer
  return refuse(res, result?.status === 'not_found' || result?.status === 'not_allowed' ? { status: 'gone' } : result);
}

/** Not those of a player I blocked, nor of an account that waits for its deletion. */
async function waitingFor(me: number): Promise<any[]> {
  const rows = await must<any[]>(supabaseAdmin.from('group_invites').select('*').eq('player_id', me).eq('status', 'pending')
    .gt('expires_at', new Date().toISOString()).order('id', { ascending: false }));
  if (!rows?.length) return [];
  const [blocked, leaving] = await Promise.all([blockedBy(me), getPendingDeletionPlayerIds(supabaseAdmin)]);
  return rows.filter((r) => !blocked.includes(Number(r.inviter_id)) && !leaving.has(Number(r.inviter_id)));
}
export const invitesWaiting = async (me: number): Promise<number> => (await waitingFor(me)).length;

/** The invitations that wait for me, and who may add me. */
export async function myInvites(me: number, res: VercelResponse) {
  const [setting, waiting] = await Promise.all([
    must<any>(supabaseAdmin.from('group_player_settings').select('who_can_add').eq('player_id', me).maybeSingle()),
    waitingFor(me),
  ]);
  const ids = waiting.map((r) => r.group_id);
  const [groups, members, inviters] = ids.length ? await Promise.all([
    must<any[]>(supabaseAdmin.from('groups').select('*').in('id', ids).is('deleted_at', null)),
    must<any[]>(supabaseAdmin.from('group_members').select('group_id').in('group_id', ids).eq('status', 'active')),
    people(waiting.map((r) => r.inviter_id)),
  ]) : [[], [], {}];
  return res.status(200).json({
    whoCanAdd: setting?.who_can_add ?? 'ask',
    invites: waiting.flatMap((r) => {
      const group = groups.find((g) => Number(g.id) === Number(r.group_id));
      const inviter = inviters[Number(r.inviter_id)];
      return group && inviter ? [{
        inviteId: Number(r.id), createdAt: r.created_at, inviter,
        group: { name: group.name, description: group.description, icon: group.icon, color: group.color, members: members.filter((m) => Number(m.group_id) === Number(group.id)).length },
      }] : [];
    }),
  });
}

export async function saveWhoCanAdd(me: number, input: any, res: VercelResponse) {
  if (!WHO_CAN_ADD.includes(input?.whoCanAdd)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  await must(supabaseAdmin.from('group_player_settings')
    .upsert({ player_id: me, who_can_add: input.whoCanAdd, updated_at: new Date().toISOString() }, { onConflict: 'player_id' }));
  return res.status(200).json({ success: true, whoCanAdd: input.whoCanAdd });
}
