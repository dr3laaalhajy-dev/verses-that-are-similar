/**
 * What makes the bell quick: an empty "something changed". The browser may listen to any channel whose
 * name it knows, so nothing of a notification is ever sent here, not even its id. The bell then asks
 * GET /api/notifications with the player's own token.
 */
import { ALL_CHANNEL, playerChannel } from './bellChannels.js';
import { supabaseAdmin } from './supabaseAdmin.js';

/** Above this many players, one signal to everybody costs less than one each. */
const MAX_SINGLE = 20;
const LIMIT_MS = 3000;

async function send(name: string, db: any): Promise<void> {
  const channel = db.channel(name);
  try {
    await channel.send({ type: 'broadcast', event: 'changed', payload: {} });
  } finally {
    void db.removeChannel?.(channel);
  }
}

/** Players' ids, or null for everybody. Three seconds at most, and never throws: the notification is already saved. */
export async function signalNotifications(receivers: ReadonlyArray<string | number> | null, db: any = supabaseAdmin): Promise<void> {
  const ids = receivers && [...new Set(receivers.map((r) => String(r).trim()).filter(Boolean))];
  if (ids && ids.length === 0) return;
  const names = ids && ids.length <= MAX_SINGLE ? ids.map(playerChannel) : [ALL_CHANNEL];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(names.map((name) => send(name, db))),
      new Promise((done) => { timer = setTimeout(done, LIMIT_MS); }),
    ]);
  } catch {
    // Shown at the next load of the bell.
  } finally {
    clearTimeout(timer);
  }
}
