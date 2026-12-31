/**
 * Report and block players.
 *  - api/_lib/playerSafety.ts through api/friends.ts: report-player, block-player, unblock-player,
 *    blocked-list (always with the player's session)
 *  - the block stops friend requests (api/friends.ts) and room invites (api/1v1.ts send-invite)
 *  - api/admin.ts 'reports' (any admin), with no more data than needed
 *  - src/lib/playerBlocks.ts, the sheets, the settings page, the dashboard tab
 *  - account deletion with the new foreign keys; SQL 13; no emoji
 * Fully offline (in-memory fake DB):
 *   node --import tsx --experimental-test-module-mocks --test tests/report-block.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// In-memory fake of the Supabase query builder subset used here
// ---------------------------------------------------------------------------
class FakeDb {
  tables: Record<string, Row[]> = {};
  failing = new Set<string>();
  seq = 0;
  log: { table: string; op: string }[] = [];
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private opts: any = null;
  private max = Infinity;
  private head = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  or(expr: string) {
    const parts = expr.match(/and\([^)]*\)|[^,]+/g) || [];
    const preds = parts.map((p) => {
      const conds = (/^and\((.*)\)$/.exec(p)?.[1] ?? p).split(',').map((c) => {
        const [col, , ...rest] = c.split('.');
        return (r: Row) => String(r[col]) === rest.join('.');
      });
      return (r: Row) => conds.every((f) => f(r));
    });
    this.filters.push((r) => preds.some((f) => f(r)));
    return this;
  }
  not() { return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: any) { this.op = 'upsert'; this.payload = d; this.opts = o; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: any; error: any; count?: number } {
    this.db.log.push({ table: this.table, op: this.op });
    if (this.db.failing.has(this.table)) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        if (this.op === 'upsert' && this.opts?.onConflict) {
          const keys = String(this.opts.onConflict).split(',');
          if (all.some((r) => keys.every((k) => String(r[k]) === String(item[k])))) continue;
        }
        const id = this.table === 'player_sessions' ? `sess-${++this.db.seq}`
          : this.table === 'player_reports' ? `00000000-0000-4000-8000-${String(++this.db.seq).padStart(12, '0')}`
          : item.id ?? all.length + 100;
        const row = this.table === 'player_sessions' ? { id, revoked_at: null, revoked_reason: null, ...item }
          : this.table === 'player_reports' ? { id, status: 'new', created_at: new Date().toISOString(), reviewed_at: null, reviewed_by: null, ...item }
          : this.table === 'player_blocks' ? { created_at: new Date().toISOString(), ...item }
          : { id, ...item };
        all.push(row);
        out.push({ ...row });
      }
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: this.head ? null : matched.map((r) => ({ ...r })), error: null, count: matched.length };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  rpc: async () => ({ data: null, error: null }),
  channel: () => ({ send: async () => ({}), subscribe: () => ({}), on() { return this; } }),
  removeChannel: async () => ({}),
};

function mockRes() {
  return {
    statusCode: 200, body: undefined as any,
    setHeader() {}, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
}

let S: typeof import('../api/_lib/playerSession.ts');
let safety: typeof import('../api/_lib/playerSafety.ts');
let jwtLib: typeof import('../api/_lib/jwt.ts');
let friendsHandler: any;
let duelHandler: any;
let adminHandler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  S = await import('../api/_lib/playerSession.ts');
  safety = await import('../api/_lib/playerSafety.ts');
  jwtLib = await import('../api/_lib/jwt.ts');
  friendsHandler = (await import('../api/friends.ts')).default;
  duelHandler = (await import('../api/1v1.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', isBlocked: false, password: 'secret-hash', points: 1 },
    { id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', isBlocked: false, password: 'secret-hash', points: 1 },
    { id: 3, name: 'Carol', username: 'carol', uniquePlayerId: 'MT-CCCC', isBlocked: false, password: 'secret-hash', points: 1 },
  );
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'F', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: false, player_id: 1, revoked_at: null, token_version: 0 },
    { id: 2, username: 'player-3', name: 'A', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, player_id: 3, revoked_at: null, token_version: 0 },
  );
});

const tokenFor = async (id: number) => (await S.issuePlayerSession(id, { db: proxyDb, maxActiveSessions: 5 })).token;
async function call(handler: any, opts: { method?: string; body?: any; query?: any; token?: string | null }) {
  const res = mockRes();
  const headers: Record<string, string> = { 'x-vercel-forwarded-for': '203.0.113.9' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const orig = console.error; const warn = console.warn; const log = console.log;
  console.error = () => {}; console.warn = () => {}; console.log = () => {};
  try {
    await handler({ method: opts.method ?? 'POST', body: opts.body, query: opts.query ?? {}, headers } as any, res);
  } finally { console.error = orig; console.warn = warn; console.log = log; }
  return res;
}
const safetyCall = (action: string, token: string | null, body: Row = {}, method = action === 'blocked-list' ? 'GET' : 'POST') =>
  call(friendsHandler, { method, query: { action }, body: { action, ...body }, token });

// ---------------------------------------------------------------------------
describe('report-player', () => {
  test('needs the player session (401), whatever the body says', async () => {
    const r = await safetyCall('report-player', null, { playerId: 2, reason: 'cheating', reporterId: 1 });
    assert.equal(r.statusCode, 401);
    assert.equal(db.rows('player_reports').length, 0);
  });

  test('the reporter is the session player; nothing of the report comes back', async () => {
    const t = await tokenFor(1);
    const r = await safetyCall('report-player', t, { playerId: 2, reason: 'offensive_name', note: '  bad   name\n\n here ', reporter_id: 3 });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { success: true, message: 'وصل بلاغك للإدارة، شكراً' });
    const [row] = db.rows('player_reports');
    assert.equal(row.reporter_id, 1);
    assert.equal(row.reported_id, 2);
    assert.equal(row.reason, 'offensive_name');
    assert.equal(row.note, 'bad name here');
  });

  test('by unique player id too; an empty note is stored as null', async () => {
    const t = await tokenFor(1);
    const r = await safetyCall('report-player', t, { uniquePlayerId: 'mt-bbbb', reason: 'other', note: '   ' });
    assert.equal(r.statusCode, 200);
    assert.equal(db.rows('player_reports')[0].reported_id, 2);
    assert.equal(db.rows('player_reports')[0].note, null);
  });

  test('refused: self, unknown player, reason outside the list, note over 200', async () => {
    const t = await tokenFor(1);
    assert.equal((await safetyCall('report-player', t, { playerId: 1, reason: 'cheating' })).statusCode, 400);
    assert.equal((await safetyCall('report-player', t, { playerId: 99, reason: 'cheating' })).statusCode, 404);
    assert.equal((await safetyCall('report-player', t, { playerId: 'bob', reason: 'cheating' })).statusCode, 404);
    for (const reason of [undefined, '', 'spam', 'CHEATING', ['cheating']]) {
      assert.equal((await safetyCall('report-player', t, { playerId: 2, reason })).statusCode, 400, String(reason));
    }
    const long = await safetyCall('report-player', t, { playerId: 2, reason: 'other', note: 'x'.repeat(201) });
    assert.equal(long.statusCode, 400);
    assert.equal((await safetyCall('report-player', t, { playerId: 2, reason: 'other', note: 'x'.repeat(200) })).statusCode, 200);
    assert.equal(db.rows('player_reports').length, 1);
  });

  test('a second report on the same player within 24 hours: 409 with a clear message', async () => {
    const t = await tokenFor(1);
    assert.equal((await safetyCall('report-player', t, { playerId: 2, reason: 'cheating' })).statusCode, 200);
    const again = await safetyCall('report-player', t, { playerId: 2, reason: 'other' });
    assert.equal(again.statusCode, 409);
    assert.equal(again.body.error, 'أبلغت عن هذا اللاعب خلال آخر 24 ساعة، وبلاغك قيد المراجعة');
    // Another player, or after 24 hours: fine.
    assert.equal((await safetyCall('report-player', t, { playerId: 3, reason: 'other' })).statusCode, 200);
    db.rows('player_reports')[0].created_at = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    assert.equal((await safetyCall('report-player', t, { playerId: 2, reason: 'other' })).statusCode, 200);
  });

  test('wrong method: 405; a database error: 500 with a plain message', async () => {
    const t = await tokenFor(1);
    assert.equal((await safetyCall('report-player', t, { playerId: 2, reason: 'cheating' }, 'GET')).statusCode, 405);
    db.failing.add('player_reports');
    const r = await safetyCall('report-player', t, { playerId: 2, reason: 'cheating' });
    assert.deepEqual([r.statusCode, r.body], [500, { error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' }]);
  });
});

describe('block-player, unblock-player, blocked-list', () => {
  test('block: removes friendships and pending requests both ways, then the row (twice is fine)', async () => {
    db.rows('friendships').push(
      { id: 11, user_id: '1', friend_id: '2', status: 'ACCEPTED' },
      { id: 12, user_id: '2', friend_id: '1', status: 'PENDING' },
      { id: 13, user_id: '1', friend_id: '3', status: 'ACCEPTED' },
    );
    const t = await tokenFor(1);
    const r = await safetyCall('block-player', t, { playerId: 2 });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(db.rows('friendships').map((f) => f.id), [13]);
    assert.deepEqual(db.rows('player_blocks').map((b) => [b.blocker_id, b.blocked_id]), [[1, 2]]);
    assert.equal((await safetyCall('block-player', t, { playerId: 2 })).statusCode, 200);
    assert.equal(db.rows('player_blocks').length, 1);
  });

  test('block: no session 401, self 400, unknown 404', async () => {
    assert.equal((await safetyCall('block-player', null, { playerId: 2 })).statusCode, 401);
    const t = await tokenFor(1);
    assert.equal((await safetyCall('block-player', t, { playerId: 1 })).statusCode, 400);
    assert.equal((await safetyCall('block-player', t, { playerId: 42 })).statusCode, 404);
    assert.equal(db.rows('player_blocks').length, 0);
  });

  test('blocked-list: only my blocks, only id, name, username, unique id and when', async () => {
    db.rows('player_blocks').push({ blocker_id: 1, blocked_id: 2, created_at: '2026-12-01T00:00:00Z' }, { blocker_id: 3, blocked_id: 1, created_at: '2026-12-01T00:00:00Z' });
    const r = await safetyCall('blocked-list', await tokenFor(1));
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.body, { blocked: [{ id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', blockedAt: '2026-12-01T00:00:00Z' }] });
    assert.equal((await safetyCall('blocked-list', null)).statusCode, 401);
    assert.equal((await safetyCall('blocked-list', await tokenFor(1), {}, 'POST')).statusCode, 405);
  });

  test('unblock: removes only my row', async () => {
    db.rows('player_blocks').push({ blocker_id: 1, blocked_id: 2 }, { blocker_id: 2, blocked_id: 1 });
    const r = await safetyCall('unblock-player', await tokenFor(1), { playerId: 2 });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(db.rows('player_blocks'), [{ blocker_id: 2, blocked_id: 1 }]);
  });
});

describe('the block is enforced on the server', () => {
  const REFUSAL = 'لا يمكن إرسال الطلب';

  test('friend request: refused both ways with a plain message, nothing written', async () => {
    db.rows('player_blocks').push({ blocker_id: 2, blocked_id: 1 });
    for (const [from, to] of [[1, 2], [2, 1]]) {
      const r = await call(friendsHandler, { body: { action: 'send-request', requesterId: from, targetId: to }, token: await tokenFor(from) });
      assert.deepEqual([r.statusCode, r.body], [403, { error: REFUSAL }]);
      assert.ok(!JSON.stringify(r.body).includes('حظر'));
    }
    assert.equal(db.rows('friendships').length, 0);
    assert.equal(db.rows('notifications').length, 0);
    // Not blocked: works as before.
    const ok = await call(friendsHandler, { body: { action: 'send-request', requesterId: 1, targetId: 3 }, token: await tokenFor(1) });
    assert.equal(ok.statusCode, 200);
  });

  test('room invite check (send-invite): refused both ways, the same plain message', async () => {
    db.rows('player_blocks').push({ blocker_id: 1, blocked_id: 2 });
    for (const [from, to] of [[1, 2], [2, 1]]) {
      const r = await call(duelHandler, { body: { action: 'send-invite', senderId: String(from), receiverId: String(to) } });
      assert.deepEqual([r.statusCode, r.body], [403, { message: REFUSAL }]);
    }
    const ok = await call(duelHandler, { body: { action: 'send-invite', senderId: '1', receiverId: '3' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(db.rows('notifications').length, 0);
  });

  test('before SQL 13 (no table): requests go on as before', async () => {
    db.failing.add('player_blocks');
    const r = await call(friendsHandler, { body: { action: 'send-request', requesterId: 1, targetId: 2 }, token: await tokenFor(1) });
    assert.equal(r.statusCode, 200);
    assert.equal(await safety.isBlockedBetween(1, 2), false);
  });

  test('isBlockedBetween: either direction, ignores bad ids and self', async () => {
    db.rows('player_blocks').push({ blocker_id: 3, blocked_id: 1 });
    assert.equal(await safety.isBlockedBetween(1, 3), true);
    assert.equal(await safety.isBlockedBetween('3', '1'), true);
    assert.equal(await safety.isBlockedBetween(1, 2), false);
    assert.equal(await safety.isBlockedBetween(1, 1), false);
    assert.equal(await safety.isBlockedBetween('alice', 3), false);
  });

  test('the client stops on the refusal (no invite is broadcast)', () => {
    const page = read('src/pages/GroupWaitingPage.tsx');
    const i = page.indexOf('if (checkRes.status === 403)');
    assert.ok(i > 0 && i < page.indexOf('friendsRealtimeService.sendRoomInvite('));
    assert.match(page.slice(i, i + 300), /return;/);
  });

  test('friends.ts sends the four actions to playerSafety before its old gate', () => {
    const src = read('api/friends.ts');
    const routed = src.indexOf('if (SAFETY_ACTIONS.has(action)) return handleSafetyAction(action, req, res);');
    assert.ok(routed > 0 && routed < src.indexOf('if (await rejectUnlistedAction('));
    assert.deepEqual([...safety.SAFETY_ACTIONS].sort(), ['block-player', 'blocked-list', 'mark-reports-seen', 'my-reports', 'report-player', 'unblock-player']);
  });
});

describe('admin: reports', () => {
  const tok = (id: number, role: string) => jwtLib.signAdminToken({ adminId: id, role, tv: 0 }, '1h');
  const seedReports = () => {
    db.rows('player_reports').push(
      { id: '11111111-1111-4111-8111-111111111111', reporter_id: 1, reported_id: 2, reason: 'cheating', note: 'n', status: 'new', created_at: '2026-12-10T10:00:00Z', reviewed_at: null, reviewed_by: null },
      { id: '22222222-2222-4222-8222-222222222222', reporter_id: null, reported_id: 3, reason: 'other', note: null, status: 'dismissed', created_at: '2026-12-09T10:00:00Z', reviewed_at: '2026-12-09T11:00:00Z', reviewed_by: 1 },
    );
  };

  test('any admin adminAuth accepts (an ADMIN too); no token 401', async () => {
    seedReports();
    assert.equal((await call(adminHandler, { method: 'GET', query: { action: 'reports' } })).statusCode, 401);
    for (const t of [tok(1, 'FOUNDER'), tok(2, 'ADMIN')]) {
      const r = await call(adminHandler, { method: 'GET', query: { action: 'reports' }, token: t });
      assert.equal(r.statusCode, 200);
    }
  });

  test('hidden by the founder: in no list and no number of the others; the rest keep their numbers', async () => {
    seedReports();
    const hidden = '11111111-1111-4111-8111-111111111111';
    const list = async (t: string) => (await call(adminHandler, { method: 'GET', query: { action: 'reports' }, token: t })).body;
    const hide = (t: string) => call(adminHandler, { method: 'POST', query: { action: 'reports' }, token: t, body: { op: 'report-hide', reportId: hidden, hidden: true } });
    assert.equal((await hide(tok(2, 'ADMIN'))).statusCode, 403);
    assert.equal((await hide(tok(1, 'FOUNDER'))).statusCode, 200);
    const [theirs, mine] = [await list(tok(2, 'ADMIN')), await list(tok(1, 'FOUNDER'))];
    assert.deepEqual([theirs.newCount, theirs.reports.map((r: Row) => [r.id.slice(0, 4), r.reportNumber])], [0, [['2222', 1]]]);
    assert.deepEqual([mine.newCount, mine.reports.map((r: Row) => [r.reportNumber, r.hidden])], [1, [[2, true], [1, undefined]]]);
    assert.equal(db.rows('player_reports').length, 2);
  });

  test('the list: newest first, @username and names, and nothing more than needed', async () => {
    seedReports();
    const r = await call(adminHandler, { method: 'GET', query: { action: 'reports' }, token: tok(2, 'ADMIN') });
    assert.equal(r.body.newCount, 1);
    assert.deepEqual(Object.keys(r.body).sort(), ['newCount', 'reports']);
    const [first, second] = r.body.reports;
    assert.deepEqual(first, {
      id: '11111111-1111-4111-8111-111111111111', reportNumber: 2, reason: 'cheating', note: 'n', status: 'new',
      createdAt: '2026-12-10T10:00:00Z', reviewedAt: null,
      reporter: { id: 1, name: 'Alice', username: 'alice' },
      reported: { id: 2, name: 'Bob', username: 'bob', isBlocked: false },
    });
    assert.equal(second.reporter, null, 'a deleted reporter shows as nobody');
    const text = JSON.stringify(r.body);
    for (const leak of ['password', 'secret-hash', 'reviewed_by', 'reviewedBy', 'points', 'uniquePlayerId', 'MT-']) assert.ok(!text.includes(leak), leak);
  });

  test('review: status, reviewed_at and reviewed_by from the token\'s admin row', async () => {
    seedReports();
    const id = '11111111-1111-4111-8111-111111111111';
    const r = await call(adminHandler, { method: 'POST', query: { action: 'reports' }, body: { reportId: id, status: 'reviewed', reviewed_by: 99 }, token: tok(2, 'ADMIN') });
    assert.equal(r.statusCode, 200);
    const row = db.rows('player_reports').find((x) => x.id === id)!;
    assert.equal(row.status, 'reviewed');
    assert.equal(row.reviewed_by, 2);
    assert.ok(row.reviewed_at);
    assert.deepEqual(Object.keys(r.body).sort(), ['id', 'reviewedAt', 'status']);
  });

  test('review refused: bad status, bad id (400), unknown report (404), wrong method (405)', async () => {
    seedReports();
    const t = tok(1, 'FOUNDER');
    for (const body of [{ reportId: '11111111-1111-4111-8111-111111111111', status: 'new' }, { reportId: 'x', status: 'reviewed' }, {}]) {
      assert.equal((await call(adminHandler, { method: 'POST', query: { action: 'reports' }, body, token: t })).statusCode, 400);
    }
    assert.equal((await call(adminHandler, { method: 'POST', query: { action: 'reports' }, body: { reportId: '33333333-3333-4333-8333-333333333333', status: 'dismissed' }, token: t })).statusCode, 404);
    assert.equal((await call(adminHandler, { method: 'DELETE', query: { action: 'reports' }, token: t })).statusCode, 405);
  });

  test('blocking the reported player stays with the users action and its rule', () => {
    const api = read('api/admin.ts');
    assert.match(api, /if \(action === 'users' && !canManageUsers\)/);
    const panel = read('src/components/Admin/ReportsPanel.tsx');
    assert.match(panel, /fetch\('\/api\/admin\?action=users'/);
    assert.match(panel, /subAction: 'toggle-block', id: target\.id, isBlocked: true/);
  });
});

describe('account deletion with the new tables', () => {
  test('SQL: the deleted player\'s blocks and the reports about them go (CASCADE); their own reports lose the id (SET NULL)', () => {
    const sql = read('supabase/hotfix/13-reports-blocks.sql');
    assert.match(sql, /reporter_id integer\s+REFERENCES public\.players\(id\) ON DELETE SET NULL/);
    assert.match(sql, /reported_id integer\s+NOT NULL REFERENCES public\.players\(id\) ON DELETE CASCADE/);
    assert.match(sql, /blocker_id integer\s+NOT NULL REFERENCES public\.players\(id\) ON DELETE CASCADE/);
    assert.match(sql, /blocked_id integer\s+NOT NULL REFERENCES public\.players\(id\) ON DELETE CASCADE/);
    assert.match(sql, /reviewed_by integer\s+REFERENCES public\.admins\(id\) ON DELETE SET NULL/);
  });

  test('cleanupPlayerData touches neither table, and the players row is still deleted last', async () => {
    const { cleanupPlayerData } = await import('../api/_lib/accountDeletion.ts');
    await cleanupPlayerData(proxyDb, { id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB' } as any);
    assert.ok(!db.log.some((c) => c.table === 'player_reports' || c.table === 'player_blocks'));
    const sched = read('api/_lib/scheduledDeletion.ts');
    const permBlock = sched.slice(sched.indexOf('export async function permanentlyDeletePlayer'));
    assert.ok(permBlock.indexOf('cleanupPlayerData(db, player, options)') < permBlock.indexOf(".from('players')"));
  });
});

describe('SQL 13 and its rollback', () => {
  const sql = read('supabase/hotfix/13-reports-blocks.sql');
  const rb = read('supabase/hotfix/13-rollback.sql');
  test('IF NOT EXISTS, in a transaction, the checks, server only', () => {
    assert.match(sql, /BEGIN;[\s\S]*COMMIT;/);
    assert.equal((sql.match(/CREATE TABLE IF NOT EXISTS/g) || []).length, 2);
    assert.equal((sql.match(/CREATE INDEX IF NOT EXISTS/g) || []).length, 3);
    assert.match(sql, /CHECK \(reason IN \('offensive_name', 'offensive_behavior', 'cheating', 'other'\)\)/);
    assert.match(sql, /CHECK \(note IS NULL OR char_length\(note\) <= 200\)/);
    assert.match(sql, /CHECK \(status IN \('new', 'reviewed', 'dismissed'\)\)/);
    assert.match(sql, /status      text        NOT NULL DEFAULT 'new'/);
    assert.match(sql, /PRIMARY KEY \(blocker_id, blocked_id\)/);
    assert.match(sql, /CHECK \(blocker_id <> blocked_id\)/);
    assert.match(sql, /ON public\.player_reports \(status, created_at DESC\)/);
    assert.match(sql, /ON public\.player_reports \(reporter_id, reported_id, created_at\)/);
    assert.match(sql, /ON public\.player_blocks \(blocked_id\)/);
    for (const t of ['player_reports', 'player_blocks']) {
      assert.match(sql, new RegExp(`ALTER TABLE public\\.${t}\\s+ENABLE ROW LEVEL SECURITY`));
      assert.match(sql, new RegExp(`REVOKE ALL ON public\\.${t}\\s+FROM PUBLIC;`));
      assert.match(sql, new RegExp(`REVOKE ALL ON public\\.${t}\\s+FROM anon, authenticated;`));
    }
    assert.doesNotMatch(sql, /CREATE POLICY|GRANT /);
    assert.match(sql, /^SELECT /m);
  });
  test('rollback: IF EXISTS, in a transaction, with a check before and after', () => {
    assert.match(rb, /BEGIN;\s*\n\s*DROP TABLE IF EXISTS public\.player_reports;\s*\nDROP TABLE IF EXISTS public\.player_blocks;\s*\n\s*COMMIT;/);
    assert.equal((rb.match(/to_regclass/g) || []).length, 4);
  });
});

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------
describe('src/lib/playerBlocks.ts', () => {
  test('matching blocked players by id, unique id or username', async () => {
    const L = await import('../src/lib/playerBlocks.ts');
    const blocked = [{ id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB' }];
    assert.equal(L.isBlockedPlayer({ id: 2 }, blocked), true);
    assert.equal(L.isBlockedPlayer({ id: '2' }, blocked), true);
    assert.equal(L.isBlockedPlayer({ username: '@BOB' }, blocked), true);
    assert.equal(L.isBlockedPlayer({ uniquePlayerId: 'mt-bbbb' }, blocked), true);
    assert.equal(L.isBlockedPlayer({ id: 3, username: 'carol' }, blocked), false);
    assert.equal(L.isBlockedPlayer({ id: 2 }, []), false);
    assert.deepEqual(L.withoutBlocked([{ id: 1 }, { id: 2 }, { username: 'bob' }], blocked), [{ id: 1 }]);
    assert.equal(L.isInviteFromBlocked({ senderId: 2 }, blocked), true);
    assert.equal(L.isInviteFromBlocked({ hostUsername: 'bob' }, blocked), true);
    assert.equal(L.isInviteFromBlocked({ senderId: 3, hostUsername: 'carol' }, blocked), false);
  });

  test('texts: the block confirmation and the thanks', async () => {
    const L = await import('../src/lib/playerBlocks.ts');
    assert.equal(L.blockConfirmText('@bob'), 'حظر @bob؟ لن يتمكن من إرسال طلبات صداقة أو دعوات لك، وسيُزال من أصدقائك.');
    assert.equal(L.REPORT_SENT_MESSAGE, 'وصل بلاغك للإدارة، شكراً');
    assert.deepEqual(L.REPORT_REASON_OPTIONS.map((o) => o.label), ['اسم مسيء', 'سلوك مسيء', 'غش', 'أخرى']);
  });

  test('requests: the right action and body; the note is cleaned and cut to 200', async () => {
    const L = await import('../src/lib/playerBlocks.ts');
    const sent: any[] = [];
    const fake = (async (url: string, init?: any) => {
      sent.push({ url, init });
      return new Response(JSON.stringify({ success: true, message: 'ok' }), { status: 200 });
    }) as typeof fetch;
    assert.deepEqual(await L.reportPlayer(2, 'cheating', `  a   b \n ${'x'.repeat(300)}`, fake), { ok: true, message: 'ok' });
    const body = JSON.parse(sent[0].init.body);
    assert.equal(sent[0].url, '/api/friends?action=report-player');
    assert.equal(body.playerId, 2);
    assert.equal(body.reason, 'cheating');
    assert.equal(body.note.length, 200);
    assert.ok(body.note.startsWith('a b x'));
    await L.blockPlayer(2, fake);
    await L.unblockPlayer(2, fake);
    assert.deepEqual(sent.slice(1).map((s) => s.url), ['/api/friends?action=block-player', '/api/friends?action=unblock-player']);
  });

  test('errors: the server message, or the network message', async () => {
    const L = await import('../src/lib/playerBlocks.ts');
    const r409 = (async () => new Response(JSON.stringify({ error: 'مكرر' }), { status: 409 })) as unknown as typeof fetch;
    assert.deepEqual(await L.blockPlayer(2, r409), { ok: false, message: 'مكرر' });
    const down = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    assert.deepEqual(await L.blockPlayer(2, down), { ok: false, message: L.NETWORK_ERROR });
  });

  test('blocked list: parsed, or null to keep the old one', async () => {
    const L = await import('../src/lib/playerBlocks.ts');
    const ok = (async () => new Response(JSON.stringify({ blocked: [{ id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', blockedAt: 't' }, { id: 'x' }] }), { status: 200 })) as unknown as typeof fetch;
    assert.deepEqual(await L.fetchBlockedPlayers(ok), [{ id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', blockedAt: 't' }]);
    const bad = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
    assert.equal(await L.fetchBlockedPlayers(bad), null);
  });
});

describe('the screens', () => {
  test('report sheet: four reasons, a 200 counter, send; no browser alert or confirm', async () => {
    const { ReportSheet, BlockSheet } = await import('../src/components/profile/PlayerSafetySheets.tsx');
    const out = renderToStaticMarkup(React.createElement(ReportSheet, { target: { id: 2, username: 'bob' }, onClose: () => {} }));
    for (const t of ['اسم مسيء', 'سلوك مسيء', 'غش', 'أخرى', '0/200', 'إرسال البلاغ', 'إبلاغ عن @bob']) assert.ok(out.includes(t), t);
    const block = renderToStaticMarkup(React.createElement(BlockSheet, { target: { id: 2, username: 'bob' }, isBlocked: false, onClose: () => {}, onChanged: () => {} }));
    assert.ok(block.includes('حظر @bob؟ لن يتمكن من إرسال طلبات صداقة أو دعوات لك، وسيُزال من أصدقائك.'));
    const unblock = renderToStaticMarkup(React.createElement(BlockSheet, { target: { id: 2, username: 'bob' }, isBlocked: true, onClose: () => {}, onChanged: () => {} }));
    assert.ok(unblock.includes('إلغاء الحظر'));
    const src = read('src/components/profile/PlayerSafetySheets.tsx');
    assert.doesNotMatch(src, /\balert\(|\bconfirm\(|window\.confirm/);
  });

  test('profile: report and block only for another player, "إلغاء الحظر" when blocked', () => {
    const src = read('src/components/profile/PublicProfileModal.tsx');
    assert.match(src, /const canReportOrBlock = !isSelf && !loading && Number\.isSafeInteger\(safetyTargetId\) && safetyTargetId > 0;/);
    assert.match(src, /\{canReportOrBlock && \(\s*<div className="grid grid-cols-2 gap-2 mt-2" data-profile-safety>/);
    assert.match(src, /<Flag className="w-4 h-4 shrink-0" aria-hidden="true" \/>\s*<span>إبلاغ<\/span>/);
    assert.match(src, /<Ban className="w-4 h-4 shrink-0" aria-hidden="true" \/>\s*<span>\{isTargetBlocked \? 'إلغاء الحظر' : 'حظر'\}<\/span>/);
  });

  test('settings: "اللاعبون المحظورون" in the account group, empty state, unblock rows', async () => {
    const { SETTINGS_PAGE_TITLES } = await import('../src/components/Settings/SettingsMenu.tsx');
    assert.equal(SETTINGS_PAGE_TITLES.blocked, 'اللاعبون المحظورون');
    const { BlockedPlayersList, BLOCKED_EMPTY_TEXT } = await import('../src/components/Settings/BlockedPlayersPage.tsx');
    const empty = renderToStaticMarkup(React.createElement(BlockedPlayersList, { players: [], loading: false, busyId: null, error: null, onUnblock: () => {} }));
    assert.ok(empty.includes(BLOCKED_EMPTY_TEXT));
    assert.equal(BLOCKED_EMPTY_TEXT, 'لا يوجد لاعبون محظورون');
    const list = renderToStaticMarkup(React.createElement(BlockedPlayersList, {
      players: [{ id: 2, name: 'Bob', username: 'bob', uniquePlayerId: null }], loading: false, busyId: null, error: null, onUnblock: () => {},
    }));
    for (const t of ['Bob', '@bob', 'إلغاء الحظر', 'data-unblock="2"']) assert.ok(list.includes(t), t);
    const view = read('src/components/Settings/SettingsView.tsx');
    assert.match(view, /\{page === 'blocked' && \(\s*<SettingsSubPage page="blocked" onBack=\{\(\) => openPage\('main'\)\}>\s*<BlockedPlayersPage \/>/);
  });

  test('context: the list is read at login and after each change; invites and lists use it', () => {
    const ctx = read('src/contexts/AppContext.tsx');
    assert.match(ctx, /if \(playerId\) void refreshBlockedPlayers\(\);/);
    assert.equal((ctx.match(/if \(isInviteFromBlocked\(invite, blockedPlayersRef\.current\)\) return;/g) || []).length, 2);
    assert.match(ctx, /blockedPlayers, setBlockedPlayers, refreshBlockedPlayers,/);
    assert.match(read('src/components/friends/FriendsModal.tsx'), /const shownFriends = withoutBlocked\(friendsList, blockedPlayers\);/);
    assert.match(read('src/pages/GroupWaitingPage.tsx'), /const onlineFriends = withoutBlocked\(friendsList, app\?\.blockedPlayers \|\| \[\]\)\.filter/);
    assert.match(read('src/components/LiveReactionsOverlay.tsx'), /if \(isBlockedPlayer\(\{ id: newRecord\.sender_id, username: newRecord\.sender_id \}, blockedRef\.current\)\) return;/);
  });

  test('dashboard: the reports tab for every admin, with the new count; cards and actions', async () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.match(dash, /data-admin-tab="reports"/);
    assert.match(dash, /<ReportsPanel isFounder=\{isCurrentUserFounder\} canHandle=\{allows\('reports', 'handle'\)\} token=\{token\} canManageUsers=\{canManageUsersTab\} askConfirm=\{showConfirm\} onNewCount=\{setReportsNewCount\} \/>/);
    const { ReportCard } = await import('../src/components/Admin/ReportsPanel.tsx');
    const report = {
      id: 'r1', reason: 'offensive_name', note: 'note text', status: 'new' as const, createdAt: '2026-12-10T10:00:00Z', reviewedAt: null,
      reporter: { id: 1, name: 'Alice', username: 'alice' }, reported: { id: 2, name: 'Bob', username: 'bob', isBlocked: false },
    };
    const withBlock = renderToStaticMarkup(React.createElement(ReportCard, { report, canManageUsers: true, busy: false, onReply: () => {}, onBlock: () => {} }));
    for (const t of ['اسم مسيء', 'note text', '@alice', '@bob', 'جديد', 'تمت المراجعة', 'حظر اللاعب']) assert.ok(withBlock.includes(t), t);
    const without = renderToStaticMarkup(React.createElement(ReportCard, { report, canManageUsers: false, busy: false, onReply: () => {}, onBlock: () => {} }));
    assert.ok(!without.includes('حظر اللاعب'));
    const done = renderToStaticMarkup(React.createElement(ReportCard, { report: { ...report, status: 'dismissed' as const }, canManageUsers: false, busy: false, onReply: () => {}, onBlock: () => {} }));
    assert.ok(done.includes('تم التجاهل') && !done.includes('data-report-action'));
    // Loads on open and on "تحديث" only: the load depends on the token alone.
    const panel = read('src/components/Admin/ReportsPanel.tsx');
    assert.match(panel, /\}, \[token\]\);\s*\n\s*useEffect\(\(\) => \{ void load\(\); \}, \[load\]\);/);
    assert.doesNotMatch(panel, /\balert\(|window\.confirm|\bconfirm\(['"`]/);
  });
});

test('no emoji in the new and changed files', () => {
  const files = [
    // api/friends.ts is left out: its profile answer has old icon emojis (not changed here).
    'api/_lib/playerSafety.ts', 'api/admin.ts',
    'src/lib/playerBlocks.ts', 'src/components/profile/PlayerSafetySheets.tsx',
    'src/components/Settings/BlockedPlayersPage.tsx', 'src/components/Settings/SettingsMenu.tsx', 'src/components/Admin/ReportsPanel.tsx',
    'src/components/PrivacyPolicy.tsx', 'src/components/TermsOfUse.tsx',
    'supabase/hotfix/13-reports-blocks.sql', 'supabase/hotfix/13-rollback.sql', 'tests/report-block.test.ts',
  ];
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
  for (const f of files) assert.doesNotMatch(read(f), EMOJI, f);
  // The profile window still has old certificate icons; the friend and safety buttons have none.
  const profile = read('src/components/profile/PublicProfileModal.tsx');
  const buttons = profile.slice(profile.indexOf('{/* Friendship Action Buttons'), profile.indexOf('{/* النافذة المنبثقة المستقلة'));
  assert.ok(buttons.length > 1000);
  assert.doesNotMatch(buttons, EMOJI);
});
