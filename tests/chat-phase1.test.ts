/**
 * Chat between friends, phase 1: the routes of api/_lib/chat.ts and the SQL files 34 to 36.
 * Offline: a fake database. Its chat_send and chat_list follow 35-chat-functions.sql in plain
 * JavaScript, so these tests check the routes; the SQL itself still has to be tried on matin-test.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: any; private max = Infinity; private sort: [string, boolean] | null = null;
  constructor(private db: FakeDb, private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  select() { return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  not(c: string, _op: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] < v); }
  /** Only the shape chat uses: and(a.eq.1,b.eq.false),and(...) */
  or(expr: string) {
    const groups = [...expr.matchAll(/and\(([^)]*)\)/g)].map((m) => m[1].split(',').map((c) => c.split('.')));
    assert.ok(groups.length > 0, `unexpected or(): ${expr}`);
    return this.on((r) => groups.some((g) => g.every(([c, op, v]) => (String(r[c]) === v) === (op === 'eq'))));
  }
  order(c: string, o?: any) { this.sort = [c, o?.ascending !== false]; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: any; error: any } {
    if (this.db.failing.has(this.table)) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    const rows = this.db.rows(this.table);
    if (this.op === 'insert') {
      const added = [this.payload].flat().map((p: Row) => ({ id: rows.length + 1, revoked_at: null, ...p }));
      rows.push(...added);
      return { data: structuredClone(added), error: null };
    }
    let found = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = rows.filter((r) => !found.includes(r));
    if (this.sort) { const [c, up] = this.sort; found = [...found].sort((a, b) => (a[c] - b[c]) * (up ? 1 : -1)); }
    return { data: structuredClone(found.slice(0, this.max)), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

class FakeDb {
  tables: Record<string, Row[]> = {};
  failing = new Set<string>();
  calls: string[] = [];
  rows(t: string) { return (this.tables[t] ??= []); }
  from(t: string) { return new Query(this, t); }
  async rpc(name: string, a: any): Promise<{ data: any; error: any }> {
    this.calls.push(name);
    const uses = name === 'chat_send' ? ['player_blocks', 'friendships', 'chat_messages'] : ['chat_members', 'chat_messages'];
    if (uses.some((t) => this.failing.has(t))) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    return { data: name === 'chat_send' ? this.send(a) : this.list(a), error: null };
  }
  private send({ p_sender: from, p_recipient: to, p_client_id, p_body }: any) {
    const [low, high] = [Math.min(from, to), Math.max(from, to)];
    const messages = this.rows('chat_messages');
    const out = (status: string, m: Row) => ({ status, conversation_id: m.conversation_id, seq: m.seq, body: m.body, created_at: m.created_at });
    const again = messages.find((m) => m.sender_id === from && m.client_id === p_client_id);
    if (again) {
      const c = this.rows('chat_conversations').find((x) => x.id === again.conversation_id)!;
      return c.player_low === low && c.player_high === high ? out('duplicate', again) : { status: 'invalid' };
    }
    if (this.rows('player_blocks').some((b) => (b.blocker_id === from && b.blocked_id === to) || (b.blocker_id === to && b.blocked_id === from))) return { status: 'blocked' };
    const pair = [String(from), String(to)];
    if (!this.rows('friendships').some((f) => f.status === 'ACCEPTED' && pair.includes(f.user_id) && pair.includes(f.friend_id))) return { status: 'not_friends' };
    const since = (ms: number) => messages.filter((m) => m.sender_id === from && m.created_at > ago(ms)).length;
    if (since(60_000) >= 20 || since(3_600_000) >= 300) return { status: 'rate_limited' };
    let c = this.rows('chat_conversations').find((x) => x.player_low === low && x.player_high === high);
    if (!c) {
      c = { id: this.rows('chat_conversations').length + 1, player_low: low, player_high: high, last_seq: 0 };
      this.rows('chat_conversations').push(c);
      for (const player_id of [from, to]) this.rows('chat_members').push({ conversation_id: c.id, player_id, delivered_seq: 0, read_seq: 0, cleared_seq: 0 });
    }
    c.last_seq += 1;
    const m = { conversation_id: c.id, seq: c.last_seq, sender_id: from, client_id: p_client_id, body: p_body, hidden_for_sender: false, hidden_for_recipient: false, created_at: new Date().toISOString() };
    messages.push(m);
    return out('sent', m);
  }
  private list({ p_player: me, p_since, p_limit }: any) {
    return this.rows('chat_members').filter((x) => x.player_id === me).flatMap((mine) => {
      const other = this.rows('chat_members').find((x) => x.conversation_id === mine.conversation_id && x.player_id !== me)!;
      const seen = this.rows('chat_messages').filter((m) => m.conversation_id === mine.conversation_id && m.seq > mine.cleared_seq
        && m.created_at >= p_since && !(m.sender_id === me ? m.hidden_for_sender : m.hidden_for_recipient)).sort((a, b) => a.seq - b.seq);
      const last = seen.at(-1);
      if (!last) return [];
      return [{
        conversation_id: mine.conversation_id, other_id: other.player_id, seq: last.seq, sender_id: last.sender_id, body: last.body, created_at: last.created_at,
        unread: seen.filter((m) => m.sender_id !== me && m.seq > mine.read_seq).length,
        delivered_seq: mine.delivered_seq, other_delivered_seq: other.delivered_seq, other_read_seq: other.read_seq,
      }];
    }).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, p_limit);
  }
}

let db = new FakeDb();
const proxyDb: any = {
  from: (t: string) => db.from(t), rpc: (n: string, a: any) => db.rpc(n, a),
  channel: () => ({ send: async () => ({}), subscribe: () => ({}) }), removeChannel: async () => ({}),
};

let friends: any;
let C: typeof import('../api/_lib/chat.ts');
let S: typeof import('../api/_lib/playerSession.ts');
let M: typeof import('../api/_lib/playerTokenMode.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  C = await import('../api/_lib/chat.ts');
  S = await import('../api/_lib/playerSession.ts');
  M = await import('../api/_lib/playerTokenMode.ts');
  friends = (await import('../api/friends.ts')).default;
});

