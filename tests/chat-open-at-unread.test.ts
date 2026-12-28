/**
 * A conversation opens at its first new message (docs/chat-open-at-unread.md), in the groups and the private chats. Offline: the
 * server is made here, and pages as the real one does. The scrolling itself is tried by hand.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-open-at-unread.test.ts
 */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createChatStore } from '../src/lib/chatStore.ts';
import { createGroupStore } from '../src/lib/groupStore.ts';
import { firstNew, placeAtNew } from '../src/lib/chatUnread.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r)); };
const PAGE = 30; const RANGE = 1000;
const BOB = { id: 2, name: 'Bob', username: 'bob' };
const stops: (() => void)[] = [];
afterEach(() => { stops.splice(0).forEach((stop) => stop()); });

/** kind: which of the two. total messages, all of the others unless mine says so, the first `readSeq` read. */
async function open(kind: 'group' | 'chat', total: number, readSeq: number, mine: (seq: number) => boolean = () => false) {
  const at = new Date().toISOString(); const saved = new Map<string, string>(); const calls: any[] = []; const fail = { older: false };
  const make = (seq: number) => ({ seq, kind: 'text', senderId: mine(seq) ? 1 : 2, mine: mine(seq), body: `m${seq}`, createdAt: at });
  const server = { messages: Array.from({ length: total }, (_, i) => make(i + 1)), readSeq, make };
  const page = (i: any) => {
    const before = Number(i.before) || Infinity; const until = Number(i.until) || 0;
    const all = server.messages.filter((m) => m.seq < before && m.seq >= until); const size = until ? RANGE : PAGE;
    return { messages: all.slice(-size), hasMore: Boolean(until) || all.length > size, myReadSeq: server.readSeq };
  };
  const deps = {
    fetch: async (url: string, init?: RequestInit) => {
      const i = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams); calls.push(i);
      const last = server.messages.at(-1)!;
      const give = (body: any, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(body) }) as any;
      if (i.action === 'chat-list') return give({ conversations: [{ conversationId: 7, player: BOB, lastMessage: last, unread: 0, otherDeliveredSeq: 0, otherReadSeq: 0 }], groupsVisible: true });
      if (i.action === 'group-list') return give({ groups: [{ groupId: 5, name: 'g', role: 'member', members: 2, unread: 0, activeAt: at, lastMessage: last }], players: {}, invites: 0 });
      if (i.action === 'group-info') return give({ groupId: 5, name: 'g', role: 'member', members: [], canWrite: true });
      if (i.action === 'group-messages' || i.action === 'chat-messages') {
        if (i.before && fail.older) return give({ error: 'x' }, 503);
        return give({ ...page(i), groupId: 5, conversationId: 7, players: { [i.before ? 3 : 2]: { id: i.before ? 3 : 2, name: 'x' } }, pinned: [], canSend: true, otherDeliveredSeq: 0, otherReadSeq: 0 });
      }
      if (i.action === 'group-read' || i.action === 'chat-read') server.readSeq = i.seq;
      return give({ success: true });
    },
    storage: () => ({ getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) }),
    tab: () => null as any, hasToken: () => true, isActive: () => true, isOnline: () => true, random: () => 0,
  };
  const chat = createChatStore(deps); const groups = createGroupStore(deps, chat);
  stops.push(() => { groups.start(null); chat.start(null); });
  groups.start(1); chat.allow(true); chat.start(1); await settle(); chat.openList(); await settle();
  const group = kind === 'group';
  const enter = async () => { calls.length = 0; if (group) groups.open(5); else chat.openThread(BOB); await settle(); };
  const t = () => (group ? groups.getState().threads[5] : chat.getState().threads[2])!;
  return {
    server, calls, fail, enter, t, seqs: () => (t().messages as any[]).map((m) => m.seq as number), pages: () => calls.filter((c) => c.action.endsWith('-messages')),
    older: () => (group ? groups.loadOlder(5) : chat.loadOlder(2)), markRead: () => (group ? groups.markRead(5) : chat.markRead(2)),
    refresh: async () => { await (group ? groups.poll() : chat.poll()); await settle(); }, leave: () => (group ? groups.close() : chat.closeThread()), chat, groups,
  };
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

