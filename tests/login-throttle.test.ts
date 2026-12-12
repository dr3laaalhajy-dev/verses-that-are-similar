/**
 * Locking repeated wrong logins (api/_lib/loginThrottle.ts), the player and admin login
 * endpoints, and the app's login device id (src/lib/loginDevice.ts). Fully offline.
 *   node --import tsx --experimental-test-module-mocks --test tests/login-throttle.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import {
  beginLoginAttempt,
  recordLoginFailure,
  recordLoginSuccess,
  loginKeys,
  lockedMessage,
  cleanLoginDeviceId,
  clientIp,
  loginAccountKey,
  LOGIN_FAILED_MESSAGE,
  type LoginSubject,
} from '../api/_lib/loginThrottle.ts';

type Row = Record<string, any>;

// ---------------------------------------------------------------------------
// In-memory fake of the Supabase subset used here
// ---------------------------------------------------------------------------
class FakeDb {
  tables: Record<string, Row[]> = {};
  /** Tables answering every call with "relation does not exist". */
  missing = new Set<string>();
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

const MIN = 60_000;
const T0 = Date.parse('2026-12-11T12:00:00Z');
const DEV_A = '11111111-1111-4111-8111-111111111111';
const DEV_B = '22222222-2222-4222-8222-222222222222';
const IP_1 = '203.0.113.7';
const IP_2 = '198.51.100.9';

const subject = (over: Partial<LoginSubject> = {}): LoginSubject =>
  ({ area: 'player', account: 'id:1', ip: IP_1, deviceId: DEV_A, ...over });

async function fail(db: FakeDb, s: LoginSubject, now: number) {
  const a = await beginLoginAttempt(db, s, { now: () => now });
  await recordLoginFailure(db, a, { now: () => now, cleanupChance: 0 });
  return a;
}
async function succeed(db: FakeDb, s: LoginSubject, now: number) {
  const a = await beginLoginAttempt(db, s, { now: () => now });
  await recordLoginSuccess(db, a, { now: () => now });
  return a;
}
const blocked = async (db: FakeDb, s: LoginSubject, now: number) => (await beginLoginAttempt(db, s, { now: () => now })).blocked;
const rowOf = (db: FakeDb, key?: string) => db.rows('login_attempts').find((r) => r.key_hash === key);

