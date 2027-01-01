/**
 * Chat between friends (SQL: supabase/hotfix/34-chat-tables.sql, 35-chat-functions.sql, 36-chat-switch.sql,
 * 38-chat-block.sql, 39-chat-encryption.sql, 40-chat-features.sql,
 * 41-chat-deleted-evidence.sql).
 * Served by api/friends.ts (no new top-level function):
 *   GET  chat-list                                          my conversations: last message, unread
 *   GET  chat-messages  conversationId, before?, until?, open?   one page of messages, oldest first; until: back to
 *                                                           this number; open: it is in front of the player now
 *   POST chat-send      { friendId, clientId, body, replyTo? }   clientId: a uuid made on the device
 *                       { friendId, clientId, ayah: { surah, ayah }, replyTo? }   a verse, by its numbers only
 *                       { friendId, clientId, page, replyTo? }   a page of the Mushaf, by its number only
 *   POST chat-forward   { conversationId, seq, to: [{ friendId, clientId }] }   a copy of a message I can see, to 1 to 5
 *                                                           friends. Each one is sent like any message of mine.
 *                                                           Also { groupId, clientId }: a group of mine (groupMessageActions.ts)
 *   POST chat-read      { conversationId, seq }             I read up to this message
 *   POST chat-delete-for-me       { conversationId, seq | seqs }   hides one message or several, for me only
 *   POST chat-delete-for-all      { conversationId, seq }   my message, for both, within an hour: its text is
 *                                                           kept aside for 72 hours, read only by a report
 *   POST chat-react     { conversationId, seq, reaction }   0 takes it back
 *   POST chat-prefs     { conversationId, mute?, pinned?, open? }   for me only; mute: 8h, week, always or off; open: false
 *   POST chat-search    { conversationId?, text }           without a conversation: in all of the player's. A POST: the words stay out of the logs of addresses
 *   POST chat-delete-conversation { conversationId }        empties the conversation, for me only
 *   POST chat-report    { conversationId, seq, reason, note? }   one message of the other, to the admins;
 *                                                           also one they deleted for both, for 72 hours.
 *                                                           Of an image, the file is copied too (chatImageEvidence.ts)
 *   POST chat-block     { friendId, blocked }               stops the chat with a friend; the friendship stays
 *
 * Who is blocked is never told. In the chat: their messages are saved for them alone (silent_blocked) and
 * answered like any other, with one tick for ever. From the profile, which ends the friendship: they are
 * answered like anyone who is not a friend. Only who blocked is told to unblock.
 *
 * Refused while the switch (system_settings row 12) is hidden. Always with the player's session
 * (verifyPlayerSession), whatever playerTokenMode says: no field of the request names the acting player.
 * A conversation of others and one that does not exist get the same 404.
 * A verse and a forwarded message are told inside the encrypted text (chatContent.ts): no column for them.
 * Nothing of a message is ever logged. Texts are encrypted before they are saved and opened only here, for
 * a member (chatCrypto.ts); without the key every route is refused.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, sessionFailureStatus, verifyPlayerSession } from './playerSession.js';
import { attachAvatarIds } from './playerAvatar.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { MSG as SAFETY_MSG, REPORT_NOTE_MAX, cleanReportNote, isImageReason, isReportReason, isVoiceReason } from './playerSafety.js';
import { noteChildReport } from './chatAutoStop.js';
import { keepReportedFile } from './chatImageEvidence.js';
import { deletedText, keepDeletedText, saveMessageReport, warnAboutWords } from './chatSafety.js';
import { UNREADABLE_TEXT, chatKeyReady, openChat, openRows, sealChat } from './chatCrypto.js';
import { CARD_NOT_FORWARDED, CHAT_FORWARD_MAX, IMAGE_NOT_FORWARDED, VOICE_NOT_FORWARDED, ayahLabel, packContent, pageLabel, readAyahRef, readContent, readPageRef, shownVoice, type ChatContent } from './chatContent.js';
import { hiddenPresenceAmong } from './notificationPrefs.js';
import { presenceOf, typingAllowed } from './chatPrivacy.js';
import { afterAnswer, channelName, notifyNewMessage, signalChange } from './chatLive.js';
import { CHAT_SETTINGS_ROW_ID, readChatAndPrivacy } from './chatSwitches.js';
import { normalizeArabicText } from './arabicText.js';
import { ageRefusal, ageState, isClosed } from './chatAge.js';

export const CHAT_ACTIONS: ReadonlySet<string> = new Set([
  'chat-list',
  'chat-messages',
  'chat-send',
  'chat-forward',
  'chat-read',
  'chat-delete-for-me',
  'chat-delete-for-all',
  'chat-react',
  'chat-prefs',
  'chat-search',
  'chat-delete-conversation',
  'chat-report',
  'chat-block',
]);

export { CHAT_SETTINGS_ROW_ID };
export const CHAT_PAGE_SIZE = 30;
export const CHAT_LIST_LIMIT = 100;
/** Messages in one chat-delete-for-me. The same number in src/lib/chatStore.ts. */
export const CHAT_DELETE_MAX = 100;
/** Deleting for both: only this long after sending. The same in src/lib/chatStore.ts. */
export const CHAT_DELETE_FOR_ALL_MS = 60 * 60 * 1000;
/** In the place of the encrypted text of a message deleted for both. sealChat never makes it. */
export const DELETED_BODY = 'v0:deleted';
/** Reactions are numbers, 1 to 6: src/components/chat/reactions.tsx draws them. */
export const CHAT_REACTIONS = 6;
/** How long a conversation is muted. "always" is a date nobody reaches. */
export const MUTE_FOR: Record<string, () => string | null> = {
  '8h': () => new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
  week: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  always: () => '9999-12-31T00:00:00.000Z',
  off: () => null,
};
/** An open conversation is asked for once a minute at least: a little longer than that. */
export const OPEN_MS = 75_000;
const openNow = (place: any): boolean => Boolean(place?.open_until) && Date.parse(place.open_until) > Date.now();
const mutedNow = (place: any): boolean => Boolean(place?.muted_until) && Date.parse(place.muted_until) > Date.now();
const RANGE_MAX = 1000;
const SEARCH_ROWS = 3000;
/** In all the conversations together: the newest ones first, some at a time. */
const SEARCH_ALL_ROWS = 6000;
const SEARCH_AT_ONCE = 5;
/** So that one long conversation does not hide the others. */
export const CHAT_SEARCH_EACH = 10;
export const CHAT_SEARCH_RESULTS = 50;
const QUOTE_LENGTH = 160;
/** Checked here, before the encryption: SQL 39 limits only the size of the encrypted text. */
export const CHAT_BODY_MAX = 1000;
/** Two months: an older message is never read back, whether or not it was deleted yet. */
export const CHAT_RETENTION_DAYS = 60;

