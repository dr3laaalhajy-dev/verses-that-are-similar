/**
 * The voice messages between friends and in the groups (docs/voice-messages-design.md; SQL: supabase/hotfix/57-chat-voice.sql, 58 and 59), in the way
 * of the images. Served by api/friends.ts (no new top-level function):
 *   POST chat-voice-send  { friendId or groupId, clientId, voice, bars, replyTo? }   one recording in base64, and the 40 bars drawn for it
 *   GET  chat-voice       conversationId or groupId, seq                  the bytes, as audio/webm or audio/mp4
 *   POST chat-voice-off   { friendId, off }     "I receive no voice messages from this friend". Mine alone, and one way
 * With chat-list, only while they are shown (voiceBeside): voice, and the friends of that choice.
 *
 * The length and the kind are read from the bytes (chatVoiceFile.ts), never from what the app says. They are kept in the encrypted
 * text with the bars, so a message is drawn with nothing downloaded. The bars are for the eye: only their form is checked.
 * The steps of sending are in chatMediaSend.ts, and who may open one in chatMediaOpen.ts: the same as for the images.
 *
 * Only while both switches are on: the chat (row 12) and the voice messages (row 17). The images (row 16) are apart.
 * In a group: the switch of the groups (row 14) too, and its leader opens them (groupImages.ts). Never log a name of a file, a player or a byte of a recording.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, sessionFailureStatus, verifyPlayerSession } from './playerSession.js';
import { CHAT_MSG, membership, othersIn, type FriendTarget } from './chat.js';
import { VOICE_LABEL, readBars } from './chatContent.js';
import { chatKeyReady } from './chatCrypto.js';
import { isNotThereYet, readGroupSwitches, readVoiceVisible } from './chatSwitches.js';
import { B2Error, LIVE_PREFIX, b2Ready, getPart } from './b2Storage.js';
import { fileToOpen } from './chatMediaOpen.js';
import { GROUP_MSG, refusal } from './groupCommon.js';
import { groupFileRefusal, groupFileToOpen } from './groupImages.js';
import { fileRefusal, readDestination, refuseWith, sendMedia, type MediaKind, type Refusals } from './chatMediaSend.js';
import { openVoice, sealVoice } from './chatVoiceCrypto.js';
import { VOICE_LIMITS, VOICE_MIME, cleanVoice, type CleanVoice } from './chatVoiceFile.js';
import { ageRefusal } from './chatAge.js';
import { must, positive } from './support.js';

export const CHAT_VOICE_ACTIONS: ReadonlySet<string> = new Set(['chat-voice-send', 'chat-voice', 'chat-voice-off']);

/** Sections 4 and 7 of the design. Given to chat_voice_begin, which counts: a missing one stops the action. */
export const VOICE_SEND_LIMITS = { accountHours: 24, perMinute: 5, perHour: 15, perDay: 25, groupPerDay: 30, appPerDay: 150 } as const;
/** For chat_voice_count_read. shared: the images and the voice together, as IMAGE_LIMITS of the images. */
export const VOICE_READ_LIMITS = { readsPerDay: 150, appReadsPerDay: 750, appReadBytesPerDay: 60_000_000, sharedReadsPerDay: 2250, sharedReadBytesPerDay: 150_000_000 } as const;

export const VOICE_MSG = {
  hidden: 'الرسائل الصوتية غير متاحة حالياً',
  unavailable: 'الرسائل الصوتية غير متاحة الآن. حاول لاحقاً',
  badFile: 'تعذر قراءة هذا التسجيل، سجّل مرة أخرى',
  tooShort: 'التسجيل قصير، سجّل مرة أخرى',
  tooLarge: 'التسجيل أطول من المسموح، سجّل رسالة أقصر',
  voiceOff: 'هذا الصديق لا يستقبل الرسائل الصوتية',
  /** By an admin or by the open reports: the same words. */
  stopped: 'إرسال الرسائل الصوتية متوقف في حسابك حالياً',
  tooNew: 'يمكنك إرسال الرسائل الصوتية بعد يوم من إنشاء حسابك',
  rate: 'أرسلت رسائل صوتية كثيرة، انتظر قليلاً ثم حاول',
  dayFull: `أرسلت ${VOICE_SEND_LIMITS.perDay} رسالة صوتية اليوم، وهو الحد الأعلى. حاول غداً`,
  appFull: 'إرسال الصوت متوقف مؤقتاً لكثرة الاستعمال. حاول غداً',
  /** In a group. */
  closedHere: 'الرسائل الصوتية مغلقة في هذه المجموعة',
  adminsOnly: 'المشرفون فقط يرسلون الرسائل الصوتية في هذه المجموعة',
  groupFull: `وصلت المجموعة إلى ${VOICE_SEND_LIMITS.groupPerDay} رسالة صوتية خلال يوم، وهو الحد الأعلى. حاول لاحقاً`,
  busy: 'الرسالة الصوتية قيد الإرسال، انتظر قليلاً',
  /** The same for every reason. */
  notFound: 'الرسالة الصوتية غير موجودة',
  readsFull: 'تعذر تشغيل الرسالة اليوم. حاول غداً',
} as const;

