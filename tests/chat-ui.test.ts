/**
 * Chat between friends, phase 2: the state of the app (src/lib/chatStore.ts) against a small fake
 * server, the dates, and what the bubbles and the windows show. Offline.
 * Run: npm test
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CHAT_TEXT, chatStore, LIST_POLL_MS, THREAD_POLL_MS, chatErrorText, createChatStore, inOrder, isMuted, liveChannels, mergeNewestPage, messageStatus, unreadTotal,
} from '../src/lib/chatStore.ts';
import { dayLabel, listTimeLabel, muteLabel, timeLabel } from '../src/components/chat/chatFormat.ts';
import { challengeText, joinChallenge, readChallenge, sendWaitingInvite, startChallenge } from '../src/lib/chatChallenge.ts';
import { MessageBubble } from '../src/components/chat/MessageBubble.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const CHANNEL = 'chat-secret';
const BOB = { id: 2, name: 'Bob', username: 'bob' };
const msg = (seq: number, mine = false, body = `m${seq}`) => ({ seq, mine, body, createdAt: new Date(1_800_000_000_000 + seq * 1000).toISOString() });
const tick = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** One conversation (7) with Bob, as api/_lib/chat.ts answers. */
function setup(over: Record<string, any> = {}) {
  const saved = new Map<string, string>();
  const server = {
    messages: [] as ReturnType<typeof msg>[], exists: true, myReadSeq: 0, delivered: 0, read: 0 as number | null, canSend: true, blocked: false, extras: false,
    calls: [] as { action: string; input: any }[], ids: new Map<string, any>(),
    fail: {} as Record<string, () => Promise<any> | any>,
  };
  const env = { active: true, online: true, token: true };
  const answer = (action: string, i: any): [number, any] => {
    const last = server.messages.at(-1);
    switch (action) {
      case 'chat-list':
        return [200, { conversations: !server.exists || !last ? [] : [{
          conversationId: 7, player: BOB, lastMessage: last, unread: server.messages.filter((m) => !m.mine && m.seq > server.myReadSeq).length,
          otherDeliveredSeq: server.delivered, otherReadSeq: server.read,
        }], ...(server.blocked ? { blockedIds: [2] } : {}) }];
      case 'chat-messages': {
        const all = server.messages.filter((m) => !i.before || m.seq < Number(i.before));
        if (i.until) return [200, { conversationId: 7, messages: all.filter((m) => m.seq >= Number(i.until)), hasMore: true, channel: CHANNEL, myReadSeq: server.myReadSeq, canSend: true }];
        return [200, { conversationId: 7, messages: all.slice(-30), hasMore: all.length > 30, myReadSeq: server.myReadSeq, otherDeliveredSeq: server.delivered, otherReadSeq: server.read, canSend: server.canSend, channel: CHANNEL, extras: server.extras }];
      }
      case 'chat-send': {
        const duplicate = server.ids.has(i.clientId);
        if (!duplicate) {
          const m = msg((last?.seq ?? 0) + 1, true, i.body);
          server.ids.set(i.clientId, m); server.messages.push(m); server.exists = true;
        }
        return [200, { conversationId: 7, message: server.ids.get(i.clientId), duplicate, ...(i.body.includes('سيئة') ? { warning: 'insult' } : {}) }];
      }
      case 'chat-read': server.myReadSeq = i.seq; return [200, { success: true }];
      case 'chat-delete-for-me': server.messages = server.messages.filter((m) => !i.seqs.includes(m.seq)); return [200, { success: true }];
      case 'chat-delete-for-all': server.messages = server.messages.map((m) => (m.seq === i.seq ? { ...m, body: '', deleted: true } : m)); return [200, { success: true }];
      case 'chat-react': server.messages = server.messages.map((m) => (m.seq === i.seq ? { ...m, reaction: i.reaction } : m)); return [200, { success: true }];
      case 'chat-prefs': return [200, { success: true, ...(i.mute ? { mutedUntil: i.mute === 'off' ? null : '9999-12-31T00:00:00.000Z' } : {}) }];
      case 'chat-block': server.blocked = i.blocked; return [200, { success: true, blocked: i.blocked }];
      case 'chat-report': return [200, { success: true }];
      default: server.messages = []; return [200, { success: true }];
    }
  };
  const store = createChatStore({
    fetch: async (url, init) => {
      const input = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
      const { action } = input;
      server.calls.push({ action, input });
      const failure = await server.fail[action]?.();
      const [status, body] = failure ?? answer(action, input);
      return { ok: status < 400, status, json: async () => { if (body === undefined) throw new Error('not JSON'); return structuredClone(body); } } as any;
    },
    storage: () => ({ getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) }),
    hasToken: () => env.token, isActive: () => env.active, isOnline: () => env.online, ...over,
  });
  store.allow(true);
  const count = (action: string) => server.calls.filter((c) => c.action === action).length;
  return { store, server, env, saved, count, bob: () => store.getState().threads[2], out: () => store.getState().outbox[2] ?? [] };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_100_000 }));
afterEach(() => mock.timers.reset());

describe('the switch', () => {
  test('hidden until the server answers; hidden again when it says so, whatever is open', async () => {
    const { store, server, count } = setup();
    server.messages = [msg(1)];
    server.fail['chat-list'] = () => [403, { code: 'CHAT_HIDDEN', error: 'المحادثات غير متاحة حالياً' }];
    store.start(1); await tick();
    assert.equal(store.getState().visible, false);
    assert.equal(unreadTotal(store.getState()), 0);
    mock.timers.tick(THREAD_POLL_MS + LIST_POLL_MS); await tick();
    assert.equal(count('chat-list'), 1, 'not asked every minute while hidden');
    mock.timers.tick(60 * LIST_POLL_MS); await tick(); await store.poll();
    assert.equal(count('chat-list'), 1, 'nor later, nor when the app is in front again');
    delete server.fail['chat-list'];
    store.allow(true); await tick();
    assert.equal(store.getState().visible, true);
    store.openThread(BOB); await tick();
    server.fail['chat-messages'] = () => [403, { code: 'CHAT_HIDDEN' }];
    await store.poll();
    const s = store.getState();
    assert.deepEqual([s.visible, s.isOpen, s.openFriendId, s.conversations], [false, false, null, []]);
  });

  test('shown last time: shown at once on the next start, until the server or the switch says no', async () => {
    const first = setup(); first.store.start(1); await tick();
    const again = (over = {}) => setup({ storage: () => ({ getItem: (k: string) => first.saved.get(k) ?? null, setItem: (k: string, v: string) => void first.saved.set(k, v), removeItem: (k: string) => void first.saved.delete(k) }), ...over });
    const next = again(); next.store.start(1);
    assert.equal(next.store.getState().visible, true, 'before any answer');
    const out = again({ hasToken: () => false }); out.store.start(1);
    assert.equal(out.store.getState().visible, false, 'not without a session');
    await tick();
    next.store.allow(false);
    const off = again(); off.store.start(1);
    assert.equal(off.store.getState().visible, false, 'switched off: forgotten');
    await tick();
    const refused = again(); refused.server.fail['chat-list'] = () => [403, { code: 'CHAT_HIDDEN' }];
    refused.store.start(1); assert.equal(refused.store.getState().visible, true);
    await tick(); assert.equal(refused.store.getState().visible, false);
    assert.equal(first.saved.has('matin_chat_shown'), false);
  });

  test('a failed or tokenless start shows nothing', async () => {
    const a = setup(); a.server.fail['chat-list'] = () => { throw new Error('network'); };
    a.store.start(1); await tick();
    assert.equal(a.store.getState().visible, false);
    const b = setup(); b.env.token = false;
    b.store.start(1); await tick();
    assert.equal(b.server.calls.length, 0);
  });
});

