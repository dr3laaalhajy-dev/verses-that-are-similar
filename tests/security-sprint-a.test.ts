/**
 * Security sprint A:
 *   1) api/who-am-i.ts: question-bank changes need an admin token (reading stays public).
 *   2) api/notifications.ts: mark-read / delete / update / register-token only for the owner
 *      (player from the session token) or an admin; others get 403.
 *   3) api/1v1.ts update-settings: allow-listed room columns only; owner only (token on).
 *   4) api/1v1.ts resign: a 'completed' room is left unchanged, like FINISHED / CANCELLED.
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/security-sprint-a.test.ts
 */
import { test, mock, before, beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------------------
// In-memory fake of the Supabase query builder subset used by these endpoints
// ---------------------------------------------------------------------------
type Row = Record<string, any>;

/** Parses PostgREST or() strings: "a.eq.1,b.eq.2" and "and(a.eq.1,b.eq.2),and(...)". */
function orToPredicate(expr: string): (r: Row) => boolean {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  const cond = (c: string) => {
    const [col, op, ...rest] = c.split('.');
    const val = rest.join('.');
    return (r: Row) => op === 'eq' && String(r[col]) === val;
  };
  const preds = parts.map((p) => {
    const m = /^and\((.*)\)$/.exec(p.trim());
    if (m) {
      const cs = m[1].split(',').map(cond);
      return (r: Row) => cs.every((f) => f(r));
    }
    return cond(p.trim());
  });
  return (r: Row) => preds.some((f) => f(r));
}

class FakeDb {
  tables: Record<string, Row[]> = {};
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string) { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
  lte(c: string, v: any) { this.filters.push((r) => String(r[c]) <= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  or(expr: string) { this.filters.push(orToPredicate(expr)); return this; }
  not() { return this; }
  contains() { return this; }
  order() { return this; }
  range() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = items.map((item: Row) => {
        const id = this.table === 'player_sessions' ? `sess-${++this.db.seq}` : item.id ?? all.length + 100;
        const row = this.table === 'player_sessions' ? { id, revoked_at: null, revoked_reason: null, ...item } : { id, ...item };
        all.push(row);
        return { ...row };
      });
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}), subscribe: () => ({}) }), removeChannel: async () => ({}) };
function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

async function call(handler: any, opts: { method?: string; body?: any; query?: any; headers?: Record<string, string> }) {
  const res = mockRes();
  const req: any = { method: opts.method ?? 'POST', body: opts.body, query: opts.query ?? {}, headers: { ...(opts.headers || {}) } };
  await handler(req, res);
  return res;
}
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const orig = { error: console.error, warn: console.warn, log: console.log, info: console.info };
  console.error = console.warn = console.log = console.info = () => {};
  try { return await fn(); } finally { Object.assign(console, orig); }
};

let S: typeof import('../api/_lib/playerSession.ts');
let jwtLib: typeof import('../api/_lib/jwt.ts');
let whoAmI: any;
let notifications: any;
let duel: typeof import('../api/1v1.ts');

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  S = await import('../api/_lib/playerSession.ts');
  jwtLib = await import('../api/_lib/jwt.ts');
  whoAmI = (await import('../api/who-am-i.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
  duel = await import('../api/1v1.ts');
});

const ORIGINAL_FLAG = process.env.REQUIRE_PLAYER_TOKEN;
beforeEach(() => {
  db = new FakeDb();
  delete process.env.REQUIRE_PLAYER_TOKEN; // production default: off
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', isBlocked: false },
    { id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', isBlocked: false },
  );
  // Stage 5: an admin token is accepted only with its admin row. A classic (unlinked) admin.
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'Founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: null, revoked_at: null, token_version: 0 },
  );
});
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.REQUIRE_PLAYER_TOKEN;
  else process.env.REQUIRE_PLAYER_TOKEN = ORIGINAL_FLAG;
});

const tokenFor = async (id: number) => (await S.issuePlayerSession(id, { db: proxyDb, maxActiveSessions: 5 })).token;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const adminToken = () => jwtLib.signAdminToken({ adminId: 1, role: 'FOUNDER' });