const REFUSALS: Refusals = {
  invalid: [400, 'VOICE_BAD_REQUEST', CHAT_MSG.badRequest],
  blocked_by_me: [403, 'CHAT_BLOCKED_BY_ME', CHAT_MSG.blockedByMe],
  not_friends: [403, 'CHAT_NOT_ALLOWED', CHAT_MSG.notAllowed],
  voice_off: [403, 'VOICE_OFF', VOICE_MSG.voiceOff],
  stopped: [403, 'VOICE_STOPPED', VOICE_MSG.stopped],
  too_new: [403, 'VOICE_TOO_NEW', VOICE_MSG.tooNew],
  rate_limited: [429, 'VOICE_RATE_LIMIT', VOICE_MSG.rate],
  day_full: [429, 'VOICE_DAY_FULL', VOICE_MSG.dayFull],
  app_full: [429, 'VOICE_APP_FULL', VOICE_MSG.appFull],
  busy: [409, 'VOICE_BUSY', VOICE_MSG.busy],
  voice_closed: [403, 'VOICE_CLOSED', VOICE_MSG.closedHere],
  voice_admins: [403, 'VOICE_ADMINS_ONLY', VOICE_MSG.adminsOnly],
  group_full: [429, 'VOICE_GROUP_FULL', VOICE_MSG.groupFull],
  /** The recording is not this sender's, not for this friend or group, or on its way out. */
  not_yours: [404, 'VOICE_NOT_FOUND', VOICE_MSG.notFound],
};
const refuse = (res: VercelResponse, status: unknown) => refuseWith(REFUSALS, res, status);

const ready = () => chatKeyReady() && b2Ready();

/** Beside the list of the chats (api/friends.ts). Nothing at all while they are hidden. It never throws. */
export async function voiceBeside(me: number): Promise<Record<string, unknown>> {
  try {
    if (!ready() || !(await readVoiceVisible())) return {};
    const places = await must<any[]>(supabaseAdmin.from('chat_members').select('conversation_id').eq('player_id', me).eq('voice_off', true));
    const voiceOffIds = await othersIn(me, (places || []).map((p) => p.conversation_id));
    return { voice: true, ...(voiceOffIds.length ? { voiceOffIds } : {}) };
  } catch (e: any) {
    // Before SQL 57 there is nothing to show
    if (!isNotThereYet(e?.message)) console.error(`[chatVoice] beside the chats failed: ${String(e?.message).slice(0, 60)}`);
    return {};
  }
}

/** The friend is not told: they see it when they are about to record. */
async function setVoiceOff(me: number, body: any, res: VercelResponse) {
  const friendId = positive(body?.friendId);
  if (!friendId || friendId > 2 ** 31 - 1 || friendId === me || typeof body.off !== 'boolean') return refuse(res, 'invalid');
  const result = await must<any>(supabaseAdmin.rpc('chat_set_voice', { p_player: me, p_other: friendId, p_off: body.off }));
  if (result !== 'ok') return res.status(404).json({ error: CHAT_MSG.notFound });
  return res.status(200).json({ success: true, off: body.off });
}

export async function handleChatVoiceAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = action === 'chat-voice';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  const [visible, check] = await Promise.all([readVoiceVisible(), extractBearerToken(req) ? verifyPlayerSession(req) : null]);
  if (!visible) return res.status(403).json({ code: 'CHAT_VOICE_HIDDEN', error: VOICE_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!check) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: CHAT_MSG.auth });
  if (check.ok === false) return res.status(sessionFailureStatus(check.code)).json({ code: check.code });
  const me = check.session.playerId;
  const young = await ageRefusal(me);
  if (young) return res.status(young.status).json(young.body);
  if (action !== 'chat-voice-off' && !ready()) {
    console.error('[chatVoice] stopped: CHAT_ENCRYPTION_KEY or the variables of B2 are missing or wrong');
    return res.status(503).json({ code: 'VOICE_UNAVAILABLE', error: VOICE_MSG.unavailable });
  }
  const input: any = isRead ? req.query : req.body;
  if (action !== 'chat-voice-off' && input?.groupId !== undefined && !(await readGroupSwitches()).groups) return res.status(403).json({ code: 'GROUPS_HIDDEN', error: GROUP_MSG.hidden });
  try {
    if (action === 'chat-voice-off') return await setVoiceOff(me, input, res);
    return isRead ? await hear(me, input, res) : await send(me, input, res);
  } catch (e: any) {
    console.error(`[chatVoice] ${action} failed: ${e instanceof B2Error ? e.message : isNotThereYet(e?.message) ? 'SQL 57 is missing' : String(e?.message).slice(0, 60)}`);
    return res.status(503).json({ code: 'VOICE_UNAVAILABLE', error: VOICE_MSG.unavailable });
  }
}

