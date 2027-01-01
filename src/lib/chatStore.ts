/**
 * The state of the chat between friends (server: api/_lib/chat.ts), outside AppContext.
 *
 * - Shown only when the server says so. `on` is the switch as api/settings.ts sent it when the app opened;
 *   until it says true (hidden, missing, or not read) nothing at all is asked, and no channel is joined.
 *   `visible` stays false until chat-list answers, then is remembered on the device (SHOWN_KEY). CHAT_HIDDEN from any route turns both off.
 * - Updated by an empty signal on the conversation's channel (components/chat/useChatLive.ts), then by the
 *   usual requests. Polling: every 60 seconds; every 10 for an open conversation whose channel is down; and
 *   nothing while the app is in the background.
 * - A message being sent waits in the outbox with a number made on the device (clientId). Sending it
 *   again uses the same number, so the server never saves it twice.
 * - Drafts and the outbox are kept on this device, for this player only.
 */
import { useSyncExternalStore } from 'react';
import { IMAGE_TEXT, jpegUrl, type ImageSize, type ReadyImage } from './chatImage';
import { IMAGE_TIMEOUT_MS, createImageShelf, type ImageAnswer } from './chatImageShelf';
import { VOICE_TEXT, VOICE_TIMEOUT_MS, createVoiceShelf, toBase64, type ReadyVoice, type VoiceAnswer, type VoiceShape } from './chatVoice';
import { backToRead, firstNew } from './chatUnread';
import { hasPlayerToken } from './playerSession';
import { presenceStore } from './presenceStore';
import { CHAT_FORWARD_MAX, IMAGE_LABEL, VOICE_LABEL, ayahLabel, pageLabel, readAyahRef, readPageRef, type AyahRef } from '../../api/_lib/chatContent';

export const THREAD_POLL_MS = 10_000;
export const LIST_POLL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
export const CHAT_BODY_MAX = 1000;
/** Messages in one request of deleting (CHAT_DELETE_MAX of the server). */
export const CHAT_DELETE_MAX = 100;
/** Deleting for both: only this long after sending (CHAT_DELETE_FOR_ALL_MS of the server). */
export const CHAT_DELETE_FOR_ALL_MS = 60 * 60 * 1000;
/** After this one deleted for both cannot be reported: that hour, and the 72 the server keeps its text. */
export const CHAT_DELETED_REPORT_MS = CHAT_DELETE_FOR_ALL_MS + 72 * 60 * 60 * 1000;

export interface ChatPlayer {
  id: number;
  name: string;
  username?: string | null;
  uniquePlayerId?: string | null;
  avatarId?: string | null;
}
/** delivered: on my own messages. false stays one tick, wherever the pointers of the conversation are. */
export interface ChatMessage { seq: number; mine: boolean; body: string; createdAt: string; delivered?: boolean;
  /** For both, by its sender: the text is gone. */
  deleted?: boolean;
  /** 1 to 6 (components/chat/reactions.tsx): mine, and the friend's. */
  reaction?: number;
  otherReaction?: number;
  replyTo?: ChatQuote;
  /** A verse. `body` says the same in words. */
  ayah?: AyahRef;
  /** A page of the Mushaf. */
  page?: number;
  forwarded?: boolean;
  /** A challenge card: its number (roomCards.ts). `body` says it in words. */
  card?: string;
  /** An image: its size only. Its bytes are asked for by the number of the message. src: sent from here a moment ago. */
  image?: ImageSize & { src?: string };
  /** There was an image, and the administration deleted it. `body` says so. */
  imageRemoved?: true;
  /** A voice message: its length and its bars. Its bytes are asked for by the number of the message, when it is played. */
  voice?: VoiceShape;
  /** There was one, and the administration deleted it. `body` says so. */
  voiceRemoved?: true;
}
/** The answered message as it is now. missing: deleted, or not mine to see. */
export interface ChatQuote { seq: number; mine: boolean; body: string; missing?: boolean; /** In a group. */ senderId?: number }
export interface ChatConversation {
  conversationId: number;
  player: ChatPlayer;
  lastMessage: ChatMessage;
  unread: number;
  otherDeliveredSeq: number;
  /** null: "read" is hidden by one of the two. */
  otherReadSeq: number | null;
  /** Muted until then: no notifications, the count stays. */
  mutedUntil?: string | null;
  pinned?: boolean;
  /** The secret name of its Realtime channel. Not there for one I blocked. */
  channel?: string;
}
export type MuteFor = '8h' | 'week' | 'always' | 'off';
export const isMuted = (c?: Pick<ChatConversation, 'mutedUntil'>, now = Date.now()): boolean => Boolean(c?.mutedUntil) && Date.parse(c!.mutedUntil!) > now;
/** waiting: no connection, sent by itself when it is back. failed: waits for the player. */
export interface OutgoingMessage { clientId: string; body: string; createdAt: string; state: 'sending' | 'waiting' | 'failed'; error?: string; replyTo?: ChatQuote; ayah?: AyahRef; page?: number;
  /** An image, with its small one to show. It is not kept when the app closes: it is chosen again. */
  image?: ImageSize & { src: string };
  /** A recording. It goes with the app too: it is recorded again. */
  voice?: VoiceShape }
/** One friend or group a message is forwarded to. The number stays the same when it is tried again. */
export type ForwardTarget = { friendId: number; clientId: string } | { groupId: number; clientId: string };
/** One number for both kinds: a group is below zero. */
export const targetKey = (t: { friendId: number } | { groupId: number }): number => ('groupId' in t ? -t.groupId : t.friendId);
/** failed: what to tell the player about each target it did not reach (by targetKey). warned: the word filter spoke. */
export interface Forwarded { failed: Map<number, string>; warned: boolean }
export const noneForwarded = (to: ForwardTarget[], error: string): Forwarded => ({ failed: new Map(to.map((t) => [targetKey(t), error])), warned: false });
export function readForwarded(to: ForwardTarget[], results: any[]): Forwarded {
  const found = new Map(results.filter((r) => r?.ok).map((r) => [targetKey(r), r]));
  const refused = new Map(results.filter((r) => r && !r.ok).map((r) => [targetKey(r), r]));
  return {
    failed: new Map(to.map(targetKey).filter((key) => !found.has(key)).map((key) => [key, chatErrorText(0, refused.get(key) ?? { error: CHAT_TEXT.failed })])),
    warned: [...found.values()].some((r) => r.warning),
  };
}
/** From the device, when the app opens again: shown as not sent, never sent by itself later. */
export const keptMessages = (items: unknown): OutgoingMessage[] =>
  (Array.isArray(items) ? items : []).filter((m) => typeof m?.body === 'string' && typeof m?.clientId === 'string').map((m) => {
    const ayah = readAyahRef(m.ayah);
    const page = readPageRef(m.page);
    return {
      clientId: m.clientId, body: m.body, createdAt: String(m.createdAt), state: 'failed' as const, error: CHAT_TEXT.notSent,
      ...(Number(m.replyTo?.seq) > 0 ? { replyTo: { seq: Number(m.replyTo.seq), mine: m.replyTo.mine === true, body: String(m.replyTo.body ?? ''), ...(Number(m.replyTo.senderId) > 0 ? { senderId: Number(m.replyTo.senderId) } : {}) } } : {}),
      ...(ayah ? { ayah } : {}), ...(page ? { page } : {}),
    };
  });
