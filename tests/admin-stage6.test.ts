/**
 * Admin stage 6: the old admin system is gone.
 *  - api/admin.ts: no username/password login, no invite-code registration or codes, no direct
 *    add/delete, no old password change or permission toggle. Unknown actions answer 404.
 *  - the old AdminLogin screen is gone; /admin without a usable admin token shows no login screen.
 *  - SQL 12 files (written, not run).
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage6.test.ts
 */
import { test, describe, mock, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Row = Record<string, any>;
const root = fileURLToPath(new URL('..', import.meta.url));
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

/** admins only: one linked founder; every other table empty. */
const admins: Row[] = [
  { id: 1, username: 'founder', name: 'F', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: false, player_id: 53, revoked_at: null, token_version: 0 },
];
class Query {
  private filters: ((r: Row) => boolean)[] = [];
  constructor(private table: string) {
    return new Proxy(this, { get(t: any, p) { return p in t ? t[p] : () => t; } });
  }
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  private rows() { return this.table === 'admins' ? admins.filter((r) => this.filters.every((f) => f(r))) : []; }
  async maybeSingle() { return { data: this.rows()[0] ?? null, error: null }; }
  async single() { return { data: this.rows()[0] ?? null, error: null }; }
  then(res: any, rej: any) { return Promise.resolve({ data: this.rows(), error: null }).then(res, rej); }
}
const db = { from: (t: string) => new Query(t) };

let admin: any;
let jwtLib: typeof import('../api/_lib/jwt.ts');
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  jwtLib = await import('../api/_lib/jwt.ts');
  admin = (await import('../api/admin.ts')).default;
});

async function call(method: string, action: string, token: string | null = null, body: Row = {}, query: Row = {}) {
  const res: any = {
    statusCode: 200, body: undefined,
    setHeader() {}, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, end() { return this; },
  };
  await admin({ method, query: { action, ...query }, body, headers: { 'x-vercel-forwarded-for': '203.0.113.5', ...(token ? { authorization: `Bearer ${token}` } : {}) } } as any, res);
  return res;
}
const founder = () => jwtLib.signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');

describe('old server routes: gone (404), with or without an admin token', () => {
  const OLD: Array<[string, string, Row?, Row?]> = [
    ['POST', 'login', { username: 'founder', password: 'x' }],
    ['POST', 'register', { username: 'new', password: 'x', code: 'ABCD' }],
    ['GET', 'invite'], ['POST', 'invite'], ['DELETE', 'invite', {}, { id: '1' }],
    ['GET', 'manage'], ['POST', 'manage', { username: 'x', password: 'longpassword' }], ['DELETE', 'manage', {}, { id: '2' }], ['PATCH', 'manage', { id: 2, newPassword: 'longpassword' }],
    ['POST', 'change-password', { id: 1, newPassword: 'longpassword' }],
    ['POST', 'toggle-user-permission', { adminId: 2, canManageUsers: true }],
    ['GET', 'something-else'], ['GET', ''],
  ];
  test('404 for each', async () => {
    for (const token of [null, founder()]) {
      for (const [method, action, body, query] of OLD) {
        const r = await call(method, action, token, { action, ...(body || {}) }, query || {});
        assert.equal(r.statusCode, 404, `${method} ${action} ${token ? 'with token' : 'no token'}`);
        assert.equal(r.body?.token, undefined);
      }
    }
  });
  test('kept routes still answer: me with the token, 405 for a wrong method, 401 without a token', async () => {
    assert.equal((await call('GET', 'me', founder())).statusCode, 200);
    assert.equal((await call('POST', 'status')).statusCode, 405);
    assert.equal((await call('GET', 'player-login')).statusCode, 405);
    assert.equal((await call('GET', 'activate')).statusCode, 405);
    assert.equal((await call('POST', 'linked-admins', founder())).statusCode, 405);
    assert.equal((await call('GET', 'users')).statusCode, 401);
  });
  test('the action list is exactly the new system', async () => {
    const { ADMIN_ACTIONS } = await import('../api/admin.ts');
    assert.deepEqual([...ADMIN_ACTIONS].sort(), [
      'activate', 'activity-log', 'change-pin', 'grant-admin', 'groups', 'linked-admins', 'me', 'pause-admin', 'player-login',
      'question-reports', 'ratings', 'reactivate-admin', 'reports', 'revoke-admin', 'set-admin-permissions', 'stats',
      'stats-details', 'stats-room', 'stats-rooms', 'status', 'support', 'testers', 'users',
    ]);
  });
  test('no code left for them', () => {
    const src = read('api/admin.ts');
    for (const name of ['handleLogin', 'handleRegister', 'handleInvite', 'handleManage', 'handleChangePassword', 'handleToggleUserPermission', 'admin_codes', 'ADMIN_LOGIN_TOKEN_TTL', 'RESERVED_USERNAMES', 'findAdminByUsername']) {
      assert.ok(!src.includes(name), name);
    }
  });
});