/** Just before the message is saved: fileRefusal, and does the friend still receive voice messages from this player? null: yes to all. */
export async function voiceRefusal(me: number, { friendId, clientId }: FriendTarget, id: string): Promise<'not_yours' | 'voice_off' | 'stopped' | 'used' | null> {
  const [why, pair] = await Promise.all([
    fileRefusal('voice', me, clientId, { friendId }, id),
    must<any>(supabaseAdmin.from('chat_conversations').select('id').eq('player_low', Math.min(me, friendId)).eq('player_high', Math.max(me, friendId)).maybeSingle()),
  ]);
  if (why) return why;
  return pair && (await membership(Number(pair.id), friendId))?.voice_off ? 'voice_off' : null;
}

const VOICE: MediaKind = {
  tag: 'chatVoice', begin: 'chat_voice_begin', limits: VOICE_SEND_LIMITS, refusals: REFUSALS, label: VOICE_LABEL,
  own: (content) => (content?.voice ? content : content?.voiceRemoved ? null : undefined),
  friendRefusal: voiceRefusal, groupRefusal: (me, target, id) => groupFileRefusal('voice', me, target, id),
};

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Nothing larger than allowed is decoded. */
function readVoice(value: unknown): CleanVoice {
  if (typeof value !== 'string') return { ok: false, reason: 'type' };
  if (value.length > Math.ceil(VOICE_LIMITS.maxBytes / 3) * 4) return { ok: false, reason: 'bytes' };
  return value.length % 4 === 0 && BASE64.test(value) ? cleanVoice(Buffer.from(value, 'base64')) : { ok: false, reason: 'type' };
}

async function send(me: number, body: any, res: VercelResponse) {
  const target = readDestination(VOICE, me, body);
  const bars = readBars(body?.bars);
  if (!target || !bars) return refuse(res, 'invalid');
  const voice = readVoice(body.voice);
  if (voice.ok === false) {
    if (voice.reason === 'bytes' || voice.reason === 'long') return res.status(413).json({ code: 'VOICE_TOO_LARGE', error: VOICE_MSG.tooLarge });
    return res.status(400).json(voice.reason === 'short' ? { code: 'VOICE_TOO_SHORT', error: VOICE_MSG.tooShort } : { code: 'VOICE_BAD_FILE', error: VOICE_MSG.badFile });
  }
  return sendMedia(VOICE, me, target, {
    seal: (id, senderId) => { const file = sealVoice(voice.bytes, { id, senderId }); return { file, sizes: { full_bytes: file.length } }; },
    content: (id) => ({ text: VOICE_LABEL, voice: { id, kind: voice.kind, ms: voice.ms, bars } }),
  }, res);
}

async function hear(me: number, input: any, res: VercelResponse) {
  const inGroup = input?.groupId !== undefined;
  const place = positive(inGroup ? input.groupId : input?.conversationId);
  const seq = positive(input?.seq);
  if (!place || !seq || (inGroup && input.conversationId !== undefined)) return refuse(res, 'invalid');
  const found = inGroup ? await groupFileToOpen('voice', me, place, seq, input.reveal === '1') : await fileToOpen('voice', me, place, seq);
  if (found === 'suspended') { const { status, body } = refusal({ status: 'suspended' }); return res.status(status).json(body); }
  if (!found) return refuse(res, 'not_yours');
  const { row, content } = found;
  const length = Number(row.full_bytes);
  const counted = await must<string>(supabaseAdmin.rpc('chat_voice_count_read', { p_player: me, p_bytes: length, p_limits: VOICE_READ_LIMITS }));
  if (counted === 'day_full' || counted === 'app_full') return res.status(429).json({ code: 'VOICE_READS_FULL', error: VOICE_MSG.readsFull });
  if (counted !== 'ok') throw new Error('chat_voice_count_read');
  let sealed: Buffer;
  try {
    sealed = await getPart(LIVE_PREFIX + row.id, row.version_id, 0, length);
  } catch (e) {
    if (e instanceof B2Error && e.kind === 'missing') return refuse(res, 'not_yours');
    throw e;
  }
  const bytes = openVoice(sealed, { id: row.id, senderId: Number(row.sender_id) });
  if (!bytes) throw new Error('a recording did not open');
  res.setHeader('Content-Type', VOICE_MIME[content.voice!.kind]);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(bytes);
}
