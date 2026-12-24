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
  /** A column, or a JSON path such as playersProgress->>__v. */
  private static value(r: Row, c: string) { return c.split(/->>?/).reduce((v: any, k) => v?.[k], r); }
  eq(c: string, v: any) { this.filters.push((r) => String(Query.value(r, c)) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (Query.value(r, c) ?? null) === v); return this; }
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
  /** and(a.eq.1,b.eq.2),and(...), as the friendship is asked for; any other shape finds nothing. */
  or(expr = '') {
    const groups = [...String(expr).matchAll(/and\(([^)]*)\)/g)].map((m) => m[1].split(',').map((c) => c.split('.')));
    this.filters.push((r: Row) => groups.some((g) => g.every(([c, op, v]) => op === 'eq' && String(r[c]) === v)));
    return this;
  }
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
    return { data: structuredClone(matched), error: null };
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

// ---------------------------------------------------------------------------
describe('3) the known password 1234 needs a new one before going on', () => {
  const login = (body: Row = {}) => quiet(() => call(register, { action: 'login', username: 'old', password: '1234', ...body }));
  const active = () => db.rows('player_sessions').filter((s) => !s.revoked_at);

  for (const [kind, stored] of [['plaintext', '1234'], ['already hashed', bcrypt.hashSync('1234', 4)]]) {
    test(`${kind}: refused without a session, then accepted with a new password`, async () => {
      db.rows('players').push({ id: 1, name: 'Old', username: 'old', password: stored });
      const first = (await login()).out;
      assert.equal(first.statusCode, 403);
      assert.equal(first.body.code, 'PASSWORD_CHANGE_REQUIRED');
      assert.ok(first.body.error, 'an old app shows this text');
      assert.equal(first.body.playerToken, undefined);
      assert.equal(first.body.player, undefined);
      assert.equal(db.rows('player_sessions').length, 0);
      assert.equal(db.rows('players')[0].password, stored, 'nothing saved yet');

      db.rows('player_sessions').push({ id: 's-old', player_id: 1, revoked_at: null, created_at: '2020-01-01', expires_at: '2999-01-01' });
      const second = (await login({ newPassword: 'fresh-pass' })).out;
      assert.equal(second.statusCode, 200);
      assert.match(second.body.playerToken, /^[A-Za-z0-9_-]{43}$/);
      assert.ok(await bcrypt.compare('fresh-pass', db.rows('players')[0].password), 'the new one is stored, not 1234');
      assert.deepEqual(active().length, 1, 'only the new session is left');
      assert.equal((await login()).out.statusCode, 401, '1234 no longer works');
    });
  }

  test('too short, or 1234 again: refused and nothing changes', async () => {
    db.rows('players').push({ id: 1, name: 'Old', username: 'old', password: '1234' });
    for (const newPassword of ['1234', '12345']) assert.equal((await login({ newPassword })).out.statusCode, 400);
    assert.equal(db.rows('players')[0].password, '1234');
  });
  test('the new password could not be saved: no session, no password in the logs', async () => {
    db.rows('players').push({ id: 1, name: 'Old', username: 'old', password: '1234' });
    db.fail['players:update'] = { code: 'X', message: 'fresh-pass' };
    const { out, logs } = await login({ newPassword: 'fresh-pass' });
    assert.equal(out.statusCode, 500);
    assert.equal(db.rows('player_sessions').length, 0);
    assert.ok(!logs.includes('fresh-pass'));
  });
  test('newPassword never changes an ordinary account, and a wrong password never reaches this step', async () => {
    const hash = bcrypt.hashSync('good-pass', 4);
    db.rows('players').push({ id: 1, name: 'Old', username: 'old', password: hash });
    assert.equal((await login({ password: 'good-pass', newPassword: 'other-pass' })).out.statusCode, 200);
    assert.equal(db.rows('players')[0].password, hash);
    assert.equal((await login({ newPassword: 'other-pass' })).out.statusCode, 401);
    assert.equal(db.rows('players')[0].password, hash);
  });
  test('the form: checks before sending, and is wired to the login gate', async () => {
    const { newPasswordError, NewPasswordDialog, NEW_PASSWORD_MIN_LENGTH } = await import('../src/components/auth/NewPasswordDialog.tsx');
    const { MIN_NEW_PASSWORD_LENGTH } = await import('../api/_lib/playerSecurity.ts');
    assert.equal(NEW_PASSWORD_MIN_LENGTH, MIN_NEW_PASSWORD_LENGTH);
    assert.ok(newPasswordError('12345', '12345'));
    assert.ok(newPasswordError('123456', '123457'));
    assert.equal(newPasswordError('123456', '123456'), null);
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(createElement(NewPasswordDialog, { isSending: false, error: 'خطأ', onSubmit() {}, onCancel() {} }));
    assert.match(html, /role="dialog"/);
    assert.match(html, /role="alert"[^>]*>خطأ/);
    assert.equal(html.match(/autoComplete="new-password"/gi)?.length, 2);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
    assert.match(read('src/components/auth/WelcomeGate.tsx'), /onSubmit=\{app\.submitRequiredPassword\}/);
  });
});

