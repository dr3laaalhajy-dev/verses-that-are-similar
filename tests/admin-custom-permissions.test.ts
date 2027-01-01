/**
 * What the founder chooses for one admin (api/_lib/adminPermissions.ts, SQL 28): the server refuses
 * what is not ticked, sends no statistics that are hidden, and nothing changes for the others.
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-custom-permissions.test.ts
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { can, cleanPermissions } from '../api/_lib/adminPermissions.ts';
import AdminPermissionsPanel, { formatRemaining } from '../src/components/Admin/AdminPermissionsPanel.tsx';
import PermissionEditor from '../src/components/Admin/PermissionEditor.tsx';
import { StatsView } from '../src/components/Admin/StatsPanel.tsx';
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { signAdminToken } from '../api/_lib/jwt.ts';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 1000;
  dropCanManageAdminsCol = false;
  noPermissions = false;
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
  gte() { return this; } lt() { return this; } or() { return this; } gt() { return this; } neq() { return this; } range() { return this; } contains() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; Object.keys(d).forEach((k) => this.use(k)); return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    if (this.table === 'admins' && this.db.noPermissions && this.columns.includes('permissions')) {
      return { data: null, error: { code: '42703', message: 'column admins.permissions does not exist' } };
    }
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
  then(resolve: any, reject: any) { const r = this.run(); return Promise.resolve({ ...r, count: r.data?.length ?? null }).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };
let adminHandler: any;
let challenges: any;
let whoAmI: any;
let notifications: any;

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

async function callAdmin(method: string, action: string, token: string, body?: Row, query: Row = {}) {
  const res = mockRes();
  await adminHandler({ method, query: { action, ...query }, body, headers: { authorization: `Bearer ${token}` } } as any, res);
  return res;
}

const tok = (adminId: number, role: string) => signAdminToken({ adminId, role, tv: 0 }, '1h');

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
  challenges = (await import('../api/challenges.ts')).default;
  whoAmI = (await import('../api/who-am-i.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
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


const helper = () => db.rows('admins').find((a) => a.id === 20)!;
const asHelper = (method: string, action: string, body?: Row, query?: Row) => callAdmin(method, action, tok(20, 'CO_FOUNDER'), body, query);
const give = (permissions: Row | null, more: Row = {}) => Object.assign(helper(), { canManageUsers: true, permissions, ...more });
const use = async (handler: any, req: Row, id = 20) => {
  const res: any = { ...mockRes(), end() { return this; } };
  const quiet = [console.error, console.warn]; console.error = console.warn = () => {};
  try { await handler({ query: {}, body: {}, ...req, headers: { authorization: `Bearer ${tok(id, 'CO_FOUNDER')}` } }, res); } finally { [console.error, console.warn] = quiet; }
  return res;
};

describe('the players: only what is ticked', () => {
  const edit = (more: Row) => asHelper('POST', 'users', { subAction: 'update-info', id: 5, ...more });
  test('points only: points are saved, the name is refused, and an unchanged field is no reason to refuse', async () => {
    Object.assign(db.rows('players').find((p) => p.id === 5)!, { points: 10, cups: 1 });
    give({ users: ['points'] });
    assert.equal((await edit({ name: 'مرشح 1', username: 'target1', points: 25, cups: 1 })).statusCode, 200);
    assert.equal(db.rows('players').find((p) => p.id === 5)!.points, 25);
    const refused = await edit({ name: 'اسم آخر', points: 99 });
    assert.equal(refused.statusCode, 403);
    assert.match(refused.body.message, /الاسم/);
    assert.equal(db.rows('players').find((p) => p.id === 5)!.points, 25); // nothing of it was saved
    assert.equal((await edit({ cups: 7 })).statusCode, 403);
  });
  test('password, block, delete and streak: each refused on its own; the list still opens', async () => {
    give({ users: [] });
    assert.equal((await asHelper('GET', 'users')).statusCode, 200);
    for (const body of [{ subAction: 'reset-password', newPassword: 'long-enough-1' }, { subAction: 'toggle-block', isBlocked: true }, { subAction: 'restore-streak', streak: 5 }]) {
      assert.equal((await asHelper('POST', 'users', { id: 5, ...body })).statusCode, 403, body.subAction);
    }
    assert.equal((await asHelper('DELETE', 'users', undefined, { id: '5' })).statusCode, 403);
    assert.equal((await asHelper('GET', 'users', undefined, { lostStreaks: '1' })).statusCode, 403);
    assert.equal(db.rows('players').length, 6);
    give({ users: ['block'] });
    assert.equal((await asHelper('POST', 'users', { id: 5, subAction: 'toggle-block', isBlocked: true })).statusCode, 200);
  });
  test('nobody blocks the founder\'s player account or their own; a block that is there can be lifted', async () => {
    give(null);
    const block = (as: number, role: string, id: number, isBlocked = true) => callAdmin('POST', 'users', tok(as, role), { id, subAction: 'toggle-block', isBlocked });
    const blocked = () => db.rows('players').filter((p) => p.isBlocked).map((p) => p.id);
    for (const [as, role, id] of [[10, 'FOUNDER', 1], [20, 'CO_FOUNDER', 1], [20, 'CO_FOUNDER', 2]] as const) {
      const r = await block(as, role, id);
      assert.equal(r.statusCode, 403);
      assert.match(r.body.message, /لا يمكن/);
    }
    assert.deepEqual(blocked(), []);
    assert.equal((await block(10, 'FOUNDER', 2)).statusCode, 200, 'the founder can block a helper');
    db.rows('players').find((p) => p.id === 1)!.isBlocked = true;
    assert.equal((await block(20, 'CO_FOUNDER', 1, false)).statusCode, 200);
    assert.deepEqual(blocked(), [2]);
  });
  test('nobody deletes the founder\'s player account, and nothing of it is touched', async () => {
    give(null);
    db.rows('challenge_progress').push({ user_id: 1 });
    for (const [id, role] of [[20, 'CO_FOUNDER'], [10, 'FOUNDER']] as const) {
      const r = await callAdmin('DELETE', 'users', tok(id, role), undefined, { id: '1' });
      assert.equal(r.statusCode, 403);
      assert.match(r.body.message, /المؤسس/);
    }
    assert.ok(db.rows('players').some((p) => p.id === 1));
    assert.equal(db.rows('challenge_progress').length, 1);
    assert.equal((await asHelper('DELETE', 'users', undefined, { id: '6' })).statusCode, 200); // another player: as before
    assert.ok(!db.rows('players').some((p) => p.id === 6));
  });
  test('without the section itself nothing opens, whatever is ticked', async () => {
    give({ users: ['points'] }, { canManageUsers: false });
    assert.equal((await asHelper('GET', 'users')).statusCode, 403);
  });
});

describe('the other sections', () => {
  test('reports: hidden, or read only', async () => {
    db.rows('player_reports').push({ id: '11111111-1111-4111-8111-111111111111', status: 'new', reporter_id: 5, reported_id: 6 });
    const review = { reportId: '11111111-1111-4111-8111-111111111111', status: 'reviewed' };
    give({ reports: [] });
    assert.equal((await asHelper('GET', 'reports')).statusCode, 403);
    give({ reports: ['view'] });
    assert.notEqual((await asHelper('GET', 'reports')).statusCode, 403);
    assert.equal((await asHelper('POST', 'reports', review)).statusCode, 403);
    give({ reports: ['view', 'handle'], ratings: [], question_reports: [] });
    assert.equal((await asHelper('POST', 'reports', review)).statusCode, 200);
    assert.equal((await asHelper('GET', 'ratings')).statusCode, 403);
    assert.equal((await asHelper('GET', 'question-reports')).statusCode, 403);
  });
  test('statistics: a hidden part is not in the answer; nothing ticked: refused', async () => {
    give({ stats: ['ratings'] });
    const first = (await asHelper('GET', 'stats')).body;
    const rest = (await asHelper('GET', 'stats-details')).body;
    for (const key of ['players', 'daily', 'streaks', 'rooms', 'topQuestions']) assert.equal(first[key], undefined, key);
    for (const key of ['active', 'series', 'streakGroups', 'modes', 'balances', 'admins', 'activity7']) assert.equal(rest[key], undefined, key);
    assert.notEqual(rest.ratings, undefined);
    give({ stats: [] });
    assert.equal((await asHelper('GET', 'stats')).statusCode, 403);
    assert.equal((await asHelper('GET', 'stats-details')).statusCode, 403);
  });
  test('the challenges with their players: only a tick opens them, and not without the group challenges', async () => {
    for (const permissions of [null, { reports: ['view'] }, { room_details: [] }, { room_details: ['view'], stats: ['players'] }]) {
      give(permissions);
      for (const action of ['stats-rooms', 'stats-room']) assert.equal((await asHelper('GET', action)).statusCode, 403, JSON.stringify(permissions));
    }
    give({ room_details: ['view'] });
    assert.notEqual((await asHelper('GET', 'stats-rooms')).statusCode, 403);
    assert.equal((await asHelper('GET', 'stats-room', undefined, { id: 'x' })).statusCode, 400); // read, not refused
    assert.equal(can({ role: 'ADMIN', canManageUsers: false, permissions: { room_details: ['view'] } }, 'room_details', 'view'), false);
    assert.equal(cleanPermissions({ room_details: [] }, 'CO_FOUNDER', true), null);
  });
  test('notifications: not sent and not listed', async () => {
    give({ notifications: [] });
    assert.equal((await use(notifications, { method: 'POST', query: { action: 'send' }, body: { title: 'ع', body: 'ن' } })).statusCode, 403);
    assert.equal((await use(notifications, { method: 'GET', query: { action: 'admin-history' } })).statusCode, 403);
    assert.equal(db.rows('notifications').length, 0);
  });
  test('questions: by section and by action, on the row that is saved', async () => {
    db.rows('challenges').push({ id: 1, type: 'SURAH', keyword: 'أ' }, { id: 2, type: 'COMPLETION', keyword: 'ب' });
    give({ questions: ['COMPLETION', 'edit', 'add'] });
    assert.equal((await use(challenges, { method: 'PUT', query: { id: '2' }, body: { keyword: 'ج' } })).statusCode, 200);
    assert.equal((await use(challenges, { method: 'PUT', query: { id: '1' }, body: { keyword: 'ج', type: 'COMPLETION' } })).statusCode, 403);
    assert.equal((await use(challenges, { method: 'PUT', query: { id: '2' }, body: { type: 'SURAH' } })).statusCode, 403);
    assert.equal((await use(challenges, { method: 'DELETE', query: { id: '2' } })).statusCode, 403);
    assert.equal((await use(challenges, { method: 'POST', body: { type: 'STANDARD', keyword: 'د' } })).statusCode, 403);
    assert.equal((await use(challenges, { method: 'POST', body: { type: 'COMPLETION', keyword: 'د', correctText: 'أ', options: ['أ', 'ب', 'ج', 'ه'] } })).statusCode, 201);
    assert.equal((await use(whoAmI, { method: 'POST', body: { action: 'delete-question', id: 'x' } })).statusCode, 403);
    assert.equal((await use(whoAmI, { method: 'POST', body: { action: 'add-category', name: 'x' } })).statusCode, 403);
    assert.deepEqual(db.rows('challenges').map((c) => c.type), ['SURAH', 'COMPLETION', 'COMPLETION']);
  });
});

describe('the founder chooses', () => {
  const founder = (action: string, body: Row) => callAdmin('POST', action, tok(10, 'FOUNDER'), body);
  test('saved with the edit, read back in the list and by the admin; an old app that sends none changes nothing', async () => {
    const r = await founder('set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', canManageUsers: true, permissions: { users: ['points'], reports: ['handle'] } });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(helper().permissions, { users: ['points'], reports: [] }); // handling needs seeing
    const list = (await callAdmin('GET', 'linked-admins', tok(10, 'FOUNDER'))).body;
    assert.equal(list.permissionsReady, true);
    assert.deepEqual(list.admins.find((a: Row) => a.adminId === 20).permissions, { users: ['points'], reports: [] });
    helper().token_version = 0;
    assert.deepEqual((await asHelper('GET', 'me')).body.permissions, { users: ['points'], reports: [] });
    await founder('set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', canManageUsers: true });
    assert.deepEqual(helper().permissions, { users: ['points'], reports: [] });
    await founder('set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', canManageUsers: true, permissions: {} });
    assert.equal(helper().permissions, null);
  });
  test('an unknown name is refused, and only the founder may choose', async () => {
    for (const permissions of [{ users: ['everything'] }, { other: [] }, { users: 'points' }, ['users']]) {
      assert.equal((await founder('set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', permissions })).statusCode, 400);
    }
    assert.equal((await asHelper('POST', 'set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', permissions: {} })).statusCode, 403);
  });
  test('an admin added by a co-founder has no more of the questions than the co-founder', async () => {
    give({ questions: ['SURAH', 'add'], stats: [] }, { canManageAdmins: true });
    const r = await asHelper('POST', 'grant-admin', { username: 'target1', role: 'ADMIN', permissions: null });
    assert.equal(r.statusCode, 201);
    assert.deepEqual(db.rows('admins').find((a) => a.player_id === 5)!.permissions, { questions: ['SURAH', 'add'] });
  });
  test('before SQL 28: everyone works as before, and a choice is refused instead of lost', async () => {
    db.noPermissions = true;
    helper().canManageUsers = true;
    assert.equal((await asHelper('GET', 'me')).body.permissions, null);
    assert.equal((await asHelper('POST', 'users', { id: 5, subAction: 'toggle-block', isBlocked: true })).statusCode, 200);
    assert.equal((await callAdmin('GET', 'linked-admins', tok(10, 'FOUNDER'))).body.permissionsReady, false);
    const grant = { username: 'target1', role: 'CO_FOUNDER', canManageUsers: true };
    assert.equal((await founder('grant-admin', { ...grant, permissions: { users: [] } })).statusCode, 409);
    assert.equal(db.rows('admins').length, 4);
    assert.equal((await founder('grant-admin', { ...grant, permissions: {} })).statusCode, 201);
    assert.equal((await founder('set-admin-permissions', { adminId: 20, role: 'CO_FOUNDER', permissions: { stats: [] } })).statusCode, 409);
  });
  test('the rules: the founder has all; something else saved there gives nothing', () => {
    assert.equal(can({ role: 'FOUNDER', canManageUsers: false, permissions: { users: [] } }, 'users', 'delete'), true);
    assert.equal(can({ role: 'CO_FOUNDER', canManageUsers: true, permissions: 'x' as any }, 'users', 'points'), false);
    assert.equal(can({ role: 'CO_FOUNDER', canManageUsers: true, permissions: { users: null } as any }, 'users', 'points'), false);
    assert.deepEqual(cleanPermissions({ users: ['points'], stats: ['rooms'], questions: ['add'] }, 'ADMIN', false), { questions: ['add'] });
  });
});

describe('a temporary stop', () => {
  const founder = (action: string, body: Row) => callAdmin('POST', action, tok(10, 'FOUNDER'), body);
  const card = async () => (await callAdmin('GET', 'linked-admins', tok(10, 'FOUNDER'))).body.admins.find((a: Row) => a.adminId === 20);
  test('closed at once and opened again with the same PIN, permissions and session', async () => {
    give({ stats: ['rooms'] });
    const pin = helper().password;
    assert.equal((await founder('pause-admin', { adminId: 20, paused: true })).statusCode, 200);
    assert.equal((await asHelper('GET', 'me')).statusCode, 401);
    assert.equal((await card()).paused, true);
    assert.match((await founder('grant-admin', { username: 'helper', role: 'ADMIN' })).body.message, /موقوف مؤقتاً/); // never a new grant over it
    assert.equal(helper().password, pin);
    assert.equal((await founder('pause-admin', { adminId: 20, paused: false })).statusCode, 200);
    assert.equal((await asHelper('GET', 'me')).statusCode, 200);
    assert.equal(helper().password, pin);
    assert.deepEqual(helper().permissions, { stats: ['rooms'] });
    assert.equal((await card()).paused, undefined);
    assert.doesNotMatch(JSON.stringify(await callAdmin('GET', 'linked-admins', tok(10, 'FOUNDER'))), /password|\$2/);
  });
  test('it does not bring back a revoked admin, and is not for the founder, a pending admin or a co-founder', async () => {
    await founder('pause-admin', { adminId: 20, paused: true });
    assert.equal((await founder('revoke-admin', { adminId: 20 })).statusCode, 200);
    assert.equal((await founder('pause-admin', { adminId: 20, paused: false })).statusCode, 409);
    assert.ok(helper().revoked_at);
    assert.equal((await founder('pause-admin', { adminId: 10, paused: true })).statusCode, 403);
    assert.equal((await founder('pause-admin', { adminId: 40 })).statusCode, 400);
    Object.assign(db.rows('admins').find((a) => a.id === 40)!, { activated_at: null, password: null });
    assert.equal((await founder('pause-admin', { adminId: 40, paused: true })).statusCode, 409);
    assert.equal((await callAdmin('POST', 'pause-admin', tok(30, 'CO_FOUNDER'), { adminId: 40, paused: true })).statusCode, 403);
  });
});

describe('how long an activation code lives', () => {
  const post = (action: string, body: Row, id = 10, role = 'FOUNDER') => callAdmin('POST', action, tok(id, role), body);
  const hours = (r: any) => Math.round((Date.parse(r.body.activationExpiresAt) - Date.now()) / 3600000);
  test('what the founder chose, 24 hours when nothing is sent, and never more than 30 days', async () => {
    assert.equal(hours(await post('grant-admin', { username: 'target1', role: 'ADMIN', codeHours: 72 })), 72);
    assert.equal(hours(await post('grant-admin', { username: 'target2', role: 'ADMIN' })), 24);
    assert.equal(hours(await post('reactivate-admin', { adminId: 40, codeHours: 1 })), 1);
    assert.equal(hours(await post('reactivate-admin', { adminId: 40 })), 24);
    const pin = helper().password;
    for (const codeHours of [0, -5, 1.5, 721, '24']) {
      assert.equal((await post('reactivate-admin', { adminId: 20, codeHours })).statusCode, 400, String(codeHours));
    }
    assert.equal(helper().password, pin); // refused before anything changed
  });
  test('the time left is told in days when it is long', () => {
    const left = (h: number) => formatRemaining(new Date(h * 3600000).toISOString(), 0);
    assert.deepEqual([5, 48, 75, 720].map(left), ['ينتهي خلال 5 ساعة', 'ينتهي خلال يومين', 'ينتهي خلال 3 أيام و3 ساعة', 'ينتهي خلال 30 يوماً']);
  });
  test('a co-founder who adds admins does not choose it', async () => {
    give(null, { canManageAdmins: true });
    assert.equal(hours(await post('grant-admin', { username: 'target1', role: 'ADMIN', codeHours: 700 }, 20, 'CO_FOUNDER')), 24);
  });
});

describe('the screens', () => {
  const editor = (role: 'ADMIN' | 'CO_FOUNDER', value: Row) => renderToStaticMarkup(React.createElement(PermissionEditor, { role, manageUsers: true, value, onChange: () => {} }));
  test('the players\' boxes are all ticked until one is taken; the other sections open only when customised', () => {
    const all = editor('CO_FOUNDER', {});
    assert.equal(all.match(/aria-checked="true" data-permission="users\./g)?.length, 8);
    assert.doesNotMatch(all, /data-permission="stats\./);
    const some = editor('CO_FOUNDER', { stats: ['rooms'], reports: [] });
    assert.match(some, /aria-checked="true" data-permission="stats\.rooms"/);
    assert.match(some, /aria-checked="false" data-permission="stats\.players"/);
    assert.match(some, /لن يظهر له هذا القسم/);
    assert.doesNotMatch(editor('ADMIN', {}), /data-permission-section="(users|stats|reports)"/);
  });
  test('statistics: only the chosen parts are drawn', () => {
    const stats: any = { openReports: { players: null, questions: null } };
    const html = renderToStaticMarkup(React.createElement(StatsView, { stats, details: { ratings: { count: 0, average: null, stars: [0, 0, 0, 0, 0] } } as any, sees: (item: string) => item === 'ratings' }));
    assert.match(html, /تقييم التطبيق/);
    assert.doesNotMatch(html, /كل اللاعبين|أرصدة حالية|المشرفون|اللاعبون الجدد|الغرف والتحديات/);
  });
  test('sending notifications is marked "للمؤسس" for the founder only', () => {
    const dashboard = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    const panel = readFileSync(new URL('../src/components/Admin/NotificationAdmin.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(dashboard + panel, /للمؤسسين|بالمؤسسين/);
    assert.match(panel, /\{isFounder && \([\s\S]{0,300}خاص بالمؤسس</);
  });
});

describe('a co-founder who may add another co-founder: the founder gives it, and it goes no further', () => {
  const ADDS = { admins: ['co_founder'] };
  const added = (player: number) => db.rows('admins').find((a) => a.player_id === player);
  const grant = (more: Row = {}) => asHelper('POST', 'grant-admin', { username: 'target1', role: 'CO_FOUNDER', ...more });
  const set = (body: Row) => callAdmin('POST', 'set-admin-permissions', tok(10, 'FOUNDER'), { adminId: 20, role: 'CO_FOUNDER', ...body });
  beforeEach(() => db.rows('system_settings').push({ id: 2 }));

  test('not with the right to add admins alone, nor with the tick alone', async () => {
    give(null, { canManageAdmins: true });
    assert.equal((await grant()).statusCode, 403);
    give(ADDS, { canManageAdmins: false });
    assert.equal((await grant()).statusCode, 403);
    give(ADDS, { canManageAdmins: true, role: 'ADMIN' });
    assert.equal((await grant()).statusCode, 403);
    assert.equal(added(5), undefined);
  });
  test('the founder ticks it, and then it works; the one added cannot do the same', async () => {
    assert.equal((await set({ canManageUsers: true, canAddAdmins: true, permissions: ADDS })).statusCode, 200);
    assert.deepEqual(helper().permissions, ADDS);
    Object.assign(helper(), { token_version: 0 });
    const r = await grant({ canManageUsers: true, canAddAdmins: true, permissions: ADDS });
    assert.equal(r.statusCode, 201);
    const second = added(5)!;
    assert.deepEqual([second.role, second.canManageUsers, second.canManageAdmins, second.permissions], ['CO_FOUNDER', true, true, null]);
    Object.assign(second, { activated_at: new Date().toISOString(), activation_code_hash: null });
    const third = (role: string) => callAdmin('POST', 'grant-admin', tok(second.id, 'CO_FOUNDER'), { username: 'target2', role });
    assert.equal((await third('CO_FOUNDER')).statusCode, 403);
    assert.equal(added(6), undefined);
    assert.equal((await third('ADMIN')).statusCode, 201);
  });
  test('only what the giver has: the players, a part of a section, and what only a tick gives', async () => {
    give({ ...ADDS, users: ['points'], questions: ['SURAH', 'add'], support: ['view'] }, { canManageAdmins: true });
    await grant({ canManageUsers: true, permissions: { users: ['points', 'delete'], support: ['view', 'handle'], groups: ['view'], stats: ['rooms'] } });
    assert.deepEqual(added(5)!.permissions, { users: ['points'], stats: ['rooms'], support: ['view'], questions: ['SURAH', 'add'] });
    // Nothing chosen: all the giver has, without what only a tick gives
    await grant({ username: 'target2', canManageUsers: true });
    assert.deepEqual(added(6)!.permissions, { users: ['points'], questions: ['SURAH', 'add'] });
  });
  test('without the players himself, he does not give them; a bad choice is refused', async () => {
    give(ADDS, { canManageAdmins: true, canManageUsers: false });
    assert.equal((await grant({ permissions: { users: ['all'] } })).statusCode, 400);
    await grant({ canManageUsers: true });
    assert.equal(added(5)!.canManageUsers, false);
  });
  test('he sees the co-founders, not the founder, and changes nobody', async () => {
    give(ADDS, { canManageAdmins: true });
    const roles = (await asHelper('GET', 'linked-admins')).body.admins.map((a: any) => a.role);
    assert.ok(roles.includes('CO_FOUNDER') && roles.includes('ADMIN') && !roles.includes('FOUNDER'));
    for (const action of ['set-admin-permissions', 'pause-admin', 'revoke-admin', 'reactivate-admin']) {
      assert.equal((await asHelper('POST', action, { adminId: 30, role: 'CO_FOUNDER', permissions: ADDS })).statusCode, 403, action);
    }
  });
  test('the rule: kept for a co-founder only, and never for another word', () => {
    assert.deepEqual(cleanPermissions(ADDS, 'CO_FOUNDER', false), ADDS);
    assert.equal(cleanPermissions(ADDS, 'ADMIN', false), null);
    assert.equal(cleanPermissions({ admins: [] }, 'CO_FOUNDER', false), null);
    assert.equal(cleanPermissions({ admins: ['founder'] }, 'CO_FOUNDER', false), undefined);
  });
  test('the screen: he chooses the role, the list holds what he has, and the switch is the founder\'s', () => {
    const granter: any = { role: 'CO_FOUNDER', canManageUsers: true, permissions: { ...ADDS, users: ['points'], ratings: [] } };
    const panel = (g: any) => renderToStaticMarkup(React.createElement(AdminPermissionsPanel, { token: 't', isFounder: false, granter: g }));
    assert.ok(!panel(granter).includes('data-locked-role-admin'));
    assert.ok(panel({ ...granter, permissions: null }).includes('data-locked-role-admin'));
    const editor = renderToStaticMarkup(React.createElement(PermissionEditor, {
      role: 'CO_FOUNDER', manageUsers: true, value: {}, onChange() {}, allowed: (section: any, item: string) => can(granter, section, item),
    }));
    assert.deepEqual([...editor.matchAll(/data-permission="users\.([a-z]+)"/g)].map((m) => m[1]), ['points']);
    for (const hidden of ['ratings', 'support', 'groups', 'room_details']) assert.ok(!editor.includes(`data-permission-section="${hidden}"`), hidden);
    const source = readFileSync(new URL('../src/components/Admin/AdminPermissionsPanel.tsx', import.meta.url), 'utf8');
    assert.match(source, /\{isFounder && permissionsReady && addAdmins && <AddCoFounderSwitch/);
    assert.equal(source.match(/<AddCoFounderSwitch/g)?.length, 2);
  });
});
