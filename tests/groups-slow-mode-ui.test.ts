/**
 * The countdown of the slow mode in a group: src/lib/slowMode.ts, the store and the field. Offline.
 * What the server tells is in groups.test.ts. Run: npm test
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Composer } from '../src/components/chat/Composer.tsx';
import { createChatStore } from '../src/lib/chatStore.ts';
import { createGroupStore } from '../src/lib/groupStore.ts';
import { SLOW_TEXT, readSlow, slowAgain, slowLabel, slowLeftMs } from '../src/lib/slowMode.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_000_000;
const tick = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
const stops: (() => void)[] = [];
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW }));
afterEach(async () => { stops.splice(0).forEach((stop) => stop()); await tick(); mock.timers.reset(); });

describe('the wait', () => {
  test('counted from what the server says is left, whatever the clock of the device says', () => {
    for (const now of [NOW, NOW - 86_400_000, NOW + 86_400_000]) {
      const slow = readSlow({ seconds: 30, leftMs: 9000 }, null, now);
      assert.deepEqual([slowLeftMs(slow, now), slowLeftMs(slow, now + 4000), slowLeftMs(slow, now + 9000), slowLeftMs(slow, now + 60_000)], [9000, 5000, 0, 0]);
      assert.equal(slowLeftMs(slow, now - 3_600_000), 30_000, 'the clock was set back: never more than the whole wait');
    }
  });
  test('anything else is no slow mode; more than the wait is cut', () => {
    for (const none of [undefined, null, {}, { seconds: 0, leftMs: 5 }, { seconds: 'x' }]) assert.equal(readSlow(none), null);
    assert.equal(slowLeftMs(readSlow({ seconds: 10, leftMs: 99_000 })), 10_000); assert.equal(slowLeftMs(readSlow({ seconds: 10, leftMs: -5 })), 0); assert.equal(slowLeftMs(null), 0);
    assert.equal(slowAgain(null), null); assert.equal(slowLeftMs(slowAgain({ seconds: 10, until: 0 })), 10_000);
  });
  test('an answer that came a little later does not make it jump back; a longer wait does', () => {
    const old = { seconds: 60, until: NOW + 9000 };
    assert.equal(readSlow({ seconds: 60, leftMs: 9800 }, old, NOW)!.until, NOW + 9000); assert.equal(readSlow({ seconds: 60, leftMs: 40_000 }, old, NOW)!.until, NOW + 40_000); assert.equal(readSlow({ seconds: 60, leftMs: 0 }, old, NOW)!.until, 0);
  });
  test('in words', () => {
    assert.deepEqual([9000, 8001, 1000, 1500, 10_000, 11_000, 60_000].map(slowLabel), ['9 ثوانٍ', '9 ثوانٍ', 'ثانية واحدة', 'ثانيتين', '10 ثوانٍ', '11 ثانية', '60 ثانية'].map((t) => `يمكنك الإرسال بعد ${t}`));
  });
});

describe('the store', () => {
  /** Player 1, a member of group 5. */
  async function open(slow: any) {
    const server = { slow, seq: 1, send: null as null | (() => [number, any]), calls: [] as string[], online: true };
    const messages: any[] = [];
    const answer = (i: any): [number, any] => {
      if (i.action === 'chat-list') return [200, { conversations: [], groupsVisible: true }];
      if (i.action === 'group-list') return [200, { groups: [{ groupId: 5, name: 'أ', icon: 1, color: 1, role: 'member', members: 2, unread: 0, activeAt: new Date(NOW).toISOString(), lastMessage: null }], players: {}, invites: 0 }];
      if (i.action === 'group-info') return [200, { groupId: 5, name: 'أ', role: 'member', canWrite: true, members: [] }];
      if (i.action === 'group-messages') return [200, { groupId: 5, messages: [...messages], players: {}, hasMore: false, myReadSeq: 0, channel: null, extras: true, pinned: [], ...(server.slow ? { slow: server.slow } : {}) }];
      if (i.action === 'group-send') {
        const refused = server.send?.(); if (refused) return refused;
        const message = { seq: ++server.seq, kind: 'text', senderId: 1, mine: true, body: i.body, createdAt: new Date().toISOString() };
        messages.push(message); return [200, { groupId: 5, message }];
      }
      return [200, { success: true }];
    };
    const deps: any = {
      fetch: async (url: string, init?: RequestInit) => { const i = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams); server.calls.push(i.action); const [status, body] = answer(i); return { ok: status < 400, status, json: async () => structuredClone(body) }; },
      storage: () => null, tab: () => null, hasToken: () => true, isActive: () => true, isOnline: () => server.online, random: () => 0,
    };
    const chat = createChatStore(deps); const store = createGroupStore(deps, chat); stops.push(() => { store.start(null); chat.start(null); });
    store.start(1); chat.allow(true); chat.start(1); await tick(); chat.openList(); store.open(5); await tick();
    return { server, store, left: () => slowLeftMs(store.getState().threads[5].slow), box: () => store.getState().outbox[5] ?? [], thread: () => store.getState().threads[5] };
  }
  test('opened again, or on another device: what is left comes with the messages. Without slow mode nothing', async () => {
    assert.equal((await open({ seconds: 60, leftMs: 42_000 })).left(), 42_000); assert.equal((await open(undefined)).thread().slow, null);
  });
  test('after a message that was sent the wait starts; the leader who ends it ends it here', async () => {
    const g = await open({ seconds: 30, leftMs: 0 }); assert.equal(g.left(), 0);
    g.server.slow = { seconds: 30, leftMs: 29_900 }; await g.store.send(5, 'سلام'); await tick(); assert.deepEqual([g.left(), g.box().length], [29_900, 0]);
    g.server.slow = undefined; await g.store.poll(); await tick(); assert.equal(g.left(), 0);
  });
  test('refused by the server: the same countdown, a calm word on the message, and no new request before it ends', async () => {
    const g = await open(undefined); g.server.slow = { seconds: 10, leftMs: 7000 };
    g.server.send = () => [429, { code: 'GROUP_SLOW_MODE', error: 'الوضع البطيء', slow: { seconds: 10, leftMs: 7000 } }];
    await g.store.send(5, 'سلام'); await tick(); assert.equal(g.left(), 7000); assert.deepEqual([g.box()[0].state, g.box()[0].error, g.box()[0].body], ['failed', SLOW_TEXT.refused, 'سلام']);
    const sends = () => g.server.calls.filter((c) => c === 'group-send').length; const id = g.box()[0].clientId;
    await g.store.retry(5, id); assert.equal(sends(), 1);
    g.server.slow = { seconds: 10, leftMs: 0 }; g.server.send = null; mock.timers.tick(7000); await tick(); await g.store.retry(5, id); await tick(); assert.deepEqual([sends(), g.box().length], [2, 0]);
  });
  test('any other refusal is told as before', async () => {
    const g = await open({ seconds: 10, leftMs: 0 }); g.server.send = () => [429, { code: 'GROUP_RATE_LIMIT', error: 'أرسلت كثيراً' }];
    await g.store.send(5, 'سلام'); await tick(); assert.deepEqual([g.left(), g.box()[0].error], [0, 'أرسلت كثيراً']);
  });
});

