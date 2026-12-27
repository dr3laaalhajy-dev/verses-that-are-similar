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

/**
 * What the player does not wait for: the signal and the notifications, once the message is saved. On Vercel it
 * goes on after the answer (waitUntil, the same way as @vercel/functions). Without that it is waited for, or the
 * server could stop in the middle of it.
 */
export async function afterAnswer(work: Promise<unknown>): Promise<void> {
  const safe = work.catch((e: any) => { console.warn(`[chat] after the answer: ${e?.code || e?.name || 'error'}`); });
  const context = (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof context?.waitUntil === 'function') context.waitUntil(safe);
  else await safe;
}

/** The name of the channel. undefined before SQL 40. */
export const channelName = (conversation: any): string | undefined =>
  (typeof conversation?.live_key === 'string' && conversation.live_key.length >= 32 ? `chat-${conversation.live_key}` : undefined);

const channelOfConversation = async (conversationId: number): Promise<string | undefined> =>
  channelName((await supabaseAdmin.from('chat_conversations').select('*').eq('id', conversationId).maybeSingle()).data);
/** "Something changed": nothing else, not even who or where. to: asked first, may the friend hear of it? */
export const signalChange = (conversationId: number, to?: Promise<boolean>): Promise<void> => quietly('signal', async () => {
  // Both at once: the friend sees the message one step sooner
  const [name, may] = await Promise.all([channelOfConversation(conversationId), to ?? true]);
  if (!may) return;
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