// ---------------------------------------------------------------------------
// 1) who-am-i
// ---------------------------------------------------------------------------
describe('who-am-i: question bank changes are admin only', () => {
  const mutations: Array<[string, any]> = [
    ['add-category', { name: 'الأنبياء' }],
    ['update-category', { id: 1, name: 'x' }],
    ['delete-category', { id: 1 }],
    ['add-question', { hint_1: 'a', hint_2: 'b', answer: 'c' }],
    ['update-question', { id: 1, answer: 'c' }],
    ['delete-question', { id: 1 }],
  ];

  for (const [action, body] of mutations) {
    test(`${action}: no token / player token -> 401, nothing written`, async () => {
      db.rows('who_am_i_categories').push({ id: 1, name: 'الصحابة' });
      db.rows('who_am_i_questions').push({ id: 1, category: 'الصحابة', hint_1: 'h1', hint_2: 'h2', answer: 'a' });
      const before = JSON.stringify(db.tables);
      const r1 = await call(whoAmI, { body: { action, ...body } });
      assert.equal(r1.statusCode, 401);
      const r2 = await call(whoAmI, { body: { action, ...body }, headers: bearer(await tokenFor(1)) });
      assert.equal(r2.statusCode, 401);
      const r3 = await call(whoAmI, { body: { action, ...body }, headers: bearer('not-a-jwt') });
      assert.equal(r3.statusCode, 401);
      // sessions table changed (tokenFor); the question bank did not
      assert.deepEqual(db.rows('who_am_i_categories'), JSON.parse(before).who_am_i_categories);
      assert.deepEqual(db.rows('who_am_i_questions'), JSON.parse(before).who_am_i_questions);
    });
  }

  test('admin token: add-category and delete-question work', async () => {
    db.rows('who_am_i_questions').push({ id: 5, category: 'الصحابة', hint_1: 'h1', hint_2: 'h2', answer: 'a' });
    const add = await quiet(() => call(whoAmI, { body: { action: 'add-category', name: 'الأنبياء' }, headers: bearer(adminToken()) }));
    assert.equal(add.statusCode, 200);
    assert.equal(db.rows('who_am_i_categories').length, 1);
    const del = await call(whoAmI, { body: { action: 'delete-question', id: 5 }, headers: bearer(adminToken()) });
    assert.equal(del.statusCode, 200);
    assert.equal(db.rows('who_am_i_questions').length, 0);
  });

  test('public reads stay open: GET categories and POST get-mixed-questions without a token', async () => {
    db.rows('who_am_i_categories').push({ id: 1, name: 'الصحابة' });
    db.rows('who_am_i_questions').push({ id: 1, category: 'الصحابة', hint_1: 'h1', hint_2: 'h2', answer: 'a' });
    const cats = await call(whoAmI, { method: 'GET', query: { action: 'categories' } });
    assert.equal(cats.statusCode, 200);
    const mixed = await call(whoAmI, { body: { action: 'get-mixed-questions', categories_config: [{ category: 'الصحابة', count: 1 }] } });
    assert.equal(mixed.statusCode, 200);
    assert.equal(mixed.body.questions.length, 1);
  });

  test('the admin screen sends the admin token on every change', () => {
    const src = readFileSync(new URL('../src/components/Admin/WhoAmIAdmin.tsx', import.meta.url), 'utf8');
    const posts = src.split("fetch('/api/who-am-i', {").slice(1);
    assert.equal(posts.length, 4);
    for (const p of posts) assert.match(p.slice(0, 120), /headers: adminHeaders\(\)/);
    assert.match(src, /localStorage\.getItem\('quran_admin_token'\)/);
  });
});

