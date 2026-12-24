/**
 * The player's side of the support conversation (server: api/_lib/support.ts).
 *
 * - `visible` stays false until the server answers, and goes back to false when it says SUPPORT_HIDDEN.
 * - Asked every 4 seconds while it is on the screen, every 15 while a request is open behind another page,
 *   and never in the background or without an open request.
 * - Accepted while the app is open: it opens at once, or as soon as the player leaves a challenge.
 * - What the player writes is kept until the server has it: the same clientId is sent again, never twice saved.
 */
import { useSyncExternalStore } from 'react';
import { onAppRoute, settingsQuery } from './appRoute';
import { hasPlayerToken } from './playerSession';

export const SUPPORT_OPEN_POLL_MS = 4_000;
export const SUPPORT_BACK_POLL_MS = 15_000;

export interface SupportMessage { seq: number; from: 'player' | 'admin'; name?: string; body: string; createdAt: string }
export interface SupportTicket {
  id: number; status: 'waiting' | 'active' | 'closed'; createdAt: string; lastSeq: number; adminName?: string; unread: boolean;
  requeued: boolean; canSwitch: boolean; canRate: boolean; closedAt?: string; closedBy?: 'player' | 'admin';
}
export interface SupportState {
  /** The switch, as api/settings.ts sent it when the app opened. Nothing is asked until it says true. */
  on: boolean;
  visible: boolean; isOpen: boolean; loaded: boolean; error: string | null;
  ticket: SupportTicket | null; messages: SupportMessage[]; blocked: boolean; retryAt: string | null;
  /** Accepted during a challenge: opens when it ends. */
  opensLater: boolean;
}
const EMPTY: SupportState = { on: false, visible: false, isOpen: false, loaded: false, error: null, ticket: null, messages: [], blocked: false, retryAt: null, opensLater: false };
type Answer = { ok: boolean; status: number; body: any; error: string };

export interface SupportDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  isActive: () => boolean; hasToken: () => boolean;
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}
const browser: SupportDeps = {
  fetch: (url, init) => fetch(url, init),
  isActive: () => typeof document === 'undefined' || !document.hidden,
  hasToken: () => hasPlayerToken(),
  storage: () => { try { return localStorage; } catch { return null; } },
};

