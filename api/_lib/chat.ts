/**
 * Chat between friends (SQL: supabase/hotfix/34-chat-tables.sql, 35-chat-functions.sql, 36-chat-switch.sql,
 * 38-chat-block.sql, 39-chat-encryption.sql).
 * Served by api/friends.ts (no new top-level function):
 *   GET  chat-list                                          my conversations: last message, unread
 *   GET  chat-messages  conversationId, before?             one page of messages, oldest first
 *   POST chat-send      { friendId, clientId, body }        clientId: a uuid made on the device
 *   POST chat-read      { conversationId, seq }             I read up to this message
 *   POST chat-delete-for-me       { conversationId, seq | seqs }   hides one message or several, for me only
 *   POST chat-delete-conversation { conversationId }        empties the conversation, for me only
 *   POST chat-report    { conversationId, seq, reason, note? }   one message of the other, to the admins
 *   POST chat-block     { friendId, blocked }               stops the chat with a friend; the friendship stays
 *
 * Who is blocked is never told. In the chat: their messages are saved for them alone (silent_blocked) and
 * answered like any other, with one tick for ever. From the profile, which ends the friendship: they are
 * answered like anyone who is not a friend. Only who blocked is told to unblock.
 *
 * Refused while the switch (system_settings row 12) is hidden. Always with the player's session
 * (requirePlayer), whatever playerTokenMode says: no field of the request names the acting player.
 * A conversation of others and one that does not exist get the same 404.
 * Nothing of a message is ever logged. Texts are encrypted before they are saved and opened only here, for
 * a member (chatCrypto.ts); without the key every route is refused.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { attachAvatarIds } from './playerAvatar.js';
import { getPendingDeletionPlayerIds } from './scheduledDeletion.js';
import { MSG as SAFETY_MSG, REPORT_NOTE_MAX, cleanReportNote, isReportReason } from './playerSafety.js';
import { saveMessageReport, warnAboutWords } from './chatSafety.js';
import { chatKeyReady, openChat, openRows, sealChat } from './chatCrypto.js';

export const CHAT_ACTIONS: ReadonlySet<string> = new Set([
  'chat-list',
  'chat-messages',
  'chat-send',
  'chat-read',
  'chat-delete-for-me',
  'chat-delete-conversation',
  'chat-report',
  'chat-block',
]);

/** Rows 1 to 11 of system_settings are taken by other features. */
export const CHAT_SETTINGS_ROW_ID = 12;
export const CHAT_PAGE_SIZE = 30;
export const CHAT_LIST_LIMIT = 100;
/** Messages in one chat-delete-for-me. The same number in src/lib/chatStore.ts. */
export const CHAT_DELETE_MAX = 100;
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
async function membership(conversationId: number, me: number): Promise<any | null> {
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
  column: 'delivered_seq' | 'read_seq' | 'cleared_seq', conversationId: number, me: number, seq: number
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

/** The players who hide "read". It works both ways: who hides it does not see it either. */
async function readReceiptHiders(ids: number[]): Promise<Set<number>> {
  const rows = await must<any[]>(
    supabaseAdmin.from('chat_settings').select('player_id').eq('hide_read_receipts', true).in('player_id', ids)
  );
  return new Set((rows || []).map((r) => Number(r.player_id)));
}

const shownMessage = (row: any, me: number) => ({
  seq: Number(row.seq),
  mine: Number(row.sender_id) === me,
  body: row.body,
  createdAt: row.created_at,
});

/** Every message of mine says whether it arrived; a silent one never did, wherever the pointer went since. */
const withDelivered = (row: any, me: number, otherDeliveredSeq: number) => ({
  ...shownMessage(row, me),
  ...(Number(row.sender_id) === me ? { delivered: !row.silent_blocked && Number(row.seq) <= otherDeliveredSeq } : {}),
});

export async function handleChatAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = action === 'chat-list' || action === 'chat-messages';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  if (!(await readChatVisible())) return res.status(403).json({ code: 'CHAT_HIDDEN', error: CHAT_MSG.hidden });
  // Without a token: a message only (no tokenRequired), so the app does not sign the player out.
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'CHAT_AUTH_REQUIRED', error: CHAT_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  if (!chatKeyReady()) {
    console.error('[chat] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'CHAT_STOPPED', error: CHAT_MSG.stopped });
  }

  try {
    if (action === 'chat-list') return await listConversations(me, res);
    if (action === 'chat-send') return await sendMessage(me, req.body, res);
    if (action === 'chat-block') return await setBlock(me, req.body, res);

    const input: any = isRead ? req.query : req.body;
    const conversationId = positive(input?.conversationId);
    const mine = conversationId ? await membership(conversationId, me) : null;
    if (!conversationId || !mine) return res.status(404).json({ error: CHAT_MSG.notFound });

    if (action === 'chat-messages') return await readMessages(me, mine, conversationId, input.before, res);
    if (action === 'chat-read') return await markRead(me, conversationId, input.seq, res);
    if (action === 'chat-delete-for-me') return await deleteForMe(me, mine, conversationId, input, res);
    if (action === 'chat-report') return await reportMessage(me, mine, conversationId, input, res);
    return await deleteConversation(me, conversationId, res);
  } catch (e: any) {
    console.error(`[chat] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'CHAT_UNAVAILABLE', error: CHAT_MSG.failed });
  }
}

/** The players this player blocked in the chat. None before SQL 38: the column is not there yet. */
async function blockedInChat(me: number): Promise<number[]> {
  const { data, error } = await supabaseAdmin
    .from('chat_members').select('conversation_id').eq('player_id', me).eq('chat_blocked', true);
  if (error?.code === '42703') return [];
  if (error) throw new Error(String(error.code || 'db'));
  if (!data?.length) return [];
  const others = await must<any[]>(
    supabaseAdmin.from('chat_members').select('player_id').in('conversation_id', data.map((r: any) => r.conversation_id)).neq('player_id', me)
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

async function listConversations(me: number, res: VercelResponse) {
  const blockedIds = await blockedInChat(me);
  // Mine alone, and also of a conversation with nothing to list
  const blocks = blockedIds.length ? { blockedIds } : {};
  const rows = openRows((await must<any[]>(
    supabaseAdmin.rpc('chat_list', { p_player: me, p_since: readableSince(), p_limit: CHAT_LIST_LIMIT })
  )) || []);
  if (rows.length === 0) return res.status(200).json({ conversations: [], ...blocks });

  const otherIds = rows.map((r) => Number(r.other_id));
  const [players, hiders, leaving] = await Promise.all([
    must<any[]>(supabaseAdmin.from('players').select('id, name, username, uniquePlayerId').in('id', otherIds))
      .then((found) => attachAvatarIds<any>(supabaseAdmin, found)),
    readReceiptHiders([me, ...otherIds]),
    getPendingDeletionPlayerIds(supabaseAdmin),
    // This device has the last messages now
    ...rows
      .filter((r) => Number(r.delivered_seq) < Number(r.seq))
      .map((r) => advance('delivered_seq', Number(r.conversation_id), me, Number(r.seq))),
  ] as [Promise<any[]>, Promise<Set<number>>, Promise<Set<number>>]);
  const byId = new Map(players.map((p) => [Number(p.id), p]));

  const conversations = rows.flatMap((r) => {
    const other = byId.get(Number(r.other_id));
    // An account in its three days before deletion is not shown, like in the friends list
    if (!other || leaving.has(Number(other.id))) return [];
    const receipts = !hiders.has(me) && !hiders.has(Number(other.id));
    return [{
      conversationId: Number(r.conversation_id),
      player: { id: other.id, name: other.name, username: other.username, uniquePlayerId: other.uniquePlayerId, avatarId: other.avatarId ?? null },
      lastMessage: shownMessage(r, me),
      unread: Number(r.unread) || 0,
      otherDeliveredSeq: Number(r.other_delivered_seq) || 0,
      otherReadSeq: receipts ? Number(r.other_read_seq) : null,
    }];
  });
  return res.status(200).json({ conversations, ...blocks });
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

async function readMessages(me: number, mine: any, conversationId: number, beforeValue: unknown, res: VercelResponse) {
  const before = beforeValue === undefined || beforeValue === '' ? null : positive(beforeValue);
  if (before === null && beforeValue !== undefined && beforeValue !== '') return res.status(400).json({ error: CHAT_MSG.badRequest });

  let query = supabaseAdmin
    .from('chat_messages')
    .select('*') // silent_blocked is there only after SQL 38
    .eq('conversation_id', conversationId)
    .gt('seq', Number(mine.cleared_seq) || 0)
    .gte('created_at', readableSince())
    .or(`and(sender_id.eq.${me},hidden_for_sender.eq.false),and(sender_id.neq.${me},hidden_for_recipient.eq.false)`);
  if (before) query = query.lt('seq', before);
  const [found, other] = await Promise.all([
    must<any[]>(query.order('seq', { ascending: false }).limit(CHAT_PAGE_SIZE + 1)),
    must<any>(
      supabaseAdmin.from('chat_members').select('*').eq('conversation_id', conversationId).neq('player_id', me).maybeSingle()
    ),
  ]);
  const page = openRows((found || []).slice(0, CHAT_PAGE_SIZE));
  const newest = Number(page[0]?.seq) || 0;
  const [hiders, canSend] = await Promise.all([
    readReceiptHiders([me, Number(other?.player_id) || me]),
    areFriends(me, Number(other?.player_id)),
    newest > Number(mine.delivered_seq) ? advance('delivered_seq', conversationId, me, newest) : null,
  ]);
  const receipts = hiders.size === 0;
  const otherDeliveredSeq = Number(other?.delivered_seq) || 0;

  return res.status(200).json({
    conversationId,
    messages: page.reverse().map((row) => withDelivered(row, me, otherDeliveredSeq)),
    hasMore: (found || []).length > CHAT_PAGE_SIZE,
    myReadSeq: Number(mine.read_seq) || 0,
    otherDeliveredSeq,
    otherReadSeq: receipts ? Number(other?.read_seq) || 0 : null,
    // false: the friendship ended, or a block from the profile ended it (the answer does not say which)
    canSend,
  });
}

async function sendMessage(me: number, body: any, res: VercelResponse) {
  const friendId = positive(body?.friendId);
  const clientId = typeof body?.clientId === 'string' && UUID.test(body.clientId) ? body.clientId.toLowerCase() : null;
  if (!friendId || friendId > MAX_PLAYER_ID || friendId === me || !clientId) {
    return res.status(400).json({ error: CHAT_MSG.badRequest });
  }
  const text = cleanChatBody(body?.body);
  if (!text) return res.status(400).json({ error: CHAT_MSG.empty });
  // By character, not by UTF-16 unit
  if ([...text].length > CHAT_BODY_MAX) return res.status(400).json({ error: CHAT_MSG.tooLong });

  const notAllowed = () => res.status(403).json({ code: 'CHAT_NOT_ALLOWED', error: CHAT_MSG.notAllowed });
  if ((await getPendingDeletionPlayerIds(supabaseAdmin)).has(friendId)) return notAllowed();

  // Friendship, block, rate and repeat are checked there, in one transaction with the saving. It does not
  // tell that a message was saved silently, so nothing below can.
  const result = await must<any>(
    supabaseAdmin.rpc('chat_send', { p_sender: me, p_recipient: friendId, p_client_id: clientId, p_body: sealChat(text, me) })
  );
  switch (result?.status) {
    case 'sent':
    case 'duplicate': {
      // Never stops the message: it is saved already
      const warning = await warnAboutWords(me, friendId, text, result.status === 'sent');
      return res.status(200).json({
        conversationId: Number(result.conversation_id),
        message: withDelivered(openRows([{ ...result, sender_id: me }])[0], me, 0),
        duplicate: result.status === 'duplicate',
        ...(warning ? { warning } : {}),
      });
    }
    case 'blocked_by_me':
      return res.status(403).json({ code: 'CHAT_BLOCKED_BY_ME', error: CHAT_MSG.blockedByMe });
    case 'blocked': // before SQL 38
    case 'not_friends':
      return notAllowed();
    case 'rate_limited':
      return res.status(429).json({ code: 'CHAT_RATE_LIMIT', error: CHAT_MSG.rate });
    case 'invalid':
      return res.status(400).json({ error: CHAT_MSG.badRequest });
    default:
      throw new Error('chat_send');
  }
}

async function markRead(me: number, conversationId: number, seqValue: unknown, res: VercelResponse) {
  const seq = positive(seqValue);
  if (!seq) return res.status(400).json({ error: CHAT_MSG.badRequest });
  // Never past the last message: later ones would arrive as already read
  const upTo = Math.min(seq, await lastSeq(conversationId));
  await Promise.all([
    advance('read_seq', conversationId, me, upTo),
    advance('delivered_seq', conversationId, me, upTo),
  ]);
  return res.status(200).json({ success: true });
}

/** The message as this player sees it: not cleared, not hidden by them, not older than two months. */
async function visibleMessage(me: number, mine: any, conversationId: number, seq: number): Promise<any | null> {
  const message = await must<any>(
    supabaseAdmin
      .from('chat_messages')
      .select('sender_id, body, created_at, hidden_for_sender, hidden_for_recipient')
      .eq('conversation_id', conversationId)
      .eq('seq', seq)
      .gt('seq', Number(mine.cleared_seq) || 0)
      .gte('created_at', readableSince())
      .maybeSingle()
  );
  if (!message) return null;
  return (Number(message.sender_id) === me ? message.hidden_for_sender : message.hidden_for_recipient) ? null : message;
}

/** The text comes from the database: nothing the device sends about the message is read. */
async function reportMessage(me: number, mine: any, conversationId: number, input: any, res: VercelResponse) {
  const seq = positive(input?.seq);
  if (!seq) return res.status(400).json({ error: CHAT_MSG.badRequest });
  if (!isReportReason(input.reason)) return res.status(400).json({ error: SAFETY_MSG.badReason });
  const note = cleanReportNote(input.note);
  if (note && note.length > REPORT_NOTE_MAX) return res.status(400).json({ error: SAFETY_MSG.noteTooLong });
  const message = await visibleMessage(me, mine, conversationId, seq);
  if (!message) return res.status(404).json({ error: CHAT_MSG.messageNotFound });
  if (Number(message.sender_id) === me) return res.status(400).json({ error: SAFETY_MSG.self });

  const text = openChat(message.body, Number(message.sender_id));
  if (text === null) throw new Error('the reported message did not open');
  const saved = await saveMessageReport({ reporter: me, conversationId, seq, reason: input.reason, note, message: { ...message, body: text } });
  if (saved === 'repeated') return res.status(409).json({ error: CHAT_MSG.reportRepeated });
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
