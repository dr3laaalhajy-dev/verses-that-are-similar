/**
 * The images between friends and in the groups (docs/chat-images-design.md; SQL: supabase/hotfix/52-chat-images.sql, 53 and 54).
 * Served by api/friends.ts (no new top-level function):
 *   POST chat-image-send  { friendId or groupId, clientId, image, thumb, replyTo? }   two JPEG files in base64, drawn small by the app
 *   GET  chat-image       conversationId or groupId, seq, part: thumb or full         the bytes, as image/jpeg
 *   POST chat-image-off   { friendId, off }        "I receive no images from this friend". Mine alone, and one way
 * With chat-list, only while the images are shown (imagesBeside): images, and the friends of that choice.
 *
 * The device never names an image. Sending: the number is made here, and is tied to the sender, the friend and the number
 * of the request (chat_image_begin). Opening: the app names a message; the number comes from inside its encrypted text.
 * Both are checked against the row of the image: imageRefusal and imageOfMessage. Every difference gets one same answer.
 * The same for a group, in its place of the friend: groupImages.ts.
 *
 * The file is in B2 before the message is saved: no message without its image. The message goes the way of every other
 * (deliverToFriend, deliverToGroup), which decides the friendship, the block and the rate. A friend who blocked the sender in the chat
 * gets nothing, and the sender is not told.
 *
 * Only while both switches are on: the chat (row 12) and the images (row 16). In a group: the one of the groups (row 14) too.
 * Never log a name of a file, a player or a byte of an image.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, sessionFailureStatus, verifyPlayerSession } from './playerSession.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { CHAT_MSG, DELETED_BODY, deliverToFriend, membership, otherPlace, othersIn, readTarget, visibleMessage, type Answer, type FriendTarget, type GroupTarget } from './chat.js';
import { IMAGE_LABEL, readContent, type ChatContent } from './chatContent.js';
import { chatKeyReady, openChat } from './chatCrypto.js';
import { isNotThereYet, readGroupSwitches, readImagesVisible } from './chatSwitches.js';
import { B2Error, LIVE_PREFIX, b2Ready, deleteFile, getPart, putFile } from './b2Storage.js';
import { openImagePart, partRange, sealImage, type ImagePart } from './chatImageCrypto.js';
import { imageOfMessage, imageStops } from './chatImageEvidence.js';
import { GROUP_MSG, refusal } from './groupCommon.js';
import { groupImageRefusal, groupImageToOpen } from './groupImages.js';
import { deliverToGroup, openGroup } from './groupMessages.js';
import { FULL_IMAGE, THUMB_IMAGE, cleanJpeg, type ImageLimits } from './chatImageFile.js';
import { ageRefusal, ageState, isClosed } from './chatAge.js';
import { cleanUuid, must, positive } from './support.js';

export const CHAT_IMAGE_ACTIONS: ReadonlySet<string> = new Set(['chat-image-send', 'chat-image', 'chat-image-off']);

/** Section 5 of the design. Given to the functions of SQL 52, which count: a missing one stops the action. */
export const IMAGE_LIMITS = {
  accountHours: 24, perMinute: 3, perHour: 10, perDay: 20, groupPerDay: 30, appPerDay: 200,
  readsPerDay: 400, appReadsPerDay: 2250, appReadBytesPerDay: 150_000_000,
} as const;

export const IMAGE_MSG = {
  hidden: 'الصور غير متاحة حالياً',
  unavailable: 'الصور غير متاحة الآن. حاول لاحقاً',
  badFile: 'تعذر قراءة هذه الصورة، اختر صورة أخرى',
  tooLarge: 'الصورة كبيرة، اختر صورة أصغر',
  imagesOff: 'هذا الصديق لا يستقبل الصور',
  /** By an admin or by the open reports: the same words. */
  stopped: 'إرسال الصور متوقف في حسابك حالياً',
  tooNew: 'يمكنك إرسال الصور بعد يوم من إنشاء حسابك',
  rate: 'أرسلت صوراً كثيرة، انتظر قليلاً ثم حاول',
  dayFull: `أرسلت ${IMAGE_LIMITS.perDay} صورة اليوم، وهو الحد الأعلى. حاول غداً`,
  appFull: 'إرسال الصور متوقف مؤقتاً لكثرة الاستعمال. حاول غداً',
  /** In a group. */
  closedHere: 'الصور مغلقة في هذه المجموعة',
  adminsOnly: 'المشرفون فقط يرسلون الصور في هذه المجموعة',
  groupFull: `وصلت المجموعة إلى ${IMAGE_LIMITS.groupPerDay} صورة خلال يوم، وهو الحد الأعلى. حاول لاحقاً`,
  busy: 'الصورة قيد الإرسال، انتظر قليلاً',
  /** The same for every reason. */
  notFound: 'الصورة غير موجودة',
  readsFull: 'تعذر عرض الصورة اليوم. ستظهر غداً',
} as const;

