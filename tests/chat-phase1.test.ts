/**
 * Chat between friends, phase 1: the routes of api/_lib/chat.ts and the SQL files 34 to 36.
 * Offline: a fake database. Its chat_send, chat_list and chat_set_block follow 35-chat-functions.sql
 * and 38-chat-block.sql in plain JavaScript, so these tests check the routes; the SQL itself still has to be tried on matin-test.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); // made up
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
  upsert(p: any, o: { onConflict: string }) {
    const keys = o.onConflict.split(',');
    this.db.tables[this.table] = this.db.rows(this.table).filter((r) => !keys.every((k) => r[k] === p[k]));
    return this.insert(p);
  }
  private asked: string[] = [];
  eq(c: string, v: any) { this.asked.push(c); return this.on((r) => String(r[c]) === String(v)); }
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
    // Until a test has it (SQL 55): the age of nobody is asked
    if (this.table === 'chat_age_confirmations' && !this.db.tables[this.table]) return { data: null, error: { code: 'PGRST205' } };
    if (this.db.failing.has(this.table)) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    if (this.db.before38 && this.asked.includes('chat_blocked')) return { data: null, error: { code: '42703' } };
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
  /** The columns and the function of SQL 38 are not there. */
  before38 = false;
  calls: string[] = [];
  rows(t: string) { return (this.tables[t] ??= []); }
  from(t: string) { return new Query(this, t); }
  async rpc(name: string, a: any): Promise<{ data: any; error: any }> {
    this.calls.push(name);
    const uses = name === 'chat_send' ? ['player_blocks', 'friendships', 'chat_messages'] : ['chat_members', 'chat_messages'];
    if (uses.some((t) => this.failing.has(t))) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    if (name === 'chat_set_block') return this.before38 ? { data: null, error: { code: 'PGRST202' } } : { data: this.setBlock(a), error: null };
    return { data: name === 'chat_send' ? this.send(a) : this.list(a), error: null };
  }
  private friends(a: number, b: number) {
    const pair = [String(a), String(b)];
    return this.rows('friendships').some((f) => f.status === 'ACCEPTED' && pair.includes(f.user_id) && pair.includes(f.friend_id));
  }
  private conversation(a: number, b: number) {
    return this.rows('chat_conversations').find((x) => x.player_low === Math.min(a, b) && x.player_high === Math.max(a, b));
  }
  private newConversation(a: number, b: number) {
    const c = { id: this.rows('chat_conversations').length + 1, player_low: Math.min(a, b), player_high: Math.max(a, b), last_seq: 0 };
    this.rows('chat_conversations').push(c);
    for (const player_id of [a, b]) this.rows('chat_members').push({ conversation_id: c.id, player_id, delivered_seq: 0, read_seq: 0, cleared_seq: 0, chat_blocked: false });
    return c;
  }
  private setBlock({ p_player: me, p_other: other, p_blocked }: any) {
    let c: Row | undefined = this.conversation(me, other);
    if (!c && !p_blocked) return 'ok';
    if (!c && !this.friends(me, other)) return 'not_allowed';
    c ??= this.newConversation(me, other);
    this.rows('chat_members').find((x) => x.conversation_id === c!.id && x.player_id === me)!.chat_blocked = p_blocked;
    return 'ok';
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
    let c: Row | undefined = this.conversation(from, to);
    const profile = (a: number, b: number) => this.rows('player_blocks').some((x) => x.blocker_id === a && x.blocked_id === b);
    const inChat = (a: number) => !!c && this.rows('chat_members').some((x) => x.conversation_id === c!.id && x.player_id === a && x.chat_blocked);
    if (profile(from, to) || inChat(from)) return { status: 'blocked_by_me' };
    if (profile(to, from) || !this.friends(from, to)) return { status: 'not_friends' };
    const silent = inChat(to);
    const since = (ms: number) => messages.filter((m) => m.sender_id === from && m.created_at > ago(ms)).length;
    if (since(60_000) >= 20 || since(3_600_000) >= 300) return { status: 'rate_limited' };
    c ??= this.newConversation(from, to);
    c.last_seq += 1;
    const m = { conversation_id: c.id, seq: c.last_seq, sender_id: from, client_id: p_client_id, body: p_body, hidden_for_sender: false, hidden_for_recipient: silent, silent_blocked: silent, created_at: new Date().toISOString() };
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
  channel: (topic: string) => ({ send: async (m: any) => { pings.push({ topic, event: m.event, payload: m.payload }); }, subscribe: () => ({}) }), removeChannel: async () => ({}),
};
let pings: Row[] = [];
let pushes: Row[] = [];
/** The notification to the phone takes this long. */
let slowPush: Promise<void> | undefined;

let friends: any;
let C: typeof import('../api/_lib/chat.ts');
let S: typeof import('../api/_lib/playerSession.ts');
let M: typeof import('../api/_lib/playerTokenMode.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { pushes.push(p); await slowPush; } } });
  C = await import('../api/_lib/chat.ts');
  S = await import('../api/_lib/playerSession.ts');
  M = await import('../api/_lib/playerTokenMode.ts');
  friends = (await import('../api/friends.ts')).default;
});

const showChat = (value: any) => { db.tables.system_settings = [{ id: 12, version_control: { chatVisible: value } }]; };