describe('the app: no old admin login', () => {
  test('the AdminLogin screen file is gone, and nothing imports it', () => {
    assert.equal(existsSync(join(root, 'src/components/Admin/AdminLogin.tsx')), false);
    for (const f of ['src/App.tsx', 'src/contexts/AppContext.tsx', 'src/routes/AppRouter.tsx']) assert.doesNotMatch(read(f), /\bAdminLogin\b/, f);
  });
  test('/admin without a usable admin token: nothing shown, back to settings (or home)', () => {
    const app = read('src/App.tsx');
    assert.match(app, /const adminAllowed = app\.view === 'admin' && canUseSavedAdminToken\(app\.adminToken, app\.playerId\);/);
    assert.match(app, /if \(!adminAllowed\) return null;/);
    assert.match(app, /app\.setView\(app\.playerId \? 'settings' : 'home'\);/);
    assert.match(app, /if \(app\.adminToken \|\| localStorage\.getItem\('quran_admin_token'\)\) app\.clearAdminSession\(\);/);
  });
  test('the dashboard: no old admin list, password change, delete or toggle; admins tab for founder or delegated co-founder', () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.doesNotMatch(dash, /action=manage|change-password|toggle-user-permission|changingPasswordAdmin|isDeletingAdmin|fetchAdmins|interface Admin \{/);
    assert.match(dash, /const canSeeAdminsTab = isCurrentUserFounder \|\| \(isCurrentUserCoFounder && !!activeCanAddAdmins\);/);
  });
  test('no old admin wording anywhere in the app', () => {
    for (const f of ['src/App.tsx', 'src/components/Admin/AdminDashboard.tsx', 'src/components/auth/WelcomeGate.tsx', 'src/contexts/AppContext.tsx']) {
      const src = read(f);
      for (const w of ['كود المؤسس', 'إنشاء حساب أدمن', 'دخول الإدارة', 'showAdminLogin']) assert.ok(!src.includes(w), `${f}: ${w}`);
    }
  });
});

describe('SQL 12 (written, not run)', () => {
  test('retire old admins: unlinked and not FOUNDER only, with SELECT before and after', () => {
    const sql = read('supabase/hotfix/12-retire-old-admins.sql');
    assert.match(sql, /WHERE player_id IS NULL\s+AND role IS DISTINCT FROM 'FOUNDER';/);
    for (const set of [/revoked_at\s+= now\(\)/, /token_version\s+= COALESCE\(token_version, 0\) \+ 1/, /password\s+= NULL/, /activation_code_hash\s+= NULL/, /activation_expires_at = NULL/]) assert.match(sql, set);
    assert.equal((sql.match(/^SELECT /gm) || []).length, 2);
    assert.match(sql, /Omar و MO/);
    assert.doesNotMatch(sql, /DELETE FROM/i);
  });
  test('drop admin_codes: IF EXISTS, with the warning', () => {
    const sql = read('supabase/hotfix/12-drop-admin-codes.sql');
    assert.match(sql, /DROP TABLE IF EXISTS public\.admin_codes;/);
    assert.match(sql, /بعد النشر الناجح للمرحلة 6/);
  });
});

test('no emoji in the changed files', () => {
  for (const f of ['api/admin.ts', 'src/App.tsx', 'src/components/Admin/AdminDashboard.tsx', 'tests/admin-stage6.test.ts', 'supabase/hotfix/12-retire-old-admins.sql', 'supabase/hotfix/12-drop-admin-codes.sql']) {
    assert.doesNotMatch(read(f), /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u, f);
  }
});
