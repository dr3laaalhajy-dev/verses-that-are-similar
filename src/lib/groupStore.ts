/**
 * The state of the groups of the chat (server: api/_lib/groups.ts), beside chatStore.ts and with its rules.
 *
 * - Hidden until the server says so. The switch comes with the list of the private chats (groupsVisible), so while
 *   it is hidden nothing at all is asked, no channel is joined and nothing is kept on the device. It goes off with
 *   the chat, or when any route answers GROUPS_HIDDEN.
 * - The list comes in the same request as the list of the chats, every 60 seconds: no request of its own.
 *   The open group is asked for every 10 seconds while its channel is down, every 60 while it is up, and never
 *   in the background.
 * - Only the open group has a channel (a signal reaches every member). Its name changes when somebody leaves:
 *   the last signal comes on the old one, and the answer brings the new one.
 * - How the open polls stand comes with each answer of the open group, also for those above its newest page: a vote
 *   makes the same empty signal as a message.
 * - The invitation links have a switch of their own (groupLinks), and it comes the same way.
 * - Who is not in the group any more gets a 404: the group closes here, with its outbox and its draft.
 */
import { useSyncExternalStore } from 'react';
import { readGroupRoute, type GroupPlace } from '../../api/_lib/groupNotificationText';
import { onAppRoute } from './appRoute';
import { serverNow } from './serverClock';
import {
  CHAT_BODY_MAX, CHAT_TEXT, LIST_POLL_MS, THREAD_POLL_MS, browser, chatErrorText, chatOpen, chatStore, keptMessages, mergeNewestPage, newClientId, withoutOnTheWay, noneForwarded, readForwarded,
  type ChatDeps, type ChatPlayer, type ChatQuote, type ChatState, type ForwardTarget, type Forwarded, type MuteFor, type OutgoingMessage,
} from './chatStore';
import { IMAGE_TEXT, jpegUrl, type ImageSize, type ReadyImage } from './chatImage';
import { IMAGE_TIMEOUT_MS, createImageShelf, type ImageAnswer } from './chatImageShelf';
import { VOICE_TEXT, VOICE_TIMEOUT_MS, createVoiceShelf, toBase64, type ReadyVoice, type VoiceAnswer, type VoiceShape } from './chatVoice';
import { CHAT_FORWARD_MAX, IMAGE_LABEL, VOICE_LABEL, ayahLabel, pageLabel, readAyahRef, readPageRef, type AyahRef, type PollText } from '../../api/_lib/chatContent';
import { SLOW_TEXT, readSlow, slowAgain, slowLeftMs, type SlowMode } from './slowMode';
import { setAddress } from './backLayers';
import { backToRead, firstNew } from './chatUnread';

const REQUEST_TIMEOUT_MS = 20_000;
/** However many signals come, one group is not asked for more often. */
export const GROUP_SIGNAL_GAP_MS = 2000;
/** The members do not all ask in the same moment. */
export const GROUP_SIGNAL_SPREAD_MS = 1000;

/** Older open polls asked about with each refresh. The server takes as many. */
const OPEN_POLLS_ASKED = 20;

export type GroupRole = 'leader' | 'admin' | 'member';
export type WhoCanAdd = 'ask' | 'friends' | 'anyone' | 'nobody';
export interface GroupShape { name: string; icon: number; color: number }
export interface GroupMessage {
  seq: number; kind: string; createdAt: string;
  senderId?: number; mine?: boolean; body?: string; deleted?: boolean; ayah?: AyahRef; page?: number; forwarded?: boolean;
  /** A challenge card (roomCards.ts). */
  card?: string;
  /** An image: its size only. src: sent from here a moment ago. */
  image?: ImageSize & { src?: string };
  /** There was an image, and the administration deleted it. `body` says so. */
  imageRemoved?: true;
  /** A voice message: its length and its bars. voiceRemoved: the administration deleted it. */
  voice?: VoiceShape; voiceRemoved?: true;
  /** The words of a poll. How it stands is in GroupThreadState.polls. */
  poll?: PollText;
  /** For the leader and the admins: one of a player they blocked, without its text. */
  fromBlocked?: boolean;
  /** Deleted by the leader or an admin, not by who wrote it. */
  deletedByAdmin?: boolean;
  replyTo?: ChatQuote;
  /** Mine, 1 to 6, and all of them counted: the most chosen first. */
  reaction?: number; reactions?: { n: number; count: number }[];
  /** kind system */
  event?: string; actorId?: number | null; targetId?: number | null;
}
export interface GroupSummary extends GroupShape {
  groupId: number; role: GroupRole; members: number; unread: number; activeAt: string; lastMessage: GroupMessage | null;
  pinned?: boolean; hidden?: boolean; suspended?: boolean; mutedUntil?: string | null;
  /** Join requests that wait for this leader or admin. */
  requests?: number;
}
/** mutedUntil: for the leader and the admins only. */
export interface GroupMember { player: ChatPlayer; role: GroupRole; joinedAt: string; mutedUntil?: string }
export type WhoSends = 'none' | 'admins' | 'all';
export interface GroupSettings { write: 'all' | 'admins'; add: 'admins' | 'all'; slow: 0 | 10 | 30 | 60; join: 'direct' | 'approve'; edit: 'admins' | 'leader'; link: 'admins' | 'leader';
  /** Who sends images. Not there while the images are hidden. */
  images?: WhoSends;
  /** The same for voice messages. */
  voice?: WhoSends }
export interface GroupInfo extends GroupShape {
  groupId: number; description: string; createdAt: string; role: GroupRole; canWrite: boolean; canAdd: boolean; suspended?: boolean;
  writeMutedUntil?: string; maxMembers: number; members: GroupMember[];
  canEdit: boolean;
  /** Told to a leader: true for the first one, who alone makes another, passes the lead on and deletes the group. */
  owner?: boolean;
  /** The first leader may make another now (SQL 64). */
  canCoLead?: boolean;
  /** The link and the requests: not there while their switch is off. */
  canLink?: boolean; requests?: number;
  /** The leader and the admins, from a server that has polls. */
  canPoll?: boolean;
  /** This player may send images here now. */
  canImage?: boolean;
  /** Who sends voice messages here, told to every member. Not there while they are hidden. canVoice: this player may, now. */
  voice?: WhoSends; canVoice?: boolean;
  /** For the leader and the admins. */
  settings?: GroupSettings;
}
export interface GroupLink { token: string; expiresAt: string | null }
export interface JoinRequest { requestId: number; createdAt: string; player: ChatPlayer; wasRemoved?: boolean }
/** direct: joining is at once. Without it, a request. */
export interface LinkLook { status: 'open' | 'requested' | 'member'; direct?: boolean; groupId?: number; group?: GroupShape & { description: string; members: number } }
export interface GroupInvite { inviteId: number; createdAt: string; inviter: ChatPlayer; group: GroupShape & { description: string; members: number } }
/** What a report is about. */
export type ReportAbout = { kind: 'message'; seq: number } | { kind: 'member'; playerId: number } | { kind: 'group' };
/** A group the player left, was removed from, or that was deleted, less than 72 hours ago: it can be reported until then. */
export interface PastGroup extends GroupShape { groupId: number; how: 'left' | 'removed' | 'deleted'; until: string }
export interface PastGroupPage extends PastGroup { messages: { seq: number; senderId: number; createdAt: string; body: string; deleted?: boolean; image?: boolean; voice?: boolean }[]; players: Record<number, ChatPlayer> }
/**
 * How a poll stands: numbers only, and my own choices (from 1). quiz: a question with a right answer. While it is open its
 * counts and its answer come only to who has answered it, and to who wrote it.
 */