// ---------------------------------------------------------------------------
describe('4) a database failure is 503, not an ended session', () => {
  let token: string;
  beforeEach(async () => {
    db.rows('players').push({ id: 1, name: 'Ali', username: 'ali', password: bcrypt.hashSync('good-pass', 4), isBlocked: false });
    token = (await call(register, { action: 'login', username: 'ali', password: 'good-pass' })).body.playerToken;
    (await import('../api/_lib/playerSession.ts')).__clearSessionCacheForTests();
  });
  const headers = () => ({ authorization: `Bearer ${token}` });
  const checkSession = () => quiet(() => call(register, { action: 'check-session' }, { headers: headers() }));

  for (const table of ['player_sessions', 'players']) {
    test(`${table} fails: 503 for check-session, requirePlayer and the admin login; works again after`, async () => {
      db.fail[`${table}:select`] = { code: '57014', message: 'timeout' };
      const answers = [
        (await checkSession()).out,
        (await quiet(() => call(admin, {}, { method: 'GET', query: { action: 'status' }, headers: headers() }))).out,
        (await quiet(() => call(admin, { pin: '123456' }, { query: { action: 'player-login' }, headers: headers() }))).out,
      ];
      for (const r of answers) {
        assert.equal(r.statusCode, 503);
        assert.equal(r.body.code, 'SESSION_UNAVAILABLE');
      }
      db.fail = {};
      assert.equal((await checkSession()).out.statusCode, 200, 'the session was not lost');
    });
  }
  test('a really ended session is still 401', async () => {
    db.rows('player_sessions')[0].revoked_at = new Date().toISOString();
    const { out } = await checkSession();
    assert.deepEqual([out.statusCode, out.body], [401, { code: 'SESSION_INVALID' }]);
  });
  test('the app signs out on 401 only', async () => {
    const { readSessionEndCode } = await import('../src/lib/playerSession.ts');
    const answer = (status: number, code: string) => new Response(JSON.stringify({ code }), { status });
    assert.equal(await readSessionEndCode(answer(503, 'SESSION_UNAVAILABLE')), null);
    assert.equal(await readSessionEndCode(answer(503, 'SESSION_INVALID')), null);
    assert.equal(await readSessionEndCode(answer(401, 'SESSION_INVALID')), 'SESSION_INVALID');
  });
});

