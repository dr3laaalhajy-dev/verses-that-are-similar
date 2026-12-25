/**
 * The challenge cards on this device (server: api/_lib/roomCards.ts): sent from the waiting room to a friend or a
 * group, shown in the conversation as they are now, and pressed.
 *
 * - A message holds only the number of its card. What the card shows is asked for while it is on the screen: at once,
 *   every 15 seconds while it still works, and when the app is in front again. One that ended is not asked for again,
 *   nor is an old message: no card lives longer than ten minutes.
 * - Pressing asks the server first. Its answer is the number of the room, and entering is the app's own join.
 */
import { useSyncExternalStore } from 'react';
import { browser, chatStore, type ChatDeps } from './chatStore';

export const CARD_POLL_MS = 15_000;
/** Cards in one request (CARD_STATES_MAX of the server). */
export const CARD_ASK_MAX = 10;
/** Six times the life of a card: a clock that is a little wrong ends none too early. */
export const CARD_OLD_MS = 60 * 60_000;
export const isOldCard = (sentAt: string, now = Date.now()): boolean => now - Date.parse(sentAt) > CARD_OLD_MS;
/** The cards of one page are put on the screen together: they go in one request. */
const GATHER_MS = 30;

/** unknown: the server could not be asked. The button stays: pressing it decides. */
export type CardState = 'loading' | 'unknown' | 'ok' | 'ended' | 'kicked' | 'suspended' | 'no_card' | 'hidden';
export interface CardView {
  state: CardState;
  expiresAt?: string; roomName?: string; gameMode?: string; questionCount?: number; timePerQuestion?: number; players?: number;
  /** This player is in the room. */
  inside?: boolean;
}
const LOADING: CardView = { state: 'loading' };
const STATES: ReadonlySet<string> = new Set(['ok', 'ended', 'kicked', 'suspended', 'no_card']);
/** What a refused press says of the card. */
const REFUSED: Record<string, CardState> = {
  CARD_ENDED: 'ended', CARD_KICKED: 'kicked', CARD_NOT_FOUND: 'no_card', GROUP_SUSPENDED: 'suspended', CARD_HIDDEN: 'hidden', GROUPS_HIDDEN: 'no_card',
};

export type CardTarget = { friendId: number } | { groupId: number };
/** about: the refusal is of the room or of the sender, so it is the same for every target. over: nothing can be sent from this room any more. */
export interface CardSent { ok: boolean; error?: string; about?: 'all'; over?: boolean }
const FOR_ALL: ReadonlySet<string> = new Set(['CARD_ROOM_ENDED', 'CARD_NOT_HOST', 'CARD_HIDDEN', 'CARD_RATE_LIMIT']);
/** Says nothing of a block. */
export const CARD_FRIENDS_ONLY = 'الدعوة للأصدقاء فقط، ولا يمكن إرسالها إلى هذا اللاعب';

