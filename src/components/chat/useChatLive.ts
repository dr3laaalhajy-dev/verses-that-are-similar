/**
 * The quick side of the chat over Supabase Realtime: one channel for a conversation, with a secret name
 * that only its two members get from the server. Two things pass in it, both empty: "changed" from the
 * server, and "typing" from the other device. When it is down the store asks every 10 seconds again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import supabase from '../../services/supabase';
import { chatStore } from '../../lib/chatStore';
import { groupStore } from '../../lib/groupStore';

/** Whose channel it is, by the name the server gave it. */
const owner = (name: string) => (name.startsWith('group-') ? groupStore : chatStore);
const open = new Map<string, any>();
/** The same name is joined again only after the last one closed: supabase-js would give back the dying one. */
const closing = new Map<string, Promise<unknown>>();
const typists = new Map<string, () => void>();

async function join(name: string) {
  const mark = {};
  open.set(name, mark);
  await closing.get(name);
  if (open.get(name) !== mark) return;
  const channel = supabase.channel(name);
  open.set(name, channel);
  channel
    .on('broadcast', { event: 'changed' }, () => void owner(name).changed(name))
    .on('broadcast', { event: 'typing' }, () => typists.get(name)?.())
    .subscribe((status: string) => { if (open.get(name) === channel) owner(name).setLive(name, status === 'SUBSCRIBED'); });
}
function leave(name: string) {
  const channel = open.get(name);
  open.delete(name);
  owner(name).setLive(name, false);
  if (!channel?.topic) return;
  const done: Promise<unknown> = Promise.resolve(supabase.removeChannel(channel)).catch(() => undefined)
    .finally(() => { if (closing.get(name) === done) closing.delete(name); });
  closing.set(name, done);
}

/** Once, for the whole app: joins these channels and leaves the others. */
export function useChatChannels(names: string[]) {
  const key = names.join(' ');
  useEffect(() => {
    const wanted = new Set(key ? key.split(' ') : []);
    for (const name of [...open.keys()]) if (!wanted.has(name)) leave(name);
    for (const name of wanted) if (!open.has(name)) void join(name);
  }, [key]);
  useEffect(() => () => { for (const name of [...open.keys()]) leave(name); }, []);
}

const SEND_EVERY_MS = 2500;
const SHOWN_MS = 4500;

/** Is the friend typing, and a function to say that I am: from device to device. name null: neither. */
export function useTyping(name: string | null, lastSeq: number): [boolean, () => void] {
  const [typing, setTyping] = useState(false);
  const saidAt = useRef(0);
  useEffect(() => {
    if (!name) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      setTyping(true);
      clearTimeout(timer);
      timer = setTimeout(() => setTyping(false), SHOWN_MS);
    };
    typists.set(name, heard);
    // Also when their message arrives (lastSeq)
    return () => { clearTimeout(timer); setTyping(false); if (typists.get(name) === heard) typists.delete(name); };
  }, [name, lastSeq]);
  const tell = useCallback(() => {
    const channel = name && open.get(name);
    // Not joined: it would go by a request to the server instead
    if (!channel || channel.state !== 'joined' || Date.now() - saidAt.current < SEND_EVERY_MS) return;
    saidAt.current = Date.now();
    void channel.send({ type: 'broadcast', event: 'typing', payload: {} });
  }, [name]);
  return [typing, tell];
}