export const CHAT_MSG = {
  hidden: 'المحادثات غير متاحة حالياً',
  stopped: 'المحادثات متوقفة مؤقتاً، حاول لاحقاً',
  auth: 'سجّل الدخول من جديد أو حدّث التطبيق لفتح المحادثات',
  notFound: 'المحادثة غير موجودة',
  messageNotFound: 'الرسالة غير موجودة',
  badRequest: 'طلب غير صالح',
  empty: 'اكتب رسالة أولاً',
  tooLong: `الرسالة يجب ألا تزيد على ${CHAT_BODY_MAX} حرف`,
  /** Only for the player who blocked: it is their own block. */
  blockedByMe: 'ألغِ الحظر لتتمكن من المراسلة',
  /** Says nothing about a block. */
  notAllowed: 'لا يمكن إرسال الرسالة إلى هذا اللاعب',
  rate: 'أرسلت رسائل كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  tooLate: 'يمكن الحذف عند الطرفين خلال ساعة من الإرسال فقط',
  shortSearch: 'اكتب حرفين على الأقل',
  evidenceGone: 'مضى وقت الإبلاغ عن هذه الرسالة المحذوفة',
  reportRepeated: 'أبلغت عن هذه الرسالة من قبل',
} as const;

/** Hidden unless the switch says otherwise: a missing row or a failed read hides the chat too. */
export async function readChatVisible(db: any = supabaseAdmin): Promise<boolean> {
  try {
    const { data, error } = await db.from('system_settings').select('*').eq('id', CHAT_SETTINGS_ROW_ID).maybeSingle();
    if (error || !data) return false;
    return (data.version_control?.chatVisible ?? data.versionControl?.chatVisible) === true;
  } catch {
    return false;
  }
}

/** The text to save: no control characters (line breaks stay) or broken surrogates, trimmed. */
export function cleanChatBody(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]|\p{Cs}/gu, '').trim();
  // Only invisible characters: nothing to read
  return /[^\s\p{Cf}]/u.test(text) ? text : '';
}

/** A positive whole number (ids and message numbers), or null. */
function positive(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const MAX_PLAYER_ID = 2 ** 31 - 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const readableSince = () => new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** The data, or a throw: every database failure ends as "try again", never as an empty answer. */
async function must<T = any>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(String(error.code || 'db'));
  return data;
}

/** This player's place in the conversation, or null when they are not in it. */
export async function membership(conversationId: number, me: number): Promise<any | null> {
  return must(
    supabaseAdmin.from('chat_members').select('*').eq('conversation_id', conversationId).eq('player_id', me).maybeSingle()
  );
}

async function lastSeq(conversationId: number): Promise<number> {
  const row = await must(
    supabaseAdmin.from('chat_conversations').select('last_seq').eq('id', conversationId).maybeSingle()
  );
  return Number(row?.last_seq) || 0;
}

/** Moves one of my pointers forward, never back. */
async function advance(
  column: 'delivered_seq' | 'read_seq' | 'read_shown_seq' | 'cleared_seq', conversationId: number, me: number, seq: number
): Promise<void> {
  await must(
    supabaseAdmin
      .from('chat_members')
      .update({ [column]: seq })
      .eq('conversation_id', conversationId)
      .eq('player_id', me)
      .lt(column, seq)
  );
}

/**
 * "Delivered" says that the app is open. Who hides being online gives it only by opening the conversation,
 * never by an app that asks by itself. Unknown: as hidden.
 */
const hidesPresence = (me: number): Promise<boolean> =>
  hiddenPresenceAmong([me]).then((hidden) => hidden.has(me), () => true);

/** The players who hide "read". It works both ways: who hides it does not see it either. */
async function readReceiptHiders(ids: number[]): Promise<Set<number>> {
  const rows = await must<any[]>(
    supabaseAdmin.from('chat_settings').select('player_id').eq('hide_read_receipts', true).in('player_id', ids)
  );
  return new Set((rows || []).map((r) => Number(r.player_id)));
}

/** Up to which message each friend shows that they read. Not read: none. */
async function readShownTo(me: number, conversationIds: number[]): Promise<Map<number, number>> {
  const { data } = await supabaseAdmin.from('chat_members').select('conversation_id, read_shown_seq').in('conversation_id', conversationIds).neq('player_id', me);
  return new Map((data || []).map((r: any) => [Number(r.conversation_id), Number(r.read_shown_seq) || 0]));
}

/** An opened text in words. */
const wordsOf = (opened: string): string => readContent(opened)?.text ?? UNREADABLE_TEXT;
const shownContent = (opened: string) => {
  const content = readContent(opened);
  return { body: content?.text ?? UNREADABLE_TEXT, ...(content?.ayah ? { ayah: content.ayah } : {}), ...(content?.page ? { page: content.page } : {}), ...(content?.forwarded ? { forwarded: true } : {}), ...(content?.card ? { card: content.card } : {}),
    // Its size only, to keep its place. The number of the image is never answered (chatImages.ts)
    ...(content?.image ? { image: { width: content.image.width, height: content.image.height } } : {}), ...(content?.imageRemoved ? { imageRemoved: true } : {}), ...(content ? shownVoice(content) : {}) };
};

const shownMessage = (row: any, me: number) => ({
  seq: Number(row.seq),
  mine: Number(row.sender_id) === me,
  createdAt: row.created_at,
  ...(row.body === DELETED_BODY ? { body: '', deleted: true } : shownContent(row.body)),
});