describe('polling', () => {
  test('60 seconds outside a conversation, 10 inside, none in the background', async () => {
    const { store, server, env, count } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick();
    assert.equal(count('chat-list'), 1);
    mock.timers.tick(LIST_POLL_MS - 1); await tick(); assert.equal(count('chat-list'), 1);
    mock.timers.tick(1); await tick(); assert.equal(count('chat-list'), 2);
    store.openThread(BOB); await tick(); assert.equal(count('chat-messages'), 1);
    mock.timers.tick(THREAD_POLL_MS); await tick(); assert.equal(count('chat-messages'), 2);
    env.active = false;
    mock.timers.tick(THREAD_POLL_MS); await tick();
    const quiet = server.calls.length;
    mock.timers.tick(10 * LIST_POLL_MS); await tick();
    assert.equal(server.calls.length, quiet);
    env.active = true; await store.poll();
    assert.equal(count('chat-messages'), 3, 'at once when back');
    store.close();
    mock.timers.tick(THREAD_POLL_MS); await tick(); assert.equal(count('chat-messages'), 3);
  });

  test('another player starts from nothing; signing out stops', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    store.start(9);
    assert.deepEqual([store.getState().threads, store.getState().conversations, store.getState().isOpen], [{}, [], false]);
    await tick(); store.start(null);
    const quiet = server.calls.length;
    mock.timers.tick(20 * LIST_POLL_MS); await tick();
    assert.equal(server.calls.length, quiet);
  });
});

describe('sending', () => {
  test('shown at once, then sent; the first message to a friend makes the conversation', async () => {
    const { store, server, out, bob } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.deepEqual([bob().status, bob().conversationId], ['ready', null]);
    const sent = store.send(2, '  سلام  ');
    assert.deepEqual(out().map((m) => [m.body, m.state]), [['سلام', 'sending']]);
    await sent; await tick();
    assert.deepEqual([out(), bob().conversationId, bob().messages.map((m) => m.body)], [[], 7, ['سلام']]);
    assert.equal(store.getState().conversations[0].lastMessage.body, 'سلام');
    assert.equal(server.messages.length, 1);
  });

  test('order is kept, one at a time', async () => {
    const { store, server } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    store.send(2, 'a'); store.send(2, 'b'); await store.send(2, 'c');
    assert.deepEqual(server.messages.map((m) => m.body), ['a', 'b', 'c']);
  });

  test('saved but the answer was lost: trying again sends the same number, one message', async () => {
    const { store, server, out, bob } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    let lost = true;
    server.fail['chat-send'] = () => {
      if (!lost) return undefined;
      lost = false;
      const { clientId, body } = server.calls.at(-1)!.input;
      const m = msg(1, true, body); server.ids.set(clientId, m); server.messages.push(m);
      throw new Error('network');
    };
    await store.send(2, 'مرة'); await tick();
    assert.deepEqual([out()[0].state, out()[0].error], ['failed', CHAT_TEXT.noConnection]);
    await store.retry(2, out()[0].clientId); await tick();
    assert.deepEqual([out(), bob().messages.map((m) => m.body), server.messages.length], [[], ['مرة'], 1]);
  });

  test('refused by the server: its own words under the message, which stays', async () => {
    const { store, server, out } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    server.fail['chat-send'] = () => [403, { code: 'CHAT_NOT_ALLOWED', error: 'لا يمكن إرسال الرسالة إلى هذا اللاعب' }];
    await store.send(2, 'x');
    assert.deepEqual([out()[0].state, out()[0].error], ['failed', 'لا يمكن إرسال الرسالة إلى هذا اللاعب']);
    store.discard(2, out()[0].clientId);
    assert.deepEqual(out(), []);
  });

  test('no connection: waits, and goes by itself when it is back', async () => {
    const { store, server, env, out } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    env.online = false; store.setOnline();
    await store.send(2, 'لاحقاً');
    assert.deepEqual([store.getState().online, out()[0].state, server.messages.length], [false, 'waiting', 0]);
    env.online = true; store.setOnline(); await tick();
    assert.deepEqual([out(), server.messages.map((m) => m.body)], [[], ['لاحقاً']]);
  });

  test('empty or over 1000 characters: not sent', async () => {
    const { store, count } = setup();
    store.start(1); await tick();
    await store.send(2, '  \n '); await store.send(2, 'ا'.repeat(1001));
    assert.equal(count('chat-send'), 0);
    await store.send(2, '\u{1F54B}'.repeat(1000));
    assert.equal(count('chat-send'), 1);
  });

  test('a poll answered while a message is on its way does not show it twice', async () => {
    const { store, server, out, bob } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    let release!: () => void;
    server.fail['chat-send'] = () => new Promise<void>((r) => { release = r; });
    const sent = store.send(2, 'x'); await tick();
    server.messages.push(msg(2, true, 'x')); // already saved, the answer is not here yet
    await store.poll();
    assert.equal(bob().messages.length + out().length, 2);
    server.messages.pop(); release(); await sent; await tick();
    assert.deepEqual([bob().messages.map((m) => m.seq), out()], [[1, 2], []]);
  });
});

describe('kept on this device', () => {
  test('a draft for each conversation and each player, gone after sending', async () => {
    const { store } = setup();
    store.start(1); await tick();
    store.setDraft(2, 'مسودة'); store.setDraft(3, 'أخرى');
    store.start(9); assert.equal(store.getDraft(2), '');
    store.start(1); assert.deepEqual([store.getDraft(2), store.getDraft(3)], ['مسودة', 'أخرى']);
    await store.send(2, 'مسودة');
    assert.deepEqual([store.getDraft(2), store.getDraft(3)], ['', 'أخرى']);
  });

  test('closed before it was sent: shown as not sent, never sent by itself', async () => {
    const { store, server, env, out, count } = setup();
    store.start(1); await tick(); env.online = false; await store.send(2, 'باقية');
    const id = out()[0].clientId;
    env.online = true; store.start(null); store.start(1); await tick();
    assert.deepEqual([out()[0].state, out()[0].body, count('chat-send')], ['failed', 'باقية', 0]);
    await store.retry(2, id);
    assert.deepEqual([server.messages.length, server.ids.has(id)], [1, true]);
  });
});

describe('reading', () => {
  test('older pages join what is loaded, once', async () => {
    const { store, server, bob, count } = setup();
    server.messages = Array.from({ length: 65 }, (_, i) => msg(i + 1));
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.deepEqual([bob().messages[0].seq, bob().messages.length, bob().hasMore], [36, 30, true]);
    await Promise.all([store.loadOlder(2), store.loadOlder(2)]);
    assert.equal(count('chat-messages'), 2);
    await store.poll();
    assert.deepEqual([bob().messages[0].seq, bob().messages.length, bob().hasMore], [6, 60, true], 'a poll keeps them');
    await store.loadOlder(2);
    assert.deepEqual([bob().messages.length, bob().hasMore], [65, false]);
  });

  test('the newest page over the loaded ones: deleted ones go, a gap starts again', () => {
    assert.deepEqual(mergeNewestPage([msg(1), msg(2), msg(3)], false, [msg(2), msg(4)], true).messages.map((m) => m.seq), [1, 2, 4]);
    assert.deepEqual(mergeNewestPage([msg(1), msg(2)], false, [msg(40), msg(41)], true), { messages: [msg(40), msg(41)], hasMore: true });
    assert.deepEqual(mergeNewestPage([msg(1)], true, [], false), { messages: [], hasMore: false });
  });

  test('read once at the end: the count goes to zero at once and stays; not in the background', async () => {
    const { store, server, env, count } = setup();
    server.messages = [msg(1), msg(2)];
    store.start(1); await tick();
    assert.equal(unreadTotal(store.getState()), 2);
    store.openThread(BOB); await tick();
    env.active = false; await store.markRead(2); assert.equal(count('chat-read'), 0);
    env.active = true;
    const reading = store.markRead(2);
    assert.equal(unreadTotal(store.getState()), 0);
    await reading; await store.markRead(2);
    assert.deepEqual([count('chat-read'), server.myReadSeq], [1, 2]);
    server.messages.push(msg(3)); store.close(); await tick();
    mock.timers.tick(LIST_POLL_MS); await tick();
    assert.equal(unreadTotal(store.getState()), 1);
  });

  test('sent, delivered, read; a hidden "read" stays delivered', () => {
    assert.deepEqual([messageStatus(3, 1, 0), messageStatus(3, 3, 2), messageStatus(3, 3, 3), messageStatus(3, 3, null)], ['sent', 'delivered', 'read', 'delivered']);
  });
});