export interface PollResult { seq: number; maxChoices: number; closesAt: string | null; closed: boolean; voters: number; counts?: number[]; mine: number[]; quiz?: true; answer?: number }
/** seconds: null for no end. answer: the number of the right option (from 1), and then it is a question. */
export interface NewPoll { question: string; options: string[]; clientId: string; seconds: number | null; maxChoices: number; answer?: number }
export interface GroupThreadState {
  groupId: number;
  /** gone: deleted, or not a member any more. */
  status: 'loading' | 'ready' | 'error' | 'gone';
  error?: string;
  info: GroupInfo | null;
  messages: GroupMessage[];
  hasMore: boolean;
  loadingOlder: boolean;
  myReadSeq: number;
  newFrom: number | null;
  /** What was read when it opened: older new messages move newFrom up as they load. */
  readAtOpen?: number;
  channel: string | null;
  warned: boolean;
  /** For everyone, the newest first. */
  pinned: GroupMessage[];
  /** By the number of the message. Not there: the server did not say. */
  polls?: Record<number, PollResult>;
  /** The server has answers, reactions, pins and deletions (SQL 46). */
  extras: boolean;
  /** Not there, or null: nobody waits here, or not this player. */
  slow?: SlowMode | null;
}
export interface GroupsState {
  /** The switch, as the server said it. Nothing is asked while it is false. */
  on: boolean;
  /** The switch of the invitation links. */
  links: boolean;
  /** A link that opened the app, until the screen of joining takes it. */
  linkAsked: string | null;
  listStatus: 'loading' | 'ready' | 'error';
  groups: GroupSummary[];
  /** Everyone a message or a list names, as they are called today. Who deleted their account is not there. */
  players: Record<number, ChatPlayer>;
  /** How many invitations wait. */
  inviteCount: number;
  invites: GroupInvite[];
  invitesStatus: 'loading' | 'ready' | 'error';
  whoCanAdd: WhoCanAdd | null;
  /** The notifications of the groups. null: the server has no place for it yet (SQL 50), or did not answer. */
  notify: boolean | null;
  threads: Record<number, GroupThreadState>;
  outbox: Record<number, OutgoingMessage[]>;
  openId: number | null;
}
const EMPTY: GroupsState = {
  on: false, links: false, linkAsked: null, listStatus: 'loading', groups: [], players: {}, inviteCount: 0, invites: [], invitesStatus: 'loading', whoCanAdd: null, notify: null,
  threads: {}, outbox: {}, openId: null,
};

interface Answer { ok: boolean; status: number; code?: string; error: string; body: any }
export interface NewGroup extends GroupShape { clientId: string; description: string }

export const inGroupOrder = (list: GroupSummary[]): GroupSummary[] => [...list].sort((a, b) =>
  Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.activeAt) - Date.parse(a.activeAt));

/** What waits for the player, for the button of the chat: a hidden group is not counted, a muted one is (as in the private chat). */
export const groupsWaiting = (s: GroupsState): number =>
  (s.on ? s.inviteCount + s.groups.reduce((sum, g) => sum + (g.hidden ? 0 : g.unread + (g.requests ?? 0)), 0) : 0);

export const groupChannels = (s: GroupsState): string[] => {
  const channel = s.on && s.openId ? s.threads[s.openId]?.channel : null;
  return channel ? [channel] : [];
};

export interface GroupDeps extends ChatDeps { random: () => number; /** What lives as long as the tab. */ tab?: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null }
/** The part of chatStore.ts that this store follows. */
export type ChatSide = Pick<typeof chatStore, 'getState' | 'subscribe' | 'ride' | 'poll' | 'closeThread' | 'openList' | 'openPanel' | 'openScreen' | 'heardCode' | 'askAge'>;

/** The message with my reaction changed to n. 0: none. */
export function withReaction(m: GroupMessage, n: number): GroupMessage {
  const counts = new Map((m.reactions ?? []).map((r) => [r.n, r.count]));
  if (m.reaction) counts.set(m.reaction, (counts.get(m.reaction) ?? 1) - 1);
  if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  const reactions = [...counts].filter(([, count]) => count > 0).map(([k, count]) => ({ n: k, count })).sort((a, b) => b.count - a.count || a.n - b.n);
  return { ...m, reaction: n || undefined, reactions: reactions.length ? reactions : undefined };
}

const TOKEN = '[A-Za-z0-9_-]{32}';
/** The token of a link in a text. null: there is none. */
export const groupLinkIn = (text: string): string | null => new RegExp(`/group/?#(${TOKEN})(?![A-Za-z0-9_-])`).exec(text)?.[1] ?? null;
/** The same, or the token alone: for a field where one is pasted. */
export const readGroupLink = (text: string): string | null =>
  groupLinkIn(text) ?? new RegExp(`^(${TOKEN})$`).exec(text.trim())?.[1] ?? null;
/** What is after # is not sent to a server, and is in none of its logs. */
export const groupLinkUrl = (token: string, origin: string): string => `${origin}/group#${token}`;
/** For this tab only: signing in loads the page again. */
export const GROUP_LINK_KEY = 'matin_group_link';

