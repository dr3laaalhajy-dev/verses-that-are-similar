/**
 * The messages of a group: sending, reading, "I read up to here". See groups.ts.
 * Encrypted like the private chat (chatCrypto.ts), and tied to the group and the sender: a saved text moved to
 * another group or another sender does not open, and neither chat opens as the other.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { CHAT_BODY_MAX, CHAT_MSG, CHAT_PAGE_SIZE, CHAT_RETENTION_DAYS, OPEN_MS, cleanChatBody, type Answer, type GroupTarget } from './chat.js';
import { ayahLabel, packContent, pageLabel, readAyahRef, readContent, readPageRef, shownVoice, type ChatContent } from './chatContent.js';
import { UNREADABLE_TEXT, openChat, sealChat } from './chatCrypto.js';
import { afterAnswer } from './chatLive.js';
import { isNotThereYet } from './chatSwitches.js';
import { chatWordKind } from './chatWords.js';
import { cleanUuid, must, positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { forgetGroupMessages, notifyGroupMessage } from './groupNotifications.js';
import { keepWordWarning } from './groupSafety.js';
import { GROUP_MSG, blockedBy, callGroup, groupChannel, people, placeIn, refusal, signalGroup, type Place } from './groupCommon.js';

const owner = (groupId: number, senderId: number) => `group:${groupId}:${senderId}`;
export const sealGroup = (text: string, groupId: number, senderId: number): string => sealChat(text, owner(groupId, senderId));
export const openGroup = (body: string, groupId: number, senderId: number): string | null => openChat(body, owner(groupId, senderId));

const QUOTE_LENGTH = 160;
/** From one message back to another, to show it in its place. */
const RANGE_MAX = 1000;
/** After this the copy of a deleted message is gone (groupSafety.ts), and an app that was open all along has been opened again. */
const JUST_DELETED_MS = 72 * 60 * 60 * 1000;

/** An older message is never read back, whether or not it was deleted yet. */
export const readableSince = () => new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** From group_page (SQL 46). Any other row has none. The players who reacted are not told by name. */
function reactionsOf(row: any) {
  const all: any[] = Array.isArray(row.reactions) ? row.reactions : [];
  const mine = all.find((r) => r.mine);
  return { ...(all.length ? { reactions: all.map((r) => ({ n: Number(r.n), count: Number(r.count) })) } : {}), ...(mine ? { reaction: Number(mine.n) } : {}) };
}
/** The answered message as this player may see it now: read again each time, never copied. */
function quoteOf(row: any, me: number) {
  const seq = Number(row.reply_seq) || 0;
  if (!seq || row.quote_body === undefined) return {};
  const sender = Number(row.quote_sender);
  const text = row.quote_body === null ? null : openGroup(row.quote_body, Number(row.group_id), sender);
  if (text === null) return { replyTo: { seq, mine: false, body: '', missing: true } };
  return { replyTo: { seq, senderId: sender, mine: sender === me, body: [...(readContent(text)?.text ?? UNREADABLE_TEXT)].slice(0, QUOTE_LENGTH).join('') } };
}

/** Rows of one group or several, as this player sees them. When none of the texts opens the key is the wrong one, and it throws. */
export function shownMessages(rows: any[], me: number) {
  let opened = 0;
  let failed = 0;
  const shown = rows.map((row) => {
    const base = { seq: Number(row.seq), kind: row.kind, createdAt: row.created_at };
    if (row.kind === 'system') return { ...base, event: row.event, actorId: row.actor_id ?? null, targetId: row.target_id ?? null };
    const sender = Number(row.sender_id);
    const mine = { ...base, senderId: sender, mine: sender === me };
    if (row.deleted_at || row.deleted) return { ...mine, body: '', deleted: true, ...(row.deleted_by_admin ? { deletedByAdmin: true } : {}) };
    if (row.fromBlocked) return { ...mine, body: '', fromBlocked: true };
    const text = openGroup(row.body, Number(row.group_id), sender);
    if (text === null) failed += 1; else opened += 1;
    const content = text === null ? null : readContent(text);
    return {
      ...mine, body: content?.text ?? UNREADABLE_TEXT,
      ...(content?.ayah ? { ayah: content.ayah } : {}), ...(content?.page ? { page: content.page } : {}), ...(content?.forwarded ? { forwarded: true } : {}), ...(content?.card ? { card: content.card } : {}), ...(content?.poll ? { poll: content.poll } : {}),
      // Its size only: the bytes are asked for by the number of the message (chatImages.ts)
      ...(content?.image ? { image: { width: content.image.width, height: content.image.height } } : {}), ...(content?.imageRemoved ? { imageRemoved: true } : {}), ...(content ? shownVoice(content) : {}),
      ...reactionsOf(row), ...quoteOf(row, me),
    };
  });
  if (failed && !opened) throw new Error('chat key does not open the group messages');
  if (failed) console.error(`[groups] ${failed} message(s) did not open`);
  return shown;
}
export const playersOf = (rows: any[]): Promise<Record<number, any>> => people(rows.flatMap((r) => [r.sender_id, r.actor_id, r.target_id, r.quote_sender]));