// ---------------------------------------------------------------------------
describe('5) guessing the password outside login is locked like login', () => {
  const headers = { 'x-vercel-forwarded-for': '203.0.113.7' };
  const DEVICE = '11111111-1111-4111-8111-111111111111';
  const hash = bcrypt.hashSync('good-pass', 4);
  beforeEach(() => { db.rows('players').push({ id: 1, name: 'Ali', username: 'ali', password: hash }); });
  const send = async (body: Row) => (await quiet(() => call(register, body, { headers }))).out;
  const attempts: Record<string, (password: string) => Row> = {
    'change-password': (p) => ({ action: 'change-password', username: 'ali', currentPassword: p, newPassword: 'brand-new-1' }),
    'delete-account': (p) => ({ action: 'delete-account', username: 'ali', password: p }),
    'update-profile': (p) => ({ action: 'update-profile', currentUsername: 'ali', name: 'Ali Two', currentPassword: p }),
  };

  for (const [action, body] of Object.entries(attempts)) {
    test(`${action}: 5 wrong passwords, then 429 even with the right one, and nothing changed`, async () => {
      for (let i = 0; i < 5; i++) assert.ok([400, 401].includes((await send(body('wrong'))).statusCode), `attempt ${i + 1}`);
      for (const p of ['wrong', 'good-pass']) {
        const r = await send(body(p));
        assert.equal(r.statusCode, 429);
        assert.equal(r.body.error, 'محاولات كثيرة، حاول بعد 10 دقائق');
        assert.equal(r.headers['Retry-After'], String(r.body.retryAfterSeconds));
      }
      assert.deepEqual([db.rows('players')[0].password, db.rows('players')[0].name], [hash, 'Ali']);
    });
    test(`${action}: the right password goes through and clears earlier mistakes`, async () => {
      for (let i = 0; i < 4; i++) await send(body('wrong'));
      assert.equal((await send(body('good-pass'))).statusCode, 200);
      assert.equal(db.rows('login_attempts').filter((r) => r.scope === 'device').length, 0);
    });
  }
  test('guesses spread over login and the three actions share one counter', async () => {
    const bodies = [...Object.values(attempts).map((b) => b('wrong')), { action: 'login', username: 'ali', password: 'wrong' }];
    for (let i = 0; i < 5; i++) await send(bodies[i % bodies.length]);
    for (const b of bodies) assert.equal((await send(b)).statusCode, 429);
  });
  test('update-profile without a password is no guess: never counted or locked', async () => {
    for (let i = 0; i < 7; i++) {
      assert.equal((await send({ action: 'update-profile', currentUsername: 'ali', name: 'Ali' })).statusCode, 401);
    }
    assert.equal(db.rows('login_attempts').length, 0);
  });
  test('without the login_attempts table everything works as before', async () => {
    for (const op of ['select', 'upsert', 'delete']) db.fail[`login_attempts:${op}`] = { code: '42P01', message: 'missing' };
    for (let i = 0; i < 7; i++) assert.equal((await send(attempts['change-password']('wrong'))).statusCode, 400);
    assert.equal((await send(attempts['change-password']('good-pass'))).statusCode, 200);
  });
  test("someone else's guesses do not hold the owner's usual phone", async () => {
    await send({ action: 'login', username: 'ali', password: 'good-pass', loginDeviceId: DEVICE });
    for (let i = 0; i < 25; i++) {
      const loginDeviceId = `22222222-2222-4222-8222-2222222222${String(i).padStart(2, '0')}`;
      await send({ ...attempts['change-password']('wrong'), loginDeviceId });
    }
    assert.equal((await send({ ...attempts['change-password']('good-pass'), loginDeviceId: DEVICE })).statusCode, 200);
    assert.match(read('src/components/Settings/SettingsView.tsx'), /newPassword: newPassword\.trim\(\),\s*\.\.\.loginDeviceField\(\)/);
  });
});