const showChat = (value: any) => { db.tables.system_settings = [{ id: 12, version_control: { chatVisible: value } }]; };

// 1 Alice and 2 Bob are friends; 3 Carol asked Alice; 4 Dave is nobody's friend; 5 Eve is Alice's friend.
beforeEach(async () => {
  db = new FakeDb();
  S.__clearSessionCacheForTests();
  M.__setPlayerTokenModeForTests('off');
  for (const [i, name] of ['Alice', 'Bob', 'Carol', 'Dave', 'Eve'].entries()) {
    db.rows('players').push({ id: i + 1, name, username: name.toLowerCase(), uniquePlayerId: `MT-000${i + 1}`, isBlocked: false, password: 'secret-hash' });
    token[i + 1] = (await S.issuePlayerSession(i + 1)).token;
  }
  db.rows('friendships').push(
    { id: 1, user_id: '1', friend_id: '2', status: 'ACCEPTED' },
    { id: 2, user_id: '3', friend_id: '1', status: 'PENDING' },
    { id: 3, user_id: '5', friend_id: '1', status: 'ACCEPTED' },
  );
  showChat(true);
});

async function chat(as: number | null, action: string, input: Row = {}, method?: string) {
  const isGet = (method ?? (['chat-list', 'chat-messages'].includes(action) ? 'GET' : 'POST')) === 'GET';
  const res: any = {
    statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await friends({
      method: isGet ? 'GET' : 'POST',
      query: isGet ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : {},
      body: isGet ? undefined : { action, ...input },
      headers: as ? { authorization: `Bearer ${token[as]}` } : {},
    }, res);
  } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, log: lines.join('\n') };
}
const send = (from: number, to: number, body = 'سلام', clientId: any = randomUUID()) => chat(from, 'chat-send', { friendId: to, clientId, body });
const texts = (r: any) => r.body.messages.map((m: any) => m.body);
const messagesOf = (as: number, input: Row = {}) => chat(as, 'chat-messages', { conversationId: 1, ...input });