describe('deleting', () => {
  test('an answer asked for before the delete does not bring the message back', async () => {
    const { store, server, bob } = setup();
    server.messages = [msg(1), msg(2)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    let release!: () => void; let held = false;
    server.fail['chat-messages'] = () => (held ? undefined : (held = true, new Promise((r) => {
      const old = structuredClone(server.messages);
      release = () => r([200, { messages: old, hasMore: false, myReadSeq: 0, otherDeliveredSeq: 0, otherReadSeq: 0 }]);
    })));
    const polling = store.poll(); await tick();
    assert.equal(await store.deleteForMe(2, [2]), null);
    release(); await polling; await tick();
    assert.deepEqual(bob().messages.map((m) => m.seq), [1]);
  });

  test('several at once, 100 in a request; a failure keeps what was not deleted', async () => {
    const { store, server, bob, count } = setup();
    server.messages = Array.from({ length: 130 }, (_, i) => msg(i + 1));
    store.start(1); await tick(); store.openThread(BOB); await tick();
    while (bob().hasMore) await store.loadOlder(2);
    const all = bob().messages.map((m) => m.seq);
    assert.equal(all.length, 130);
    server.fail['chat-delete-for-me'] = () => (count('chat-delete-for-me') === 2 ? [503, { error: 'تعذر' }] : undefined);
    assert.equal(await store.deleteForMe(2, all), 'تعذر');
    assert.equal(bob().messages.length, 30);
    assert.equal(await store.deleteForMe(2, bob().messages.map((m) => m.seq)), null);
    assert.deepEqual([bob().messages, server.messages], [[], []]);
  });

  test('the conversation leaves the list and closes; a failure is told and changes nothing', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    server.fail['chat-delete-conversation'] = () => [503, { code: 'CHAT_UNAVAILABLE', error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' }];
    assert.equal(await store.deleteConversation(2), 'تعذر تنفيذ الطلب، حاول مرة أخرى');
    assert.equal(store.getState().conversations.length, 1);
    delete server.fail['chat-delete-conversation'];
    assert.equal(await store.deleteConversation(2), null);
    const s = store.getState();
    assert.deepEqual([s.conversations, s.openFriendId, s.isOpen, s.threads[2].messages], [[], null, true, []]);
  });
});

describe('the new features', () => {
  const open = async (n = 3, mine = false) => {
    const all = setup();
    all.server.messages = Array.from({ length: n }, (_, i) => msg(i + 1, mine));
    all.store.start(1); await tick(); all.store.openThread(BOB); await tick();
    return all;
  };

  test('a word from the server asks at once: the open conversation, or the list', async () => {
    const { store, server, bob, count, env } = await open();
    server.messages.push(msg(4));
    await store.changed(CHANNEL);
    assert.equal(bob().messages.at(-1)!.seq, 4);
    store.close(); const lists = count('chat-list');
    await store.changed(CHANNEL);
    assert.equal(count('chat-list'), lists + 1);
    env.active = false; await store.changed(CHANNEL);
    assert.equal(count('chat-list'), lists + 1, 'not in the background');
  });

  /** The next answers of the server to an action wait until they are let go, each with what the server held when it was asked. */
  const holding = (server: any, action: string) => {
    const waiting: (() => void)[] = [];
    server.fail[action] = () => {
      const messages = structuredClone(server.messages);
      return new Promise((go) => waiting.push(() => go(action === 'chat-messages'
        ? [200, { conversationId: 7, messages, hasMore: false, myReadSeq: 0, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true, channel: CHANNEL }] : undefined)));
    };
    return waiting;
  };

  test('my message is on the screen before the server answers, and is there once after it', async () => {
    const { store, server, out, bob } = await open(1);
    const held = holding(server, 'chat-send');
    const work = store.send(2, 'فوراً');
    assert.deepEqual(out().map((m) => [m.body, m.state]), [['فوراً', 'sending']], 'in the same moment');
    await tick(); held[0](); await work; await tick();
    assert.deepEqual([out().length, bob().messages.map((m) => m.body)], [0, ['m1', 'فوراً']]);
  });

  test('what the friend writes shows while a message of mine is on its way, and mine is not twice', async () => {
    const { store, server, out, bob } = await open(1);
    const held = holding(server, 'chat-send');
    const work = store.send(2, 'x'); await tick();
    // Saved already, but its answer is late; then the friend wrote
    server.messages.push(msg(2, true, 'x'), msg(3));
    await store.changed(CHANNEL);
    assert.deepEqual([bob().messages.map((m) => m.seq), out().length], [[1, 3], 1]);
    server.fail['chat-send'] = () => undefined;
    server.ids.set(out()[0].clientId, server.messages[1]);
    held[0](); await work; await tick();
    assert.deepEqual([bob().messages.map((m) => m.seq), out().length], [[1, 2, 3], 0]);
  });

  test('a signal does not wait for a request already on its way, and the older answer undoes nothing', async () => {
    const { store, server, bob, count } = await open(1);
    const held = holding(server, 'chat-messages');
    const before = count('chat-messages');
    const slow = store.changed(CHANNEL); await tick();
    server.messages.push(msg(2));
    const quick = store.changed(CHANNEL); await tick();
    assert.equal(held.length, 2, 'asked at once');
    held[1](); await quick;
    assert.equal(bob().messages.at(-1)!.seq, 2, 'shown while the first is still on its way');
    held[0](); await slow;
    assert.equal(bob().messages.at(-1)!.seq, 2, 'the older answer came last');
    // Many signals together: two at a time, never one each
    held.length = 0;
    const many = Array.from({ length: 20 }, () => store.changed(CHANNEL)); await tick();
    assert.equal(held.length, 2);
    delete server.fail['chat-messages'];
    held.forEach((go) => go()); await Promise.all(many);
    assert.ok(count('chat-messages') - before <= 6, String(count('chat-messages') - before));
  });

  test('the channel is up: asked once a minute; it went down: every 10 seconds again', async () => {
    const { store, count } = await open();
    const asked = async (ms: number) => { const n = count('chat-messages'); mock.timers.tick(ms); await tick(); return count('chat-messages') - n; };
    store.setLive(CHANNEL, true); await tick();
    assert.deepEqual([await asked(THREAD_POLL_MS), await asked(LIST_POLL_MS - THREAD_POLL_MS)], [0, 1]);
    store.setLive(CHANNEL, false);
    assert.equal(await asked(THREAD_POLL_MS), 1);
    store.setLive('chat-other', true);
    assert.equal(await asked(THREAD_POLL_MS), 1, 'the channel of another conversation changes nothing');
  });

  test('the server is told when the conversation is in front of the player, and when it is left', async () => {
    const { store, server, env } = setup();
    server.messages = [msg(1)];
    server.fail['chat-messages'] = () => undefined;
    store.start(1); await tick(); store.openThread(BOB); await tick();
    const asked = () => server.calls.filter((c) => c.action === 'chat-messages').at(-1)!.input.open;
    const left = () => server.calls.filter((c) => c.action === 'chat-prefs').map((c) => [c.input.conversationId, c.input.open]);
    assert.equal(asked(), '1');
    store.close(); await tick();
    assert.deepEqual(left(), [], 'before SQL 40 there is nothing to tell');
    server.extras = true;
    store.openThread(BOB); await tick(); await store.poll();
    store.close(); await tick();
    assert.deepEqual(left(), [[7, false]]);
    store.openThread(BOB); await tick();
    env.active = false; await store.poll(); await tick(); await store.poll();
    assert.deepEqual(left(), [[7, false], [7, false]], 'the background, once');
  });

  test('the channels to join: the open one and the first ten, none of a blocked friend, none while hidden', () => {
    const c = (id: number) => ({ conversationId: id, player: { id }, channel: `c${String(id).padStart(2, '0')}`, lastMessage: msg(1) });
    const state = { visible: true, isOpen: true, openFriendId: 50, threads: { 50: { channel: 'c50' } }, blockedIds: [2], conversations: Array.from({ length: 15 }, (_, i) => c(i + 1)) } as any;
    assert.deepEqual(liveChannels(state), ['c01', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09', 'c10', 'c50']);
    assert.deepEqual(liveChannels({ ...state, visible: false }), []);
    assert.ok(!liveChannels({ ...state, blockedIds: [2, 50] }).includes('c50'), 'blocked while it is open: left at once');
  });

  test('muted: known at once, with how long; ends by itself', async () => {
    const { store } = await open();
    const c = () => store.getState().conversations[0];
    assert.equal(await store.setPrefs(2, { mute: 'always' }), null);
    assert.deepEqual([isMuted(c()), muteLabel(c().mutedUntil)], [true, 'إشعارات المحادثة مكتومة']);
    await store.setPrefs(2, { mute: 'off' });
    assert.equal(isMuted(c()), false);
    assert.equal(isMuted({ mutedUntil: new Date(Date.now() - 1).toISOString() }), false);
    assert.match(muteLabel(new Date(Date.now() + 3 * 86_400_000).toISOString()), /مكتومة حتى /);
  });

  test('what passes in the channel is empty, and typing goes from device to device', () => {
    const file = read('src/components/chat/useChatLive.ts');
    assert.deepEqual(file.match(/payload: [^}]*\}/g), ['payload: {}']);
    assert.doesNotMatch(file, /fetch\(|postgres_changes|\.from\(/);
    assert.match(read('api/_lib/chatLive.ts'), /event: 'changed', payload: \{\} \}/);
  });

  test('a change in an old message shows too, though the signal does not say which', async () => {
    const { store, server, bob } = await open(70);
    await store.loadOlder(2);
    server.messages[14] = { ...server.messages[14], otherReaction: 3 } as any;
    await store.changed(CHANNEL);
    assert.equal(bob().messages.find((m) => m.seq === 15)!.otherReaction, 3);
    assert.equal(bob().messages.length, 60);
  });

  test('going to an old message loads back to it; a missing one is told', async () => {
    const { store, bob } = await open(200);
    assert.equal(await store.loadUntil(2, 20), true);
    assert.deepEqual([bob().messages[0].seq, bob().messages.length], [20, 181]);
    assert.equal(await store.loadUntil(2, 500), false);
  });

  test('a reply goes with its number, and survives a failure', async () => {
    const { store, server, out } = await open();
    server.fail['chat-send'] = () => [503, { error: 'تعذر' }];
    await store.send(2, 'رد', { seq: 2, mine: false, body: 'm2' });
    assert.equal(out()[0].replyTo!.seq, 2);
    delete server.fail['chat-send'];
    await store.retry(2, out()[0].clientId);
    assert.equal(server.calls.filter((c) => c.action === 'chat-send').at(-1)!.input.replyTo, 2);
  });

  test('a reaction shows at once and goes back when refused', async () => {
    const { store, server, bob } = await open();
    server.fail['chat-react'] = () => [503, { error: 'تعذر' }];
    const work = store.react(2, 2, 4);
    assert.equal(bob().messages[1].reaction, 4);
    assert.equal(await work, 'تعذر');
    assert.equal(bob().messages[1].reaction, undefined);
  });

  test('deleted for both: gone from the screen, the quotes of it and the list', async () => {
    const { store, server, bob } = await open(3, true);
    server.messages[2] = { ...server.messages[2], replyTo: { seq: 2, mine: true, body: 'm2' } } as any;
    await store.changed(CHANNEL);
    assert.equal(await store.deleteForAll(2, 2), null);
    assert.deepEqual([bob().messages[1].deleted, bob().messages[1].body, bob().messages[2].replyTo!.missing], [true, '', true]);
    await store.deleteForAll(2, 3);
    assert.equal(store.getState().conversations[0].lastMessage.deleted, true);
  });

  test('pinned first, then the newest', () => {
    const c = (id: number, seq: number, pinned = false) => ({ conversationId: id, lastMessage: msg(seq), pinned }) as any;
    assert.deepEqual(inOrder([c(1, 9), c(2, 3, true), c(3, 10)]).map((x) => x.conversationId), [2, 3, 1]);
  });

  test('the line above new messages stays where they began', async () => {
    const { store, server, bob } = setup();
    server.messages = [msg(1), msg(2), msg(3)]; server.myReadSeq = 1;
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.equal(bob().newFrom, 2);
    await store.markRead(2); server.messages.push(msg(4)); await store.changed(CHANNEL);
    assert.equal(bob().newFrom, 2);
    store.close(); server.myReadSeq = 4; store.openThread(BOB); await tick();
    assert.equal(bob().newFrom, 0);
  });

  test('a notification opens its conversation, also before the player is known', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.openFromLink(2);
    store.start(1); await tick();
    assert.deepEqual([store.getState().isOpen, store.getState().openFriendId], [true, 2]);
  });

  test('an invitation is a fixed form: a card for the friend, nothing else is taken for one', () => {
    const text = challengeText('AB12CD');
    assert.equal(readChallenge(text), 'AB12CD');
    for (const not of ['سلام', `${text}\nزيادة`, text.replace('AB12CD', 'A B'), `قال: ${text}`]) assert.equal(readChallenge(not), null);
    const card = (over: object) => renderToStaticMarkup(React.createElement(MessageBubble, { id: '1', body: text, mine: false, time: '1', joined: false, onMenu() {}, ...over } as any));
    assert.match(card({ onJoin() {} }), /انضم إلى التحدي/);
    assert.ok(!card({}).includes('انضم إلى التحدي') && !card({ mine: true, onJoin() {} }).includes('انضم إلى التحدي'));
  });

  test('the invitation asks send-invite first; refused or unreachable, no card is written', async () => {
    const asked: any[] = []; const sent: any[] = [];
    let answer: () => any = () => new Response('{"success":true}', { status: 200 });
    const fetching = mock.method(globalThis, 'fetch', async (url: any, init: any) => { asked.push([url, JSON.parse(init.body)]); assert.equal(sent.length, 0, 'before the card'); return answer(); });
    const sending = mock.method(chatStore, 'send', (...a: any[]) => { sent.push(a); });
    const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise((r) => process.nextTick(r)); await tick(); } };
    const app: any = { view: 'group_waiting', playerId: 1, room: { id: 'r1', code: 'AB12CD', isPrivate: true, password: 'x7x7' }, setView() {}, setIsFriendsModalOpen() {}, handleClosePlayerProfile() {} };
    try {
      startChallenge(app, BOB as any); await settle();
      assert.deepEqual(asked, [['/api/1v1', { action: 'send-invite', senderId: '1', receiverId: '2', roomId: 'r1' }]]);
      assert.deepEqual(sent, [[2, challengeText('AB12CD')]]);
      assert.ok(!JSON.stringify([asked, sent]).includes('x7x7'), 'the password goes nowhere');
      for (const bad of [() => new Response('{"message":"x"}', { status: 403 }), () => new Response('', { status: 500 }), () => { throw new Error('offline'); }]) {
        sent.length = 0; answer = bad;
        startChallenge(app, BOB as any); await settle();
        assert.equal(sent.length, 0);
      }
      // The room is made after the invitation was asked for
      answer = () => new Response('{}', { status: 200 }); asked.length = 0;
      startChallenge({ ...app, view: 'friends', room: null }, BOB as any); await settle();
      assert.equal(asked.length, 0);
      sendWaitingInvite(app); await settle();
      assert.deepEqual([asked.length, sent.length], [1, 1]);
      const joined: any[] = [];
      joinChallenge({ ...app, view: 'friends', handleJoinV1: (...a: any[]) => joined.push(a) }, 'AB12CD');
      assert.deepEqual(joined, [['AB12CD', undefined, { byCode: true, viaInvite: true }]]);
    } finally { fetching.mock.restore(); sending.mock.restore(); }
  });

  test('the bubble: a deleted message shows nothing of itself; reactions have names', () => {
    const html = (over: object) => renderToStaticMarkup(React.createElement(MessageBubble, { id: '1', body: 'نص', mine: false, time: '1', joined: false, onMenu() {}, ...over } as any));
    assert.match(html({ body: '', deleted: true, reaction: 1 }), /حُذفت هذه الرسالة/);
    assert.ok(!html({ body: '', deleted: true, reaction: 1 }).includes('تفاعلك'));
    assert.match(html({ reaction: 1, otherReaction: 5 }), /تفاعلك: قلب، تفاعل صديقك: دعاء/);
    assert.match(html({ quoteSeq: 3, quoteName: 'Bob', quoteText: '<b>x' }), /&lt;b&gt;x/);
  });

  test('the profile of the conversation: what fits the friend, and the way to their profile in the game', async () => {
    const { ChatProfile } = await import('../src/components/chat/ChatProfile.tsx');
    const show = (over: object) => renderToStaticMarkup(React.createElement(ChatProfile, { player: BOB, muted: false, pinned: false, canSetPrefs: true, hasMessages: true, blocked: false, theme: 'mint', onTheme() {}, onChallenge() {}, ...over } as any));
    for (const t of ['>بروفايل اللعبة<', '>كتم<', '>تثبيت<', '>بحث<', '>تحدٍّ<', 'حظر من الشات', 'إبلاغ عن اللاعب', 'حذف المحادثة من عندي', '@bob']) assert.ok(show({}).includes(t), t);
    const muted = show({ muted: true, canSetPrefs: true, onChallenge: undefined });
    assert.ok(muted.includes('إلغاء الكتم') && muted.includes('إشعارات المحادثة مكتومة') && !muted.includes('>تحدٍّ<'));
    assert.ok(!show({ canSetPrefs: false }).includes('>كتم<'));
    assert.match(read('src/components/chat/ChatThread.tsx'), /onGameProfile=\{\(\) => app\.handleOpenPlayerProfile\(player\)\}/);
    assert.doesNotMatch(show({}), /النقاط|الكؤوس|ورده/);
  });
});