/** The rows of a group as this player sees them, newest first (SQL 46). */
export const pageOf = async (me: number, groupId: number, limit: number, { before = null, until = null, pinned = false }: { before?: number | null; until?: number | null; pinned?: boolean } = {}): Promise<any[]> =>
  (await callGroup('group_page', { p_group: groupId, p_player: me, p_since: readableSince(), p_before: before, p_until: until, p_limit: limit, p_pinned: pinned })) || [];
export const oneMessage = async (me: number, groupId: number, seq: number): Promise<any | null> => (await pageOf(me, groupId, 1, { before: seq + 1, until: seq }))[0] ?? null;

/** quiz: a question with a right answer. counts and answer are left out of it for who has not answered while it is open. */
export interface PollResult { seq: number; maxChoices: number; closesAt: string | null; closed: boolean; voters: number; counts?: number[]; mine: number[]; quiz?: true; answer?: number }
/**
 * How the polls stand, for this player: numbers only, and their own choices. No other player is in the answer, nor who closed it.
 * A failure is only a poll without its numbers: the messages are still read.
 */
export async function pollResults(me: number, groupId: number, seqs: number[]): Promise<PollResult[]> {
  if (!seqs.length) return [];
  try {
    const rows: any[] = (await callGroup('group_poll_stands', { p_group: groupId, p_player: me, p_seqs: [...new Set(seqs)] })) || [];
    return rows.map((r) => ({
      seq: Number(r.seq), maxChoices: Number(r.max_choices), closesAt: r.closes_at ?? null, closed: r.closed, voters: Number(r.voters), mine: r.mine.map(Number),
      ...(r.counts ? { counts: r.counts.map(Number) } : {}), ...(r.quiz ? { quiz: true as const } : {}), ...(r.answer ? { answer: Number(r.answer) } : {}),
    }));
  } catch (e: any) {
    console.error(`[groups] poll results failed: ${e?.message}`);
    return [];
  }
}
/** Older polls the app still shows, above the newest page: "12,40". */
const ASKED_POLLS_MAX = 20;
const askedPolls = (value: unknown): number[] =>
  (typeof value === 'string' ? value.split(',', ASKED_POLLS_MAX).map(positive).filter((n): n is number => n !== null) : []);

export async function sendToGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const clientId = cleanUuid(input?.clientId);
  if (!groupId || !clientId) return res.status(400).json({ error: GROUP_MSG.badRequest });
  let content: ChatContent;
  if (input.ayah !== undefined) {
    const ayah = readAyahRef(input.ayah);
    // A verse has no words beside it
    if (!ayah || (input.body ?? '') !== '') return res.status(400).json({ error: GROUP_MSG.badRequest });
    content = { text: ayahLabel(ayah), ayah };
  } else if (input.page !== undefined) {
    const page = readPageRef(input.page);
    if (!page || (input.body ?? '') !== '') return res.status(400).json({ error: GROUP_MSG.badRequest });
    content = { text: pageLabel(page), page };
  } else {
    content = { text: cleanChatBody(input.body) };
    if (!content.text) return res.status(400).json({ error: GROUP_MSG.empty });
    // By character, not by UTF-16 unit
    if ([...content.text].length > CHAT_BODY_MAX) return res.status(400).json({ error: CHAT_MSG.tooLong });
  }
  const answer = await deliverToGroup(me, { groupId, clientId }, content, input.replyTo);
  return res.status(answer.status).json(answer.body);
}