export interface ChatThreadState {
  player: ChatPlayer;
  conversationId: number | null;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  messages: ChatMessage[];
  hasMore: boolean;
  loadingOlder: boolean;
  myReadSeq: number;
  otherDeliveredSeq: number;
  otherReadSeq: number | null;
  /** false: not friends any more (or a block from the profile, which ends it). The conversation can only be read. */
  canSend: boolean;
  /** The last message sent holds a word of the filter: a gentle note, until closed or a clean message. */
  warned: boolean;
  /** The first message not read when it was opened, for the line above it. 0: none. null: not known yet. */
  newFrom: number | null;
  /** What was read when it opened: older new messages move newFrom up as they load. */
  readAtOpen?: number;
  /** The secret name of its Realtime channel. null: none with this friend now. */
  channel: string | null;
  /** The friend receives no images from this player. */
  imagesOff?: boolean;
  /** Nor voice messages. */
  voiceOff?: boolean;
  /** The server's word on "typing", both ways. Not there: the app decides, as before SQL 60. */
  typing?: boolean;
}
/** What is open over the conversation. */
/** Over the open conversation, or in place of the list (`new`, `add`, `requests`). */
/** From `new-group` on they are of the groups (groupStore.ts): nothing opens them while the groups are hidden. */
export type ChatPanel = 'profile' | 'search' | 'new' | 'add' | 'requests' | 'new-group' | 'group-join' | 'settings' | 'group-info' | 'group-invite'
  | 'group-edit' | 'group-settings' | 'group-link' | 'group-requests' | 'group-banned' | 'blocked' | 'group-past' | null;
/** Where back goes from a panel: five were opened from the information of the group, two from the settings of the chat, and a new group from the new conversation. */
export const panelBefore = (panel: ChatPanel): ChatPanel =>
  (panel === 'new-group' ? 'new' : ['blocked', 'group-past'].includes(panel ?? '') ? 'settings' : ['group-edit', 'group-settings', 'group-link', 'group-requests', 'group-banned'].includes(panel ?? '') ? 'group-info' : null);
/** The colours of a conversation. Only for the player who chose them, on this device. */
export type ChatTheme = 'mint' | 'sand';

export interface ChatState {
  /** The switch. Nothing is asked while it is false. */
  on: boolean;
  visible: boolean;
  online: boolean;
  listStatus: 'loading' | 'ready' | 'error';
  listError?: string;
  conversations: ChatConversation[];
  /** The friends this player blocked in the chat only. */
  blockedIds: number[];
  threads: Record<number, ChatThreadState>;
  outbox: Record<number, OutgoingMessage[]>;
  isOpen: boolean;
  /** The friend whose conversation is open, or null for the list alone. */
  openFriendId: number | null;
  panel: ChatPanel;
  /** A message chosen from the search in all the conversations: its conversation goes to it once it is loaded. */
  target: { friendId: number; seq: number } | null;
  /** The server has replies, reactions, muting and pinning (SQL 40). */
  extras: boolean;
  /** The images are shown (system_settings rows 12 and 16). false: nothing of them is on the screen, and nothing is asked. */
  images: boolean;
  /** The friends this player receives no images from. */
  imagesOffIds: number[];
  /** The voice messages are shown (rows 12 and 17), and the friends this player receives none from. */
  voice: boolean;
  voiceOffIds: number[];
  /** Chosen since the app was opened. The rest are read from the device. */
  themes: Record<number, ChatTheme>;
  /** What the server said of this player (SQL 55). required: asked once before the chat, the groups and the images. denied: answered "no". withdrawn: stopped by an admin. */
  age: 'ok' | 'required' | 'denied' | 'withdrawn';
  /** The question is on the screen (AgeGate.tsx). */
  ageAsk: boolean;
}
/** The chat is open to this player: the friends and their requests are inside it. */
export const chatOpen = (s: Pick<ChatState, 'visible' | 'age'>): boolean => s.visible && s.age === 'ok';
/** Answered "no", or withdrawn: no way into the chat is shown. */
export const chatClosed = (s: Pick<ChatState, 'age'>): boolean => s.age === 'denied' || s.age === 'withdrawn';
/** Its button, in the place of the friends button: open to the player, or waiting for the answer about the age. Never both buttons. */
export const chatOffered = (s: Pick<ChatState, 'visible' | 'age'>): boolean => s.visible && !chatClosed(s);

/** The chat was shown here last time: the next start shows its button at once, not the friends button first. The server still decides. */
const SHOWN_KEY = 'matin_chat_shown';

const EMPTY: ChatState = {
  on: false, visible: false, online: true, listStatus: 'loading', conversations: [], blockedIds: [], threads: {}, outbox: {}, isOpen: false, openFriendId: null,
  panel: null, target: null, extras: false, images: false, imagesOffIds: [], voice: false, voiceOffIds: [], themes: {}, age: 'ok', ageAsk: false,
};

export const CHAT_TEXT = {
  noConnection: 'تعذر الاتصال، تحقق من الإنترنت وحاول مرة أخرى',
  notSent: 'لم تُرسل الرسالة',
  sessionEnded: 'انتهت جلستك، سجّل الدخول من جديد',
  tooMany: 'أرسلت رسائل كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  notAllowed: 'لا يمكن إرسال الرسالة إلى هذا اللاعب',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;

export type FoundMessage = ChatMessage & { conversationId: number; player: ChatPlayer };
export interface SearchAnswer<T> { results: T[]; partial: boolean; error?: string }

interface Answer { ok: boolean; status: number; code?: string; error: string; body: any }

/** What to tell the player: the server's own words, or ours when it sent none. */
export function chatErrorText(status: number, body: any): string {
  if (typeof body?.error === 'string' && /[\u0600-\u06ff]/.test(body.error)) return body.error;
  if (status === 0) return CHAT_TEXT.noConnection;
  if (status === 401) return CHAT_TEXT.sessionEnded;
  if (status === 403) return CHAT_TEXT.notAllowed;
  if (status === 429) return CHAT_TEXT.tooMany;
  return CHAT_TEXT.failed;
}

export type MessageStatus = 'sent' | 'delivered' | 'read';
export function messageStatus(seq: number, deliveredSeq: number, readSeq: number | null, delivered?: boolean): MessageStatus {
  if (delivered === false) return 'sent';
  if (readSeq !== null && seq <= readSeq) return 'read';
  return seq <= deliveredSeq ? 'delivered' : 'sent';
}

/**
 * The newest page put over what is already loaded. From its first message on, the page is the truth
 * (a message deleted on another device goes away). Older loaded messages stay, unless there may be a
 * gap between them and the page: then the page starts again.
 */
export function mergeNewestPage<T extends { seq: number }>(
  loaded: T[], hadMore: boolean, page: T[], pageHasMore: boolean
): { messages: T[]; hasMore: boolean } {
  const newest = loaded.at(-1)?.seq ?? 0;
  if (!pageHasMore || page.length === 0 || newest < page[0].seq) return { messages: page, hasMore: pageHasMore };
  const older = loaded.filter((m) => m.seq < page[0].seq);
  return { messages: [...older, ...page], hasMore: older.length > 0 ? hadMore : pageHasMore };
}

/**
 * While a message of mine is on its way, the page may already hold it, and it would be shown twice: my messages
 * after the last one known here wait. What the other wrote is shown at once.
 */
export function withoutOnTheWay<T extends { seq: number; mine?: boolean }>(loaded: T[], page: T[]): T[] {
  const lastMine = loaded.reduce((last, m) => (m.mine ? Math.max(last, m.seq) : last), 0);
  return page.filter((m) => !m.mine || m.seq <= lastMine);
}

/** Pinned first, then the newest. */
export const inOrder = (list: ChatConversation[]): ChatConversation[] => [...list].sort((a, b) =>
  Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.lastMessage.createdAt) - Date.parse(a.lastMessage.createdAt));

