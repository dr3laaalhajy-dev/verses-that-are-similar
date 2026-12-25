/**
 * When the bell should ask again. The server sends an empty signal on a channel of the player and on one
 * for everybody (api/_lib/notificationSignal.ts); what changed is asked with the token, never read here.
 */
import { supabase } from '../services/supabase';
import { ALL_CHANNEL, playerChannel } from '../../api/_lib/bellChannels';

/** Signals close together ask once, and never more often than this. */
export const MIN_GAP_MS = 5000;
/** A signal to everybody: the apps ask over these seconds, not all at once. */
export const SPREAD_MS = 8000;
/** On return to the app, unless asked in the last minute. */
export const RETURN_GAP_MS = 60_000;

/** Calls `ask` after signals (true) or a return (false). The first load was just asked for when this is made. */
export function bellAsker(ask: (signalled: boolean) => void, now: () => number = Date.now, random: () => number = Math.random) {
  let last = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const go = (signalled: boolean) => {
    timer = undefined;
    last = now();
    ask(signalled);
  };
  return {
    signal(everybody: boolean) {
      if (timer !== undefined) return;
      timer = setTimeout(() => go(true), Math.max(everybody ? random() * SPREAD_MS : 0, last + MIN_GAP_MS - now(), 0));
    },
    returned() {
      if (timer === undefined && now() - last >= RETURN_GAP_MS) go(false);
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

/** Listens until the returned function is called. */
export function watchBell(playerId: string, ask: (signalled: boolean) => void): () => void {
  const asker = bellAsker(ask);
  const channels = [playerChannel(playerId), ALL_CHANNEL].map((name) =>
    supabase.channel(name).on('broadcast', { event: 'changed' }, () => asker.signal(name === ALL_CHANNEL)).subscribe());
  const onVisible = () => { if (document.visibilityState === 'visible') asker.returned(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    asker.stop();
    document.removeEventListener('visibilitychange', onVisible);
    for (const channel of channels) void supabase.removeChannel(channel);
  };
}