const REFUSALS: Record<string, [status: number, code: string, message: string]> = {
  invalid: [400, 'IMAGE_BAD_REQUEST', CHAT_MSG.badRequest],
  blocked_by_me: [403, 'CHAT_BLOCKED_BY_ME', CHAT_MSG.blockedByMe],
  not_friends: [403, 'CHAT_NOT_ALLOWED', CHAT_MSG.notAllowed],
  images_off: [403, 'IMAGES_OFF', IMAGE_MSG.imagesOff],
  stopped: [403, 'IMAGES_STOPPED', IMAGE_MSG.stopped],
  too_new: [403, 'IMAGE_TOO_NEW', IMAGE_MSG.tooNew],
  rate_limited: [429, 'IMAGE_RATE_LIMIT', IMAGE_MSG.rate],
  day_full: [429, 'IMAGE_DAY_FULL', IMAGE_MSG.dayFull],
  app_full: [429, 'IMAGE_APP_FULL', IMAGE_MSG.appFull],
  busy: [409, 'IMAGE_BUSY', IMAGE_MSG.busy],
  images_closed: [403, 'IMAGES_CLOSED', IMAGE_MSG.closedHere],
  images_admins: [403, 'IMAGES_ADMINS_ONLY', IMAGE_MSG.adminsOnly],
  group_full: [429, 'IMAGE_GROUP_FULL', IMAGE_MSG.groupFull],
  /** The image is not this sender's, not for this friend or group, or on its way out. */
  not_yours: [404, 'IMAGE_NOT_FOUND', IMAGE_MSG.notFound],
};
/** An answer that is not listed is a failure, never a success. */
function refuse(res: VercelResponse, status: unknown) {
  const [http, code, error] = REFUSALS[String(status)] ?? [];
  if (!http) throw new Error('unknown answer');
  return res.status(http).json({ code, error });
}
const notFound = (res: VercelResponse) => refuse(res, 'not_yours');

const ready = () => chatKeyReady() && b2Ready();

/** Beside the list of the chats (api/friends.ts). Nothing at all while the images are hidden. It never throws. */
export async function imagesBeside(me: number): Promise<Record<string, unknown>> {
  try {
    if (!ready() || !(await readImagesVisible())) return {};
    const places = await must<any[]>(supabaseAdmin.from('chat_members').select('conversation_id').eq('player_id', me).eq('images_off', true));
    const imagesOffIds = await othersIn(me, (places || []).map((p) => p.conversation_id));
    return { images: true, ...(imagesOffIds.length ? { imagesOffIds } : {}) };
  } catch (e: any) {
    // Before SQL 52 there is nothing to show
    if (!isNotThereYet(e?.message)) console.error(`[chatImages] beside the chats failed: ${String(e?.message).slice(0, 60)}`);
    return {};
  }
}

/** The friend is not told: they see it when they are about to attach an image. */
async function setImagesOff(me: number, body: any, res: VercelResponse) {
  const friendId = positive(body?.friendId);
  if (!friendId || friendId > 2 ** 31 - 1 || friendId === me || typeof body.off !== 'boolean') return refuse(res, 'invalid');
  const result = await must<any>(supabaseAdmin.rpc('chat_set_images', { p_player: me, p_other: friendId, p_off: body.off }));
  if (result !== 'ok') return res.status(404).json({ error: CHAT_MSG.notFound });
  return res.status(200).json({ success: true, off: body.off });
}

