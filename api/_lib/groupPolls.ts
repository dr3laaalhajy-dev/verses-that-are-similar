/**
 * The polls of a group: making one, voting, closing. See groups.ts and SQL 49.
 * The question and the options are the text of a message, encrypted like any other (chatContent.ts): it is answered,
 * pinned, deleted and reported as a message. Never forwarded: its votes belong to this group.
 * Who voted for what is told to nobody, the leader neither: the answers hold numbers, and the choices of who asks.
 */
import type { VercelResponse } from '@vercel/node';
import { cleanChatBody } from './chat.js';
import {
  POLL_DURATIONS, POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_OPTION_MAX, POLL_QUESTION_MAX, pollLabel, pollLine, samePollOption, type PollText,
} from './chatContent.js';
import { cleanUuid, positive } from './support.js';
import { GROUP_MSG, callGroup, refuse, signalGroup } from './groupCommon.js';
import { deliverToGroup, pollResults } from './groupMessages.js';

const line = (value: unknown): string => pollLine(cleanChatBody(value));
/** By character, not by UTF-16 unit. The database sees only the encrypted text, so this is the one check of the lengths. */
const fits = (text: string, max: number): boolean => text !== '' && [...text].length <= max;

export function cleanPoll(input: any): PollText | { error: string } {
  const question = line(input?.question);
  if (!fits(question, POLL_QUESTION_MAX)) return { error: GROUP_MSG.pollQuestion };
  const given: unknown[] = Array.isArray(input.options) ? input.options : [];
  if (given.length < POLL_OPTIONS_MIN || given.length > POLL_OPTIONS_MAX) return { error: GROUP_MSG.pollOptions };
  const options = given.map(line);
  if (!options.every((o) => fits(o, POLL_OPTION_MAX))) return { error: GROUP_MSG.pollOptions };
  if (options.some((o, i) => options.slice(0, i).some((before) => samePollOption(before, o)))) return { error: GROUP_MSG.pollRepeated };
  return { question, options };
}

export async function createPoll(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const clientId = cleanUuid(input?.clientId);
  if (!groupId || !clientId || typeof input.multiple !== 'boolean' || !POLL_DURATIONS.includes(input.duration)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const poll = cleanPoll(input);
  if ('error' in poll) return res.status(400).json({ error: poll.error });
  const answer = await deliverToGroup(me, { groupId, clientId }, { text: pollLabel(poll), poll }, undefined, undefined, {
    p_options: poll.options.length, p_multiple: input.multiple, p_duration: input.duration,
  });
  if (answer.status !== 200) return res.status(answer.status).json(answer.body);
  return res.status(200).json({ ...answer.body, polls: await pollResults(me, groupId, [answer.body.message.seq]) });
}

/** After a vote or a closing: an empty signal to the others when something changed, and how the poll stands to this player. Never a notification. */
async function changed(me: number, groupId: number, seq: number, result: any, res: VercelResponse) {
  if (result?.status !== 'ok') return refuse(res, result);
  const [polls] = await Promise.all([pollResults(me, groupId, [seq]), result.changed ? signalGroup(groupId) : null]);
  return res.status(200).json({ success: true, polls });
}

/** choices: all of them now, not what was added. An empty list takes the vote back. */
export async function voteInPoll(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const seq = positive(input?.seq);
  const choices: unknown = input?.choices;
  if (!groupId || !seq || !Array.isArray(choices) || choices.length > POLL_OPTIONS_MAX || new Set(choices).size !== choices.length
    || !choices.every((c) => Number.isInteger(c) && c >= 1 && c <= POLL_OPTIONS_MAX)) return res.status(400).json({ error: GROUP_MSG.badRequest });
  return changed(me, groupId, seq, await callGroup('group_vote', { p_group: groupId, p_player: me, p_seq: seq, p_choices: choices }), res);
}

export async function closePoll(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const seq = positive(input?.seq);
  if (!groupId || !seq) return res.status(400).json({ error: GROUP_MSG.badRequest });
  return changed(me, groupId, seq, await callGroup('group_poll_close', { p_group: groupId, p_actor: me, p_seq: seq }), res);
}