/**
 * How long this member still waits in the slow mode, for the countdown in the app. The same count as in group_send (SQL 43),
 * which alone decides. undefined: there is no slow mode, or this player does not wait.
 */
async function slowWait(me: number, { group, mine }: Place): Promise<{ seconds: number; leftMs: number } | undefined> {
  const seconds = Number(group.settings?.slow) || 0;
  if (!seconds || mine.role !== 'member') return undefined;
  const [last] = await must<any[]>(supabaseAdmin.from('group_messages').select('created_at').eq('sender_id', me).eq('group_id', Number(group.id))
    .gt('created_at', new Date(Date.now() - seconds * 1000).toISOString()).order('created_at', { ascending: false }).limit(1)) || [];
  return { seconds, leftMs: last ? Math.min(Math.max(Date.parse(last.created_at) + seconds * 1000 - Date.now(), 0), seconds * 1000) : 0 };
}
/** Beside a refusal: at least a second, the database has just said that it is not over. */
async function slowRefusal(me: number, groupId: number) {
  try {
    const place = await placeIn(groupId, me);
    const slow = place && await slowWait(me, place);
    return slow ? { slow: { ...slow, leftMs: Math.max(slow.leftMs, 1000) } } : {};
  } catch { return {}; } // Only the countdown is missing
}

/**
 * The only way a message comes into a group: written, a verse, an image, a card, a poll, an answer or forwarded. notify: another notification than "new messages".
 * poll: what the database keeps of a poll beside its text. It is never an answer to a message.
 */
export async function deliverToGroup(me: number, { groupId, clientId }: GroupTarget, content: ChatContent, replyTo?: unknown, notify?: () => Promise<void>, poll?: Record<string, unknown>): Promise<Answer> {
  const answered = poll ? null : positive(replyTo);
  // The place, the role, the mute, the rate and a repeat are checked there, in one transaction with the saving
  const saved = { p_group: groupId, p_client_id: clientId, p_body: sealGroup(packContent(content), groupId, me), p_limits: GROUP_LIMITS };
  const result = await (poll
    ? callGroup('group_poll_make', { ...saved, p_player: me, ...poll })
    : callGroup(answered ? 'group_send_reply' : 'group_send', { ...saved, p_sender: me, ...(answered ? { p_reply_to: answered } : {}) }));
  if (result?.status !== 'sent' && result?.status !== 'duplicate') {
    const refused = refusal(result, { rate_limited: GROUP_MSG.sendRate });
    return result.status === 'slow_mode' ? { ...refused, body: { ...refused.body, ...await slowRefusal(me, groupId) } } : refused;
  }
  // With its quote. It is saved already: a failure here is only a quote that comes with the next page
  const quoted = answered ? oneMessage(me, groupId, Number(result.seq)).catch(() => null) : null;
  // The signal does not wait for the quote, and the sender waits for neither
  const tellMembers = async () => (notify ? notify() : notifyGroupMessage(groupId, me, Number((await quoted)?.quote_sender) || null));
  if (result.status === 'sent') await afterAnswer(Promise.all([signalGroup(groupId), tellMembers()]));
  const row = await quoted;
  // A warning only, like the private chat. Recorded once, without the text
  const warning = chatWordKind(content.text);
  if (warning && result.status === 'sent') await keepWordWarning(me, groupId, warning);
  const [message] = shownMessages([row ?? { ...result, kind: poll ? 'poll' : 'text', group_id: groupId, sender_id: me, deleted: result.body === null }], me);
  return { status: 200, body: { groupId, message, duplicate: result.status === 'duplicate', ...(warning ? { warning } : {}) } };
}

/** The same before SQL 46: no answers, reactions or hidden messages. */
async function pageBefore46({ group, mine }: Place, blocked: number[], before: number | null): Promise<any[]> {
  let query = supabaseAdmin.from('group_messages').select('*').eq('group_id', group.id)
    .gt('seq', Math.max(Number(mine.from_seq), Number(mine.cleared_seq))).gte('created_at', readableSince());
  if (before) query = query.lt('seq', before);
  if (blocked.length && mine.role === 'member') query = query.or(`sender_id.is.null,sender_id.not.in.(${blocked.join(',')})`);
  const rows = await must<any[]>(query.order('seq', { ascending: false }).limit(CHAT_PAGE_SIZE + 1)) || [];
  return rows.map((r) => ({ ...r, from_blocked: blocked.includes(Number(r.sender_id)) }));
}

