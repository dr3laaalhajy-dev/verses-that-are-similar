/**
 * Admin stage 2 (api/admin.ts): the founder grants, revokes and re-activates admins linked to
 * players; the linked player activates once with a one-time code and a PIN, and changes the PIN.
 * Fully offline: an in-memory Supabase with the production columns only.
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage2.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { signAdminToken, verifyAdminToken, getAdminJwtSecret } from '../api/_lib/jwt.ts';

type Row = Record<string, any>;

/** Columns that do not exist in production: any use answers like Postgres (42703). */
const FORBIDDEN = ['createdAt', 'updatedAt', 'createdBy', 'usedAt', '*'];
const UNIQUE: Record<string, string[]> = { admins: ['username', 'player_id'] };

class FakeDb {
  tables: Record<string, Row[]> = {};
  missing = new Set<string>();
  nextId = 1000;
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
  neq(c: string, v: any) { this.use(c); this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.use(c); this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, op: string, v: any) { this.use(c); assert.equal(op, 'is'); this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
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
  insert(d: any) { this.op = 'insert'; this.payload = d; (Array.isArray(d) ? d : [d]).forEach((x: Row) => Object.keys(x).forEach((k) => this.use(k))); return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private clash(row: Row, except?: Row) {
    for (const col of UNIQUE[this.table] || []) {
      if (row[col] == null) continue;
      if (this.db.rows(this.table).some((r) => r !== except && r[col] != null && String(r[col]).toLowerCase() === String(row[col]).toLowerCase())) return true;
    }
    return false;
  }
  private run(): { data: Row[] | null; error: any } {
    if (this.db.missing.has(this.table)) return { data: null, error: { code: '42P01', message: 'missing table' } };
    const bad = this.columns.find((c) => FORBIDDEN.includes(c));
    if (bad && this.table === 'admins') return { data: null, error: { code: '42703', message: `column ${bad} does not exist` } };
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const existing = this.op === 'upsert' ? all.find((r) => r[this.conflict] === item[this.conflict]) : undefined;
        if (existing) { Object.assign(existing, item); out.push(existing); continue; }
        const row = { id: this.db.nextId++, ...item };
        if (this.clash(row)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        all.push(row);
        out.push(row);
      }
      return { data: out.map((r) => ({ ...r })), error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') {
      for (const r of matched) if (this.clash({ ...r, ...this.payload }, r)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      matched.forEach((r) => Object.assign(r, this.payload));
    }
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
let clearSessionCache = () => {};
/** Every response body, to check that none carries a PIN hash or a code hash. */
let bodies: any[] = [];

const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const P1 = 'A'.repeat(43); // founder's player (53)
const P2 = 'B'.repeat(43); // test-player-2 (60)
const P3 = 'C'.repeat(43); // a co-founder's player (70)
const DEV = '11111111-1111-4111-8111-111111111111';
const FOUNDER_PIN = 'founder-pin-1';
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; bodies.push(b); return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}
async function call(method: string, action: string, { auth, body }: { auth?: string | null; body?: Row } = {}) {
  const res = mockRes();
  const headers: Row = { 'x-vercel-forwarded-for': '203.0.113.7', ...(auth ? { authorization: `Bearer ${auth}` } : {}) };
  await adminHandler({ method, query: { action }, body, headers } as any, res);
  return res;
}
/** The admin's current token_version: a linked admin's token must carry it (stage 5). */
const tvOf = (adminId: number) => Number(db.rows('admins').find((r) => r.id === adminId)?.token_version ?? 0);
const founderToken = (claims: Row = {}) => signAdminToken({ adminId: 5, role: 'FOUNDER', tv: tvOf(5), ...claims }, '1h');
const founderCall = (method: string, action: string, body?: Row, auth = founderToken()) => call(method, action, { auth, body });
const grant = (body: Row) => founderCall('POST', 'grant-admin', body);
const activate = (code: string, pin: string, player = P2) => call('POST', 'activate', { auth: player, body: { code, pin, loginDeviceId: DEV } });
const playerLogin = (pin: string, player = P2) => call('POST', 'player-login', { auth: player, body: { pin, loginDeviceId: DEV } });
const adminRow = (playerId: number) => db.rows('admins').find((a) => a.player_id === playerId)!;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
  clearSessionCache = (await import('../api/_lib/playerSession.ts')).__clearSessionCacheForTests;
});

beforeEach(() => {
  clearSessionCache();
  bodies = [];
  db = new FakeDb();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  db.rows('players').push(
    { id: 53, username: 'alaa', name: 'Alaa', isBlocked: false },
    { id: 60, username: 'Test-Player-2', name: 'Player Two', isBlocked: false },
    { id: 70, username: 'cofounder-player', name: 'Co', isBlocked: false },
  );
  for (const [id, token, pid] of [['s1', P1, 53], ['s2', P2, 60], ['s3', P3, 70]] as const) {
    db.rows('player_sessions').push({ id, player_id: pid, token_hash: sha(token), expires_at: later, revoked_at: null, revoked_reason: null, last_used_at: now });
  }
  db.rows('admins').push(
    { id: 5, username: 'alaa', name: 'Alaa', password: bcrypt.hashSync(FOUNDER_PIN, 4), role: 'FOUNDER', isSuperAdmin: true, canManageUsers: false,
      player_id: 53, activation_code_hash: null, activation_expires_at: null, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 17, username: 'Omar', name: 'Omar', password: bcrypt.hashSync('omar-pass', 4), role: 'CO_FOUNDER', isSuperAdmin: true, canManageUsers: true,
      player_id: 70, activation_code_hash: null, activation_expires_at: null, activated_at: now, revoked_at: null, token_version: 0 },
  );
});

describe('founder only, checked in the table', () => {
  test('no token, a bad token: 401', async () => {
    assert.equal((await founderCall('GET', 'linked-admins', undefined, '')).statusCode, 401);
    assert.equal((await founderCall('GET', 'linked-admins', undefined, 'not.a.jwt')).statusCode, 401);
  });
  test('a co-founder, even with FOUNDER written in its token: 403', async () => {
    const forged = signAdminToken({ adminId: 17, role: 'FOUNDER', tv: tvOf(17) }, '1h');
    for (const [method, action] of [['POST', 'grant-admin'], ['POST', 'revoke-admin'], ['POST', 'reactivate-admin'], ['POST', 'set-admin-permissions'], ['GET', 'linked-admins']]) {
      const r = await founderCall(method, action, { username: 'Test-Player-2', role: 'ADMIN', adminId: 17 }, forged);
      assert.equal(r.statusCode, 403, action);
    }
    assert.equal(db.rows('admins').length, 2);
  });
  test('a revoked founder: 401 (stage 5: a revoked admin token is refused outright)', async () => {
    db.rows('admins')[0].revoked_at = new Date().toISOString();
    assert.equal((await founderCall('GET', 'linked-admins')).statusCode, 401);
  });
  test('wrong method: 405', async () => {
    assert.equal((await founderCall('GET', 'grant-admin')).statusCode, 405);
    assert.equal((await founderCall('POST', 'linked-admins')).statusCode, 405);
  });
});

describe('grant-admin', () => {
  test('a co-founder: a new row with no PIN, and the code shown once', async () => {
    const r = await grant({ username: '@test-player-2', role: 'CO_FOUNDER', canManageUsers: true });
    assert.equal(r.statusCode, 201);
    assert.deepEqual(Object.keys(r.body).sort(), ['activationCode', 'activationExpiresAt', 'adminId', 'canManageUsers', 'playerUsername', 'role']);
    assert.match(r.body.activationCode, CODE_RE);
    assert.equal(r.body.playerUsername, 'Test-Player-2');
    const row = adminRow(60);
    assert.equal(row.username, 'player-60');
    assert.equal(row.name, 'Player Two');
    assert.equal(row.role, 'CO_FOUNDER');
    assert.equal(row.canManageUsers, true);
    assert.equal(row.isSuperAdmin, false);
    assert.equal(row.password, null);
    assert.equal(row.activated_at, null);
    assert.equal(row.token_version, 0);
    // Only the keyed hash is stored.
    const expected = createHmac('sha256', getAdminJwtSecret()).update(`admin-activation:${r.body.activationCode.replace('-', '')}`).digest('hex');
    assert.equal(row.activation_code_hash, expected);
    assert.ok(!JSON.stringify(row).includes(r.body.activationCode.replace('-', '')));
    const hours = (Date.parse(row.activation_expires_at) - Date.now()) / 3_600_000;
    assert.ok(hours > 23.9 && hours <= 24, String(hours));
  });
  test('an ADMIN never gets canManageUsers', async () => {
    const r = await grant({ username: 'test-player-2', role: 'ADMIN', canManageUsers: true });
    assert.equal(r.statusCode, 201);
    assert.equal(adminRow(60).canManageUsers, false);
  });
  test('refused: FOUNDER role, unknown role, no such player, a partial name, already admin, himself', async () => {
    assert.equal((await grant({ username: 'test-player-2', role: 'FOUNDER' })).statusCode, 403);
    assert.equal((await grant({ username: 'test-player-2', role: 'BOSS' })).statusCode, 400);
    assert.equal((await grant({ username: 'nobody', role: 'ADMIN' })).statusCode, 404);
    assert.equal((await grant({ username: 'test-player', role: 'ADMIN' })).statusCode, 404);
    assert.equal((await grant({ username: 'test%', role: 'ADMIN' })).statusCode, 404);
    assert.equal((await grant({ username: 'cofounder-player', role: 'ADMIN' })).statusCode, 409);
    assert.equal((await grant({ username: 'ALAA', role: 'ADMIN' })).statusCode, 400);
    assert.equal(db.rows('admins').length, 2);
  });
  test('a revoked admin of that player is granted again in place', async () => {
    const first = await grant({ username: 'test-player-2', role: 'ADMIN' });
    await founderCall('POST', 'revoke-admin', { adminId: first.body.adminId });
    const again = await grant({ username: 'test-player-2', role: 'CO_FOUNDER', canManageUsers: false });
    assert.equal(again.statusCode, 201);
    assert.equal(again.body.adminId, first.body.adminId);
    const row = adminRow(60);
    assert.equal(row.role, 'CO_FOUNDER');
    assert.equal(row.revoked_at, null);
    assert.equal(row.token_version, 2);
    assert.equal(db.rows('admins').length, 3);
  });
});

describe('activate', () => {
  test('no player session: 401 "حدّث التطبيق"', async () => {
    const r = await call('POST', 'activate', { auth: null, body: { code: 'AAAA-AAAA', pin: '123456' } });
    assert.equal(r.statusCode, 401);
    assert.equal(r.body.message, 'حدّث التطبيق');
  });
  test('the right code and a PIN: a 12-hour token, the PIN stored, the code gone', async () => {
    const { activationCode } = (await grant({ username: 'test-player-2', role: 'CO_FOUNDER', canManageUsers: true })).body;
    const r = await activate(activationCode.toLowerCase().replace('-', ' '), 'new-pin-22');
    assert.equal(r.statusCode, 200);
    assert.deepEqual(Object.keys(r.body).sort(), ['canManageUsers', 'role', 'token']);
    assert.equal(r.body.role, 'CO_FOUNDER');
    assert.equal(r.body.canManageUsers, true);
    const claims = verifyAdminToken(r.body.token);
    assert.equal(claims.playerId, 60);
    assert.equal(claims.exp - claims.iat, 12 * 3600);
    const row = adminRow(60);
    assert.ok(bcrypt.compareSync('new-pin-22', row.password));
    assert.ok(row.activated_at);
    assert.equal(row.activation_code_hash, null);
    assert.equal(row.activation_expires_at, null);
    // Then the PIN works at player-login, and status says activated.
    assert.equal((await playerLogin('new-pin-22')).statusCode, 200);
    assert.deepEqual((await call('GET', 'status', { auth: P2 })).body, { admin: true, role: 'CO_FOUNDER', activated: true });
  });
  test('the same answer for: wrong code, expired code, used code, no admin, revoked', async () => {
    const fail = { message: 'رمز التفعيل غير صحيح أو منتهي' };
    const { activationCode } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    assert.deepEqual((await activate('ZZZZ-ZZZZ', '123456')).body, fail);
    adminRow(60).activation_expires_at = new Date(Date.now() - 1000).toISOString();
    const expired = await activate(activationCode, '123456');
    assert.equal(expired.statusCode, 401);
    assert.deepEqual(expired.body, fail);
    adminRow(60).activation_expires_at = new Date(Date.now() + 60_000).toISOString();
    db.tables.login_attempts = [];
    assert.equal((await activate(activationCode, '123456')).statusCode, 200);
    assert.deepEqual((await activate(activationCode, '654321')).body, fail, 'used once only');
    assert.ok(bcrypt.compareSync('123456', adminRow(60).password));
    assert.deepEqual((await activate(activationCode, '123456', P1)).body, fail, 'the founder has nothing to activate');
    db.tables.login_attempts = [];
    const re = await founderCall('POST', 'reactivate-admin', { adminId: adminRow(60).id });
    await founderCall('POST', 'revoke-admin', { adminId: adminRow(60).id });
    assert.deepEqual((await activate(re.body.activationCode, '123456')).body, fail, 'revoked');
  });
  test('a short PIN: 400, the code is not used', async () => {
    const { activationCode } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    const r = await activate(activationCode, '12345');
    assert.equal(r.statusCode, 400);
    assert.equal(r.body.message, 'الرمز يجب ألا يقل عن 6 خانات');
    assert.ok(adminRow(60).activation_code_hash);
  });
  test('5 wrong codes, then 429 even with the right code', async () => {
    const { activationCode } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    for (let i = 0; i < 5; i++) assert.equal((await activate('ZZZZ-ZZZZ', '123456')).statusCode, 401);
    const r = await activate(activationCode, '123456');
    assert.equal(r.statusCode, 429);
    assert.ok(r.body.retryAfterSeconds > 0);
    assert.equal(adminRow(60).activated_at, null);
  });
});

describe('revoke-admin and reactivate-admin', () => {
  async function activeAdmin() {
    const { activationCode, adminId } = (await grant({ username: 'test-player-2', role: 'CO_FOUNDER', canManageUsers: true })).body;
    await activate(activationCode, 'pin-player-2');
    return adminId;
  }
  test('revoke: revoked, token_version up, PIN and code cleared; then login and status fail', async () => {
    const id = await activeAdmin();
    const r = await founderCall('POST', 'revoke-admin', { adminId: id });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { success: true, adminId: id });
    const row = adminRow(60);
    assert.ok(row.revoked_at);
    assert.equal(row.token_version, 1);
    assert.equal(row.password, null);
    assert.equal(row.activation_code_hash, null);
    assert.equal((await playerLogin('pin-player-2')).statusCode, 401);
    assert.deepEqual((await call('GET', 'status', { auth: P2 })).body, { admin: false });
  });
  test('revoke with remove:true revokes and deletes the row from admins and linked-admins', async () => {
    const id = await activeAdmin();
    const r = await founderCall('POST', 'revoke-admin', { adminId: id, remove: true });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { success: true, adminId: id, deleted: true });
    assert.equal(adminRow(60), undefined);
    assert.equal((await playerLogin('pin-player-2')).statusCode, 401);
    assert.deepEqual((await call('GET', 'status', { auth: P2 })).body, { admin: false });
    const listed = (await founderCall('GET', 'linked-admins')).body.admins.some((a: Row) => a.adminId === id);
    assert.equal(listed, false);
    assert.equal((await founderCall('POST', 'revoke-admin', { adminId: 5, remove: true })).statusCode, 403);
  });
  test('revoke refused: the founder, himself, not found', async () => {
    assert.equal((await founderCall('POST', 'revoke-admin', { adminId: 5 })).statusCode, 403);
    assert.equal((await founderCall('POST', 'revoke-admin', { adminId: 999 })).statusCode, 404);
    assert.equal((await founderCall('POST', 'revoke-admin', {})).statusCode, 404);
  });
  test('reactivate: a new code, PIN cleared, not revoked, token_version up, old code dead', async () => {
    const id = await activeAdmin();
    await founderCall('POST', 'revoke-admin', { adminId: id });
    const r = await founderCall('POST', 'reactivate-admin', { adminId: id });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(Object.keys(r.body).sort(), ['activationCode', 'activationExpiresAt', 'adminId']);
    assert.match(r.body.activationCode, CODE_RE);
    const row = adminRow(60);
    assert.equal(row.revoked_at, null);
    assert.equal(row.activated_at, null);
    assert.equal(row.password, null);
    assert.equal(row.token_version, 2);
    assert.deepEqual((await call('GET', 'status', { auth: P2 })).body, { admin: true, role: 'CO_FOUNDER', activated: false });
    assert.equal((await activate(r.body.activationCode, 'second-pin')).statusCode, 200);
  });
  test('reactivate refused: the founder', async () => {
    assert.equal((await founderCall('POST', 'reactivate-admin', { adminId: 5 })).statusCode, 403);
  });
});

