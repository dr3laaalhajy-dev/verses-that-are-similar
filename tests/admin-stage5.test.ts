/**
 * Admin stage 5: every admin command checks the admins table, not the signature alone.
 *  - api/_lib/adminAuth.ts (revoked, deleted, token_version, tokens without tv, read errors)
 *  - applied on admin, challenges, notifications, who-am-i, settings, version control, send
 *  - founder by role only; the old login token lasts 12 hours
 *  - src/lib/adminSessionGuard.ts (401 with the admin token ends the admin session once)
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage5.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Row = Record<string, any>;

/** A tiny admins table; every other table is empty. fail = 'error' | 'throw' breaks admins reads. */
class FakeDb {
  admins: Row[] = [];
  fail: null | 'error' | 'throw' = null;
  from(table: string) { return new Query(this, table); }
}
class Query {
  private filters: ((r: Row) => boolean)[] = [];
  constructor(private db: FakeDb, private table: string) {
    // Any other chain method (order, gt, limit, update, ...) is accepted and ignored.
    return new Proxy(this, {
      get(target: any, prop) {
        if (prop in target) return target[prop];
        return () => target;
      },
    });
  }
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  private run(): { data: Row[] | null; error: any } {
    if (this.table === 'admins') {
      if (this.db.fail === 'throw') throw new Error('network');
      if (this.db.fail === 'error') return { data: null, error: { code: 'PGRST000' } };
      return { data: this.db.admins.filter((r) => this.filters.every((f) => f(r))).map((r) => ({ ...r })), error: null };
    }
    return { data: [], error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve().then(() => this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}) }) };

let jwtLib: typeof import('../api/_lib/jwt.ts');
let auth: typeof import('../api/_lib/adminAuth.ts');
let guard: typeof import('../src/lib/adminSessionGuard.ts');
let admin: any, challenges: any, notifications: any, whoAmI: any, settings: any, send: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  jwtLib = await import('../api/_lib/jwt.ts');
  auth = await import('../api/_lib/adminAuth.ts');
  guard = await import('../src/lib/adminSessionGuard.ts');
  admin = (await import('../api/admin.ts')).default;
  challenges = (await import('../api/challenges.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
  whoAmI = (await import('../api/who-am-i.ts')).default;
  settings = (await import('../api/settings.ts')).default;
  send = (await import('../api/_lib/sendNotification.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.admins.push(
    { id: 1, username: 'founder', name: 'F', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: false, player_id: 53, revoked_at: null, token_version: 2 },
    { id: 2, username: 'player-70', name: 'C', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 70, revoked_at: null, token_version: 3 },
    { id: 3, username: 'omar', name: 'O', role: 'ADMIN', isSuperAdmin: false, canManageUsers: true, player_id: null, revoked_at: null, token_version: 0 },
    { id: 4, username: 'player-80', name: 'R', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: false, player_id: 80, revoked_at: '2026-12-12T00:00:00Z', token_version: 1 },
  );
});

const tok = (claims: Row) => jwtLib.signAdminToken(claims, '1h');
function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Row,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}
async function call(handler: any, method: string, query: Row, token: string | null, body: Row = {}) {
  const res = mockRes();
  const headers: Row = { 'x-vercel-forwarded-for': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  await handler({ method, query, body, headers } as any, res);
  return res;
}

/** Every route that takes an admin token, with a request that needs it. */
const ROUTES: Array<[string, (t: string | null) => Promise<any>]> = [
  ['admin me', (t) => call(admin, 'GET', { action: 'me' }, t)],
  ['admin users', (t) => call(admin, 'GET', { action: 'users' }, t)],
  ['admin linked-admins (founder)', (t) => call(admin, 'GET', { action: 'linked-admins' }, t)],
  ['challenges POST', (t) => call(challenges, 'POST', {}, t, { keyword: 'k', verses: [] })],
  ['challenges PUT', (t) => call(challenges, 'PUT', { id: '1' }, t, { keyword: 'k' })],
  ['notifications delete', (t) => call(notifications, 'DELETE', { action: 'delete', id: 'n-1' }, t)],
  ['who-am-i add-category', (t) => call(whoAmI, 'POST', {}, t, { action: 'add-category', name: 'x' })],
  ['settings POST', (t) => call(settings, 'POST', {}, t, { hideAudioChallenge: true })],
  ['version-control POST', (t) => call(settings, 'POST', { target: 'version-control' }, t, { latestVersionCode: 2 })],
  ['send notification', (t) => call(send, 'POST', {}, t, { title: 't', body: 'b' })],
];

async function allRefused(token: string, label: string) {
  for (const [name, run] of ROUTES) {
    const r = await run(token);
    assert.equal(r.statusCode, 401, `${label}: ${name}`);
  }
}

describe('refused on every route', () => {
  test('a revoked admin (with the right tv)', async () => {
    await allRefused(tok({ adminId: 4, role: 'CO_FOUNDER', tv: 1 }), 'revoked');
  });
  test('an older token_version (after change-pin or reactivate)', async () => {
    await allRefused(tok({ adminId: 2, role: 'CO_FOUNDER', tv: 2 }), 'stale tv');
    await allRefused(tok({ adminId: 1, role: 'FOUNDER', tv: 1 }), 'stale founder tv');
  });
  test('a linked admin\'s token without tv', async () => {
    await allRefused(tok({ adminId: 1, role: 'FOUNDER', username: 'founder' }), 'linked, no tv');
  });
  test('a deleted admin row', async () => {
    await allRefused(tok({ adminId: 99, role: 'FOUNDER' }), 'deleted');
  });
  test('a database read error, or a thrown read: refused (fail closed)', async () => {
    const good = tok({ adminId: 1, role: 'FOUNDER', tv: 2 });
    db.fail = 'error';
    await allRefused(good, 'db error');
    db.fail = 'throw';
    await allRefused(good, 'db throw');
  });
  test('a bad signature, no token', async () => {
    await allRefused('a.b.c', 'bad');
    for (const [name, run] of ROUTES) assert.equal((await run(null)).statusCode, 401, name);
  });
  test('send notification: no more acceptance from the token alone (FOUNDER or "alaa" claims)', async () => {
    for (const claims of [{ adminId: 99, role: 'FOUNDER' }, { adminId: 99, username: 'alaa' }, { adminId: 99, username: 'علاء' }]) {
      assert.equal((await call(send, 'POST', {}, tok(claims), { title: 't', body: 'b' })).statusCode, 401);
    }
  });
});

describe('accepted', () => {
  test('a linked admin with the current tv: role and permissions from the row', async () => {
    const r = await call(admin, 'GET', { action: 'me' }, tok({ adminId: 1, role: 'FOUNDER', tv: 2 }));
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.role, 'FOUNDER');
    assert.equal(r.body.canManageUsers, true);
  });
  test('an old token without tv for an admin not linked to a player', async () => {
    const r = await call(admin, 'GET', { action: 'me' }, tok({ adminId: 3, role: 'FOUNDER', username: 'omar' }));
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.role, 'ADMIN', 'role from the row, not the token');
    assert.equal(r.body.canManageUsers, false, 'an ADMIN never manages users');
  });
});

