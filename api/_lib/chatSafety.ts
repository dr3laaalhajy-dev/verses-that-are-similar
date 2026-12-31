/**
 * Keeping the chat safe (SQL: supabase/hotfix/37-chat-safety.sql, 41-chat-deleted-evidence.sql):
 * - the report of one message: the server reads the message itself and keeps a copy with the report,
 *   encrypted like the message, opened only for an admin who has the section;
 * - the warnings of the word filter: who, to whom, when and what kind, never the text;
 * - the text of a message deleted for both, kept 72 hours in a table of its own: only a report reads it;
 * - what the admins see of both. No route of the admins reads a conversation: only the copy that
 *   came with a report;
 * - the daily deletion: messages after two months, deleted texts after 72 hours, copies six months after the review, old warnings.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { randomUUID } from 'node:crypto';
import { IMAGE_LABEL, VOICE_LABEL, readContent, shownVoice } from './chatContent.js';
import { isNotThereYet } from './chatSwitches.js';
import { openChat, sealChat } from './chatCrypto.js';
import { chatWordKind, type ChatWordKind } from './chatWords.js';

export const REPORT_COPY_MONTHS = 6;
/** From the report, not from its review. */
export const CHILD_COPY_MONTHS = 12;
export const WARNING_KEEP_MONTHS = 6;
/** How long a message deleted for both can still be reported. The same number in src/lib/chatStore.ts. */
export const DELETED_KEEP_HOURS = 72;
const PURGE_BATCH = 1000;
const PURGE_TIME_MS = 5000;
const WARNED_PLAYERS_LIMIT = 100;
const WARNING_EVENTS_LIMIT = 50;

const code = (error: any) => String(error?.code || 'db').slice(0, 16);
const monthsBefore = (months: number, now: number) => {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString();
};

/**
 * Warns when the message holds a listed word. It never stops or fails the message, which is already
 * saved: a warning that could not be recorded is only logged (without the players or the text).
 */
export async function warnAboutWords(sender: number, recipient: number, text: string, isNew: boolean): Promise<ChatWordKind | null> {
  const kind = chatWordKind(text);
  if (!kind || !isNew) return kind;
  try {
    const { error } = await supabaseAdmin.from('chat_word_warnings').insert({ sender_id: sender, recipient_id: recipient, kind });
    if (error) console.error(`[chatSafety] warning not saved (code ${code(error)})`);
  } catch {
    console.error('[chatSafety] warning not saved');
  }
  return kind;
}

const deletedSince = (now: number) => new Date(now - DELETED_KEEP_HOURS * 60 * 60 * 1000).toISOString();

/** Before the text is taken off the message (body: as it was saved, encrypted). Throws when it was not kept. */
export async function keepDeletedText(conversationId: number, seq: number, body: string): Promise<void> {
  const { error } = await supabaseAdmin.from('chat_deleted_texts').upsert(
    { conversation_id: conversationId, seq, body, deleted_at: new Date().toISOString() }, { onConflict: 'conversation_id,seq' }
  );
  if (error) throw new Error(code(error));
}

/** For the report of the message and nothing else. null: more than 72 hours ago, or there is no copy. */
export async function deletedText(conversationId: number, seq: number): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('chat_deleted_texts').select('body')
    .eq('conversation_id', conversationId).eq('seq', seq).gte('deleted_at', deletedSince(Date.now())).maybeSingle();
  if (error) throw new Error(code(error));
  return data?.body ?? null;
}

/** Saves the report with the copy (body: the open text) and answers its id. 'repeated': this player already reported this message. */
export async function saveMessageReport(report: {
  reporter: number; conversationId: number; seq: number; reason: string; note: string | null;
  message: { sender_id: number; body: string; created_at: string };
}): Promise<{ id: string } | 'repeated'> {
  const id = randomUUID();
  const { error } = await supabaseAdmin.from('player_reports').insert({
    id,
    reporter_id: report.reporter,
    reported_id: Number(report.message.sender_id),
    reason: report.reason,
    note: report.note,
    chat_conversation_id: report.conversationId,
    chat_seq: report.seq,
    chat_body: sealChat(report.message.body, Number(report.message.sender_id)),
    chat_sent_at: report.message.created_at,
  });
  if (!error) return { id };
  if (error.code === '23505') return 'repeated';
  throw new Error(code(error));
}

/** A report about one message, not about the player as a whole. */
export const isMessageReport = (row: any): boolean => row?.chat_seq != null;