describe('set-admin-permissions (stage 3)', () => {
  const setPerms = (body: Row, auth?: string) => founderCall('POST', 'set-admin-permissions', body, auth);
  test('ADMIN to CO_FOUNDER with user management, then back: canManageUsers only for CO_FOUNDER, token_version up each time', async () => {
    const { adminId } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    const up = await setPerms({ adminId, role: 'CO_FOUNDER', canManageUsers: true });
    assert.equal(up.statusCode, 200);
    assert.deepEqual(up.body, { adminId, role: 'CO_FOUNDER', canManageUsers: true });
    assert.equal(adminRow(60).role, 'CO_FOUNDER');
    assert.equal(adminRow(60).canManageUsers, true);
    assert.equal(adminRow(60).token_version, 1);
    const down = await setPerms({ adminId, role: 'ADMIN', canManageUsers: true });
    assert.deepEqual(down.body, { adminId, role: 'ADMIN', canManageUsers: false });
    assert.equal(adminRow(60).canManageUsers, false);
    assert.equal(adminRow(60).token_version, 2);
    // The activation code is untouched.
    assert.ok(adminRow(60).activation_code_hash);
  });
  test('an activated admin keeps working, with the new role at the next login', async () => {
    const { activationCode, adminId } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    await activate(activationCode, 'pin-player-2');
    await setPerms({ adminId, role: 'CO_FOUNDER', canManageUsers: false });
    const login = await playerLogin('pin-player-2');
    assert.equal(login.statusCode, 200);
    assert.equal(login.body.role, 'CO_FOUNDER');
    assert.equal(verifyAdminToken(login.body.token).tv, 1);
  });
  test('refused: FOUNDER role or target, himself, unknown role, not linked, revoked, not found', async () => {
    const { adminId } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    assert.equal((await setPerms({ adminId, role: 'FOUNDER' })).statusCode, 403);
    assert.equal((await setPerms({ adminId, role: 'BOSS' })).statusCode, 400);
    assert.equal((await setPerms({ adminId: 5, role: 'ADMIN' })).statusCode, 403);
    assert.equal((await setPerms({ adminId: 999, role: 'ADMIN' })).statusCode, 404);
    db.rows('admins').push({ id: 30, username: 'classic', name: 'c', password: 'x', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false,
      player_id: null, activation_code_hash: null, activation_expires_at: null, activated_at: null, revoked_at: null, token_version: 0 });
    assert.equal((await setPerms({ adminId: 30, role: 'CO_FOUNDER' })).statusCode, 400);
    await founderCall('POST', 'revoke-admin', { adminId });
    const revoked = await setPerms({ adminId, role: 'CO_FOUNDER' });
    assert.equal(revoked.statusCode, 409);
    assert.equal(adminRow(60).role, 'ADMIN');
    // A co-founder (even with FOUNDER in its token) cannot.
    const forged = signAdminToken({ adminId: 17, role: 'FOUNDER', tv: tvOf(17) }, '1h');
    assert.equal((await setPerms({ adminId: 30, role: 'ADMIN' }, forged)).statusCode, 403);
  });
});

