/**
 * The encryption of the chat (api/_lib/chatCrypto.ts) and its routes: saved encrypted, open only for a
 * member and for the admins of a report, and stopped without the key. Offline; the keys are made up.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

type Row = Record<string, any>;
const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);
const setKey = (value?: string) => { if (value === undefined) delete process.env.CHAT_ENCRYPTION_KEY; else process.env.CHAT_ENCRYPTION_KEY = value; };

let tables: Record<string, Row[]> = {};
const rows = (t: string) => (tables[t] ??= []);
let rpcCalls: Array<[string, any]> = [];

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op = 'select'; private payload: any;
  constructor(private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  select() { return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  not(c: string, _o: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] <= v); }
  or(e: string) {
    const groups = [...e.matchAll(/and\(([^)]*)\)/g)].map((m) => m[1].split(',').map((c) => c.split('.')));
    return this.on((r) => groups.some((g) => g.every(([c, op, v]) => (String(r[c]) === v) === (op === 'eq'))));
  }
  private newestFirst = false;
  order(c: string) { this.newestFirst = c === 'seq'; return this; }
  limit() { return this; }
  private run(): any {
    // SQL 55 has not run here: nobody is asked for their age (chat-images-phase4.test.ts does that)
    if (this.table === 'chat_age_confirmations') return { data: null, error: { code: 'PGRST205' } };
    if (this.op === 'insert') { rows(this.table).push({ id: rows(this.table).length + 1, revoked_at: null, ...this.payload }); return { data: [structuredClone(rows(this.table).at(-1))], error: null }; }
    const found = rows(this.table).filter((r) => this.filters.every((f) => f(r)));
    if (this.newestFirst) found.sort((a, b) => b.seq - a.seq);
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    return { data: structuredClone(found), count: found.length, error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

const add = (sender_id: number, body: string, client_id = randomUUID()) => {
  const m = { conversation_id: 7, seq: rows('chat_messages').length + 1, sender_id, client_id, body, hidden_for_sender: false, hidden_for_recipient: false, created_at: new Date().toISOString() };
  rows('chat_messages').push(m);
  return m;
};
const db: any = {
  from: (t: string) => new Query(t),
  rpc: async (name: string, a: any) => {
    rpcCalls.push([name, a]);
    if (name === 'chat_send') {
      const again = rows('chat_messages').find((m) => m.client_id === a.p_client_id);
      return { data: { ...(again ?? add(a.p_sender, a.p_body, a.p_client_id)), status: again ? 'duplicate' : 'sent' }, error: null };
    }
    const last = rows('chat_messages').at(-1);
    return { data: name === 'chat_list' && last ? [{ ...last, other_id: a.p_player === 1 ? 2 : 1, unread: 0, delivered_seq: 99, other_delivered_seq: 0, other_read_seq: 0 }] : [], error: null };
  },
  channel: () => ({ send: async () => ({}), subscribe: () => ({}), on() { return this; } }), removeChannel: async () => ({}),
};

let friends: any; let admin: any;
let X: typeof import('../api/_lib/chatCrypto.ts');
let S: typeof import('../api/_lib/playerSession.ts');
let jwt: typeof import('../api/_lib/jwt.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  X = await import('../api/_lib/chatCrypto.ts');
  S = await import('../api/_lib/playerSession.ts');
  jwt = await import('../api/_lib/jwt.ts');
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
});

// 1 Alice and 2 Bob are friends; 3 Carol is outside.
beforeEach(async () => {
  tables = {}; rpcCalls = []; setKey(KEY);
  S.__clearSessionCacheForTests();
  for (const [i, name] of ['Alice', 'Bob', 'Carol'].entries()) {
    rows('players').push({ id: i + 1, name, username: name.toLowerCase(), uniquePlayerId: `MT-${i + 1}`, isBlocked: false });
    token[i + 1] = (await S.issuePlayerSession(i + 1)).token;
  }
  rows('system_settings').push({ id: 12, version_control: { chatVisible: true } });
  rows('friendships').push({ id: 1, user_id: '1', friend_id: '2', status: 'ACCEPTED' });
  rows('chat_conversations').push({ id: 7, player_low: 1, player_high: 2, last_seq: 9 });
  rows('chat_members').push(...[1, 2].map((player_id) => ({ conversation_id: 7, player_id, delivered_seq: 99, read_seq: 0, cleared_seq: 0 })));
  rows('admins').push(...['FOUNDER', 'CO_FOUNDER', 'ADMIN'].map((role, i) => ({ id: i + 1, username: role, name: role, role, permissions: null, revoked_at: null, token_version: 0 })));
});

let logged = '';
async function call(handler: any, method: string, query: Row, body: any, bearer?: string) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  logged = '';
  console.error = console.warn = console.log = (...a: any[]) => { logged += `${a.join(' ')}\n`; };
  try { await handler({ method, query, body, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} }, res); } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, all: JSON.stringify(res.body) };
}
const act = (as: number, action: string, input: Row = {}) => (['chat-list', 'chat-messages'].includes(action)
  ? call(friends, 'GET', { action, ...input }, undefined, token[as]) : call(friends, 'POST', {}, { action, ...input }, token[as]));
const send = (body: string, clientId = randomUUID()) => act(1, 'chat-send', { friendId: 2, clientId, body });
const page = (as: number) => act(as, 'chat-messages', { conversationId: '7' });
const report = (seq: number) => act(1, 'chat-report', { conversationId: 7, seq, reason: 'other' });
const reports = (id: number) => call(admin, 'GET', { action: 'reports' }, undefined, jwt.signAdminToken({ adminId: id, role: ['FOUNDER', 'CO_FOUNDER', 'ADMIN'][id - 1], tv: 0 }, '1h'));
const texts = (r: any) => r.body.messages.map((m: any) => m.body);
const SECRET = 'نص سري جداً';

describe('the encryption itself', () => {
  test('opens what it sealed; the same text never looks the same twice', () => {
    for (const text of ['س', 'سطر\nآخر', '\u{1F54B}'.repeat(1000), 'v1:a:b:c', X.sealChat('داخل', 1)]) {
      const sealed = X.sealChat(text, 1);
      assert.match(sealed, /^v1:[\w-]{16}:[\w-]{22}:[\w-]+$/);
      assert.ok(!sealed.includes(text));
      assert.equal(X.openChat(sealed, 1), text);
      assert.notEqual(X.sealChat(text, 1), sealed);
    }
  });

  test('another key, another sender, a changed part or an unknown version: null, never a wrong text', () => {
    const sealed = X.sealChat(SECRET, 1);
    assert.equal(X.openChat(sealed, 2), null);
    for (const i of [1, 2, 3]) {
      const parts = sealed.split(':');
      parts[i] = (parts[i][0] === 'A' ? 'B' : 'A') + parts[i].slice(1);
      assert.equal(X.openChat(parts.join(':'), 1), null, `part ${i}`);
    }
    assert.equal(X.openChat(sealed.replace('v1:', 'v2:'), 1), null);
    setKey(OTHER_KEY);
    assert.equal(X.openChat(sealed, 1), null);
    setKey();
    assert.equal(X.openChat(sealed, 1), null);
  });

  test('no key or a malformed one: nothing is sealed', () => {
    for (const key of [undefined, '', 'abc', 'ab'.repeat(31), 'zz'.repeat(32), `${KEY}00`]) {
      setKey(key);
      assert.equal(X.chatKeyReady(), false);
      assert.throws(() => X.sealChat(SECRET, 1), (e: any) => !e.message.includes(SECRET) && (!key || !e.message.includes(key)));
    }
  });
});

describe('the routes', () => {
  test('saved encrypted, read by both, and again on a repeated send', async () => {
    const id = randomUUID();
    const first = await send(SECRET, id);
    assert.deepEqual([first.status, first.body.message.body], [200, SECRET]);
    assert.ok(rpcCalls.every(([, a]) => !JSON.stringify(a).includes(SECRET)), 'the database never gets the text');
    assert.match(rows('chat_messages')[0].body, /^v1:/);
    assert.equal((await send(SECRET, id)).body.message.body, SECRET);
    for (const p of [1, 2]) {
      assert.deepEqual(texts(await page(p)), [SECRET]);
      assert.equal((await act(p, 'chat-list')).body.conversations[0].lastMessage.body, SECRET);
    }
  });

  test('who is not a member gets no text, plain or encrypted', async () => {
    await send(SECRET);
    for (const action of ['chat-messages', 'chat-read', 'chat-delete-for-me', 'chat-delete-conversation', 'chat-report']) {
      const r = await act(3, action, { conversationId: action === 'chat-messages' ? '7' : 7, seq: 1, reason: 'other' });
      assert.equal(r.status, 404, action);
      assert.ok(!r.all.includes(SECRET) && !r.all.includes('v1:'), action);
    }
  });

  test('a message from before the encryption is still read, beside the new ones', async () => {
    add(2, 'قديمة بلا تشفير');
    assert.equal((await act(1, 'chat-list')).body.conversations[0].lastMessage.body, 'قديمة بلا تشفير');
    await send(SECRET);
    assert.deepEqual(texts(await page(1)), ['قديمة بلا تشفير', SECRET]);
  });

  test('the word filter and the 1000 characters count the open text', async () => {
    const r = await send('يا غبي تعال');
    assert.deepEqual([r.status, r.body.warning, rows('chat_word_warnings').length], [200, 'insult', 1]);
    assert.equal((await send('ا'.repeat(1000))).status, 200);
    assert.equal((await send('ا'.repeat(1001))).status, 400);
  });

  test('without a valid key: every route stops with a clear answer, and nothing is saved', async () => {
    await send(SECRET);
    const before = structuredClone(tables.chat_messages);
    for (const key of [undefined, 'short']) {
      setKey(key); rpcCalls = [];
      for (const r of [await send('جديد'), await page(1), await act(1, 'chat-list'), await report(1), await act(1, 'chat-block', { friendId: 2, blocked: true })]) {
        assert.deepEqual([r.status, r.body], [503, { code: 'CHAT_STOPPED', error: 'المحادثات متوقفة مؤقتاً، حاول لاحقاً' }]);
      }
      assert.match(logged, /CHAT_ENCRYPTION_KEY is missing/);
      assert.deepEqual([rpcCalls, tables.chat_messages], [[], before]);
    }
    tables.system_settings = [];
    assert.equal((await page(1)).body.code, 'CHAT_HIDDEN', 'the switch comes first, as before');
  });

  test('a wrong key: refused, not shown as text; one damaged message does not hide the rest', async () => {
    await send(SECRET);
    setKey(OTHER_KEY);
    for (const r of [await page(1), await act(1, 'chat-list'), await act(2, 'chat-report', { conversationId: 7, seq: 1, reason: 'other' })]) {
      assert.deepEqual([r.status, r.body.code], [503, 'CHAT_UNAVAILABLE']);
      assert.ok(!logged.includes(OTHER_KEY) && !logged.includes('v1:') && !logged.includes(SECRET));
    }
    assert.equal(rows('player_reports').length, 0);
    setKey(KEY);
    add(2, `${X.sealChat('تالفة', 2).slice(0, -3)}AAA`);
    assert.deepEqual(texts(await page(1)), [SECRET, X.UNREADABLE_TEXT]);
  });
});

describe('the copy with a report', () => {
  test('encrypted, also of an old plain message; open for the founder and the co-founder only', async () => {
    add(2, X.sealChat(SECRET, 2)); add(2, 'قديمة صريحة');
    assert.deepEqual([(await report(1)).status, (await report(2)).status], [200, 200]);
    const saved = rows('player_reports');
    for (const r of saved) assert.match(r.chat_body, /^v1:/);
    for (const id of [1, 2]) assert.deepEqual((await reports(id)).body.reports.map((r: any) => r.message.body).sort(), [SECRET, 'قديمة صريحة'].sort());
    const plain = await reports(3);
    assert.ok(!plain.all.includes(SECRET) && !plain.all.includes('v1:'));
  });

  test('a copy saved before the encryption is shown; without the key the list opens and says so', async () => {
    const copy = (chat_body: string | null, chat_seq: number) => rows('player_reports').push({ id: `r${chat_seq}`, reporter_id: 1, reported_id: 2, reason: 'other', status: 'new', created_at: new Date().toISOString(), chat_conversation_id: 7, chat_seq, chat_body, chat_sent_at: 't' });
    copy('نسخة قديمة', 1); copy(X.sealChat(SECRET, 2), 2); copy(null, 3);
    const seen = async () => Object.fromEntries((await reports(1)).body.reports.map((r: any) => [r.id, [r.message.body, !!r.message.unreadable]]));
    assert.deepEqual(await seen(), { r1: ['نسخة قديمة', false], r2: [SECRET, false], r3: [null, false] });
    setKey();
    assert.deepEqual(await seen(), { r1: ['نسخة قديمة', false], r2: [null, true], r3: [null, false] });
  });
});

test('the key stays on the server: one file reads it, no code of the app names it', () => {
  const files = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true })
    .flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []));
  const text = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.deepEqual(files('api').filter((f) => /CHAT_ENCRYPTION_KEY'\s*\}|process\.env\.CHAT_/.test(text(f))), ['api/_lib/chatCrypto.ts']);
  assert.deepEqual(files('src').filter((f) => /CHAT_ENCRYPTION_KEY|chatCrypto/.test(text(f))), []);
  assert.ok(!text('vite.config.ts').includes('CHAT_ENCRYPTION_KEY'));
});
