/**
 * Admin stage 1: admin through the player's own session (api/admin.ts actions "status" and
 * "player-login"). The old admin login is untouched. Fully offline: an in-memory Supabase.
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage1.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { verifyAdminToken } from '../api/_lib/jwt.ts';

/** Same as hashSessionToken (api/_lib/playerSession.ts), which is imported only after the mock. */
const hashSessionToken = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
let clearSessionCache = () => {};

type Row = Record<string, any>;

/** The SQL 11 columns: absent from the fake table when `db.noLinkColumns` is set. */
const LINK_COLUMNS = ['player_id', 'activation_code_hash', 'activation_expires_at', 'activated_at', 'revoked_at', 'token_version'];

class FakeDb {
  tables: Record<string, Row[]> = {};
  missing = new Set<string>();
  noLinkColumns = false;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private columns: string[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict = 'id';
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  private use(c: string) { this.columns.push(c); }
  select(cols?: string) { for (const c of String(cols ?? '').split(',')) if (c.trim()) this.use(c.trim()); return this; }
  eq(c: string, v: any) { this.use(c); this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.use(c); this.filters.push((r) => (r[c] ?? null) === v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    if (this.db.missing.has(this.table)) {
      return { data: null, error: { code: '42P01', message: `relation "public.${this.table}" does not exist` } };
    }
    if (this.table === 'admins') {
      const bad = this.columns.find((c) => (this.db.noLinkColumns && LINK_COLUMNS.includes(c)) || ['createdAt', 'updatedAt', '*'].includes(c));
      if (bad) return { data: null, error: { code: '42703', message: `column admins.${bad} does not exist` } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of items) {
        const existing = this.op === 'upsert' ? all.find((r) => r[this.conflict] === item[this.conflict]) : undefined;
        if (existing) Object.assign(existing, item);
        else all.push({ id: all.length + 100, ...item });
      }
      return { data: items, error: null };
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
const proxyDb = { from: (t: string) => db.from(t) };
let adminHandler: any;

const TOKEN = 'A'.repeat(43);
const OTHER_TOKEN = 'B'.repeat(43);
const DEV_A = '11111111-1111-4111-8111-111111111111';
const IP_1 = '203.0.113.7';
const PIN = '482910';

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
const headers = (token: string | null = TOKEN): Row => ({
  'x-vercel-forwarded-for': IP_1,
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});
async function status(token: string | null = TOKEN) {
  const res = mockRes();
  await adminHandler({ method: 'GET', query: { action: 'status' }, body: undefined, headers: headers(token) } as any, res);
  return res;
}
async function playerLogin(body: Row, token: string | null = TOKEN) {
  const res = mockRes();
  await adminHandler({ method: 'POST', query: { action: 'player-login' }, body: { loginDeviceId: DEV_A, ...body }, headers: headers(token) } as any, res);
  return res;
}
async function captureLogs<T>(fn: () => Promise<T>) {
  const logs: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) console[k] = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
  try { return { out: await fn(), logs }; } finally { Object.assign(console, saved); }
}
const admin = () => db.rows('admins').find((a) => a.id === 5)!;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
  clearSessionCache = (await import('../api/_lib/playerSession.ts')).__clearSessionCacheForTests;
});

beforeEach(() => {
  clearSessionCache();
  db = new FakeDb();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  db.rows('players').push({ id: 53, username: 'alaa', isBlocked: false }, { id: 60, username: 'other', isBlocked: false });
  db.rows('player_sessions').push(
    { id: 's1', player_id: 53, token_hash: hashSessionToken(TOKEN), expires_at: later, revoked_at: null, revoked_reason: null, last_used_at: now },
    { id: 's2', player_id: 60, token_hash: hashSessionToken(OTHER_TOKEN), expires_at: later, revoked_at: null, revoked_reason: null, last_used_at: now },
  );
  db.rows('admins').push({
    id: 5, username: 'founder', name: 'Founder', password: bcrypt.hashSync(PIN, 4), role: 'FOUNDER',
    isSuperAdmin: true, canManageUsers: false,
    player_id: 53, activation_code_hash: null, activation_expires_at: null,
    activated_at: now, revoked_at: null, token_version: 3,
  });
});

describe('GET ?action=status', () => {
  test('no player session: 401 with the session code only', async () => {
    const r = await status(null);
    assert.equal(r.statusCode, 401);
    assert.deepEqual(r.body, { code: 'SESSION_INVALID' });
  });

  test('a linked, active admin: admin, role and activated, nothing else', async () => {
    const r = await status();
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { admin: true, role: 'FOUNDER', activated: true });
  });

  test('linked but not activated yet', async () => {
    admin().activated_at = null;
    assert.deepEqual((await status()).body, { admin: true, role: 'FOUNDER', activated: false });
  });

  test('a player with no link, and a revoked admin: admin false', async () => {
    assert.deepEqual((await status(OTHER_TOKEN)).body, { admin: false });
    admin().revoked_at = new Date().toISOString();
    assert.deepEqual((await status()).body, { admin: false });
  });

  test('before SQL 11 (no link columns): admin false and a warning, not 500', async () => {
    db.noLinkColumns = true;
    const { out: r, logs } = await captureLogs(() => status());
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { admin: false });
    assert.deepEqual(logs, ['[admin] player link unavailable (code 42703)']);
  });

  for (const setting of ['true', '']) {
    test(`REQUIRE_PLAYER_TOKEN ${setting ? 'on' : 'off'}: no token, a bad token, or a playerId in the request is 401`, async () => {
      const saved = process.env.REQUIRE_PLAYER_TOKEN;
      process.env.REQUIRE_PLAYER_TOKEN = setting;
      try {
        const asks: Row[] = [
          { query: { action: 'status' }, headers: headers(null) },
          { query: { action: 'status', playerId: '53' }, headers: headers(null) },
          { query: { action: 'status' }, body: { playerId: 53, username: 'alaa' }, headers: headers(null) },
          { query: { action: 'status' }, headers: { ...headers(null), authorization: 'Bearer not-a-session-token' } },
          { query: { action: 'status' }, headers: headers('C'.repeat(43)) },
        ];
        for (const ask of asks) {
          const res = mockRes();
          await adminHandler({ method: 'GET', body: undefined, ...ask } as any, res);
          assert.equal(res.statusCode, 401, JSON.stringify(ask.query));
          assert.deepEqual(res.body, { code: 'SESSION_INVALID' });
        }
        // The valid token still works under the same setting.
        assert.deepEqual((await status()).body, { admin: true, role: 'FOUNDER', activated: true });
      } finally {
        if (saved === undefined) delete process.env.REQUIRE_PLAYER_TOKEN;
        else process.env.REQUIRE_PLAYER_TOKEN = saved;
      }
    });
  }

  test('only GET', async () => {
    const res = mockRes();
    await adminHandler({ method: 'POST', query: { action: 'status' }, body: {}, headers: headers() } as any, res);
    assert.equal(res.statusCode, 405);
  });
});