/** The quick channels to join: the open conversation, and the first ones of the list. The rest wait for the minute. */
const LIVE_IN_LIST = 10;
export function liveChannels(state: ChatState): string[] {
  if (!state.visible) return [];
  const open = state.isOpen && state.openFriendId && !state.blockedIds.includes(state.openFriendId) ? state.threads[state.openFriendId]?.channel : null;
  return [...new Set([open, ...state.conversations.slice(0, LIVE_IN_LIST).filter((c) => !state.blockedIds.includes(c.player.id)).map((c) => c.channel)])]
    .filter((name): name is string => Boolean(name)).sort();
}

export function unreadTotal(state: ChatState): number {
  return state.visible ? state.conversations.reduce((sum, c) => sum + c.unread, 0) : 0;
}

export function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // An older WebView
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export interface ChatDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  hasToken: () => boolean;
  /** The app is in front of the player. */
  isActive: () => boolean;
  isOnline: () => boolean;
  /** The states of the friends, that come with the list (presenceStore.ts). */
  heardPresence?: (presence: unknown) => void;
}

/** What travels with the list of the chats (groupStore.ts): more to ask in the same request, and who hears the answer. */
/** waiting: a group or a link was pressed, and waits for the list. forget: not any more. */
export interface ListRider { ask: () => Record<string, string>; heard: (body: any) => void; waiting?: () => boolean; forget?: () => void }

export const browser: ChatDeps = {
  fetch: (url, init) => window.fetch(url, init),
  storage: () => { try { return window.localStorage; } catch { return null; } },
  hasToken: () => hasPlayerToken(),
  isActive: () => document.visibilityState !== 'hidden',
  isOnline: () => navigator.onLine !== false,
  heardPresence: (presence) => presenceStore.heard(presence),
};

