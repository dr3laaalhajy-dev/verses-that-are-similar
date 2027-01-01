/**
 * The challenge card in the app (step 4): its state on the device (src/lib/roomCards.ts), the way into the room,
 * what the bubble and the sheet of the waiting room show, and where its notifications lead. Offline.
 * Run: npm test
 */
import { test, describe, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CHAT_TEXT, chatStore, createChatStore } from '../src/lib/chatStore.ts';
import { groupStore } from '../src/lib/groupStore.ts';
import { CARD_FRIENDS_ONLY, CARD_OLD_MS, CARD_POLL_MS, createRoomCards, roomCards } from '../src/lib/roomCards.ts';
import { CARD_LABEL } from '../api/_lib/chatContent.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_100_000;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tick = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const ok = (body: any) => ({ ok: true, status: 200, error: '', body });
const no = (status: number, code?: string, error = 'مرفوض') => ({ ok: false, status, code, error, body: { code, error } });
const OPEN = { state: 'ok', expiresAt: new Date(NOW + 300_000).toISOString(), roomName: 'غرفة الفجر', gameMode: 'STANDARD', questionCount: 10, timePerQuestion: 30, players: 2, inside: false };

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW }));
afterEach(async () => { await tick(); mock.timers.reset(); });

function setup() {
  const server = { cards: {} as Record<string, any>, calls: [] as { action: string; input: any; method: string }[], answer: null as null | ((action: string, input: any) => any) };
  const env = { active: true };
  const store = createRoomCards({
    askCard: async (action: any, input: any, method = 'POST') => {
      server.calls.push({ action, input, method });
      const own = await server.answer?.(action, input);
      if (own) return own;
      if (action === 'card-state') return ok({ cards: input.ids.split(',').map((cardId: string) => ({ cardId, ...(server.cards[cardId] ?? { state: 'no_card' }) })) });
      return ok({ success: true, roomId: 'room-1' });
    },
  } as any, { isActive: () => env.active });
  const asked = () => server.calls.filter((c) => c.action === 'card-state').map((c) => c.input.ids.split(','));
  const later = async (ms: number) => { mock.timers.tick(ms); await tick(); };
  return { store, server, env, asked, later };
}

describe('the state of the cards', () => {
  test('the cards of a page go together, ten in a request; each one once', async () => {
    const { store, server, asked, later } = setup();
    for (let i = 1; i <= 12; i++) { server.cards[ID(i)] = OPEN; store.watch(ID(i)); }
    store.watch(ID(1));
    assert.equal(store.get(ID(1)).state, 'loading');
    await later(50);
    assert.deepEqual(asked().map((ids) => ids.length), [10, 2]);
    assert.equal(server.calls[0].method, 'GET');
    assert.deepEqual([store.get(ID(12)).state, store.get(ID(12)).roomName, store.get(ID(12)).players], ['ok', 'غرفة الفجر', 2]);
  });
  test('asked again only while one works; one that ended never again', async () => {
    const { store, server, asked, later } = setup();
    server.cards = { [ID(1)]: OPEN, [ID(2)]: { state: 'ended' }, [ID(3)]: { state: 'kicked' } };
    for (const i of [1, 2, 3]) store.watch(ID(i));
    await later(50); await later(CARD_POLL_MS);
    assert.deepEqual(asked(), [[ID(1), ID(2), ID(3)], [ID(1)]]);
    server.cards[ID(1)] = { state: 'ended' }; await later(CARD_POLL_MS);
    assert.equal(store.get(ID(1)).state, 'ended');
    const n = asked().length; await later(20 * CARD_POLL_MS); assert.equal(asked().length, n, 'quiet now');
    server.cards[ID(3)] = OPEN; await store.refresh(true);
    assert.deepEqual([asked().at(-1), store.get(ID(3)).state], [[ID(3)], 'ok'], 'the host pardoned the player: seen when the app is in front again');
  });
  test('off the screen or in the background: nothing is asked, and nothing of a player is kept for the next one', async () => {
    const { store, server, env, asked, later } = setup();
    server.cards[ID(1)] = { ...OPEN, inside: true };
    const stop = store.watch(ID(1)); await later(50); stop();
    assert.equal(store.get(ID(1)).state, 'loading');
    await later(10 * CARD_POLL_MS); assert.equal(asked().length, 1);
    env.active = false; store.watch(ID(1)); await later(10 * CARD_POLL_MS); assert.equal(asked().length, 1);
    env.active = true; await store.refresh(true); assert.equal(store.get(ID(1)).inside, true);
  });
  test('no connection: the button stays, and what was known stays; the challenges closed: said', async () => {
    const { store, server, later } = setup();
    server.answer = () => no(0); store.watch(ID(1)); await later(50);
    assert.equal(store.get(ID(1)).state, 'unknown');
    server.answer = null; server.cards[ID(1)] = OPEN; await later(CARD_POLL_MS); assert.equal(store.get(ID(1)).state, 'ok');
    server.answer = () => no(503); await later(CARD_POLL_MS); assert.equal(store.get(ID(1)).state, 'ok');
    server.answer = () => no(403, 'CARD_HIDDEN'); await later(CARD_POLL_MS); assert.equal(store.get(ID(1)).state, 'hidden');
  });
  test('a word this version does not know is not a working card', async () => {
    const { store, server, later } = setup();
    server.cards[ID(1)] = { state: 'later' }; store.watch(ID(1)); await later(50);
    assert.equal(store.get(ID(1)).state, 'unknown');
  });
});