// ---------------------------------------------------------------------------
// The counters
// ---------------------------------------------------------------------------
describe('login throttle: counters', () => {
  test('locks after 5 failures from the same device, for 10 minutes', async () => {
    const db = new FakeDb();
    for (let i = 0; i < 4; i++) await fail(db, subject(), T0 + i * 1000);
    assert.equal(await blocked(db, subject(), T0 + 5000), false, 'four failures do not lock');
    await fail(db, subject(), T0 + 5000);
    const a = await beginLoginAttempt(db, subject(), { now: () => T0 + 6000 });
    assert.equal(a.blocked, true);
    assert.equal(a.retryAfterSeconds, 599);
    assert.equal(lockedMessage(a.retryAfterSeconds), 'محاولات كثيرة، حاول بعد 10 دقائق');
  });

  test('opens again when the lock ends, and counting starts again from one', async () => {
    const db = new FakeDb();
    for (let i = 0; i < 5; i++) await fail(db, subject(), T0);
    assert.equal(await blocked(db, subject(), T0 + 10 * MIN - 1000), true);
    assert.equal(await blocked(db, subject(), T0 + 10 * MIN + 1000), false);
    await fail(db, subject(), T0 + 10 * MIN + 1000);
    assert.equal(rowOf(db, loginKeys(subject()).device).fail_count, 1);
    assert.equal(rowOf(db, loginKeys(subject()).device).locked_until, null);
  });

  test('failures older than the window are not added up', async () => {
    const db = new FakeDb();
    for (let i = 0; i < 4; i++) await fail(db, subject(), T0);
    await fail(db, subject(), T0 + 11 * MIN);
    assert.equal(await blocked(db, subject(), T0 + 11 * MIN), false);
  });

  test('a success clears the device and network counters, never the account or ip counters', async () => {
    const db = new FakeDb();
    const keys = loginKeys(subject());
    for (let i = 0; i < 3; i++) await fail(db, subject(), T0);
    await succeed(db, subject(), T0 + 1000);
    assert.equal(rowOf(db, keys.device), undefined);
    assert.equal(rowOf(db, keys.network), undefined);
    assert.equal(rowOf(db, keys.account).fail_count, 3);
    assert.equal(rowOf(db, keys.ip).fail_count, 3);
    const known = rowOf(db, keys.known);
    assert.equal(known.scope, 'known');
    assert.equal(known.expires_at, new Date(T0 + 1000 + 90 * 24 * 60 * MIN).toISOString());
  });

  test('a known device logs in while the network and account counters are locked; others cannot', async () => {
    const db = new FakeDb();
    await succeed(db, subject({ deviceId: DEV_A }), T0);
    // 20 failures on this account from this address (network), and 50 on the account overall.
    for (let i = 0; i < 20; i++) await fail(db, subject({ deviceId: '' }), T0 + 1000);
    for (let i = 0; i < 30; i++) await fail(db, subject({ deviceId: '', ip: IP_2 }), T0 + 2000);
    const keys = loginKeys(subject());
    assert.ok(rowOf(db, keys.network).locked_until);
    assert.ok(rowOf(db, keys.account).locked_until);
    assert.equal(await blocked(db, subject({ deviceId: DEV_A }), T0 + 3000), false, 'the owner on the known device');
    assert.equal(await blocked(db, subject({ deviceId: DEV_B }), T0 + 3000), true, 'a new device during the attack');
    assert.equal(await blocked(db, subject({ deviceId: DEV_B, ip: '192.0.2.1' }), T0 + 3000), true, 'account lock, any address');
  });

  test('a known device is still held by its own device counter', async () => {
    const db = new FakeDb();
    await succeed(db, subject(), T0);
    for (let i = 0; i < 5; i++) await fail(db, subject(), T0 + 1000);
    assert.equal(await blocked(db, subject(), T0 + 2000), true);
  });

  test('an address trying 1234 on 31 different usernames is locked; a known device there is not', async () => {
    const db = new FakeDb();
    await succeed(db, subject({ account: 'id:7', deviceId: DEV_A }), T0);
    for (let i = 0; i < 30; i++) {
      const s = subject({ account: `name:user${i}`, deviceId: '' });
      assert.equal(await blocked(db, s, T0 + 1000), false, `attempt ${i + 1}`);
      await fail(db, s, T0 + 1000);
    }
    assert.equal(await blocked(db, subject({ account: 'name:user30', deviceId: '' }), T0 + 2000), true, 'attempt 31');
    assert.equal(await blocked(db, subject({ account: 'id:9', deviceId: DEV_B }), T0 + 2000), true, 'an unknown device on another account');
    assert.equal(await blocked(db, subject({ account: 'id:7', deviceId: DEV_A }), T0 + 2000), false, 'known device on its account');
    assert.equal(await blocked(db, subject({ account: 'name:user30', deviceId: '', ip: IP_2 }), T0 + 2000), false, 'another address');
  });

  test('player and admin logins are counted apart', async () => {
    const db = new FakeDb();
    for (let i = 0; i < 5; i++) await fail(db, subject({ area: 'admin' }), T0);
    assert.equal(await blocked(db, subject({ area: 'admin' }), T0 + 1000), true);
    assert.equal(await blocked(db, subject({ area: 'player' }), T0 + 1000), false);
  });

  test('the table keeps hashes only: no username, address or device id', async () => {
    const db = new FakeDb();
    const s = subject({ account: 'name:secret_user' });
    for (let i = 0; i < 5; i++) await fail(db, s, T0);
    await succeed(db, s, T0 + 20 * MIN);
    const dump = JSON.stringify(db.rows('login_attempts'));
    for (const v of ['secret_user', IP_1, DEV_A, '203.0.113']) assert.ok(!dump.includes(v), v);
    for (const r of db.rows('login_attempts')) assert.match(r.key_hash, /^[0-9a-f]{64}$/);
  });

  test('fail-open: a missing table never blocks and logs only the table name', async () => {
    const db = new FakeDb();
    db.missing.add('login_attempts');
    const logs: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };
    try {
      for (let i = 0; i < 10; i++) await fail(db, subject(), T0);
      await succeed(db, subject(), T0);
      assert.equal(await blocked(db, subject(), T0), false);
    } finally {
      console.error = orig;
    }
    assert.ok(logs.length > 0);
    for (const l of logs) assert.equal(l, '[login-throttle] unavailable: login_attempts');
  });
});