describe('a co-founder never gets founder powers', () => {
  const coFounderClaimingFounder = () => tok({ adminId: 2, role: 'FOUNDER', tv: 3 });
  test('me says CO_FOUNDER', async () => {
    const r = await call(admin, 'GET', { action: 'me' }, coFounderClaimingFounder());
    assert.equal(r.body.role, 'CO_FOUNDER');
  });
  test('founder-only actions and settings: 403', async () => {
    for (const [method, action] of [['GET', 'linked-admins'], ['POST', 'grant-admin'], ['POST', 'revoke-admin'], ['POST', 'reactivate-admin'], ['POST', 'set-admin-permissions']]) {
      assert.equal((await call(admin, method, { action }, coFounderClaimingFounder(), { adminId: 3 })).statusCode, 403, action);
    }
    assert.equal((await call(settings, 'POST', {}, coFounderClaimingFounder(), { hideAudioChallenge: true })).statusCode, 403);
  });
});

describe('adminAuth: the decision', () => {
  const row = (over: Row = {}) => ({ id: 7, username: 'u', name: 'n', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 70, revoked_at: null, token_version: 4, ...over });
  test('reasons', () => {
    assert.deepEqual(auth.judgeAdminRow({ tv: 4 }, null), { ok: false, reason: 'not-found' });
    assert.deepEqual(auth.judgeAdminRow({ tv: 4 }, row({ revoked_at: 'x' })), { ok: false, reason: 'revoked' });
    assert.deepEqual(auth.judgeAdminRow({ tv: 3 }, row()), { ok: false, reason: 'stale' });
    assert.deepEqual(auth.judgeAdminRow({}, row()), { ok: false, reason: 'stale' });
    assert.equal(auth.judgeAdminRow({}, row({ player_id: null })).ok, true);
    assert.equal(auth.judgeAdminRow({ tv: 0 }, row({ player_id: null, token_version: null })).ok, true);
  });
  test('canManageUsers: FOUNDER always, CO_FOUNDER from the row, ADMIN never', () => {
    const cm = (r: Row) => { const a = auth.judgeAdminRow({ tv: 4 }, row(r)); return a.ok ? a.admin.canManageUsers : null; };
    assert.equal(cm({ role: 'FOUNDER', canManageUsers: false }), true);
    assert.equal(cm({ role: 'CO_FOUNDER', canManageUsers: true }), true);
    assert.equal(cm({ role: 'CO_FOUNDER', canManageUsers: false }), false);
    assert.equal(cm({ role: 'ADMIN', canManageUsers: true }), false);
  });
  test('read errors: unavailable', async () => {
    db.fail = 'error';
    assert.deepEqual(await auth.authenticateAdminToken(tok({ adminId: 1, tv: 2 })), { ok: false, reason: 'unavailable' });
    db.fail = 'throw';
    assert.deepEqual(await auth.authenticateAdminToken(tok({ adminId: 1, tv: 2 })), { ok: false, reason: 'unavailable' });
  });
});

