/**
 * Whose notifications: the player's token says, for the list, reading, editing and deleting. The app never
 * touches the table itself; the server's live signal is empty.
 *   node --import tsx --experimental-test-module-mocks --test tests/notifications-auth.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

process.env.ADMIN_JWT_SECRET ||= 'test-admin-secret-test-admin-secret-1234';
process.env.JWT_SECRET ||= 'test-admin-secret-test-admin-secret-1234';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, any[]> = {};
  /** `op table` -> error code */
  failing: Record<string, string> = {};
  /** Columns a table does not have */
  missing: Record<string, string[]> = {};
  sent: { name: string; message: any }[] = [];
  seq = 0;
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Query(this, t); }
  rpc() { return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'none' } }); }
  channel(name: string) { return { send: async (message: any) => { this.sent.push({ name, message }); } }; }
  async removeChannel() {}
}
class Query {
  private filters: ((r: any) => boolean)[] = [];
  private op = 'select'; private values: any = null; private max = Infinity; private one = false;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  order() { return this; }
  not() { return this; }
  limit(n: number) { this.max = n; return this; }
  maybeSingle() { this.one = true; return this; }
  single() { return this.maybeSingle(); }
  neq(c: string, v: any) { return this.where((r) => String(r[c]) !== String(v)); }
  insert(v: any) { this.op = 'insert'; this.values = v; return this; }
  upsert(v: any) { this.op = 'insert'; this.values = v; return this; }
  update(v: any) { this.op = 'update'; this.values = v; return this; }
  delete() { this.op = 'delete'; return this; }
  private where(f: (r: any) => boolean) { this.filters.push(f); return this; }
  eq(c: string, v: any) { return this.where((r) => String(r[c]) === String(v)); }
  is(c: string, v: any) { return this.where((r) => (r[c] ?? null) === v); }
  in(c: string, vs: any[]) { return this.where((r) => vs.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.where((r) => String(r[c]) > String(v)); }
  gte(c: string, v: any) { return this.where((r) => String(r[c]) >= String(v)); }
  lt(c: string, v: any) { return this.where((r) => String(r[c]) < String(v)); }
  or(text: string) {
    const parts = text.split(',').map((p) => p.split('.'));
    return this.where((r) => parts.some(([c, op, ...v]) => (op === 'is' ? r[c] == null : String(r[c]) === v.join('.'))));
  }
  then(done: any, fail: any) {
    const answer = (data: any, code?: string) => Promise.resolve({ data, error: code ? { code, message: code } : null }).then(done, fail);
    const code = this.db.failing[`${this.op} ${this.table}`];
    if (code) return answer(null, code);
    const list = [this.values].flat().filter(Boolean);
    if (list.some((v) => Object.keys(v).some((k) => this.db.missing[this.table]?.includes(k)))) return answer(null, 'PGRST204');
    const all = this.db.rows(this.table);
    let found: any[];
    if (this.op === 'insert') {
      found = list.map((v) => ({ id: `new-${++this.db.seq}`, created_at: new Date().toISOString(), ...v }));
      all.push(...found);
    } else {
      found = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
      if (this.op === 'update') found.forEach((r) => Object.assign(r, this.values));
      if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !found.includes(r));
    }
    return answer(this.one ? (found[0] ? { ...found[0] } : null) : found.map((r) => ({ ...r })));
  }
}

let db = new FakeDb();
let handler: any, duel: any;
let session: typeof import('../api/_lib/playerSession.ts');
let signal: typeof import('../api/_lib/notificationSignal.ts');
let notifyInApp: typeof import('../api/_lib/inAppNotification.ts').notifyInApp;
let invite: any, bellAsker: any, gap = 0, spread = 0, back = 0;
let founder = '';

before(async () => {
  const proxy: any = {
    from: (t: string) => db.from(t), rpc: () => db.rpc(),
    channel: (n: string) => db.channel(n), removeChannel: () => db.removeChannel(),
  };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  mock.module(new URL('../api/_lib/firebaseAdmin.ts', import.meta.url).href, { namedExports: { getFirebaseMessaging: () => null } });
  handler = (await import('../api/notifications.ts')).default;
  duel = (await import('../api/1v1.ts')).default;
  session = await import('../api/_lib/playerSession.ts');
  signal = await import('../api/_lib/notificationSignal.ts');
  ({ notifyInApp } = await import('../api/_lib/inAppNotification.ts'));
  invite = (await import('../api/_lib/adminInviteNotification.ts')).sendAdminInviteNotification;
  const bell = await import('../src/lib/bellSignal.ts');
  ({ bellAsker } = bell); gap = bell.MIN_GAP_MS; spread = bell.SPREAD_MS; back = bell.RETURN_GAP_MS;
  founder = (await import('../api/_lib/jwt.ts')).signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 } as any, '1h');
});