describe('the press', () => {
  test('the number of the room; a second tap meanwhile does nothing', async () => {
    const { store, server } = setup();
    const both = await Promise.all([store.press(ID(1)), store.press(ID(1))]);
    assert.deepEqual(both, [{ roomId: 'room-1' }, null]);
    assert.deepEqual(server.calls, [{ action: 'card-press', input: { cardId: ID(1) }, method: 'POST' }]);
  });
  test('every refusal shows on the card, with the words of the server', async () => {
    const { store, server } = setup();
    for (const [code, state] of [['CARD_ENDED', 'ended'], ['CARD_KICKED', 'kicked'], ['CARD_NOT_FOUND', 'no_card'], ['GROUP_SUSPENDED', 'suspended'], ['CARD_HIDDEN', 'hidden'], ['GROUPS_HIDDEN', 'no_card']] as const) {
      server.answer = () => no(403, code, `نص ${code}`);
      assert.deepEqual([await store.press(ID(1)), store.get(ID(1)).state], [{ error: `نص ${code}` }, state]);
    }
    server.answer = () => no(503, 'CARD_ROOM_BUSY', 'الغرفة مشغولة');
    assert.deepEqual([await store.press(ID(2)), store.get(ID(2)).state], [{ error: 'الغرفة مشغولة' }, 'loading'], 'busy is not an end');
  });
  test('an answer asked for before the press does not bring the button back', async () => {
    const { store, server, later } = setup();
    let go = () => {}; const wait = new Promise<void>((r) => { go = r; });
    server.answer = async (action) => { if (action === 'card-press') return no(403, 'CARD_KICKED'); await wait; return ok({ cards: [{ cardId: ID(1), ...OPEN }] }); };
    store.watch(ID(1)); await later(50);
    await store.press(ID(1)); go(); await tick();
    assert.equal(store.get(ID(1)).state, 'kicked');
  });
});