describe('POST ?action=player-login', () => {
  test('no player session: 401 "حدّث التطبيق"', async () => {
    const r = await playerLogin({ pin: PIN }, null);
    assert.equal(r.statusCode, 401);
    assert.equal(r.body.message, 'حدّث التطبيق');
  });

  test('the right PIN: a 12-hour HS256 token with adminId, playerId, role, tv', async () => {
    const r = await playerLogin({ pin: PIN });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(Object.keys(r.body).sort(), ['canManageUsers', 'role', 'token']);
    assert.equal(r.body.role, 'FOUNDER');
    assert.equal(r.body.canManageUsers, true);
    const claims = verifyAdminToken(r.body.token);
    assert.equal(claims.adminId, 5);
    assert.equal(claims.playerId, 53);
    assert.equal(claims.role, 'FOUNDER');
    assert.equal(claims.tv, 3);
    assert.equal(claims.exp - claims.iat, 12 * 60 * 60);
    assert.equal(JSON.parse(Buffer.from(r.body.token.split('.')[0], 'base64url').toString()).alg, 'HS256');
  });

  test('the new token opens the existing admin actions (checked against the admins table)', async () => {
    const token = (await playerLogin({ pin: PIN })).body.token;
    const res = mockRes();
    await adminHandler({ method: 'GET', query: { action: 'me' }, body: undefined, headers: { authorization: `Bearer ${token}` } } as any, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.role, 'FOUNDER');
  });

  test('co-founder: canManageUsers from the row', async () => {
    Object.assign(admin(), { role: 'CO_FOUNDER', canManageUsers: false });
    assert.equal((await playerLogin({ pin: PIN })).body.canManageUsers, false);
    admin().canManageUsers = true;
    assert.equal((await playerLogin({ pin: PIN })).body.canManageUsers, true);
  });

  test('the same 401 for: wrong PIN, no link, not activated, empty password, revoked, bad hash', async () => {
    const cases: [string, () => void, string?][] = [
      ['wrong pin', () => {}],
      ['no link', () => {}, OTHER_TOKEN],
      ['not activated', () => { admin().activated_at = null; }],
      ['null password', () => { admin().password = null; }],
      ['empty password', () => { admin().password = ''; }],
      ['revoked', () => { admin().revoked_at = new Date().toISOString(); }],
      ['not a bcrypt hash', () => { admin().password = 'plain-text'; }],
    ];
    for (const [name, setup, token] of cases) {
      db.tables.login_attempts = [];
      setup();
      const r = await playerLogin({ pin: name === 'wrong pin' ? '000000' : PIN }, token ?? TOKEN);
      assert.equal(r.statusCode, 401, name);
      assert.deepEqual(r.body, { message: 'بيانات الدخول غير صحيحة' }, name);
    }
  });

  test('before SQL 11: the same 401, never 500', async () => {
    db.noLinkColumns = true;
    const { out: r } = await captureLogs(() => playerLogin({ pin: PIN }));
    assert.equal(r.statusCode, 401);
    assert.deepEqual(r.body, { message: 'بيانات الدخول غير صحيحة' });
  });

  test('5 wrong PINs, then 429 with the minutes, even with the right PIN', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await playerLogin({ pin: '000000' })).statusCode, 401);
    const r = await playerLogin({ pin: PIN });
    assert.equal(r.statusCode, 429);
    assert.equal(r.body.message, 'محاولات كثيرة، حاول بعد 10 دقائق');
    assert.equal(r.headers['Retry-After'], String(r.body.retryAfterSeconds));
  });

  test('fail-open when login_attempts is missing', async () => {
    db.missing.add('login_attempts');
    const { out: r } = await captureLogs(async () => {
      for (let i = 0; i < 6; i++) await playerLogin({ pin: '000000' });
      return playerLogin({ pin: PIN });
    });
    assert.equal(r.statusCode, 200);
  });

  test('a missing PIN: 400', async () => {
    assert.equal((await playerLogin({})).statusCode, 400);
  });
});