// ---------------------------------------------------------------------------
// 2) notifications
// ---------------------------------------------------------------------------
describe('notifications: only the owner (token) or an admin', () => {
  beforeEach(() => {
    db.rows('notifications').push(
      { id: 'n-alice', receiver_id: '1', user_id: null, title: 't', body: 'b', is_read: false },
      { id: 'n-alice-name', receiver_id: 'alice', user_id: null, title: 't', body: 'b', is_read: false },
      { id: 'n-bob', receiver_id: '2', user_id: null, title: 't', body: 'b', is_read: false },
      { id: 'n-all', receiver_id: null, user_id: null, title: 't', body: 'b', is_read: false },
    );
  });
  const row = (id: string) => db.rows('notifications').find((n) => n.id === id);

  test('mark-read: no token -> 401; another player -> 403; owner -> 200', async () => {
    const none = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'n-bob' } });
    assert.equal(none.statusCode, 401);
    const alice = bearer(await tokenFor(1));
    const other = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'n-bob' }, headers: alice });
    assert.equal(other.statusCode, 403);
    assert.equal(row('n-bob')!.is_read, false);
    const own = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'n-alice' }, headers: alice });
    assert.equal(own.statusCode, 200);
    assert.equal(row('n-alice')!.is_read, true);
    // receiver_id holding the username also counts as the owner
    const byName = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'n-alice-name' }, headers: alice });
    assert.equal(byName.statusCode, 200);
  });

  test('mark-read on a broadcast (no receiver) is allowed for a signed-in player', async () => {
    const r = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'n-all' }, headers: bearer(await tokenFor(2)) });
    assert.equal(r.statusCode, 200);
  });

  test('mark-read on a missing notification -> 404', async () => {
    const r = await call(notifications, { query: { action: 'mark-read' }, body: { id: 'nope' }, headers: bearer(await tokenFor(1)) });
    assert.equal(r.statusCode, 404);
  });

  test('delete: another player -> 403 (kept); broadcast -> 403 for players; owner -> deleted; admin -> deleted', async () => {
    const alice = bearer(await tokenFor(1));
    const other = await call(notifications, { method: 'DELETE', query: { action: 'delete', id: 'n-bob' }, headers: alice });
    assert.equal(other.statusCode, 403);
    assert.ok(row('n-bob'));
    const bc = await call(notifications, { method: 'DELETE', query: { action: 'delete', id: 'n-all' }, headers: alice });
    assert.equal(bc.statusCode, 403);
    assert.ok(row('n-all'));
    const none = await call(notifications, { method: 'DELETE', query: { action: 'delete', id: 'n-bob' } });
    assert.equal(none.statusCode, 401);
    const own = await call(notifications, { method: 'DELETE', query: { action: 'delete', id: 'n-alice' }, headers: alice });
    assert.equal(own.statusCode, 200);
    assert.equal(row('n-alice'), undefined);
    const admin = await call(notifications, { method: 'DELETE', query: { action: 'delete', id: 'n-all' }, headers: bearer(adminToken()) });
    assert.equal(admin.statusCode, 200);
    assert.equal(row('n-all'), undefined);
  });

  test('update: another player -> 403 (unchanged); owner and admin -> updated', async () => {
    const alice = bearer(await tokenFor(1));
    const body = (id: string) => ({ id, title: 'new', body: 'new body' });
    const other = await call(notifications, { method: 'PUT', body: body('n-bob'), headers: alice });
    assert.equal(other.statusCode, 403);
    assert.equal(row('n-bob')!.title, 't');
    const own = await call(notifications, { method: 'PUT', body: body('n-alice'), headers: alice });
    assert.equal(own.statusCode, 200);
    assert.equal(row('n-alice')!.title, 'new');
    const admin = await call(notifications, { method: 'PUT', body: body('n-all'), headers: bearer(adminToken()) });
    assert.equal(admin.statusCode, 200);
    assert.equal(row('n-all')!.title, 'new');
  });

  test('register-token: no token -> 401; userId of another player -> 403; own (id or username) -> saved', async () => {
    const reg = (userId: any, headers: any = {}) =>
      call(notifications, { query: { action: 'register-token' }, body: { action: 'register-token', userId, fcmToken: `fcm-${userId}`, platform: 'web' }, headers });
    assert.equal((await reg('1')).statusCode, 401);
    const alice = bearer(await tokenFor(1));
    assert.equal((await reg('2', alice)).statusCode, 403);
    assert.equal((await reg('bob', alice)).statusCode, 403);
    assert.equal(db.rows('device_tokens').length, 0);
    assert.equal((await reg('alice', alice)).statusCode, 200);
    assert.equal((await reg('1', alice)).statusCode, 200);
    assert.deepEqual(db.rows('device_tokens').map((t) => t.user_id).sort(), ['1', 'alice']);
  });

  test('register-token with no userId uses the token player', async () => {
    const r = await call(notifications, { query: { action: 'register-token' }, body: { action: 'register-token', fcmToken: 'fcm-x' }, headers: bearer(await tokenFor(2)) });
    assert.equal(r.statusCode, 200);
    assert.equal(db.rows('device_tokens')[0].user_id, '2');
  });
});