describe('sending', () => {
  test('only the room, the target and the number of the request go', async () => {
    const { store, server } = setup();
    assert.deepEqual(await store.send('r1', { friendId: 3 }, 'c1'), { ok: true });
    await store.send('r1', { groupId: 5 }, 'c2');
    assert.deepEqual(server.calls.map((c) => c.input), [{ roomId: 'r1', clientId: 'c1', friendId: 3 }, { roomId: 'r1', clientId: 'c2', groupId: 5 }]);
  });
  test('what is refused for the room is told once; what is refused for one target, beside it', async () => {
    const { store, server } = setup();
    const refused = async (code: string) => { server.answer = () => no(403, code, `نص ${code}`); return store.send('r1', { friendId: 3 }, 'c'); };
    for (const code of ['CARD_ROOM_ENDED', 'CARD_NOT_HOST', 'CARD_HIDDEN']) assert.deepEqual(await refused(code), { ok: false, error: `نص ${code}`, about: 'all', over: true });
    assert.deepEqual(await refused('CARD_RATE_LIMIT'), { ok: false, error: 'نص CARD_RATE_LIMIT', about: 'all', over: false }, 'it can be tried after a while');
    for (const code of ['GROUP_MUTED', 'GROUP_ADMINS_ONLY', 'GROUP_SLOW_MODE', 'GROUP_SUSPENDED', 'CHAT_BLOCKED_BY_ME']) assert.deepEqual(await refused(code), { ok: false, error: `نص ${code}` });
    assert.deepEqual(await refused('CHAT_NOT_ALLOWED'), { ok: false, error: CARD_FRIENDS_ONLY });
    assert.doesNotMatch(CARD_FRIENDS_ONLY, /حظر/, 'a block is not told');
  });
  test('through the chat: the list is read again after a card was sent, and only then; hidden, nothing is asked', async () => {
    const calls: string[] = []; let refuse = false;
    const chat = createChatStore({
      fetch: async (url: string, init?: RequestInit) => {
        const { action } = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
        calls.push(action);
        const bad = refuse && action === 'card-send';
        return { ok: !bad, status: bad ? 429 : 200, json: async () => (bad ? { code: 'CARD_RATE_LIMIT', error: 'انتظر' } : { conversations: [], cards: [] }) } as any;
      },
      storage: () => null, hasToken: () => true, isActive: () => true, isOnline: () => true,
    });
    assert.equal((await chat.askCard('card-send', {})).ok, false); assert.deepEqual(calls, []);
    chat.allow(true); chat.start(1); await tick(); calls.length = 0;
    await chat.askCard('card-send', {}); await tick(); assert.deepEqual(calls, ['card-send', 'chat-list']);
    await chat.askCard('card-state', { ids: 'x' }, 'GET'); await tick(); assert.equal(calls.length, 3);
    refuse = true; const answer = await chat.askCard('card-send', {}); await tick();
    assert.deepEqual([answer.code, answer.error, calls.length], ['CARD_RATE_LIMIT', 'انتظر', 4]);
    chat.start(null);
  });
});

