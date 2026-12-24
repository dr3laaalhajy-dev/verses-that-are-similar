/**
 * The quick side of the chat over Supabase Realtime: "something changed" from the server, and "typing"
 * between the two devices. No text passes here. When it is down the store still asks by itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import supabase from '../../services/supabase';
import { chatStore } from '../../lib/chatStore';

/** The same topic is opened again only after the last one closed: supabase-js would give back the dying one. */
const closing = new Map<string, Promise<unknown>>();

function useTopic(topic: string | null | undefined, event: string, onEvent: (payload: any) => void, onReady?: () => void) {
  const channel = useRef<any>(null);
  const handlers = useRef({ onEvent, onReady });
  handlers.current = { onEvent, onReady };
  useEffect(() => {
    if (!topic) return;
    let stopped = false;
    void (closing.get(topic) ?? Promise.resolve()).then(() => {
      if (stopped) return;
      const ch = supabase.channel(topic);
      ch.on('broadcast', { event }, ({ payload }: any) => { if (!stopped) handlers.current.onEvent(payload ?? {}); })
        .subscribe((status: string) => { if (status === 'SUBSCRIBED' && !stopped) handlers.current.onReady?.(); });
      channel.current = ch;
    });
    return () => {
      stopped = true;
      const ch = channel.current;
      channel.current = null;
      if (!ch) return;
      const done = Promise.resolve(supabase.removeChannel(ch)).catch(() => undefined).finally(() => { if (closing.get(topic) === done) closing.delete(topic); });
      closing.set(topic, done);
    };
  }, [topic, event]);
  return useCallback((payload: any) => {
    // Not joined: it would go by a slow request instead
    if (channel.current?.state === 'joined') void channel.current.send({ type: 'broadcast', event, payload });
  }, [event]);
}

/** Once, for the whole app: my own topic. Joined again after a lost connection: asks for what was missed. */
export function useChatChanges(topic: string | null) {
  useTopic(topic, 'changed', (p) => void chatStore.changed(Number(p.friendId), Number(p.seq) || undefined), () => void chatStore.poll());
}

const SEND_EVERY_MS = 2500;
const SHOWN_MS = 4500;

/** Is the friend typing, and a function to say that I am. topic null: neither. */
export function useTyping(topic: string | null, lastSeq: number): [boolean, () => void] {
  const [typing, setTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saidAt = useRef(0);
  const stop = useCallback(() => { clearTimeout(timer.current); setTyping(false); }, []);
  const say = useTopic(topic, 'typing', () => {
    setTyping(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(stop, SHOWN_MS);
  });
  // Their message arrived, or the topic closed
  useEffect(() => stop, [topic, lastSeq, stop]);
  const tell = useCallback(() => {
    if (Date.now() - saidAt.current < SEND_EVERY_MS) return;
    saidAt.current = Date.now();
    say({});
  }, [say]);
  return [typing, tell];
}
