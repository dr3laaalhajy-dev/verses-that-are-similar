/**
 * The admin's free streak restore in "إدارة المستخدمين" (api/_lib/adminStreak.ts).
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-streak-restore.test.ts
 */
import { test, mock, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { applyDailyActivity } from '../api/_lib/streakDay.ts';

type Row = Record<string, any>;
const NOW = Date.parse('2027-05-20T12:00:00Z');
const TODAY = '2027-05-20';
const YESTERDAY = '2027-05-19';

let tables: Record<string, Row[]> = {};
let failing = new Set<string>();
/** Runs once between the read and the write of a player. */
let meanwhile: (() => void) | null = null;

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op = 'select';
  private payload: any;
  constructor(private table: string) {}
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  private run(): any {
    if (failing.has(this.table)) return { data: null, error: { code: 'XX000' } };
    const all = (tables[this.table] ||= []);
    if (this.op === 'insert') { all.push(this.payload); return { data: [this.payload], error: null }; }
    if (this.op === 'update' && meanwhile) { meanwhile(); meanwhile = null; }
    const found = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    return { data: found.map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

let handler: any;
const token = (adminId: number, role: string, tv = 0) => signAdminToken({ adminId, role, tv }, '1h');
const founder = () => token(1, 'FOUNDER');
async function call(method: string, t: string | undefined, query: Row, body: Row = {}) {
  const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
  await handler({ method, query: { action: 'users', ...query }, headers: t ? { authorization: `Bearer ${t}` } : {}, body }, res);
  return res;
}
const restore = (streak: any, t: string | undefined = founder(), id = 10) => call('POST', t, {}, { subAction: 'restore-streak', id, streak });
const view = async () => (await call('GET', founder(), { streakOf: '10' })).body;
const player = () => tables.players[0];
const logs = () => tables.admin_activity_logs || [];
const set = (streak: number, lastStreakDay: string | null, bestStreak: number) => Object.assign(player(), { streak, lastStreakDay, bestStreak });

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = { from: (t: string) => new Query(t) };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  handler = (await import('../api/admin.ts')).default;
});
after(() => mock.timers.reset());

beforeEach(() => {
  failing = new Set();
  meanwhile = null;
  const admin = { revoked_at: null, token_version: 0 };
  tables = {
    admins: [
      { ...admin, id: 1, username: 'f', name: 'المؤسس', role: 'FOUNDER', player_id: 1 },
      { ...admin, id: 2, username: 'c', name: 'مساعد', role: 'CO_FOUNDER', canManageUsers: true, player_id: 2 },
      { ...admin, id: 3, username: 'd', name: 'مساعد', role: 'CO_FOUNDER', canManageUsers: false, player_id: 3 },
      { ...admin, id: 4, username: 'a', name: 'مشرف', role: 'ADMIN', player_id: 4 },
      { ...admin, id: 5, username: 'r', name: 'سابق', role: 'FOUNDER', player_id: 5, revoked_at: '2027-01-01' },
    ],
    // Broken long ago: 9 days kept, 12 the best.
    players: [{ id: 10, name: 'سالم', username: 'salem', points: 20, cups: 3, updatedAt: 'before', streak: 9, lastStreakDay: '2027-05-01', bestStreak: 12 }],
  };
});

describe('who may restore', () => {
  test('only the permission that edits points and cups; anyone else changes nothing', async () => {
    const saved = { ...player() };
    for (const [t, status] of [
      [undefined, 401], ['x.y.z', 401], [token(5, 'FOUNDER'), 401], [token(1, 'FOUNDER', 9), 401],
      [token(3, 'CO_FOUNDER'), 403], [token(4, 'ADMIN'), 403],
    ] as const) {
      assert.equal((await restoreAs(t, 9)).statusCode, status);
      assert.equal((await call('GET', t, { streakOf: '10' })).statusCode, status);
    }
    failing.add('admins');
    assert.equal((await restore(9)).statusCode, 401);
    assert.deepEqual(player(), saved);
    failing.clear();
    assert.equal((await restore(9, token(2, 'CO_FOUNDER'))).statusCode, 200);
  });
  const restoreAs = (t: string | undefined, streak: number) => call('POST', t, {}, { subAction: 'restore-streak', id: 10, streak });
});

describe('what the window shows', () => {
  test('a broken streak: 0, with the number kept as the suggestion', async () => {
    assert.deepEqual(await view(), { streak: 0, bestStreak: 12, lastStreakDay: '2027-05-01', doneToday: false, canRestore: true, suggested: 9 });
  });
  test('started again after the break: the number is gone, so the best one is suggested', async () => {
    set(1, TODAY, 12);
    assert.deepEqual(await view(), { streak: 1, bestStreak: 12, lastStreakDay: TODAY, doneToday: true, canRestore: true, suggested: 12 });
  });
  test('nothing to restore: at the best already, or never had one', async () => {
    set(12, YESTERDAY, 12);
    assert.equal((await view()).canRestore, false);
    set(0, null, 0);
    assert.equal((await view()).canRestore, false);
  });
});

describe('the restore', () => {
  test('not done today: the last day is yesterday, and today adds one', async () => {
    const res = await restore(9);
    assert.equal(res.statusCode, 200);
    assert.deepEqual([player().streak, player().lastStreakDay, player().bestStreak], [9, YESTERDAY, 12]);
    assert.equal(res.body.streak.streak, 9);
    assert.equal(applyDailyActivity(player().streak, player().lastStreakDay, TODAY, NOW).streak, 10);
  });
  test('done today: today stays counted, and tomorrow adds one', async () => {
    set(1, TODAY, 12);
    assert.equal((await restore(12)).statusCode, 200);
    assert.deepEqual([player().streak, player().lastStreakDay], [12, TODAY]);
    assert.equal(applyDailyActivity(12, TODAY, TODAY, NOW).changed, false);
    assert.equal(applyDailyActivity(12, TODAY, '2027-05-21', NOW + 86400000).streak, 13);
  });
  test('the day is the one of Makkah', async () => {
    mock.timers.setTime(Date.parse('2027-05-20T21:30:00Z')); // 00:30 on the 21st
    try {
      await restore(9);
      assert.equal(player().lastStreakDay, TODAY);
    } finally {
      mock.timers.setTime(NOW);
    }
  });
  test('a player with no last day', async () => {
    set(0, null, 5);
    assert.equal((await restore(5)).statusCode, 200);
    assert.deepEqual([player().streak, player().lastStreakDay], [5, YESTERDAY]);
  });
  test('free, and nothing else changes; the best is never lowered', async () => {
    await restore(4);
    const { streak, lastStreakDay, ...rest } = player();
    assert.equal(streak, 4);
    assert.deepEqual(rest, { id: 10, name: 'سالم', username: 'salem', points: 20, cups: 3, updatedAt: 'before', bestStreak: 12 });
    set(15, '2027-05-01', 12); // a stored number above the best column
    await restore(3);
    assert.equal(player().bestStreak, 15);
  });
  test('above the best, or not a whole number: refused', async () => {
    const saved = { ...player() };
    for (const v of [13, 0, -1, 2.5, '9', null, undefined, NaN]) assert.equal((await restore(v)).statusCode, 400, String(v));
    assert.deepEqual(player(), saved);
    assert.equal(logs().length, 0);
  });
  test('nothing to restore, or not above the current one: refused', async () => {
    set(12, YESTERDAY, 12);
    assert.equal((await restore(12)).statusCode, 409);
    set(5, YESTERDAY, 12);
    for (const v of [5, 3]) assert.equal((await restore(v)).statusCode, 409);
    assert.equal(player().streak, 5);
    assert.equal((await restore(9, founder(), 999)).statusCode, 404);
  });
  test('two presses: one restore and one line in the log', async () => {
    const both = await Promise.all([restore(9), restore(9)]);
    assert.deepEqual(both.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal((await restore(9)).statusCode, 409);
    assert.equal(logs().length, 1);
  });
  test("a challenge done meanwhile is not overwritten", async () => {
    meanwhile = () => set(1, TODAY, 12);
    assert.equal((await restore(9)).statusCode, 409);
    assert.deepEqual([player().streak, player().lastStreakDay], [1, TODAY]);
    assert.equal(logs().length, 0);
  });
});

test('the log: the admin, the player, before and after', async () => {
  await restore(9);
  const [log] = logs();
  assert.deepEqual([log.actor_admin_id, log.actor_name, log.action, log.target_type, log.target_id, log.target_name],
    [1, 'المؤسس', 'restore_player_streak', 'player', '10', 'سالم']);
  assert.match(log.summary, /المؤسس.*سالم من 0 إلى 9/);
  assert.deepEqual(log.details.changes, [
    { field: 'streak', label: 'الستريك', from: '0', to: '9' },
    { field: 'lastStreakDay', label: 'آخر يوم حل', from: '2027-05-01', to: YESTERDAY },
  ]);
});

test('the window: the app\'s own confirmation, outside the edit form', () => {
  const read = (p: string) => readFileSync(new URL(`../src/components/Admin/${p}`, import.meta.url), 'utf8');
  const panel = read('PlayerStreakAdmin.tsx');
  assert.match(panel, /<ConfirmModal/);
  assert.doesNotMatch(panel, /\b(window\.)?(confirm|alert)\(/);
  assert.match(read('AdminDashboard.tsx'), /<\/form>\s*<PlayerStreakAdmin/);
});
