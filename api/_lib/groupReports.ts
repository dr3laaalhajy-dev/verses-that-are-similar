/**
 * Reporting from a group: a message, a member, or the group itself (SQL 47). See groups.ts.
 * What is kept as evidence is copied inside the database, still encrypted: nothing the device says about a message is read.
 * Nobody in the group is told, and no answer says who reported.
 * Who left, was removed, or was in a deleted group can report for 72 hours what they saw while they were in it:
 * an admin who removes a member does not stop their report.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { readContent } from './chatContent.js';
import { UNREADABLE_TEXT } from './chatCrypto.js';
import { must, positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, blockedBy, callGroup, people, playerId, refuse } from './groupCommon.js';
import { openGroup, readableSince } from './groupMessages.js';
import { MSG as SAFETY_MSG, REPORT_NOTE_MAX, cleanReportNote, isImageReason, isReportReason, isVoiceReason } from './playerSafety.js';
import { noteChildReport } from './chatAutoStop.js';
import { keepReportedGroupFile, mayFitReason } from './groupImages.js';

/** The same number is written in group_report. */
export const REPORT_AFTER_HOURS = 72;
const AFTER_MS = REPORT_AFTER_HOURS * 60 * 60 * 1000;
const PAST_MESSAGES = 50;
const KINDS = ['message', 'member', 'group'];

export async function reportInGroup(me: number, input: any, res: VercelResponse) {
  const bad = (error: string) => res.status(400).json({ error });
  const groupId = positive(input?.groupId);
  const kind = input?.kind;
  const seq = kind === 'message' ? positive(input.seq) : null;
  const target = kind === 'member' ? playerId(input.playerId) : null;
  if (!groupId || !KINDS.includes(kind) || (kind === 'message' && !seq) || (kind === 'member' && !target)) return bad(GROUP_MSG.badRequest);
  const ofFile = kind === 'message' && (isImageReason(input.reason) || isVoiceReason(input.reason));
  if (!ofFile && !isReportReason(input.reason)) return bad(SAFETY_MSG.badReason);
  const note = cleanReportNote(input.note);
  if (note && [...note].length > REPORT_NOTE_MAX) return bad(SAFETY_MSG.noteTooLong);
  if (ofFile && !(await mayFitReason(input.reason, me, groupId, seq!))) return bad(isImageReason(input.reason) ? SAFETY_MSG.notAnImage : SAFETY_MSG.notAVoice);
  const result = await callGroup('group_report', {
    p_reporter: me, p_group: groupId, p_kind: kind, p_seq: seq, p_target: target, p_reason: input.reason, p_note: note, p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'ok') return refuse(res, result, { rate_limited: GROUP_MSG.reportRate });
  // Its file is copied before the answer: nothing runs for sure after it
  const reported = kind === 'message' ? await keepReportedGroupFile(me, groupId, seq!) : null;
  if (reported && input.reason === 'child_danger') await noteChildReport(reported);
  return res.status(200).json({ success: true, message: SAFETY_MSG.reported });
}

interface Past { mine: any; group: any; endedAt: string; how: 'left' | 'removed' | 'deleted' }
/** The groups this player is out of since less than 72 hours. Being banned is said as being removed, like everywhere. */
async function recentlyOut(me: number, groupId: number | null): Promise<Past[]> {
  const since = new Date(Date.now() - AFTER_MS).toISOString();
  let query = supabaseAdmin.from('group_members').select('*').eq('player_id', me);
  if (groupId) query = query.eq('group_id', groupId);
  const seats = (await must<any[]>(query) || []).filter((m) => m.status === 'active' || Date.parse(m.ended_at) > Date.parse(since));
  if (!seats.length) return [];
  const groups = await must<any[]>(supabaseAdmin.from('groups').select('*').in('id', seats.map((m) => m.group_id))) || [];
  return seats.flatMap((mine): Past[] => {
    const group = groups.find((g) => Number(g.id) === Number(mine.group_id));
    if (!group || (group.deleted_at && Date.parse(group.deleted_at) <= Date.parse(since))) return [];
    if (mine.status !== 'active') return [{ mine, group, endedAt: mine.ended_at, how: mine.status === 'left' ? 'left' : 'removed' }];
    return group.deleted_at ? [{ mine, group, endedAt: group.deleted_at, how: 'deleted' }] : [];
  }).sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
}

/** Without groupId: those groups. With it: the last messages of others this player saw in it, and who was there, to choose what to report. */
export async function pastGroups(me: number, input: any, res: VercelResponse) {
  const asked = input?.groupId !== undefined && input.groupId !== '';
  const groupId = asked ? positive(input.groupId) : null;
  if (asked && !groupId) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const past = await recentlyOut(me, groupId);
  const shown = ({ group, endedAt, how }: Past) => ({
    groupId: Number(group.id), name: group.name, icon: group.icon, color: group.color, how, until: new Date(Date.parse(endedAt) + AFTER_MS).toISOString(),
  });
  if (!groupId) return res.status(200).json({ past: past.map(shown) });
  const [one] = past;
  if (!one) return refuse(res, { status: 'not_found' });
  const { mine, group } = one;
  const [blocked, found, seats] = await Promise.all([
    blockedBy(me),
    must<any[]>(supabaseAdmin.from('group_messages').select('*').eq('group_id', groupId).neq('kind', 'system').neq('sender_id', me)
      .gt('seq', Number(mine.from_seq)).lte('seq', Number(mine.until_seq ?? group.last_seq)).gte('created_at', readableSince())
      .order('seq', { ascending: false }).limit(PAST_MESSAGES)),
    must<any[]>(supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).neq('player_id', me)),
  ]);
  const messages = (found || []).filter((m) => !blocked.includes(Number(m.sender_id))).reverse();
  const together = (seats || []).filter((m) => (!m.ended_at || Date.parse(m.ended_at) >= Date.parse(mine.joined_at)) && Date.parse(m.joined_at) <= Date.parse(one.endedAt));
  return res.status(200).json({
    ...shown(one),
    messages: messages.map((m) => {
      const base = { seq: Number(m.seq), senderId: Number(m.sender_id), createdAt: m.created_at };
      if (m.deleted_at) return { ...base, body: '', deleted: true };
      const text = openGroup(m.body, groupId, Number(m.sender_id));
      const content = text === null ? null : readContent(text);
      return { ...base, body: content?.text ?? UNREADABLE_TEXT, ...(content?.image ? { image: true } : {}), ...(content?.voice ? { voice: true } : {}) };
    }),
    players: await people([...together.map((m) => m.player_id), ...messages.map((m) => m.sender_id)]),
  });
}