const EVERY: Record<string, Row> = {
  'chat-list': {}, 'chat-messages': { conversationId: 1 }, 'chat-send': { friendId: 2, clientId: randomUUID(), body: 'x' },
  'chat-read': { conversationId: 1, seq: 1 }, 'chat-delete-for-me': { conversationId: 1, seq: 1 }, 'chat-delete-conversation': { conversationId: 1 },
  'chat-report': { conversationId: 1, seq: 1, reason: 'other' },
};
const chatRows = () => structuredClone([db.rows('chat_conversations'), db.rows('chat_members'), db.rows('chat_messages')]);

describe('every route: the switch, the token, membership', () => {
  test('hidden by default: refused, whatever the row holds', async () => {
    await send(1, 2);
    const before = chatRows();
    const states: Array<() => void> = [
      () => { db.tables.system_settings = []; }, () => showChat(false), () => showChat('true'), () => db.failing.add('system_settings'),
    ];
    for (const hide of states) {
      hide();
      for (const [action, input] of Object.entries(EVERY)) {
        const r = await chat(1, action, input);
        assert.deepEqual([r.status, r.body.code], [403, 'CHAT_HIDDEN'], action);
      }
    }
    assert.deepEqual(chatRows(), before);
  });

  for (const mode of ['off', 'warn', 'enforce'] as const) {
    test(`${mode}: no token is refused without a sign-out; an ended session is refused`, async () => {
      M.__setPlayerTokenModeForTests(mode);
      for (const [action, input] of Object.entries(EVERY)) {
        const none = await chat(null, action, { ...input, playerId: 1, senderId: 1 });
        assert.deepEqual([none.status, none.body.code, none.body.tokenRequired], [401, 'CHAT_AUTH_REQUIRED', undefined], action);
        token[9] = 'x'.repeat(43);
        const bad = await chat(9, action, input);
        assert.deepEqual([bad.status, bad.body.code], [401, 'SESSION_INVALID'], action);
      }
      assert.deepEqual(chatRows(), [[], [], []]);
    });
  }

  test('not a member: 404, the same as a conversation that does not exist, and nothing changes', async () => {
    await send(1, 2, 'سر');
    const before = chatRows();
    for (const [action, input] of Object.entries(EVERY)) {
      if (!('conversationId' in input)) continue;
      const outsider = await chat(4, action, input);
      const missing = await chat(4, action, { ...input, conversationId: 999 });
      assert.equal(outsider.status, 404, action);
      assert.deepEqual(outsider.body, missing.body, action);
      for (const conversationId of ['', 'abc', -1, '1,2']) assert.equal((await chat(1, action, { ...input, conversationId })).status, 404);
    }
    assert.deepEqual((await chat(4, 'chat-list')).body, { conversations: [] });
    assert.deepEqual(chatRows(), before);
  });

  test('wrong method: 405', async () => {
    assert.equal((await chat(1, 'chat-send', EVERY['chat-send'], 'GET')).status, 405);
    assert.equal((await chat(1, 'chat-list', {}, 'POST')).status, 405);
  });
});

