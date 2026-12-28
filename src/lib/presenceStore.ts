/**
 * Which friends are online, and when they were last seen, as the server says it (api/_lib/chatPrivacy.ts), outside AppContext.
 *
 * mode: `server` once the switch of SQL 60 is on. `old`: the app works it out itself by Realtime Presence (friendsRealtimeService.ts),
 * and nothing here is asked. `unknown`: the settings were not read yet, and neither runs. The last one is remembered on the device.
 *
 * The states come with the list of the chats every minute. A screen that shows friends asks for them only when those are not recent.
 * A friend without a state is shown by name alone: the server does not say why, and neither does the app.
 *
 * The three settings of the player (chat settings, ChatPrivacy.tsx) are the server's, and change here only after it has answered.
 *
 * The player's own "online" setting belongs to the server then: it is read when the app opens, and written only when the player changes
 * it. The first time, a device that hides wins over a server that shows.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { hasPlayerToken } from './playerSession';

export type PresenceMode = 'unknown' | 'old' | 'server';
/** Hours since the last seen: 0 is less than one, and whole days from 24. null: nothing to show. */
export type FriendPresence = 'online' | number | null;
/** The player's own three settings: true is shown. */
export interface OwnPrivacy { presence: boolean; typing: boolean; read: boolean }
export type PrivacySetting = keyof OwnPrivacy;
export const PRESENCE_EVERY_MS = 60_000;
/** The list of the chats brought them a moment ago. */
const RECENT_MS = 50_000;
/** Older than this they are not shown: "online" would not be true any more. */
export const PRESENCE_STALE_MS = 180_000;
const MODE_KEY = 'matin_presence_server';
/** This device follows the server's setting from now on. */
const MOVED_KEY = 'matin_presence_moved';

