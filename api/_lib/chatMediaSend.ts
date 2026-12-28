/**
 * How a file goes with a message, to a friend or a group: reserve, upload, check, deliver, or take back. One copy for every kind
 * of file (docs/voice-messages-design.md, stage 3). What is of one kind alone (its words, limits, check of the bytes, encryption)
 * comes from its own file, as a MediaKind: chatImages.ts for the images, chatVoice.ts for the voice messages.
 *
 * The file is in B2 before the message is saved: no message without its file. The message goes the way of every other
 * (deliverToFriend, deliverToGroup), which decides the friendship, the block and the rate.
 * Never log a name of a file, a player or a byte of it.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { DELETED_BODY, deliverToFriend, readTarget, type Answer, type FriendTarget, type GroupTarget } from './chat.js';
import { readContent, type ChatContent } from './chatContent.js';
import { openChat } from './chatCrypto.js';
import { B2Error, LIVE_PREFIX, deleteFile, putFile } from './b2Storage.js';
import { imageStops, mediaOf, type Media } from './chatImageEvidence.js';
import { refusal } from './groupCommon.js';
import { deliverToGroup, openGroup } from './groupMessages.js';
import { ageState, isClosed } from './chatAge.js';
import { cleanUuid, must, positive } from './support.js';

export type Refusals = Record<string, [status: number, code: string, message: string]>;

/** What one kind of file adds to the way they all go. */
export interface MediaKind {
  /** Before its lines in the log. */
  tag: string;
  /** The function that counts and makes the number of the file: chat_image_begin of SQL 52, or one with the same inputs and answers. */
  begin: string;
  limits: Readonly<Record<string, number>>;
  refusals: Refusals;
  /** The words of a message whose file is gone. */
  label: string;
  /** The opened text of a saved message, if it is of this kind. null: its file was deleted since. undefined: of another kind, or it did not open. */
  own: (content: ChatContent | null) => ChatContent | null | undefined;
  /** Just before the message is saved: a status that refuses it, used, or null. */
  friendRefusal: (me: number, target: FriendTarget, id: string) => Promise<string | null>;
  groupRefusal: (me: number, target: GroupTarget, id: string) => Promise<string | null>;
}
/** One file, read and checked already. */
export interface MediaFile {
  /** Encrypted for this number and this sender, with the sizes its row keeps. */
  seal: (id: string, senderId: number) => { file: Buffer; sizes: { thumb_bytes?: number; full_bytes: number } };
  /** What the message says of it. */
  content: (id: string) => ChatContent;
}

/** An answer that is not listed is a failure, never a success. */
export function refuseWith(refusals: Refusals, res: VercelResponse, status: unknown) {
  const [http, code, error] = refusals[String(status)] ?? [];
  if (!http) throw new Error('unknown answer');
  return res.status(http).json({ code, error });
}

/**
 * What is asked of a file just before its message is saved, wherever it goes: is it of this kind, and the one of this sender, to this friend or
 * group, of this very request, whole, not on its way out, and in no message yet? And was the player not stopped meanwhile?
 * null: yes to all. used: the message is there already.
 */
export async function fileRefusal(media: Media, me: number, clientId: string, to: { friendId: number } | { groupId: number }, id: string): Promise<'not_yours' | 'used' | 'stopped' | null> {
  const mine = (table: string) => must<any[]>(supabaseAdmin.from(table).select('seq').eq('sender_id', me).eq('client_id', clientId).limit(1));
  const [row, inChat, inGroup, stops] = await Promise.all([
    must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', id).maybeSingle()), mine('chat_messages'), mine('group_messages'), imageStops([me]),
  ]);
  const here = row && ('friendId' in to ? Number(row.friend_id) === to.friendId && row.group_id == null : Number(row.group_id) === to.groupId && row.friend_id == null);
  if (!here || mediaOf(row) !== media || row.kind !== 'live' || Number(row.sender_id) !== me || row.client_id !== clientId || !row.version_id || row.dropped) return 'not_yours';
  if (inChat?.length || inGroup?.length) return 'used';
  return stops.has(me) ? 'stopped' : null;
}