export function createSupportStore(deps: SupportDeps = browser) {
  let state = EMPTY;
  let playerId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  /** Grows with the player, and with every action: an answer asked for before it is thrown away. */
  let epoch = 0;
  let wanted = false;
  /** The closed request the player left for a new one. */
  let leftBehind = 0;
  /** The settings asked whether the service is there, before the player was known. */
  let looked = false;
  let polling: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<SupportState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

  async function ask(action: string, input: Record<string, unknown> = {}, method: 'GET' | 'POST' = 'POST'): Promise<Answer> {
    if (!state.on) return { ok: false, status: 0, body: null, error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' };
    const query = method === 'GET' ? `&${new URLSearchParams(input as Record<string, string>)}` : '';
    try {
      const res = await deps.fetch(`/api/friends?action=${action}${query}`, {
        method, cache: 'no-store', signal: AbortSignal.timeout(20_000),
        ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }) } : {}),
      });
      const body = await res.json().catch(() => null);
      if (body?.code === 'SUPPORT_HIDDEN') turnOff();
      return { ok: res.ok && Boolean(body), status: res.status, body, error: body?.error || 'تعذر تنفيذ الطلب، حاول مرة أخرى' };
    } catch {
      return { ok: false, status: 0, body: null, error: 'تعذر الاتصال، تحقق من الإنترنت وحاول مرة أخرى' };
    }
  }

  const mark = () => `matin_support_${playerId}`;
  /** This device remembers that a request is open: only then is anything asked when the app starts. */
  function remember() {
    try {
      if (state.ticket && state.ticket.status !== 'closed') deps.storage()?.setItem(mark(), '1');
      else deps.storage()?.removeItem(mark());
    } catch { /* full or closed */ }
  }
  const hasOpenTicket = () => state.ticket !== null && state.ticket.status !== 'closed';

  function schedule() {
    clearTimeout(timer);
    if (!playerId || !state.on || !deps.isActive() || !hasOpenTicket()) return;
    timer = setTimeout(() => void poll(), state.isOpen ? SUPPORT_OPEN_POLL_MS : SUPPORT_BACK_POLL_MS);
  }

  function takeTicket(read: SupportTicket | null, extra: Partial<SupportState> = {}) {
    const ticket = read?.status === 'closed' && read.id === leftBehind ? null : read;
    const before = state.ticket;
    const accepted = before?.id === ticket?.id && before?.status === 'waiting' && ticket?.status === 'active';
    const opens = accepted && !state.isOpen;
    set({
      ticket, visible: true, loaded: true, error: null,
      messages: before?.id === ticket?.id ? state.messages : [],
      ...(opens ? (busy ? { opensLater: true } : { isOpen: true }) : {}),
      ...(ticket?.status !== 'active' ? { opensLater: false } : {}),
      ...extra,
    });
    remember();
  }

  async function readState(): Promise<void> {
    const mine = epoch;
    const answer = await ask('support-state', {}, 'GET');
    if (mine !== epoch) return;
    if (!answer.ok) { set({ error: answer.error }); return; }
    takeTicket(answer.body.ticket, { blocked: answer.body.blocked === true, retryAt: answer.body.retryAt ?? null });
  }

  async function readMessages(): Promise<void> {
    for (;;) {
      const mine = epoch;
      const ticketId = state.ticket!.id;
      const after = state.messages.at(-1)?.seq ?? 0;
      const answer = await ask('support-messages', { ticketId: String(ticketId), after: String(after), ...(state.isOpen ? { open: '1' } : {}) }, 'GET');
      if (mine !== epoch) return;
      // Deleted by the founder, or by the year
      if (answer.status === 404) { await readState(); return; }
      if (!answer.ok) { set({ error: answer.error }); return; }
      takeTicket(answer.body.ticket);
      set({ messages: [...state.messages.filter((m) => m.seq <= after), ...answer.body.messages] });
      if (!answer.body.more) return;
    }
  }

  function poll(): Promise<void> {
    if (!playerId || !state.on || !deps.hasToken() || !deps.isActive()) return Promise.resolve();
    polling ??= (async () => {
      // Behind another page only its state matters; it may open because of it
      if (!state.ticket || !state.isOpen) await readState();
      if (state.ticket && state.isOpen) await readMessages();
    })().finally(() => { polling = null; schedule(); });
    return polling;
  }
  /** After an action: what was asked before it does not count. */
  async function again(): Promise<void> {
    epoch += 1;
    await polling;
    await poll();
  }

  /** The error to show, or null. */
  async function act(action: string, input: Record<string, unknown> = {}): Promise<string | null> {
    const answer = await ask(action, { ticketId: state.ticket?.id, ...input });
    if (answer.body?.retryAt) set({ retryAt: answer.body.retryAt });
    if (answer.ok || answer.status === 409 || answer.status === 404) await again();
    return answer.ok ? null : answer.error;
  }

  async function submit(clientId: string, body: string): Promise<string | null> {
    const answer = await ask('support-open', { clientId, body });
    if (answer.ok || answer.status === 409) {
      // Another ticket than the one on the screen
      set({ ticket: null, messages: [] });
      await again();
    }
    if (answer.body?.retryAt) set({ retryAt: answer.body.retryAt });
    if (answer.body?.code === 'SUPPORT_BLOCKED') set({ blocked: true });
    return answer.ok ? null : answer.error;
  }

  function open() {
    wanted = true;
    if (!playerId || !state.on) return;
    wanted = false;
    set({ isOpen: true, opensLater: false });
    void again();
  }
  const close = () => { set({ isOpen: false }); schedule(); };
  /** In a challenge: nothing opens over it. */
  function setBusy(value: boolean) {
    busy = value;
    if (!busy && state.opensLater) open();
  }

  /** The signed-in player, or null. Another player starts from nothing. */
  function start(id: string | number | null | undefined) {
    const next = id === null || id === undefined || id === '' ? null : String(id);
    if (next === playerId) return;
    clearTimeout(timer);
    epoch += 1;
    playerId = next;
    state = { ...EMPTY, on: state.on };
    listeners.forEach((l) => l());
    begin();
  }
  /** Once both are known: the player, and that the service is shown. */
  function begin() {
    if (!playerId || !state.on) return;
    if (wanted) { open(); return; }
    let open_ = false;
    try { open_ = deps.storage()?.getItem(mark()) === '1'; } catch { /* closed */ }
    if (open_ || looked) void poll();
    looked = false;
  }
  function turnOff() {
    clearTimeout(timer);
    wanted = false;
    epoch += 1;
    set(EMPTY);
  }
  /** The switch, each time the app reads its settings. */
  function allow(on: boolean) {
    if (!on) { if (state.on) turnOff(); else wanted = false; return; }
    if (state.on) return;
    set({ on: true });
    begin();
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    allow, start, poll, open, close, setBusy, submit,
    /** For the settings: is the service there? */
    look: () => { if (!playerId || !state.on) looked = true; else void poll(); },
    send: (clientId: string, body: string) => act('support-send', { clientId, body }),
    switchAdmin: () => act('support-switch'),
    end: () => act('support-close'),
    rate: (rating: { solved?: boolean; stars?: number; note?: string }) => act('support-rate', rating),
    /** A new request after a closed one. */
    startOver: () => { epoch += 1; leftBehind = state.ticket?.id ?? 0; set({ ticket: null, messages: [] }); },
  };
}

export const supportStore = createSupportStore();

/** The address of the player's notifications. */
export const isSupportRoute = (route: string): boolean => settingsQuery(route)?.get('page') === 'support';

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  onAppRoute((route) => { if (isSupportRoute(route)) supportStore.open(); });
  document.addEventListener('visibilitychange', () => void supportStore.poll());
}

/** Only the switch: for the dashboard. */
export const useSupportOn = (): boolean => useSyncExternalStore(supportStore.subscribe, () => supportStore.getState().on, () => supportStore.getState().on);
export const useSupport = (): SupportState => useSyncExternalStore(supportStore.subscribe, supportStore.getState, supportStore.getState);