export async function handleChatImageAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = action === 'chat-image';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  const [visible, check] = await Promise.all([readImagesVisible(), extractBearerToken(req) ? verifyPlayerSession(req) : null]);
  if (!visible) return res.status(403).json({ code: 'CHAT_IMAGES_HIDDEN', error: IMAGE_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!check) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: CHAT_MSG.auth });
  if (check.ok === false) return res.status(sessionFailureStatus(check.code)).json({ code: check.code });
  const me = check.session.playerId;
  const young = await ageRefusal(me);
  if (young) return res.status(young.status).json(young.body);
  if (action !== 'chat-image-off' && !ready()) {
    console.error('[chatImages] stopped: CHAT_ENCRYPTION_KEY or the variables of B2 are missing or wrong');
    return res.status(503).json({ code: 'IMAGES_UNAVAILABLE', error: IMAGE_MSG.unavailable });
  }
  const input: any = isRead ? req.query : req.body;
  if (action !== 'chat-image-off' && input?.groupId !== undefined && !(await readGroupSwitches()).groups) return res.status(403).json({ code: 'GROUPS_HIDDEN', error: GROUP_MSG.hidden });
  try {
    if (action === 'chat-image-off') return await setImagesOff(me, req.body, res);
    return isRead ? await openImage(me, input, res) : await sendImage(me, input, res);
  } catch (e: any) {
    console.error(`[chatImages] ${action} failed: ${e instanceof B2Error ? e.message : isNotThereYet(e?.message) ? 'SQL 52 is missing' : String(e?.message).slice(0, 60)}`);
    return res.status(503).json({ code: 'IMAGES_UNAVAILABLE', error: IMAGE_MSG.unavailable });
  }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Nothing larger than allowed is decoded. */
function readFile(value: unknown, limits: ImageLimits) {
  if (typeof value !== 'string' || value.length > Math.ceil(limits.maxBytes / 3) * 4) return { ok: false, reason: typeof value === 'string' ? 'bytes' : 'type' } as const;
  return value.length % 4 === 0 && BASE64.test(value) ? cleanJpeg(Buffer.from(value, 'base64'), limits) : { ok: false, reason: 'type' } as const;
}

/**
 * Just before the message is saved: is this image the one of this sender, to this friend, of this very request, whole, not
 * on its way out, and in no message yet? Does the friend still receive images from this player, and was the player not
 * stopped meanwhile? null: yes to all.
 * chat_image_begin asked most of it before the upload, which takes seconds. used: the message is there already.
 */
export async function imageRefusal(me: number, { friendId, clientId }: FriendTarget, imageId: string): Promise<'not_yours' | 'images_off' | 'stopped' | 'used' | null> {
  const mine = (table: string) => must<any[]>(supabaseAdmin.from(table).select('seq').eq('sender_id', me).eq('client_id', clientId).limit(1));
  const [row, inChat, inGroup, pair, stops] = await Promise.all([
    must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', imageId).maybeSingle()), mine('chat_messages'), mine('group_messages'),
    must<any>(supabaseAdmin.from('chat_conversations').select('id').eq('player_low', Math.min(me, friendId)).eq('player_high', Math.max(me, friendId)).maybeSingle()), imageStops([me]),
  ]);
  if (!row || row.kind !== 'live' || Number(row.sender_id) !== me || row.client_id !== clientId || Number(row.friend_id) !== friendId || row.group_id != null
    || !row.version_id || row.dropped) return 'not_yours';
  if (inChat?.length || inGroup?.length) return 'used';
  if (stops.has(me)) return 'stopped';
  return pair && (await membership(Number(pair.id), friendId))?.images_off ? 'images_off' : null;
}

