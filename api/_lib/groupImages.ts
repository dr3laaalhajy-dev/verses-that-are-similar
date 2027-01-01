/**
 * What is of the groups in the images and the voice messages of the chat (stage 7 of docs/chat-images-design.md and of
 * docs/voice-messages-design.md; SQL 52 to 54, 57 to 59). The routes are in chatImages.ts and chatVoice.ts.
 *
 * settings.images and settings.voice of a group: none (also when it is missing), admins or all. Only the leader changes them (groupRoles.ts, SQL 54 and 59).
 * Who may send is decided twice: in chat_media_begin before the upload, and here just before the message is saved.
 * Who may open: an active member who sees the message now, by the rules of its text (group_page), and only while the group is not
 * suspended. The number of the file comes from inside the encrypted text, and its row must be of this group and this sender.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { readContent, type ChatContent } from './chatContent.js';
import { B2Error } from './b2Storage.js';
import { keepEvidence, mediaOf, type Media } from './chatImageEvidence.js';
import { fileRefusal } from './chatMediaSend.js';
import { placeIn, type Place } from './groupCommon.js';
import { oneMessage, openGroup } from './groupMessages.js';
import type { GroupTarget } from './chat.js';
import { isImageReason, isVoiceReason } from './playerSafety.js';
import { must } from './support.js';

export type WhoSends = 'none' | 'admins' | 'all';
/** The name of the setting, and of the answers of chat_media_begin. */
const NAME = { image: 'images', voice: 'voice' } as const;
export const whoSends = (media: Media, group: any): WhoSends => { const set = group?.settings?.[NAME[media]]; return set === 'admins' || set === 'all' ? set : 'none'; };
/** The words of chat_media_begin. null: this member may send files of this kind here. */
export function whyNoFile(media: Media, { group, mine }: Place): `${'images' | 'voice'}_${'closed' | 'admins'}` | null {
  const who = whoSends(media, group);
  return who === 'none' ? `${NAME[media]}_closed` : who === 'admins' && mine.role === 'member' ? `${NAME[media]}_admins` : null;
}

export interface GroupFile { row: any; content: ChatContent }
/** The row of the file inside this message of the group, or null. message: with its sender_id, client_id and encrypted body. */
async function fileIn(media: Media, groupId: number, message: any): Promise<GroupFile | null> {
  const sender = Number(message.sender_id);
  const opened = message.body ? openGroup(message.body, groupId, sender) : null;
  const content = opened === null ? null : readContent(opened);
  const id = content?.[media]?.id;
  if (!content || !id || !message.client_id) return null;
  const row = await must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', id).maybeSingle());
  return row && mediaOf(row) === media && row.kind === 'live' && Number(row.sender_id) === sender && row.client_id === message.client_id && Number(row.group_id) === groupId
    && row.friend_id == null && row.version_id && !row.dropped ? { row, content } : null;
}
const saved = (groupId: number, seq: number) =>
  must<any>(supabaseAdmin.from('group_messages').select('seq, sender_id, client_id, kind, body').eq('group_id', groupId).eq('seq', seq).maybeSingle());

/**
 * The file of a message this member sees now. null, all the same: not a member any more, not there, of another kind. suspended: the group is.
 * reveal: the leader or an admin asked to see a message of a player they blocked, as for its text.
 */
export async function groupFileToOpen(media: Media, me: number, groupId: number, seq: number, reveal: boolean): Promise<GroupFile | 'suspended' | null> {
  const place = await placeIn(groupId, me);
  if (!place) return null;
  if (place.group.suspended_at) return 'suspended';
  const [seen, message] = await Promise.all([oneMessage(me, groupId, seq), saved(groupId, seq)]);
  if (!seen || seen.deleted_at || !message || (seen.from_blocked && !reveal)) return null;
  return fileIn(media, groupId, message);
}

/**
 * Just before the message is saved, after an upload that takes seconds: fileRefusal, and is the group still open to it?
 * The mute, the slow mode and the rate are in group_send.
 */
export async function groupFileRefusal(media: Media, me: number, { groupId, clientId }: GroupTarget, id: string): Promise<string | null> {
  const [why, place] = await Promise.all([fileRefusal(media, me, clientId, { groupId }, id), placeIn(groupId, me)]);
  if (why) return why;
  if (!place) return 'not_found';
  return place.group.suspended_at ? 'suspended' : whyNoFile(media, place);
}

/** The copy of a message deleted for all, kept 72 hours. */
const deletedBody = async (groupId: number, seq: number): Promise<string | null> =>
  (await must<any>(supabaseAdmin.from('group_deleted_texts').select('body').eq('group_id', groupId).eq('seq', seq).maybeSingle()))?.body ?? null;

/**
 * For the reasons that are of images or of voice messages only: is this message of the kind its reason is about? true also for a message this player could never see: group_report refuses that
 * report itself, in the words it has for everyone, so nothing is told of it here.
 */
export async function mayFitReason(reason: unknown, me: number, groupId: number, seq: number): Promise<boolean> {
  const [seat, message] = await Promise.all([
    must<any>(supabaseAdmin.from('group_members').select('*').eq('group_id', groupId).eq('player_id', me).maybeSingle()), saved(groupId, seq),
  ]);
  if (!seat || !message || message.kind === 'system' || seq <= Number(seat.from_seq) || (seat.until_seq != null && seq > Number(seat.until_seq))) return true;
  const body = message.body ?? await deletedBody(groupId, seq);
  // Its copy is gone: refused there too
  if (!body) return true;
  const opened = openGroup(body, groupId, Number(message.sender_id));
  const content = opened === null ? null : readContent(opened);
  return content?.image ? isImageReason(reason) : content?.voice ? isVoiceReason(reason) : false;
}

/** After group_report saved the report, from the text it copied. Never throws: the report is there without its file too. Answers whose message it is. */
export async function keepReportedGroupFile(me: number, groupId: number, seq: number): Promise<number | null> {
  let sender: number | null = null;
  try {
    const report = await must<any>(supabaseAdmin.from('group_reports').select('id').eq('reporter_id', me).eq('group_id', groupId).eq('kind', 'message').eq('seq', seq).maybeSingle());
    if (!report) return null;
    const [copy, message] = await Promise.all([
      must<any>(supabaseAdmin.from('group_report_messages').select('sender_id, body').eq('report_id', report.id).eq('is_reported', true).maybeSingle()), saved(groupId, seq),
    ]);
    sender = Number(copy?.sender_id) || null;
    const from = copy && message ? { ...copy, client_id: message.client_id } : null;
    const found = from && (await fileIn('image', groupId, from) ?? await fileIn('voice', groupId, from));
    if (found) await keepEvidence(report.id, found.row.id, 'group');
  } catch (e: any) {
    console.error(`[chatImages] the file of a group report waits for its copy (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
  }
  return sender;
}