describe('keeping it safe', () => {
  test('blocked in the chat: known from the list, from a refusal, and at once from the button', async () => {
    const { store, server, out } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.equal(await store.setBlocked(2, true), null);
    assert.deepEqual([store.getState().blockedIds, server.calls.at(-1)!.input], [[2], { action: 'chat-block', friendId: 2, blocked: true }]);
    await store.setBlocked(2, false); assert.deepEqual(store.getState().blockedIds, []);
    server.fail['chat-block'] = () => [503, { error: 'تعذر' }];
    assert.equal(await store.setBlocked(2, true), 'تعذر');
    assert.deepEqual(store.getState().blockedIds, []);
    server.blocked = true; // on another device
    server.fail['chat-send'] = () => [403, { code: 'CHAT_BLOCKED_BY_ME', error: 'ألغِ الحظر لتتمكن من المراسلة' }];
    await store.send(2, 'x'); await tick();
    assert.deepEqual([out()[0].state, out()[0].error, store.getState().blockedIds], ['failed', 'ألغِ الحظر لتتمكن من المراسلة', [2]]);
  });

  test('a message that never arrived stays at one tick, whatever arrived after it', () => {
    assert.deepEqual([false, true, undefined].map((d) => messageStatus(3, 9, 9, d)), ['sent', 'read', 'read']);
    const screen = read('src/components/chat/ChatThread.tsx');
    assert.match(screen, /messageStatus\(m\.seq, otherDeliveredSeq, otherReadSeq, m\.delivered\)/);
    for (const t of ['حظر من الشات', 'ألغِ الحظر لتتمكن من المراسلة']) assert.ok(screen.includes(t), t);
    assert.ok(!screen.includes("'حظر اللاعب'"), 'the block of the profile stays in the profile');
  });

  test('the note after a listed word: shown until closed or a clean message; the message is sent', async () => {
    const { store, server, bob } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    await store.send(2, 'كلمة سيئة'); await tick();
    assert.deepEqual([bob().warned, server.messages.length], [true, 1]);
    await store.poll(); assert.equal(bob().warned, true);
    store.closeWarning(2); assert.equal(bob().warned, false);
    await store.send(2, 'كلمة سيئة'); await store.send(2, 'طيبة');
    assert.equal(bob().warned, false);
  });

  test('friendship ended: only reading, and writing again when it is back', async () => {
    const { store, server, bob } = setup();
    server.messages = [msg(1)]; server.canSend = false;
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.deepEqual([bob().canSend, bob().messages.length], [false, 1]);
    server.canSend = true; await store.poll();
    assert.equal(bob().canSend, true);
  });

  test('a report names the message only by its number, and tells what the server said', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    assert.equal((await store.reportMessage(2, 1, 'other', 'n')).ok, true);
    assert.deepEqual(server.calls.at(-1)!.input, { action: 'chat-report', conversationId: 7, seq: 1, reason: 'other', note: 'n' });
    server.fail['chat-report'] = () => [409, { error: 'أبلغت عن هذه الرسالة من قبل' }];
    assert.deepEqual(await store.reportMessage(2, 1, 'other', ''), { ok: false, message: 'أبلغت عن هذه الرسالة من قبل' });
  });
});