const now = () => new Date().toISOString();
beforeEach(() => {
  db = new FakeDb();
  db.tables.players = [
    { id: 1, name: 'أحمد', username: 'ahmed', uniquePlayerId: 'AAA111' },
    { id: 2, name: 'سارة', username: 'sara', uniquePlayerId: 'BBB222' },
    { id: 3, name: 'خالد', username: 'khaled', uniquePlayerId: 'CCC333' },
  ];
  db.tables.admins = [{ id: 1, username: 'boss', role: 'FOUNDER', token_version: 0, revoked_at: null, isSuperAdmin: true }];
  db.tables.notifications = [
    { id: 'mine', receiver_id: 1, user_id: null, title: 'a', body: 'a', is_read: false, created_at: now() },
    { id: 'theirs', receiver_id: 2, user_id: null, title: 'b', body: 'ABCD-EFGH', is_read: false, created_at: now() },
    { id: 'all', receiver_id: null, user_id: null, title: 'c', body: 'c', is_read: false, created_at: now() },
    { id: 'orphan', receiver_id: null, user_id: 'some-uuid', title: 'd', body: 'd', is_read: false, created_at: now() },
  ];
});

const tokenFor = async (id: number) => (await session.issuePlayerSession(id, { db: db as any })).token;
async function run(h: any, req: any, token?: string) {
  const res: any = {
    statusCode: 200, body: null, headers: {},
    setHeader(k: string, v: any) { this.headers[k] = v; }, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, end() { return this; },
  };
  await h({ method: 'GET', query: {}, body: {}, ...req, headers: token ? { authorization: `Bearer ${token}` } : {} }, res);
  return res;
}
const list = (query: any, token?: string) => run(handler, { query }, token);
const ids = (r: any) => r.body.notifications.map((n: any) => n.id).sort();
const snapshot = () => JSON.stringify(db.tables.notifications);

describe('the list', () => {
  test('no token, or a made up one: 401, and no row in the answer', async () => {
    for (const query of [{}, { receiverId: '2' }, { receiver_id: '2' }, { userId: '2' }, { includeGlobal: '1' }, { receiverId: '2', includeGlobal: '1', limit: '50' }]) {
      for (const token of [undefined, 'x', `mps_${'a'.repeat(43)}`]) {
        const r = await list(query, token);
        assert.equal(r.statusCode, 401, JSON.stringify(query));
        assert.equal(r.body.notifications, undefined);
      }
    }
  });
  test('another player named, in any way: 403', async () => {
    const token = await tokenFor(1);
    for (const query of [{ receiverId: '2' }, { receiver_id: '2' }, { userId: 'sara' }, { receiverId: 'BBB222' }, { receiverId: '1', userId: '2' }, { receiverId: ['1', '2'] }]) {
      const r = await list({ ...query, includeGlobal: '1' }, token);
      assert.deepEqual([r.statusCode, r.body], [403, { code: 'FORBIDDEN' }], JSON.stringify(query));
    }
  });
  test('own token: own and shared rows only, with no id, the number, or the name', async () => {
    const token = await tokenFor(1);
    for (const query of [{}, { receiverId: '1' }, { receiverId: 'ahmed' }, { userId: 'AAA111' }]) {
      const r = await list({ ...query, includeGlobal: '1' }, token);
      assert.equal(r.statusCode, 200);
      assert.deepEqual(ids(r), ['all', 'mine'], JSON.stringify(query));
      assert.equal(r.headers['Cache-Control'], 'private, no-store');
    }
    assert.deepEqual(ids(await list({}, token)), ['mine']);
    assert.deepEqual(ids(await list({ includeGlobal: '1' }, await tokenFor(2))), ['all', 'theirs']);
  });
  test('an admin token is not a player: the list of a player stays closed', async () => {
    assert.equal((await list({ receiverId: '2' }, founder)).statusCode, 401);
    assert.equal((await run(handler, { query: { action: 'admin-history' } }, founder)).statusCode, 200);
  });
  test('a failed read is an error, never an empty bell', async () => {
    const token = await tokenFor(1);
    db.failing['select notifications'] = '57014';
    const r = await list({ includeGlobal: '1' }, token);
    assert.equal(r.statusCode, 500);
    assert.doesNotMatch(JSON.stringify(r.body), /57014/);
  });
});