describe('the screens', () => {
  const PLAYERS: any = { 1: { id: 1, name: 'أحمد' }, 2: { id: 2, name: 'سعد' } };
  const toasts: string[] = [];
  const app: any = {
    view: 'home', playerId: 1, blockedPlayers: [], systemSettings: {}, librarySettings: {}, handleOpenPlayerProfile() {}, room: null,
    setIsFriendsModalOpen() {}, handleClosePlayerProfile() {}, handleJoinV1() {},
  };
  let G: any; let C: any; let B: any; let S: any; let W: any; let J: any; let R: any;
  before(async () => {
    const toast = { error: (t: string) => toasts.push(t), success() {}, info() {} };
    mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast } });
    mock.module('../src/pages/GroupCreatePage', { namedExports: { GroupCreatePage: () => null } });
    mock.module('../src/services/supabase', { namedExports: { supabase: {} }, defaultExport: {} });
    [G, C, B, S, R, J, W] = await Promise.all([
      import('../src/components/chat/GroupThread.tsx'), import('../src/components/chat/ChatThread.tsx'), import('../src/components/chat/MessageBubble.tsx'),
      import('../src/components/room/SendCardSheet.tsx'), import('../src/components/chat/RoomCard.tsx'), import('../src/lib/chatChallenge.ts'), import('../src/pages/GroupWaitingPage.tsx'),
    ]);
  });
  const chat0 = chatStore.getState(); const group0 = groupStore.getState();
  const show = (Comp: any, props: any, view: any = OPEN, more: { groups?: any; chat?: any } = {}) => {
    const mocks = [
      mock.method(chatStore, 'getState', () => ({ ...chat0, on: true, visible: true, isOpen: true, listStatus: 'ready', extras: true, ...more.chat })),
      mock.method(groupStore, 'getState', () => ({ ...group0, on: true, listStatus: 'ready', players: PLAYERS, ...more.groups })),
      mock.method(roomCards, 'get', () => view),
    ];
    try { return renderToStaticMarkup(React.createElement(Comp, props)); } finally { mocks.forEach((m) => m.mock.restore()); }
  };
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const sentAt = new Date(NOW - 60_000).toISOString();
  const card = (view: any, over: any = {}) => show(R.RoomCard, { id: ID(1), host: 'سعد', mine: false, sentAt, onJoin() {}, ...over }, view);
  const has = (html: string) => (/<button/.test(html) ? plain(html).match(/انضمام|العودة إلى الغرفة/)?.[0] : null);

  test('one that works: who calls, what it is of, until when, and the button', () => {
    const text = plain(card(OPEN));
    for (const words of ['دعوة إلى تحدٍّ', 'المضيف: سعد', 'غرفة الفجر', 'المتشابهات', '10 أسئلة', '30 ثانية للسؤال', 'لاعبان في الغرفة', 'متاحة حتى']) assert.ok(text.includes(words), words);
    assert.equal(has(card(OPEN)), 'انضمام');
    assert.ok(plain(card(OPEN, { mine: true })).includes('أنت المضيف'));
  });
  test('the other states: each with its words, and no button', () => {
    for (const [state, words] of [['ended', 'انتهت هذه الدعوة'], ['kicked', 'أُخرجت من هذه الغرفة'], ['suspended', 'المجموعة موقوفة من الإدارة'], ['no_card', 'هذه الدعوة غير متاحة'], ['hidden', 'التحدي الجماعي غير متاح حالياً']]) {
      const html = card({ state });
      assert.ok(plain(html).includes(words), state); assert.equal(has(html), null, state);
    }
    assert.match(card({ state: 'loading' }), /<button[^>]* disabled=""/);
    assert.equal(has(card({ state: 'unknown' })), 'انضمام'); assert.doesNotMatch(card({ state: 'unknown' }), /<button[^>]* disabled=""/);
  });
  test('the player is in it: said; a way back only when the room is not on the screen', () => {
    const inside = { ...OPEN, inside: true };
    assert.ok(plain(card(inside, { inRoom: true })).includes('أنت فيها الآن')); assert.equal(has(card(inside, { inRoom: true })), null);
    assert.equal(has(card(inside)), 'العودة إلى الغرفة');
    assert.equal(has(card(OPEN, { inRoom: true })), 'انضمام', 'in another room');
  });
  test('an old message ended without asking the server', () => {
    const html = card(OPEN, { sentAt: new Date(NOW - CARD_OLD_MS - 1).toISOString() });
    assert.match(html, /data-room-card="ended"/);
  });
  test('the names are only text', () => { assert.doesNotMatch(card({ ...OPEN, roomName: '<img src=x>' }, { host: '<b>x' }), /<img|<b>/); });

  const bubble = (over: any) => show(B.MessageBubble, { id: '1', body: CARD_LABEL, mine: false, time: '1', joined: false, onMenu() {}, card: ID(1), cardHost: 'سعد', sentAt, onCard() {}, ...over });
  test('the bubble: deleted, nothing of the card; choosing messages, no button in it; without a card, the words as ever', () => {
    assert.match(bubble({}), /data-room-card="ok"/);
    assert.doesNotMatch(bubble({ deleted: true, body: '' }), /data-room-card/);
    assert.doesNotMatch(bubble({ selected: false }), /انضمام/);
    const old = bubble({ card: undefined });
    assert.ok(!old.includes('data-room-card') && plain(old).includes(CARD_LABEL));
  });
  test('in a private chat and in a group, with the name of who sent it', () => {
    const m = (senderId: number) => ({ seq: 2, kind: 'text', senderId, mine: senderId === 1, body: CARD_LABEL, card: ID(1), createdAt: sentAt });
    const thread = { groupId: 5, status: 'ready', info: null, messages: [m(2)], hasMore: false, loadingOlder: false, myReadSeq: 0, newFrom: 0, channel: 'k', warned: false, pinned: [], extras: true };
    const group = { groupId: 5, name: 'حلقة', icon: 1, color: 1, role: 'member', members: 2, unread: 0, activeAt: sentAt, lastMessage: null };
    assert.match(plain(show(G.GroupThread, { thread, outgoing: [], onBack() {} }, OPEN, { groups: { groups: [group] } })), /المضيف: سعد/);
    assert.match(plain(show(G.GroupThread, { thread: { ...thread, messages: [m(1)] }, outgoing: [], onBack() {} }, OPEN, { groups: { groups: [group] } })), /أنت المضيف/);
    const chat = { player: PLAYERS[2], conversationId: 7, status: 'ready', messages: [m(2)], hasMore: false, loadingOlder: false, myReadSeq: 0, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true, warned: false, newFrom: 0, channel: null };
    assert.match(plain(show(C.ChatThread, { thread: chat, outgoing: [], onBack() {} })), /المضيف: سعد/);
  });
  test('no forwarding in either menu', () => {
    assert.match(read('src/components/chat/ChatThread.tsx'), /if \(!item\.card && item\.seq !== null[^\n]*label: 'إعادة توجيه'/);
    assert.match(read('src/components/chat/GroupThread.tsx'), /\.\.\.\(!item\.card && canReact[^\n]*label: 'إعادة توجيه'/);
    for (const f of ['ChatThread', 'GroupThread']) assert.equal(read(`src/components/chat/${f}.tsx`).match(/label: 'إعادة توجيه'/g)!.length, 1);
    assert.doesNotMatch(read('src/components/chat/RoomCard.tsx'), /توجيه/);
  });

  test('joining: the server first, then the chat closes and the app enters by its own join with the invitation', async () => {
    const steps: any[] = [];
    let answer: any = { roomId: 'room-1' };
    const press = mock.method(roomCards, 'press', async (id: string) => { steps.push(['press', id]); return answer; });
    const close = mock.method(chatStore, 'close', () => { steps.push(['close']); });
    const now = { ...app, handleJoinV1: (...a: any[]) => { steps.push(['join', ...a]); } };
    try {
      await J.joinByCard(() => now, ID(1));
      assert.deepEqual(steps, [['press', ID(1)], ['close'], ['join', 'room-1', undefined, { viaInvite: true }]]);
      for (const refused of [{ error: 'انتهت هذه الدعوة' }, null]) { steps.length = 0; answer = refused; await J.joinByCard(() => now, ID(1)); assert.deepEqual(steps, [['press', ID(1)]]); }
      assert.equal(toasts.at(-1), 'انتهت هذه الدعوة');
      steps.length = 0; answer = { roomId: 'room-1' };
      await J.joinByCard(() => ({ ...now, view: 'group_game' }), ID(1)); assert.deepEqual(steps, [], 'in another room: nothing is asked');
      let n = 0; await J.joinByCard(() => (n++ ? { ...now, view: 'group_waiting' } : now), ID(1)); assert.deepEqual(steps, [['press', ID(1)]], 'entered another one meanwhile');
    } finally { press.mock.restore(); close.mock.restore(); }
  });

  const g = (groupId: number, name: string, over: any = {}) => ({ groupId, name, icon: 1, color: 1, role: 'member', members: 3, unread: 0, activeAt: sentAt, lastMessage: null, ...over });
  const sheet = (groups: any, over: any = {}) => show(S.SendCardSheet, { roomId: 'r1', insideIds: ['1'], onClose() {}, friends: [PLAYERS[2]], ...over }, OPEN, { groups });
  test('the sheet: my groups and my friends, each with a button; who is in the room has none', () => {
    const html = sheet({ groups: [g(5, 'حلقة الفجر'), g(6, 'موقوفة', { suspended: true })] });
    assert.deepEqual([...html.matchAll(/data-card-target="(-?\d+)"/g)].map((m) => m[1]), ['-5', '2']);
    assert.match(html, /aria-label="إرسال الدعوة إلى حلقة الفجر"[\s\S]*aria-label="إرسال الدعوة إلى سعد"/);
    const inside = sheet({ groups: [] }, { insideIds: ['1', '2'] });
    assert.ok(plain(inside).includes('في الغرفة')); assert.doesNotMatch(inside, /إرسال الدعوة إلى سعد/);
    assert.doesNotMatch(sheet({ on: false, groups: [g(5, 'حلقة الفجر')] }), /مجموعة|المجموعات<|حلقة/);
    assert.ok(!sheet({ groups: [] }, { friends: [{ id: 9, name: 'محظور' }] }).includes('لا يوجد أصدقاء'));
  });
  test('the waiting room: the button for the host alone, and not while the chat or the challenges are hidden', () => {
    const page = (host: number, chat: any = {}, settings: any = {}) => {
      app.systemSettings = settings;
      const g = globalThis as any; const none = { getItem: () => null, setItem() {}, removeItem() {} };
      const had = [g.localStorage, g.sessionStorage]; Object.assign(g, { localStorage: none, sessionStorage: none });
      const room = { id: 'r1', code: 'AB12', name: 'غرفة', status: 'WAITING', player1Id: host, player1: { id: host, name: PLAYERS[host].name }, participants: [{ id: 1, name: 'أحمد' }, { id: 2, name: 'سعد' }] };
      try { return show(W.GroupWaitingPage, { room, playerUsername: 'u1', playerName: 'أحمد', handleStartRoomV1() {}, v1IsStartingRoom: false, handleCancelRoomByHost() {}, setView() {}, setRoom() {} }, OPEN, { chat }); } finally { app.systemSettings = {}; [g.localStorage, g.sessionStorage] = had; }
    };
    assert.match(page(1), /data-waiting-action="card"[\s\S]*دعوة إلى التحدي/); assert.match(page(1), /data-waiting-action="invite"/);
    assert.doesNotMatch(page(2), /data-waiting-action="card"/);
    assert.doesNotMatch(page(1, { on: false }), /data-waiting-action="card"/);
    assert.doesNotMatch(page(1, {}, { hideGroupChallenge: true }), /data-waiting-action="card"/);
  });

  test('no faces, stars or six-sided shapes; both colours of the app; nothing left to right', () => {
    for (const f of ['src/components/chat/RoomCard.tsx', 'src/components/room/SendCardSheet.tsx', 'src/lib/roomCards.ts']) {
      const src = read(f);
      assert.doesNotMatch(src, /\p{Extended_Pictographic}/u, f);
      assert.doesNotMatch(src, /Hexagon|Star\b|Sparkle|Triangle|<svg|polygon|clip-path/i, f);
      assert.doesNotMatch(src, /@capacitor/, f);
    }
    for (const f of ['src/components/chat/RoomCard.tsx', 'src/components/room/SendCardSheet.tsx']) assert.match(read(f), /dark:/);
  });
});