/** Before SQL 40 the columns are not there: no reactions. hideTheirs: I blocked them in the chat. */
function reactionsOf(row: any, me: number, hideTheirs: boolean) {
  const [mine, theirs] = Number(row.sender_id) === me
    ? [row.sender_reaction, row.recipient_reaction] : [row.recipient_reaction, row.sender_reaction];
  return { ...(mine ? { reaction: Number(mine) } : {}), ...(theirs && !hideTheirs ? { otherReaction: Number(theirs) } : {}) };
}

/** Can this player see the row? Cleared, hidden, silent or old: no. */
const canSee = (row: any, me: number, mine: any): boolean =>
  Number(row.seq) > (Number(mine.cleared_seq) || 0) && row.created_at >= readableSince()
  && !(Number(row.sender_id) === me ? row.hidden_for_sender : row.hidden_for_recipient);

/** The messages answered by these rows, as this player may see them now: read again each time, never copied. */
async function quotesFor(rows: any[], me: number, mine: any, conversationId: number): Promise<Map<number, any>> {
  const seqs = [...new Set(rows.map((r) => Number(r.reply_seq)).filter((n) => n > 0))];
  if (seqs.length === 0) return new Map();
  const found = await must<any[]>(supabaseAdmin.from('chat_messages').select('*').eq('conversation_id', conversationId).in('seq', seqs));
  const seen = new Map<number, any>((found || []).filter((r) => canSee(r, me, mine)).map((r) => [Number(r.seq), r]));
  return new Map(seqs.map((seq) => {
    const row = seen.get(seq);
    const text = !row || row.body === DELETED_BODY ? null : openChat(row.body, Number(row.sender_id));
    return [seq, text === null
      ? { seq, mine: row ? Number(row.sender_id) === me : false, body: '', missing: true }
      : { seq, mine: Number(row.sender_id) === me, body: [...wordsOf(text)].slice(0, QUOTE_LENGTH).join('') }];
  }));
}
const withQuote = (row: any, quotes: Map<number, any>) => {
  const quote = quotes.get(Number(row.reply_seq));
  return quote && row.body !== DELETED_BODY ? { replyTo: quote } : {};
};

/** Every message of mine says whether it arrived; a silent one never did, wherever the pointer went since. */
const withDelivered = (row: any, me: number, otherDeliveredSeq: number) => ({
  ...shownMessage(row, me),
  ...(Number(row.sender_id) === me ? { delivered: !row.silent_blocked && Number(row.seq) <= otherDeliveredSeq } : {}),
});