for (const kind of ['group', 'chat'] as const) describe(kind === 'group' ? 'a group' : 'a private chat', () => {
  test('many new ones: back to the last read with a little above it, in one request more, without a gap', async () => {
    const a = await open(kind, 200, 100); await a.enter();
    assert.equal(a.t().newFrom, 101); assert.deepEqual(a.seqs(), range(91, 200)); assert.equal(a.t().hasMore, true);
    assert.deepEqual(a.pages().map((c) => [c.before, c.until]), [[undefined, undefined], ['171', '91']]);
    if (kind === 'group') assert.ok(a.groups.getState().players[3], 'the names of the older ones too');
    await a.older(); assert.deepEqual(a.seqs(), range(61, 200)); assert.equal(a.t().newFrom, 101);
  });
  test('nothing new, or all of it in the page: as before, one request', async () => {
    for (const [total, readSeq, from] of [[200, 200, 0], [200, 190, 191], [20, 0, 1]]) {
      const a = await open(kind, total, readSeq); await a.enter(); assert.equal(a.t().newFrom, from); assert.equal(a.pages().length, 1); assert.equal(a.seqs().length, Math.min(total, PAGE));
    }
  });
  test('only my own messages after the last read: nothing is new, and nothing more is asked', async () => {
    const a = await open(kind, 200, 100, (seq) => seq > 100); await a.enter(); assert.equal(a.t().newFrom, 0); assert.equal(a.pages().length, 1);
  });
  test('the older ones did not come: the first new one of the page. Then it moves up as they load', async () => {
    const a = await open(kind, 200, 150); a.fail.older = true; await a.enter(); assert.deepEqual([a.t().status, a.t().newFrom], ['ready', 171]); assert.deepEqual(a.seqs(), range(171, 200));
    a.fail.older = false; await a.older(); assert.equal(a.t().newFrom, 151);
  });
  test('more than the server gives at once: from the oldest that came', async () => {
    const a = await open(kind, 1500, 100); await a.enter(); assert.equal(a.pages().length, 2); assert.equal(a.t().newFrom, 471); assert.equal(a.seqs().length, 1030); await a.older(); assert.equal(a.t().newFrom, 441);
  });
  test('the line stays while it is open, through reading and new messages. Opened again: from the new ones, and what was loaded stays', async () => {
    const a = await open(kind, 100, 100); await a.enter(); assert.equal(a.t().newFrom, 0); a.server.messages.push(a.server.make(101)); await a.refresh(); assert.equal(a.t().newFrom, 0, 'arrived in front of the player'); await a.markRead(); a.leave();
    a.server.messages.push(...range(102, 180).map(a.server.make)); await a.enter();
    assert.equal(a.t().newFrom, 102); assert.deepEqual(a.seqs(), range(71, 180)); assert.equal(a.pages().length, 2);
    await a.markRead(); assert.equal(a.server.readSeq, 180); a.server.messages.push(a.server.make(181)); calls(a); await a.refresh(); assert.equal(a.t().newFrom, 102); assert.equal(a.pages().length, 1, 'only once for each opening');
  });
  const calls = (a: { calls: any[] }) => { a.calls.length = 0; };
  test('opening itself tells the server nothing new: the reading is still by markRead alone', async () => {
    const a = await open(kind, 200, 100); await a.enter(); assert.ok(!a.calls.some((c) => c.action.endsWith('-read'))); await a.markRead(); assert.deepEqual(a.calls.filter((c) => c.action.endsWith('-read')).map((c) => c.seq), [200]);
  });
});

describe('the place on the screen', () => {
  const box = (line: number | null, scrollHeight: number) => ({ scrollTop: 0, clientHeight: 600, scrollHeight, querySelector: () => (line === null ? null : { offsetTop: line }) });
  test('the line near the top, with a little of what was read above it', () => {
    const el = box(900, 5000); assert.equal(placeAtNew(el, 80), true); assert.equal(el.scrollTop, 836);
    const top = box(20, 5000); assert.equal(placeAtNew(top, 80), true); assert.equal(top.scrollTop, 0);
  });
  test('all of it fits with the end, or no line: the end, as before', () => { for (const el of [box(900, 1400), box(null, 5000)]) { assert.equal(placeAtNew(el, 80), false); assert.equal(el.scrollTop, 0); } });
  test('the first new one is not mine, nor of the system', () => {
    assert.equal(firstNew([{ seq: 1 }, { seq: 2, mine: true }, { seq: 3, kind: 'system' }, { seq: 4 }], 1), 4); assert.equal(firstNew([{ seq: 1 }], 1), 0);
  });
  test('both screens: once, not after the player moved, and what opened is read as before', () => {
    for (const [file, mark] of [['GroupThread', 'groupStore.markRead(groupId)'], ['ChatThread', 'chatStore.markRead(friendId)']]) {
      const screen = read(`src/components/chat/${file}.tsx`);
      for (const part of ['!placed.current && newFrom !== null', 'atEndRef.current && placeAtNew(el, NEAR_END)', 'if (atEndRef.current) setSeenSeq(lastSeq)', 'if (document.hidden) return; stop();', 'Boolean(newFrom) && item.seq === newFrom']) assert.ok(screen.includes(part), `${file}: ${part}`);
      assert.equal(screen.split(mark).length - 1, 2);
    }
  });
});
