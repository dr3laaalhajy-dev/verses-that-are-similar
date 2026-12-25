/**
 * What makes the chat quick: an empty signal on the conversation's own Realtime channel, and a
 * notification to the friend's phone. Neither ever holds a text, and neither can stop a message: every
 * failure ends here, and the app still asks by itself.
 *
 * The browser may listen to any channel whose name it knows. So the name is long and random
 * (chat_conversations.live_key, SQL 40), only the server reads it, and only the two members get it.
 * The app then asks for the messages by the usual routes, with its token.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { broadcastNotification } from './broadcastNotification.js';

const LIMIT_MS = 3000;

/** Runs it for three seconds at most, and never throws. */
export async function quietly(what: string, work: () => Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([work(), new Promise((done) => { timer = setTimeout(done, LIMIT_MS); })]);
  } catch (e: any) {
    console.warn(`[chat] ${what} failed: ${e?.code || e?.name || 'error'}`);
  } finally {
    clearTimeout(timer);
  }
}

/** The name of the channel. undefined before SQL 40. */
export const channelName = (conversation: any): string | undefined =>
  (typeof conversation?.live_key === 'string' && conversation.live_key.length >= 32 ? `chat-${conversation.live_key}` : undefined);

/** "Something changed": nothing else, not even who or where. */
export const signalChange = (conversationId: number): Promise<void> => quietly('signal', async () => {
  const { data } = await supabaseAdmin.from('chat_conversations').select('*').eq('id', conversationId).maybeSingle();
  const name = channelName(data);
  if (name) await sendChanged(name);
});
/** The empty signal on a channel, by its secret name. */
export async function sendChanged(name: string): Promise<void> {
  const channel = supabaseAdmin.channel(name);
  try {
    await channel.send({ type: 'broadcast', event: 'changed', payload: {} });
  } finally {
    void supabaseAdmin.removeChannel(channel);
  }
}

/** Says who wrote, never what. A new one takes the place of the last one of the same friend. */
export const notifyNewMessage = (senderId: number, recipientId: number): Promise<void> => quietly('notification', async () => {
  const { data } = await supabaseAdmin.from('players').select('id, name, username').eq('id', senderId).maybeSingle();
  const name = String(data?.name || data?.username || '').trim();
  if (!name) return;
  const route = `/friends?chat=${senderId}`;
  await broadcastNotification({
    title: 'متين',
    body: `رسالة جديدة من ${name}`,
    targetUrl: route,
    receiverId: String(recipientId),
    preferenceCategory: 'friends',
    metadata: { type: 'CHAT_MESSAGE', route },
    // Not kept in the table of notifications: the chat counts its own unread messages
    savedNotification: { transient: true },
    tag: `chat_${senderId}`,
  });
});
