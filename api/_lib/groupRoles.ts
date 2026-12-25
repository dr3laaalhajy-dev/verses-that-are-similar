/**
 * Looking after a group: its name and settings, the admins, muting a member, the banned (SQL 44). See groups.ts.
 * Who may do what is decided in the database, under the lock of the group: a request that was sent a moment before
 * its player stopped being an admin is refused. Removing, banning, passing the lead on and deleting are in SQL 43.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { must, positive } from './support.js';
import { GROUP_COLORS, GROUP_ICONS, GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, callGroup, cleanDescription, cleanName, people, playerId, refuse, signalGroup, type Place } from './groupCommon.js';

const bad = (res: VercelResponse, error: string = GROUP_MSG.badRequest) => res.status(400).json({ error });
const within = (value: unknown, max: number) => value === undefined || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max);

/** Only what was sent changes. */
export async function updateGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  if (!groupId || !within(input.icon, GROUP_ICONS) || !within(input.color, GROUP_COLORS)) return bad(res);
  const name = input.name === undefined ? { text: null } : cleanName(input.name);
  if ('error' in name) return bad(res, name.error);
  const description = input.description === undefined ? { text: null } : cleanDescription(input.description);
  if ('error' in description) return bad(res, description.error);
  const result = await callGroup('group_update', {
    p_group: groupId, p_actor: me, p_name: name.text, p_description: description.text, p_icon: input.icon ?? null, p_color: input.color ?? null, p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'ok') return refuse(res, result);
  await signalGroup(groupId);
  return res.status(200).json({ success: true });
}

/** The settings a group can have, the first of each being the one of a group that never changed it. The same as in group_settings_set. */
export const GROUP_SETTINGS = { write: ['all', 'admins'], add: ['admins', 'all'], slow: [0, 10, 30, 60], join: ['direct', 'approve'], edit: ['admins', 'leader'], link: ['admins', 'leader'] } as const;
type SettingName = keyof typeof GROUP_SETTINGS;
const NAMES = Object.keys(GROUP_SETTINGS) as SettingName[];
const allowed = (name: SettingName, value: unknown) => (GROUP_SETTINGS[name] as readonly unknown[]).includes(value);
export const settingsOf = (saved: any): Record<SettingName, string | number> =>
  Object.fromEntries(NAMES.map((name) => [name, allowed(name, saved?.[name]) ? saved[name] : GROUP_SETTINGS[name][0]])) as Record<SettingName, string | number>;

/** join: how a link lets in, for who may have the link. */
export async function saveGroupSettings(me: number, input: any, links: boolean, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const sent = NAMES.filter((name) => input?.[name] !== undefined);
  if (!groupId || sent.length === 0 || sent.some((name) => !allowed(name, input[name]))) return bad(res);
  if (sent.includes('join') && !links) return res.status(403).json({ code: 'GROUP_LINKS_OFF', error: GROUP_MSG.linksOff });
  const result = await callGroup('group_settings_set', {
    p_group: groupId, p_actor: me, p_patch: Object.fromEntries(sent.map((name) => [name, input[name]])), p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'ok') return refuse(res, result);
  await signalGroup(groupId);
  return res.status(200).json({ success: true, settings: settingsOf(result.settings) });
}

/** What is done to one member. null: a bad request. */
function onMember(me: number, input: any): { groupId: number; target: number } | null {
  const groupId = positive(input?.groupId);
  const target = playerId(input?.playerId);
  return groupId && target && target !== me ? { groupId, target } : null;
}

export async function setRole(me: number, input: any, res: VercelResponse) {
  const who = onMember(me, input);
  if (!who || (input.role !== 'admin' && input.role !== 'member')) return bad(res);
  const result = await callGroup('group_set_role', { p_group: who.groupId, p_actor: me, p_target: who.target, p_role: input.role, p_limits: GROUP_LIMITS });
  if (result?.status !== 'ok') return refuse(res, result, { not_allowed: GROUP_MSG.cannotAdmin });
  await signalGroup(who.groupId);
  return res.status(200).json({ success: true });
}

/** An hour, 8 hours, a day, a week; 0 lets them write again. The group is not told. */
const MUTE_HOURS: readonly unknown[] = [0, 1, 8, 24, 168];
export async function muteMember(me: number, input: any, res: VercelResponse) {
  const who = onMember(me, input);
  if (!who || !MUTE_HOURS.includes(input.hours)) return bad(res);
  const result = await callGroup('group_member_mute', { p_group: who.groupId, p_actor: me, p_target: who.target, p_hours: input.hours, p_limits: GROUP_LIMITS });
  if (result?.status !== 'ok') return refuse(res, result);
  return res.status(200).json({ success: true, mutedUntil: result.until ?? null });
}

export async function unban(me: number, input: any, res: VercelResponse) {
  const who = onMember(me, input);
  if (!who) return bad(res);
  const result = await callGroup('group_unban', { p_group: who.groupId, p_actor: me, p_target: who.target });
  if (result?.status !== 'ok') return refuse(res, result);
  return res.status(200).json({ success: true });
}

/** For the leader and the admins only: a member is never told that somebody was banned. */
export async function bannedFrom({ group, mine }: Place, res: VercelResponse) {
  if (mine.role === 'member') return refuse(res, { status: 'forbidden' });
  const rows = await must<any[]>(supabaseAdmin.from('group_members').select('player_id, ended_at').eq('group_id', group.id).eq('status', 'banned')
    .order('ended_at', { ascending: false }).limit(200));
  const players = await people(rows.map((r) => r.player_id));
  return res.status(200).json({ banned: rows.flatMap((r) => players[Number(r.player_id)] ?? []) });
}