/**
 * One page, oldest first: only since this player joined. Nothing from the players they blocked; the leader and
 * the admins see that there was one, and its text when they ask for it (reveal), or they could not look after the group.
 * polls: how the polls of the page stand now, and of older ones the app still shows (input.polls).
 * until: from `before` back to this message, to show it in its place.
 * The newest page also brings the pinned messages, and which older ones were deleted for all (gone): a device that
 * still shows them has no other way to hear of it.
 */
export async function readGroupMessages(me: number, place: Place, input: any, res: VercelResponse) {
  const { group, mine } = place;
  const asked = input.before !== undefined && input.before !== '';
  const before = asked ? positive(input.before) : null;
  if (asked && !before) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const groupId = Number(group.id);
  const until = before ? positive(input.until) : null;
  const size = until ? RANGE_MAX : CHAT_PAGE_SIZE;
  let extras = true;
  let pinned: any[] = [];
  let found: any[];
  try {
    [found, pinned] = await Promise.all([pageOf(me, groupId, size + 1, { before, until }), before ? [] : pageOf(me, groupId, GROUP_LIMITS.maxPinned, { pinned: true })]);
  } catch (e: any) {
    if (!isNotThereYet(e?.message)) throw e;
    extras = false;
    found = await pageBefore46(place, await blockedBy(me), before);
  }
  // In front of the player: no notifications of it, and the first message after they leave gives one at once
  const wasOpen = Date.parse(mine.open_until);
  if (input.open === '1' && !before && !(wasOpen > Date.now() + OPEN_MS - 15_000)) {
    await Promise.all([
      must(supabaseAdmin.from('group_members').update({ open_until: new Date(Date.now() + OPEN_MS).toISOString(), notified_at: null }).eq('group_id', groupId).eq('player_id', me).eq('status', 'active')),
      wasOpen > Date.now() ? null : forgetGroupMessages(me, group.name),
    ]);
  }
  const page = found.slice(0, size).reverse();
  const first = Number(page[0]?.seq) || 0;
  const gone = extras && !before && first ? await must<any[]>(supabaseAdmin.from('group_messages').select('seq, deleted_by_admin').eq('group_id', groupId)
    .gt('deleted_at', new Date(Date.now() - JUST_DELETED_MS).toISOString()).lt('seq', first).order('seq', { ascending: false }).limit(RANGE_MAX)) || [] : [];
  const hide = input.reveal !== '1';
  const polls = await pollResults(me, groupId, [...[...page, ...pinned].filter((r) => r.kind === 'poll' && !r.deleted_at).map((r) => Number(r.seq)), ...askedPolls(input.polls)]);
  const slow = before ? undefined : await slowWait(me, place);
  const shown = shownMessages([...page, ...pinned].map((r) => ({ ...r, fromBlocked: hide && r.from_blocked })), me);
  return res.status(200).json({
    groupId,
    messages: shown.slice(0, page.length),
    players: await playersOf([...page, ...pinned]),
    // More above: what was asked for may start before `until`
    hasMore: found.length > size || until !== null,
    myReadSeq: Number(mine.read_seq),
    channel: groupChannel(group),
    ...(extras ? { extras: true } : {}),
    ...(slow ? { slow } : {}),
    ...(polls.length ? { polls } : {}),
    ...(before ? {} : { pinned: shown.slice(page.length) }),
    ...(gone.length ? { gone: gone.map((r) => ({ seq: Number(r.seq), ...(r.deleted_by_admin ? { byAdmin: true } : {}) })) } : {}),
  });
}

export async function markGroupRead(me: number, { group }: Place, seqValue: unknown, res: VercelResponse) {
  const seq = positive(seqValue);
  if (!seq) return res.status(400).json({ error: GROUP_MSG.badRequest });
  // Never past the last message, and never back
  const upTo = Math.min(seq, Number(group.last_seq));
  await must(supabaseAdmin.from('group_members').update({ read_seq: upTo })
    .eq('group_id', group.id).eq('player_id', me).eq('status', 'active').lt('read_seq', upTo));
  return res.status(200).json({ success: true });
}