/** What an admin sees of the reported message. image: its size, voice: its length and bars; each is opened apart (chatImageAdmin.ts). body null: the copy was deleted, or (unreadable) the key does not open it. fileGone: it is in the chat no more. */
export function reportedMessage(row: any, fileGone = false) {
  if (!isMessageReport(row)) return {};
  const opened = row.chat_body == null ? null : openChat(row.chat_body, Number(row.reported_id));
  // Of a report about an image or a recording the copy is its mark; of any other, plain words
  const { image, voice } = (opened === null ? null : readContent(opened)) ?? {};
  const body = image ? IMAGE_LABEL : voice ? VOICE_LABEL : opened;
  const removed = fileGone ? { removed: true } : {};
  return { message: { body, sentAt: row.chat_sent_at ?? null, ...(row.chat_body != null && body === null ? { unreadable: true } : {}), ...(image ? { image: { width: image.width, height: image.height, ...removed } } : {}), ...(voice ? { voice: { ...shownVoice({ voice }).voice, ...removed } } : {}) } };
}

const playerNames = async (ids: number[]) => {
  const names = new Map<number, any>();
  if (ids.length === 0) return names;
  const { data, error } = await supabaseAdmin.from('players').select('id, name, username, isBlocked').in('id', ids);
  if (error) throw new Error(code(error));
  for (const p of data || []) names.set(Number(p.id), { id: Number(p.id), name: p.name ?? '', username: p.username ?? '', isBlocked: !!p.isBlocked });
  return names;
};

/**
 * For the dashboard. Without a player: each warned player and how many times. With one: that
 * player's last warnings. available false: SQL 37 has not run.
 */
export async function readWordWarnings(playerId: number | null) {
  if (playerId) {
    const { data, error } = await supabaseAdmin
      .from('chat_word_warnings')
      .select('recipient_id, kind, created_at')
      .eq('sender_id', playerId)
      .order('created_at', { ascending: false })
      .limit(WARNING_EVENTS_LIMIT);
    if (error) throw new Error(code(error));
    const rows: any[] = data || [];
    const names = await playerNames([...new Set(rows.map((r) => Number(r.recipient_id)).filter((n) => n > 0))]);
    return { events: rows.map((r) => ({ kind: r.kind, at: r.created_at, recipient: names.get(Number(r.recipient_id)) ?? null })) };
  }
  const { data, error } = await supabaseAdmin.rpc('chat_warning_counts', { p_limit: WARNED_PLAYERS_LIMIT });
  if (['PGRST202', '42883', '42P01'].includes(String(error?.code))) return { available: false, players: [] };
  if (error) throw new Error(code(error));
  const rows: any[] = data || [];
  const names = await playerNames(rows.map((r) => Number(r.sender_id)));
  return {
    available: true,
    players: rows.flatMap((r) => {
      const player = names.get(Number(r.sender_id));
      return player ? [{ player, total: Number(r.total), kinds: r.kinds || {}, lastAt: r.last_at }] : [];
    }),
  };
}

/**
 * The daily deletion. Never throws, and one failed step does not stop the others. A step whose SQL file has
 * not run yet is passed over in silence. Messages go in
 * batches for a few seconds at most; what is left waits for tomorrow (nobody can read it meanwhile).
 */
export async function purgeOldChat(db: any, now = Date.now()): Promise<{ messages: number; failed: string[] }> {
  let messages = 0;
  const failed: string[] = [];
  const step = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (e: any) {
      if (isNotThereYet(e?.message)) return;
      failed.push(name);
      console.error(`[chatSafety] ${name} not cleaned (code ${String(e?.message || 'unknown').slice(0, 16)})`);
    }
  };
  const run = async (query: PromiseLike<{ data?: any; error: any }>) => {
    const { data, error } = await query;
    if (error) throw new Error(code(error));
    return data;
  };

  // The file of a report goes with its text (chat_images_take)
  const copies = () => db.from('player_reports').update({ chat_body: null }).not('chat_body', 'is', null);
  const old = monthsBefore(REPORT_COPY_MONTHS, now);
  await step('reports', async () => {
    await run(copies().neq('reason', 'child_danger').lt('reviewed_at', old));
    await run(copies().eq('reason', 'child_danger').neq('status', 'reviewed').lt('reviewed_at', old));
    // A true violation about a child: a year from the report, whether the account is there or not. In the groups: SQL 63
    await run(copies().eq('reason', 'child_danger').eq('status', 'reviewed').lt('created_at', monthsBefore(CHILD_COPY_MONTHS, now)));
  });
  await step('warnings', () => run(db.from('chat_word_warnings').delete().lt('created_at', monthsBefore(WARNING_KEEP_MONTHS, now))));
  await step('deleted', () => run(db.from('chat_deleted_texts').delete().lt('deleted_at', deletedSince(now))));
  await step('messages', async () => {
    const until = Date.now() + PURGE_TIME_MS;
    for (;;) {
      const deleted = Number(await run(db.rpc('chat_purge_old', { p_limit: PURGE_BATCH }))) || 0;
      messages += deleted;
      if (deleted < PURGE_BATCH || Date.now() >= until) return;
    }
  });
  return { messages, failed };
}