// ---------------------------------------------------------------------------
describe('6) an admin password reset signs the player out everywhere', () => {
  let headers: Row;
  let token: string;
  beforeEach(async () => {
    const { signAdminToken } = await import('../api/_lib/jwt.ts');
    headers = { authorization: `Bearer ${signAdminToken({ adminId: 10, role: 'FOUNDER', tv: 0 }, '1h')}` };
    db.rows('admins').push({ id: 10, username: 'boss', name: 'Boss', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: 9, activated_at: '2026-01-01', revoked_at: null, token_version: 0, password: 'x' });
    for (const [id, username] of [[1, 'ali'], [2, 'sara']]) db.rows('players').push({ id, name: username, username, password: bcrypt.hashSync('old-pass', 4), isBlocked: false });
    token = (await call(register, { action: 'login', username: 'ali', password: 'old-pass' })).body.playerToken;
    await call(register, { action: 'login', username: 'sara', password: 'old-pass' });
  });
  const reset = () => quiet(() => call(admin, { id: 1, subAction: 'reset-password', newPassword: 'reset-pass' }, { query: { action: 'users' }, headers }));
  const check = () => call(register, { action: 'check-session' }, { headers: { authorization: `Bearer ${token}` } });

  test('the old session ends at once, another player keeps theirs, the new password signs in', async () => {
    assert.equal((await check()).statusCode, 200);
    const { out } = await reset();
    assert.deepEqual([out.statusCode, out.body.sessionsEnded], [200, true]);
    assert.equal((await check()).statusCode, 401);
    const byPlayer = (id: number) => db.rows('player_sessions').filter((s) => s.player_id === id && !s.revoked_at).length;
    assert.deepEqual([byPlayer(1), byPlayer(2)], [0, 1]);
    assert.equal((await call(register, { action: 'login', username: 'ali', password: 'old-pass' })).statusCode, 401);
    assert.equal((await call(register, { action: 'login', username: 'ali', password: 'reset-pass' })).statusCode, 200);
  });
  test('sessions could not be ended: the admin is told', async () => {
    db.fail['player_sessions:update'] = { code: '57014', message: 'timeout' };
    const { out } = await reset();
    assert.deepEqual([out.statusCode, out.body.sessionsEnded], [200, false]);
    assert.match(out.body.message, /أعد المحاولة/);
  });
});