// ---------------------------------------------------------------------------
// 3) update-settings
// ---------------------------------------------------------------------------
describe('1v1 update-settings: allow-listed columns, owner only', () => {
  const room = () => ({ id: 'R1', player1Id: 1, status: 'WAITING', name: 'old', playersProgress: {}, password: null });
  beforeEach(() => { db.rows('rooms').push(room()); });
  const update = (updatePayload: any, headers: any = {}) =>
    quiet(() => call(duel.default, { body: { action: 'update-settings', roomId: 'R1', updatePayload }, headers }));

  test('the real payload keys sent by the app are all allowed', () => {
    const src = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
    const blocks = src.split('updatePayload = {').slice(1).map((b) => b.slice(0, b.indexOf('\n        };')));
    assert.ok(blocks.length >= 2);
    for (const b of blocks) {
      const keys = [...b.matchAll(/^ {10}([A-Za-z_]+):/gm)].map((m) => m[1]);
      assert.ok(keys.length >= 8, 'found keys');
      assert.deepEqual(duel.disallowedRoomSettingsColumns(Object.fromEntries(keys.map((k) => [k, 1]))), []);
    }
  });

  test('a column outside the list -> 400 COLUMN_NOT_ALLOWED, room unchanged', async () => {
    for (const bad of [{ status: 'FINISHED' }, { player1Id: 2 }, { playersProgress: {} }, { name: 'ok', winnerId: 2 }]) {
      const r = await update(bad);
      assert.equal(r.statusCode, 400, JSON.stringify(bad));
      assert.equal(r.body.code, 'COLUMN_NOT_ALLOWED');
    }
    const r = await update(['name']);
    assert.equal(r.statusCode, 400);
    assert.deepEqual(db.rows('rooms')[0], room());
  });

  test('allowed columns are saved', async () => {
    const r = await update({ name: 'new', isPrivate: true, password: '9999', timePerQuestion: 20, challengeIds: [] });
    assert.equal(r.statusCode, 200);
    assert.equal(db.rows('rooms')[0].name, 'new');
    assert.equal(db.rows('rooms')[0].timePerQuestion, 20);
  });

  test('REQUIRE_PLAYER_TOKEN on: a guest -> 403, the host -> 200, no token -> 401', async () => {
    process.env.REQUIRE_PLAYER_TOKEN = 'true';
    assert.equal((await update({ name: 'x' })).statusCode, 401);
    assert.equal((await update({ name: 'guest' }, bearer(await tokenFor(2)))).statusCode, 403);
    assert.equal(db.rows('rooms')[0].name, 'old');
    assert.equal((await update({ name: 'host' }, bearer(await tokenFor(1)))).statusCode, 200);
    assert.equal(db.rows('rooms')[0].name, 'host');
  });
});

// ---------------------------------------------------------------------------
// 4) resign
// ---------------------------------------------------------------------------
describe('1v1 resign on a finished room changes nothing', () => {
  for (const status of ['completed', 'COMPLETED', 'FINISHED', 'CANCELLED']) {
    test(`status ${status}: room and participants unchanged`, async () => {
      const progress = { '1': { score: 5 }, '2': { score: 3 } };
      db.rows('rooms').push({ id: 'R2', player1Id: 1, status, playersProgress: JSON.parse(JSON.stringify(progress)) });
      db.rows('room_participants').push({ room_id: 'R2', user_id: 2, name: 'Bob' });
      const r = await quiet(() => call(duel.default, { body: { action: 'resign', roomId: 'R2', playerId: 2 } }));
      assert.equal(r.statusCode, 200);
      const saved = db.rows('rooms')[0];
      assert.equal(saved.status, status);
      assert.deepEqual(saved.playersProgress, progress);
      assert.equal(db.rows('room_participants').length, 1);
    });
  }
});
