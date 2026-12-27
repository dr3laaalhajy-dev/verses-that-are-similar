/**
 * What is of the groups in the images of the chat (docs/chat-images-design.md, stage 7; SQL 52 to 54). The routes are in chatImages.ts.
 *
 * settings.images of a group: none (also when it is missing), admins or all. Only the leader changes it (groupRoles.ts, SQL 54).
 * Who may send is decided twice: in chat_image_begin before the upload, and here just before the message is saved.
 * Who may open: an active member who sees the message now, by the rules of its text (group_page), and only while the group is not
 * suspended. The number of the image comes from inside the encrypted text, and its row must be of this group and this sender.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { readContent } from './chatContent.js';
import { B2Error } from './b2Storage.js';
import { imageStops, keepEvidence } from './chatImageEvidence.js';
import { placeIn, type Place } from './groupCommon.js';
import { oneMessage, openGroup } from './groupMessages.js';
import type { GroupTarget } from './chat.js';
import { must } from './support.js';

export type GroupImages = 'none' | 'admins' | 'all';
export const imagesOf = (group: any): GroupImages => (['admins', 'all'].includes(group?.settings?.images) ? group.settings.images : 'none');
/** The words of chat_image_begin. null: this member may send images here. */
export const whyNoImages = ({ group, mine }: Place): 'images_closed' | 'images_admins' | null =>
  (imagesOf(group) === 'none' ? 'images_closed' : imagesOf(group) === 'admins' && mine.role === 'member' ? 'images_admins' : null);

/** The row of the image inside this message of the group, or null. message: with its sender_id, client_id and encrypted body. */
async function rowOf(groupId: number, message: any): Promise<any | null> {
  const sender = Number(message.sender_id);
  const opened = message.body ? openGroup(message.body, groupId, sender) : null;
  const id = opened === null ? undefined : readContent(opened)?.image?.id;
  if (!id || !message.client_id) return null;
  const row = await must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', id).maybeSingle());
  return row && row.kind === 'live' && Number(row.sender_id) === sender && row.client_id === message.client_id && Number(row.group_id) === groupId
    && row.friend_id == null && row.version_id && !row.dropped ? row : null;
}
const saved = (groupId: number, seq: number) =>
  must<any>(supabaseAdmin.from('group_messages').select('seq, sender_id, client_id, kind, body').eq('group_id', groupId).eq('seq', seq).maybeSingle());

/**
 * The image of a message this member sees now. null, all the same: not a member, not there, not an image. suspended: the group is.
 * reveal: the leader or an admin asked to see a message of a player they blocked, as for its text.
 */
export async function groupImageToOpen(me: number, groupId: number, seq: number, reveal: boolean): Promise<any | 'suspended' | null> {
  const place = await placeIn(groupId, me);
  if (!place) return null;
  if (place.group.suspended_at) return 'suspended';
  const [seen, message] = await Promise.all([oneMessage(me, groupId, seq), saved(groupId, seq)]);
  if (!seen || seen.deleted_at || !message || (seen.from_blocked && !reveal)) return null;
  return rowOf(groupId, message);
}

/**
 * Just before the message is saved, after an upload that takes seconds: is this image the one of this sender, to this group, of this
 * very request, whole and in no message yet? And is the group still open to it? The mute, the slow mode and the rate are in group_send.
 */
export async function groupImageRefusal(me: number, { groupId, clientId }: GroupTarget, imageId: string): Promise<string | null> {
  const mine = (table: string) => must<any[]>(supabaseAdmin.from(table).select('seq').eq('sender_id', me).eq('client_id', clientId).limit(1));
  const [row, inChat, inGroup, place, stops] = await Promise.all([
    must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', imageId).maybeSingle()), mine('chat_messages'), mine('group_messages'), placeIn(groupId, me), imageStops([me]),
  ]);
  if (!row || row.kind !== 'live' || Number(row.sender_id) !== me || row.client_id !== clientId || Number(row.group_id) !== groupId || row.friend_id != null
    || !row.version_id || row.dropped) return 'not_yours';
  if (inChat?.length || inGroup?.length) return 'used';
  if (stops.has(me)) return 'stopped';
  if (!place) return 'not_found';
  return place.group.suspended_at ? 'suspended' : whyNoImages(place);
}

/** The copy of a message deleted for all, kept 72 hours. */
const deletedBody = async (groupId: number, seq: number): Promise<string | null> =>
  (await must<any>(supabaseAdmin.from('group_deleted_texts').select('body').eq('group_id', groupId).eq('seq', seq).maybeSingle()))?.body ?? null;

/**
 * For the two reasons that are of images only. true also for a message this player could never see: group_report refuses that
 * report itself, in the words it has for everyone, so nothing is told of it here.
 */
export async function mayBeImage(me: number, groupId: number, seq: number): Promise<boolean> {
  const [seat, message] = await Promise.all([
    must<any>(supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('player_id', me).maybeSingle()), saved(groupId, seq),
  ]);
  if (!seat || !message || message.kind === 'system' || seq <= Number(seat.from_seq) || (seat.until_seq != null && seq > Number(seat.until_seq))) return true;
  const body = message.body ?? await deletedBody(groupId, seq);
  // Its copy is gone: refused there too
  if (!body) return true;
  const opened = openGroup(body, groupId, Number(message.sender_id));
  return opened !== null && Boolean(readContent(opened)?.image);
}

/** After group_report saved the report, from the text it copied. Never throws: the report is there without its image too. */
export async function keepReportedGroupImage(me: number, groupId: number, seq: number): Promise<void> {
  try {
    const report = await must<any>(supabaseAdmin.from('group_reports').select('id').eq('reporter_id', me).eq('group_id', groupId).eq('kind', 'message').eq('seq', seq).maybeSingle());
    if (!report) return;
    const [copy, message] = await Promise.all([
      must<any>(supabaseAdmin.from('group_report_messages').select('sender_id, body').eq('report_id', report.id).eq('is_reported', true).maybeSingle()), saved(groupId, seq),
    ]);
    const row = copy && message ? await rowOf(groupId, { ...copy, client_id: message.client_id }) : null;
    if (row) await keepEvidence(report.id, row.id, 'group');
  } catch (e: any) {
    console.error(`[chatImages] the image of a group report waits for its copy (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
  }
}
