/**
 * The image or the recording of a reported message, and who is stopped from sending images (docs/chat-images-design.md, stage 6; SQL 52 and 53).
 * For the messages of a group: groupImages.ts.
 * Without anything of chat.ts, which uses this file.
 *
 * The report is saved first. Then the file is copied inside B2, still encrypted, to evidence/: the original can then be
 * deleted with its message. A copy that failed is tried again in the night (chatImageCleanup.ts) and when an admin opens it.
 * Which image it is comes from inside the encrypted text of the message, never from the app, and is checked like an opening.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { openChat } from './chatCrypto.js';
import { readContent, type ChatContent } from './chatContent.js';
import { isNotThereYet } from './chatSwitches.js';
import { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, copyFile, deleteFile, getPart } from './b2Storage.js';
import { openImagePart, partRange } from './chatImageCrypto.js';
import { openVoice } from './chatVoiceCrypto.js';
import { must } from './support.js';

/** So many different players, each with an open report "a child in danger", from the chat or a group: the images of the player stop until the review. */
export const CHILD_REPORTS_TO_STOP = 2;
const CHILD = 'child_danger';

export type Media = 'image' | 'voice';
/** Before SQL 57 every row is of an image. */
export const mediaOf = (row: any): Media => row.media ?? 'image';

/** The row of the file this message points to, if it is of this kind, and what the message says; or null. message: one this player can see. other: the player at the other side. */
export async function fileOfMessage(media: Media, me: number, other: number, message: any): Promise<{ row: any; content: ChatContent } | null> {
  const sender = Number(message.sender_id);
  const opened = openChat(message.body, sender);
  const content = opened === null ? null : readContent(opened);
  const id = content?.[media]?.id;
  if (!content || !id) return null;
  const row = await must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', id).maybeSingle());
  const to = sender === me ? other : me;
  return row && mediaOf(row) === media && row.kind === 'live' && Number(row.sender_id) === sender && row.client_id === message.client_id && Number(row.friend_id) === to
    && row.group_id == null && row.version_id && !row.dropped ? { row, content } : null;
}

/** Copies the file and records it. A copy that is not recorded is deleted: nothing would ever delete it. */
export async function copyEvidence(db: any, evidenceId: string, sourceId: string, version: string): Promise<void> {
  const name = EVIDENCE_PREFIX + evidenceId;
  const copy = await copyFile(LIVE_PREFIX + sourceId, version, name);
  const { data, error } = await db.rpc('chat_image_kept', { p_evidence: evidenceId, p_version: copy });
  if (!error && data === true) return;
  await deleteFile(name, copy);
  throw new Error(String(error?.code || 'not kept'));
}

/** kept: the copy is there. gone: no file is left to copy. Throws when it did not work this time. */
export async function keepEvidence(reportId: string, imageId: string, kind: 'chat' | 'group' = 'chat'): Promise<'kept' | 'gone'> {
  const held = await must<any>(supabaseAdmin.rpc('chat_image_keep', { p_image: imageId, p_report_kind: kind, p_report: reportId }));
  if (held?.status === 'done') return 'kept';
  if (held?.status === 'gone') return 'gone';
  if (held?.status !== 'ok') throw new Error('chat_image_keep');
  await copyEvidence(supabaseAdmin, held.id, imageId, held.version);
  return 'kept';
}

/** The file of a copy, opened. row: of chat_images, with its version. It opens only as the original it was copied from. */
export async function evidenceBytes(row: any): Promise<Buffer> {
  const owner = { id: row.source_id, senderId: Number(row.sender_id) };
  const voice = mediaOf(row) === 'voice';
  const { start, length } = voice ? { start: 0, length: Number(row.full_bytes) } : partRange('full', Number(row.thumb_bytes), Number(row.full_bytes));
  const sealed = await getPart(EVIDENCE_PREFIX + row.id, row.version_id, start, length);
  const bytes = voice ? openVoice(sealed, owner) : openImagePart(sealed, owner, 'full');
  if (!bytes) throw new Error('did not open');
  return bytes;
}

/** After the report was saved. Never throws: the report is there without its file too. */
export async function keepReportedFile(media: Media, me: number, reportId: string, message: any): Promise<void> {
  try {
    const found = await fileOfMessage(media, me, Number(message.sender_id), message);
    if (found) await keepEvidence(reportId, found.row.id);
  } catch (e: any) {
    console.error(`[chatImages] the ${media} of a report waits for its copy (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
  }
}

/** A table that is not there yet (SQL 53) has nobody. */
const unlessMissing = async (query: PromiseLike<{ data: any; error: any }>): Promise<any[]> => {
  const { data, error } = await query;
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  return data || [];
};

/**
 * admin: until an admin lifts it. auto: by the open reports, until they are reviewed or an admin lifts it (SQL 58: then only newer reports count).
 * kept: it was auto, and an admin closed one of its reports as a true violation: it stays until an admin lifts it or stops the player for good.
 * The player is not told which.
 */
export type ImageStop = 'admin' | 'auto' | 'kept';
export async function imageStops(players: number[]): Promise<Map<number, ImageStop>> {
  const stops = new Map<number, ImageStop>();
  if (players.length === 0) return stops;
  const openIn = (table: string) => unlessMissing(supabaseAdmin.from(table).select('reporter_id, reported_id, created_at').eq('reason', CHILD).eq('status', 'new').in('reported_id', players));
  const [inChat, inGroups, stopped, autoStops] = await Promise.all([
    openIn('player_reports'), openIn('group_reports'),
    unlessMissing(supabaseAdmin.from('chat_image_stops').select('player_id').in('player_id', players)),
    unlessMissing(supabaseAdmin.from('chat_auto_stops').select('player_id, lifted_at, reports').in('player_id', players)),
  ]);
  // One player who reported in both places is one
  const liftedAt = new Map(autoStops.filter((r) => r.lifted_at).map((r) => [Number(r.player_id), Date.parse(r.lifted_at)]));
  const open = [...inChat, ...inGroups].filter((r) => { const at = liftedAt.get(Number(r.reported_id)); return at === undefined || Date.parse(r.created_at) > at; });
  // The reports of each stop that was told and not lifted
  const ofStops = autoStops.flatMap((r) => r.reports || []);
  const confirmedIn = (table: string) => (ofStops.length ? unlessMissing(supabaseAdmin.from(table).select('id').eq('status', 'reviewed').in('id', ofStops)) : []);
  const confirmed = new Set((await Promise.all([confirmedIn('player_reports'), confirmedIn('group_reports')])).flat().map((r) => r.id));
  for (const r of autoStops) if ((r.reports || []).some((id: string) => confirmed.has(id))) stops.set(Number(r.player_id), 'kept');
  for (const id of players) {
    const by = new Set(open.filter((r) => Number(r.reported_id) === id && r.reporter_id != null).map((r) => Number(r.reporter_id)));
    if (by.size >= CHILD_REPORTS_TO_STOP) stops.set(id, 'auto');
  }
  for (const r of stopped) stops.set(Number(r.player_id), 'admin');
  return stops;
}
