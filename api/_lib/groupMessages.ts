/**
 * The messages of a group: sending, reading, "I read up to here". See groups.ts.
 * Encrypted like the private chat (chatCrypto.ts), and tied to the group and the sender: a saved text moved to
 * another group or another sender does not open, and neither chat opens as the other.
 */
import type { VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { CHAT_BODY_MAX, CHAT_MSG, CHAT_PAGE_SIZE, CHAT_RETENTION_DAYS, cleanChatBody } from './chat.js';
import { readContent } from './chatContent.js';
import { UNREADABLE_TEXT, openChat, sealChat } from './chatCrypto.js';
import { chatWordKind } from './chatWords.js';
import { cleanUuid, must, positive } from './support.js';
import { GROUP_LIMITS } from './groupLimits.js';
import { GROUP_MSG, blockedBy, callGroup, groupChannel, people, refuse, signalGroup, type Place } from './groupCommon.js';

const owner = (groupId: number, senderId: number) => `group:${groupId}:${senderId}`;
export const sealGroup = (text: string, groupId: number, senderId: number): string => sealChat(text, owner(groupId, senderId));
export const openGroup = (body: string, groupId: number, senderId: number): string | null => openChat(body, owner(groupId, senderId));

/** An older message is never read back, whether or not it was deleted yet. */
export const readableSince = () => new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** Rows of one group or several, as this player sees them. When none of the texts opens the key is the wrong one, and it throws. */
export function shownMessages(rows: any[], me: number) {
  let opened = 0;
  let failed = 0;
  const shown = rows.map((row) => {
    const base = { seq: Number(row.seq), kind: row.kind, createdAt: row.created_at };
    if (row.kind === 'system') return { ...base, event: row.event, actorId: row.actor_id ?? null, targetId: row.target_id ?? null };
    const sender = Number(row.sender_id);
    const mine = { ...base, senderId: sender, mine: sender === me };
    if (row.deleted_at || row.deleted) return { ...mine, body: '', deleted: true };
    if (row.fromBlocked) return { ...mine, body: '', fromBlocked: true };
    const text = openGroup(row.body, Number(row.group_id), sender);
    if (text === null) failed += 1; else opened += 1;
    const content = text === null ? null : readContent(text);
    return {
      ...mine, body: content?.text ?? UNREADABLE_TEXT,
      ...(content?.ayah ? { ayah: content.ayah } : {}), ...(content?.forwarded ? { forwarded: true } : {}),
    };
  });
  if (failed && !opened) throw new Error('chat key does not open the group messages');
  if (failed) console.error(`[groups] ${failed} message(s) did not open`);
  return shown;
}
export const playersOf = (rows: any[]): Promise<Record<number, any>> => people(rows.flatMap((r) => [r.sender_id, r.actor_id, r.target_id]));

export async function sendToGroup(me: number, input: any, res: VercelResponse) {
  const groupId = positive(input?.groupId);
  const clientId = cleanUuid(input?.clientId);
  if (!groupId || !clientId) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const text = cleanChatBody(input.body);
  if (!text) return res.status(400).json({ error: GROUP_MSG.empty });
  // By character, not by UTF-16 unit
  if ([...text].length > CHAT_BODY_MAX) return res.status(400).json({ error: CHAT_MSG.tooLong });
  // The place, the role, the mute, the rate and a repeat are checked there, in one transaction with the saving
  const result = await callGroup('group_send', {
    p_group: groupId, p_sender: me, p_client_id: clientId, p_body: sealGroup(text, groupId, me), p_limits: GROUP_LIMITS,
  });
  if (result?.status !== 'sent' && result?.status !== 'duplicate') return refuse(res, result, { rate_limited: GROUP_MSG.sendRate });
  if (result.status === 'sent') await signalGroup(groupId);
  // A warning only, like the private chat. It is recorded from SQL 46
  const warning = chatWordKind(text);
  const [message] = shownMessages([{ ...result, kind: 'text', group_id: groupId, sender_id: me, deleted: result.body === null }], me);
  return res.status(200).json({ groupId, message, duplicate: result.status === 'duplicate', ...(warning ? { warning } : {}) });
}

/**
 * One page, oldest first: only since this player joined. Nothing from the players they blocked; the leader and
 * the admins see that there was one, and its text when they ask for it (reveal), or they could not look after the group.
 */
export async function readGroupMessages(me: number, { group, mine }: Place, input: any, res: VercelResponse) {
  const asked = input.before !== undefined && input.before !== '';
  const before = asked ? positive(input.before) : null;
  if (asked && !before) return res.status(400).json({ error: GROUP_MSG.badRequest });
  const blocked = await blockedBy(me);
  const staff = mine.role !== 'member';

  let query = supabaseAdmin.from('group_messages').select('*').eq('group_id', group.id)
    .gt('seq', Math.max(Number(mine.from_seq), Number(mine.cleared_seq))).gte('created_at', readableSince());
  if (before) query = query.lt('seq', before);
  if (blocked.length && !staff) query = query.or(`sender_id.is.null,sender_id.not.in.(${blocked.join(',')})`);
  const found = await must<any[]>(query.order('seq', { ascending: false }).limit(CHAT_PAGE_SIZE + 1)) || [];
  const page = found.slice(0, CHAT_PAGE_SIZE).reverse();
  const hide = input.reveal !== '1';
  return res.status(200).json({
    groupId: Number(group.id),
    messages: shownMessages(page.map((r) => ({ ...r, fromBlocked: hide && blocked.includes(Number(r.sender_id)) })), me),
    players: await playersOf(page),
    hasMore: found.length > CHAT_PAGE_SIZE,
    myReadSeq: Number(mine.read_seq),
    channel: groupChannel(group),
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
