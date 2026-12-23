/**
 * Security phase 1 (server fixes). Fully offline: Supabase is an in-memory fake.
 *   node --import tsx --experimental-test-module-mocks --test tests/security-phase1.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  /** The players.password column default ('1234' before SQL 31, null after it). */
  passwordDefault: string | null = '1234';
  /** table:operation -> error returned by it (e.g. 'players:update'). */
  fail: Record<string, any> = {};
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict = 'id';
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  lte(c: string, v: any) { this.filters.push((r) => String(r[c]) <= String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  not() { return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const plain = p.replace(/\\(.)/g, '$1').toLowerCase();
    this.filters.push((r) => typeof r[c] === 'string' && r[c].toLowerCase() === plain);
    return this;
  }
  or() { this.filters.push(() => false); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    const error = this.db.fail[`${this.table}:${this.op}`];
    if (error) return { data: null, error };
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const out: Row[] = [];
      for (const item of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const existing = this.op === 'upsert' ? all.find((r) => r[this.conflict] === item[this.conflict]) : undefined;
        if (existing) { Object.assign(existing, item); out.push({ ...existing }); continue; }
        const defaults = this.table === 'players' ? { password: this.db.passwordDefault } : {};
        const row = { id: all.length + 100, ...defaults, ...item };
        all.push(row);
        out.push({ ...row });
      }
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
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({}), subscribe: () => ({}) }),
  removeChannel: async () => ({}),
};
let register: any;
let duel: any;
let admin: any;

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; return this; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}
async function call(handler: any, body: Row, opts: { method?: string; query?: Row; headers?: Row } = {}) {
  const res = mockRes();
  await handler({ method: opts.method ?? 'POST', body, query: opts.query ?? {}, headers: opts.headers ?? {} }, res);
  return res;
}
/** Runs fn and returns its result with everything written to the console. */
async function quiet<T>(fn: () => Promise<T>): Promise<{ out: T; logs: string }> {
  const lines: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  const grab = (...a: unknown[]) => { lines.push(a.map((x) => (x instanceof Error ? String(x.stack) : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };
  Object.assign(console, { log: grab, warn: grab, error: grab });
  try { return { out: await fn(), logs: lines.join('\n') }; } finally { Object.assign(console, saved); }
}

before(async () => {
  process.env.JWT_SECRET = 'unit-test-secret-not-real-0123456789';
  delete process.env.REQUIRE_PLAYER_TOKEN;
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  register = (await import('../api/player-register.ts')).default;
  duel = (await import('../api/1v1.ts')).default;
  admin = (await import('../api/admin.ts')).default;
});
beforeEach(() => { db = new FakeDb(); });

// ---------------------------------------------------------------------------
describe('1) no new account gets the known default password', () => {
  const room = () => db.rows('rooms').push({ id: 'r1', code: 'ABC123', status: 'WAITING', player1Id: 1, isPrivate: false, playersProgress: {}, challengeIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const flows: [string, () => Promise<any>][] = [
    ['create a room', () => call(duel, { action: 'create', player1Name: 'visitor', name: 'x', questionCount: 5 })],
    ['join a room', () => { room(); return call(duel, { action: 'join', code: 'ABC123', playerName: 'visitor' }); }],
    ['play again', () => { room(); return call(duel, { action: 'rematch', roomId: 'r1', playerName: 'visitor' }); }],
  ];
  for (const passwordDefault of ['1234', null]) {
    for (const [name, run] of flows) {
      test(`${name}: password stays null (column default: ${passwordDefault})`, async () => {
        db.passwordDefault = passwordDefault;
        await quiet(run);
        const row = db.rows('players').find((p) => p.name === 'visitor');
        assert.ok(row, 'the player was created');
        assert.equal(row!.password, null);
        const { out } = await quiet(() => call(register, { action: 'login', username: 'visitor', password: '1234' }));
        assert.equal(out.statusCode, 401);
      });
    }
  }
  test('SQL 31 drops the default and its rollback puts it back; neither touches rows', () => {
    const code = (p: string) => read(p).replace(/--.*$/gm, '');
    assert.match(code('supabase/hotfix/31-players-password-default.sql'), /ALTER COLUMN password DROP DEFAULT/);
    assert.match(code('supabase/hotfix/31-rollback.sql'), /ALTER COLUMN password SET DEFAULT '1234'/);
    for (const f of ['31-players-password-default.sql', '31-rollback.sql']) {
      assert.doesNotMatch(code(`supabase/hotfix/${f}`), /\b(UPDATE|DELETE|INSERT)\b/i);
    }
  });
});

// ---------------------------------------------------------------------------
describe('2) saving a plaintext password as a hash at login', () => {
  const PLAIN = 'old-plain-pass';
  beforeEach(() => { db.rows('players').push({ id: 1, name: 'Old', username: 'old', password: PLAIN }); });
  const login = () => quiet(() => call(register, { action: 'login', username: 'old', password: PLAIN }));

  test('the login works and the password becomes bcrypt; the next login still works', async () => {
    assert.equal((await login()).out.statusCode, 200);
    assert.match(db.rows('players')[0].password, /^\$2[aby]\$10\$/);
    assert.ok(await bcrypt.compare(PLAIN, db.rows('players')[0].password));
    assert.equal((await login()).out.statusCode, 200);
  });

  test('a refused save is logged with its code only, and does not stop the login', async () => {
    db.fail['players:update'] = { code: '23514', message: `row (1, old, ${PLAIN})`, details: PLAIN };
    const { out, logs } = await login();
    assert.equal(out.statusCode, 200);
    assert.equal(db.rows('players')[0].password, PLAIN);
    assert.match(logs, /password hash upgrade failed \(code 23514\)/);
    assert.ok(!logs.includes(PLAIN) && !logs.includes('$2'), 'no password and no hash in the logs');
  });
});