// 1 Alice and 2 Bob are friends; 3 Carol asked Alice; 4 Dave is nobody's friend; 5 Eve is Alice's friend.
beforeEach(async () => {
  db = new FakeDb();
  pings = []; pushes = [];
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

const list = async (as: number) => (await chat(as, 'chat-list')).body;

const CONTEXT = Symbol.for('@vercel/request-context');
/** As on Vercel: what is left for after the answer. */
async function onVercel<T>(run: (later: Promise<unknown>[]) => Promise<T>): Promise<T> {
  const later: Promise<unknown>[] = [];
  (globalThis as any)[CONTEXT] = { get: () => ({ waitUntil: (work: Promise<unknown>) => { later.push(work); } }) };
  try { return await run(later); } finally { delete (globalThis as any)[CONTEXT]; }
}

const EVERY: Record<string, Row> = {
  'chat-list': {}, 'chat-messages': { conversationId: 1 }, 'chat-send': { friendId: 2, clientId: randomUUID(), body: 'x' },
  'chat-read': { conversationId: 1, seq: 1 }, 'chat-delete-for-me': { conversationId: 1, seq: 1 }, 'chat-delete-conversation': { conversationId: 1 },
  'chat-report': { conversationId: 1, seq: 1, reason: 'other' }, 'chat-block': { friendId: 2, blocked: true },
  'chat-delete-for-all': { conversationId: 1, seq: 1 }, 'chat-react': { conversationId: 1, seq: 1, reaction: 1 },
  'chat-forward': { conversationId: 1, seq: 1, to: [{ friendId: 2, clientId: randomUUID() }] },
  'chat-prefs': { conversationId: 1, mute: 'always' }, 'chat-search': { conversationId: 1, text: 'سلام' },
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
    assert.deepEqual(await list(4), { conversations: [] });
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

  test('a stranger, a pending request and a player who blocked me from the profile: one same answer, nothing saved', async () => {
    const answers = [await send(1, 4), await send(1, 3), await send(3, 1)];
    db.rows('player_blocks').push({ blocker_id: 2, blocked_id: 1 }, { blocker_id: 1, blocked_id: 5 });
    db.rows('friendships').splice(0); // a block from the profile ends it
    answers.push(await send(1, 2), await send(5, 1));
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

  test('deleting several for me: mine and theirs, each hidden on its own side only', async () => {
    await send(1, 2, 'a'); await send(2, 1, 'b'); await send(1, 2, 'c');
    assert.equal((await chat(1, 'chat-delete-for-me', { conversationId: 1, seqs: [1, 2, 99] })).status, 200);
    assert.deepEqual([texts(await messagesOf(1)), texts(await messagesOf(2))], [['c'], ['a', 'b', 'c']]);
    for (const seqs of [[], [1, 'x'], [0], Array.from({ length: C.CHAT_DELETE_MAX + 1 }, (_, n) => n + 1)]) {
      assert.equal((await chat(1, 'chat-delete-for-me', { conversationId: 1, seqs })).status, 400);
    }
    assert.equal((await chat(1, 'chat-delete-for-me', { conversationId: 1, seqs: [98, 99] })).status, 404);
    assert.equal(readFileSync(new URL('../src/lib/chatStore.ts', import.meta.url), 'utf8').match(/CHAT_DELETE_MAX = (\d+)/)![1], String(C.CHAT_DELETE_MAX));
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
    assert.deepEqual(await list(2), { conversations: [] });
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

  test('who hides being online: delivered only by opening the conversation, not by the app asking by itself', async () => {
    db.rows('player_notification_prefs').push({ player_id: 2, presence_enabled: false });
    const delivered = async () => { const { body } = await messagesOf(1); return [body.otherDeliveredSeq, body.messages.at(-1).delivered, (await list(1)).conversations[0].otherDeliveredSeq]; };
    await send(1, 2); await send(1, 2);
    assert.equal((await list(2)).conversations[0].unread, 2, 'still shown to them');
    await messagesOf(2);
    assert.deepEqual(await delivered(), [0, false, 0]);
    await messagesOf(2, { open: '1' });
    assert.deepEqual(await delivered(), [2, true, 2]);
    await send(1, 2); await list(2);
    assert.deepEqual(await delivered(), [2, false, 2]);
    await chat(2, 'chat-read', { conversationId: 1, seq: 3 });
    assert.deepEqual(await delivered(), [3, true, 3]);
    // Shown again: as everyone
    db.tables.player_notification_prefs = [];
    await send(1, 2); await list(2);
    assert.deepEqual(await delivered(), [4, true, 4]);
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
    assert.deepEqual(await list(2), { conversations: [] });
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

describe('blocking', () => {
  const block = (as: number, friendId: number, blocked = true) => chat(as, 'chat-block', { friendId, blocked });
  /** From the profile, as block-player does. */
  const blockProfile = (as: number, other: number) => {
    db.rows('player_blocks').push({ blocker_id: as, blocked_id: other });
    db.tables.friendships = db.rows('friendships').filter((f) => ![f.user_id, f.friend_id].every((x) => [String(as), String(other)].includes(x)));
  };
  const ticks = (r: any) => r.body.messages.filter((m: any) => m.mine).map((m: any) => m.delivered);
  /** The times and numbers of two runs differ; nothing else may. */
  const shape = (r: any) => JSON.parse(JSON.stringify({ status: r.status, body: r.body }, (k, v) => (k === 'createdAt' ? 't' : v)));

  test('what the player blocked in the chat writes never reaches the other, by any route, also after unblocking', async () => {
    await send(1, 2, 'قبل'); await send(2, 1, 'رد');
    await list(1); await chat(1, 'chat-read', { conversationId: 1, seq: 2 });
    const before = [await list(1), (await messagesOf(1)).body.messages];
    await block(1, 2);
    const sent = await send(2, 1, 'صامتة');
    assert.deepEqual([sent.status, sent.body.message.body, sent.body.message.delivered], [200, 'صامتة', false]);
    assert.deepEqual(db.rows('chat_messages').map((m) => [m.silent_blocked, m.hidden_for_recipient]), [[false, false], [false, false], [true, true]]);

    const nothing = async () => {
      const { conversations } = await list(1);
      assert.deepEqual(conversations.map((c: any) => [c.lastMessage.body, c.unread]), before[0].conversations.map((c: any) => [c.lastMessage.body, c.unread]));
      assert.deepEqual((await messagesOf(1)).body.messages, before[1]);
      assert.deepEqual((await messagesOf(1, { before: 4 })).body.messages, before[1]);
      const missing = await chat(1, 'chat-report', { conversationId: 1, seq: 99, reason: 'other' });
      for (const [action, input] of [['chat-report', { reason: 'other' }], ['chat-delete-for-me', {}]] as const) {
        const r = await chat(1, action, { conversationId: 1, seq: 3, ...input });
        assert.deepEqual([r.status, r.body], [404, missing.body], action);
      }
      assert.equal(db.rows('notifications').length, 0);
    };
    await nothing();
    await block(1, 2, false);
    await nothing();
    assert.deepEqual([texts(await messagesOf(2)), ticks(await messagesOf(2))], [['قبل', 'رد', 'صامتة'], [true, false]]);
    assert.equal((await list(2)).conversations[0].lastMessage.body, 'صامتة');
  });

  test('one tick for ever, also when later messages arrive and are read', async () => {
    await send(2, 1, 'a');
    await block(1, 2); await send(2, 1, 'صامتة'); await block(1, 2, false);
    await send(2, 1, 'b');
    assert.deepEqual(texts(await messagesOf(1)), ['a', 'b']);
    await chat(1, 'chat-read', { conversationId: 1, seq: 3 });
    const r = await messagesOf(2);
    assert.deepEqual([ticks(r), r.body.otherReadSeq], [[true, false, true], 3]);
  });

  test('blocked in the chat: every answer is the one of a friend who has not opened the app', async () => {
    const run = async (blocked: boolean) => {
      db.tables = { ...db.tables, chat_conversations: [], chat_members: [], chat_messages: [], chat_word_warnings: [] };
      await send(2, 1, 'أول'); await messagesOf(1);
      if (blocked) await block(1, 2);
      const id = randomUUID();
      const answers = [await send(2, 1, 'ثان', id), await send(2, 1, 'ثان', id), await send(2, 1, 'يا غبي'), await messagesOf(2), await chat(2, 'chat-list')];
      for (let i = 0; i < 18; i++) answers.push(await send(2, 1));
      assert.equal(answers.at(-1)!.status, 429, 'the same limit');
      answers.push(await send(2, 1, 'ا'.repeat(1001)), await messagesOf(2), await chat(2, 'chat-delete-for-me', { conversationId: 1, seq: 2 }), await messagesOf(2));
      assert.ok(!/silent|block|حظر/i.test(JSON.stringify(answers)));
      return answers.map(shape);
    };
    assert.deepEqual(await run(true), await run(false));
  });

  test('the player who blocked: refused with the reason until unblocking; the friendship is not touched', async () => {
    await send(1, 2);
    const friendships = structuredClone(db.rows('friendships'));
    assert.deepEqual([(await block(1, 2)).status, (await list(1)).blockedIds], [200, [2]]);
    const r = await send(1, 2);
    assert.deepEqual([r.status, r.body], [403, { code: 'CHAT_BLOCKED_BY_ME', error: 'ألغِ الحظر لتتمكن من المراسلة' }]);
    assert.equal((await list(2)).blockedIds, undefined, 'only for who blocked');
    assert.equal((await send(1, 5)).status, 200, 'only this friend');
    assert.deepEqual([db.rows('friendships'), db.rows('player_blocks')], [friendships, []]);
    await block(1, 2, false);
    assert.deepEqual([(await send(1, 2)).status, (await list(1)).blockedIds], [200, undefined]);
    assert.deepEqual((await messagesOf(2)).body.messages.length, 2);
    blockProfile(1, 2);
    assert.equal((await send(1, 2)).body.code, 'CHAT_BLOCKED_BY_ME');
  });

  test('both blocked: each has to unblock, and is told only of their own', async () => {
    await send(1, 2); await block(1, 2); await block(2, 1);
    for (const [a, b] of [[1, 2], [2, 1]]) assert.equal((await send(a, b)).body.code, 'CHAT_BLOCKED_BY_ME');
    await block(2, 1, false);
    assert.equal((await send(2, 1)).status, 200);
    assert.equal(db.rows('chat_messages').at(-1)!.silent_blocked, true);
  });

  test('blocked from the profile: every answer is the one of a plain end of the friendship, and nothing is saved', async () => {
    const run = async (end: () => void) => {
      db.tables = { ...db.tables, chat_conversations: [], chat_members: [], chat_messages: [], player_blocks: [] };
      db.tables.friendships = [{ id: 1, user_id: '1', friend_id: '2', status: 'ACCEPTED' }];
      await send(2, 1, 'قبل'); await messagesOf(1);
      end();
      const answers = [await send(2, 1, 'بعد'), await messagesOf(2), await chat(2, 'chat-list')];
      assert.deepEqual([answers[0].body.code, answers[1].body.canSend, db.rows('chat_messages').length], ['CHAT_NOT_ALLOWED', false, 1]);
      return answers.map(shape);
    };
    assert.deepEqual(await run(() => blockProfile(1, 2)), await run(() => { db.tables.friendships = []; }));
    // Whatever left a friendship beside the block, nothing arrives
    db.rows('player_blocks').push({ blocker_id: 1, blocked_id: 2 });
    db.rows('friendships').push({ id: 9, user_id: '1', friend_id: '2', status: 'ACCEPTED' });
    assert.equal((await send(2, 1)).body.code, 'CHAT_NOT_ALLOWED');
    assert.equal((await send(1, 2)).body.code, 'CHAT_BLOCKED_BY_ME', 'who blocked is told to unblock');
  });

  test('the writing box: friends, also blocked in the chat; not after the friendship ended or a block from the profile', async () => {
    const canSend = async (as: number) => (await messagesOf(as)).body.canSend;
    await send(1, 2);
    await block(1, 2); assert.equal(await canSend(2), true);
    db.tables.friendships = []; assert.deepEqual([await canSend(1), await canSend(2)], [false, false]);
    assert.equal((await send(2, 1)).body.code, 'CHAT_NOT_ALLOWED', 'not friends any more: said as to anyone');
    blockProfile(1, 2);
    assert.deepEqual([await canSend(1), await canSend(2)], [false, false]);
    blockProfile(2, 1);
    assert.deepEqual([await canSend(1), await canSend(2)], [false, false]);
  });

  test('chat-block: a friend without a conversation; not a stranger; malformed refused', async () => {
    assert.equal((await block(1, 2)).status, 200);
    assert.deepEqual(await list(1), { conversations: [], blockedIds: [2] });
    assert.deepEqual(await list(2), { conversations: [] });
    assert.equal((await send(2, 1)).status, 200);
    assert.deepEqual((await list(1)).conversations, []);
    assert.equal((await block(1, 4)).status, 404);
    assert.equal((await block(1, 4, false)).status, 200);
    for (const bad of [{ friendId: 1 }, { friendId: 'x' }, { blocked: 'true' }, { blocked: undefined }]) {
      assert.equal((await chat(1, 'chat-block', { friendId: 2, blocked: true, ...bad })).status, 400);
    }
  });

  test('before SQL 38 the chat works as it did; only blocking in it is refused', async () => {
    db.before38 = true;
    await send(1, 2, 'x');
    db.rows('chat_messages').forEach((m) => { delete m.silent_blocked; });
    assert.deepEqual([(await list(2)).conversations.length, texts(await messagesOf(2)), ticks(await messagesOf(1))], [1, ['x'], [true]]);
    assert.equal((await block(1, 2)).status, 503);
  });
});

describe('replies, reactions, deleting for both, search, muting (SQL 40)', () => {
  /** The columns of SQL 40 in the fake database. */
  const upgrade = () => {
    db.rows('chat_members').forEach((m) => { m.muted_until ??= null; m.open_until ??= null; m.pinned ??= false; });
    db.rows('chat_conversations').forEach((c) => { c.live_key ??= `${c.id}`.repeat(64); });
    db.rows('chat_messages').forEach((m) => { m.reply_seq ??= null; m.sender_reaction ??= 0; m.recipient_reaction ??= 0; });
  };
  const at = async (as: number, seq: number) => (await messagesOf(as)).body.messages.find((m: any) => m.seq === seq);
  const reply = (from: number, to: number, body: string, replyTo: any) => chat(from, 'chat-send', { friendId: to, clientId: randomUUID(), body, replyTo });
  beforeEach(async () => { await send(1, 2, 'السؤال'); upgrade(); pings = []; pushes = []; });

  test('a reply shows the message as each of the two may see it now', async () => {
    const r = await reply(2, 1, 'الجواب', 1);
    assert.deepEqual(r.body.message.replyTo, { seq: 1, mine: false, body: 'السؤال' });
    assert.deepEqual((await at(1, 2)).replyTo, { seq: 1, mine: true, body: 'السؤال' });
    await chat(2, 'chat-delete-for-me', { conversationId: 1, seq: 1 });
    assert.deepEqual((await at(2, 2)).replyTo, { seq: 1, mine: false, body: '', missing: true });
    assert.equal((await at(1, 2)).replyTo.body, 'السؤال');
    for (const bad of [99, 98, 'x', -1]) assert.equal((await reply(2, 1, 'x', bad)).body.message.replyTo, undefined);
  });

  test('a silent message is never shown through a reply to it', async () => {
    await chat(2, 'chat-block', { friendId: 1, blocked: true });
    await send(1, 2, 'صامتة');
    await chat(2, 'chat-block', { friendId: 1, blocked: false });
    await reply(1, 2, 'بعدها', 2);
    const seen = await messagesOf(2);
    assert.ok(!JSON.stringify(seen.body).includes('صامتة'));
    assert.equal((await at(2, 3)).replyTo.missing, true);
  });

  test('deleting for both: mine, within an hour; the text is gone from the conversation, the replies and search', async () => {
    await reply(2, 1, 'الجواب', 1);
    const del = (as: number, seq: number) => chat(as, 'chat-delete-for-all', { conversationId: 1, seq });
    assert.equal((await del(2, 1)).status, 404, 'not theirs to delete');
    db.rows('chat_messages')[0].created_at = ago(61 * 60_000);
    assert.equal((await del(1, 1)).status, 400);
    db.rows('chat_messages')[0].created_at = ago(59 * 60_000);
    assert.equal((await del(1, 1)).status, 200);
    assert.equal(db.rows('chat_messages')[0].body, C.DELETED_BODY);
    for (const as of [1, 2]) {
      const m = await at(as, 1);
      assert.deepEqual([m.deleted, m.body, (await at(as, 2)).replyTo.missing], [true, '', true]);
      assert.deepEqual((await chat(as, 'chat-search', { conversationId: 1, text: 'السؤال' })).body.results, []);
    }
    assert.equal((await chat(2, 'chat-react', { conversationId: 1, seq: 1, reaction: 1 })).status, 404);
    await del(2, 2);
    const [c] = (await list(1)).conversations;
    assert.deepEqual([c.lastMessage.deleted, c.lastMessage.body], [true, '']);
  });

  describe('a message deleted for both is evidence for 72 hours', () => {
    const report = (as: number, seq = 1) => chat(as, 'chat-report', { conversationId: 1, seq, reason: 'other' });
    const del = (seq = 1) => chat(1, 'chat-delete-for-all', { conversationId: 1, seq });

    test('kept encrypted and aside; no route shows it, to either of the two', async () => {
      const sealed = db.rows('chat_messages')[0].body;
      await del();
      assert.deepEqual(db.rows('chat_deleted_texts').map((r) => [r.conversation_id, r.seq, r.body]), [[1, 1, sealed]]);
      assert.ok(!sealed.includes('السؤال'));
      const seen = [];
      for (const as of [1, 2]) seen.push(await list(as), (await messagesOf(as)).body, (await chat(as, 'chat-search', { conversationId: 1, text: 'السؤال' })).body);
      const r = await report(2);
      seen.push(r.body, r.log, pings, pushes);
      assert.ok(!JSON.stringify(seen).includes('السؤال') && !JSON.stringify(seen).includes(sealed));
    });

    test('reported: the copy goes to the report, and who wrote it cannot take it back', async () => {
      await del();
      assert.equal((await report(2)).status, 200);
      const { openChat } = await import('../api/_lib/chatCrypto.ts');
      assert.equal(openChat(db.rows('player_reports')[0].chat_body, 1), 'السؤال');
      for (const [action, input] of [['chat-delete-for-all', { seq: 1 }], ['chat-delete-for-me', { seq: 1 }], ['chat-delete-conversation', {}]] as const) await chat(1, action, { conversationId: 1, ...input });
      assert.deepEqual([db.rows('player_reports').length, db.rows('chat_deleted_texts').length], [1, 1]);
      assert.ok(openChat(db.rows('chat_deleted_texts')[0].body, 1), 'not written over with the mark');
    });

    test('not by its writer, an outsider, or after 72 hours', async () => {
      await del();
      assert.deepEqual([(await report(1)).status, (await report(4)).status], [400, 404]);
      db.rows('chat_deleted_texts')[0].deleted_at = ago(72 * 3_600_000 + 1000);
      assert.equal((await report(2)).status, 410);
      assert.equal(db.rows('player_reports').length, 0);
    });

    test('a silent message is not given away by reporting it', async () => {
      await chat(2, 'chat-block', { friendId: 1, blocked: true });
      await send(1, 2, 'صامتة'); await del(2);
      assert.equal((await report(2, 2)).status, 404);
    });

    test('before SQL 41: refused, and the message stays as it was', async () => {
      const sealed = db.rows('chat_messages')[0].body;
      db.failing.add('chat_deleted_texts');
      assert.equal((await del()).status, 503);
      assert.equal(db.rows('chat_messages')[0].body, sealed);
    });
  });

  test('after the block ended: a silent message still tells nothing, whatever is done to it', async () => {
    await chat(2, 'chat-block', { friendId: 1, blocked: true });
    await send(1, 2, 'صامتة');
    await chat(2, 'chat-block', { friendId: 1, blocked: false });
    pings = []; pushes = [];
    assert.equal((await chat(1, 'chat-react', { conversationId: 1, seq: 2, reaction: 3 })).status, 200);
    assert.equal((await chat(1, 'chat-delete-for-all', { conversationId: 1, seq: 2 })).status, 200);
    assert.deepEqual([pings, pushes, await at(2, 2)], [[], [], undefined]);
  });

  test('a reaction: one for each, taken back with 0; friends only', async () => {
    const react = (as: number, reaction: any) => chat(as, 'chat-react', { conversationId: 1, seq: 1, reaction });
    await react(1, 2); await react(2, 5);
    assert.deepEqual([(await at(1, 1)).reaction, (await at(1, 1)).otherReaction], [2, 5]);
    assert.deepEqual([(await at(2, 1)).reaction, (await at(2, 1)).otherReaction], [5, 2]);
    await react(2, 0);
    assert.equal((await at(1, 1)).otherReaction, undefined);
    for (const bad of [7, -1, 1.5, '1', undefined]) assert.equal((await react(1, bad)).status, 400);
    db.tables.friendships = [];
    assert.equal((await react(1, 1)).status, 403);
  });

  test('blocked in the chat: the reaction is answered as usual and never shown to who blocked', async () => {
    await chat(2, 'chat-block', { friendId: 1, blocked: true });
    pings = [];
    assert.equal((await chat(1, 'chat-react', { conversationId: 1, seq: 1, reaction: 3 })).status, 200);
    assert.equal((await at(2, 1)).otherReaction, undefined);
    assert.equal((await chat(2, 'chat-react', { conversationId: 1, seq: 1, reaction: 3 })).status, 403);
    assert.deepEqual(pings, []);
  });

  test('muting: 8 hours, a week, always, off; the count stays; it ends by itself, and is mine alone', async () => {
    const mute = (how: any) => chat(2, 'chat-prefs', { conversationId: 1, mute: how });
    const hours = async () => { const c = (await list(2)).conversations[0]; return c.mutedUntil ? Math.round((Date.parse(c.mutedUntil) - Date.now()) / 3_600_000) : 0; };
    await mute('8h'); assert.equal(await hours(), 8);
    await mute('week'); assert.equal(await hours(), 168);
    await mute('always'); assert.ok(await hours() > 1e7);
    await send(1, 2);
    assert.deepEqual([pushes.length, (await list(2)).conversations[0].unread, (await list(1)).conversations[0].mutedUntil], [0, 2, undefined]);
    db.rows('chat_members').find((m) => m.player_id === 2)!.muted_until = ago(1000);
    await send(1, 2);
    assert.deepEqual([pushes.length, (await list(2)).conversations[0].mutedUntil], [1, undefined], 'over: notified again');
    await mute('8h'); await mute('off'); assert.equal(await hours(), 0);
    for (const bad of [undefined, 'forever', 8, 'toString', true]) assert.equal((await mute(bad)).status, 400);
  });

  test('pinning is mine alone, and nothing else can be set', async () => {
    await chat(2, 'chat-prefs', { conversationId: 1, pinned: true, chat_blocked: true, muted_until: 'x' });
    const [mine, theirs] = [await list(2), await list(1)];
    assert.deepEqual([mine.conversations[0].pinned, mine.conversations[0].mutedUntil, theirs.conversations[0].pinned, mine.blockedIds], [true, undefined, undefined, undefined]);
  });

  test('search opens the texts, forgives spelling, and finds only what the player can see', async () => {
    await send(2, 1, 'مراجعة سورة البقرة غداً إن شاء الله');
    const find = async (as: number, text: any) => (await chat(as, 'chat-search', { conversationId: 1, text })).body.results?.map((m: any) => m.seq);
    assert.deepEqual([await find(1, 'مراجعه'), await find(2, 'البقره'), await find(1, 'آل عمران')], [[2], [2], []]);
    await chat(1, 'chat-delete-for-me', { conversationId: 1, seq: 2 });
    assert.deepEqual([await find(1, 'البقرة'), await find(2, 'البقرة')], [[], [2]]);
    for (const bad of ['', 'ا', ' ', 5, 'ا'.repeat(101)]) assert.equal((await chat(1, 'chat-search', { conversationId: 1, text: bad })).status, 400);
  });

  test('search in all the conversations: only my own, each result with its conversation, one long one does not hide the others', async () => {
    await send(2, 1, 'مراجعة سورة البقرة');
    const { conversation_id: _c, ...base } = db.rows('chat_messages')[0];
    db.rows('chat_conversations').push({ id: 50, player_low: 1, player_high: 3, last_seq: 30 }, { id: 51, player_low: 2, player_high: 3, last_seq: 1 });
    for (const [c, a, b] of [[50, 1, 3], [51, 2, 3]]) for (const player_id of [a, b]) db.rows('chat_members').push({ conversation_id: c, player_id, delivered_seq: 0, read_seq: 0, cleared_seq: 0, chat_blocked: false });
    const { sealChat } = await import('../api/_lib/chatCrypto.ts');
    const put = (conversation_id: number, seq: number, sender_id: number, over = {}) => db.rows('chat_messages').push({
      ...base, conversation_id, seq, sender_id, client_id: randomUUID(), body: sealChat('البقرة', sender_id), hidden_for_sender: false, hidden_for_recipient: false, created_at: ago(60_000 - seq), ...over });
    for (let seq = 1; seq <= 30; seq++) put(50, seq, 3);
    put(51, 1, 2);
    const all = async (as: number, text: any = 'البقره') => (await chat(as, 'chat-search', { text })).body;
    const mine = await all(1);
    assert.deepEqual([mine.results.filter((r: any) => r.conversationId === 50).length, mine.results.filter((r: any) => r.conversationId === 1).length, mine.partial], [10, 1, true]);
    assert.ok(!mine.results.some((r: any) => r.conversationId === 51), 'never a conversation of others');
    assert.deepEqual((await all(4)).results, []);
    assert.deepEqual((await all(1, 'آل عمران')).results, []);
    db.rows('chat_members').find((p) => p.conversation_id === 50 && p.player_id === 1)!.cleared_seq = 30;
    assert.deepEqual((await all(1)).results.map((r: any) => r.conversationId), [1], 'not a cleared one');
    for (const bad of [undefined, 'ا', 5]) assert.equal((await chat(1, 'chat-search', { text: bad })).status, 400);
  });

  test('back to one message in a single page', async () => {
    const first = db.rows('chat_messages')[0];
    for (let seq = 2; seq <= 90; seq++) db.rows('chat_messages').push({ ...first, seq, client_id: randomUUID() });
    const r = (await messagesOf(1, { before: 61, until: 5 })).body;
    assert.deepEqual([r.messages[0].seq, r.messages.at(-1).seq, r.messages.length, r.hasMore], [5, 60, 56, true]);
  });

  test('a new message: an empty signal on the secret channel, and a notification with who and never what', async () => {
    const [one, two] = [(await messagesOf(1)).body.channel, (await messagesOf(2)).body.channel];
    assert.equal(one, `chat-${'1'.repeat(64)}`); assert.equal(one, two);
    assert.equal((await list(2)).conversations[0].channel, one);
    pings = [];
    await send(1, 2, 'كلام سري');
    assert.deepEqual(pings, [{ topic: one, event: 'changed', payload: {} }]);
    assert.equal(pushes.length, 1);
    assert.deepEqual([pushes[0].title, pushes[0].body, pushes[0].receiverId, pushes[0].targetUrl, pushes[0].tag], ['متين', 'رسالة جديدة من Alice', '2', '/friends?chat=1', 'chat_1']);
    assert.ok(pushes[0].savedNotification, 'nothing is saved in the notifications');
    assert.ok(!JSON.stringify([pings, pushes]).includes('كلام سري') && !JSON.stringify(pings).includes('Alice'));
    assert.equal(db.rows('notifications').length, 0);
  });

  test('the sender is answered, and the friend signalled, while the notification is still on its way', async () => {
    let arrived!: () => void;
    slowPush = new Promise((r) => { arrived = r; });
    try {
      await onVercel(async (later) => {
        pings = []; pushes = [];
        const r = await send(1, 2, 'سريعة');
        assert.deepEqual([r.status, r.body.message.body, later.length], [200, 'سريعة', 1]);
        await new Promise((done) => setTimeout(done, 5));
        assert.deepEqual([pings.length, pushes.length], [1, 1]);
        let finished = false;
        void later[0].then(() => { finished = true; });
        await new Promise((done) => setTimeout(done, 5));
        assert.equal(finished, false, 'the server is kept until it is sent');
        arrived(); await later[0];
      });
      // A failure after the answer is nobody's
      await onVercel(async (later) => {
        const real = proxyDb.channel;
        proxyDb.channel = () => { throw new Error('realtime is down'); };
        try { assert.equal((await send(1, 2)).status, 200); await Promise.all(later); } finally { proxyDb.channel = real; }
      });
    } finally { slowPush = undefined; }
  });

  test('after the answer too: nothing to a friend who blocked, and "read" is told only when both show it', async () => {
    await onVercel(async (later) => {
      await chat(2, 'chat-block', { friendId: 1, blocked: true });
      pings = []; pushes = [];
      assert.equal((await send(1, 2)).status, 200); await Promise.all(later);
      assert.deepEqual([pings, pushes], [[], []]);
      await chat(2, 'chat-block', { friendId: 1, blocked: false });
      await chat(2, 'chat-read', { conversationId: 1, seq: 1 }); await Promise.all(later);
      assert.equal(pings.length, 1);
      db.rows('chat_settings').push({ player_id: 1, hide_read_receipts: true });
      await chat(2, 'chat-read', { conversationId: 1, seq: 1 }); await Promise.all(later);
      assert.equal(pings.length, 1);
    });
  });

  test('the friend has the conversation open: the signal, no notification; again once it is left, or a while after', async () => {
    const notified = async () => { pings = []; pushes = []; await send(1, 2); assert.equal(pings.length, 1); return pushes.length; };
    await messagesOf(2);
    assert.equal(await notified(), 1, 'asked for, but not in front of the player');
    await messagesOf(2, { open: '1' });
    assert.equal(await notified(), 0);
    await chat(2, 'chat-prefs', { conversationId: 1, open: false });
    assert.equal(await notified(), 1);
    await messagesOf(2, { open: '1' });
    const place = db.rows('chat_members').find((m) => m.player_id === 2)!;
    const left = Date.parse(place.open_until) - Date.now();
    assert.ok(left > 60_000 && left <= 75_000);
    place.open_until = ago(1);
    assert.equal(await notified(), 1, 'the app was killed without a word');
    assert.ok(!JSON.stringify([await list(1), (await messagesOf(1)).body]).includes('open_until'));
  });

  test('a silent message: no signal and no notification; who blocked does not get the channel', async () => {
    await chat(2, 'chat-block', { friendId: 1, blocked: true });
    pings = []; pushes = [];
    assert.equal((await send(1, 2)).status, 200);
    await chat(1, 'chat-delete-for-all', { conversationId: 1, seq: 2 });
    assert.deepEqual([pings, pushes], [[], []]);
    assert.deepEqual([(await list(2)).conversations[0].channel, (await messagesOf(2)).body.channel], [undefined, undefined]);
    assert.ok((await messagesOf(1)).body.channel, 'who is blocked is not told');
  });

  test('a failed signal or notification never stops the message, and logs no name of a channel', async () => {
    const real = proxyDb.channel;
    proxyDb.channel = () => { throw new Error('realtime is down'); };
    try {
      const r = await send(1, 2);
      assert.equal(r.status, 200); assert.ok(!r.log.includes('1111'));
    } finally { proxyDb.channel = real; }
  });

  test('"read" is told at once, never when one of the two hides it', async () => {
    await chat(2, 'chat-read', { conversationId: 1, seq: 1 });
    assert.equal(pings.length, 1);
    db.rows('chat_settings').push({ player_id: 1, hide_read_receipts: true });
    await chat(2, 'chat-read', { conversationId: 1, seq: 1 });
    assert.equal(pings.length, 1);
  });

  test('an outsider and an ended friendship: no channel', async () => {
    assert.equal((await messagesOf(4)).status, 404);
    db.tables.friendships = [];
    assert.equal((await messagesOf(1)).body.channel, undefined);
  });
});

test('before SQL 40: messages work, the app is not told of the new features, and a reply is sent without its quote', async () => {
  await send(1, 2, 'a');
  const r = await chat(2, 'chat-send', { friendId: 1, clientId: randomUUID(), body: 'b', replyTo: 1 });
  assert.deepEqual([r.status, r.body.message.replyTo, (await list(1)).extras, (await messagesOf(1)).body.extras], [200, undefined, undefined, undefined]);
  assert.equal((await chat(1, 'chat-prefs', { conversationId: 1, mute: '8h' })).status, 503);
  assert.deepEqual([pings, (await messagesOf(1)).body.channel], [[], undefined], 'no channel: the app asks by itself');
});

describe('verses and forwarding (phase 7)', () => {
  const verse = (from: number, to: number, ayah: any, more: Row = {}) => chat(from, 'chat-send', { friendId: to, clientId: randomUUID(), ayah, ...more });
  const forward = (as: number, seq: any, to: any[], conversationId: any = 1) =>
    chat(as, 'chat-forward', { conversationId, seq, to: to.map((t) => (typeof t === 'number' ? { friendId: t, clientId: randomUUID() } : t)) });
  const opened = async (row: Row) => (await import('../api/_lib/chatCrypto.ts')).openChat(row.body, row.sender_id)!;
  const saved = () => db.rows('chat_messages');
  /** Alice (1) and Eve (5) talk in conversation 2. */
  const withEve = async () => (await chat(5, 'chat-messages', { conversationId: 2 })).body.messages;

  test('a verse: two numbers are saved, never its words; both sides get the numbers and words to read', async () => {
    const r = await verse(1, 2, { surah: 2, ayah: 255 });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.message.ayah, r.body.message.body], [{ surah: 2, ayah: 255 }, 'آية سورة البقرة رقم 255']);
    assert.equal(await opened(saved()[0]), '\u0001m1;a=2:255\u0001');
    assert.match(saved()[0].body, /^v1:/);
    const theirs = (await messagesOf(2)).body.messages[0];
    assert.deepEqual([theirs.ayah, theirs.body, theirs.mine, theirs.forwarded], [{ surah: 2, ayah: 255 }, 'آية سورة البقرة رقم 255', false, undefined]);
    assert.deepEqual((await list(2)).conversations[0].lastMessage.ayah, { surah: 2, ayah: 255 });
    assert.equal((await chat(2, 'chat-search', { conversationId: 1, text: 'سورة البقرة' })).body.results.length, 1);
    assert.ok(!JSON.stringify(pushes).includes('البقرة'));
  });

  test('a page of the Mushaf: its number only, forwarded too; one that does not exist is refused', async () => {
    const page = (value: any, more: Row = {}) => chat(1, 'chat-send', { friendId: 2, clientId: randomUUID(), page: value, ...more });
    for (const bad of [0, 605, -1, 1.5, '5', null, {}, [5], true]) assert.equal((await page(bad)).status, 400, JSON.stringify(bad));
    assert.equal((await page(5, { body: 'ومعها كلام' })).status, 400); assert.equal(saved().length, 0);
    const r = await page(604);
    assert.deepEqual([r.status, r.body.message.page, r.body.message.body, r.body.message.ayah], [200, 604, 'صفحة 604 من المصحف', undefined]);
    const { packContent, readContent } = await import('../api/_lib/chatContent.ts');
    for (const c of [{ text: 'صفحة 5 من المصحف', page: 5 }, { text: 'صفحة 604 من المصحف', page: 604, forwarded: true }]) assert.deepEqual(readContent(packContent(c)), c);
    for (const bad of ['\u0001m1;g=0\u0001', '\u0001m1;g=605\u0001', '\u0001m1;g=05\u0001', '\u0001m1;g=5\u0001x', '\u0001m1;a=2:255;g=5\u0001']) assert.equal(readContent(bad), null, JSON.stringify(bad));
    const { chatWordKind } = await import('../api/_lib/chatWords.ts');
    for (let n = 1; n <= 604; n++) assert.equal(chatWordKind(`صفحة ${n} من المصحف`), null);
  });

  test('a verse that does not exist, or in another form: refused, nothing saved', async () => {
    for (const bad of [{ surah: 0, ayah: 1 }, { surah: 115, ayah: 1 }, { surah: 1, ayah: 8 }, { surah: 2, ayah: 287 }, { surah: 2, ayah: 0 }, { surah: 2, ayah: 1.5 },
      { surah: '2', ayah: '255' }, { surah: 2 }, {}, [], null, 'x', 5, { surah: -1, ayah: 1 }]) {
      assert.equal((await verse(1, 2, bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await verse(1, 2, { surah: 2, ayah: 255 }, { body: 'ومعها كلام' })).status, 400, 'no words beside it');
    assert.equal(saved().length, 0);
  });

  test('the form cannot be typed: a message that looks like it stays a text', async () => {
    for (const typed of ['\u0001m1;a=2:255\u0001', '\u0001m1;f\u0001سلام', 'm1;a=2:255']) {
      const m = (await send(1, 2, typed)).body.message;
      assert.deepEqual([m.ayah, m.forwarded, m.body], [undefined, undefined, typed.replace(/\u0001/g, '')]);
    }
    const r = await chat(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام', forwarded: true });
    assert.equal(r.body.message.forwarded, undefined, 'nor asked for');
  });

  test('forwarded to several: a new message in each conversation, marked, with the text of the original', async () => {
    await send(2, 1, 'الأصل'); await send(5, 1, 'x');
    pushes = [];
    const r = await forward(1, 1, [2, 5]);
    assert.deepEqual([r.status, r.body.results.map((x: any) => [x.friendId, x.ok, x.message.body, x.message.forwarded, x.message.mine])],
      [200, [[2, true, 'الأصل', true, true], [5, true, 'الأصل', true, true]]]);
    const got = (await withEve()).at(-1);
    assert.deepEqual([got.body, got.forwarded, got.mine], ['الأصل', true, false]);
    assert.ok(saved().every((m) => /^v1:/.test(m.body)) && saved().at(-1)!.sender_id === 1);
    assert.deepEqual(pushes.map((p) => p.receiverId).sort(), ['2', '5']);
    assert.ok(!JSON.stringify([pushes, r.log]).includes('الأصل'), 'neither the notification nor the log has the text');
    // Again from there: still one mark, and the text alone
    const again = await chat(5, 'chat-forward', { conversationId: 2, seq: got.seq, to: [{ friendId: 1, clientId: randomUUID() }] });
    assert.deepEqual([again.body.results[0].message.body, again.body.results[0].message.forwarded], ['الأصل', true]);
  });

  test('a forwarded verse is still a verse', async () => {
    await verse(2, 1, { surah: 112, ayah: 1 });
    const m = (await forward(1, 1, [5])).body.results[0].message;
    assert.deepEqual([m.ayah, m.forwarded, m.body], [{ surah: 112, ayah: 1 }, true, 'آية سورة الإخلاص رقم 1']);
    assert.equal(await opened(saved().at(-1)!), '\u0001m1;f;a=112:1\u0001');
  });

  test('the text is the saved one, whatever the device says', async () => {
    await send(2, 1, 'الأصل');
    await chat(1, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 5, clientId: randomUUID(), body: 'مزور' }], body: 'مزور', ayah: { surah: 1, ayah: 1 } });
    assert.deepEqual((await withEve()).map((m: any) => [m.body, m.ayah]), [['الأصل', undefined]]);
  });

  test('not mine to see: an outsider, deleted for both, hidden, cleared, old, unknown. One same answer, nothing sent', async () => {
    for (const text of ['محذوفة', 'مخفية', 'قديمة', 'ممسوحة']) await send(2, 1, text);
    await chat(2, 'chat-delete-for-all', { conversationId: 1, seq: 1 });
    await chat(1, 'chat-delete-for-me', { conversationId: 1, seq: 2 });
    saved()[2].created_at = ago(61 * DAY);
    const count = saved().length;
    assert.equal((await forward(5, 4, [1])).status, 404, 'an outsider');
    assert.equal((await forward(4, 4, [1])).status, 404);
    for (const seq of [1, 2, 3, 99]) {
      const r = await forward(1, seq, [5]);
      assert.deepEqual([r.status, r.body], [404, { error: C.CHAT_MSG.messageNotFound }], String(seq));
    }
    await chat(1, 'chat-delete-conversation', { conversationId: 1 });
    assert.equal((await forward(1, 4, [5])).status, 404, 'cleared');
    assert.equal(saved().length, count);
  });

  test('a message silent because of my block is not given away by forwarding it', async () => {
    await send(1, 2, 'x');
    await chat(1, 'chat-block', { friendId: 2, blocked: true });
    await send(2, 1, 'صامتة');
    assert.equal((await forward(1, 2, [5])).status, 404);
    assert.ok(!JSON.stringify(await withEve() ?? '').includes('صامتة'));
  });

  test('to one I blocked, one who blocked me, a stranger, a leaving account: refused alone, the others get it', async () => {
    await send(2, 1, 'الأصل');
    for (const id of [6, 7, 8]) {
      db.rows('players').push({ id, name: `P${id}`, username: `p${id}`, isBlocked: false });
      db.rows('friendships').push({ id: 10 + id, user_id: '1', friend_id: String(id), status: 'ACCEPTED' });
    }
    db.rows('player_blocks').push({ blocker_id: 1, blocked_id: 6 }, { blocker_id: 7, blocked_id: 1 });
    db.rows('players').find((p) => p.id === 8)!.scheduledDeleteAt = ago(-DAY);
    const r = await forward(1, 1, [6, 7, 8, 4, 5]);
    assert.deepEqual(r.body.results.map((x: any) => [x.friendId, x.ok, x.code]),
      [[6, false, 'CHAT_BLOCKED_BY_ME'], [7, false, 'CHAT_NOT_ALLOWED'], [8, false, 'CHAT_NOT_ALLOWED'], [4, false, 'CHAT_NOT_ALLOWED'], [5, true, undefined]]);
    assert.ok(!r.body.results[1].error.includes('حظر'), 'who blocked me is not told');
    assert.equal(saved().length, 2);
  });

  test('to a friend who blocked me in the chat: saved silently and answered like any other, as chat-send', async () => {
    await send(2, 1, 'الأصل'); await send(5, 1, 'x');
    await chat(5, 'chat-block', { friendId: 1, blocked: true });
    pings = []; pushes = [];
    const r = await forward(1, 1, [5]);
    assert.deepEqual([r.body.results[0].ok, r.body.results[0].message.delivered], [true, false]);
    assert.ok(!/silent|block|حظر/i.test(JSON.stringify(r.body)));
    assert.deepEqual([(await withEve()).length, pings, pushes], [1, [], []]);
  });

  test('one to five different friends, each with its own number; the same number again sends nothing', async () => {
    await send(2, 1, 'الأصل');
    const id = randomUUID();
    const bad: any[][] = [[], [2, 3, 4, 5, 6, 7], [5, 5], [1], ['x'], [{ friendId: 5 }], [{ friendId: 5, clientId: 'x' }], [5, { friendId: 2 }], [{ friendId: 5, clientId: id }, { friendId: 2, clientId: id }]];
    for (const to of bad) assert.equal((await forward(1, 1, to)).status, 400, JSON.stringify(to));
    for (const to of [undefined, null, 'x', { friendId: 5 }]) assert.equal((await chat(1, 'chat-forward', { conversationId: 1, seq: 1, to })).status, 400);
    for (const seq of [0, -1, 'x', undefined]) assert.equal((await forward(1, seq, [5])).status, 400);
    assert.equal(saved().length, 1);
    const target = { friendId: 5, clientId: id };
    await forward(1, 1, [target]);
    pushes = [];
    const again = await forward(1, 1, [target]);
    assert.deepEqual([again.body.results[0].duplicate, saved().length, pushes], [true, 2, []]);
  });

  test('the rate counts each friend; one that fails is told alone', async () => {
    await send(2, 1, 'الأصل');
    for (let i = 0; i < 19; i++) await send(1, 2);
    const r = await forward(1, 1, [2, 5]);
    assert.deepEqual(r.body.results.map((x: any) => x.ok).sort(), [false, true]);
    assert.equal(r.body.results.find((x: any) => !x.ok).code, 'CHAT_RATE_LIMIT');
    db.failing.add('friendships');
    const failed = await forward(1, 1, [5]);
    assert.deepEqual([failed.status, failed.body.results[0].code], [200, 'CHAT_UNAVAILABLE']);
    assert.ok(!failed.log.includes('الأصل'));
  });

  test('deleting the original for both leaves the forwarded copy, which is a message of its own', async () => {
    await send(1, 2, 'الأصل'); await forward(1, 1, [5]);
    await chat(1, 'chat-delete-for-all', { conversationId: 1, seq: 1 });
    assert.deepEqual((await withEve()).map((m: any) => m.body), ['الأصل']);
  });

  test('the longest message still fits when forwarded, in the size SQL 39 allows', async () => {
    const longest = '\u{20000}'.repeat(1000);
    assert.equal((await send(2, 1, longest)).status, 200);
    const m = (await forward(1, 1, [5])).body.results[0].message;
    assert.equal(m.body, longest);
    assert.ok(saved().at(-1)!.body.length <= 5500, String(saved().at(-1)!.body.length));
  });

  test('support has no part in it: the route reads only the messages between friends', () => {
    const code = read('api/_lib/chat.ts');
    assert.doesNotMatch(code, /from\('support_/);
    assert.doesNotMatch(read('api/_lib/support.ts') + read('src/components/support/SupportThread.tsx'), /chat-forward|chatContent|ForwardSheet|AyahPicker/);
  });
});

describe('the form inside the encrypted text', () => {
  test('there and back; anything else is not taken for one', async () => {
    const { packContent, readContent, SURAH_AYAHS, ayahLabel } = await import('../api/_lib/chatContent.ts');
    const { chatWordKind } = await import('../api/_lib/chatWords.ts');
    const ref = { surah: 2, ayah: 255 };
    for (const c of [{ text: 'سلام' }, { text: 'سطر\nآخر', forwarded: true }, { text: ayahLabel(ref), ayah: ref }, { text: ayahLabel(ref), ayah: ref, forwarded: true }]) {
      assert.deepEqual(readContent(packContent(c)), c);
    }
    // Messages from before: as they are
    for (const old of ['سلام', 'm1;f', ';a=2:255', '{"ayah":1}', '']) assert.deepEqual(readContent(old), { text: old });
    for (const bad of ['\u0001', '\u0001m1\u0001x', '\u0001m2;f\u0001x', '\u0001m1;f\u0001', '\u0001m1;a=2:287\u0001', '\u0001m1;a=115:1\u0001', '\u0001m1;a=02:1\u0001', '\u0001m1;a=2:255\u0001x', '\u0001m1;a=2:255;f\u0001', '\u0001m1;f']) {
      assert.equal(readContent(bad), null, JSON.stringify(bad));
    }
    const quran = JSON.parse(read('node_modules/quran-json/dist/quran.json'));
    assert.deepEqual(SURAH_AYAHS, quran.map((s: any) => s.verses.length));
    for (let surah = 1; surah <= 114; surah++) assert.equal(chatWordKind(ayahLabel({ surah, ayah: 1 })), null);
  });

  test('a damaged one hides itself only', async () => {
    await send(1, 2, 'سليمة'); await send(1, 2, 'x');
    const X = await import('../api/_lib/chatCrypto.ts');
    db.rows('chat_messages')[1].body = X.sealChat('\u0001m9;zz\u0001سر', 1);
    assert.deepEqual(texts(await messagesOf(2)), ['سليمة', X.UNREADABLE_TEXT]);
    assert.equal((await chat(1, 'chat-forward', { conversationId: 1, seq: 2, to: [{ friendId: 5, clientId: randomUUID() }] })).status, 503);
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

  test('38: silent means hidden from the other, by a rule of the database; the answer does not tell', () => {
    const sql = code('38-chat-block.sql');
    const back = code('38-rollback.sql');
    const body = (s: string, f: string) => s.slice(s.indexOf(`FUNCTION public.${f}(`), s.indexOf('end $function$;', s.indexOf(`FUNCTION public.${f}(`)));
    assert.match(sql, /CHECK \(NOT silent_blocked OR hidden_for_recipient\)/);
    for (const [column, table] of [['chat_blocked', 'chat_members'], ['silent_blocked', 'chat_messages']]) {
      assert.match(sql, new RegExp(`ALTER TABLE public\\.${table}\\s+ADD COLUMN IF NOT EXISTS ${column}\\s+boolean NOT NULL DEFAULT false;`));
      assert.match(back, new RegExp(`ALTER TABLE public\\.${table}\\s+DROP COLUMN IF EXISTS ${column};`));
    }
    for (const f of ['chat_send(integer, integer, uuid, text)', 'chat_set_block(integer, integer, boolean)']) {
      assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`));
      assert.ok(sql.includes(`GRANT EXECUTE ON FUNCTION public.${f} TO service_role;`));
      assert.match(body(sql, f.split('(')[0]), /SECURITY INVOKER\s+SET search_path = public, pg_temp/);
    }
    assert.doesNotMatch(sql, /SECURITY DEFINER|EXCEPTION|\bDELETE\b|\bDROP (TABLE|COLUMN)\b/i);
    const send = body(sql, 'chat_send');
    assert.match(send, /silent_blocked, hidden_for_recipient\)\s+values \([^)]*v_silent, v_silent\)/);
    // The words of an answer: the only one about a block is for the player who blocked.
    const statuses = [...send.matchAll(/'status', '(\w+)'/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(statuses)].sort(), ['blocked_by_me', 'duplicate', 'invalid', 'not_friends', 'rate_limited', 'sent']);
    for (const answer of send.match(/jsonb_build_object\([\s\S]*?\);/g)!) assert.doesNotMatch(answer, /silent/);
    const at = (s: string) => { const i = send.indexOf(s); assert.ok(i > 0, s); return i; };
    assert.ok(at("'duplicate'") < at('blocker_id = p_sender and blocked_id = p_recipient'));
    assert.ok(at("'blocked_by_me'") < at('blocker_id = p_recipient and blocked_id = p_sender'));
    assert.ok(at('blocker_id = p_recipient and blocked_id = p_sender') < at("'not_friends'"), 'blocked from the profile: not friends');
    assert.equal(send.match(/v_silent :=/g)!.length, 1, 'silent only for the block of the chat');
    assert.ok(at("'not_friends'") < at('other.player_id = p_recipient and other.chat_blocked'));
    assert.ok(at('other.chat_blocked') < at("'rate_limited'"));
    assert.equal(body(back, 'chat_send'), body(code('35-chat-functions.sql'), 'chat_send'), 'the rollback brings 35 back');
  });

  test('39: chat_send is the one of 38 but for the text, which must be encrypted; the limits hold the longest one', async () => {
    const { sealChat } = await import('../api/_lib/chatCrypto.ts');
    const sql = code('39-chat-encryption.sql');
    const send = (s: string) => s.slice(s.indexOf('CREATE OR REPLACE FUNCTION public.chat_send('), s.indexOf('end $function$;'));
    const from38 = send(code('38-chat-block.sql'));
    const old = "or p_body !~ '\\S' or char_length(p_body) > 1000 then";
    assert.ok(from38.includes(old));
    const now = send(sql);
    const [, shape] = /p_body !~ '([^']+)' then/.exec(now)!;
    assert.equal(now, from38.replace(old, () => `or char_length(p_body) > 5500\n     or p_body !~ '${shape}' then`));
    const longest = sealChat('\u{1F54B}'.repeat(C.CHAT_BODY_MAX), 2 ** 31 - 1);
    assert.ok(longest.length <= 5500, String(longest.length));
    assert.match(longest, new RegExp(shape));
    assert.doesNotMatch('سلام', new RegExp(shape));
    const back = code('39-rollback.sql');
    assert.equal(send(back), from38, 'the rollback brings 38 back');
    assert.doesNotMatch(back, /ALTER TABLE/, 'a limit of 1000 would fail on the encrypted messages');
    assert.match(sql, /char_length\(body\) BETWEEN 1 AND 5500/);
    assert.match(sql, /char_length\(chat_body\) <= 5500/);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.chat_send\([^)]*\) FROM PUBLIC, anon, authenticated;/);
    assert.doesNotMatch(sql, /SECURITY DEFINER|\bDROP (TABLE|COLUMN)\b/i);
  });

  test('40: only new columns, within limits; the rollback drops the same ones', () => {
    const sql = code('40-chat-features.sql');
    const back = code('40-rollback.sql');
    for (const c of ['reply_seq', 'sender_reaction', 'recipient_reaction', 'muted_until', 'open_until', 'pinned', 'live_key']) {
      assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${c}\\b`)); assert.match(back, new RegExp(`DROP COLUMN IF EXISTS ${c}\\b`));
    }
    assert.match(sql, new RegExp(`BETWEEN 0 AND ${C.CHAT_REACTIONS} AND recipient_reaction`));
    // No function, table, right or publication: only columns. The one old column that goes is of the first version of this file
    assert.doesNotMatch(sql, /\bCREATE\b|\bGRANT\b|\bREVOKE\b|ALTER PUBLICATION|DROP TABLE|\bbody\b/i);
    assert.deepEqual(sql.match(/drop column[^']*/gi), ['drop column muted']);
    assert.match(sql, /live_key text NOT NULL\s+DEFAULT replace\(gen_random_uuid\(\)::text \|\| gen_random_uuid\(\)::text, '-', ''\)/);
  });

  test('36: row 12, hidden, and never over another feature', () => {
    const sql = code('36-chat-switch.sql');
    assert.equal(C.CHAT_SETTINGS_ROW_ID, 12);
    assert.match(sql, /VALUES \(12, '\{"chatVisible":false\}'::jsonb\)\s+ON CONFLICT \(id\) DO NOTHING;/);
    assert.match(sql, /RAISE EXCEPTION/);
    assert.match(code('36-rollback.sql'), /DELETE FROM public\.system_settings WHERE id = 12 AND version_control \? 'chatVisible';/);
  });
});