describe('the field', () => {
  const box = (more: object = {}) => renderToStaticMarkup(React.createElement(Composer, { friendId: 5, name: 'x', onSent() {}, onAyah() {}, onImage() {}, store: { getDraft: () => 'ما كتبته', setDraft() {}, send() {} }, ...more } as any));
  const closed = (html: string) => [...html.matchAll(/<button[^>]*>/g)].map((m) => / disabled=""/.test(m[0]));
  test('while it waits: the countdown, every button closed, and what was written still there', () => {
    const html = box({ slow: { seconds: 10, until: NOW + 9000 } });
    assert.match(html, /role="timer"[^>]*aria-label="يمكنك الإرسال بعد 9 ثوانٍ"[\s\S]*>9<\/span>/, 'over a text the seconds are in the ring'); assert.deepEqual(closed(html), [true, true]); assert.doesNotMatch(html, /type="submit"/); assert.match(html, /<textarea[^>]*readOnly=""[^>]*>ما كتبته</i);
    assert.deepEqual(closed(box({ slow: { seconds: 10, until: NOW + 9000 }, onPoll() {} })), [true], 'and the one that opens the others');
  });
  test('an empty field says the wait itself, and the ring has a lock', () => {
    const html = box({ slow: { seconds: 10, until: NOW + 9000 }, store: { getDraft: () => '', setDraft() {}, send() {} } });
    assert.match(html, /<textarea[^>]*placeholder="يمكنك الإرسال بعد 9 ثوانٍ"/); assert.match(html, /lucide-lock/); assert.doesNotMatch(html, />9<\/span>/);
    const full = 2 * Math.PI * 19; const drawn = Number(html.match(/stroke-dashoffset="([\d.]+)"/)![1]); assert.ok(Math.abs(drawn - full * 0.2) < 0.01, 'a second ahead');
  });
  test('a message on its way closes it too, only in the slow mode', () => {
    const html = box({ slow: { seconds: 10, until: 0 }, pending: true }); assert.ok(html.includes(SLOW_TEXT.sending)); assert.deepEqual(closed(html), [true, true]);
    assert.equal(box({ slow: null, pending: true }), box());
  });
  test('over, or for who does not wait: exactly as it was', () => {
    const html = box(); assert.doesNotMatch(html, /data-chat-slow|readonly=/i); assert.deepEqual(closed(html), [false, false, false]);
    for (const slow of [null, { seconds: 10, until: 0 }, { seconds: 10, until: NOW }]) assert.equal(box({ slow }), html);
  });
  test('the group gives it to the field; the private chat has none', () => {
    assert.ok(read('src/components/chat/GroupThread.tsx').includes("slow={thread.slow} pending={outgoing.some((m) => m.state !== 'failed')}")); assert.doesNotMatch(read('src/components/chat/ChatThread.tsx'), /slow=/);
    assert.match(read('src/components/chat/Composer.tsx'), /if \(length === 0 \|\| tooLong \|\| speaking \|\| locked\) return;/);
  });
});