/** The message did not go: its file goes now, and what fails here goes with the daily cleanup (dropped). */
async function discard(tag: string, id: string, version: string): Promise<void> {
  try {
    await must(supabaseAdmin.from('chat_images').update({ dropped: true }).eq('id', id));
    await deleteFile(LIVE_PREFIX + id, version);
    await must(supabaseAdmin.from('chat_images').delete().eq('id', id));
  } catch (e: any) {
    console.error(`[${tag}] a refused file waits for the cleanup (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
  }
}
/** The app can try again at once, with the same number. */
const release = (id: string) => must(supabaseAdmin.from('chat_images').update({ started_at: null }).eq('id', id)).catch(() => undefined);

/** Where a file goes: what differs between a friend and a group. The rest of the way is one. */
export interface Destination {
  clientId: string;
  /** p_friend and p_group of MediaKind.begin. */
  to: { p_friend: number | null; p_group: number | null };
  /** Asked before anything is counted or uploaded. */
  first?: () => Promise<string | null>;
  /** The message of this request, if it is saved already. content null: deleted meanwhile, undefined: of another kind, or to somewhere else. */
  again: () => Promise<{ content: ChatContent | null | undefined } | null>;
  refusal: (id: string) => Promise<string | null>;
  deliver: (content: ChatContent) => Promise<Answer>;
  refuse: (res: VercelResponse, result: any) => unknown;
}
const contentOf = (kind: MediaKind, opened: string | null) => kind.own(opened === null ? null : readContent(opened));

function toFriend(kind: MediaKind, me: number, target: FriendTarget, replyTo: unknown): Destination {
  let asked: Promise<Set<number>> | undefined;
  const leaving = () => (asked ??= getPendingDeletionPlayerIds(supabaseAdmin));
  return {
    clientId: target.clientId, to: { p_friend: target.friendId, p_group: null },
    first: async () => ((await leaving()).has(target.friendId) || isClosed(await ageState(target.friendId)) ? 'not_friends' : null),
    again: async () => {
      const saved = await must<any>(supabaseAdmin.from('chat_messages').select('body').eq('sender_id', me).eq('client_id', target.clientId).maybeSingle());
      return saved && { content: saved.body === DELETED_BODY ? null : contentOf(kind, openChat(saved.body, me)) };
    },
    refusal: (id) => kind.friendRefusal(me, target, id),
    deliver: (content) => deliverToFriend(me, target, content, replyTo, undefined, leaving()),
    refuse: (res, result) => refuseWith(kind.refusals, res, result?.status),
  };
}
function toGroup(kind: MediaKind, me: number, target: GroupTarget, replyTo: unknown): Destination {
  return {
    clientId: target.clientId, to: { p_friend: null, p_group: target.groupId },
    again: async () => {
      const saved = await must<any>(supabaseAdmin.from('group_messages').select('group_id, body').eq('sender_id', me).eq('client_id', target.clientId).maybeSingle());
      return saved && { content: Number(saved.group_id) !== target.groupId ? undefined : saved.body === null ? null : contentOf(kind, openGroup(saved.body, target.groupId, me)) };
    },
    refusal: (id) => kind.groupRefusal(me, target, id),
    deliver: (content) => deliverToGroup(me, target, content, replyTo),
    refuse: (res, result) => {
      if (Object.hasOwn(kind.refusals, String(result?.status))) return refuseWith(kind.refusals, res, result.status);
      const { status, body } = refusal(result);
      return res.status(status).json(body);
    },
  };
}
/** One of the two, never both. */
export function readDestination(kind: MediaKind, me: number, body: any): Destination | null {
  if (body?.groupId === undefined) { const target = readTarget(me, body); return target && toFriend(kind, me, target, body.replyTo); }
  const groupId = positive(body.groupId);
  const clientId = cleanUuid(body.clientId);
  return groupId && clientId && body.friendId === undefined ? toGroup(kind, me, { groupId, clientId }, body.replyTo) : null;
}

/** The files are checked by their own kind before this, so nothing is counted for a bad one. */
export async function sendMedia(kind: MediaKind, me: number, target: Destination, file: MediaFile, res: VercelResponse) {
  const [no, stops] = await Promise.all([target.first?.(), imageStops([me])]);
  if (no) return refuseWith(kind.refusals, res, no);
  // Sent before that, and only the answer was lost
  if (stops.has(me)) return (await target.again()) ? await answerAgain(kind, target, res) : refuseWith(kind.refusals, res, 'stopped');
  const begun = await must<any>(supabaseAdmin.rpc(kind.begin, { p_sender: me, ...target.to, p_client_id: target.clientId, p_limits: kind.limits }));
  if (begun?.status === 'sent') return await answerAgain(kind, target, res);
  if (begun?.status !== 'ok') return target.refuse(res, begun);

  const id: string = begun.id;
  let version: string;
  try {
    version = await upload(id, me, file);
  } catch (e) {
    await release(id);
    throw e;
  }
  try {
    const why = await target.refusal(id);
    if (why === 'used') return await answerAgain(kind, target, res);
    if (why) {
      await discard(kind.tag, id, version);
      return target.refuse(res, { status: why });
    }
    const answer = await target.deliver(file.content(id));
    if (answer.status !== 200) await discard(kind.tag, id, version);
    return res.status(answer.status).json(answer.body);
  } catch (e) {
    // It may be saved: the file stays. The same request again tells
    await release(id);
    throw e;
  }
}

/** Answers the version. A request that comes again after its upload does not upload twice. */
async function upload(id: string, me: number, media: MediaFile): Promise<string> {
  const row = await must<any>(supabaseAdmin.from('chat_images').select('version_id').eq('id', id).maybeSingle());
  if (row?.version_id) return row.version_id;
  const { file, sizes } = media.seal(id, me);
  const version = await putFile(LIVE_PREFIX + id, file);
  try {
    await must(supabaseAdmin.from('chat_images').update({ version_id: version, ...sizes }).eq('id', id));
  } catch (e) {
    // Nothing would know this file
    await deleteFile(LIVE_PREFIX + id, version).catch(() => undefined);
    throw e;
  }
  return version;
}

/** The message of this request is saved already: its first answer again, if it is of this kind and to the same friend or group. */
async function answerAgain(kind: MediaKind, target: Destination, res: VercelResponse) {
  const saved = await target.again();
  if (!saved || saved.content === undefined) return refuseWith(kind.refusals, res, 'invalid');
  // chat_send and group_send find it by its number and save nothing. To somewhere else: refused there
  const answer = await target.deliver(saved.content ?? { text: kind.label });
  return res.status(answer.status).json(answer.body);
}