const count = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${n <= 10 ? few : many}`);
export function lastSeenText(hours: number): string {
  if (hours < 1) return 'آخر ظهور قبل أقل من ساعة';
  return `آخر ظهور قبل ${hours < 24 ? count(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : count(Math.floor(hours / 24), 'يوم', 'يومين', 'أيام', 'يوماً')}`;
}

export interface PresenceDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  hasToken: () => boolean;
  isActive: () => boolean;
  now: () => number;
}
/** The player's own setting as the app keeps it. */
export interface OwnSetting { shown: () => boolean; apply: (shown: boolean) => void; failed: (message: string) => void }

const browser: PresenceDeps = {
  fetch: (url, init) => window.fetch(url, init),
  storage: () => { try { return window.localStorage; } catch { return null; } },
  hasToken: () => hasPlayerToken(),
  isActive: () => document.visibilityState !== 'hidden',
  now: () => Date.now(),
};
const NOT_SAVED = 'تعذر حفظ الإعداد. حاول مرة أخرى';

export function createPresenceStore(deps: PresenceDeps = browser) {
  const kept = (key: string) => { try { return deps.storage()?.getItem(key) ?? ''; } catch { return ''; } };
  const keep = (key: string, value: string) => { try { if (value) deps.storage()?.setItem(key, value); else deps.storage()?.removeItem(key); } catch { /* full or refused */ } };

  let mode: PresenceMode = kept(MODE_KEY) ? 'server' : 'unknown';
  /** The server said since the app opened that the switch is on. What the device remembers is not enough for a text (policy, terms, guide). */
  let confirmed = false;
  let online = new Set<number>();
  let seen = new Map<number, number>();
  let heardAt = -Infinity;
  let player: string | null = null;
  let asking: Promise<void> | null = null;
  let own: OwnSetting | null = null;
  /** The server's value. null: not known yet. */
  let known: boolean | null = null;
  let wanted: boolean | null = null;
  let saving = false;
  let reading: Promise<void> | null = null;
  /** The three as the server last said them. null: not read. */
  let three: OwnPrivacy | null = null;
  let changing: Promise<unknown> = Promise.resolve();
  /** Grows with every change of the setting or the player: an answer asked for before it is out of date. */
  let turn = 0;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());

  function clear() { online = new Set(); seen = new Map(); heardAt = -Infinity; }
  function setMode(next: PresenceMode, said = false) {
    if (confirmed !== said) { confirmed = said; tell(); }
    if (next === mode) return;
    mode = next;
    keep(MODE_KEY, next === 'server' ? '1' : '');
    if (next !== 'server') { clear(); known = null; three = null; turn += 1; }
    tell();
    if (next === 'server') void readOwn();
  }
  /** What /api/settings said. null: it was not read, there or here. */
  function settingsRead(on: boolean | null) {
    if (on === null) { if (mode === 'unknown') setMode('old'); return; }
    setMode(on ? 'server' : 'old', on);
  }
  function put(body: any) {
    online = new Set((Array.isArray(body?.online) ? body.online : []).map(Number));
    seen = new Map(Object.entries(body?.seen ?? {}).map(([id, hours]) => [Number(id), Number(hours)]));
    heardAt = deps.now();
    tell();
  }
  /** What came with the list of the chats. Nothing: the switch is off. */
  function heard(presence: unknown) {
    if (!presence) { if (mode === 'server') setMode('old'); return; }
    setMode('server', true);
    put(presence);
    // Not read when the app opened: asked again
    if (known === null) void readOwn();
  }
  async function ask(action: string, input?: Record<string, unknown>): Promise<{ ok: boolean; body: any }> {
    try {
      const res = input
        ? await deps.fetch('/api/friends', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }) })
        : await deps.fetch(`/api/friends?action=${action}`);
      const body = await res.json().catch(() => null);
      if (body?.code === 'CHAT_PRIVACY_OFF') setMode('old');
      return { ok: res.ok && body !== null, body };
    } catch {
      return { ok: false, body: null };
    }
  }
  const mayAsk = () => mode === 'server' && player !== null && deps.hasToken();

  /** For a screen that shows friends: asked only when what is here is not recent. */
  function refresh(): Promise<void> {
    // Who hides sees nobody
    if (!mayAsk() || known === false || !deps.isActive() || deps.now() - heardAt < RECENT_MS) return Promise.resolve();
    const asker = player;
    asking ??= ask('friends-presence').then(({ ok, body }) => {
      if (asker !== player || mode !== 'server') return;
      if (ok && body.presence) put(body.presence);
      // What is here may have become too old to show
      else tell();
    }).finally(() => { asking = null; });
    return asking;
  }

  // --- the player's own setting ------------------------------------------------
  function connect(setting: OwnSetting) { own = setting; }
  function setPlayer(id: string | number | null) {
    const next = id === null || id === '' ? null : String(id);
    if (next === player) return;
    player = next;
    clear();
    known = null; wanted = null; three = null; turn += 1;
    tell();
    void readOwn();
  }
  function took(body: any) { three = { presence: body.presence, typing: body.typing === true, read: body.read === true }; }
  function readOwn(): Promise<void> {
    if (!mayAsk() || saving) return Promise.resolve();
    if (!reading) {
      reading = readOnce().finally(() => { reading = null; tell(); });
      tell();
    }
    return reading;
  }
  async function readOnce(): Promise<void> {
    if (!mayAsk() || saving) return;
    const asked = turn;
    const { ok, body } = await ask('chat-privacy');
    // The player or the setting changed meanwhile
    if (asked !== turn && known === null) return readOnce();
    if (!ok || asked !== turn || saving || typeof body.presence !== 'boolean') return;
    if (!kept(MOVED_KEY) && body.presence && own && !own.shown()) {
      // Hidden here, and the server never heard of it. "Typing" followed that setting until now
      if (body.typing && !(await ask('chat-privacy-set', { setting: 'typing', shown: false })).ok) return;
      if (asked === turn) await save(false, true);
      // Another player meanwhile
      else if (known === null) await readOnce();
      return;
    }
    keep(MOVED_KEY, '1');
    took(body);
    known = body.presence;
    if (own && own.shown() !== known) own.apply(known!);
  }
  /** The setting changed on this device: by the player, or by apply above. */
  function changed(shown: boolean) {
    if (mode !== 'server' || !deps.hasToken() || (!saving && shown === known)) return;
    void save(shown);
  }
  /** quiet: not pressed by the player. When it fails nothing changes here, and it is tried again. */
  async function save(shown: boolean, quiet = false): Promise<void> {
    wanted = shown;
    if (saving) return;
    saving = true;
    turn += 1;
    const asker = player;
    try {
      while (wanted !== null && wanted !== known) {
        const asked: boolean = wanted;
        const { ok, body } = await ask('chat-privacy-set', { setting: 'presence', shown: asked });
        if (asker !== player || mode !== 'server') return;
        if (!ok && quiet) return;
        if (!ok) {
          const back = known ?? !asked;
          known = back;
          wanted = null;
          own?.apply(back);
          own?.failed(body?.error || NOT_SAVED);
          return;
        }
        known = asked;
        if (typeof body.presence === 'boolean') took(body);
        keep(MOVED_KEY, '1');
      }
    } finally {
      saving = false;
      wanted = null;
    }
    // The states follow the setting, both ways
    clear();
    tell();
    await refresh();
  }

  /** One of the three, pressed in the settings of the chat. null, or what to tell the player: then nothing changed. */
  function set(setting: PrivacySetting, shown: boolean): Promise<string | null> {
    // One at a time: the last answer is the last word
    const work = changing.then(async () => {
      if (!mayAsk() || !three) return NOT_SAVED;
      const asker = player;
      turn += 1;
      const { ok, body } = await ask('chat-privacy-set', { setting, shown });
      if (asker !== player) return null;
      if (!ok || typeof body.presence !== 'boolean') return body?.error || NOT_SAVED;
      turn += 1;
      took(body);
      known = body.presence as boolean;
      keep(MOVED_KEY, '1');
      if (own && own.shown() !== known) own.apply(known);
      // The states follow the setting, both ways
      if (setting === 'presence') clear();
      tell();
      if (setting === 'presence') void refresh();
      return null;
    });
    changing = work;
    return work;
  }

  return {
    getOwn: () => three,
    /** loading: being read now. error: not read. */
    getOwnStatus: (): 'ready' | 'loading' | 'error' => (three ? 'ready' : reading || saving ? 'loading' : 'error'),
    /** Read again: it may have changed on another device. */
    loadOwn: readOwn,
    set,
    getMode: () => mode,
    isConfirmed: () => confirmed,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    stateOf(id: unknown): FriendPresence {
      if (mode !== 'server' || deps.now() - heardAt > PRESENCE_STALE_MS) return null;
      return online.has(Number(id)) ? 'online' : seen.get(Number(id)) ?? null;
    },
    settingsRead, heard, refresh, connect, setPlayer, changed,
  };
}

export const presenceStore = createPresenceStore(typeof window === 'undefined' ? { ...browser, storage: () => null, hasToken: () => false } : browser);

export const usePresenceMode = (): PresenceMode => useSyncExternalStore(presenceStore.subscribe, presenceStore.getMode, presenceStore.getMode);
/** For the texts about it: true only once the server has said that the switch is on. Not read: false. */
export const useChatPrivacyShown = (): boolean => useSyncExternalStore(presenceStore.subscribe, presenceStore.isConfirmed, presenceStore.isConfirmed);
/** The player's own three settings. null: not read, or the switch is off. */
export const useOwnPrivacy = (): OwnPrivacy | null => useSyncExternalStore(presenceStore.subscribe, presenceStore.getOwn, presenceStore.getOwn);
export const useOwnPrivacyStatus = () => useSyncExternalStore(presenceStore.subscribe, presenceStore.getOwnStatus, presenceStore.getOwnStatus);
/** The state of one friend, followed while it is shown. */
export function useFriendPresence(id: number): FriendPresence {
  const read = () => presenceStore.stateOf(id);
  return useSyncExternalStore(presenceStore.subscribe, read, read);
}
/** While a screen shows friends: their states stay recent. Says who gives them. */
export function useFriendsPresence(shown: boolean): PresenceMode {
  const mode = usePresenceMode();
  useEffect(() => {
    if (!shown || mode !== 'server') return;
    void presenceStore.refresh();
    const timer = setInterval(() => void presenceStore.refresh(), PRESENCE_EVERY_MS);
    return () => clearInterval(timer);
  }, [shown, mode]);
  return mode;
}