// ---------------------------------------------------------------------------
describe('7) answers carry no stack and no device id', () => {
  test('the public player lookup and the login leave deviceId out', async () => {
    db.rows('players').push({ id: 1, name: 'Ali', username: 'ali', uniquePlayerId: 'MT-1', deviceId: 'device-secret', password: bcrypt.hashSync('good-pass', 4) });
    const answers = [
      await call(register, {}, { method: 'GET', query: { id: '1' } }),
      await call(register, { action: 'login', username: 'ali', password: 'good-pass' }),
    ];
    for (const r of answers) {
      assert.equal(r.statusCode, 200);
      assert.equal(r.body.player.username, 'ali');
      assert.ok(!JSON.stringify(r.body).includes('device'), JSON.stringify(r.body));
    }
  });
  test('a crash while creating a room answers without a stack', async () => {
    const from = db.from.bind(db);
    db.from = (t: string) => { if (t === 'rooms') throw new Error('boom'); return from(t); };
    db.rows('players').push({ id: 1, name: 'Ali', username: 'ali' });
    const { out } = await quiet(() => call(duel, { action: 'create', player1Name: 'Ali', name: 'x', questionCount: 5 }));
    assert.equal(out.statusCode, 500);
    assert.deepEqual(Object.keys(out.body).sort(), ['error', 'message']);
  });
  test('no API answer is built with error.stack (it may only go to the server log)', async () => {
    const { readdirSync } = await import('node:fs');
    const files = readdirSync(new URL('../api/', import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
    assert.ok(files.length > 10);
    for (const f of files) assert.doesNotMatch(read(`api/${f}`), /\.json\((?:[^()]|\([^()]*\))*\.stack/, f);
  });
});

// ---------------------------------------------------------------------------
describe('8a) joining a room never renames an account', () => {
  const now = () => new Date().toISOString();
  beforeEach(() => {
    db.rows('players').push({ id: 1, name: 'Host', username: 'host' }, { id: 2, name: 'Ali', username: 'ali', uniquePlayerId: 'MT-ALI' });
    db.rows('rooms').push({ id: 'r1', code: 'ABC123', status: 'WAITING', player1Id: 1, isPrivate: false, maxPlayers: 999, playersProgress: {}, challengeIds: [], createdAt: now(), updatedAt: now() });
  });
  for (const player2Id of [2, 'MT-ALI', 'ali']) {
    test(`named by ${player2Id} with another playerName: joins under the saved name`, async () => {
      const { out } = await quiet(() => call(duel, { action: 'join', code: 'ABC123', player2Id, playerName: 'Hacked' }));
      assert.equal(out.statusCode, 200);
      assert.deepEqual(db.rows('players').map((p) => p.name), ['Host', 'Ali']);
      const joined = db.rows('rooms')[0].playersProgress['2'];
      assert.equal(joined?.name, 'Ali');
      assert.ok(!JSON.stringify(out.body).includes('Hacked'));
    });
  }
});

// ---------------------------------------------------------------------------
describe('8b) only the owner changes a name or a username (token switch off)', () => {
  const MESSAGE = 'سجّل الدخول من جديد أو حدّث التطبيق لتغيير اسمك';
  const tokens: Record<string, string> = {};
  beforeEach(async () => {
    for (const [id, username] of [[1, 'ali'], [2, 'sara']] as const) {
      db.rows('players').push({ id, name: username, username, password: bcrypt.hashSync(`${username}-pass`, 4), isBlocked: false });
      tokens[username] = (await call(register, { action: 'login', username, password: `${username}-pass` })).body.playerToken;
    }
    (await import('../api/_lib/playerSession.ts')).__clearSessionCacheForTests();
  });
  const ali = () => db.rows('players').find((p) => p.id === 1)!;
  const change = async (more: Row = {}, token?: string) =>
    (await quiet(() => call(register, { action: 'update-profile', currentUsername: 'ali', currentName: 'ali', name: 'Ali New', username: 'ali_new', ...more },
      { headers: token ? { authorization: `Bearer ${token}` } : {} }))).out;
  const unchanged = () => assert.deepEqual([ali().name, ali().username], ['ali', 'ali']);

  test("the owner's token: name and username change, no password asked", async () => {
    assert.equal((await change({}, tokens.ali)).statusCode, 200);
    assert.deepEqual([ali().name, ali().username], ['Ali New', 'ali_new']);
  });
  test('the right password, without a token', async () => {
    assert.equal((await change({ currentPassword: 'ali-pass' })).statusCode, 200);
    assert.deepEqual([ali().name, ali().username], ['Ali New', 'ali_new']);
  });
  test('neither: refused with the message, for the name alone and the username alone too', async () => {
    for (const more of [{}, { username: undefined }, { name: undefined }]) {
      const r = await change(more);
      assert.deepEqual([r.statusCode, r.body], [401, { code: 'PROFILE_AUTH_REQUIRED', error: MESSAGE }]);
    }
    unchanged();
  });
  test('the refusal does not sign an old app out', async () => {
    const { readSessionEndCode, isTokenRequiredRefusal } = await import('../src/lib/playerSession.ts');
    const r = await change();
    const response = () => new Response(JSON.stringify(r.body), { status: r.statusCode });
    assert.equal(await readSessionEndCode(response()), null);
    assert.equal(await isTokenRequiredRefusal(response()), false);
  });
  test('wrong passwords: refused, then locked even with the right one', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await change({ currentPassword: 'nope' })).statusCode, 401);
    assert.equal((await change({ currentPassword: 'nope' })).statusCode, 429);
    assert.equal((await change({ currentPassword: 'ali-pass' })).statusCode, 429);
    unchanged();
  });
  test("another player's token: 403; an ended session: 401; a database failure: 503", async () => {
    const other = await change({}, tokens.sara);
    assert.deepEqual([other.statusCode, other.body.error], [403, MESSAGE]);
    db.fail['player_sessions:select'] = { code: '57014', message: 'timeout' };
    assert.equal((await change({}, tokens.ali)).statusCode, 503);
    db.fail = {};
    db.rows('player_sessions').find((s) => s.player_id === 1)!.revoked_at = new Date().toISOString();
    const ended = await change({}, tokens.ali);
    assert.deepEqual([ended.statusCode, ended.body.code], [401, 'SESSION_INVALID']);
    unchanged();
  });
  test('a wrong password is refused even with a valid token', async () => {
    assert.equal((await change({ currentPassword: 'nope' }, tokens.ali)).statusCode, 401);
    unchanged();
  });
});