export function createGroupStore(deps: GroupDeps, chat: ChatSide) {
  let state: GroupsState = EMPTY;
  let playerId: string | null = null;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Grows with every change made here: an answer asked for before the change is out of date. */
  let epoch = 0;
  /** The epoch when the list was asked for with the one of the chats. */
  let riding = -1;
  const refreshing = new Map<number, Promise<void>>();
  const pumping = new Map<number, Promise<void>>();
  const olderWork = new Map<number, Promise<void>>();
  const reading = new Map<number, Promise<void>>();
  const live = new Set<string>();
  /** groupId -> the last message reported as read. */
  const reported = new Map<number, number>();
  /** groupId -> texts of blocked players that this leader or admin asked to see. */
  const revealed = new Map<number, Map<number, GroupMessage>>();
  /** clientId -> the image waiting to be sent. */
  const pictures = new Map<string, ReadyImage>();
  /** The same for the recordings. */
  const recordings = new Map<string, Blob>();
  const voices = createVoiceShelf({ fetch: (url, init) => deps.fetch(url, init), errorText: chatErrorText, heard: (code) => heardOfFiles(code) });
  /** The images that were shown or sent, by "group:message". */
  const shelf = createImageShelf({ fetch: (url, init) => deps.fetch(url, init), errorText: chatErrorText, heard: (code) => heardOfFiles(code) });
  /** Turned off since: the list of the chats says so to both. */
  const heardOfFiles = (code: unknown) => {
    if (code === 'CHAT_IMAGES_HIDDEN' || code === 'CHAT_VOICE_HIDDEN') void chat.poll();
    // The age is asked for the chat and the groups together
    if (code === 'AGE_REQUIRED' || code === 'AGE_DENIED' || code === 'AGE_WITHDRAWN') chat.heardCode(code);
  };
  /** groupId -> a signal that waits for its turn, and when the group was last asked for. */
  const signals = new Map<number, ReturnType<typeof setTimeout>>();
  const askedAt = new Map<number, number>();
  /** The group the server knows as open here: it sends no notifications of it. */
  let shownOpen: number | null = null;
  /** A notification that was pressed: opened when the switch is known. */
  let wanted: GroupPlace | null = null;

  const set = (patch: Partial<GroupsState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const setThread = (id: number, patch: Partial<GroupThreadState>) => {
    const thread = state.threads[id];
    if (thread) set({ threads: { ...state.threads, [id]: { ...thread, ...patch } } });
  };

  // --- kept on the device -------------------------------------------------
  const outboxKey = () => `matin_group_outbox_${playerId}`;
  const draftKey = (id: number) => `matin_group_draft_${playerId}_${id}`;
  const keep = (key: string, value: string) => {
    try {
      if (value) deps.storage()?.setItem(key, value);
      else deps.storage()?.removeItem(key);
    } catch { /* full or refused: only the copy on the device is lost */ }
  };
  const kept = (key: string): string => { try { return deps.storage()?.getItem(key) ?? ''; } catch { return ''; } };
  const setDraft = (id: number, text: string) => keep(draftKey(id), text);
  const getDraft = (id: number) => kept(draftKey(id));

  const setOutbox = (id: number, items: OutgoingMessage[]) => {
    const outbox = { ...state.outbox, [id]: items };
    if (items.length === 0) delete outbox[id];
    set({ outbox });
    if (pictures.size || recordings.size) {
      const waiting = new Set(Object.values(outbox).flat().map((m) => m.clientId));
      for (const files of [pictures, recordings]) for (const key of [...files.keys()]) if (!waiting.has(key)) files.delete(key);
    }
    // An image and a recording are not kept when the app closes
    const texts = Object.entries(outbox).map(([key, list]) => [key, list.filter((m) => !m.image && !m.voice)] as const).filter(([, list]) => list.length);
    keep(outboxKey(), texts.length ? JSON.stringify(Object.fromEntries(texts)) : '');
  };
  const patchOutgoing = (id: number, clientId: string, patch: Partial<OutgoingMessage>) =>
    setOutbox(id, (state.outbox[id] ?? []).map((m) => (m.clientId === clientId ? { ...m, ...patch } : m)));
  /** What the app was closed on: shown as not sent, never sent by itself later. */
  function keptOutbox(): Record<number, OutgoingMessage[]> {
    try {
      const out: Record<number, OutgoingMessage[]> = {};
      for (const [id, items] of Object.entries<any>(JSON.parse(kept(outboxKey()) || '{}'))) {
        const good = keptMessages(items);
        if (good.length) out[Number(id)] = good;
      }
      return out;
    } catch { return {}; }
  }

  // --- the switch ---------------------------------------------------------
  function turnOff() {
    clearTimeout(timer);
    signals.forEach((t) => clearTimeout(t));
    signals.clear(); live.clear(); askedAt.clear(); revealed.clear(); reported.clear();
    epoch += 1;
    shownOpen = null;
    // What was not sent stays on the device
    if (state !== EMPTY) { state = EMPTY; listeners.forEach((l) => l()); }
  }
  /** Used once, and forgotten when the links are not shown to this player. */
  function takeLink(): string | null {
    try {
      const token = readGroupLink(deps.tab?.()?.getItem(GROUP_LINK_KEY) ?? '');
      deps.tab?.()?.removeItem(GROUP_LINK_KEY);
      return token;
    } catch { return null; }
  }
  /** From the address the app was opened with. The switch may not be known yet, nor the player signed in. */
  function openFromLink(token: string) {
    try { deps.tab?.()?.setItem(GROUP_LINK_KEY, token); } catch { /* the link can be pasted */ }
  }
  /** A link pressed inside the app, in a message: its group is shown here, without a browser. */
  function openLink(token: string) {
    if (!state.links) return;
    // On a phone an open group lies over the screen of joining
    close();
    chat.openList();
    chat.openPanel('group-join');
    set({ linkAsked: token });
  }
  /** The address of a notification. Before the switch is known it waits for the first list. */
  function openRoute(route: string) {
    const place = readGroupRoute(route);
    if (!place) return;
    wanted = place;
    if (state.on) void openWanted();
    // After the answer the list comes, and opens it
    else if (playerId) chat.askAge();
  }
  /** A group the player is not in any more, or that was deleted: the list. */
  async function openWanted(): Promise<void> {
    const place = wanted;
    wanted = null;
    if (!place) return;
    close();
    if (place === 'invites') { chat.openScreen('requests'); return; }
    chat.openList();
    if (place === 'list') return;
    const find = () => state.groups.find((g) => ('id' in place ? g.groupId === place.id : g.name === place.name));
    if (!find()) await refreshList();
    const group = find();
    if (group && chat.getState().isOpen) open(group.groupId);
  }
  const rider = {
    waiting: () => { try { return wanted !== null || Boolean(readGroupLink(deps.tab?.()?.getItem(GROUP_LINK_KEY) ?? '')); } catch { return wanted !== null; } },
    forget: () => { wanted = null; takeLink(); },
    ask: (): Record<string, string> => { riding = epoch; return state.on ? { groups: '1' } : {}; },
    heard: (body: any) => {
      if (!playerId || !chat.getState().visible) return;
      const token = takeLink();
      if (body?.groupsVisible !== true) { wanted = null; turnOff(); return; }
      const first = !state.on;
      const links = body.groupLinks === true;
      if (first) set({ on: true, links, outbox: keptOutbox() });
      else if (links !== state.links) set({ links });
      if (token && links) openLink(token);
      if (wanted) void openWanted();
      // Asked for before a change made here, or before the switch was known
      if (first || (body.groups && riding !== epoch)) { void refreshList(); return; }
      if (body.groups) putList(body.groups);
      else if (body.groups === null && state.listStatus === 'loading') set({ listStatus: 'error' });
    },
  };

  async function ask(action: string, input: Record<string, any> = {}, method: 'GET' | 'POST' = 'POST', keepalive = false, timeout = REQUEST_TIMEOUT_MS): Promise<Answer> {
    if (!state.on) return { ok: false, status: 0, error: CHAT_TEXT.failed, body: null };
    const asker = playerId;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), timeout);
    try {
      const res = method === 'GET'
        ? await deps.fetch(`/api/friends?${new URLSearchParams({ action, ...input })}`, { signal: stop.signal })
        : await deps.fetch('/api/friends', { method, keepalive, signal: stop.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...input }) });
      const body = await res.json().catch(() => null);
      if (body?.code === 'GROUPS_HIDDEN' && asker === playerId) turnOff();
      if (asker === playerId) heardOfFiles(body?.code);
      if (body?.code === 'GROUP_LINKS_OFF' && asker === playerId && state.links) set({ links: false });
      const ok = res.ok && body !== null;
      return { ok, status: res.status, code: body?.code, error: ok ? '' : chatErrorText(res.status, body), body };
    } catch {
      return { ok: false, status: 0, error: CHAT_TEXT.noConnection, body: null };
    } finally {
      clearTimeout(limit);
    }
  }
  /** Asks again when something changed here meanwhile. null: another player, or hidden now. */
  async function fresh(request: () => Promise<Answer>): Promise<Answer | null> {
    const asker = playerId;
    for (let i = 0; i < 3; i++) {
      const before = epoch;
      const answer = await request();
      if (asker !== playerId || !state.on) return null;
      if (before === epoch) return answer;
    }
    return null;
  }

  // --- the list -----------------------------------------------------------
  function putList(body: any) {
    const groups: GroupSummary[] = (body.groups || []).map((g: GroupSummary) => (
      g.lastMessage && (reported.get(g.groupId) ?? 0) >= g.lastMessage.seq ? { ...g, unread: 0 } : g));
    set({
      listStatus: 'ready', groups: inGroupOrder(groups), players: { ...state.players, ...body.players }, inviteCount: Number(body.invites) || 0,
    });
  }
  async function refreshList(): Promise<void> {
    const answer = await fresh(() => ask('group-list', {}, 'GET'));
    if (answer?.ok) putList(answer.body);
    else if (answer && state.listStatus !== 'ready') set({ listStatus: 'error' });
  }

  /** Not a member any more, or the group was deleted. */
  function lose(id: number) {
    epoch += 1;
    setOutbox(id, []);
    setDraft(id, '');
    revealed.delete(id); reported.delete(id);
    const threads = { ...state.threads };
    if (state.openId === id && threads[id]) threads[id] = { ...threads[id], status: 'gone', messages: [], pinned: [], info: null, channel: null, hasMore: false };
    else delete threads[id];
    set({ threads, groups: state.groups.filter((g) => g.groupId !== id) });
  }

  // --- the open group -----------------------------------------------------
  const erased = (m: GroupMessage, byAdmin: boolean): GroupMessage =>
    ({ seq: m.seq, kind: m.kind, senderId: m.senderId, mine: m.mine, createdAt: m.createdAt, body: '', deleted: true, ...(byAdmin ? { deletedByAdmin: true } : {}) });
  const withoutQuote = (m: GroupMessage, isGone: (seq: number) => boolean): GroupMessage =>
    (m.replyTo && !m.replyTo.missing && isGone(m.replyTo.seq) ? { ...m, replyTo: { seq: m.replyTo.seq, mine: false, body: '', missing: true } } : m);
  const shown = (id: number, messages: GroupMessage[]) => messages.map((m) => (m.fromBlocked && revealed.get(id)?.get(m.seq)) || m);

  /** One that did not change keeps its object: its bubble is not drawn again. */
  function putPolls(id: number, polls: PollResult[] | undefined) {
    if (!polls?.length) return;
    const old = state.threads[id]?.polls ?? {};
    const news = polls.filter((p) => JSON.stringify(p) !== JSON.stringify(old[p.seq]));
    if (news.length) setThread(id, { polls: { ...old, ...Object.fromEntries(news.map((p) => [p.seq, p])) } });
    if (news.some((p) => p.quiz)) schedule();
  }
  /** Loaded and still open: asked about again, wherever they are in the conversation. */
  function openPolls(id: number): Record<string, string> {
    const thread = state.threads[id];
    const seqs = (thread?.messages ?? []).filter((m) => m.poll && !thread!.polls?.[m.seq]?.closed).map((m) => m.seq).slice(-OPEN_POLLS_ASKED);
    return seqs.length ? { polls: seqs.join(',') } : {};
  }

  function refreshThread(id: number): Promise<void> {
    const running = refreshing.get(id);
    if (running) return running;
    askedAt.set(id, Date.now());
    const work = (async () => {
      const answer = await fresh(() => {
        const inFront = state.openId === id && deps.isActive();
        if (inFront) shownOpen = id;
        const newest = ask('group-messages', { groupId: String(id), ...(inFront ? { open: '1' } : {}), ...openPolls(id) }, 'GET');
        // Just opened: back to the first new message
        return state.openId !== id || state.threads[id]?.newFrom !== null ? newest : newest.then((page) => backToRead(page, state.threads[id]?.messages ?? [],
          (before, until) => ask('group-messages', { groupId: String(id), before: String(before), until: String(until) }, 'GET')));
      });
      const thread = state.threads[id];
      if (!answer || !thread) return;
      const sending = pumping.has(id);
      // The first page is not cut: it comes when the message was sent
      if (sending && (thread.status !== 'ready' || !answer.ok)) return;
      if (!answer.ok) {
        if (answer.status === 404) lose(id);
        else if (thread.status !== 'ready') setThread(id, { status: 'error', error: answer.error });
        return;
      }
      const page = answer.body;
      const messages: GroupMessage[] = sending ? withoutOnTheWay<GroupMessage>(thread.messages, page.messages) : page.messages;
      if (sending && !messages.length) return;
      const known = thread.messages.at(-1)?.seq ?? 0;
      // The members, the roles or what may be done changed
      const news = page.messages.some((m: GroupMessage) => m.kind === 'system' && m.seq > known) || (page.channel || null) !== thread.channel;
      set({ players: { ...state.players, ...page.players } });
      // Older ones that were deleted since they were loaded
      const gone = new Map<number, boolean>((page.gone ?? []).map((g: any) => [g.seq, g.byAdmin === true]));
      const loaded = gone.size ? thread.messages.map((m) => (gone.has(m.seq) && !m.deleted ? erased(m, gone.get(m.seq)!) : withoutQuote(m, (seq) => gone.has(seq)))) : thread.messages;
      const merged = mergeNewestPage<GroupMessage>(loaded, thread.hasMore, shown(id, messages), page.hasMore);
      setThread(id, {
        ...merged,
        pinned: shown(id, page.pinned ?? []), extras: page.extras === true, slow: readSlow(page.slow, thread.slow),
        status: 'ready', error: undefined, myReadSeq: page.myReadSeq, channel: page.channel || null,
        ...(thread.newFrom === null ? { newFrom: firstNew(merged.messages, page.myReadSeq), readAtOpen: page.myReadSeq } : {}),
      });
      putPolls(id, page.polls);
      putInList(id);
      if (news || !thread.info) void refreshInfo(id);
    })().finally(() => { if (refreshing.get(id) === work) refreshing.delete(id); });
    refreshing.set(id, work);
    return work;
  }

  /** The members, my role and what I may do. */
  function refreshInfo(id: number): Promise<void> {
    const running = reading.get(id);
    if (running) return running;
    const work = (async () => {
      const answer = await fresh(() => ask('group-info', { groupId: String(id) }, 'GET'));
      if (!answer) return;
      if (!answer.ok) { if (answer.status === 404) lose(id); return; }
      const info: GroupInfo = answer.body;
      set({
        players: { ...state.players, ...Object.fromEntries(info.members.map((m) => [m.player.id, m.player])) },
        groups: state.groups.map((g) => (g.groupId === id
          ? { ...g, name: info.name, icon: info.icon, color: info.color, role: info.role, members: info.members.length, suspended: info.suspended, requests: info.requests || undefined } : g)),
      });
      setThread(id, { info });
    })().finally(() => { if (reading.get(id) === work) reading.delete(id); });
    reading.set(id, work);
    return work;
  }

  /** The list follows what the open group already knows. */
  function putInList(id: number) {
    const thread = state.threads[id];
    const last = thread?.messages.filter((m) => !m.fromBlocked).at(-1);
    const old = state.groups.find((g) => g.groupId === id);
    if (!last || !old || (old.lastMessage && old.lastMessage.seq >= last.seq)) return;
    const readUpTo = Math.max(thread.myReadSeq, reported.get(id) ?? 0);
    const unread = thread.messages.filter((m) => m.kind !== 'system' && !m.mine && !m.deleted && !m.fromBlocked && m.seq > readUpTo).length;
    set({ groups: inGroupOrder(state.groups.map((g) => (g === old ? { ...g, lastMessage: last, activeAt: last.createdAt, unread } : g))) });
  }

  /** Closed, or the app went to the background: notifications from now on. */
  function tellLeft() {
    const id = shownOpen;
    if (!id || (state.openId === id && deps.isActive())) return;
    shownOpen = null;
    // Not of a group the player is out of. keepalive: goes out even when the app is being closed
    if (state.groups.some((g) => g.groupId === id)) void ask('group-prefs', { groupId: id, open: false }, 'POST', true);
  }
  function schedule() {
    clearTimeout(timer);
    const id = state.openId;
    if (!playerId || !state.on || !id || !deps.isActive() || state.threads[id]?.status === 'gone') return;
    const usual = live.has(state.threads[id]?.channel ?? '') ? LIST_POLL_MS : THREAD_POLL_MS;
    // A question whose time ends before that: its right answer is asked for then, not by all the members in the same moment
    const ends = Object.values(state.threads[id]?.polls ?? {}).filter((p) => p.quiz && !p.closed && p.answer === undefined && p.closesAt).map((p) => Date.parse(p.closesAt!) - serverNow()).filter((ms) => ms > 0);
    timer = setTimeout(() => void poll(), Math.min(usual, ...ends.map((ms) => ms + GROUP_SIGNAL_SPREAD_MS * (1 + deps.random()))));
  }
  async function poll(): Promise<void> {
    clearTimeout(timer);
    tellLeft();
    const id = state.openId;
    if (!playerId || !state.on || !id || !deps.isActive() || state.threads[id]?.status === 'gone') return;
    if (deps.hasToken()) await refreshThread(id);
    schedule();
  }

  /** A channel was joined, or lost. */
  function setLive(channel: string, on: boolean) {
    if (on === live.has(channel)) return;
    if (on) live.add(channel); else live.delete(channel);
    const isOpen = state.openId && state.threads[state.openId]?.channel === channel;
    // What came between the last answer and the joining
    if (isOpen && on) void poll();
    else schedule();
  }
  /** The signal: many at once are one request, a little later. */
  function changed(channel: string) {
    const id = state.openId;
    if (!state.on || !id || state.threads[id]?.channel !== channel || !deps.isActive() || signals.has(id)) return;
    const wait = Math.max(deps.random() * GROUP_SIGNAL_SPREAD_MS, (askedAt.get(id) ?? 0) + GROUP_SIGNAL_GAP_MS - Date.now());
    signals.set(id, setTimeout(() => {
      signals.delete(id);
      // One already on its way may be older than the signal
      void Promise.resolve(refreshing.get(id)).then(() => { if (state.openId === id && deps.isActive()) return refreshThread(id); });
    }, wait));
  }

  // --- sending ------------------------------------------------------------
  function putSent(id: number, message: GroupMessage, warning: unknown) {
    const thread = state.threads[id];
    if (thread) setThread(id, { warned: Boolean(warning), messages: [...thread.messages.filter((m) => m.seq !== message.seq), message].sort((a, b) => a.seq - b.seq) });
  }
  /** One message at a time to each group, so they arrive in the order they were written. */
  function pump(id: number): Promise<void> {
    const running = pumping.get(id);
    if (running) return running;
    const work = (async () => {
      const asker = playerId;
      for (;;) {
        const next = state.outbox[id]?.find((m) => m.state === 'sending');
        if (!next) return;
        const picture = next.image ? pictures.get(next.clientId) : undefined;
        const recording = next.voice ? recordings.get(next.clientId) : undefined;
        const answer = next.voice ? await sendRecording(id, next, recording) : next.image ? await sendPicture(id, next, picture) : await ask('group-send', { groupId: id, clientId: next.clientId, ...(next.ayah ? { ayah: next.ayah } : next.page ? { page: next.page } : { body: next.body }), ...(next.replyTo ? { replyTo: next.replyTo.seq } : {}) });
        if (asker !== playerId || !state.on) return;
        if (!answer.ok) {
          // A file that was refused is not the group that is gone
          if (answer.status === 404 && answer.code !== 'IMAGE_NOT_FOUND' && answer.code !== 'VOICE_NOT_FOUND') { lose(id); return; }
          const waits = answer.status === 0 && !deps.isOnline();
          const slow = answer.code === 'GROUP_SLOW_MODE';
          // The countdown over the field says why
          if (slow && answer.body?.slow) setThread(id, { slow: readSlow(answer.body.slow) });
          patchOutgoing(id, next.clientId, waits ? { state: 'waiting', error: undefined } : { state: 'failed', error: slow ? SLOW_TEXT.refused : answer.error });
          // Muted, suspended, or for the admins only since the group was opened: the bar says so
          if (answer.status === 403) void refreshInfo(id);
          continue;
        }
        epoch += 1;
        const { message } = answer.body;
        if (picture) shelf.putSent(`${id}:${message?.seq}`, picture);
        if (recording) voices.put(`${id}:${message?.seq}`, recording);
        // It does not leave the screen for a moment while the message takes its number
        // From now, until the next page says it exactly
        setThread(id, { slow: slowAgain(state.threads[id]?.slow) });
        putSent(id, next.image && message?.image ? { ...message, image: next.image } : message, answer.body.warning);
        setOutbox(id, (state.outbox[id] ?? []).filter((m) => m.clientId !== next.clientId));
        putInList(id);
      }
    })().finally(() => {
      if (pumping.get(id) !== work) return;
      pumping.delete(id);
      // What others wrote in between
      if (state.openId === id && ['ready', 'loading'].includes(state.threads[id]?.status ?? '')) void refreshThread(id);
    });
    pumping.set(id, work);
    return work;
  }
  const sendPicture = (id: number, { clientId, replyTo }: OutgoingMessage, picture?: ReadyImage): Promise<Answer> => (picture
    ? ask('chat-image-send', { groupId: id, clientId, image: picture.image, thumb: picture.thumb, ...(replyTo ? { replyTo: replyTo.seq } : {}) }, 'POST', false, IMAGE_TIMEOUT_MS)
    : Promise.resolve({ ok: false, status: 400, error: IMAGE_TEXT.chooseAgain, body: null }));
  const sendRecording = async (id: number, { clientId, replyTo, voice }: OutgoingMessage, recording?: Blob): Promise<Answer> => (recording
    ? ask('chat-voice-send', { groupId: id, clientId, voice: await toBase64(recording), bars: voice!.bars, ...(replyTo ? { replyTo: replyTo.seq } : {}) }, 'POST', false, VOICE_TIMEOUT_MS)
    : { ok: false, status: 400, error: VOICE_TEXT.again, body: null });
  function send(id: number, text: string, replyTo?: ChatQuote): Promise<void> {
    const body = text.trim();
    if (!body || [...body].length > CHAT_BODY_MAX) return Promise.resolve();
    setDraft(id, '');
    return enqueue(id, { body }, replyTo);
  }
  /** The two numbers only, as in the private chat. What is being written stays. */
  function sendAyah(id: number, value: AyahRef, replyTo?: ChatQuote): Promise<void> {
    const ayah = readAyahRef(value);
    return ayah ? enqueue(id, { body: ayahLabel(ayah), ayah }, replyTo) : Promise.resolve();
  }
  function sendPage(id: number, value: number, replyTo?: ChatQuote): Promise<void> {
    const page = readPageRef(value);
    return page ? enqueue(id, { body: pageLabel(page), page }, replyTo) : Promise.resolve();
  }
  /** Shown at once, from this device. */
  function sendImage(id: number, picture: ReadyImage, replyTo?: ChatQuote): Promise<void> {
    if (!chat.getState().images) return Promise.resolve();
    const clientId = newClientId();
    pictures.set(clientId, picture);
    return enqueue(id, { body: IMAGE_LABEL, image: { width: picture.width, height: picture.height, src: jpegUrl(picture.thumb) } }, replyTo, clientId);
  }
  function sendVoice(id: number, { blob, kind, ms, bars }: ReadyVoice, replyTo?: ChatQuote): Promise<void> {
    if (!chat.getState().voice) return Promise.resolve();
    const clientId = newClientId();
    recordings.set(clientId, blob);
    return enqueue(id, { body: VOICE_LABEL, voice: { kind, ms, bars } }, replyTo, clientId);
  }
  /** The bytes of a voice message, when it is played, with the rule of openImage. message: its number, or that of one on its way out. */
  function openVoice(id: number, message: string): Promise<VoiceAnswer> {
    const here = recordings.get(message);
    if (here) return Promise.resolve({ blob: here });
    if (!state.on || !chat.getState().voice || !/^\d+$/.test(message)) return Promise.resolve({ error: VOICE_TEXT.notPlayed });
    return voices.open(`${id}:${message}`, { groupId: String(id), seq: message, ...(revealed.get(id)?.has(Number(message)) ? { reveal: '1' } : {}) });
  }
  /** The bytes of an image, by its message. One of a player I blocked: only after I asked to see the message. */
  function openImage(id: number, seq: number, part: 'thumb' | 'full'): Promise<ImageAnswer> {
    if (!state.on || !chat.getState().images) return Promise.resolve({ error: IMAGE_TEXT.notShown });
    return shelf.open(`${id}:${seq}`, { groupId: String(id), seq: String(seq), ...(revealed.get(id)?.has(seq) ? { reveal: '1' } : {}) }, part);
  }
  function enqueue(id: number, content: Pick<OutgoingMessage, 'body' | 'ayah' | 'page' | 'image' | 'voice'>, replyTo?: ChatQuote, clientId = newClientId()): Promise<void> {
    setOutbox(id, [...(state.outbox[id] ?? []), {
      clientId, ...content, createdAt: new Date().toISOString(), state: deps.isOnline() ? 'sending' : 'waiting', ...(replyTo ? { replyTo } : {}),
    }]);
    return pump(id);
  }
  function retry(id: number, clientId: string): Promise<void> {
    if (slowLeftMs(state.threads[id]?.slow)) return Promise.resolve();
    patchOutgoing(id, clientId, { state: deps.isOnline() ? 'sending' : 'waiting', error: undefined });
    return pump(id);
  }
  const discard = (id: number, clientId: string) => setOutbox(id, (state.outbox[id] ?? []).filter((m) => m.clientId !== clientId));
  function setOnline() {
    if (!deps.isOnline() || !playerId || !state.on) return;
    for (const [key, items] of Object.entries(state.outbox)) {
      if (!items.some((m) => m.state === 'waiting')) continue;
      setOutbox(Number(key), items.map((m) => (m.state === 'waiting' ? { ...m, state: 'sending' } : m)));
      void pump(Number(key));
    }
    void poll();
  }

  // --- reading ------------------------------------------------------------
  function loadOlder(id: number, until?: number): Promise<void> {
    const running = olderWork.get(id);
    if (running) return running;
    const work = (async () => {
      const thread = state.threads[id];
      if (!thread?.hasMore || thread.messages.length === 0) return;
      const before = thread.messages[0].seq;
      setThread(id, { loadingOlder: true });
      const answer = await ask('group-messages', { groupId: String(id), before: String(before), ...(until ? { until: String(until) } : {}) }, 'GET');
      const now = state.threads[id];
      if (!now) return;
      if (answer.status === 404) { lose(id); return; }
      // Only if it still joins what is loaded
      if (!answer.ok || now.messages[0]?.seq !== before) { setThread(id, { loadingOlder: false }); return; }
      set({ players: { ...state.players, ...answer.body.players } });
      const messages = [...shown(id, answer.body.messages), ...now.messages];
      setThread(id, { loadingOlder: false, messages, hasMore: answer.body.hasMore, ...(now.newFrom ? { newFrom: firstNew(messages, now.readAtOpen ?? 0) } : {}) });
      putPolls(id, answer.body.polls);
    })().finally(() => { if (olderWork.get(id) === work) olderWork.delete(id); });
    olderWork.set(id, work);
    return work;
  }

  /** Loads back to this message. False: it is not there any more. */
  async function loadUntil(id: number, seq: number): Promise<boolean> {
    for (;;) {
      const thread = state.threads[id];
      if (!thread) return false;
      if (thread.messages.some((m) => m.seq === seq)) return true;
      const first = thread.messages[0]?.seq ?? 0;
      if (first <= seq || !thread.hasMore) return false;
      await loadOlder(id, seq);
      if ((state.threads[id]?.messages[0]?.seq ?? 0) >= first) return false;
    }
  }

  /** The player sees the end of the group. */
  async function markRead(id: number): Promise<void> {
    const thread = state.threads[id];
    const seq = Math.max(0, ...(thread?.messages ?? []).filter((m) => m.kind !== 'system' && !m.mine).map((m) => m.seq));
    if (!thread || !deps.isActive() || seq <= Math.max(thread.myReadSeq, reported.get(id) ?? 0)) return;
    const earlier = reported.get(id);
    reported.set(id, seq);
    set({ groups: state.groups.map((g) => (g.groupId === id ? { ...g, unread: 0 } : g)) });
    const answer = await ask('group-read', { groupId: id, seq });
    if (answer.ok) epoch += 1;
    else if (reported.get(id) === seq) { if (earlier) reported.set(id, earlier); else reported.delete(id); }
  }

  /** For the leader and the admins: the text of a player they blocked. Answers null, or what to tell the player. */
  async function reveal(id: number, seq: number): Promise<string | null> {
    const answer = await ask('group-messages', { groupId: String(id), before: String(seq + 1), reveal: '1' }, 'GET');
    if (!answer.ok) return answer.error;
    const message = answer.body.messages.find((m: GroupMessage) => m.seq === seq);
    const thread = state.threads[id];
    if (!message || !thread) return CHAT_TEXT.failed;
    revealed.set(id, (revealed.get(id) ?? new Map()).set(seq, message));
    set({ players: { ...state.players, ...answer.body.players } });
    setThread(id, { messages: shown(id, state.threads[id].messages) });
    putPolls(id, answer.body.polls);
    return null;
  }

  // --- one message. Each answers null, or what to tell the player --------------
  async function act(id: number, action: string, input: Record<string, any>, done?: (body: any) => void): Promise<string | null> {
    const asker = playerId;
    epoch += 1;
    const answer = await ask(action, { groupId: id, ...input });
    epoch += 1;
    if (answer.ok) { if (asker === playerId) done?.(answer.body); return null; }
    if (answer.code === 'GROUP_NOT_FOUND') lose(id);
    // My role, the suspension, or the message itself is not what this screen still shows
    else if (answer.status === 403) void refreshInfo(id);
    else if (answer.status === 404 || answer.status === 409) void refreshThread(id);
    return answer.error;
  }
  const patchMessages = (id: number, change: (m: GroupMessage) => GroupMessage | null) => {
    const thread = state.threads[id];
    const each = (list: GroupMessage[]) => list.flatMap((m) => change(m) ?? []);
    if (thread) setThread(id, { messages: each(thread.messages), pinned: each(thread.pinned) });
  };
  /** Shown at once, taken back when the server refuses. 0: none. */
  async function react(id: number, seq: number, reaction: number): Promise<string | null> {
    const old = state.threads[id]?.messages.find((m) => m.seq === seq)?.reaction ?? 0;
    const mine = (n: number) => patchMessages(id, (m) => (m.seq === seq && !m.deleted ? withReaction(m, n) : m));
    mine(reaction);
    const error = await act(id, 'group-react', { seq, reaction });
    if (error) mine(old);
    return error;
  }
  async function pin(id: number, seq: number, pinned: boolean): Promise<string | null> {
    const error = await act(id, 'group-pin-message', { seq, pinned });
    if (!error) await refreshThread(id);
    return error;
  }
  async function deleteForMe(id: number, seq: number): Promise<string | null> {
    const error = await act(id, 'group-delete-for-me', { seq });
    if (error) return error;
    revealed.get(id)?.delete(seq);
    patchMessages(id, (m) => (m.seq === seq ? null : withoutQuote(m, (q) => q === seq)));
    void refreshList();
    return null;
  }
  async function deleteForAll(id: number, seq: number): Promise<string | null> {
    const error = await act(id, 'group-delete-for-all', { seq });
    if (error) return error;
    revealed.get(id)?.delete(seq);
    patchMessages(id, (m) => (m.seq === seq ? erased(m, !m.mine) : withoutQuote(m, (q) => q === seq)));
    const thread = state.threads[id];
    if (thread) setThread(id, { pinned: thread.pinned.filter((m) => !m.deleted) });
    void refreshList();
    return null;
  }
  /** All my choices now, not what was added. []: takes the vote back. */
  const vote = (id: number, seq: number, choices: number[]) => act(id, 'group-vote', { seq, choices }, (body) => putPolls(id, body.polls));
  const closePoll = (id: number, seq: number) => act(id, 'group-poll-close', { seq }, (body) => putPolls(id, body.polls));
  /** The same clientId when it is tried again: one poll, not two. */
  const createPoll = (id: number, poll: NewPoll) => act(id, 'group-poll-create', poll, ({ message, polls, warning }) => { putSent(id, message, warning); putPolls(id, polls); putInList(id); });
  /** A copy of a message of this group, to friends and to groups. The server reads the message itself. */
  async function forward(id: number, seq: number, to: ForwardTarget[]): Promise<Forwarded> {
    if (to.length === 0 || to.length > CHAT_FORWARD_MAX) return noneForwarded(to, CHAT_TEXT.failed);
    const asker = playerId;
    const answer = await ask('group-forward', { groupId: id, seq, to });
    if (!answer.ok || asker !== playerId) return noneForwarded(to, answer.error || CHAT_TEXT.failed);
    epoch += 1;
    // Both lists in one request, and this group if it was one of them
    void chat.poll();
    if (to.some((t) => 'groupId' in t && t.groupId === state.openId)) void refreshThread(state.openId!);
    return readForwarded(to, Array.isArray(answer.body.results) ? answer.body.results : []);
  }

  // --- what the player does. Each answers null, or what to tell the player ---
  /** The same clientId when it is tried again: one group, not two. */
  async function create(group: NewGroup): Promise<{ groupId: number } | { error: string }> {
    const answer = await ask('group-create', group);
    if (!answer.ok) return { error: answer.error };
    epoch += 1;
    await refreshList();
    return { groupId: answer.body.groupId };
  }
  async function setPrefs(id: number, patch: { mute?: MuteFor; pinned?: boolean; hidden?: boolean }): Promise<string | null> {
    const answer = await ask('group-prefs', { groupId: id, ...patch });
    if (!answer.ok) { if (answer.status === 404) lose(id); return answer.error; }
    epoch += 1;
    const { mute, ...rest } = patch;
    set({ groups: inGroupOrder(state.groups.map((g) => (g.groupId === id ? { ...g, ...rest, ...(mute ? { mutedUntil: answer.body.mutedUntil } : {}) } : g))) });
    return null;
  }
  async function leave(id: number): Promise<string | null> {
    const answer = await ask('group-leave', { groupId: id });
    if (!answer.ok && answer.status !== 404) return answer.error;
    // Nothing to tell of a group that is over
    if (state.openId === id) { shownOpen = null; close(); }
    lose(id);
    return null;
  }
  async function transfer(id: number, target: number): Promise<string | null> {
    const answer = await ask('group-transfer', { groupId: id, playerId: target });
    if (!answer.ok) { void refreshInfo(id); return answer.error; }
    epoch += 1;
    await refreshInfo(id);
    void refreshThread(id);
    return null;
  }
  /** added: they let friends add them. invited: they are asked first. */
  async function invite(id: number, target: number): Promise<{ done: 'added' | 'invited' } | { error: string; code?: string }> {
    const answer = await ask('group-invite', { groupId: id, playerId: target });
    if (!answer.ok) { if (answer.status === 404) lose(id); return { error: answer.error, code: answer.code }; }
    if (answer.body.added) { epoch += 1; void refreshInfo(id); void refreshThread(id); }
    return { done: answer.body.added ? 'added' : 'invited' };
  }

  /** Something the leader or an admin does to the group. The information is asked for again, also after a refusal: it was out of date. */
  async function manage(id: number, action: string, input: Record<string, any> = {}): Promise<{ body: any } | { error: string }> {
    const answer = await ask(action, { groupId: id, ...input });
    if (!answer.ok) {
      if (answer.code === 'GROUP_NOT_FOUND') lose(id); else void refreshInfo(id);
      return { error: answer.error };
    }
    epoch += 1;
    await refreshInfo(id);
    void refreshThread(id);
    return { body: answer.body };
  }
  const done = async (work: Promise<{ body: any } | { error: string }>): Promise<string | null> => { const r = await work; return 'error' in r ? r.error : null; };
  const update = (id: number, group: Partial<GroupShape & { description: string }>) => done(manage(id, 'group-update', group));
  const saveSettings = (id: number, settings: Partial<GroupSettings>) => done(manage(id, 'group-settings', settings));
  const setRole = (id: number, target: number, role: 'admin' | 'member') => done(manage(id, 'group-role', { playerId: target, role }));
  const setCoLeader = (id: number, target: number, on: boolean) => done(manage(id, 'group-co-leader', { playerId: target, on }));
  const muteMember = (id: number, target: number, hours: number) => done(manage(id, 'group-mute-member', { playerId: target, hours }));
  const remove = (id: number, target: number, ban = false) => done(manage(id, ban ? 'group-ban' : 'group-remove', { playerId: target }));
  const unban = (id: number, target: number) => done(manage(id, 'group-unban', { playerId: target }));
  const stopLink = (id: number) => done(manage(id, 'group-link-stop'));
  async function newLink(id: number, days: number | null): Promise<{ link: GroupLink } | { error: string }> {
    const r = await manage(id, 'group-link-new', { days });
    return 'error' in r ? r : { link: r.body.link };
  }
  async function destroy(id: number): Promise<string | null> {
    const answer = await ask('group-delete', { groupId: id });
    if (!answer.ok && answer.code !== 'GROUP_NOT_FOUND') { void refreshInfo(id); return answer.error; }
    // Nothing to tell of a group that is over
    if (state.openId === id) { shownOpen = null; close(); }
    lose(id);
    return null;
  }
  const answerRequest = (id: number, requestId: number, accept: boolean) => done(manage(id, 'group-request-answer', { requestId, accept }));

  /** One of the lists of the leader and the admins. Kept by its screen, not here. */
  async function look<T>(id: number, action: 'group-link' | 'group-requests' | 'group-banned', field: string): Promise<{ found: T } | { error: string }> {
    const answer = await ask(action, { groupId: String(id) }, 'GET');
    if (!answer.ok && answer.code === 'GROUP_NOT_FOUND') lose(id);
    return answer.ok ? { found: answer.body[field] } : { error: answer.error };
  }
  const loadLink = (id: number) => look<GroupLink | null>(id, 'group-link', 'link');
  const loadRequests = (id: number) => look<JoinRequest[]>(id, 'group-requests', 'requests');
  const loadBanned = (id: number) => look<ChatPlayer[]>(id, 'group-banned', 'banned');

  /** To the admins. Also from a group the player is out of: nothing here changes, whatever the answer. */
  async function report(id: number, about: ReportAbout, reason: string, note: string): Promise<{ ok: boolean; message: string }> {
    const answer = await ask('group-report', { groupId: id, ...about, reason, note });
    return { ok: answer.ok, message: answer.error };
  }
  const readPast = async <T,>(input: Record<string, string>, pick: (body: any) => T): Promise<{ found: T } | { error: string }> => {
    const answer = await ask('group-past', input, 'GET');
    return answer.ok ? { found: pick(answer.body) } : { error: answer.error };
  };
  const loadPast = () => readPast<PastGroup[]>({}, (body) => body.past ?? []);
  const loadPastGroup = (id: number) => readPast<PastGroupPage>({ groupId: String(id) }, (body) => body);
  /** The player blocked or unblocked somebody: what is loaded was read before it. */
  function blocksChanged() {
    if (!state.on) return;
    epoch += 1;
    revealed.clear();
    const id = state.openId;
    const open = id ? state.threads[id] : undefined;
    set({ threads: id && open ? { [id]: open.status === 'gone' ? open : { ...open, status: 'loading', messages: [], pinned: [], hasMore: false, loadingOlder: false } } : {} });
    if (id && open && open.status !== 'gone') void refreshThread(id);
    if (chat.getState().isOpen) void refreshList();
  }

  /** join false: what the link is for. true: in at once, or a request that an admin answers. */
  async function followLink(token: string, join: boolean): Promise<LinkLook | { error: string }> {
    const answer = await ask(join ? 'group-join' : 'group-link-preview', { token });
    // In: the list has it before it opens
    if (join && answer.ok && answer.body.status === 'member') { epoch += 1; await refreshList(); }
    return answer.ok ? answer.body : { error: answer.error };
  }
  /** The link that opened the app, for the first who asks: looking at it twice would count as two tries. */
  const linkTaken = (): string | null => { const token = state.linkAsked; if (token) set({ linkAsked: null }); return token; };

  async function loadInvites(): Promise<void> {
    if (state.invitesStatus === 'error') set({ invitesStatus: 'loading' });
    const answer = await fresh(() => ask('group-invites', {}, 'GET'));
    if (answer?.ok) set({ invitesStatus: 'ready', invites: answer.body.invites || [], inviteCount: (answer.body.invites || []).length, whoCanAdd: answer.body.whoCanAdd ?? 'ask', notify: answer.body.notify ?? null });
    else if (answer && state.invitesStatus !== 'ready') set({ invitesStatus: 'error' });
  }
  async function answerInvite(inviteId: number, accept: boolean): Promise<{ groupId?: number; error?: string }> {
    const answer = await ask('group-invite-answer', { inviteId, accept });
    // 410: it ended, or was taken back. Full, or in 20 groups already: it stays, and can be tried again
    if (answer.ok || answer.status === 410) {
      epoch += 1;
      const invites = state.invites.filter((i) => i.inviteId !== inviteId);
      set({ invites, inviteCount: invites.length });
    }
    if (!answer.ok) return { error: answer.error };
    if (accept) await refreshList();
    return { groupId: accept ? answer.body.groupId : undefined };
  }
  async function setWhoCanAdd(whoCanAdd: WhoCanAdd): Promise<string | null> {
    const before = state.whoCanAdd;
    set({ whoCanAdd });
    const answer = await ask('group-add-setting', { whoCanAdd });
    if (!answer.ok) { if (state.whoCanAdd === whoCanAdd) set({ whoCanAdd: before }); return answer.error; }
    epoch += 1;
    return null;
  }
  async function setNotify(notify: boolean): Promise<string | null> {
    const before = state.notify;
    set({ notify });
    const answer = await ask('group-add-setting', { notify });
    if (!answer.ok) { if (state.notify === notify) set({ notify: before }); return answer.error; }
    epoch += 1;
    return null;
  }
  const closeWarning = (id: number) => setThread(id, { warned: false });

  // --- opening ------------------------------------------------------------
  function open(id: number) {
    if (!state.on) return;
    // One of the two is open at a time. Closing the other also closes the group that was open
    chat.closeThread();
    const old = state.threads[id];
    const again = old && old.status !== 'error' && old.status !== 'gone';
    set({
      openId: id,
      threads: { ...state.threads, [id]: again ? { ...old, newFrom: null } : {
        groupId: id, status: 'loading', info: null, messages: [], hasMore: false, loadingOlder: false, myReadSeq: 0, newFrom: null, channel: null, warned: false, pinned: [], extras: false,
      } },
    });
    void refreshInfo(id);
    void poll();
  }
  function close() {
    const id = state.openId;
    if (!id) return;
    clearTimeout(timer);
    clearTimeout(signals.get(id));
    signals.delete(id);
    const threads = { ...state.threads };
    if (threads[id]?.status === 'gone') delete threads[id];
    set({ openId: null, threads });
    tellLeft();
  }
  /** Goes with the chat: hidden with it, and closed when a private conversation opens or the window closes. */
  function follow(c: ChatState) {
    if (state.on && !chatOpen(c)) { turnOff(); return; }
    if (state.openId && (!c.isOpen || c.openFriendId)) close();
  }
  chat.ride(rider);
  chat.subscribe(() => follow(chat.getState()));

  /** The signed-in player, or null. Before chatStore.start: its first list may bring the switch. */
  function start(id: string | number | null | undefined) {
    const next = id === null || id === undefined || id === '' ? null : String(id);
    if (next === playerId) return;
    playerId = next;
    refreshing.clear(); pumping.clear(); olderWork.clear(); reading.clear(); pictures.clear(); shelf.clear(); recordings.clear(); voices.clear();
    turnOff();
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    start, poll, changed, setLive, setOnline, refreshList, refreshInfo, open, close, send, sendAyah, sendPage, sendImage, openImage, sendVoice, openVoice, retry, discard, loadOlder, loadUntil, markRead, reveal,
    vote, closePoll, createPoll, react, pin, deleteForMe, deleteForAll, forward,
    create, setPrefs, leave, transfer, invite, loadInvites, answerInvite, setWhoCanAdd, setNotify, closeWarning, getDraft, setDraft,
    update, saveSettings, setRole, setCoLeader, muteMember, remove, unban, destroy, loadLink, newLink, stopLink, loadRequests, answerRequest, loadBanned,
    report, loadPast, loadPastGroup, blocksChanged,
    followLink, openFromLink, openLink, linkTaken, openRoute,
  };
}

export const groupStore = createGroupStore({
  ...browser, random: Math.random, tab: () => { try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; } },
}, chatStore);

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Opened by an invitation link: read now, before the first page rewrites the address
  const token = window.location?.pathname?.startsWith('/group') ? readGroupLink(window.location.pathname + window.location.hash) : null;
  if (token) groupStore.openFromLink(token);
  // A notification: the address of the page under the chat again, so that Back or a reload does not open it once more
  onAppRoute((route) => {
    if (!readGroupRoute(route)) return;
    groupStore.openRoute(route);
    if (!readGroupRoute(window.location.pathname + window.location.search)) return;
    let shown = 'home';
    try { shown = sessionStorage.getItem('current_app_view') || 'home'; } catch { /* the first page */ }
    setAddress(shown === 'home' ? '/' : `/${shown}`, shown);
  });
  window.addEventListener('online', () => groupStore.setOnline());
  // In the background: poll() finds the app inactive and stops. Back in front: at once.
  document.addEventListener('visibilitychange', () => void groupStore.poll());
}

export const useGroups = (): GroupsState => useSyncExternalStore(groupStore.subscribe, groupStore.getState, groupStore.getState);