test('every refusal has clear Arabic words', () => {
  for (const [status, body] of [[0, null], [401, { code: 'SESSION_INVALID' }], [403, null], [429, {}], [500, null], [503, { code: 'SESSION_UNAVAILABLE' }], [502, { error: 'Bad gateway' }]] as const) {
    assert.match(chatErrorText(status, body), /^[\u0600-\u06ff، ]+$/, String(status));
  }
  assert.equal(chatErrorText(429, { error: 'أرسلت رسائل كثيرة' }), 'أرسلت رسائل كثيرة');
  assert.ok(!Object.values(CHAT_TEXT).join().includes('حظر'));
});

test('days and times', () => {
  const now = new Date(2026, 11, 24, 0, 30);
  const at = (...a: [number, number, number, number?, number?]) => new Date(...a).toISOString();
  assert.deepEqual([dayLabel(at(2026, 11, 24, 0, 1), now), dayLabel(at(2026, 11, 23, 23, 59), now)], ['اليوم', 'أمس']);
  assert.equal(dayLabel(at(2026, 11, 20, 12), now), 'الأحد');
  assert.match(dayLabel(at(2026, 10, 2, 12), now), /^2 نوفمبر$/);
  assert.match(dayLabel(at(2025, 11, 30, 12), now), /2025/);
  assert.equal(listTimeLabel(at(2026, 11, 24, 0, 5), now), timeLabel(at(2026, 11, 24, 0, 5)));
  assert.match(timeLabel(at(2026, 11, 24, 15, 5)), /^3:05/);
});

