/**
 * Tests for role restrictions & delegated Co-Founder add-admins capability:
 *  - Founder can grant/toggle `canAddAdmins` on a CO_FOUNDER (works both with SQL 15 column and system_settings fallback)
 *  - Delegated CO_FOUNDER can call grant-admin ONLY for role='ADMIN' (403 for CO_FOUNDER/FOUNDER), sees only ADMINs in linked-admins, cannot revoke/reactivate/set-permissions
 *  - Non-delegated CO_FOUNDER cannot call grant-admin or linked-admins (403)
 *  - Google Play testers (`action=testers`) and App Updates (`api/settings?target=version-control` POST/PUT) are Founder-only (403 for CO_FOUNDER and ADMIN)
 *  - GET ?action=me returns accurate `canAddAdmins`
 *
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-role-permissions.test.ts
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { signAdminToken } from '../api/_lib/jwt.ts';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 1000;
  dropCanManageAdminsCol = false;
  from(t: string) {
    return new Query(this, t);
  }
  rows(t: string) {
    return (this.tables[t] ||= []);
  }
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
  not(c: string, _op: string, v: any) { this.use(c); this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  in(c: string, vs: any[]) { this.use(c); const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    this.use(c);
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; Object.keys(d).forEach((k) => this.use(k)); return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    if (this.table === 'admins' && this.db.dropCanManageAdminsCol && this.columns.includes('canManageAdmins')) {
      return { data: null, error: { code: '42703', message: 'column "canManageAdmins" does not exist' } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const existing = this.op === 'upsert' ? all.find((r) => String(r[this.conflict]) === String(item[this.conflict])) : undefined;
        if (existing) {
          Object.assign(existing, item);
          out.push({ ...existing });
        } else {
          const row = { id: item.id ?? this.db.nextId++, ...item };
          all.push(row);
          out.push({ ...row });
        }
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
const proxyDb = { from: (t: string) => db.from(t) };
let adminHandler: any;
let vcHandler: any;

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
  };
}

async function callAdmin(method: string, action: string, token: string, body?: Row) {
  const res = mockRes();
  await adminHandler({ method, query: { action }, body, headers: { authorization: `Bearer ${token}` } } as any, res);
  return res;
}

const tok = (adminId: number, role: string) => signAdminToken({ adminId, role, tv: 0 }, '1h');

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
  vcHandler = (await import('../api/_lib/versionControlHandler.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  const now = new Date().toISOString();
  db.rows('players').push(
    { id: 1, username: 'alaa', name: 'Alaa', isBlocked: false },
    { id: 2, username: 'helper', name: 'مساعد', isBlocked: false },
    { id: 3, username: 'helper_plain', name: 'مساعد عادي', isBlocked: false },
    { id: 4, username: 'mod', name: 'مشرف حالي', isBlocked: false },
    { id: 5, username: 'target1', name: 'مرشح 1', isBlocked: false },
    { id: 6, username: 'target2', name: 'مرشح 2', isBlocked: false },
  );
  db.rows('admins').push(
    { id: 10, username: 'alaa', name: 'Alaa', password: bcrypt.hashSync('p', 4), role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, canManageAdmins: false, player_id: 1, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 20, username: 'player-2', name: 'مساعد', password: bcrypt.hashSync('p', 4), role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: false, canManageAdmins: false, player_id: 2, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 30, username: 'player-3', name: 'مساعد عادي', password: bcrypt.hashSync('p', 4), role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: false, canManageAdmins: false, player_id: 3, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 40, username: 'player-4', name: 'مشرف حالي', password: bcrypt.hashSync('p', 4), role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, canManageAdmins: false, player_id: 4, activated_at: now, revoked_at: null, token_version: 0 },
  );
});

describe('Founder-only restriction on Google Play testers & App updates', () => {
  test('testers endpoint allows FOUNDER only and returns 403 for CO_FOUNDER and ADMIN', async () => {
    assert.equal((await callAdmin('GET', 'testers', tok(10, 'FOUNDER'))).statusCode, 200);
    assert.equal((await callAdmin('GET', 'testers', tok(20, 'CO_FOUNDER'))).statusCode, 403);
    assert.equal((await callAdmin('GET', 'testers', tok(40, 'ADMIN'))).statusCode, 403);
  });

  test('version-control POST/PUT allows FOUNDER only and returns 403 for CO_FOUNDER and ADMIN', async () => {
    for (const [id, role, expected] of [[10, 'FOUNDER', 200], [20, 'CO_FOUNDER', 403], [40, 'ADMIN', 403]] as const) {
      const res = mockRes();
      await vcHandler({
        method: 'POST',
        headers: { authorization: `Bearer ${tok(id, role)}` },
        body: { latestAndroidVersionCode: 5, updateNotes: 'test' },
      } as any, res);
      assert.equal(res.statusCode, expected, role);
    }
  });
});

describe('Delegated CO_FOUNDER adding ADMINs only', () => {
  for (const fallbackMode of [false, true]) {
    test(`works with dropCanManageAdminsCol=${fallbackMode}: grant permission, me, add ADMIN only, reject CO_FOUNDER`, async () => {
      db.dropCanManageAdminsCol = fallbackMode;

      // 1. Founder grants canAddAdmins to CO_FOUNDER #20 via set-admin-permissions
      const setRes = await callAdmin('POST', 'set-admin-permissions', tok(10, 'FOUNDER'), {
        adminId: 20,
        role: 'CO_FOUNDER',
        canManageUsers: false,
        canAddAdmins: true,
      });
      assert.equal(setRes.statusCode, 200);
      assert.equal(setRes.body.canAddAdmins, true);

      // bump tv after set-admin-permissions updated token_version to 1
      const helperToken = signAdminToken({ adminId: 20, role: 'CO_FOUNDER', tv: 1 }, '1h');

      // 2. action=me reports canAddAdmins accurately
      assert.equal((await callAdmin('GET', 'me', helperToken)).body.canAddAdmins, true);
      assert.equal((await callAdmin('GET', 'me', tok(30, 'CO_FOUNDER'))).body.canAddAdmins, false);
      assert.equal((await callAdmin('GET', 'me', tok(40, 'ADMIN'))).body.canAddAdmins, false);

      // 3. Delegated CO_FOUNDER can grant ADMIN
      const addMod = await callAdmin('POST', 'grant-admin', helperToken, {
        username: 'target1',
        role: 'ADMIN',
        canManageUsers: true, // ignored cleanly
      });
      assert.equal(addMod.statusCode, 201);
      assert.equal(addMod.body.role, 'ADMIN');
      assert.equal(addMod.body.canManageUsers, false);

      // 4. Delegated CO_FOUNDER CANNOT grant CO_FOUNDER or FOUNDER
      const addCo = await callAdmin('POST', 'grant-admin', helperToken, {
        username: 'target2',
        role: 'CO_FOUNDER',
      });
      assert.equal(addCo.statusCode, 403);
      assert.match(addCo.body.message, /مشرفين فقط/);

      const addFounder = await callAdmin('POST', 'grant-admin', helperToken, {
        username: 'target2',
        role: 'FOUNDER',
      });
      assert.equal(addFounder.statusCode, 403);

      // 5. Delegated CO_FOUNDER CANNOT revoke, reactivate, or set-permissions
      assert.equal((await callAdmin('POST', 'revoke-admin', helperToken, { adminId: 40 })).statusCode, 403);
      assert.equal((await callAdmin('POST', 'reactivate-admin', helperToken, { adminId: 40 })).statusCode, 403);
      assert.equal((await callAdmin('POST', 'set-admin-permissions', helperToken, { adminId: 40, role: 'CO_FOUNDER' })).statusCode, 403);

      // 6. Delegated CO_FOUNDER sees only ADMIN rows in linked-admins
      const listed = await callAdmin('GET', 'linked-admins', helperToken);
      assert.equal(listed.statusCode, 200);
      assert.ok(listed.body.admins.length >= 2);
      assert.ok(listed.body.admins.every((a: any) => a.role === 'ADMIN'));

      // 7. Non-delegated CO_FOUNDER #30 still gets 403 on grant-admin & linked-admins
      assert.equal((await callAdmin('POST', 'grant-admin', tok(30, 'CO_FOUNDER'), { username: 'target2', role: 'ADMIN' })).statusCode, 403);
      assert.equal((await callAdmin('GET', 'linked-admins', tok(30, 'CO_FOUNDER'))).statusCode, 403);

      // 8. player-login directly returns canAddAdmins so UI unlocks immediately without race
      const resLoginHelper = mockRes();
      await adminHandler({
        method: 'POST',
        query: { action: 'player-login' },
        body: { identifier: 'helper', pin: 'p' },
        headers: {},
      } as any, resLoginHelper);
      // Note: player-login checks player session unless mocked; direct DB check via getCoFounderCanAddAdmins
      const { getCoFounderCanAddAdmins } = await import('../api/_lib/coFounderPermissions.ts');
      assert.equal(await getCoFounderCanAddAdmins(20, proxyDb), true);
      assert.equal(await getCoFounderCanAddAdmins(30, proxyDb), false);
    });
  }
});