describe('login throttle: inputs and messages', () => {
  test('device ids: only a uuid counts', () => {
    assert.equal(cleanLoginDeviceId(DEV_A.toUpperCase()), DEV_A);
    for (const bad of ['', 'abc', null, undefined, 5, {}, `${DEV_A}x`]) assert.equal(cleanLoginDeviceId(bad), '');
  });
  test('address: Vercel header first, first value of a list', () => {
    assert.equal(clientIp({ 'x-vercel-forwarded-for': IP_1, 'x-forwarded-for': IP_2 }), IP_1);
    assert.equal(clientIp({ 'x-forwarded-for': `${IP_2}, 10.0.0.1` }), IP_2);
    assert.equal(clientIp({}), '');
  });
  test('an existing account has one key whatever it was typed as', () => {
    assert.equal(loginAccountKey(4, '@Ali'), 'id:4');
    assert.equal(loginAccountKey(undefined, ' @Ali '), 'name:ali');
  });
  test('minutes are rounded up', () => {
    assert.equal(lockedMessage(1), 'محاولات كثيرة، حاول بعد دقيقة');
    assert.equal(lockedMessage(61), 'محاولات كثيرة، حاول بعد دقيقتين');
    assert.equal(lockedMessage(121), 'محاولات كثيرة، حاول بعد 3 دقائق');
    assert.equal(lockedMessage(600), 'محاولات كثيرة، حاول بعد 10 دقائق');
    assert.equal(lockedMessage(14 * 60 + 1), 'محاولات كثيرة، حاول بعد 15 دقيقة');
  });
});

// ---------------------------------------------------------------------------
// The endpoints
// ---------------------------------------------------------------------------
let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}), subscribe: () => ({}) }), removeChannel: async () => ({}) };
let registerHandler: any;
let adminHandler: any;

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

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  registerHandler = (await import('../api/player-register.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', password: bcrypt.hashSync('right-pass', 4), isBlocked: false },
    { id: 2, name: 'Old', username: 'old', uniquePlayerId: 'MT-OLD0', password: null, isBlocked: false },
  );
  db.rows('admins').push({ id: 5, username: 'boss', name: 'Boss', password: bcrypt.hashSync('admin-pass', 4), role: 'ADMIN' });
});

const PLAYER_HEADERS = { 'x-vercel-forwarded-for': IP_1 };
async function login(body: Row, headers: Row = PLAYER_HEADERS) {
  const res = mockRes();
  await registerHandler({ method: 'POST', body: { action: 'login', ...body }, query: {}, headers } as any, res);
  return res;
}
async function adminLogin(body: Row, headers: Row = PLAYER_HEADERS) {
  const res = mockRes();
  await adminHandler({ method: 'POST', body: { action: 'login', ...body }, query: { action: 'login' }, headers } as any, res);
  return res;
}
async function captureLogs<T>(fn: () => Promise<T>) {
  const logs: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) console[k] = (...a: unknown[]) => { logs.push(a.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };
  try { return { out: await fn(), logs }; } finally { Object.assign(console, saved); }
}

describe('player login endpoint', () => {
  test('5 wrong passwords, then 429 with the minutes, even with the right password', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A });
      assert.equal(r.statusCode, 401);
      assert.deepEqual(r.body, { error: LOGIN_FAILED_MESSAGE });
    }
    const locked = await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_A });
    assert.equal(locked.statusCode, 429);
    assert.equal(locked.body.error, 'محاولات كثيرة، حاول بعد 10 دقائق');
    assert.equal(locked.headers['Retry-After'], String(locked.body.retryAfterSeconds));
    // Another device of the owner is not held by this device's lock.
    const other = await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_B });
    assert.equal(other.statusCode, 200);
  });

  test('the same answer for an existing account, a missing one and one with no password', async () => {
    const wrong = await login({ username: 'alice', password: 'nope' });
    const missing = await login({ username: 'nobody_here', password: 'nope' });
    const noPass = await login({ username: 'old', password: 'nope' });
    for (const r of [missing, noPass]) {
      assert.equal(r.statusCode, wrong.statusCode);
      assert.deepEqual(r.body, wrong.body);
    }
    assert.deepEqual(wrong.body, { error: LOGIN_FAILED_MESSAGE });
  });

  test('an address trying 1234 on 31 usernames is locked on the 31st', async () => {
    for (let i = 0; i < 30; i++) {
      const r = await login({ username: i === 0 ? 'alice' : `user${i}`, password: '1234' });
      assert.equal(r.statusCode, 401, `attempt ${i + 1}`);
    }
    const r = await login({ username: 'user31', password: '1234' });
    assert.equal(r.statusCode, 429);
    assert.match(r.body.error, /^محاولات كثيرة، حاول بعد /);
  });

  test('a success clears the device counter: five more tries are allowed', async () => {
    for (let i = 0; i < 4; i++) await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A });
    assert.equal((await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_A })).statusCode, 200);
    for (let i = 0; i < 4; i++) {
      assert.equal((await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A })).statusCode, 401);
    }
    assert.equal((await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_A })).statusCode, 200);
  });

  test('fail-open: without the table the login works as before and never locks', async () => {
    db.missing.add('login_attempts');
    const { out, logs } = await captureLogs(async () => {
      const codes: number[] = [];
      for (let i = 0; i < 8; i++) codes.push((await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A })).statusCode);
      codes.push((await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_A })).statusCode);
      return codes;
    });
    assert.deepEqual(out, [401, 401, 401, 401, 401, 401, 401, 401, 200]);
    const throttleLogs = logs.filter((l) => l.includes('login-throttle'));
    assert.ok(throttleLogs.length > 0);
    for (const l of throttleLogs) assert.equal(l, '[login-throttle] unavailable: login_attempts');
  });

  test('no hash, address or device id in any answer or log', async () => {
    const { out, logs } = await captureLogs(async () => {
      const bodies: any[] = [];
      for (let i = 0; i < 6; i++) bodies.push((await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A })).body);
      bodies.push((await login({ username: 'nobody', password: 'x', loginDeviceId: DEV_B })).body);
      bodies.push((await login({ username: 'alice', password: 'right-pass', loginDeviceId: DEV_B })).body);
      bodies.push((await adminLogin({ username: 'boss', password: 'nope', loginDeviceId: DEV_A })).body);
      db.missing.add('login_attempts');
      bodies.push((await login({ username: 'alice', password: 'nope', loginDeviceId: DEV_A })).body);
      return bodies;
    });
    const text = JSON.stringify(out) + '\n' + logs.join('\n');
    assert.doesNotMatch(text, /[0-9a-f]{64}/);
    for (const v of [IP_1, DEV_A, DEV_B]) assert.ok(!text.includes(v), v);
  });
});