describe('verses and forwarding', () => {
  const VERSE = { surah: 2, ayah: 255 };
  const el = (c: any, props: any) => renderToStaticMarkup(React.createElement(c, props));
  const bubble = (over: object) => el(MessageBubble, { id: '1', body: 'آية سورة البقرة رقم 255', mine: false, time: '1', joined: false, onMenu() {}, ...over });
  const plainText = (html: string) => html.replace(/<[^>]+>/g, '');

  test('a verse is sent by its numbers; what is being written stays, and a verse that does not exist is not sent', async () => {
    const { store, server, out } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    store.setDraft(2, 'لم أكمل');
    server.fail['chat-send'] = () => [200, { conversationId: 7, message: { ...msg(1, true, 'آية سورة البقرة رقم 255'), ayah: VERSE } }];
    await store.sendAyah(2, VERSE); await tick();
    const { clientId, ...rest } = server.calls.find((c) => c.action === 'chat-send')!.input;
    assert.deepEqual(rest, { action: 'chat-send', friendId: 2, ayah: VERSE });
    assert.deepEqual([store.getDraft(2), out()], ['لم أكمل', []]);
    for (const bad of [{ surah: 1, ayah: 8 }, { surah: 115, ayah: 1 }, { surah: '2', ayah: 1 }]) await store.sendAyah(2, bad as any);
    assert.equal(server.calls.filter((c) => c.action === 'chat-send').length, 1);
  });

  test('a page: sent by its number, kept when it was not sent, and shown as the page of this device', async () => {
    const { store, server, saved, out } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    server.fail['chat-send'] = () => [503, { error: 'تعذر' }];
    for (const bad of [0, 605, '5']) await store.sendPage(2, bad as any);
    assert.equal(out().length, 0);
    await store.sendPage(2, 604); await tick();
    const { clientId, ...rest } = server.calls.find((c) => c.action === 'chat-send')!.input;
    assert.deepEqual(rest, { action: 'chat-send', friendId: 2, page: 604 });
    const again = setup(); saved.forEach((v, k) => again.saved.set(k, v)); again.store.start(1); await tick();
    assert.equal(again.out()[0].page, 604);
    const html = bubble({ page: 604, body: 'صفحة 604 من المصحف', onPage() {} });
    assert.match(html, /<button[^>]*data-chat-page="604"[\s\S]*src="\/quran-pages\/604\.webp"/); assert.ok(html.includes('سور الإخلاص والفلق والناس'));
    assert.match(bubble({ page: 5 }), /quran-pages\/005\.webp/); assert.doesNotMatch(bubble({ page: 5 }), /<button[^>]*data-chat-page/);
    for (const over of [{ page: 605 }, { page: 5, deleted: true }]) assert.doesNotMatch(bubble(over), /data-chat-page/);
  });
  test('the chooser of a page: the one being read is offered, with its picture; the way of the app opens it', async () => {
    const { AyahPicker } = await import('../src/components/chat/AyahPicker.tsx');
    const { pageSurahs, surahPage, openPage } = await import('../src/lib/chatAyah.ts');
    const pick = (over: object) => el(AyahPicker, { name: 'Bob', onSend() {}, onSendPage() {}, onClose() {}, ...over });
    const html = pick({ startWhole: true, page: 50 });
    for (const t of ['من 1 إلى 604', 'value="50"', 'data-chat-page="50"', 'إرسال إلى Bob', 'اختيار سورة']) assert.ok(html.includes(t), t);
    assert.match(pick({ startWhole: true, page: 9999 }), /data-chat-page="1"/);
    assert.deepEqual([pageSurahs(1), pageSurahs(3), pageSurahs(106), surahPage(2), surahPage(114)], ['سورة الفاتحة', 'سورة البقرة', 'سورتا النساء والمائدة', 2, 604]);
    const done: any[] = []; const app: any = { view: 'home', setIsFriendsModalOpen() {}, handleClosePlayerProfile() {}, openWird: (p: number) => done.push(p) };
    openPage(app, 604); openPage(app, 605); assert.deepEqual(done, [604]);
  });

  test('a verse that was not sent is still a verse after the app is opened again', async () => {
    const { store, server, saved, out } = setup();
    store.start(1); await tick(); store.openThread(BOB); await tick();
    server.fail['chat-send'] = () => [503, { error: 'تعذر' }];
    await store.sendAyah(2, VERSE); await tick();
    assert.deepEqual([out()[0].state, out()[0].ayah], ['failed', VERSE]);
    const kept = [...saved.entries()];
    const again = setup(); kept.forEach(([k, v]) => again.saved.set(k, v));
    again.store.start(1); await tick();
    assert.deepEqual(again.out()[0].ayah, VERSE);
  });

  test('forwarding: the place of the message and the friends only, never its text; each friend has an answer', async () => {
    const { store, server, bob } = setup();
    server.messages = [msg(1, false, 'سر')];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    server.fail['chat-forward'] = () => [200, { results: [
      { friendId: 2, ok: true, conversationId: 7, message: { ...msg(2, true, 'سر'), forwarded: true }, warning: 'insult' },
      { friendId: 5, ok: false, code: 'CHAT_NOT_ALLOWED', error: 'لا يمكن' },
    ] }];
    const to = [2, 5, 6].map((friendId) => ({ friendId, clientId: `id-${friendId}` }));
    const { failed, warned } = await store.forward(2, 1, to);
    const { input } = server.calls.find((c) => c.action === 'chat-forward')!;
    assert.deepEqual(input, { action: 'chat-forward', conversationId: 7, seq: 1, to });
    assert.deepEqual([[...failed.keys()], warned], [[5, 6], true]);
    assert.ok([...failed.values()].every(Boolean));
    assert.deepEqual(bob().messages.map((m: any) => m.forwarded), [undefined, true]);
  });

  test('forwarding refused as a whole, or without a connection: every friend is told of', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    const to = [{ friendId: 5, clientId: 'a' }];
    server.fail['chat-forward'] = () => [404, { error: 'الرسالة غير موجودة' }];
    assert.deepEqual([...(await store.forward(2, 1, to)).failed], [[5, 'الرسالة غير موجودة']]);
    server.fail['chat-forward'] = () => { throw new Error('offline'); };
    assert.equal((await store.forward(2, 1, to)).failed.size, 1);
    const n = server.calls.length;
    assert.equal((await store.forward(2, 1, Array.from({ length: 6 }, (_, i) => ({ friendId: i + 5, clientId: `${i}` })))).failed.size, 6);
    assert.equal(server.calls.length, n, 'more than five are not asked for');
  });

  test('another conversation in memory gets no message out of its place', async () => {
    const { store, server } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick(); store.openThread(BOB); await tick();
    store.closeThread(); store.openThread({ id: 5, name: 'Eve' } as any); await tick();
    const before = store.getState().threads[2].messages.length;
    server.fail['chat-forward'] = () => [200, { results: [{ friendId: 2, ok: true, conversationId: 7, message: msg(90, true) }] }];
    await store.forward(5, 1, [{ friendId: 2, clientId: 'a' }]);
    assert.equal(store.getState().threads[2].messages.length, before);
  });

  test('the card: the words of this device, the surah and the number; pressed, it opens the Mushaf', async () => {
    const { ayahWords, ayahToCopy } = await import('../src/lib/chatAyah.ts');
    const html = bubble({ ayah: VERSE, onAyah() {} });
    assert.match(html, /<button[^>]*data-chat-ayah/);
    for (const t of ['سورة البقرة', 'الآية 255', 'فتح في المصحف']) assert.ok(html.includes(t), t);
    assert.ok(ayahWords(VERSE).length > 100 && ayahToCopy(VERSE).endsWith('\n(سورة البقرة: 255)'));
    assert.ok(plainText(html).length > 150, 'the words of the verse are in it');
    // Choosing messages, or no way to open: a card, not a button
    for (const over of [{ ayah: VERSE }, { ayah: VERSE, onAyah() {}, selected: false, onToggle() {} }]) assert.doesNotMatch(bubble(over), /<button[^>]*data-chat-ayah/);
  });

  test('a verse that is not one, or an older app: the words of the message, as plain text', () => {
    for (const ayah of [undefined, { surah: 2, ayah: 999 }, { surah: '2', ayah: 1 }, 'x', null]) {
      const html = bubble({ ayah, onAyah() {} });
      assert.ok(!html.includes('data-chat-ayah') && html.includes('آية سورة البقرة رقم 255'), JSON.stringify(ayah));
    }
    assert.ok(!bubble({ ayah: VERSE, deleted: true, body: '' }).includes('data-chat-ayah'));
  });

  test('forwarded: said above the message, on a verse as well; not on a deleted one', () => {
    assert.match(bubble({ forwarded: true }), /data-chat-forwarded[\s\S]*معاد توجيهها/);
    assert.match(bubble({ forwarded: true, ayah: VERSE }), /معاد توجيهها[\s\S]*data-chat-ayah/);
    for (const over of [{}, { forwarded: 'yes' }, { forwarded: true, deleted: true }]) assert.ok(!bubble(over).includes('معاد توجيهها'));
  });

  test('the chooser: surahs by name in any spelling or by number, then the verse itself', async () => {
    const { findSurahs, toDigits } = await import('../src/lib/chatAyah.ts');
    const { AyahPicker } = await import('../src/components/chat/AyahPicker.tsx');
    const names = (q: string) => findSurahs(q).map((s) => s.name);
    assert.equal(names('').length, 114);
    assert.deepEqual([names('البقره'), names('سورة البقرة'), names('٢٥')], [['البقرة'], ['البقرة'], ['الفرقان']]);
    assert.ok(names('الانعام').includes('الأنعام') && names('لا شيء كهذا').length === 0);
    assert.equal(toDigits('٢٥٥ ۲۵۵'), '255 255');
    const list = el(AyahPicker, { name: 'Bob', onSend() {}, onSendPage() {}, onClose() {} });
    assert.ok(list.includes('ابحث باسم السورة أو رقمها') && list.includes('سورة الناس'));
    const one = el(AyahPicker, { name: 'Bob', onSend() {}, onSendPage() {}, onClose() {}, first: 112 });
    for (const t of ['من 1 إلى 4', 'data-chat-ayah', 'إرسال إلى Bob']) assert.ok(one.includes(t), t);
  });

  test('who it can go to: friends, without those I blocked in either way; none chosen, nothing to press', async () => {
    const { ForwardSheet, forwardable } = await import('../src/components/chat/ForwardSheet.tsx');
    const friends = [BOB, { id: 5, name: 'Eve', username: 'eve' }, { id: 6, name: 'Zed', username: 'zed' }] as any[];
    assert.deepEqual(forwardable(friends, [{ id: 5, username: 'eve' }] as any, [6]).map((f) => f.id), [2]);
    const html = el(ForwardSheet, { fromId: 2, seq: 1, text: '<b>نص', viewerId: '1', blocked: [], chatBlockedIds: [6], onClose() {}, friends });
    assert.ok(html.includes('&lt;b&gt;نص') && html.includes('Eve') && !html.includes('Zed') && html.includes('0 من 5'));
    assert.match(html, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*إعادة التوجيه/);
  });

  test('opening the verse: its page first, by the way the app has, then the verse; not from inside a room', async () => {
    const { openAyah } = await import('../src/lib/chatAyah.ts');
    const { getPageNumber } = await import('../src/services/PageRepository.ts');
    const done: any[] = [];
    const app: any = { view: 'home', setIsFriendsModalOpen() {}, handleClosePlayerProfile() {}, openWird: (p: number) => done.push(p), setSelectedAyah: (a: any) => done.push(a) };
    openAyah(app, VERSE);
    assert.deepEqual(done, [getPageNumber(2, 255)]);
    assert.equal(done[0], 42);
    mock.timers.tick(100);
    assert.deepEqual(done, [42, VERSE]);
    openAyah({ ...app, view: 'group_game' }, VERSE); openAyah(app, { surah: 2, ayah: 999 }); mock.timers.tick(100);
    assert.equal(done.length, 2);
  });

  test('in the menu of a message the server has and that is not deleted; an invitation is not forwarded', () => {
    const screen = read('src/components/chat/ChatThread.tsx');
    assert.match(screen, /item\.seq !== null && !item\.deleted && !readChallenge\(item\.body\)\) list\.push\(\{ label: 'إعادة توجيه'/);
    assert.doesNotMatch(read('src/lib/chatAyah.ts') + read('src/components/chat/AyahCard.tsx'), /MushafPage/);
  });
});