describe('reading, editing, deleting', () => {
  const requests = (id: string) => [
    { method: 'POST', query: { action: 'mark-read' }, body: { id } },
    { method: 'DELETE', query: { id } },
    { method: 'POST', query: { action: 'delete' }, body: { id } },
    { method: 'PUT', body: { id, title: 'x', body: 'x' } },
    { method: 'PATCH', body: { id, title: 'x', body: 'x' } },
    { method: 'POST', query: { action: 'update' }, body: { id, title: 'x', body: 'x' } },
  ];
  test('no token 401, the token of another player 403, and nothing changes', async () => {
    const token = await tokenFor(1);
    const was = snapshot();
    for (const req of requests('theirs')) {
      assert.equal((await run(handler, req)).statusCode, 401);
      assert.equal((await run(handler, req, token)).statusCode, 403);
    }
    const all = { method: 'POST', query: { action: 'mark-all-read' }, body: { ids: ['theirs'] } };
    assert.equal((await run(handler, all)).statusCode, 401);
    assert.equal((await run(handler, all, token)).statusCode, 200);
    assert.equal((await run(handler, { ...all, body: { userId: '2' } }, token)).statusCode, 403);
    assert.equal(db.rows('notifications').find((n) => n.id === 'theirs').is_read, false);
    db.rows('notifications')[0].is_read = false;
    assert.equal(snapshot(), was);
  });
  test('a shared one cannot be edited or deleted by a player', async () => {
    const token = await tokenFor(1);
    for (const req of requests('all').slice(1)) assert.equal((await run(handler, req, token)).statusCode, 403);
  });
  test('own token: read, then deleted; the counter of the list follows', async () => {
    const token = await tokenFor(1);
    const unread = async () => (await list({ includeGlobal: '1' }, token)).body.notifications.filter((n: any) => !n.is_read).length;
    assert.equal(await unread(), 2);
    assert.equal((await run(handler, requests('mine')[0], token)).statusCode, 200);
    assert.equal(await unread(), 1);
    assert.equal((await run(handler, requests('mine')[1], token)).statusCode, 200);
    assert.deepEqual(ids(await list({ includeGlobal: '1' }, token)), ['all']);
  });
  test('the founder edits and deletes, also in a database without the newer columns', async () => {
    db.missing.notifications = ['target_url', 'updated_at'];
    const edit = await run(handler, { method: 'PUT', body: { id: 'all', title: 'جديد', body: 'نص' } }, founder);
    assert.equal(edit.statusCode, 200);
    assert.equal(db.rows('notifications')[2].title, 'جديد');
    assert.equal((await run(handler, { method: 'DELETE', query: { id: 'theirs' } }, founder)).statusCode, 200);
    assert.deepEqual(db.sent.map((s) => s.name), ['notifications-all', 'notifications-2']);
  });
  test('an edit or a deletion that failed is not called done', async () => {
    db.failing = { 'update notifications': '57014', 'delete notifications': '57014' };
    assert.equal((await run(handler, { method: 'PUT', body: { id: 'all', title: 'x', body: 'x' } }, founder)).statusCode, 500);
    assert.equal((await run(handler, { method: 'DELETE', query: { id: 'all' } }, founder)).statusCode, 500);
  });
});