describe('admin login endpoint', () => {
  test('generic failure, locked after 5, counted apart from the player login', async () => {
    const missing = await adminLogin({ username: 'ghost', password: 'nope' });
    const wrong = await adminLogin({ username: 'boss', password: 'nope' });
    assert.equal(missing.statusCode, 401);
    assert.deepEqual(missing.body, wrong.body);
    assert.deepEqual(wrong.body, { message: LOGIN_FAILED_MESSAGE });
    for (let i = 0; i < 4; i++) await adminLogin({ username: 'boss', password: 'nope' });
    const locked = await adminLogin({ username: 'boss', password: 'admin-pass' });
    assert.equal(locked.statusCode, 429);
    assert.equal(locked.body.message, 'محاولات كثيرة، حاول بعد 10 دقائق');
    assert.equal((await login({ username: 'alice', password: 'right-pass' })).statusCode, 200);
  });

  test('the right password logs in', async () => {
    const r = await adminLogin({ username: 'boss', password: 'admin-pass', loginDeviceId: DEV_A });
    assert.equal(r.statusCode, 200);
    assert.ok(r.body.token);
  });
});

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------
describe('app: login device id', () => {
  function fakeStorage() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
      clear: () => m.clear(),
      key: () => null,
      get length() { return m.size; },
      _map: m,
    };
  }

  test('created once, kept by the logout clear', async () => {
    const store = fakeStorage();
    (globalThis as any).localStorage = store;
    try {
      const L = await import('../src/lib/loginDevice.ts');
      const id = L.getLoginDeviceId();
      assert.match(id!, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      assert.equal(L.getLoginDeviceId(), id, 'same id next time');
      assert.deepEqual(L.loginDeviceField(), { loginDeviceId: id });
      store.setItem('quran_player_name', 'x');
      L.clearLocalStorageKeepingLoginDevice();
      assert.equal(store.getItem('quran_player_name'), null);
      assert.equal(store.getItem(L.LOGIN_DEVICE_KEY), id);
    } finally {
      delete (globalThis as any).localStorage;
    }
  });

  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  test('sent with the player and admin login', () => {
    const app = read('src/contexts/AppContext.tsx');
    assert.match(app, /action: 'login',\s*username: cleanIdentifier,\s*password: cleanPassword,\s*\.\.\.loginDeviceField\(\)/);
    const admin = read('src/components/Admin/AdminLogin.tsx');
    assert.match(admin, /action: 'login',\s*username: cleanUsername,\s*password,\s*\.\.\.loginDeviceField\(\)/);
  });
  test('never cleared on logout or account deletion', () => {
    for (const p of ['src/contexts/AppContext.tsx', 'src/components/Settings/SettingsView.tsx']) {
      const src = read(p);
      assert.ok(!src.includes('localStorage.clear()'), p);
      assert.ok(!src.includes("removeItem('matin_login_device')"), p);
      assert.ok(!src.includes('removeItem(LOGIN_DEVICE_KEY)'), p);
    }
  });
});