describe('the theme of a conversation', () => {
  const VERSE = { surah: 2, ayah: 255 };
  const bubble = (over: object) => renderToStaticMarkup(React.createElement(MessageBubble, { id: '1', body: 'سلام', mine: true, time: '1', joined: false, onMenu() {}, onAyah() {}, ...over } as any));

  test('for each friend and player apart, kept on the device and never sent', async () => {
    const { store, server, saved } = setup();
    server.messages = [msg(1)];
    store.start(1); await tick();
    const asked = server.calls.length;
    assert.equal(store.getTheme(2), 'mint');
    let told = 0; const stop = store.subscribe(() => { told += 1; });
    store.setTheme(2, 'sand'); stop();
    assert.deepEqual([store.getTheme(2), store.getTheme(5), told, server.calls.length], ['sand', 'mint', 1, asked]);
    const again = setup(); saved.forEach((v, k) => again.saved.set(k, v));
    // Each start asks the server: waited for, or its next question is set on the real clock and the file never ends
    again.store.start(1); await tick(); assert.equal(again.store.getTheme(2), 'sand');
    again.store.start(9); await tick(); assert.equal(again.store.getTheme(2), 'mint', 'another player on this device');
    again.store.start(1); await tick(); again.store.setTheme(2, 'mint');
    assert.deepEqual([again.store.getTheme(2), [...again.saved.keys()].filter((k) => k.includes('theme'))], ['mint', []]);
    again.saved.set('matin_chat_theme_1_7', 'x');
    assert.equal(again.store.getTheme(7), 'mint', 'an unknown one');
  });

  test('without storage it still holds while the app is open', async () => {
    const { store } = setup({ storage: () => { throw new Error('denied'); } });
    store.start(1); await tick(); store.setTheme(2, 'sand');
    assert.equal(store.getTheme(2), 'sand');
  });

  test('it changes my bubbles and the verse card, not the words', () => {
    assert.ok(bubble({}).includes('bg-[#064e3b]') && !bubble({ theme: 'sand' }).includes('bg-[#064e3b]'));
    const [mint, sand] = ['mint', 'sand'].map((theme) => bubble({ ayah: VERSE, theme }));
    assert.match(mint, /data-chat-ayah="mint"/); assert.match(sand, /data-chat-ayah="sand"/);
    assert.ok(mint.includes('﴿٢٥٥﴾') && sand.includes('سورة البقرة، الآية 255'));
    for (const html of [mint, sand]) assert.ok(html.includes('فتح في المصحف') && !html.includes('text-white'));
  });

  test('in the profile of the friend: one line, which opens to the two drawn, with the one in use marked', async () => {
    const { ChatProfile, ThemeChoice } = await import('../src/components/chat/ChatProfile.tsx');
    const html = renderToStaticMarkup(React.createElement(ChatProfile, { player: BOB, muted: false, pinned: false, canSetPrefs: false, hasMessages: false, blocked: false, theme: 'sand', onTheme() {} } as any));
    assert.match(html, /aria-expanded="false" aria-controls="chat-themes"[\s\S]*ثيم المحادثة[\s\S]*رملي/);
    assert.ok(!html.includes('data-chat-theme'), 'closed at first');
    const opened = renderToStaticMarkup(React.createElement(ThemeChoice, { theme: 'sand', onTheme() {}, open: true }));
    assert.match(opened, /data-chat-theme="mint" aria-pressed="false"/); assert.match(opened, /data-chat-theme="sand" aria-pressed="true"/);
  });
});

