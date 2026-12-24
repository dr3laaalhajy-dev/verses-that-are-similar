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
  CHAT_TEXT, HIDDEN_POLL_MS, LIST_POLL_MS, THREAD_POLL_MS, chatErrorText, createChatStore, mergeNewestPage, messageStatus, unreadTotal,
} from '../src/lib/chatStore.ts';
import { dayLabel, listTimeLabel, timeLabel } from '../src/components/chat/chatFormat.ts';
import { MessageBubble } from '../src/components/chat/MessageBubble.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const BOB = { id: 2, name: 'Bob', username: 'bob' };
const msg = (seq: number, mine = false, body = `m${seq}`) => ({ seq, mine, body, createdAt: new Date(1_800_000_000_000 + seq * 1000).toISOString() });
const tick = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** One conversation (7) with Bob, as api/_lib/chat.ts answers. */
function setup(over: Record<string, any> = {}) {
  const saved = new Map<string, string>();
  const server = {
    messages: [] as ReturnType<typeof msg>[], exists: true, myReadSeq: 0, delivered: 0, read: 0 as number | null, canSend: true, blocked: false,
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
        return [200, { conversationId: 7, messages: all.slice(-30), hasMore: all.length > 30, myReadSeq: server.myReadSeq, otherDeliveredSeq: server.delivered, otherReadSeq: server.read, canSend: server.canSend }];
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
    delete server.fail['chat-list'];
    mock.timers.tick(HIDDEN_POLL_MS); await tick();
    assert.equal(store.getState().visible, true);
    store.openThread(BOB); await tick();
    server.fail['chat-messages'] = () => [403, { code: 'CHAT_HIDDEN' }];
    await store.poll();
    const s = store.getState();
    assert.deepEqual([s.visible, s.isOpen, s.openFriendId, s.conversations], [false, false, null, []]);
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
    mock.timers.tick(HIDDEN_POLL_MS * 2); await tick();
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
    for (const t of ['بمفتاح لدى خادم متين', 'أبلغ أحدكما عن رسالة', 'شهرين']) assert.ok(PRIVACY_DETAILS.includes(t), t);
    assert.doesNotMatch(PRIVACY_NOTE + PRIVACY_DETAILS, /طرف إلى طرف|بين الطرفين|لا يمكن لأحد|لا أحد/);
  });

  test('every way in is behind the switch', () => {
    assert.match(read('src/components/friends/FriendsModal.tsx'), /chat\.visible && \([\s\S]{0,120}onClick=\{chatStore\.openList\}/);
    assert.match(read('src/components/friends/FriendsModal.tsx'), /chat\.visible && \([\s\S]{0,140}chatStore\.openThread\(friend\)/);
    assert.match(read('src/components/profile/PublicProfileModal.tsx'), /friendshipStatus === 'ACCEPTED' \?[\s\S]{0,700}canChat && \([\s\S]{0,140}chatStore\.openThread\(player\)/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /const isOpen = state\.visible && state\.isOpen;/);
  });

  test('no emoji and no raw HTML in the chat files', () => {
    for (const f of [...readdirSync(new URL('../src/components/chat/', import.meta.url)).map((n) => `src/components/chat/${n}`), 'src/lib/chatStore.ts']) {
      assert.doesNotMatch(read(f), /\p{Extended_Pictographic}|dangerouslySetInnerHTML/u, f);
    }
  });
});