describe('source rules', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'api/admin.ts'), 'utf8');
  const stage1 = src.slice(src.indexOf('// Admin through the player\'s session (stage 1)'), src.indexOf('async function handleLogin('));

  test('the new code names only production columns, with explicit selects', () => {
    assert.ok(stage1.length > 500);
    assert.doesNotMatch(stage1, /createdAt|updatedAt|createdBy|usedAt|select\('\*'\)/);
    for (const cols of [...stage1.matchAll(/findAdminByPlayer\([^,]+, '([^']+)'\)/g)].map((m) => m[1])) {
      for (const c of cols.split(',').map((x) => x.trim())) {
        assert.ok(['id', 'role', 'canManageUsers', 'password', ...LINK_COLUMNS].includes(c), c);
      }
    }
  });

  test('the old login: username + password, 12-hour token (stage 5)', async () => {
    assert.match(src, /async function handleLogin\(req: VercelRequest, res: VercelResponse\) \{\s*const \{ username, password \} = req\.body \|\| \{\};/);
    assert.match(src, /\{ adminId: admin\.id, username: admin\.username, isSuperAdmin: isSuper, role: effectiveRole \},\s*ADMIN_LOGIN_TOKEN_TTL/);
    assert.match(src, /export const ADMIN_LOGIN_TOKEN_TTL = '12h';/);
    const res = mockRes();
    await adminHandler({ method: 'POST', query: { action: 'login' }, body: { action: 'login', username: 'founder', password: PIN }, headers: headers(null) } as any, res);
    assert.equal(res.statusCode, 200);
    assert.equal(verifyAdminToken(res.body.token).exp - verifyAdminToken(res.body.token).iat, 12 * 60 * 60);
  });

  test('still one api file: no new top-level function', () => {
    assert.doesNotMatch(src, /from '\.\/admin-/);
  });
});