describe('the dashboard: admin session guard', () => {
  test('only 401 to a request carrying the current admin token', () => {
    assert.equal(guard.endsAdminSession(401, 'Bearer A', 'A'), true);
    assert.equal(guard.endsAdminSession(401, 'Bearer P', 'A'), false, 'a player request');
    assert.equal(guard.endsAdminSession(403, 'Bearer A', 'A'), false);
    assert.equal(guard.endsAdminSession(401, 'Bearer A', null), false);
    assert.equal(guard.authorizationOf('/api/x', { headers: { Authorization: 'Bearer A' } }), 'Bearer A');
    assert.equal(guard.authorizationOf('/api/x'), null);
  });
  test('ends once, no extra request, the answer still reaches the caller', async () => {
    const g = globalThis as any;
    const hadWindow = 'window' in g;
    const prevWindow = g.window;
    let sent = 0;
    g.window = { fetch: async () => { sent++; return new Response('{}', { status: 401 }); } };
    let token: string | null = 'A';
    let ended = 0;
    const remove = guard.installAdminSessionGuard(() => token, () => { ended++; });
    try {
      const r1 = await g.window.fetch('/api/admin?action=me', { headers: { Authorization: 'Bearer A' } });
      await g.window.fetch('/api/challenges', { method: 'POST', headers: { Authorization: 'Bearer A' } });
      await g.window.fetch('/api/admin?action=status', { headers: { Authorization: 'Bearer P' } });
      assert.equal(r1.status, 401);
      assert.equal(ended, 1);
      assert.equal(sent, 3, 'no retry');
      token = 'B';
      await g.window.fetch('/api/admin?action=me', { headers: { Authorization: 'Bearer B' } });
      assert.equal(ended, 2, 'a new session can end again');
    } finally {
      remove();
      if (hadWindow) g.window = prevWindow; else delete g.window;
    }
  });
  test('AppContext: clears the session, opens the settings, short message; no logout to home on 401', () => {
    const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
    assert.match(ctx, /adminSessionEndedRef\.current = \(\) => \{\s*clearAdminSession\(\);\s*setView\('settings'\);\s*toast\.error\(ADMIN_SESSION_ENDED_MESSAGE\);/);
    assert.match(ctx, /installAdminSessionGuard\(\(\) => localStorage\.getItem\('quran_admin_token'\)/);
    assert.equal(guard.ADMIN_SESSION_ENDED_MESSAGE, 'انتهت جلسة الإدارة، ادخل من جديد');
  });
});

describe('source rules', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
  const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((f) => {
    const rel = `${dir}/${f}`;
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : rel.endsWith('.ts') ? [rel] : [];
  });
  test('verifyAdminToken is used only by the central check', () => {
    const users = walk('api').filter((f) => /verifyAdminToken/.test(read(f)));
    assert.deepEqual(users.sort(), ['api/_lib/adminAuth.ts', 'api/_lib/jwt.ts']);
  });
  test('no founder by name or id', () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.doesNotMatch(dash, /currentAdminId === 5/);
    assert.match(dash, /const isCurrentUserFounder = adminRole === 'FOUNDER';/);
    assert.match(dash, /const isFounderAlaa = isCurrentUserFounder;/);
    const sendSrc = read('api/_lib/sendNotification.ts');
    assert.doesNotMatch(sendSrc, /'alaa'|علاء|falling back to token claims/);
  });
  test('the dashboard asks "me" once per token (no effect restart on each render)', () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    const fn = dash.slice(dash.indexOf('const checkMyPermissions = useCallback('), dash.indexOf('const checkMyPermissions = useCallback(') + 1400);
    assert.match(fn, /\}, \[token\]\);/);
    assert.match(dash, /onPermissionsUpdatedRef\.current\?\.\(serverCanManage\)/);
  });
  test('the old login token lasts 12 hours', () => {
    assert.match(read('api/admin.ts'), /export const ADMIN_LOGIN_TOKEN_TTL = '12h';/);
  });
  test('no emoji in the new files', () => {
    for (const f of ['api/_lib/adminAuth.ts', 'src/lib/adminSessionGuard.ts', 'tests/admin-stage5.test.ts']) {
      assert.doesNotMatch(read(f), /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u, f);
    }
  });
});