// ---------------------------------------------------------------------------
describe('8c) reserved usernames and symbols are refused only as a new choice', () => {
  const RESERVED = ['alaa', 'علاء', 'founder', 'المؤسس', 'superadmin', 'admin', 'root', 'system'];
  const RESERVED_MESSAGE = 'اسم مستخدم غير متاح أو محجوز';
  const SYMBOLS_MESSAGE = 'يحتوي الإدخال على رموز غير مسموحة';
  const add = (id: number, username: string) =>
    db.rows('players').push({ id, name: `Player ${id}`, username, password: bcrypt.hashSync('own-pass', 4), isBlocked: false });
  const player = (id: number) => db.rows('players').find((p) => p.id === id)!;
  /** What the settings screen sends: the username always goes with the name. */
  const save = async (current: string, name: string, username: string) =>
    (await quiet(() => call(register, { action: 'update-profile', currentUsername: current, name, username, currentPassword: 'own-pass' }))).out;

  test('the owner of a reserved username changes the display name', async () => {
    for (const [i, username] of RESERVED.entries()) {
      add(i + 1, username);
      const r = await save(username, `New ${i}`, username);
      assert.deepEqual([r.statusCode, player(i + 1).name, player(i + 1).username], [200, `New ${i}`, username]);
      assert.equal(player(i + 1).usernameChangedAt, undefined, 'the 30 days do not start');
    }
  });
  test('an ordinary player choosing a reserved username, in any case or with @: refused, nothing changes', async () => {
    add(1, 'ali');
    for (const username of [...RESERVED, 'Alaa', 'ADMIN', '@root', ' @System ']) {
      const r = await save('ali', 'New', username);
      assert.deepEqual([r.statusCode, r.body.error], [400, RESERVED_MESSAGE], username);
    }
    assert.deepEqual([player(1).name, player(1).username], ['Player 1', 'ali']);
  });
  test('the same username in another case: for its owner only', async () => {
    add(1, 'alaa');
    add(2, 'ali');
    assert.equal((await save('ali', 'New', 'ALAA')).body.error, RESERVED_MESSAGE);
    assert.equal(player(2).username, 'ali');
    assert.equal((await save('alaa', 'Player 1', '@Alaa')).statusCode, 200);
    assert.equal(player(1).username, 'Alaa');
  });
  test('the owner of one reserved username cannot take another', async () => {
    add(1, 'alaa');
    assert.equal((await save('alaa', 'New', 'admin')).body.error, RESERVED_MESSAGE);
    assert.equal(player(1).username, 'alaa');
  });
  test('an old username with a space: its owner changes the display name; nobody chooses a new one', async () => {
    add(1, 'abu ali');
    add(2, 'sara');
    assert.equal((await save('abu ali', 'New', 'abu ali')).statusCode, 200);
    assert.deepEqual([player(1).name, player(1).username], ['New', 'abu ali']);
    assert.equal((await save('abu ali', 'New', 'abu omar')).body.error, SYMBOLS_MESSAGE);
    assert.equal((await save('sara', 'New', 'abu ali')).body.error, SYMBOLS_MESSAGE);
  });
  test('a new account still cannot take a reserved username', async () => {
    for (const username of [...RESERVED, 'Alaa']) {
      const r = await call(register, { action: 'register', name: 'Someone', username, password: 'long-pass-1' });
      assert.deepEqual([r.statusCode, r.body.error], [400, RESERVED_MESSAGE], username);
    }
    assert.equal(db.rows('players').length, 0);
  });
});

