/**
 * What is done to a message of a group: a reaction, pinning, deleting, forwarding. See groups.ts.
 * The place, the role, the suspension and the limits are checked in the functions of SQL 46, under the lock of the group.
 */
import type { VercelResponse } from '@vercel/node';
import { CHAT_REACTIONS, forwardTo, readTargets, type Answer, type GroupTarget } from './chat.js';
import { CARD_NOT_FORWARDED, IMAGE_NOT_FORWARDED, POLL_NOT_FORWARDED, VOICE_NOT_FORWARDED, readContent, type ChatContent } from './chatContent.js';
import { afterAnswer } from './chatLive.js';
import { isNotThereYet, readGroupSwitches } from './chatSwitches.js';
import { positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, callGroup, refuse, signalGroup, type Place } from './groupCommon.js';
import { deliverToGroup, oneMessage, openGroup } from './groupMessages.js';

/** Calls one function of SQL 46 with the group, the player and the message, and tells the others when something changed. */
async function change(res: VercelResponse, groupValue: unknown, seqValue: unknown, call: (groupId: number, seq: number) => Promise<any>) {
  const groupId = positive(groupValue);
  const seq = positive(seqValue);
  if (!groupId || !seq) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const result = await call(groupId, seq);
  if (result?.status !== 'ok') return refuse(res, result);
  if (result.changed) await afterAnswer(signalGroup(groupId));
  return res.status(200).json({ success: true });
}
const bad = (res: VercelResponse) => res.status(400).json({ error: GROUP_MSG.badRequest });

/** 0 takes it back. */
export function reactInGroup(me: number, input: any, res: VercelResponse) {
  const reaction = input?.reaction;
  if (!Number.isInteger(reaction) || reaction < 0 || reaction > CHAT_REACTIONS) return bad(res);
  return change(res, input.groupId, input.seq, (p_group, p_seq) => callGroup('group_react', { p_group, p_player: me, p_seq, p_reaction: reaction }));
}
export function pinInGroup(me: number, input: any, res: VercelResponse) {
  if (typeof input?.pinned !== 'boolean') return bad(res);
  return change(res, input.groupId, input.seq, (p_group, p_seq) => callGroup('group_pin_message', { p_group, p_actor: me, p_seq, p_pinned: input.pinned, p_limits: GROUP_LIMITS }));
}
export const hideInGroup = (me: number, input: any, res: VercelResponse) =>
  change(res, input?.groupId, input?.seq, (p_group, p_seq) => callGroup('group_hide_message', { p_group, p_player: me, p_seq }));
/** The encrypted copy is kept for 72 hours in the same step, for a report. No route reads it to a player. */
export const deleteInGroup = (me: number, input: any, res: VercelResponse) =>
  change(res, input?.groupId, input?.seq, (p_group, p_seq) => callGroup('group_delete_message', { p_group, p_actor: me, p_seq }));

/** From a group to friends and other groups. The text comes from the database, and neither the group nor the writer is told. */
export async function forwardFromGroup(me: number, { group }: Place, input: any, res: VercelResponse) {
  const seq = positive(input?.seq);
  const targets = readTargets(me, input?.to, true);
  if (!seq || !targets) return bad(res);
  // What the administration stopped is not spread from here
  if (group.suspended_at) return refuse(res, { status: 'suspended' });
  const row = await oneMessage(me, Number(group.id), seq);
  if (row?.kind === 'poll' && !row.deleted_at) return res.status(403).json(POLL_NOT_FORWARDED);
  if (!row || row.kind !== 'text' || row.deleted_at) return refuse(res, { status: 'no_message' });
  const opened = openGroup(row.body, Number(group.id), Number(row.sender_id));
  const content = opened === null ? null : readContent(opened);
  if (!content) throw new Error('the forwarded message did not open');
  if (content.card) return res.status(403).json(CARD_NOT_FORWARDED);
  if (content.image || content.imageRemoved) return res.status(403).json(IMAGE_NOT_FORWARDED);
  if (content.voice || content.voiceRemoved) return res.status(403).json(VOICE_NOT_FORWARDED);
  return res.status(200).json({ results: await forwardTo(me, targets, content, deliverToGroup) });
}

/** From a private conversation (chat-forward): here the switch of the groups was not looked at yet. */
export async function forwardToGroup(me: number, target: GroupTarget, content: ChatContent): Promise<Answer> {
  const hidden = { status: 403, body: { code: 'GROUPS_HIDDEN', error: GROUP_MSG.hidden } };
  if (!(await readGroupSwitches()).groups) return hidden;
  try {
    return await deliverToGroup(me, target, content);
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return hidden;
    throw e;
  }
}