export function createRoomCards(chat: Pick<typeof chatStore, 'askCard'>, deps: Pick<ChatDeps, 'isActive'>) {
  let views: Record<string, CardView> = {};
  const listeners = new Set<() => void>();
  /** Card -> how many times it is on the screen. */
  const shown = new Map<string, number>();
  const pressing = new Set<string>();
  /** Card -> grows with every press of it: a state asked for before is out of date. */
  const touched = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gathering: ReturnType<typeof setTimeout> | undefined;
  let asking: Promise<void> | null = null;

  const put = (patch: Record<string, CardView>) => { views = { ...views, ...patch }; listeners.forEach((l) => l()); };
  const get = (id: string): CardView => views[id] ?? LOADING;
  const touch = (id: string) => touched.set(id, (touched.get(id) ?? 0) + 1);

  async function ask(ids: string[]): Promise<void> {
    const before = new Map(ids.map((id) => [id, touched.get(id)]));
    const answer = await chat.askCard('card-state', { ids: ids.join(',') }, 'GET');
    const known = new Map<string, any>((answer.ok && Array.isArray(answer.body.cards) ? answer.body.cards : []).map((c: any) => [c?.cardId, c]));
    const patch: Record<string, CardView> = {};
    for (const id of ids) {
      if (!shown.has(id) || touched.get(id) !== before.get(id)) continue;
      const card = known.get(id);
      if (card && STATES.has(card.state)) { patch[id] = { ...card, cardId: undefined }; }
      else if (answer.code === 'CARD_HIDDEN') patch[id] = { state: 'hidden' };
      // What was known stays when one answer does not come
      else if (get(id).state === 'loading') patch[id] = { state: 'unknown' };
    }
    if (Object.keys(patch).length) put(patch);
  }
  /** every: also those that do not work now. They may work again (put back in the group, for example). */
  function refresh(every = false): Promise<void> {
    clearTimeout(timer);
    if (asking) return asking.then(() => refresh(every));
    const ids = [...shown.keys()].filter((id) => { const { state } = get(id); return state !== 'ended' && (every || ['loading', 'unknown', 'ok'].includes(state)); });
    if (!ids.length || !deps.isActive()) return Promise.resolve();
    asking = (async () => {
      for (let i = 0; i < ids.length; i += CARD_ASK_MAX) await ask(ids.slice(i, i + CARD_ASK_MAX));
    })().finally(() => {
      asking = null;
      if ([...shown.keys()].some((id) => ['loading', 'unknown', 'ok'].includes(get(id).state))) timer = setTimeout(() => void refresh(), CARD_POLL_MS);
    });
    return asking;
  }

  /** The card is on the screen until the function given back is called. */
  function watch(id: string): () => void {
    shown.set(id, (shown.get(id) ?? 0) + 1);
    if (get(id).state !== 'ended') { clearTimeout(gathering); gathering = setTimeout(() => void refresh(true), GATHER_MS); }
    return () => {
      const left = (shown.get(id) ?? 1) - 1;
      if (left > 0) { shown.set(id, left); return; }
      shown.delete(id);
      // Asked for again the next time, and never what another player of this device was shown
      if (get(id).state !== 'ended') { views = { ...views }; delete views[id]; }
      if (!shown.size) { clearTimeout(timer); clearTimeout(gathering); }
    };
  }

  /** The number of the room to join, or what to tell the player. null: this card is being pressed already. */
  async function press(id: string): Promise<{ roomId: string } | { error: string } | null> {
    if (pressing.has(id)) return null;
    pressing.add(id);
    try {
      const answer = await chat.askCard('card-press', { cardId: id });
      if (answer.ok && typeof answer.body.roomId === 'string') return { roomId: answer.body.roomId };
      const state = REFUSED[answer.code ?? ''];
      if (state) { touch(id); put({ [id]: { state } }); }
      return { error: answer.error || 'تعذر فتح الدعوة، حاول مرة أخرى' };
    } finally { pressing.delete(id); }
  }

  /** The same clientId when it is tried again: the card is never sent twice. */
  async function send(roomId: string, to: CardTarget, clientId: string): Promise<CardSent> {
    const answer = await chat.askCard('card-send', { roomId, clientId, ...to });
    if (answer.ok) return { ok: true };
    const code = answer.code ?? '';
    return {
      ok: false, error: code === 'CHAT_NOT_ALLOWED' ? CARD_FRIENDS_ONLY : answer.error,
      ...(FOR_ALL.has(code) ? { about: 'all' as const, over: code !== 'CARD_RATE_LIMIT' } : {}),
    };
  }

  return { get, watch, refresh, press, send, subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; } };
}

export const roomCards = createRoomCards(chatStore, browser);

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void roomCards.refresh(true));

export const useCard = (id: string): CardView => useSyncExternalStore(roomCards.subscribe, () => roomCards.get(id), () => roomCards.get(id));

/** The kind of the room in two or three words. '' for one this version does not know. */
export const cardModeLabel = (mode: string | undefined): string => ({
  COMPLETION: 'إكمال الآية', COMPLETE: 'إكمال الآية', SURAH: 'اسم السورة', AUDIO: 'التلاوة الصوتية', WHO_AM_I: 'من أنا؟', ISLAMIC: 'معلومات إسلامية', MIXED: 'مهارات متعددة', STANDARD: 'المتشابهات',
} as Record<string, string>)[String(mode ?? '').toUpperCase()] ?? '';