// ---------------------------------------------------------------------------
describe('9) a private room opens with the password or a real invite, never with isInvite', () => {
  const HOST = 1, GUEST = 2, OTHER = 3;
  const tokens: Record<number, string> = {};
  const room = (id = 'r1') => db.rows('rooms').find((r) => r.id === id)!;
  beforeEach(async () => {
    for (const [id, username] of [[HOST, 'host'], [GUEST, 'guest'], [OTHER, 'other']] as const) {
      db.rows('players').push({ id, name: username, username, uniquePlayerId: `MT-${id}`, password: bcrypt.hashSync('some-pass', 4), isBlocked: false });
      tokens[id] = (await call(register, { action: 'login', username, password: 'some-pass' })).body.playerToken;
    }
    const at = new Date().toISOString();
    for (const id of ['r1', 'r2']) {
      db.rows('rooms').push({ id, code: `C-${id}`, status: 'WAITING', player1Id: HOST, isPrivate: true, password: 'x7x7', maxPlayers: 999, playersProgress: { [HOST]: { name: 'host', status: 'joined' } }, challengeIds: [], createdAt: at, updatedAt: at });
    }
    (await import('../api/_lib/playerSession.ts')).__clearSessionCacheForTests();
  });
  const send = async (body: Row, as?: number) =>
    (await quiet(() => call(duel, body, { headers: as ? { authorization: `Bearer ${tokens[as]}` } : {} }))).out;
  const invite = (as: number | undefined, receiverId: unknown = GUEST, roomId = 'r1') => send({ action: 'send-invite', senderId: String(HOST), receiverId, roomId }, as);
  /** What the app sends when an invite is accepted (without the password unless given). */
  const accept = (as: number | undefined, more: Row = {}, player2Id = 'MT-2') =>
    send({ action: 'join', roomId: 'r1', id: 'r1', player2Id, playerName: 'guest', isInvite: true, invitedUserId: player2Id, ...more }, as);
  const inside = (id: number, r = 'r1') => String(id) in room(r).playersProgress;

  test('isInvite alone, no invite and no password: refused, with and without a token', async () => {
    for (const as of [undefined, GUEST]) assert.equal((await accept(as)).statusCode, 403);
    assert.ok(!inside(GUEST));
  });
  test('a wrong password with isInvite: refused', async () => {
    assert.equal((await accept(GUEST, { password: 'nope' })).statusCode, 403);
    assert.ok(!inside(GUEST));
  });
  test('the right password: enters, as the invites sent today (old apps too)', async () => {
    assert.equal((await invite(undefined)).statusCode, 200, 'an old host still sends the invite');
    assert.equal(room().playersProgress.__invited, undefined, 'but it is not recorded');
    assert.equal((await accept(undefined, { password: 'x7x7' })).statusCode, 200);
    assert.ok(inside(GUEST));
  });
  test('a real invite: enters without the password, and is never counted as a player', async () => {
    assert.equal((await invite(HOST)).statusCode, 200);
    const r = await accept(GUEST);
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body.participants.map((p: Row) => p.id).sort(), [HOST, GUEST]);
    assert.ok(inside(GUEST));
  });
  test('isInvite is not needed: the recorded invite is what counts', async () => {
    await invite(HOST);
    assert.equal((await accept(GUEST, { isInvite: undefined, invitedUserId: undefined })).statusCode, 200);
  });
  test('the invite is for that player only, proven by their own token', async () => {
    await invite(HOST);
    assert.equal((await accept(OTHER, {}, 'MT-3')).statusCode, 403, 'another player');
    assert.equal((await accept(OTHER)).statusCode, 403, 'another player using the guest id');
    assert.equal((await accept(undefined)).statusCode, 403, 'the guest id without a token');
    assert.ok(!inside(GUEST) && !inside(OTHER));
  });
  test('nobody invites themselves in the name of the host', async () => {
    for (const as of [undefined, GUEST]) {
      await invite(as);
      assert.equal(room().playersProgress.__invited, undefined);
      assert.equal((await accept(GUEST)).statusCode, 403);
    }
  });
  test('another room: the invite does not open it', async () => {
    await invite(HOST);
    assert.equal((await accept(GUEST, { roomId: 'r2', id: 'r2' })).statusCode, 403);
    assert.ok(!inside(GUEST, 'r2'));
  });
  test('an expired invite (10 minutes), or a time in the future: refused; the password still works', async () => {
    const { INVITE_TTL_MS } = await import('../api/1v1.ts');
    for (const at of [Date.now() - INVITE_TTL_MS, Date.now() + 60_000, 'x']) {
      room().playersProgress.__invited = { [GUEST]: at };
      assert.equal((await accept(GUEST)).statusCode, 403);
    }
    assert.equal((await accept(GUEST, { password: 'x7x7' })).statusCode, 200);
  });
  test('kicked: the old invite and the password no longer work; only a new invite from the host does', async () => {
    await invite(HOST);
    await accept(GUEST);
    assert.equal((await send({ action: 'kick', roomId: 'r1', hostId: String(HOST), targetPlayerId: GUEST }, HOST)).statusCode, 200);
    assert.deepEqual(room().playersProgress.__invited, {});
    for (const more of [{}, { password: 'x7x7' }]) assert.equal((await accept(GUEST, more)).statusCode, 403);
    await invite(GUEST);
    await invite(undefined);
    assert.equal((await accept(GUEST, { password: 'x7x7' })).statusCode, 403, 'no self-pardon in the name of the host');
    await invite(HOST);
    assert.equal((await accept(GUEST)).statusCode, 200);
  });
  test('the card of the chat (viaInvite): a friend needs the recorded invite too; without it the rules are as before', async () => {
    db.rows('friendships').push({ id: 1, user_id: HOST, friend_id: GUEST, status: 'ACCEPTED' });
    const card = (as: number | undefined) => accept(as, { viaInvite: true });
    assert.equal((await card(GUEST)).statusCode, 403);
    await invite(undefined);
    assert.equal((await card(GUEST)).statusCode, 403, 'an invite without the token of the host is not recorded');
    await invite(HOST);
    assert.equal((await card(undefined)).statusCode, 403, 'the guest id without a token');
    assert.equal((await card(GUEST)).statusCode, 200);
    room().playersProgress.__invited = {};
    assert.equal((await card(GUEST)).statusCode, 200, 'in the room already: comes back');
    delete room().playersProgress[GUEST];
    assert.equal((await accept(GUEST)).statusCode, 200, 'a friend, not from the card: unchanged');
  });
  test('viaInvite opens nothing by itself, and a public room does not ask for it', async () => {
    assert.equal((await accept(GUEST, { viaInvite: true })).statusCode, 403);
    room().isPrivate = false;
    assert.equal((await accept(GUEST, { viaInvite: true })).statusCode, 200);
  });
  test('a public room is unchanged: no invite and no password needed', async () => {
    room().isPrivate = false;
    assert.equal((await send({ action: 'join', roomId: 'r1', player2Id: 'MT-2', playerName: 'guest' })).statusCode, 200);
  });
});

// ---------------------------------------------------------------------------
describe('SQL 30: MAINTAIN only', () => {
  const code = (f: string) => read(`supabase/hotfix/${f}`).replace(/--.*$/gm, '');
  test('one transaction, one privilege, only the browser roles; no table data is touched', () => {
    for (const f of ['30-revoke-maintain.sql', '30-rollback.sql']) {
      const sql = code(f);
      assert.equal(sql.match(/^BEGIN;$/gm)?.length, 1, f);
      assert.equal(sql.match(/^COMMIT;$/gm)?.length, 1, f);
      assert.equal(sql.match(/\$do\$/g)?.length, 2, f);
      assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE|UPDATE|service_role)\b/, f);
      for (const m of sql.matchAll(/ALTER DEFAULT PRIVILEGES/g)) assert.match(sql.slice(m.index), /^ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public/, f);
    }
    assert.deepEqual([...code('30-revoke-maintain.sql').matchAll(/REVOKE (\w+) ON TABLE\b/g)].map((m) => m[1]), ['MAINTAIN']);
    assert.deepEqual([...code('30-rollback.sql').matchAll(/GRANT (\w+) ON TABLE /g)].map((m) => m[1]), ['MAINTAIN']);
  });
});