export function createChatStore(deps: ChatDeps = browser) {
  let state: ChatState = EMPTY;
  let playerId: string | null = null;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let listedAt = 0;
  /** Grows with every change made here: an answer asked for before the change is out of date. */
  let epoch = 0;
  let listing: Promise<boolean> | null = null;
  let rider: ListRider | null = null;
  const refreshing = new Map<number, Promise<void>>();
  const pumping = new Map<number, Promise<void>>();
  const olderWork = new Map<number, Promise<void>>();
  /** The conversation the server knows as open here: it sends no notifications of it. */
  let shownOpen: number | null = null;
  /** The channels that are joined now. */
  const live = new Set<string>();
  /** What an address asked for, opened when the list is here: a friend by id or by fixed code (MT-...), 'list', or a screen. */
  let wanted: number | string | null = null;
  /** What the player was opening when asked for their age: opened after the answer. */
  let afterAge: (() => void) | null = null;
  /** Grows with a confirmation: a refusal asked for before it is out of date. */
  let ageTurn = 0;
  /** conversationId -> the last message reported as read. */
  const reported = new Map<number, number>();
  /** clientId -> the image waiting to be sent. */
  const pictures = new Map<string, ReadyImage>();
  /** The images that were shown or sent, by "conversation:message". */
  /** The same for the recordings. */
  const recordings = new Map<string, Blob>();
  const voices = createVoiceShelf({ fetch: (url, init) => deps.fetch(url, init), errorText: chatErrorText, heard: (code) => heardCode(code) });
  const shelf = createImageShelf({ fetch: (url, init) => deps.fetch(url, init), errorText: chatErrorText, heard: (code) => heardCode(code) });

  const set = (patch: Partial<ChatState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const setThread = (friendId: number, patch: Partial<ChatThreadState>) => {
    const thread = state.threads[friendId];
    if (thread) set({ threads: { ...state.threads, [friendId]: { ...thread, ...patch } } });
  };

  // --- kept on the device -------------------------------------------------
  const outboxKey = () => `matin_chat_outbox_${playerId}`;
  const draftKey = (friendId: number) => `matin_chat_draft_${playerId}_${friendId}`;
  const themeKey = (friendId: number) => `matin_chat_theme_${playerId}_${friendId}`;
  const keep = (key: string, value: string) => {
    try {
      if (value) deps.storage()?.setItem(key, value);
      else deps.storage()?.removeItem(key);
    } catch { /* full or refused: only the copy on the device is lost */ }
  };
  const kept = (key: string): string => { try { return deps.storage()?.getItem(key) ?? ''; } catch { return ''; } };

  const setOutbox = (friendId: number, items: OutgoingMessage[]) => {
    const outbox = { ...state.outbox, [friendId]: items };
    if (items.length === 0) delete outbox[friendId];
    set({ outbox });
    if (pictures.size || recordings.size) {
      const waiting = new Set(Object.values(outbox).flat().map((m) => m.clientId));
      for (const id of [...pictures.keys()]) if (!waiting.has(id)) pictures.delete(id);
      for (const id of [...recordings.keys()]) if (!waiting.has(id)) recordings.delete(id);
    }
    const texts = Object.entries(outbox).map(([id, list]) => [id, list.filter((m) => !m.image && !m.voice)] as const).filter(([, list]) => list.length);
    keep(outboxKey(), texts.length ? JSON.stringify(Object.fromEntries(texts)) : '');
  };
  const patchOutgoing = (friendId: number, clientId: string, patch: Partial<OutgoingMessage>) =>
    setOutbox(friendId, (state.outbox[friendId] ?? []).map((m) => (m.clientId === clientId ? { ...m, ...patch } : m)));

  /** What the app was closed on: shown as not sent, never sent by itself later. */
  function keptOutbox(): Record<number, OutgoingMessage[]> {
    try {
      const saved = JSON.parse(kept(outboxKey()) || '{}');
      const out: Record<number, OutgoingMessage[]> = {};
      for (const [friendId, items] of Object.entries<any>(saved)) {
        const good = keptMessages(items);
        if (good.length) out[Number(friendId)] = good;
      }
      return out;
    } catch { return {}; }
  }

  // --- the server ---------------------------------------------------------
  function turnOff() {
    clearTimeout(timer);
    wanted = null;
    shownOpen = null;
    epoch += 1;
    keep(SHOWN_KEY, '');
    afterAge = null;
    set({ on: false, visible: false, isOpen: false, openFriendId: null, panel: null, conversations: [], threads: {}, images: false, voice: false, age: 'ok', ageAsk: false });
  }
  /** The server refused for the age: nothing of the chat stays on the screen. Asked now only if the player was opening it. */
  function heardAge(age: 'required' | 'denied' | 'withdrawn') {
    const opening = state.isOpen || state.ageAsk || wanted !== null || rider?.waiting?.() === true;
    // Pressed before the server had answered: opened after the confirmation
    if (state.isOpen) { const player = state.openFriendId === null ? undefined : state.threads[state.openFriendId]?.player; afterAge = player ? () => openThread(player) : openList; }
    clearTimeout(timer);
    shownOpen = null;
    // Closed: the next start does not show the button before the server answers
    keep(SHOWN_KEY, age === 'required' ? '1' : '');
    set({ visible: true, age, ageAsk: opening, isOpen: false, openFriendId: null, panel: null, target: null, conversations: [], threads: {}, listStatus: 'loading', images: false, voice: false });
  }
  /** Whatever opens the chat asks first. True: it does not open now. */
  function heldForAge(open: (() => void) | null): boolean {
    if (state.age === 'ok') return false;
    afterAge = open;
    set({ ageAsk: true });
    return true;
  }
  const ageKnown = (code?: string) => code === 'AGE_WITHDRAWN' || code === 'AGE_DENIED';
  /** "Yes". null, or what to tell the player. */
  async function confirmAge(): Promise<string | null> {
    const asker = playerId;
    const answer = await ask('chat-age-confirm', { confirm: true });
    if (asker !== playerId) return null;
    if (!answer.ok) return ageKnown(answer.code) ? null : answer.error;
    const open = afterAge;
    afterAge = null;
    ageTurn += 1;
    listing = null;
    set({ age: 'ok', ageAsk: false, listStatus: 'loading' });
    open?.();
    void refreshList().then(schedule);
    return null;
  }
  /** "No": kept by the server, and the chat is closed for the account. The window then says so. null, or what to tell the player. */
  async function denyAge(): Promise<string | null> {
    const asker = playerId;
    const answer = await ask('chat-age-deny', { deny: true });
    if (asker !== playerId) return null;
    if (!answer.ok) return ageKnown(answer.code) ? null : answer.error;
    ageTurn += 1;
    afterAge = null;
    wanted = null;
    rider?.forget?.();
    // "Yes" was said before, on another device: it stays, and nothing opens
    if (answer.body?.confirmed) { listing = null; set({ age: 'ok', ageAsk: false, listStatus: 'loading' }); void refreshList().then(schedule); return null; }
    keep(SHOWN_KEY, '');
    set({ age: 'denied' });
    return null;
  }
  /** Closed without an answer: back to where the player was, nothing is kept, and nothing opens by itself later. */
  function leaveAge() {
    afterAge = null;
    wanted = null;
    rider?.forget?.();
    set({ ageAsk: false });
  }
  /** The switch, each time the app reads its settings. */
  function allow(on: boolean) {
    if (!on) { if (state.on) turnOff(); else { wanted = null; keep(SHOWN_KEY, ''); } return; }
    if (state.on) return;
    set({ on: true });
    void poll();
  }

  /** A switch was turned off meanwhile. */
  function heardCode(code: unknown) {
    if (code === 'CHAT_HIDDEN') turnOff();
    if (code === 'CHAT_IMAGES_HIDDEN' && state.images) set({ images: false });
    if (code === 'CHAT_VOICE_HIDDEN' && state.voice) set({ voice: false });
    if (code === 'AGE_REQUIRED') heardAge('required');
    if (code === 'AGE_DENIED') heardAge('denied');
    if (code === 'AGE_WITHDRAWN') heardAge('withdrawn');
  }

  async function ask(action: string, input: Record<string, any> = {}, method: 'GET' | 'POST' = 'POST', keepalive = false, timeout = REQUEST_TIMEOUT_MS): Promise<Answer> {
    if (!state.on) return { ok: false, status: 0, error: CHAT_TEXT.failed, body: null };
    const asker = playerId;
    const turn = ageTurn;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), timeout);
    try {
      const res = method === 'GET'
        ? await deps.fetch(`/api/friends?${new URLSearchParams({ action, ...input })}`, { signal: stop.signal })
        : await deps.fetch('/api/friends', {
          method, keepalive, signal: stop.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }),
        });
      const body = await res.json().catch(() => null);
      const code = body?.code;
      if (asker === playerId && turn === ageTurn) heardCode(code);
      // An answer without a body we know (a proxy page, for example) is a failure too
      const ok = res.ok && body !== null;
      return { ok, status: res.status, code, error: ok ? '' : chatErrorText(res.status, body), body };
    } catch {
      return { ok: false, status: 0, error: CHAT_TEXT.noConnection, body: null };
    } finally {
      clearTimeout(limit);
    }
  }

  /** Asks again when something changed here meanwhile: the answer would undo it on the screen. */
  async function fresh(request: () => Promise<Answer>): Promise<Answer | null> {
    const asker = playerId;
    for (let i = 0; i < 3; i++) {
      const before = epoch;
      const answer = await request();
      if (asker !== playerId) return null;
      if (before === epoch) return answer;
    }
    return null;
  }

  /** The requests of the challenge cards (roomCards.ts). One that was sent is a message: the lists are read again. */
  async function askCard(action: 'card-send' | 'card-press' | 'card-state', input: Record<string, any>, method: 'GET' | 'POST' = 'POST'): Promise<Answer> {
    const answer = await ask(action, input, method);
    if (action === 'card-send' && answer.ok) { epoch += 1; void refreshList(); }
    return answer;
  }

  /** True when the server answered with the list. */
  function refreshList(): Promise<boolean> {
    listing ??= (async () => {
      const answer = await fresh(() => ask('chat-list', rider?.ask() ?? {}, 'GET'));
      if (!answer) return false;
      if (!answer.ok) {
        if (chatOpen(state)) set(state.listStatus === 'ready' ? {} : { listStatus: 'error', listError: answer.error });
        return false;
      }
      listedAt = Date.now();
      keep(SHOWN_KEY, '1');
      const conversations: ChatConversation[] = answer.body.conversations || [];
      const threads = { ...state.threads };
      for (const c of conversations) {
        const thread = threads[c.player.id];
        if (thread) threads[c.player.id] = { ...thread, conversationId: c.conversationId, player: c.player };
      }
      set({
        visible: true, age: 'ok', ageAsk: false, listStatus: 'ready', listError: undefined, threads, blockedIds: answer.body.blockedIds || [],
        extras: state.extras || answer.body.extras === true, images: answer.body.images === true, imagesOffIds: answer.body.imagesOffIds || [],
        voice: answer.body.voice === true, voiceOffIds: answer.body.voiceOffIds || [],
        conversations: inOrder(conversations.map((c) => ((reported.get(c.conversationId) ?? 0) >= c.lastMessage.seq ? { ...c, unread: 0 } : c))),
      });
      rider?.heard(answer.body);
      deps.heardPresence?.(answer.body.presence);
      const asked = wanted;
      wanted = null;
      if (asked !== null) openAsked(asked, conversations);
      return true;
    })().finally(() => { listing = null; });
    return listing;
  }

  /** The list follows what the open conversation already knows, without waiting for its next minute. */
  function putInList(friendId: number) {
    const thread = state.threads[friendId];
    const last = thread?.messages.at(-1);
    if (!thread?.conversationId || !last) return;
    const old = state.conversations.find((c) => c.conversationId === thread.conversationId);
    if (old && old.lastMessage.seq >= last.seq && old.lastMessage.deleted === last.deleted && old.otherReadSeq === thread.otherReadSeq && old.otherDeliveredSeq === thread.otherDeliveredSeq) return;
    const readUpTo = Math.max(thread.myReadSeq, reported.get(thread.conversationId) ?? 0);
    const item: ChatConversation = {
      conversationId: thread.conversationId, player: thread.player, lastMessage: last,
      unread: thread.messages.filter((m) => !m.mine && m.seq > readUpTo).length,
      otherDeliveredSeq: thread.otherDeliveredSeq, otherReadSeq: thread.otherReadSeq,
      mutedUntil: old?.mutedUntil, pinned: old?.pinned, channel: old?.channel ?? thread.channel ?? undefined,
    };
    set({ conversations: inOrder([item, ...state.conversations.filter((c) => c !== old)]) });
  }

  function refreshThread(friendId: number): Promise<void> {
    const running = refreshing.get(friendId);
    if (running) return running;
    const work = (async () => {
      // A conversation not known yet: the list says whether there is one
      if (!state.threads[friendId]?.conversationId) {
        const listed = await refreshList();
        const thread = state.threads[friendId];
        if (!thread) return;
        if (!thread.conversationId) {
          if (listed || thread.status === 'ready') setThread(friendId, { status: 'ready', error: undefined });
          else setThread(friendId, { status: 'error', error: CHAT_TEXT.noConnection });
          return;
        }
      }
      const conversationId = state.threads[friendId].conversationId!;
      const answer = await fresh(() => {
        const inFront = state.isOpen && state.openFriendId === friendId && deps.isActive();
        if (inFront && state.extras) shownOpen = conversationId;
        const newest = ask('chat-messages', { conversationId: String(conversationId), ...(inFront ? { open: '1' } : {}) }, 'GET');
        // Just opened: back to the first new message
        return state.openFriendId !== friendId || state.threads[friendId]?.newFrom !== null ? newest : newest.then((page) => backToRead(page, state.threads[friendId]?.messages ?? [],
          (before, until) => ask('chat-messages', { conversationId: String(conversationId), before: String(before), until: String(until) }, 'GET')));
      });
      const thread = state.threads[friendId];
      if (!answer || !thread) return;
      const sending = pumping.has(friendId);
      // The first page is not cut: it comes when the message was sent
      if (sending && (thread.status !== 'ready' || !answer.ok)) return;
      if (!answer.ok) {
        if (answer.status === 404) setThread(friendId, { conversationId: null, status: 'ready', messages: [], hasMore: false });
        else if (thread.status !== 'ready') setThread(friendId, { status: 'error', error: answer.error });
        return;
      }
      const page = answer.body;
      const messages: ChatMessage[] = sending ? withoutOnTheWay(thread.messages, page.messages) : page.messages;
      if (sending && !messages.length) return;
      const merged = mergeNewestPage(thread.messages, thread.hasMore, messages, page.hasMore);
      setThread(friendId, {
        ...merged,
        status: 'ready', error: undefined, myReadSeq: page.myReadSeq,
        otherDeliveredSeq: page.otherDeliveredSeq, otherReadSeq: page.otherReadSeq, canSend: page.canSend !== false,
        channel: page.channel || null, imagesOff: page.imagesOff === true, voiceOff: page.voiceOff === true, typing: page.typing,
        ...(thread.newFrom === null ? { newFrom: firstNew(merged.messages, page.myReadSeq), readAtOpen: page.myReadSeq } : {}),
      });
      if (page.extras && !state.extras) set({ extras: true });
      putInList(friendId);
    })().finally(() => { refreshing.delete(friendId); });
    refreshing.set(friendId, work);
    return work;
  }

  // --- polling ------------------------------------------------------------
  /** Closed, or the app went to the background: notifications from now on. */
  function tellLeft() {
    const friendId = state.isOpen && deps.isActive() ? state.openFriendId : null;
    if (!shownOpen || (friendId && state.threads[friendId]?.conversationId === shownOpen)) return;
    const conversationId = shownOpen;
    shownOpen = null;
    // keepalive: goes out even when the app is being closed
    void ask('chat-prefs', { conversationId, open: false }, 'POST', true);
  }
  function schedule() {
    clearTimeout(timer);
    if (playerId) tellLeft();
    // Refused for the age: asked again when the app comes back to the front, not every minute
    if (!playerId || !state.on || state.age !== 'ok' || !deps.isActive()) return;
    const wait = !deps.hasToken() ? LIST_POLL_MS : state.isOpen && state.openFriendId && !live.has(state.threads[state.openFriendId]?.channel ?? '') ? THREAD_POLL_MS : LIST_POLL_MS;
    timer = setTimeout(() => void poll(), wait);
  }
  async function poll(): Promise<void> {
    clearTimeout(timer);
    if (playerId) tellLeft();
    if (!playerId || !state.on || !deps.isActive()) return;
    if (deps.hasToken()) {
      const friendId = state.isOpen ? state.openFriendId : null;
      if (friendId) await refreshThread(friendId);
      if (!friendId || Date.now() - listedAt >= LIST_POLL_MS) await refreshList();
    }
    schedule();
  }

  // --- sending ------------------------------------------------------------
  /** The server's answer about one message of mine. */
  function putSent(friendId: number, { message, conversationId, warning }: { message: ChatMessage; conversationId: number; warning?: string }) {
    const thread = state.threads[friendId];
    if (!thread) return;
    setThread(friendId, {
      conversationId, status: 'ready', error: undefined, warned: Boolean(warning),
      messages: [...thread.messages.filter((m) => m.seq !== message.seq), message].sort((a, b) => a.seq - b.seq),
    });
  }
  /** One message at a time to each friend, so they arrive in the order they were written. */
  function pump(friendId: number): Promise<void> {
    const running = pumping.get(friendId);
    if (running) return running;
    const work = (async () => {
      const asker = playerId;
      for (;;) {
        const next = state.outbox[friendId]?.find((m) => m.state === 'sending');
        if (!next) return;
        const picture = next.image ? pictures.get(next.clientId) : undefined;
        const recording = next.voice ? recordings.get(next.clientId) : undefined;
        const answer = next.voice ? await sendRecording(friendId, next, recording) : next.image ? await sendPicture(friendId, next, picture) : await ask('chat-send', { friendId, clientId: next.clientId, ...(next.ayah ? { ayah: next.ayah } : next.page ? { page: next.page } : { body: next.body }), ...(next.replyTo ? { replyTo: next.replyTo.seq } : {}) });
        if (asker !== playerId) return;
        if (!answer.ok) {
          const waits = answer.status === 0 && !deps.isOnline();
          patchOutgoing(friendId, next.clientId, waits ? { state: 'waiting', error: undefined } : { state: 'failed', error: answer.error });
          // Blocked on another device: the list brings the bar
          if (answer.code === 'CHAT_BLOCKED_BY_ME') void refreshList();
          if (answer.code === 'IMAGES_OFF') setThread(friendId, { imagesOff: true });
          if (answer.code === 'VOICE_OFF') setThread(friendId, { voiceOff: true });
          continue;
        }
        epoch += 1;
        if (picture) shelf.putSent(`${answer.body.conversationId}:${answer.body.message?.seq}`, picture);
        if (recording) voices.put(`${answer.body.conversationId}:${answer.body.message?.seq}`, recording);
        const { message } = answer.body;
        // It does not leave the screen for a moment while the message takes its number
        putSent(friendId, next.image && message?.image ? { ...answer.body, message: { ...message, image: next.image } } : answer.body);
        setOutbox(friendId, (state.outbox[friendId] ?? []).filter((m) => m.clientId !== next.clientId));
        putInList(friendId);
      }
    })().finally(() => {
      pumping.delete(friendId);
      if (state.threads[friendId]?.conversationId) void refreshThread(friendId);
    });
    pumping.set(friendId, work);
    return work;
  }

  const sendPicture = (friendId: number, { clientId, replyTo }: OutgoingMessage, picture?: ReadyImage): Promise<Answer> => (picture
    ? ask('chat-image-send', { friendId, clientId, image: picture.image, thumb: picture.thumb, ...(replyTo ? { replyTo: replyTo.seq } : {}) }, 'POST', false, IMAGE_TIMEOUT_MS)
    : Promise.resolve({ ok: false, status: 400, error: IMAGE_TEXT.chooseAgain, body: null }));

  const sendRecording = async (friendId: number, { clientId, replyTo, voice }: OutgoingMessage, recording?: Blob): Promise<Answer> => (recording
    ? ask('chat-voice-send', { friendId, clientId, voice: await toBase64(recording), bars: voice!.bars, ...(replyTo ? { replyTo: replyTo.seq } : {}) }, 'POST', false, VOICE_TIMEOUT_MS)
    : { ok: false, status: 400, error: VOICE_TEXT.again, body: null });

  function send(friendId: number, text: string, replyTo?: ChatQuote): Promise<void> {
    const body = text.trim();
    if (!body || [...body].length > CHAT_BODY_MAX) return Promise.resolve();
    setDraft(friendId, '');
    return enqueue(friendId, { body }, replyTo);
  }
  /** The two numbers only: each device shows the words from its own Mushaf. What is being written stays. */
  function sendAyah(friendId: number, value: AyahRef, replyTo?: ChatQuote): Promise<void> {
    const ayah = readAyahRef(value);
    return ayah ? enqueue(friendId, { body: ayahLabel(ayah), ayah }, replyTo) : Promise.resolve();
  }
  function sendPage(friendId: number, value: number, replyTo?: ChatQuote): Promise<void> {
    const page = readPageRef(value);
    return page ? enqueue(friendId, { body: pageLabel(page), page }, replyTo) : Promise.resolve();
  }
  /** Shown at once, from this device. */
  function sendImage(friendId: number, picture: ReadyImage, replyTo?: ChatQuote): Promise<void> {
    if (!state.images) return Promise.resolve();
    const clientId = newClientId();
    pictures.set(clientId, picture);
    return enqueue(friendId, { body: IMAGE_LABEL, image: { width: picture.width, height: picture.height, src: jpegUrl(picture.thumb) } }, replyTo, clientId);
  }
  function sendVoice(friendId: number, { blob, kind, ms, bars }: ReadyVoice, replyTo?: ChatQuote): Promise<void> {
    if (!state.voice) return Promise.resolve();
    const clientId = newClientId();
    recordings.set(clientId, blob);
    return enqueue(friendId, { body: VOICE_LABEL, voice: { kind, ms, bars } }, replyTo, clientId);
  }
  function enqueue(friendId: number, content: Pick<OutgoingMessage, 'body' | 'ayah' | 'page' | 'image' | 'voice'>, replyTo?: ChatQuote, clientId = newClientId()): Promise<void> {
    const item: OutgoingMessage = {
      clientId, ...content, createdAt: new Date().toISOString(), state: deps.isOnline() ? 'sending' : 'waiting',
      ...(replyTo ? { replyTo } : {}),
    };
    setOutbox(friendId, [...(state.outbox[friendId] ?? []), item]);
    return pump(friendId);
  }
  /**
   * A copy of a message of this conversation, to other friends and to groups. The server reads the message itself.
   */
  async function forward(friendId: number, seq: number, to: ForwardTarget[]): Promise<Forwarded> {
    const all = (error: string) => noneForwarded(to, error);
    const conversationId = state.threads[friendId]?.conversationId;
    if (!conversationId || to.length === 0 || to.length > CHAT_FORWARD_MAX) return all(CHAT_TEXT.failed);
    const asker = playerId;
    const answer = await ask('chat-forward', { conversationId, seq, to });
    if (!answer.ok || asker !== playerId) return all(answer.error || CHAT_TEXT.failed);
    epoch += 1;
    const results: any[] = Array.isArray(answer.body.results) ? answer.body.results : [];
    // Only the open conversation is up to date: put into another one, it could follow messages not loaded yet
    const here = results.find((r) => r?.ok && r.friendId !== undefined && r.friendId === state.openFriendId);
    if (here) { putSent(here.friendId, here); putInList(here.friendId); }
    // The groups come with it
    void refreshList();
    return readForwarded(to, results);
  }
  function retry(friendId: number, clientId: string): Promise<void> {
    patchOutgoing(friendId, clientId, { state: deps.isOnline() ? 'sending' : 'waiting', error: undefined });
    return pump(friendId);
  }
  function discard(friendId: number, clientId: string) {
    setOutbox(friendId, (state.outbox[friendId] ?? []).filter((m) => m.clientId !== clientId));
  }
  function setOnline() {
    const online = deps.isOnline();
    set({ online });
    if (!online || !playerId || !state.on) return;
    for (const [id, items] of Object.entries(state.outbox)) {
      if (!items.some((m) => m.state === 'waiting')) continue;
      setOutbox(Number(id), items.map((m) => (m.state === 'waiting' ? { ...m, state: 'sending' } : m)));
      void pump(Number(id));
    }
    void poll();
  }

  const setDraft = (friendId: number, text: string) => keep(draftKey(friendId), text);
  const getDraft = (friendId: number) => kept(draftKey(friendId));
  const getTheme = (friendId: number): ChatTheme => state.themes[friendId] ?? (kept(themeKey(friendId)) === 'sand' ? 'sand' : 'mint');
  const setTheme = (friendId: number, theme: ChatTheme) => {
    keep(themeKey(friendId), theme === 'mint' ? '' : theme);
    set({ themes: { ...state.themes, [friendId]: theme } });
  };

  // --- reading and deleting -----------------------------------------------
  function loadOlder(friendId: number, until?: number): Promise<void> {
    const running = olderWork.get(friendId);
    if (running) return running;
    const work = readOlder(friendId, until).finally(() => { olderWork.delete(friendId); });
    olderWork.set(friendId, work);
    return work;
  }
  /** Loads back to this message. False: it is not there any more. */
  async function loadUntil(friendId: number, seq: number): Promise<boolean> {
    for (;;) {
      const thread = state.threads[friendId];
      if (!thread) return false;
      if (thread.messages.some((m) => m.seq === seq)) return true;
      const first = thread.messages[0]?.seq ?? 0;
      if (first <= seq || !thread.hasMore) return false;
      await loadOlder(friendId, seq);
      if ((state.threads[friendId]?.messages[0]?.seq ?? 0) >= first) return false;
    }
  }
  async function readOlder(friendId: number, until?: number): Promise<void> {
    const thread = state.threads[friendId];
    if (!thread?.conversationId || !thread.hasMore || thread.loadingOlder || thread.messages.length === 0) return;
    const before = thread.messages[0].seq;
    setThread(friendId, { loadingOlder: true });
    const answer = await ask('chat-messages', { conversationId: String(thread.conversationId), before: String(before), ...(until ? { until: String(until) } : {}) }, 'GET');
    const now = state.threads[friendId];
    if (!now) return;
    // Only if it still joins what is loaded
    if (!answer.ok || now.messages[0]?.seq !== before) return setThread(friendId, { loadingOlder: false });
    const messages = [...answer.body.messages, ...now.messages];
    setThread(friendId, { loadingOlder: false, messages, hasMore: answer.body.hasMore, ...(now.newFrom ? { newFrom: firstNew(messages, now.readAtOpen ?? 0) } : {}) });
  }

  /** The player sees the end of the conversation. */
  async function markRead(friendId: number): Promise<void> {
    const thread = state.threads[friendId];
    const seq = Math.max(0, ...(thread?.messages ?? []).filter((m) => !m.mine).map((m) => m.seq));
    const id = thread?.conversationId;
    if (!id || !deps.isActive() || seq <= Math.max(thread.myReadSeq, reported.get(id) ?? 0)) return;
    const earlier = reported.get(id);
    reported.set(id, seq);
    set({ conversations: state.conversations.map((c) => (c.conversationId === id ? { ...c, unread: 0 } : c)) });
    const answer = await ask('chat-read', { conversationId: id, seq });
    if (answer.ok) epoch += 1;
    else if (reported.get(id) === seq) { if (earlier) reported.set(id, earlier); else reported.delete(id); }
  }

  /** Both answer null, or what to tell the player. */
  async function deleteForMe(friendId: number, seqs: number[]): Promise<string | null> {
    const conversationId = state.threads[friendId]?.conversationId;
    let error: string | null = null;
    for (let i = 0; i < seqs.length && !error; i += CHAT_DELETE_MAX) {
      const part = seqs.slice(i, i + CHAT_DELETE_MAX);
      const answer = await ask('chat-delete-for-me', { conversationId, seqs: part });
      // 404: they are already gone
      if (!answer.ok && answer.status !== 404) { error = answer.error; break; }
      epoch += 1;
      setThread(friendId, { messages: (state.threads[friendId]?.messages ?? []).filter((m) => !part.includes(m.seq)) });
    }
    void refreshList();
    return error;
  }
  const patchMessage = (friendId: number, seq: number, patch: Partial<ChatMessage>) =>
    setThread(friendId, { messages: (state.threads[friendId]?.messages ?? []).map((m) => (m.seq === seq ? { ...m, ...patch } : m)) });

  /** My message, for both. The quotes of it on the screen go with it. */
  async function deleteForAll(friendId: number, seq: number): Promise<string | null> {
    const answer = await ask('chat-delete-for-all', { conversationId: state.threads[friendId]?.conversationId, seq });
    if (!answer.ok) return answer.error;
    epoch += 1;
    erase(friendId, seq);
    putInList(friendId);
    return null;
  }
  function erase(friendId: number, seq: number) {
    setThread(friendId, {
      messages: (state.threads[friendId]?.messages ?? []).map((m) => (
        m.seq === seq ? { seq, mine: m.mine, createdAt: m.createdAt, delivered: m.delivered, body: '', deleted: true }
          : m.replyTo?.seq === seq ? { ...m, replyTo: { ...m.replyTo, body: '', missing: true } } : m)),
    });
  }

  /** Shown at once, taken back when the server refuses. 0: none. */
  async function react(friendId: number, seq: number, reaction: number): Promise<string | null> {
    const thread = state.threads[friendId];
    const old = thread?.messages.find((m) => m.seq === seq)?.reaction;
    epoch += 1;
    patchMessage(friendId, seq, { reaction: reaction || undefined });
    const answer = await ask('chat-react', { conversationId: thread?.conversationId, seq, reaction });
    epoch += 1;
    if (!answer.ok) patchMessage(friendId, seq, { reaction: old });
    return answer.ok ? null : answer.error;
  }

  async function setPrefs(friendId: number, patch: { mute?: MuteFor; pinned?: boolean }): Promise<string | null> {
    const conversationId = state.conversations.find((c) => c.player.id === friendId)?.conversationId;
    const answer = await ask('chat-prefs', { conversationId, ...patch });
    if (!answer.ok) return answer.error;
    epoch += 1;
    const known = { ...(patch.mute ? { mutedUntil: answer.body.mutedUntil } : {}), ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}) };
    set({ conversations: inOrder(state.conversations.map((c) => (c.conversationId === conversationId ? { ...c, ...known } : c))) });
    return null;
  }

  async function search(friendId: number, text: string): Promise<SearchAnswer<ChatMessage>> {
    const answer = await ask('chat-search', { conversationId: state.threads[friendId]?.conversationId, text });
    return answer.ok ? { results: answer.body.results || [], partial: answer.body.partial === true } : { results: [], partial: false, error: answer.error };
  }

  /** In all the conversations. Each result with the player of its conversation. */
  async function searchAll(text: string): Promise<SearchAnswer<FoundMessage>> {
    const answer = await ask('chat-search', { text });
    if (!answer.ok) return { results: [], partial: false, error: answer.error };
    const players = new Map(state.conversations.map((c) => [c.conversationId, c.player]));
    return {
      results: (answer.body.results || []).flatMap((m: any) => (players.has(m.conversationId) ? [{ ...m, player: players.get(m.conversationId)! }] : [])),
      partial: answer.body.partial === true,
    };
  }

  /** A channel was joined, or lost: then an open conversation is asked for every 10 seconds again. */
  function setLive(channel: string, on: boolean) {
    if (on === live.has(channel)) return;
    if (on) live.add(channel); else live.delete(channel);
    const isOpen = state.isOpen && state.openFriendId && state.threads[state.openFriendId]?.channel === channel;
    // What came between the last answer and the joining
    if (isOpen && on) void poll();
    else schedule();
  }

  /** The signal of a channel. An answer already on its way may be older than it. */
  async function changed(channel: string): Promise<void> {
    if (!state.visible || !deps.isActive()) return;
    const friendId = state.isOpen ? state.openFriendId : null;
    if (!friendId || state.threads[friendId]?.channel !== channel) {
      await listing;
      await refreshList();
      return;
    }
    await refreshing.get(friendId);
    await refreshThread(friendId);
    // The signal does not say which message: older ones on the screen may have changed too
    const thread = state.threads[friendId];
    const page = thread?.messages.at(-30);
    if (!thread?.conversationId || !page || thread.messages[0].seq === page.seq) return;
    const [first, before] = [thread.messages[0].seq, page.seq];
    const answer = await fresh(() => ask('chat-messages', { conversationId: String(thread.conversationId), before: String(before), until: String(first) }, 'GET'));
    const now = state.threads[friendId];
    if (!answer?.ok || !now) return;
    const older: ChatMessage[] = answer.body.messages;
    const from = older[0]?.seq ?? before;
    setThread(friendId, { messages: [...now.messages.filter((m) => m.seq < first || (older.length >= 1000 && m.seq < from)), ...older, ...now.messages.filter((m) => m.seq >= before)] });
  }

  async function deleteConversation(friendId: number): Promise<string | null> {
    const conversationId = state.threads[friendId]?.conversationId ?? state.conversations.find((c) => c.player.id === friendId)?.conversationId;
    if (!conversationId) return null;
    const answer = await ask('chat-delete-conversation', { conversationId });
    if (!answer.ok && answer.status !== 404) return answer.error;
    epoch += 1;
    setThread(friendId, { messages: [], hasMore: false });
    set({
      conversations: state.conversations.filter((c) => c.conversationId !== conversationId),
      openFriendId: state.openFriendId === friendId ? null : state.openFriendId,
      panel: null,
    });
    setOutbox(friendId, []);
    setDraft(friendId, '');
    schedule();
    return null;
  }

  /** Stops the chat with this friend, or starts it again. The friendship is not touched. */
  async function setBlocked(friendId: number, blocked: boolean): Promise<string | null> {
    const answer = await ask('chat-block', { friendId, blocked });
    if (!answer.ok) return answer.error;
    epoch += 1;
    set({ blockedIds: [...state.blockedIds.filter((id) => id !== friendId), ...(blocked ? [friendId] : [])] });
    return null;
  }

  /** "I receive no images from this friend", or again I do. The friend is not told. */
  async function setImagesOff(friendId: number, off: boolean): Promise<string | null> {
    const answer = await ask('chat-image-off', { friendId, off });
    if (!answer.ok) return answer.error;
    epoch += 1;
    set({ imagesOffIds: [...state.imagesOffIds.filter((id) => id !== friendId), ...(off ? [friendId] : [])] });
    return null;
  }

  /** The same for the voice messages, apart from the images. */
  async function setVoiceOff(friendId: number, off: boolean): Promise<string | null> {
    const answer = await ask('chat-voice-off', { friendId, off });
    if (!answer.ok) return answer.error;
    epoch += 1;
    set({ voiceOffIds: [...state.voiceOffIds.filter((id) => id !== friendId), ...(off ? [friendId] : [])] });
    return null;
  }

  /** The bytes of a voice message, when it is played. id: the number of the message, or of one on its way out. */
  function openVoice(friendId: number, id: string): Promise<VoiceAnswer> {
    const here = recordings.get(id);
    if (here) return Promise.resolve({ blob: here });
    const conversationId = state.threads[friendId]?.conversationId;
    if (!conversationId || !state.voice || !/^\d+$/.test(id)) return Promise.resolve({ error: VOICE_TEXT.notPlayed });
    return voices.open(`${conversationId}:${id}`, { conversationId: String(conversationId), seq: id });
  }

  /** The bytes of an image, by its message. */
  function openImage(friendId: number, seq: number, part: 'thumb' | 'full'): Promise<ImageAnswer> {
    const conversationId = state.threads[friendId]?.conversationId;
    if (!conversationId || !state.images) return Promise.resolve({ error: IMAGE_TEXT.notShown });
    return shelf.open(`${conversationId}:${seq}`, { conversationId: String(conversationId), seq: String(seq) }, part);
  }

  const closeWarning = (friendId: number) => setThread(friendId, { warned: false });

  /** To the admins: the server takes its own copy of the message. */
  async function reportMessage(friendId: number, seq: number, reason: string, note: string): Promise<{ ok: boolean; message: string }> {
    const answer = await ask('chat-report', { conversationId: state.threads[friendId]?.conversationId, seq, reason, note });
    return { ok: answer.ok, message: answer.error };
  }

  // --- opening ------------------------------------------------------------
  function openThread(player: ChatPlayer) {
    if (heldForAge(() => openThread(player))) return;
    const id = Number(player.id);
    const known = state.conversations.find((c) => c.player.id === id);
    const { name, username, uniquePlayerId, avatarId } = player;
    const thread = state.threads[id] ?? {
      player: { id, name, username, uniquePlayerId, avatarId }, conversationId: known?.conversationId ?? null, status: 'loading',
      messages: [], hasMore: false, loadingOlder: false, myReadSeq: 0, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true, warned: false,
      newFrom: null, channel: null,
    };
    set({
      isOpen: true, openFriendId: id, panel: null, target: null,
      threads: { ...state.threads, [id]: { ...thread, status: thread.status === 'error' ? 'loading' : thread.status, newFrom: null } },
    });
    void poll();
  }
  /** The conversation, on one of its messages. Read first: the message may be newer than what is loaded. */
  async function openMessage(player: ChatPlayer, seq: number): Promise<void> {
    openThread(player);
    if (state.age !== 'ok') return;
    await refreshThread(player.id);
    if (state.isOpen && state.openFriendId === player.id && state.threads[player.id]?.status === 'ready') set({ target: { friendId: player.id, seq } });
  }
  const targetReached = () => set({ target: null });
  /** Only a conversation the player is in. Any other code opens the list, and does not say whether such a player exists. */
  function openAsked(asked: number | string, conversations: ChatConversation[]) {
    const found = conversations.find((c) => c.player.id === asked || (typeof asked === 'string' && c.player.uniquePlayerId?.toUpperCase() === asked));
    if (found) openThread(found.player);
    else if (asked === 'new' || asked === 'requests' || asked === 'settings') openScreen(asked);
    else if (typeof asked === 'string') openList();
  }
  /** From a notification or an address. The list may not be here yet, nor the player signed in. */
  function openFromLink(asked: number | string) {
    wanted = asked;
    if (playerId && state.on && deps.hasToken()) void Promise.resolve(listing).then(() => { if (wanted !== null) void refreshList(); });
  }
  const openPanel = (panel: ChatPanel) => set({ panel });
  const openList = () => { if (heldForAge(openList)) return; set({ isOpen: true, openFriendId: null, panel: null }); void refreshList().then(schedule); };
  /** The chat, on one of the screens that take the place of the list. */
  const openScreen = (panel: 'new' | 'requests' | 'settings') => { if (heldForAge(() => openScreen(panel))) return; openList(); set({ panel }); };
  const closeThread = () => { set({ openFriendId: null, panel: null, target: null }); schedule(); };
  const close = () => { set({ isOpen: false, openFriendId: null, panel: null, target: null }); schedule(); };

  /** The signed-in player, or null. Another player starts from nothing. */
  function start(id: string | number | null | undefined) {
    const next = id === null || id === undefined || id === '' ? null : String(id);
    if (next === playerId) return;
    clearTimeout(timer);
    playerId = next;
    epoch += 1;
    listedAt = 0;
    shownOpen = null;
    listing = null;
    afterAge = null;
    ageTurn += 1;
    refreshing.clear(); pumping.clear(); olderWork.clear(); reported.clear();
    pictures.clear(); shelf.clear(); recordings.clear(); voices.clear();
    const shown = Boolean(next) && deps.hasToken() && kept(SHOWN_KEY) === '1';
    state = { ...EMPTY, on: state.on || shown, visible: shown, online: deps.isOnline(), outbox: next ? keptOutbox() : {} };
    listeners.forEach((l) => l());
    if (next) void poll();
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    ride: (r: ListRider | null) => { rider = r; },
    heardCode, askAge: (open: (() => void) | null = null) => heldForAge(open), confirmAge, denyAge, leaveAge,
    allow, start, poll, changed, setLive, setOnline, openList, openScreen, openThread, openMessage, targetReached, openFromLink, openPanel, closeThread, close,
    askCard, send, sendAyah, sendPage, sendImage, setImagesOff, openImage, sendVoice, setVoiceOff, openVoice, forward, retry, discard, loadOlder, loadUntil, markRead, deleteForAll, react, setPrefs, search, searchAll, deleteForMe, deleteConversation, setBlocked, closeWarning, reportMessage, getDraft, setDraft, getTheme, setTheme,
  };
}