describe('the notifications', () => {
  test('of a friend: the conversation with the host, also from a closed app', async () => {
    const { getNotificationTargetRoute } = await import('../src/lib/notificationRouting.ts');
    assert.equal(getNotificationTargetRoute({ id: '1', title: 'متين', body: 'صديقك سورة يدعوك إلى التحدي', created_at: '', metadata: { type: 'CHAT_CARD', route: '/friends?chat=2' } }), '/friends?chat=2');
    assert.match(read('api/_lib/roomCards.ts'), /const route = `\/friends\?chat=\$\{hostId\}`/);
    const context = read('src/contexts/AppContext.tsx');
    const { readPlace } = await import('../src/lib/appPlaces.ts');
    assert.deepEqual(readPlace('/friends?chat=2'), { kind: 'chat', friend: 2 });
    assert.match(context, /case 'chat':[\s\S]{0,80}chatStore\.openFromLink\(place\.friend \?\? 'list'\)/);
    const chat = createChatStore({
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ conversations: [{ conversationId: 7, player: { id: 2, name: 'سعد' }, unread: 1, otherDeliveredSeq: 0, otherReadSeq: 0, lastMessage: { seq: 1, mine: false, body: CARD_LABEL, card: ID(1), createdAt: new Date(NOW).toISOString() } }], messages: [], hasMore: false, myReadSeq: 0 }) }) as any,
      storage: () => null, hasToken: () => true, isActive: () => true, isOnline: () => true,
    });
    chat.openFromLink(2); chat.allow(true); chat.start(1); await tick();
    assert.deepEqual([chat.getState().isOpen, chat.getState().openFriendId], [true, 2]);
    chat.start(null);
  });
  test('of a group: the group, with its address or by its words alone', async () => {
    const { getNotificationTargetRoute } = await import('../src/lib/notificationRouting.ts');
    const T = await import('../api/_lib/groupNotificationText.ts');
    const text = T.groupCardText('خالد', 'أذكار الصباح & سورة');
    const item = { id: '1', ...text, created_at: '' };
    assert.deepEqual(T.readGroupRoute(getNotificationTargetRoute({ ...item, target_url: '/group?open=5' })!), { id: 5 });
    assert.deepEqual(T.readGroupRoute(getNotificationTargetRoute(item)!), { name: 'أذكار الصباح & سورة' });
  });
});

test('no connection has words of its own', () => { assert.match(CHAT_TEXT.noConnection, /الاتصال/); });