/** beside: what else goes with the list of the conversations, and with no other action (api/friends.ts). It never throws, and changes nothing of them. */
export async function handleChatAction(action: string, req: VercelRequest, res: VercelResponse, beside?: (me: number) => Promise<Record<string, unknown>>, toGroup?: ToGroup) {
  const isRead = action === 'chat-list' || action === 'chat-messages';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  // Read together, and answered in this order
  const leaving = action === 'chat-send' && extractBearerToken(req) ? getPendingDeletionPlayerIds(supabaseAdmin) : undefined;
  const [switches, check] = await Promise.all([readChatAndPrivacy(), extractBearerToken(req) ? verifyPlayerSession(req) : null]);
  if (!switches?.chat) return res.status(403).json({ code: 'CHAT_HIDDEN', error: CHAT_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!check) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: CHAT_MSG.auth });
  if (check.ok === false) return res.status(sessionFailureStatus(check.code)).json({ code: check.code });
  const me = check.session.playerId;
  /** SQL 60 and its switch (chatPrivacy.ts). Off: everything as before it. */
  const { privacy } = switches;
  const young = await ageRefusal(me);
  if (young) return res.status(young.status).json(young.body);
  if (!chatKeyReady()) {
    console.error('[chat] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'CHAT_STOPPED', error: CHAT_MSG.stopped });
  }

  try {
    if (action === 'chat-list') {
      // Neither throws
      const together = Promise.all([beside?.(me), privacy ? presenceOf(me) : null]).then(([more, presence]) => ({ ...more, ...(presence ? { presence } : {}) }));
      return await listConversations(me, res, together, privacy);
    }
    if (action === 'chat-send') return await sendMessage(me, req.body, res, leaving);
    if (action === 'chat-block') return await setBlock(me, req.body, res);

    const input: any = isRead ? req.query : req.body;
    if (action === 'chat-search' && input?.conversationId === undefined) return await searchAll(me, input?.text, res);
    const conversationId = positive(input?.conversationId);
    const mine = conversationId ? await membership(conversationId, me) : null;
    if (!conversationId || !mine) return res.status(404).json({ error: CHAT_MSG.notFound });

    if (action === 'chat-messages') return await readMessages(me, mine, conversationId, input, res, privacy);
    if (action === 'chat-forward') return await forwardMessage(me, mine, conversationId, input, res, toGroup);
    if (action === 'chat-read') return await markRead(me, mine, conversationId, input.seq, res);
    if (action === 'chat-delete-for-me') return await deleteForMe(me, mine, conversationId, input, res);
    if (action === 'chat-delete-for-all') return await deleteForAll(me, mine, conversationId, input.seq, res);
    if (action === 'chat-react') return await react(me, mine, conversationId, input, res);
    if (action === 'chat-prefs') return await savePrefs(me, mine, conversationId, input, res);
    if (action === 'chat-search') return await searchMessages(me, mine, conversationId, input.text, res);
    if (action === 'chat-report') return await reportMessage(me, mine, conversationId, input, res);
    return await deleteConversation(me, conversationId, res);
  } catch (e: any) {
    console.error(`[chat] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'CHAT_UNAVAILABLE', error: CHAT_MSG.failed });
  }
}

/** The other players of these conversations. */
export async function othersIn(me: number, conversationIds: any[]): Promise<number[]> {
  if (conversationIds.length === 0) return [];
  const others = await must<any[]>(
    supabaseAdmin.from('chat_members').select('player_id').in('conversation_id', conversationIds).neq('player_id', me)
  );
  return others.map((r) => Number(r.player_id));
}

async function setBlock(me: number, body: any, res: VercelResponse) {
  const friendId = positive(body?.friendId);
  if (!friendId || friendId > MAX_PLAYER_ID || friendId === me || typeof body?.blocked !== 'boolean') {
    return res.status(400).json({ error: CHAT_MSG.badRequest });
  }
  const result = await must<any>(
    supabaseAdmin.rpc('chat_set_block', { p_player: me, p_other: friendId, p_blocked: body.blocked })
  );
  if (result !== 'ok') return res.status(404).json({ error: CHAT_MSG.notFound });
  return res.status(200).json({ success: true, blocked: body.blocked });
}

async function listConversations(me: number, res: VercelResponse, beside: Promise<Record<string, unknown>>, privacy: boolean) {
  const places = await must<any[]>(supabaseAdmin.from('chat_members').select('*').eq('player_id', me)) || [];
  const placeOf = new Map(places.map((p) => [Number(p.conversation_id), p]));
  const blockedIds = await othersIn(me, places.filter((p) => p.chat_blocked).map((p) => p.conversation_id));
  // Mine alone, and also of a conversation with nothing to list
  const blocks = {
    ...(blockedIds.length ? { blockedIds } : {}),
    ...(places.some(hasExtras) ? { extras: true } : {}),
  };
  const rows = openRows((await must<any[]>(
    supabaseAdmin.rpc('chat_list', { p_player: me, p_since: readableSince(), p_limit: CHAT_LIST_LIMIT })
  )) || []);
  if (rows.length === 0) return res.status(200).json({ conversations: [], ...blocks, ...(await beside) });

  const arrived = rows.filter((r) => Number(r.delivered_seq) < Number(r.seq));
  const tellsArrival = arrived.length > 0 && !(await hidesPresence(me));
  const otherIds = rows.map((r) => Number(r.other_id));
  const [players, hiders, leaving, conversationRows, shownRead] = await Promise.all([
    must<any[]>(supabaseAdmin.from('players').select('id, name, username, uniquePlayerId').in('id', otherIds))
      .then((found) => attachAvatarIds<any>(supabaseAdmin, found)),
    readReceiptHiders([me, ...otherIds]),
    getPendingDeletionPlayerIds(supabaseAdmin),
    must<any[]>(supabaseAdmin.from('chat_conversations').select('*').in('id', rows.map((r) => Number(r.conversation_id)))),
    privacy ? readShownTo(me, rows.map((r) => Number(r.conversation_id))) : null,
    // This device has the last messages now
    ...(tellsArrival ? arrived : [])
      .map((r) => advance('delivered_seq', Number(r.conversation_id), me, Number(r.seq))),
  ] as [Promise<any[]>, Promise<Set<number>>, Promise<Set<number>>, Promise<any[]>, Promise<Map<number, number>> | null]);
  const channels = new Map((conversationRows || []).map((c) => [Number(c.id), channelName(c)]));
  const byId = new Map(players.map((p) => [Number(p.id), p]));

  const conversations = rows.flatMap((r) => {
    const other = byId.get(Number(r.other_id));
    // An account in its three days before deletion is not shown, like in the friends list
    if (!other || leaving.has(Number(other.id))) return [];
    const receipts = !hiders.has(me) && !hiders.has(Number(other.id));
    const place = placeOf.get(Number(r.conversation_id));
    const channel = place?.chat_blocked ? undefined : channels.get(Number(r.conversation_id));
    return [{
      conversationId: Number(r.conversation_id),
      player: { id: other.id, name: other.name, username: other.username, uniquePlayerId: other.uniquePlayerId, avatarId: other.avatarId ?? null },
      lastMessage: shownMessage(r, me),
      unread: Number(r.unread) || 0,
      ...(mutedNow(place) ? { mutedUntil: place.muted_until } : {}),
      ...(place?.pinned ? { pinned: true } : {}),
      ...(channel ? { channel } : {}),
      otherDeliveredSeq: Number(r.other_delivered_seq) || 0,
      // One answer for "hides it" and "has not read"
      otherReadSeq: shownRead ? (receipts && shownRead.get(Number(r.conversation_id))) || 0 : receipts ? Number(r.other_read_seq) : null,
    }];
  });
  return res.status(200).json({ conversations, ...blocks, ...(await beside) });
}

/** Only to show or hide the writing box: chat_send checks the friendship and the block itself. */
async function areFriends(me: number, other: number): Promise<boolean> {
  if (!other) return false;
  const rows = await must<any[]>(
    supabaseAdmin
      .from('friendships')
      .select('id')
      .eq('status', 'ACCEPTED')
      .or(`and(user_id.eq.${me},friend_id.eq.${other}),and(user_id.eq.${other},friend_id.eq.${me})`)
      .limit(1)
  );
  return (rows || []).length > 0;
}

async function readMessages(me: number, mine: any, conversationId: number, input: any, res: VercelResponse, privacy: boolean) {
  const beforeValue = input.before;
  const before = beforeValue === undefined || beforeValue === '' ? null : positive(beforeValue);
  if (before === null && beforeValue !== undefined && beforeValue !== '') return res.status(400).json({ error: CHAT_MSG.badRequest });

  // From "before" back to this message, to show it in its place
  const until = before ? positive(input.until) : null;
  const size = until ? RANGE_MAX : CHAT_PAGE_SIZE;

  let query = supabaseAdmin
    .from('chat_messages')
    .select('*') // silent_blocked is there only after SQL 38
    .eq('conversation_id', conversationId)
    .gt('seq', Number(mine.cleared_seq) || 0)
    .gte('created_at', readableSince())
    .or(`and(sender_id.eq.${me},hidden_for_sender.eq.false),and(sender_id.neq.${me},hidden_for_recipient.eq.false)`);
  if (before) query = query.lt('seq', before);
  if (until) query = query.gte('seq', until);
  const [found, other, conversation] = await Promise.all([
    must<any[]>(query.order('seq', { ascending: false }).limit(until ? size : size + 1)),
    must<any>(
      supabaseAdmin.from('chat_members').select('*').eq('conversation_id', conversationId).neq('player_id', me).maybeSingle()
    ),
    must<any>(supabaseAdmin.from('chat_conversations').select('*').eq('id', conversationId).maybeSingle()),
  ]);
  const page = openRows((found || []).slice(0, size));
  const newest = Number(page[0]?.seq) || 0;
  // In front of the player: no notifications of it. Written again only when it is about to end
  const marks = input.open === '1' && !before && hasExtras(mine) && !(Date.parse(mine.open_until) > Date.now() + OPEN_MS - 15_000);
  const arrived = newest > Number(mine.delivered_seq) && (input.open === '1' || !(await hidesPresence(me)));
  const [hiders, canSend, quotes] = await Promise.all([
    readReceiptHiders([me, Number(other?.player_id) || me]),
    areFriends(me, Number(other?.player_id)),
    quotesFor(page, me, mine, conversationId),
    arrived ? advance('delivered_seq', conversationId, me, newest) : null,
    marks ? must(supabaseAdmin.from('chat_members').update({ open_until: new Date(Date.now() + OPEN_MS).toISOString() }).eq('conversation_id', conversationId).eq('player_id', me)) : null,
  ]);
  const receipts = hiders.size === 0;
  // Said both ways, so that the app follows it. Who blocked me in the chat changes nothing here: that is never told
  const typing = privacy ? { typing: canSend && !mine.chat_blocked && await typingAllowed(me, Number(other?.player_id)) } : {};
  const otherDeliveredSeq = Number(other?.delivered_seq) || 0;

  // Who blocked neither writes nor listens. Who is blocked is not told: what they type reaches nobody.
  const channel = canSend && !mine.chat_blocked ? channelName(conversation) : undefined;
  return res.status(200).json({
    conversationId,
    messages: page.reverse().map((row) => ({
      ...withDelivered(row, me, otherDeliveredSeq), ...reactionsOf(row, me, Boolean(mine.chat_blocked)), ...withQuote(row, quotes),
    })),
    hasMore: until !== null || (found || []).length > CHAT_PAGE_SIZE,
    myReadSeq: Number(mine.read_seq) || 0,
    otherDeliveredSeq,
    otherReadSeq: privacy ? (receipts && Number(other?.read_shown_seq)) || 0 : receipts ? Number(other?.read_seq) || 0 : null,
    ...typing,
    // false: the friendship ended, or a block from the profile ended it (the answer does not say which)
    canSend,
    // The friend receives no images from this player: told before one is chosen (chatImages.ts)
    ...(other?.images_off ? { imagesOff: true } : {}),
    // Nor voice messages (chatVoice.ts)
    ...(other?.voice_off ? { voiceOff: true } : {}),
    ...(hasExtras(mine) ? { extras: true } : {}),
    ...(channel ? { channel } : {}),
  });
}

export interface Answer { status: number; body: any }
export interface FriendTarget { friendId: number; clientId: string }
export interface GroupTarget { groupId: number; clientId: string }
/** How a message goes to a group. Given by api/friends.ts: this file knows nothing of the groups. */
export type ToGroup = (me: number, target: GroupTarget, content: ChatContent) => Promise<Answer>;

/** The friend and the number made on the device, or null. */
export function readTarget(me: number, value: any): FriendTarget | null {
  const friendId = positive(value?.friendId);
  const clientId = typeof value?.clientId === 'string' && UUID.test(value.clientId) ? value.clientId.toLowerCase() : null;
  return friendId && friendId <= MAX_PLAYER_ID && friendId !== me && clientId ? { friendId, clientId } : null;
}

async function sendMessage(me: number, body: any, res: VercelResponse, leaving?: Promise<Set<number>>) {
  const target = readTarget(me, body);
  if (!target) return res.status(400).json({ error: CHAT_MSG.badRequest });
  let content: ChatContent;
  if (body.ayah !== undefined) {
    const ayah = readAyahRef(body.ayah);
    // A verse has no words beside it
    if (!ayah || (body.body ?? '') !== '') return res.status(400).json({ error: CHAT_MSG.badRequest });
    content = { text: ayahLabel(ayah), ayah };
  } else if (body.page !== undefined) {
    const page = readPageRef(body.page);
    if (!page || (body.body ?? '') !== '') return res.status(400).json({ error: CHAT_MSG.badRequest });
    content = { text: pageLabel(page), page };
  } else {
    content = { text: cleanChatBody(body.body) };
    if (!content.text) return res.status(400).json({ error: CHAT_MSG.empty });
    // By character, not by UTF-16 unit
    if ([...content.text].length > CHAT_BODY_MAX) return res.status(400).json({ error: CHAT_MSG.tooLong });
  }
  const answer = await deliverToFriend(me, target, content, body.replyTo, undefined, leaving);
  return res.status(answer.status).json(answer.body);
}

/** The only way a message is sent: friendship, block, rate, encryption, filter, signal and notification. notify: another notification than "a new message". */
export async function deliverToFriend(me: number, { friendId, clientId }: FriendTarget, content: ChatContent, replyTo?: unknown, notify = () => notifyNewMessage(me, friendId), leaving = getPendingDeletionPlayerIds(supabaseAdmin)): Promise<Answer> {
  const notAllowed = { status: 403, body: { code: 'CHAT_NOT_ALLOWED', error: CHAT_MSG.notAllowed } };
  // Nor to an account closed for its age. One that has not answered yet finds the message after its "yes"
  const [gone, age] = await Promise.all([leaving, ageState(friendId)]);
  if (gone.has(friendId) || isClosed(age)) return notAllowed;

  // Friendship, block, rate and repeat are checked there, in one transaction with the saving. It does not
  // tell that a message was saved silently, so nothing below can.
  const result = await must<any>(
    supabaseAdmin.rpc('chat_send', { p_sender: me, p_recipient: friendId, p_client_id: clientId, p_body: sealChat(packContent(content), me) })
  );
  switch (result?.status) {
    case 'sent':
    case 'duplicate': {
      // Never stops the message: it is saved already
      const conversationId = Number(result.conversation_id);
      const quote = await saveReply(me, conversationId, Number(result.seq), replyTo);
      const [warning] = await Promise.all([
        warnAboutWords(me, friendId, content.text, result.status === 'sent'),
        result.status === 'sent' ? afterAnswer(tellFriend(friendId, conversationId, notify)) : null,
      ]);
      return {
        status: 200,
        body: {
          conversationId,
          message: { ...withDelivered(openRows([{ ...result, sender_id: me }])[0], me, 0), ...quote },
          duplicate: result.status === 'duplicate',
          ...(warning ? { warning } : {}),
        },
      };
    }
    case 'blocked_by_me':
      return { status: 403, body: { code: 'CHAT_BLOCKED_BY_ME', error: CHAT_MSG.blockedByMe } };
    case 'blocked': // before SQL 38
    case 'not_friends':
      return notAllowed;
    case 'rate_limited':
      return { status: 429, body: { code: 'CHAT_RATE_LIMIT', error: CHAT_MSG.rate } };
    case 'invalid':
      return { status: 400, body: { error: CHAT_MSG.badRequest } };
    default:
      throw new Error('chat_send');
  }
}

/** One to five friends and groups together, none twice, or null. Groups only when `groups` says so. */
export function readTargets(me: number, value: unknown, groups: boolean): (FriendTarget | GroupTarget)[] | null {
  const asked: any[] = Array.isArray(value) ? value : [];
  if (asked.length === 0 || asked.length > CHAT_FORWARD_MAX) return null;
  const targets = asked.flatMap((t): (FriendTarget | GroupTarget)[] => {
    if (!groups || t?.groupId === undefined) { const friend = readTarget(me, t); return friend ? [friend] : []; }
    const groupId = positive(t.groupId);
    return groupId && t.friendId === undefined && typeof t.clientId === 'string' && UUID.test(t.clientId) ? [{ groupId, clientId: t.clientId.toLowerCase() }] : [];
  });
  const distinct = (key: (t: FriendTarget | GroupTarget) => string) => new Set(targets.map(key)).size === asked.length;
  return distinct((t) => ('groupId' in t ? `g${t.groupId}` : `f${t.friendId}`)) && distinct((t) => t.clientId) ? targets : null;
}
/** One refused does not stop the others: each has its own answer, the one chat-send (or group-send) would give. */
export const forwardTo = (me: number, targets: (FriendTarget | GroupTarget)[], content: ChatContent, toGroup?: ToGroup): Promise<any[]> =>
  Promise.all(targets.map(async (target) => {
    const copy = { ...content, forwarded: true };
    const { clientId: _clientId, ...where } = target;
    const answer = await ('groupId' in target ? toGroup!(me, target, copy) : deliverToFriend(me, target, copy)).catch((e: any): Answer => {
      console.error(`[chat] chat-forward failed for one ${'groupId' in target ? 'group' : 'friend'}: ${e?.message}`);
      return { status: 503, body: { code: 'CHAT_UNAVAILABLE', error: CHAT_MSG.failed } };
    });
    return { ...where, ok: answer.status === 200, ...answer.body };
  }));

/**
 * The text comes from the database, never from the device. Only a message this player can see: a member,
 * and not deleted, hidden, cleared, silent or old.
 */
async function forwardMessage(me: number, mine: any, conversationId: number, input: any, res: VercelResponse, toGroup?: ToGroup) {
  const seq = positive(input?.seq);
  const targets = readTargets(me, input?.to, Boolean(toGroup));
  if (!seq || !targets) return res.status(400).json({ error: CHAT_MSG.badRequest });

  const message = await visibleMessage(me, mine, conversationId, seq);
  if (!message) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  const opened = openChat(message.body, Number(message.sender_id));
  const content = opened === null ? null : readContent(opened);
  if (!content) throw new Error('the forwarded message did not open');
  if (content.card) return res.status(403).json(CARD_NOT_FORWARDED);
  if (content.image || content.imageRemoved) return res.status(403).json(IMAGE_NOT_FORWARDED);
  if (content.voice || content.voiceRemoved) return res.status(403).json(VOICE_NOT_FORWARDED);

  return res.status(200).json({ results: await forwardTo(me, targets, content, toGroup) });
}

/**
 * The number of the answered message, beside the saved one. A failure throws: the app sends again with the
 * same clientId and comes back here. A message this player cannot see is not quoted.
 */
async function saveReply(me: number, conversationId: number, seq: number, value: unknown): Promise<{ replyTo?: any }> {
  const target = positive(value);
  if (!target || target >= seq) return {};
  const mine = await membership(conversationId, me);
  // Before SQL 40
  if (!mine || !hasExtras(mine)) return {};
  const quote = (await quotesFor([{ reply_seq: target }], me, mine, conversationId)).get(target);
  if (!quote || quote.missing) return {};
  await must(supabaseAdmin.from('chat_messages').update({ reply_seq: target }).eq('conversation_id', conversationId).eq('seq', seq).eq('sender_id', me));
  return { replyTo: quote };
}

/** Nothing to a friend who blocked this player in the chat. The answer to the sender never says so. */
async function tellFriend(friendId: number, conversationId: number, notify: () => Promise<void>): Promise<void> {
  const asked = membership(conversationId, friendId).catch(() => null);
  const signal = signalChange(conversationId, asked.then((place) => Boolean(place) && !place.chat_blocked));
  const place = await asked;
  const quiet = !place || place.chat_blocked || mutedNow(place) || openNow(place) || await ageState(friendId) !== 'confirmed';
  await Promise.all([signal, quiet ? null : notify()]);
}

/** The columns of SQL 40 are there. */
const hasExtras = (place: any): boolean => place?.muted_until !== undefined;

export async function otherPlace(conversationId: number, me: number): Promise<any | null> {
  return must<any>(supabaseAdmin.from('chat_members').select('*').eq('conversation_id', conversationId).neq('player_id', me).maybeSingle());
}
/** Something changed in a message the friend may be looking at. One they never got, or hid: nothing, even after a block ended. */
async function tellChange(me: number, conversationId: number, message: any): Promise<void> {
  if (Number(message.sender_id) === me ? message.hidden_for_recipient : message.hidden_for_sender) return;
  const other = await otherPlace(conversationId, me).catch(() => null);
  if (other && !other.chat_blocked) await signalChange(conversationId);
}

async function deleteForAll(me: number, mine: any, conversationId: number, seqValue: unknown, res: VercelResponse) {
  const seq = positive(seqValue);
  if (!seq) return res.status(400).json({ error: CHAT_MSG.badRequest });
  const message = await visibleMessage(me, mine, conversationId, seq);
  if (!message || Number(message.sender_id) !== me) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  if (Date.parse(message.created_at) < Date.now() - CHAT_DELETE_FOR_ALL_MS) return res.status(400).json({ error: CHAT_MSG.tooLate });
  // First the copy: a text is never erased without it. A failure here leaves the message as it was
  await keepDeletedText(conversationId, seq, message.body);
  await must(
    supabaseAdmin
      .from('chat_messages')
      .update({ body: DELETED_BODY, reply_seq: null, sender_reaction: 0, recipient_reaction: 0 })
      .eq('conversation_id', conversationId).eq('seq', seq).eq('sender_id', me)
  );
  await afterAnswer(tellChange(me, conversationId, message));
  return res.status(200).json({ success: true });
}

async function react(me: number, mine: any, conversationId: number, input: any, res: VercelResponse) {
  const seq = positive(input.seq);
  const reaction = input.reaction;
  if (!seq || !Number.isInteger(reaction) || reaction < 0 || reaction > CHAT_REACTIONS) return res.status(400).json({ error: CHAT_MSG.badRequest });
  if (mine.chat_blocked) return res.status(403).json({ code: 'CHAT_BLOCKED_BY_ME', error: CHAT_MSG.blockedByMe });
  const [message, other] = await Promise.all([visibleMessage(me, mine, conversationId, seq), otherPlace(conversationId, me)]);
  if (!message) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  if (!(await areFriends(me, Number(other?.player_id)))) return res.status(403).json({ code: 'CHAT_NOT_ALLOWED', error: CHAT_MSG.notAllowed });
  const column = Number(message.sender_id) === me ? 'sender_reaction' : 'recipient_reaction';
  await must(supabaseAdmin.from('chat_messages').update({ [column]: reaction }).eq('conversation_id', conversationId).eq('seq', seq));
  await afterAnswer(tellChange(me, conversationId, message));
  return res.status(200).json({ success: true });
}

async function savePrefs(me: number, mine: any, conversationId: number, input: any, res: VercelResponse) {
  const mute = typeof input.mute === 'string' && Object.hasOwn(MUTE_FOR, input.mute) ? MUTE_FOR[input.mute]() : undefined;
  const patch = { ...(mute !== undefined ? { muted_until: mute } : {}), ...(typeof input.pinned === 'boolean' ? { pinned: input.pinned } : {}),
    // The player left it
    ...(input.open === false ? { open_until: null } : {}) };
  if (Object.keys(patch).length === 0) return res.status(400).json({ error: CHAT_MSG.badRequest });
  if (!hasExtras(mine)) throw new Error('SQL 40 is missing');
  await must(supabaseAdmin.from('chat_members').update(patch).eq('conversation_id', conversationId).eq('player_id', me));
  return res.status(200).json({ success: true, ...(mute !== undefined ? { mutedUntil: mute } : {}) });
}

/** The saved texts are encrypted, so the database cannot search them: they are opened and compared here. */
const plain = (text: string) => normalizeArabicText(text).toLowerCase();
const searchWords = (value: unknown): string | null => {
  const wanted = typeof value === 'string' && value.length <= 100 ? plain(value).trim() : '';
  return [...wanted].length < 2 ? null : wanted;
};
async function findIn(me: number, mine: any, conversationId: number, wanted: string, maxRows: number, maxResults: number) {
  const results: any[] = [];
  let before = Number.MAX_SAFE_INTEGER;
  let looked = 0;
  let more = true;
  while (more && looked < maxRows && results.length < maxResults) {
    const rows: any[] = await must<any[]>(
      supabaseAdmin
        .from('chat_messages').select('*').eq('conversation_id', conversationId)
        .gt('seq', Number(mine.cleared_seq) || 0).lt('seq', before).gte('created_at', readableSince())
        .order('seq', { ascending: false }).limit(RANGE_MAX)
    ) || [];
    for (const row of rows) {
      if (results.length >= maxResults) break;
      if (row.body === DELETED_BODY || !canSee(row, me, mine)) continue;
      const text = openChat(row.body, Number(row.sender_id));
      if (text !== null && plain(wordsOf(text)).includes(wanted)) results.push(shownMessage({ ...row, body: text }, me));
    }
    looked += rows.length;
    more = rows.length === RANGE_MAX;
    before = Number(rows.at(-1)?.seq) || 0;
  }
  return { results, looked, partial: more || results.length >= maxResults };
}
async function searchMessages(me: number, mine: any, conversationId: number, value: unknown, res: VercelResponse) {
  const wanted = searchWords(value);
  if (!wanted) return res.status(400).json({ error: CHAT_MSG.shortSearch });
  const { results, partial } = await findIn(me, mine, conversationId, wanted, SEARCH_ROWS, CHAT_SEARCH_RESULTS);
  return res.status(200).json({ results, ...(partial ? { partial: true } : {}) });
}

/** In the conversations of the player's own list, each result with its conversation. */
async function searchAll(me: number, value: unknown, res: VercelResponse) {
  const wanted = searchWords(value);
  if (!wanted) return res.status(400).json({ error: CHAT_MSG.shortSearch });
  const [places, listed] = await Promise.all([
    must<any[]>(supabaseAdmin.from('chat_members').select('*').eq('player_id', me)),
    must<any[]>(supabaseAdmin.rpc('chat_list', { p_player: me, p_since: readableSince(), p_limit: CHAT_LIST_LIMIT })),
  ]);
  const placeOf = new Map((places || []).map((p) => [Number(p.conversation_id), p]));
  const ids = [...(listed || [])].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((r) => Number(r.conversation_id)).filter((id) => placeOf.has(id));
  const results: any[] = [];
  let looked = 0;
  let partial = false;
  let next = 0;
  for (; next < ids.length && looked < SEARCH_ALL_ROWS && results.length < CHAT_SEARCH_RESULTS; next += SEARCH_AT_ONCE) {
    const found = await Promise.all(ids.slice(next, next + SEARCH_AT_ONCE).map(async (conversationId) =>
      ({ conversationId, ...(await findIn(me, placeOf.get(conversationId), conversationId, wanted, RANGE_MAX, CHAT_SEARCH_EACH)) })));
    for (const one of found) {
      looked += one.looked;
      partial ||= one.partial;
      results.push(...one.results.map((m) => ({ ...m, conversationId: one.conversationId })));
    }
  }
  partial ||= next < ids.length || results.length > CHAT_SEARCH_RESULTS;
  results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return res.status(200).json({ results: results.slice(0, CHAT_SEARCH_RESULTS), ...(partial ? { partial: true } : {}) });
}

async function markRead(me: number, mine: any, conversationId: number, seqValue: unknown, res: VercelResponse) {
  const seq = positive(seqValue);
  if (!seq) return res.status(400).json({ error: CHAT_MSG.badRequest });
  // Never past the last message: later ones would arrive as already read
  const upTo = Math.min(seq, await lastSeq(conversationId));
  await Promise.all([
    advance('read_seq', conversationId, me, upTo),
    advance('delivered_seq', conversationId, me, upTo),
  ]);
  // The friend's ticks turn at once, unless one of the two hides "read": then nobody hears of it, and what was read
  // meanwhile is not shown later either (read_shown_seq, SQL 60)
  await afterAnswer((async () => {
    const other = await otherPlace(conversationId, me).catch(() => null);
    if (!other || (await readReceiptHiders([me, Number(other.player_id)])).size > 0) return;
    if (mine.read_shown_seq !== undefined) await advance('read_shown_seq', conversationId, me, upTo);
    if (!other.chat_blocked) await signalChange(conversationId);
  })());
  return res.status(200).json({ success: true });
}

/** The message as this player sees it: not cleared, not hidden by them, not older than two months. It may be deleted for both. */
async function messageInSight(me: number, mine: any, conversationId: number, seq: number): Promise<any | null> {
  const message = await must<any>(
    supabaseAdmin
      .from('chat_messages')
      .select('sender_id, client_id, body, created_at, hidden_for_sender, hidden_for_recipient')
      .eq('conversation_id', conversationId)
      .eq('seq', seq)
      .gt('seq', Number(mine.cleared_seq) || 0)
      .gte('created_at', readableSince())
      .maybeSingle()
  );
  if (!message) return null;
  return (Number(message.sender_id) === me ? message.hidden_for_sender : message.hidden_for_recipient) ? null : message;
}
/** Only one that still has its text. */
export async function visibleMessage(me: number, mine: any, conversationId: number, seq: number): Promise<any | null> {
  const message = await messageInSight(me, mine, conversationId, seq);
  return message?.body === DELETED_BODY ? null : message;
}

/** The text comes from the database: nothing the device sends about the message is read. */
async function reportMessage(me: number, mine: any, conversationId: number, input: any, res: VercelResponse) {
  const seq = positive(input?.seq);
  if (!seq) return res.status(400).json({ error: CHAT_MSG.badRequest });
  const reason = input.reason;
  if (!isReportReason(reason) && !isImageReason(reason) && !isVoiceReason(reason)) return res.status(400).json({ error: SAFETY_MSG.badReason });
  const note = cleanReportNote(input.note);
  if (note && note.length > REPORT_NOTE_MAX) return res.status(400).json({ error: SAFETY_MSG.noteTooLong });
  const message = await messageInSight(me, mine, conversationId, seq);
  if (!message) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  if (Number(message.sender_id) === me) return res.status(400).json({ error: SAFETY_MSG.self });
  // Deleted for both: the copy goes to the report, and is never answered to the player
  const stored = message.body === DELETED_BODY ? await deletedText(conversationId, seq) : message.body;
  if (stored === null) return res.status(410).json({ error: CHAT_MSG.evidenceGone });

  const text = openChat(stored, Number(message.sender_id));
  if (text === null) throw new Error('the reported message did not open');
  const content = readContent(text);
  const file = content?.image ? 'image' : content?.voice ? 'voice' : null;
  const fits = isReportReason(reason) || (file === 'image' ? isImageReason(reason) : file === 'voice' && isVoiceReason(reason));
  if (!fits) return res.status(400).json({ error: isImageReason(reason) ? SAFETY_MSG.notAnImage : SAFETY_MSG.notAVoice });
  const saved = await saveMessageReport({ reporter: me, conversationId, seq, reason, note, message: { ...message, body: file ? text : wordsOf(text) } });
  if (saved === 'repeated') return res.status(409).json({ error: CHAT_MSG.reportRepeated });
  if (file) await keepReportedFile(file, me, saved.id, { ...message, body: stored });
  if (reason === 'child_danger') await noteChildReport(Number(message.sender_id));
  return res.status(200).json({ success: true, message: SAFETY_MSG.reported });
}

async function deleteForMe(me: number, mine: any, conversationId: number, input: any, res: VercelResponse) {
  const asked: unknown[] = Array.isArray(input?.seqs) ? input.seqs : [input?.seq];
  if (asked.length === 0 || asked.length > CHAT_DELETE_MAX) return res.status(400).json({ error: CHAT_MSG.badRequest });
  const seqs = asked.map(positive);
  if (seqs.includes(null)) return res.status(400).json({ error: CHAT_MSG.badRequest });
  const found = await must<any[]>(
    supabaseAdmin
      .from('chat_messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .in('seq', seqs)
      .gt('seq', Number(mine.cleared_seq) || 0)
      .gte('created_at', readableSince())
  );
  const isMine = (m: any) => Number(m.sender_id) === me;
  // A silent message of the other: the same answer as one that does not exist
  const messages = (found || []).filter((m) => isMine(m) || !m.silent_blocked);
  if (messages.length === 0) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  const hide = (column: string, rows: any[]) => (rows.length === 0 ? null : must(
    supabaseAdmin.from('chat_messages').update({ [column]: true }).eq('conversation_id', conversationId).in('seq', rows.map((m) => m.seq))
  ));
  await Promise.all([
    hide('hidden_for_sender', messages.filter(isMine)),
    hide('hidden_for_recipient', messages.filter((m) => !isMine(m))),
  ]);
  return res.status(200).json({ success: true });
}

async function deleteConversation(me: number, conversationId: number, res: VercelResponse) {
  await advance('cleared_seq', conversationId, me, await lastSeq(conversationId));
  return res.status(200).json({ success: true });
}