export const chatStore = createChatStore();

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // A notification opened the app from nothing: read now, before the first page rewrites the address
  const friendId = window.location?.pathname === '/friends' ? Number(new URLSearchParams(window.location.search).get('chat')) : 0;
  if (friendId > 0) chatStore.openFromLink(friendId);
  window.addEventListener('online', () => chatStore.setOnline());
  window.addEventListener('offline', () => chatStore.setOnline());
  // In the background: poll() finds the app inactive and stops. Back in front: at once.
  document.addEventListener('visibilitychange', () => void chatStore.poll());
}

/** Only the switch: for what does not need the rest. */
export const useChatOn = (): boolean => useSyncExternalStore(chatStore.subscribe, () => chatStore.getState().on, () => chatStore.getState().on);
/** For a way into the chat outside it: not for an account closed for its age. */
export const useChatOffered = (): boolean => { const read = () => { const s = chatStore.getState(); return s.on && !chatClosed(s); }; return useSyncExternalStore(chatStore.subscribe, read, read); };
/** The images are shown to this player: for what speaks of them outside the chat. */
export const useChatImages = (): boolean => useSyncExternalStore(chatStore.subscribe, () => chatStore.getState().images, () => chatStore.getState().images);
export const useChatVoice = (): boolean => useSyncExternalStore(chatStore.subscribe, () => chatStore.getState().voice, () => chatStore.getState().voice);
export const useChat = (): ChatState => useSyncExternalStore(chatStore.subscribe, chatStore.getState, chatStore.getState);
