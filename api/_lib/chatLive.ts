/**
 * What makes the chat quick: a word to the friend's open app that something changed, and a
 * notification to their phone. Neither ever holds a text, and neither can stop a message: every
 * failure ends here, and the app still asks by itself every few seconds.
 *
 * The browser may listen to any Realtime topic whose name it knows, so the names cannot be guessed
 * (liveTopic) and the server gives each player only their own.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { broadcastNotification } from './broadcastNotification.js';
import { liveTopic } from './chatCrypto.js';

const LIMIT_MS = 3000;

async function quietly(what: string, work: () => Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([work(), new Promise((done) => { timer = setTimeout(done, LIMIT_MS); })]);
  } catch (e: any) {
    console.warn(`[chat] ${what} failed: ${e?.code || e?.name || 'error'}`);
  } finally {
    clearTimeout(timer);
  }
}

/** seq: the message that changed (a reaction, a deletion). Without it: something new. */
export const pingPlayer = (playerId: number, friendId: number, seq?: number): Promise<void> => quietly('ping', async () => {
  const channel = supabaseAdmin.channel(liveTopic('player', playerId));
  try {
    await channel.send({ type: 'broadcast', event: 'changed', payload: { friendId, ...(seq ? { seq } : {}) } });
  } finally {
    void supabaseAdmin.removeChannel(channel);
  }
});

/** Says who wrote, never what. A new one takes the place of the last one of the same friend. */
export const notifyNewMessage = (senderId: number, recipientId: number): Promise<void> => quietly('notification', async () => {
  const { data } = await supabaseAdmin.from('players').select('id, name, username').eq('id', senderId).maybeSingle();
  const name = String(data?.name || data?.username || '').trim();
  if (!name) return;
  const route = `/friends?chat=${senderId}`;
  await broadcastNotification({
    title: name,
    body: 'أرسل لك رسالة جديدة',
    targetUrl: route,
    receiverId: String(recipientId),
    preferenceCategory: 'friends',
    metadata: { type: 'CHAT_MESSAGE', route },
    // Not kept in the list of notifications: the chat counts its own unread messages
    savedNotification: { transient: true },
    tag: `chat_${senderId}`,
  });
});