describe('change-pin', () => {
  test('the current PIN, then a new one: stored, token_version up, the old PIN dead', async () => {
    const r = await call('POST', 'change-pin', { auth: P1, body: { currentPin: FOUNDER_PIN, newPin: 'founder-pin-2', loginDeviceId: DEV } });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.success, true);
    assert.equal(db.rows('admins')[0].token_version, 1);
    assert.equal((await playerLogin(FOUNDER_PIN, P1)).statusCode, 401);
    assert.equal((await playerLogin('founder-pin-2', P1)).statusCode, 200);
  });
  test('refused: no session, wrong current PIN, short new PIN, not activated', async () => {
    assert.equal((await call('POST', 'change-pin', { auth: null, body: { currentPin: FOUNDER_PIN, newPin: 'xxxxxx' } })).statusCode, 401);
    const wrong = await call('POST', 'change-pin', { auth: P1, body: { currentPin: 'nope', newPin: 'founder-pin-2' } });
    assert.equal(wrong.statusCode, 401);
    assert.equal(wrong.body.message, 'بيانات الدخول غير صحيحة');
    assert.equal((await call('POST', 'change-pin', { auth: P1, body: { currentPin: FOUNDER_PIN, newPin: '123' } })).statusCode, 400);
    await grant({ username: 'test-player-2', role: 'ADMIN' });
    assert.equal((await call('POST', 'change-pin', { auth: P2, body: { currentPin: 'x', newPin: '123456' } })).statusCode, 401);
    assert.ok(bcrypt.compareSync(FOUNDER_PIN, db.rows('admins')[0].password));
  });
  test('5 wrong current PINs, then 429', async () => {
    for (let i = 0; i < 5; i++) await call('POST', 'change-pin', { auth: P1, body: { currentPin: 'nope', newPin: 'founder-pin-2', loginDeviceId: DEV } });
    assert.equal((await call('POST', 'change-pin', { auth: P1, body: { currentPin: FOUNDER_PIN, newPin: 'founder-pin-2', loginDeviceId: DEV } })).statusCode, 429);
  });
});