/** The message did not go: its file goes now, and what fails here goes with the daily cleanup (dropped). */
async function discard(id: string, version: string): Promise<void> {
  try {
    await must(supabaseAdmin.from('chat_images').update({ dropped: true }).eq('id', id));
    await deleteFile(LIVE_PREFIX + id, version);
    await must(supabaseAdmin.from('chat_images').delete().eq('id', id));
  } catch (e: any) {
    console.error(`[chatImages] a refused image waits for the cleanup (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
  }
}
/** The app can try again at once, with the same number. */
const release = (id: string) => must(supabaseAdmin.from('chat_images').update({ started_at: null }).eq('id', id)).catch(() => undefined);

/** Where an image goes: what differs between a friend and a group. The rest of the way is one. */
interface Destination {
  clientId: string;
  /** p_friend and p_group of chat_image_begin. */
  to: { p_friend: number | null; p_group: number | null };
  /** Asked before anything is counted or uploaded. */
  first?: () => Promise<string | null>;
  /** The message of this request, if it is saved already. content null: deleted meanwhile, undefined: not an image, or to somewhere else. */
  again: () => Promise<{ content: ChatContent | null | undefined } | null>;
  refusal: (imageId: string) => Promise<string | null>;
  deliver: (content: ChatContent) => Promise<Answer>;
  refuse: (res: VercelResponse, result: any) => unknown;
}
const contentOf = (opened: string | null): ChatContent | null | undefined => { const content = opened === null ? null : readContent(opened); return content?.image ? content : content?.imageRemoved ? null : undefined; };

function toFriend(me: number, target: FriendTarget, replyTo: unknown): Destination {
  let asked: Promise<Set<number>> | undefined;
  const leaving = () => (asked ??= getPendingDeletionPlayerIds(supabaseAdmin));
  return {
    clientId: target.clientId, to: { p_friend: target.friendId, p_group: null },
    first: async () => ((await leaving()).has(target.friendId) || isClosed(await ageState(target.friendId)) ? 'not_friends' : null),
    again: async () => {
      const saved = await must<any>(supabaseAdmin.from('chat_messages').select('body').eq('sender_id', me).eq('client_id', target.clientId).maybeSingle());
      return saved && { content: saved.body === DELETED_BODY ? null : contentOf(openChat(saved.body, me)) };
    },
    refusal: (id) => imageRefusal(me, target, id),
    deliver: (content) => deliverToFriend(me, target, content, replyTo, undefined, leaving()),
    refuse: (res, result) => refuse(res, result?.status),
  };
}
function toGroup(me: number, target: GroupTarget, replyTo: unknown): Destination {
  return {
    clientId: target.clientId, to: { p_friend: null, p_group: target.groupId },
    again: async () => {
      const saved = await must<any>(supabaseAdmin.from('group_messages').select('group_id, body').eq('sender_id', me).eq('client_id', target.clientId).maybeSingle());
      return saved && { content: Number(saved.group_id) !== target.groupId ? undefined : saved.body === null ? null : contentOf(openGroup(saved.body, target.groupId, me)) };
    },
    refusal: (id) => groupImageRefusal(me, target, id),
    deliver: (content) => deliverToGroup(me, target, content, replyTo),
    refuse: (res, result) => {
      if (Object.hasOwn(REFUSALS, String(result?.status))) return refuse(res, result.status);
      const { status, body } = refusal(result);
      return res.status(status).json(body);
    },
  };
}
/** One of the two, never both. */
function readDestination(me: number, body: any): Destination | null {
  if (body?.groupId === undefined) { const target = readTarget(me, body); return target && toFriend(me, target, body.replyTo); }
  const groupId = positive(body.groupId);
  const clientId = cleanUuid(body.clientId);
  return groupId && clientId && body.friendId === undefined ? toGroup(me, { groupId, clientId }, body.replyTo) : null;
}

async function sendImage(me: number, body: any, res: VercelResponse) {
  const target = readDestination(me, body);
  if (!target) return refuse(res, 'invalid');
  const image = readFile(body.image, FULL_IMAGE);
  const thumb = readFile(body.thumb, THUMB_IMAGE);
  for (const file of [image, thumb]) {
    if (file.ok === true) continue;
    const large = file.reason === 'bytes' || file.reason === 'side';
    return res.status(large ? 413 : 400).json({ code: large ? 'IMAGE_TOO_LARGE' : 'IMAGE_BAD_FILE', error: large ? IMAGE_MSG.tooLarge : IMAGE_MSG.badFile });
  }
  if (image.ok !== true || thumb.ok !== true) return refuse(res, 'invalid');
  // The small one has the shape of the full one, but for the rounding
  if (thumb.width > image.width || Math.abs(thumb.width * image.height - thumb.height * image.width) > image.width + image.height) {
    return res.status(400).json({ code: 'IMAGE_BAD_FILE', error: IMAGE_MSG.badFile });
  }

  const [no, stops] = await Promise.all([target.first?.(), imageStops([me])]);
  if (no) return refuse(res, no);
  // Sent before that, and only the answer was lost
  if (stops.has(me)) return (await target.again()) ? await answerAgain(target, res) : refuse(res, 'stopped');
  const begun = await must<any>(supabaseAdmin.rpc('chat_image_begin', { p_sender: me, ...target.to, p_client_id: target.clientId, p_limits: IMAGE_LIMITS }));
  if (begun?.status === 'sent') return await answerAgain(target, res);
  if (begun?.status !== 'ok') return target.refuse(res, begun);

  const id: string = begun.id;
  let version: string;
  try {
    version = await upload(id, me, thumb.bytes, image.bytes);
  } catch (e) {
    await release(id);
    throw e;
  }
  try {
    const why = await target.refusal(id);
    if (why === 'used') return await answerAgain(target, res);
    if (why) {
      await discard(id, version);
      return target.refuse(res, { status: why });
    }
    const answer = await target.deliver({ text: IMAGE_LABEL, image: { id, width: image.width, height: image.height } });
    if (answer.status !== 200) await discard(id, version);
    return res.status(answer.status).json(answer.body);
  } catch (e) {
    // It may be saved: the image stays. The same request again tells
    await release(id);
    throw e;
  }
}

/** Answers the version. A request that comes again after its upload does not upload twice. */
async function upload(id: string, me: number, thumb: Buffer, full: Buffer): Promise<string> {
  const row = await must<any>(supabaseAdmin.from('chat_images').select('version_id').eq('id', id).maybeSingle());
  if (row?.version_id) return row.version_id;
  const { file, thumbBytes, fullBytes } = sealImage(thumb, full, { id, senderId: me });
  const version = await putFile(LIVE_PREFIX + id, file);
  try {
    await must(supabaseAdmin.from('chat_images').update({ version_id: version, thumb_bytes: thumbBytes, full_bytes: fullBytes }).eq('id', id));
  } catch (e) {
    // Nothing would know this file
    await deleteFile(LIVE_PREFIX + id, version).catch(() => undefined);
    throw e;
  }
  return version;
}

/** The message of this request is saved already: its first answer again, if it is an image to the same friend or group. */
async function answerAgain(target: Destination, res: VercelResponse) {
  const saved = await target.again();
  if (!saved || saved.content === undefined) return refuse(res, 'invalid');
  // chat_send and group_send find it by its number and save nothing. To somewhere else: refused there
  const answer = await target.deliver(saved.content ?? { text: IMAGE_LABEL });
  return res.status(answer.status).json(answer.body);
}

/** In the chat or from the profile. Their own images stay open to them: else the block would show at once. */
async function isBlockedBy(other: any, me: number): Promise<boolean> {
  if (other.chat_blocked) return true;
  return (await must<any[]>(supabaseAdmin.from('player_blocks').select('blocker_id').eq('blocker_id', Number(other.player_id)).eq('blocked_id', me).limit(1)) || []).length > 0;
}

/** The image of a message of a conversation that this player may open now, or null. */
async function chatImageToOpen(me: number, conversationId: number, seq: number): Promise<any | null> {
  const mine = await membership(conversationId, me);
  if (!mine) return null;
  const [message, other] = await Promise.all([visibleMessage(me, mine, conversationId, seq), otherPlace(conversationId, me)]);
  if (!message || !other) return null;
  const [row, blocked] = await Promise.all([imageOfMessage(me, Number(other.player_id), message), Number(message.sender_id) !== me && isBlockedBy(other, me)]);
  return blocked ? null : row;
}

async function openImage(me: number, input: any, res: VercelResponse) {
  const inGroup = input?.groupId !== undefined;
  const place = positive(inGroup ? input.groupId : input?.conversationId);
  const seq = positive(input?.seq);
  const part: ImagePart | null = input?.part === 'thumb' || input?.part === 'full' ? input.part : null;
  if (!place || !seq || !part || (inGroup && input.conversationId !== undefined)) return refuse(res, 'invalid');
  const row = inGroup ? await groupImageToOpen(me, place, seq, input.reveal === '1') : await chatImageToOpen(me, place, seq);
  if (row === 'suspended') { const { status, body } = refusal({ status: 'suspended' }); return res.status(status).json(body); }
  if (!row) return notFound(res);

  const { start, length } = partRange(part, Number(row.thumb_bytes), Number(row.full_bytes));
  const counted = await must<string>(supabaseAdmin.rpc('chat_image_count_read', { p_player: me, p_bytes: length, p_limits: IMAGE_LIMITS }));
  if (counted === 'day_full' || counted === 'app_full') return res.status(429).json({ code: 'IMAGE_READS_FULL', error: IMAGE_MSG.readsFull });
  if (counted !== 'ok') throw new Error('chat_image_count_read');
  let sealed: Buffer;
  try {
    sealed = await getPart(LIVE_PREFIX + row.id, row.version_id, start, length);
  } catch (e) {
    if (e instanceof B2Error && e.kind === 'missing') return notFound(res);
    throw e;
  }
  const bytes = openImagePart(sealed, { id: row.id, senderId: Number(row.sender_id) }, part);
  if (!bytes) throw new Error('an image did not open');
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(bytes);
}