describe('chat-send', () => {
  test('friends, both ways: numbered messages in one conversation', async () => {
    const a = await send(1, 2, '  السلام عليكم\r\nكيف حالك  ');
    assert.equal(a.status, 200);
    assert.deepEqual([a.body.conversationId, a.body.duplicate, a.body.message.seq, a.body.message.mine, a.body.message.body],
      [1, false, 1, true, 'السلام عليكم\nكيف حالك']);
    const b = await send(2, 1, 'وعليكم السلام');
    assert.deepEqual([b.body.conversationId, b.body.message.seq], [1, 2]);
    assert.deepEqual((await messagesOf(2)).body.messages.map((m: any) => [m.seq, m.mine]), [[1, false], [2, true]]);
  });

  test('the sender is the token\'s player, never a field of the body', async () => {
    await chat(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'x', senderId: 5, playerId: 5, p_sender: 5 });
    assert.equal(db.rows('chat_messages')[0].sender_id, 1);
  });

  test('a stranger, a pending request and a block (either way): one same answer, nothing saved', async () => {
    const answers = [await send(1, 4), await send(1, 3), await send(3, 1)];
    db.rows('player_blocks').push({ blocker_id: 2, blocked_id: 1 }, { blocker_id: 1, blocked_id: 5 });
    answers.push(await send(1, 2), await send(2, 1), await send(1, 5), await send(5, 1));
    for (const r of answers) assert.deepEqual([r.status, r.body], [403, { code: 'CHAT_NOT_ALLOWED', error: C.CHAT_MSG.notAllowed }]);
    assert.ok(!C.CHAT_MSG.notAllowed.includes('حظر'));
    assert.deepEqual(chatRows(), [[], [], []]);
  });

  test('a friend whose account is waiting for deletion: refused', async () => {
    db.rows('players')[1].scheduledDeleteAt = ago(-DAY);
    assert.equal((await send(1, 2)).status, 403);
  });

  test('a database failure refuses the message: it never counts as "no block"', async () => {
    for (const table of ['player_blocks', 'friendships', 'chat_messages']) {
      db.failing = new Set([table]);
      const r = await send(1, 2, 'نص خاص');
      assert.deepEqual([r.status, r.body.code], [503, 'CHAT_UNAVAILABLE'], table);
      assert.ok(!r.log.includes('نص خاص'), 'the text is not logged');
    }
    db.failing.clear();
    assert.equal(db.rows('chat_messages').length, 0);
  });

  test('the same clientId again: one message, the first answer, even after the friendship ended', async () => {
    const id = randomUUID();
    const first = await send(1, 2, 'مرة', id);
    db.tables.friendships = [];
    const again = await send(1, 2, 'مرة', id.toUpperCase());
    assert.deepEqual([again.status, again.body.duplicate, again.body.message], [200, true, first.body.message]);
    assert.equal(db.rows('chat_messages').length, 1);
    assert.equal((await send(1, 5, 'مرة', id)).status, 400, 'not for another friend');
  });

  test('20 in a minute and 300 in an hour, over all conversations', async () => {
    for (let i = 0; i < 20; i++) assert.equal((await send(1, i % 2 ? 2 : 5)).status, 200);
    const refused = await send(1, 2);
    assert.deepEqual([refused.status, refused.body.code], [429, 'CHAT_RATE_LIMIT']);
    assert.equal((await send(2, 1)).status, 200, 'the other player is not limited');
    db.rows('chat_messages').forEach((m) => { m.created_at = ago(2 * 60_000); });
    assert.equal((await send(1, 2)).status, 200);
    const old = db.rows('chat_messages')[0];
    for (let i = 0; i < 279; i++) db.rows('chat_messages').push({ ...old, sender_id: 1, seq: 1000 + i, client_id: randomUUID(), created_at: ago(30 * 60_000) });
    assert.equal((await send(1, 2)).status, 429);
  });

  test('empty, invisible, too long or malformed: 400 and the database is not asked', async () => {
    for (const body of ['', ' \n\t ', '\u200b\u200f', '\u0000', undefined, 5, { a: 1 }, 'ا'.repeat(1001)]) {
      assert.equal((await chat(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body })).status, 400, JSON.stringify(body)?.slice(0, 20));
    }
    for (const bad of [{ clientId: 'abc' }, { clientId: undefined }, { friendId: 1 }, { friendId: 'bob' }, { friendId: 2 ** 40 }]) {
      assert.equal((await chat(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'x', ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.ok(!db.calls.includes('chat_send'));
    assert.equal((await send(1, 2, '\u{1F54B}'.repeat(1000))).status, 200, '1000 characters, counted like the database');
    assert.equal(C.cleanChatBody('a\u0000b\ud800c\u0007'), 'abc');
  });

  test('nothing about the message goes to notifications', async () => {
    await send(1, 2);
    assert.equal(db.rows('notifications').length, 0);
  });
});

describe('chat-messages', () => {
  test('30 a page, oldest first, going back with "before"', async () => {
    await send(1, 2, 'm1');
    const first = db.rows('chat_messages')[0];
    for (let seq = 2; seq <= 65; seq++) db.rows('chat_messages').push({ ...first, seq, client_id: randomUUID(), body: `m${seq}` });
    const p1 = await messagesOf(2);
    assert.deepEqual([p1.body.messages.length, p1.body.messages[0].seq, p1.body.messages[29].seq, p1.body.hasMore], [30, 36, 65, true]);
    const p2 = await messagesOf(2, { before: 36 });
    assert.deepEqual([p2.body.messages[0].seq, p2.body.messages[29].seq, p2.body.hasMore], [6, 35, true]);
    const p3 = await messagesOf(2, { before: 6 });
    assert.deepEqual([p3.body.messages.length, p3.body.hasMore], [5, false]);
    assert.equal((await messagesOf(2, { before: 'x' })).status, 400);
  });

  test('a message older than two months is not read back, listed or deleted, though it is still saved', async () => {
    await send(1, 2, 'قديمة'); await send(1, 2, 'على الحد'); await send(1, 2, 'جديدة');
    const [old, edge] = db.rows('chat_messages');
    old.created_at = ago(61 * DAY); edge.created_at = ago(59 * DAY);
    assert.deepEqual(texts(await messagesOf(2)), ['على الحد', 'جديدة']);
    assert.equal((await chat(2, 'chat-list')).body.conversations[0].unread, 2);
    assert.equal((await chat(2, 'chat-delete-for-me', { conversationId: 1, seq: 1 })).status, 404);
    db.rows('chat_messages').forEach((m) => { m.created_at = ago(61 * DAY); });
    assert.deepEqual((await chat(2, 'chat-list')).body, { conversations: [] });
    assert.equal(db.rows('chat_messages').length, 3);
  });

  test('after the friendship ends the conversation can still be read, not written', async () => {
    await send(1, 2, 'باقية');
    db.tables.friendships = [];
    assert.deepEqual(texts(await messagesOf(2)), ['باقية']);
    assert.equal((await send(2, 1)).status, 403);
  });
});

describe('delivered and read', () => {
  test('listing or opening marks delivered; only chat-read marks read, never back or past the end', async () => {
    await send(1, 2); await send(1, 2); await send(1, 2);
    const seen = async () => { const { otherDeliveredSeq, otherReadSeq } = (await messagesOf(1)).body; return [otherDeliveredSeq, otherReadSeq]; };
    assert.deepEqual(await seen(), [0, 0]);
    const list = await chat(2, 'chat-list');
    assert.equal(list.body.conversations[0].unread, 3);
    assert.deepEqual(await seen(), [3, 0]);
    await chat(2, 'chat-read', { conversationId: 1, seq: 2 });
    assert.deepEqual(await seen(), [3, 2]);
    assert.equal((await chat(2, 'chat-list')).body.conversations[0].unread, 1);
    await chat(2, 'chat-read', { conversationId: 1, seq: 1 });
    assert.deepEqual(await seen(), [3, 2]);
    await chat(2, 'chat-read', { conversationId: 1, seq: 999 });
    assert.deepEqual(await seen(), [3, 3]);
    await send(1, 2);
    assert.equal((await chat(2, 'chat-list')).body.conversations[0].unread, 1, 'a later message is not already read');
    assert.equal((await chat(2, 'chat-read', { conversationId: 1, seq: 0 })).status, 400);
  });

  test('hiding "read" works both ways', async () => {
    await send(1, 2); await send(2, 1);
    for (const p of [1, 2]) await chat(p, 'chat-read', { conversationId: 1, seq: 2 });
    db.rows('chat_settings').push({ player_id: 2, hide_read_receipts: true });
    for (const p of [1, 2]) {
      assert.equal((await messagesOf(p)).body.otherReadSeq, null);
      assert.equal((await chat(p, 'chat-list')).body.conversations[0].otherReadSeq, null);
    }
  });
});

describe('deleting, for me only', () => {
  test('one message, of mine or of the other: gone for me, still there for the other', async () => {
    await send(1, 2, 'a'); await send(2, 1, 'b'); await send(1, 2, 'c');
    for (const seq of [2, 3, 3]) assert.equal((await chat(1, 'chat-delete-for-me', { conversationId: 1, seq })).status, 200);
    assert.deepEqual(texts(await messagesOf(1)), ['a']);
    assert.deepEqual(texts(await messagesOf(2)), ['a', 'b', 'c']);
    assert.equal((await chat(1, 'chat-list')).body.conversations[0].lastMessage.body, 'a');
    assert.equal((await chat(1, 'chat-delete-for-me', { conversationId: 1, seq: 50 })).status, 404);
  });

  test('the conversation: empty for me until a new message; the other keeps it and sees no "read"', async () => {
    await send(1, 2, 'a'); await send(1, 2, 'b');
    assert.equal((await chat(2, 'chat-delete-conversation', { conversationId: 1 })).status, 200);
    assert.deepEqual((await chat(2, 'chat-list')).body, { conversations: [] });
    assert.deepEqual(texts(await messagesOf(2)), []);
    assert.deepEqual([texts(await messagesOf(1)), (await messagesOf(1)).body.otherReadSeq], [['a', 'b'], 0]);
    await send(1, 2, 'c');
    const [c] = (await chat(2, 'chat-list')).body.conversations;
    assert.deepEqual([c.lastMessage.body, c.unread], ['c', 1]);
    assert.deepEqual(texts(await messagesOf(2)), ['c']);
  });
});

describe('chat-list', () => {
  test('newest first, only public fields of the other player; one waiting for deletion is left out', async () => {
    await send(1, 2, 'إلى بوب'); await send(5, 1, 'من حواء');
    db.rows('chat_messages')[0].created_at = ago(60_000);
    const { conversations } = (await chat(1, 'chat-list')).body;
    assert.deepEqual(conversations.map((c: any) => [c.player.name, c.lastMessage.mine, c.unread]), [['Eve', false, 1], ['Bob', true, 0]]);
    assert.deepEqual(Object.keys(conversations[0].player).sort(), ['avatarId', 'id', 'name', 'uniquePlayerId', 'username']);
    db.rows('players')[4].scheduledDeleteAt = ago(-DAY);
    assert.deepEqual((await chat(1, 'chat-list')).body.conversations.map((c: any) => c.player.name), ['Bob']);
  });

  test('a database failure is an error, not an empty list', async () => {
    db.failing.add('chat_messages');
    assert.equal((await chat(1, 'chat-list')).status, 503);
  });
});

describe('the SQL files', () => {
  const code = (p: string) => read(`supabase/hotfix/${p}`).replace(/--.*$/gm, '');
  const tables = ['chat_conversations', 'chat_members', 'chat_messages', 'chat_settings'];

  test('34: every table is for the server only', () => {
    const sql = code('34-chat-tables.sql');
    for (const t of tables) {
      assert.match(sql, new RegExp(`ALTER TABLE public\\.${t}\\s+ENABLE ROW LEVEL SECURITY`));
      assert.match(sql, new RegExp(`REVOKE ALL ON [^;]*public\\.${t}[^;]*FROM PUBLIC, anon, authenticated;`));
      assert.match(sql, new RegExp(`GRANT [^;]*public\\.${t}[^;]*TO service_role;`));
      assert.match(code('34-rollback.sql'), new RegExp(`DROP TABLE IF EXISTS public\\.${t};`));
    }
    assert.doesNotMatch(sql, /CREATE POLICY|TO (anon|authenticated)|ADD TABLE/i);
  });

  test('35: only the server runs the functions; the limits are the ones of the routes', () => {
    const sql = code('35-chat-functions.sql');
    for (const f of ['chat_send(integer, integer, uuid, text)', 'chat_list(integer, timestamptz, integer)']) {
      assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`));
      assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION public.${f} TO service_role;`));
      assert.ok(code('35-rollback.sql').includes(`DROP FUNCTION IF EXISTS public.${f};`));
    }
    assert.doesNotMatch(sql, /SECURITY DEFINER|EXCEPTION/i);
    assert.ok(sql.includes(`char_length(p_body) > ${C.CHAT_BODY_MAX}`));
    assert.match(sql, /interval '1 minute'\) >= 20\b/);
    assert.match(sql, /interval '1 hour'\) >= 300\b/);
  });

  test('36: row 12, hidden, and never over another feature', () => {
    const sql = code('36-chat-switch.sql');
    assert.equal(C.CHAT_SETTINGS_ROW_ID, 12);
    assert.match(sql, /VALUES \(12, '\{"chatVisible":false\}'::jsonb\)\s+ON CONFLICT \(id\) DO NOTHING;/);
    assert.match(sql, /RAISE EXCEPTION/);
    assert.match(code('36-rollback.sql'), /DELETE FROM public\.system_settings WHERE id = 12 AND version_control \? 'chatVisible';/);
  });
});
