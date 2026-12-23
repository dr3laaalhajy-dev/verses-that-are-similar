/**
 * Lost streaks: the player's gift notification, the admins' list, and the daily notice.
 * api/_lib/lostStreaks.ts, streakGift.ts, inAppNotification.ts; src/components/Admin/StatsLostStreaks.tsx.
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/lost-streaks.test.ts
 */
import { test, mock, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { getNotificationTargetRoute, isNotificationAllowedByPreferences } from '../src/lib/notificationRouting.ts';

type Row = Record<string, any>;
const NOW = Date.parse('2027-05-20T12:00:00Z'); // today 20 May: a streak of 18 May was lost on the 19th
let tables: Record<string, Row[]> = {};
let failing = new Set<string>();
let noTargetColumn = false;

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private sorts: [string, boolean][] = [];
  private max = Infinity;
  private op = 'select';
  private payload: any;
  constructor(private table: string) {}
  select() { return this; }
  private keep(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  eq(c: string, v: any) { return this.keep((r) => String(r[c]) === String(v)); }
  is(c: string, v: any) { return this.keep((r) => (r[c] ?? null) === v); }
  gte(c: string, v: any) { return this.keep((r) => r[c] != null && r[c] >= v); }
  lte(c: string, v: any) { return this.keep((r) => r[c] != null && r[c] <= v); }
  order(c: string, o: any) { this.sorts.push([c, o?.ascending !== false]); return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  private run(): any {
    if (failing.has(this.table)) return { data: null, error: { code: 'XX000' } };
    const all = (tables[this.table] ||= []);
    if (noTargetColumn && 'target_url' in (this.payload || {})) return { data: null, error: { code: 'PGRST204' } };
    if (this.op === 'insert') { const row = { created_at: new Date().toISOString(), ...this.payload }; all.push(row); return { data: [row], error: null }; }
    const found = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    found.sort((a, b) => { for (const [c, up] of this.sorts) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (up ? 1 : -1); return 0; });
    return { data: found.slice(0, this.max).map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

let admin: any, cron: any, copy: any, gift: any, view: any;
const secret = process.env.CRON_SECRET;
const response = () => ({ statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { (this as any).body = b; return this; } }) as any;
const token = (adminId: number, role: string) => signAdminToken({ adminId, role, tv: 0 }, '1h');
async function call(method: string, t: string, query: Row, body: Row = {}) {
  const res = response();
  await admin({ method, query: { action: 'users', ...query }, headers: { authorization: `Bearer ${t}` }, body }, res);
  return res;
}
const list = async (t = token(1, 'FOUNDER')) => call('GET', t, { lostStreaks: '1' });
const run = async (headers: Row = {}) => { const res = response(); await cron({ method: 'GET', query: {}, headers }, res); return res; };
const bell = () => tables.notifications || [];

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = { from: (t: string) => new Query(t), channel: () => ({ send: async () => 'ok' }) };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  admin = (await import('../api/admin.ts')).default;
  ({ handleLostStreaksCron: cron, lostStreaksCopy: copy } = await import('../api/_lib/lostStreaks.ts'));
  ({ streakGiftCopy: gift } = await import('../api/_lib/streakGift.ts'));
  ({ LostStreaksView: view } = await import('../src/components/Admin/StatsLostStreaks.tsx'));
});
after(() => { mock.timers.reset(); if (secret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = secret; });
beforeEach(() => {
  delete process.env.CRON_SECRET;
  failing = new Set();
  noTargetColumn = false;
  const a = { revoked_at: null, token_version: 0 };
  const p = (id: number, name: string, streak: number, lastStreakDay: string | null, more: Row = {}) => ({ id, name, username: `u${id}`, streak, lastStreakDay, bestStreak: Math.max(streak, 12), points: 0, cups: 0, isBlocked: false, ...more });
  tables = {
    admins: [
      { ...a, id: 1, name: 'المؤسس', role: 'FOUNDER', player_id: 1 },
      { ...a, id: 2, name: 'مساعد', role: 'CO_FOUNDER', canManageUsers: true, player_id: 2 },
      { ...a, id: 3, name: 'مساعد', role: 'CO_FOUNDER', canManageUsers: false, player_id: 3 },
      { ...a, id: 4, name: 'مشرف', role: 'ADMIN', canManageUsers: true, player_id: 4 },
      { ...a, id: 5, name: 'سابق', role: 'FOUNDER', player_id: 5, revoked_at: '2027-01-01' },
    ],
    players: [
      p(10, 'سالم', 25, '2027-05-18'), p(11, 'هدى', 2, '2027-05-18'), p(12, 'عمر', 7, '2027-05-01'),
      p(13, 'حلّ أمس', 9, '2027-05-19'), p(14, 'حلّ اليوم', 9, '2027-05-20'), p(15, 'قديم', 9, '2027-03-01'),
      p(16, 'محظور', 9, '2027-05-18', { isBlocked: true }), p(17, 'بلا ستريك', 0, '2027-05-18'), p(18, 'جديد', 0, null),
    ],
  };
});

describe('the player is told', () => {
  test('one notification of the gift, to that player only, with the days given', async () => {
    const res = await call('POST', token(1, 'FOUNDER'), {}, { subAction: 'restore-streak', id: 10, streak: 25 });
    assert.equal(res.statusCode, 200);
    assert.match(res.body.message, /ووصله تنبيه/);
    assert.equal(bell().length, 1);
    const [n] = bell();
    assert.deepEqual([n.receiver_id, n.title, n.is_read], ['10', 'هدية من إدارة متين', false]);
    assert.equal(n.body, 'لاحظنا أن سلسلتك انقطعت فجأة، وتقديراً لمواظبتك عليها كل هذه المدة أعدناها لك: 25 يوماً. نتمنى لك دوام الهمّة والاستمرار.');
    // The second press restores nothing, so it tells nothing.
    assert.equal((await call('POST', token(1, 'FOUNDER'), {}, { subAction: 'restore-streak', id: 10, streak: 25 })).statusCode, 409);
    assert.equal(bell().length, 1);
  });
  test('a short streak is not "all this time", and the days are in good Arabic', () => {
    for (const [n, words] of [[1, 'يوم واحد'], [2, 'يومان'], [6, '6 أيام'], [7, '7 أيام'], [11, '11 يوماً']] as const) {
      assert.ok(gift(n).body.includes(`أعدناها لك: ${words}.`));
      assert.equal(gift(n).body.includes('كل هذه المدة'), n >= 7);
    }
  });
  test('a notification that cannot be saved does not undo the restore', async () => {
    failing.add('notifications');
    const res = await call('POST', token(1, 'FOUNDER'), {}, { subAction: 'restore-streak', id: 10, streak: 25 });
    assert.equal(res.statusCode, 200);
    assert.doesNotMatch(res.body.message, /تنبيه/);
    assert.equal(tables.players[0].lastStreakDay, '2027-05-19');
  });
  test('a database without the page column: saved all the same, and still opened from its title', async () => {
    noTargetColumn = true;
    await call('POST', token(1, 'FOUNDER'), {}, { subAction: 'restore-streak', id: 10, streak: 25 });
    await run();
    assert.equal((await run()).body.sentCount, 0);
    assert.equal(bell().length, 1);
    assert.equal(getNotificationTargetRoute(bell()[0] as any), '/?streak=1&gift=1');
    assert.equal(getNotificationTargetRoute({ ...copy([4]) } as any), '/settings?page=admin&section=lost-streaks');
  });
  test('it opens the streak, also for who turned the daily reminder off', () => {
    const item: any = { id: 'x', ...gift(9), target_url: '/?streak=1&gift=1', created_at: '' };
    assert.equal(getNotificationTargetRoute(item), '/?streak=1&gift=1');
    assert.equal(isNotificationAllowedByPreferences(item, { streakNotifications: false }), true);
    assert.equal(isNotificationAllowedByPreferences({ ...item, target_url: '/?streak=1' }, { streakNotifications: false }), false);
    assert.match(readFileSync(new URL('../src/components/NotificationBell.tsx', import.meta.url), 'utf8'), /gift=1[\s\S]{0,120}readOwnStreak\(item\.receiver_id\);\s*app\.setIsStreakModalOpen\?\.\(true\)/);
  });
});

describe('the list of the admins', () => {
  test('broken streaks of the last 30 days, the newest first; not the living, the old or the blocked', async () => {
    const { players } = (await list()).body;
    assert.deepEqual(players.map((p: Row) => [p.id, p.days, p.lostOn]), [[10, 25, '2027-05-19'], [11, 2, '2027-05-19'], [12, 7, '2027-05-02']]);
  });
  test('who was given one: marked if lost again, and in the second list', async () => {
    await call('POST', token(2, 'CO_FOUNDER'), {}, { subAction: 'restore-streak', id: 12, streak: 7 });
    let body = (await list()).body;
    assert.deepEqual(body.players.map((p: Row) => p.id), [10, 11]);
    assert.deepEqual(body.given.map((g: Row) => [g.id, g.name, g.days, g.by]), [[12, 'عمر', 7, 'مساعد']]);
    tables.players[2].lastStreakDay = '2027-05-10';
    body = (await list()).body;
    assert.ok(body.players.find((p: Row) => p.id === 12).givenAt);
    failing.add('admin_activity_logs');
    body = (await list()).body;
    assert.deepEqual([body.given, body.players.length], [null, 3]);
  });
  test('only who may edit players', async () => {
    for (const [t, status] of [[token(2, 'CO_FOUNDER'), 200], [token(3, 'CO_FOUNDER'), 403], [token(4, 'ADMIN'), 403], [token(5, 'FOUNDER'), 401], ['x', 401]] as const) {
      assert.equal((await list(t)).statusCode, status);
    }
  });
  test('the view: a button for each, the short ones hidden, the given marked', () => {
    const p = { username: '', lostOn: '2027-05-19', givenAt: null };
    const html = renderToStaticMarkup(React.createElement(view, {
      lost: { players: [{ ...p, id: 1, name: 'سالم', days: 25, givenAt: '2027-05-01T10:00:00Z' }, { ...p, id: 2, name: 'هدى', days: 2 }, { ...p, id: 3, name: 'عمر', days: 7 }], given: [] },
      restored: { 3: true }, onRestore() {},
    }));
    assert.equal((html.match(/data-lost-streak/g) || []).length, 2);
    assert.equal((html.match(/data-give-streak/g) || []).length, 1);
    for (const t of ['كانت 25 يوماً', 'أُعيدت له من قبل', 'أظهر أيضاً', 'لم تُعد الستريك لأحد بعد']) assert.ok(html.includes(t), t);
    assert.ok(!html.includes('هدى'));
  });
});

describe('the daily notice', () => {
  test('one for each admin who may restore, once a day, without names', async () => {
    tables.players.push({ ...tables.players[0], id: 20, name: 'ليلى', streak: 5 });
    assert.deepEqual((await run()).body, { success: true, lost: 2, sentCount: 2 });
    assert.deepEqual(bell().map((n) => n.receiver_id), ['1', '2']);
    assert.match(bell()[0].body, /سلسلة لاعبين، أطولها 25 يوماً/);
    assert.doesNotMatch(bell()[0].body, /سالم|ليلى/);
    assert.equal(getNotificationTargetRoute(bell()[0] as any), '/settings?page=admin&section=lost-streaks');
    assert.equal((await run()).body.sentCount, 0);
  });
  test('nothing when nobody lost 3 days or more yesterday', async () => {
    tables.players = tables.players.filter((p) => p.id !== 10);
    assert.deepEqual((await run()).body, { success: true, lost: 0, sentCount: 0 });
    assert.equal(bell().length, 0);
  });
  test('needs the secret of the cron jobs, and is scheduled for 8:00 in Makkah', async () => {
    process.env.CRON_SECRET = 'test-secret';
    assert.equal((await run()).statusCode, 401);
    assert.equal((await run({ authorization: 'Bearer test-secret' })).statusCode, 200);
    const { crons } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.equal(crons.find((c: Row) => c.path.endsWith('job=streak-lost')).schedule, '0 5 * * *');
  });
  test('the number of players in words', () => {
    assert.deepEqual([[4], [4, 9], [3, 3, 8], Array(11).fill(3)].map((s) => copy(s).body.split('.')[0]), [
      'انقطعت أمس سلسلة لاعب واحد، وكانت 4 أيام', 'انقطعت أمس سلسلة لاعبين، أطولها 9 أيام',
      'انقطعت أمس سلسلة 3 لاعبين، أطولها 8 أيام', 'انقطعت أمس سلسلة 11 لاعباً، أطولها 3 أيام',
    ]);
  });
});