describe('linked-admins', () => {
  test('linked admins with their player, and the expiry only while a code is live', async () => {
    await grant({ username: 'test-player-2', role: 'ADMIN' });
    const r = await founderCall('GET', 'linked-admins');
    assert.equal(r.statusCode, 200);
    const byId = Object.fromEntries(r.body.admins.map((a: Row) => [a.adminId, a]));
    assert.deepEqual(byId[5], { adminId: 5, role: 'FOUNDER', canManageUsers: true, playerUsername: 'alaa', playerName: 'Alaa', activated: true, revoked: false });
    const granted = r.body.admins.find((a: Row) => a.playerUsername === 'Test-Player-2');
    assert.equal(granted.activated, false);
    assert.ok(granted.activationExpiresAt);
    adminRow(60).activation_expires_at = new Date(Date.now() - 1000).toISOString();
    const later = (await founderCall('GET', 'linked-admins')).body.admins.find((a: Row) => a.playerUsername === 'Test-Player-2');
    assert.equal('activationExpiresAt' in later, false);
  });
});

describe('never leaked, never forbidden columns, old paths unchanged', () => {
  test('no response carries a PIN, a hash or a code hash', async () => {
    const { activationCode, adminId } = (await grant({ username: 'test-player-2', role: 'CO_FOUNDER', canManageUsers: true })).body;
    await activate(activationCode, 'pin-player-2');
    await founderCall('GET', 'linked-admins');
    await founderCall('POST', 'reactivate-admin', { adminId });
    await founderCall('GET', 'linked-admins');
    await founderCall('POST', 'revoke-admin', { adminId });
    await call('POST', 'change-pin', { auth: P1, body: { currentPin: FOUNDER_PIN, newPin: 'founder-pin-2' } });
    const dump = JSON.stringify(bodies);
    assert.doesNotMatch(dump, /"password"|activation_code_hash|"pin"|\$2[aby]\$/);
    for (const row of db.rows('admins')) {
      for (const v of [row.password, row.activation_code_hash]) if (v) assert.ok(!dump.includes(v));
    }
  });

  test('the stage 2 code names no column missing in production', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'api/admin.ts'), 'utf8');
    const stage2 = src.slice(src.indexOf('// Stage 2: grant, revoke and re-activate'), src.indexOf('async function handleUsers('));
    assert.ok(stage2.length > 1000);
    assert.doesNotMatch(stage2, /createdAt|updatedAt|createdBy|usedAt|select\('\*'\)/);
  });

  test('stage 6: no old login for anyone, granted or classic admin: 404, no token', async () => {
    const { activationCode } = (await grant({ username: 'test-player-2', role: 'ADMIN' })).body;
    await activate(activationCode, 'pin-player-2');
    for (const [username, password] of [['player-60', 'pin-player-2'], ['Omar', 'omar-pass']]) {
      const r = await call('POST', 'login', { body: { action: 'login', username, password } });
      assert.equal(r.statusCode, 404, username);
      assert.equal(r.body?.token, undefined);
    }
  });

  test('the code: 8 letters from the safe alphabet, shown as XXXX-XXXX', async () => {
    const { newActivationCode, normalizeActivationCode } = await import('../api/admin.ts');
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const c = newActivationCode();
      assert.match(c, CODE_RE);
      assert.doesNotMatch(c, /[0O1IL]/);
      seen.add(c);
    }
    assert.equal(seen.size, 300);
    assert.equal(normalizeActivationCode(' ab2c-d3ef '), 'AB2CD3EF');
  });
});