describe('the live signal', () => {
  const EMPTY = { type: 'broadcast', event: 'changed', payload: {} };
  test('is empty and goes to the channel of the player; the admin code is in none', async () => {
    assert.equal(await notifyInApp(2, { title: 'سر', body: 'نص' }, '/x'), true);
    await invite({ playerId: 3, role: 'ADMIN', canManageUsers: false, activationCode: 'ABCD-EFGH', kind: 'grant' });
    assert.deepEqual(db.sent, [{ name: 'notifications-2', message: EMPTY }, { name: 'notifications-3', message: EMPTY }]);
  });
  test('sending: each chosen player, or everybody, or everybody once when they are many', async () => {
    const send = (receiver_ids: any) => run(handler, { method: 'POST', query: { action: 'send' }, body: { title: 't', body: 'b', receiver_ids } }, founder);
    assert.equal((await send(['1', '2'])).statusCode, 200);
    assert.equal((await send(null)).statusCode, 200);
    await signal.signalNotifications(Array.from({ length: 21 }, (_, i) => i + 1));
    assert.deepEqual(db.sent.map((s) => s.name), ['notifications-1', 'notifications-2', 'notifications-all', 'notifications-all']);
    for (const { message } of db.sent) assert.deepEqual(message, EMPTY);
  });
  test('a signal that fails stops nothing', async () => {
    db.channel = () => { throw new Error('down'); };
    assert.equal(await notifyInApp(2, { title: 't', body: 'b' }, null), true);
  });
  test('the bell: signals close together ask once, everybody is spread, a return asks at most once a minute', () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    try {
      const asked: boolean[] = [];
      const bell = bellAsker((s: boolean) => asked.push(s), Date.now, () => 0.999);
      bell.signal(false); bell.signal(false); bell.signal(true);
      mock.timers.tick(gap - 1); assert.deepEqual(asked, []);
      mock.timers.tick(1); assert.deepEqual(asked, [true]);
      mock.timers.tick(back - 1); bell.returned(); assert.deepEqual(asked, [true]);
      mock.timers.tick(1); bell.returned(); assert.deepEqual(asked, [true, false]);
      mock.timers.tick(back); bell.signal(true);
      mock.timers.tick(spread * 0.99); assert.equal(asked.length, 2);
      mock.timers.tick(spread * 0.01); assert.equal(asked.length, 3);
      mock.timers.tick(back); bell.signal(false); bell.stop(); mock.timers.tick(back); assert.equal(asked.length, 3);
    } finally { mock.timers.reset(); }
  });
});

describe('a room invitation in the bell', () => {
  beforeEach(() => { db.tables.rooms = [{ id: 'r1', name: 'غرفة الأصدقاء', player1Id: 1, playersProgress: {} }]; });
  const send = (body: any, token?: string) =>
    run(duel, { method: 'POST', body: { action: 'send-invite', senderId: '1', receiverId: '2', roomId: 'r1', notify: true, ...body } }, token);
  const added = () => db.rows('notifications').filter((n) => String(n.id).startsWith('new-'));

  test('written by the server for the host, with the saved names', async () => {
    assert.equal((await send({ hostName: 'الإدارة', roomName: 'مزيف' }, await tokenFor(1))).statusCode, 200);
    assert.deepEqual(added().map((n) => [n.receiver_id, n.title, n.body, n.sender_role]),
      [['2', 'دعوة تحدي من أحمد', 'أرسل لك دعوة للانضمام إلى: غرفة الأصدقاء', undefined]]);
  });
  test('not without the host\'s token, for a room of another, or when it was not asked for', async () => {
    await send({});
    await send({}, await tokenFor(3));
    await send({ senderId: '3' }, await tokenFor(3));
    await send({ notify: undefined }, await tokenFor(1));
    assert.deepEqual(added(), []);
  });
});

describe('the app never touches the table', () => {
  test('no file under src reads, writes or listens to it', () => {
    const files = (readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    assert.ok(files.length > 200);
    for (const f of files) {
      const text = read(`src/${f}`);
      assert.doesNotMatch(text, /from\(\s*['"`]notifications['"`]\s*\)|table:\s*['"`]notifications['"`]|public:notifications/, f);
    }
  });
  test('the bell asks with the token only, and sends no id of a player', () => {
    const bell = read('src/components/NotificationBell.tsx');
    assert.doesNotMatch(bell, /receiverId=|postgres_changes/);
    assert.match(bell, /if \(!hasPlayerToken\(\)\)/);
  });
  test('SQL 48 and its way back', () => {
    const sql = read('supabase/hotfix/48-notifications-lockdown.sql');
    const code = sql.replace(/^--.*$/gm, '');
    assert.match(code, /DROP POLICY IF EXISTS "Public access policy" ON public\.notifications/);
    assert.match(code, /REVOKE ALL ON public\.notifications FROM PUBLIC, anon, authenticated/);
    assert.match(code, /ENABLE ROW LEVEL SECURITY/);
    assert.doesNotMatch(code, /CREATE POLICY|DISABLE ROW|DELETE FROM|TRUNCATE/i);
    assert.match(read('supabase/hotfix/48-rollback.sql'), /CREATE POLICY "Public access policy"[\s\S]*GRANT SELECT, INSERT, UPDATE, DELETE/);
  });
});