describe('what is shown', () => {
  const bubble = (props: any) => renderToStaticMarkup(React.createElement(MessageBubble, { id: '1', body: 'x', mine: true, time: '3:05 م', joined: false, onMenu() {}, ...props }));

  test('each state has a name; a message is plain text, never a link or code', () => {
    for (const [status, label] of Object.entries({ sending: 'قيد الإرسال', waiting: 'بانتظار الاتصال', sent: 'أُرسلت', delivered: 'وصلت', read: 'قُرئت', failed: 'لم تُرسل' })) {
      assert.ok(bubble({ status, error: 'سبب' }).includes(`aria-label="${label}"`), status);
    }
    assert.match(bubble({ status: 'failed', error: 'سبب' }), /سبب · إعادة المحاولة/);
    const html = bubble({ mine: false, body: '<img src=x onerror=alert(1)> https://example.com' });
    assert.ok(html.includes('&lt;img') && !html.includes('<img') && !html.includes('<a '));
  });

  test('choosing: the bubble is a checkbox with no menu of its own; otherwise nothing of it is there', () => {
    const on = bubble({ selected: true, onToggle() {} });
    assert.match(on, /role="checkbox" aria-checked="true" tabindex="0"/);
    assert.ok(!on.includes('خيارات الرسالة'));
    assert.match(bubble({ selected: false }), /aria-checked="false"/);
    assert.ok(!bubble({}).includes('checkbox') && bubble({}).includes('خيارات الرسالة'));
    const screen = read('src/components/chat/ChatThread.tsx');
    for (const t of ['تحديد الرسائل', "'تحديد الكل'", 'حذف المحددة من عندي', 'نسخ المحددة']) assert.ok(screen.includes(t), t);
  });

  test('the note on privacy says only what is true: encrypted by the server, and a reported message is seen', async () => {
    const { PRIVACY_DETAILS, PRIVACY_NOTE, PrivacyNote } = await import('../src/components/chat/PrivacyNote.tsx');
    assert.ok(renderToStaticMarkup(React.createElement(PrivacyNote)).includes(PRIVACY_NOTE));
    for (const t of ['بمفتاح لدى خادم متين', 'أبلغ أحدكما عن رسالة', '72 ساعة', 'شهرين']) assert.ok(PRIVACY_DETAILS.includes(t), t);
    assert.doesNotMatch(PRIVACY_NOTE + PRIVACY_DETAILS, /طرف إلى طرف|بين الطرفين|لا يمكن لأحد|لا أحد/);
  });

  test('every way in is behind the switch', () => {
    assert.match(read('src/components/friends/FriendsModal.tsx'), /chat\.visible && \([\s\S]{0,120}onClick=\{chatStore\.openList\}/);
    assert.match(read('src/components/friends/FriendsModal.tsx'), /chat\.visible && \([\s\S]{0,140}chatStore\.openThread\(friend\)/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /const isOpen = state\.visible && state\.isOpen;/);
  });

  test('writing to a friend starts from the friends list, not from the public profile', () => {
    const profile = read('src/components/profile/PublicProfileModal.tsx');
    assert.doesNotMatch(profile, /مراسلة|chatStore|useChat|MessageCircle/);
    // What is left is two equal halves
    assert.match(profile, /<div className="grid grid-cols-2 gap-2" data-profile-friend>[\s\S]{0,700}أنتم أصدقاء[\s\S]{0,1000}إلغاء الصداقة/);
    const friends = read('src/components/friends/FriendsModal.tsx');
    assert.match(friends, /onClick=\{\(\) => chatStore\.openThread\(friend\)\}\s*aria-label=\{`مراسلة \$\{friend\.name\}`\}[\s\S]{0,500}<MessageCircle /);
    assert.match(friends, /<span>المحادثات<\/span>/);
  });

  test('no emoji and no raw HTML in the chat files', () => {
    for (const f of [...readdirSync(new URL('../src/components/chat/', import.meta.url)).map((n) => `src/components/chat/${n}`), 'src/lib/chatStore.ts']) {
      assert.doesNotMatch(read(f), /\p{Extended_Pictographic}|dangerouslySetInnerHTML/u, f);
    }
  });
});

describe('the search over all the chats', () => {
  test('each result knows its player; choosing one opens its conversation on the message, once', async () => {
    const { store, server } = setup();
    server.messages = [msg(1), msg(2)];
    store.start(1); await tick();
    const { conversationId } = store.getState().conversations[0];
    server.fail['chat-search'] = () => [200, { results: [{ ...msg(1), conversationId }, { ...msg(9), conversationId: 999 }], partial: true }];
    const found = await store.searchAll('سلام');
    assert.deepEqual([found.results.map((m) => [m.seq, m.player.id]), found.partial], [[[1, 2]], true]);
    assert.deepEqual(server.calls.at(-1)!.input, { action: 'chat-search', text: 'سلام' });
    await store.openMessage(found.results[0].player, 1);
    assert.deepEqual([store.getState().openFriendId, store.getState().target], [2, { friendId: 2, seq: 1 }]);
    store.targetReached(); assert.equal(store.getState().target, null);
    const late = store.openMessage(found.results[0].player, 1);
    store.close(); await late;
    assert.equal(store.getState().target, null, 'closed meanwhile');
    server.fail['chat-search'] = () => { throw new Error('network'); };
    assert.ok((await store.searchAll('سلام')).error);
  });

  test('the new conversation screen leaves out who has one', () => {
    const src = read('src/components/chat/NewChat.tsx');
    assert.match(src, /const all = mine\.filter\(\(f: any\) => !inList\(f\)\);/);
  });
});

describe('pulling a message to answer it', () => {
  test('to either side; not a short pull, not up and down, not when it cannot be answered', async () => {
    const { useSwipeReply } = await import('../src/components/chat/useSwipeReply.ts');
    const had = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { getSelection: () => null } });
    try {
      const pull = (dx: number, dy = 0, can = true) => {
        let replies = 0;
        let swipe: any;
        const css: Record<string, string> = {};
        const Probe = () => { swipe = useSwipeReply(can ? () => { replies += 1; } : undefined); return null; };
        renderToStaticMarkup(React.createElement(Probe));
        const box = { dataset: {} as Record<string, string>, style: { setProperty: (k: string, v: string) => { css[k] = v; } } };
        swipe.box.current = box;
        const e = (x: number, y: number, at: number) => ({ isPrimary: true, button: 0, pointerId: 1, clientX: x, clientY: y, timeStamp: at, currentTarget: { setPointerCapture() {} } });
        swipe.handlers.onPointerDown?.(e(200, 200, 0));
        swipe.handlers.onPointerMove?.(e(200 + dx / 2, 200 + dy / 2, 50));
        swipe.handlers.onPointerMove?.(e(200 + dx, 200 + dy, 100));
        const during = css['--pull'];
        swipe.handlers.onPointerUp?.();
        return [replies, box.dataset.side, during];
      };
      assert.deepEqual(pull(60), [1, 'right', '60px']);
      assert.deepEqual(pull(-60), [1, 'left', '-60px']);
      assert.equal(pull(-300)[2], '-72px');
      assert.equal(pull(30)[0], 0);
      assert.deepEqual(pull(40, 200), [0, undefined, undefined]);
      assert.equal(pull(60, 0, false)[0], 0);
    } finally { if (had) Object.defineProperty(globalThis, 'window', had); else delete (globalThis as any).window; }
  });
});
