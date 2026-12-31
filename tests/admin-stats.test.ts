/**
 * "الإحصائيات" in the admin dashboard (api/_lib/adminStats.ts, StatsPanel.tsx): totals only.
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stats.test.ts
 */
import { test, mock, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { chartTop } from '../src/components/Admin/StatsCharts.tsx';
import { RoomDetails } from '../src/components/Admin/StatsRooms.tsx';
import { STATS_TABS, StatsView, howLong } from '../src/components/Admin/StatsPanel.tsx';

type Row = Record<string, any>;
const NOW = Date.parse('2027-05-20T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86400000).toISOString();

let tables: Record<string, Row[]> = {};
let failing = new Set<string>();
let reads: Array<{ table: string; columns: string; head: boolean; rows: number }> = [];

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private sorts: Array<[string, boolean]> = [];
  private columns = '*';
  private head = false;
  private from = 0;
  private to = 999; // PostgREST: 1000 rows at most
  constructor(private table: string) {}
  select(c = '*', o?: any) { this.columns = c; this.head = !!o?.head; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => r[c] != null && (typeof v === 'number' ? r[c] >= v : String(r[c]) >= v)); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  /** Only the two forms used: col.in.(a,b) and col.gt.n */
  or(text: string) {
    const parts = [...text.matchAll(/(\w+)\.(?:in\.\(([^)]*)\)|gt\.(\d+))/g)];
    this.filters.push((r) => parts.some(([, c, list, n]) => (list ? list.split(',').includes(r[c]) : r[c] > Number(n))));
    return this;
  }
  order(c: string, o?: any) { this.sorts.push([c, o?.ascending !== false]); return this; }
  limit(n: number) { this.to = n - 1; return this; }
  range(a: number, b: number) { this.from = a; this.to = b; return this; }
  insert() { throw new Error('read only'); }
  update() { throw new Error('read only'); }
  delete() { throw new Error('read only'); }
  private run(): any {
    if (failing.has(this.table)) return { data: null, count: null, error: { code: '42P01' } };
    const all = (tables[this.table] ||= []).filter((r) => this.filters.every((f) => f(r)));
    for (const [c, up] of [...this.sorts].reverse()) all.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (up ? 1 : -1));
    const page = all.slice(this.from, this.to + 1);
    reads.push({ table: this.table, columns: this.columns, head: this.head, rows: this.head ? 0 : page.length });
    if (this.head) return { data: null, count: all.length, error: null };
    const cols = this.columns.split(',').map((c) => c.trim());
    return { data: page.map((r) => (cols[0] === '*' ? r : Object.fromEntries(cols.map((c) => [c, r[c]])))), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

let handler: any;
const founder = () => signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');
async function call(token?: string, method = 'GET') {
  const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
  await handler({ method, query: { action: 'stats' }, headers: token ? { authorization: `Bearer ${token}` } : {}, body: {} }, res);
  return res;
}

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = { from: (t: string) => new Query(t) };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  handler = (await import('../api/admin.ts')).default;
});
after(() => mock.timers.reset());

let n = 0;
const report = (source: string, id: string, days: number, extra: Row = {}): Row => ({
  id: `r${++n}`, reporter_id: 11, question_source: source, question_id: id, question_text: `نص ${id}`,
  note: 'ملاحظة خاصة', status: 'new', created_at: ago(days), ...extra,
});

beforeEach(() => {
  failing = new Set();
  const player = (id: number, streak: number, lastStreakDay: string | null, bestStreak: number, days: number) =>
    ({ id, name: `لاعب سري ${id}`, username: `secret${id}`, streak, lastStreakDay, bestStreak, createdAt: ago(days) });
  tables = {
    admins: [
      { id: 1, username: 'f', role: 'FOUNDER', player_id: 1, revoked_at: null, token_version: 0 },
      { id: 2, username: 'a', role: 'ADMIN', player_id: 2, revoked_at: null, token_version: 0 },
      { id: 3, username: 'x', role: 'CO_FOUNDER', player_id: 3, revoked_at: ago(1), token_version: 0 },
    ],
    players: [
      player(11, 8, '2027-05-20', 8, 2),    // today, and yesterday
      player(12, 1, '2027-05-20', 4, 6),    // today only
      player(13, 3, '2027-05-19', 12, 20),  // yesterday, alive
      player(14, 40, '2027-05-18', 40, 90), // broken: not in 3+ or 7+, but the longest
      player(15, 0, null, 0, 90),
    ],
    rooms: [
      { id: 'a', status: 'FINISHED', createdAt: ago(1) }, { id: 'b', status: 'EXPIRED', createdAt: ago(2) },
      { id: 'c', status: 'PLAYING', createdAt: ago(3) }, { id: 'd', status: 'FINISHED', createdAt: ago(8) },
      { id: 'e', status: 'completed', createdAt: ago(1) }, { id: 'f', status: 'WAITING', questionStartTime: 0, createdAt: ago(1) },
      { id: 'g', status: 'CANCELLED', questionStartTime: 0, createdAt: ago(1) }, { id: 'h', status: 'CANCELLED', questionStartTime: NOW, createdAt: ago(1) },
    ],
    player_reports: [{ id: 1, status: 'new' }, { id: 2, status: 'reviewed' }],
    question_reports: [
      report('challenges', '7', 1), report('challenges', '7', 2, { status: 'reviewed' }), report('challenges', '7', 3),
      report('static', 'ayah:2:5', 1), report('static', 'ayah:2:5', 4, { status: 'dismissed' }),
      report('challenges', '8', 5), report('challenges', '9', 31),
    ],
    challenges: [{ id: 7, type: 'STANDARD', keyword: 'x', verses: [{ surah: 'البقرة', number: 5 }] }],
  };
  reads = [];
});

describe('who may read them', () => {
  test('no token, a bad token, a revoked admin, an old token, an unreadable admins table: 401, nothing counted', async () => {
    const tokens = [undefined, 'x.y.z', signAdminToken({ adminId: 3, role: 'CO_FOUNDER', tv: 0 }, '1h'), signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 5 }, '1h')];
    for (const t of tokens) assert.equal((await call(t)).statusCode, 401);
    failing.add('admins');
    assert.equal((await call(founder())).statusCode, 401);
    assert.deepEqual(reads.filter((r) => r.table !== 'admins'), []);
  });
  test('any admin adminAuth accepts, reading only', async () => {
    assert.equal((await call(signAdminToken({ adminId: 2, role: 'ADMIN', tv: 0 }, '1h'))).statusCode, 200);
    assert.equal((await call(founder(), 'POST')).statusCode, 405);
  });
});

describe('the numbers', () => {
  test('every section', async () => {
    const { body } = await call(founder());
    assert.deepEqual(body.players, { total: 5, new7: 2, new30: 3 });
    assert.deepEqual(body.daily, { today: 2, yesterday: 2 });
    assert.deepEqual(body.streaks, { from3: 2, from7: 1, best: 40 });
    assert.deepEqual(body.rooms, { created7: 7, played7: 4 });
    assert.deepEqual(body.openReports, { players: 1, questions: 5 });
    assert.deepEqual(body.topQuestions, [
      { source: 'challenges', questionId: '7', count: 3, text: 'نص 7', type: 'STANDARD', place: 'سورة البقرة، آية 5', deleted: false },
      { source: 'static', questionId: 'ayah:2:5', count: 2, text: 'نص ayah:2:5', type: null, place: '', deleted: false },
      { source: 'challenges', questionId: '8', count: 1, text: 'نص 8', type: null, place: '', deleted: true },
    ]);
  });
  test('the day is the one of Makkah', async () => {
    mock.timers.setTime(Date.parse('2027-05-20T21:30:00Z')); // 00:30 on the 21st in Makkah
    try {
      assert.deepEqual((await call(founder())).body.daily, { today: 0, yesterday: 2 });
    } finally {
      mock.timers.setTime(NOW);
    }
  });
  test('10 questions at most, and more than 1000 reports are all counted', async () => {
    tables.question_reports = Array.from({ length: 1500 }, (_, i) => report('static', `default:${(i % 12) + 1}`, 1));
    const top = (await call(founder())).body.topQuestions;
    assert.equal(top.length, 10);
    assert.equal(top[0].count, 125);
  });
  test('one table missing: its section only is null; all of them: 500', async () => {
    failing.add('question_reports');
    const { statusCode, body } = await call(founder());
    assert.equal(statusCode, 200);
    assert.equal(body.topQuestions, null);
    assert.deepEqual(body.openReports, { players: 1, questions: null });
    assert.equal(body.players.total, 5);
    for (const t of ['players', 'rooms', 'player_reports']) failing.add(t);
    assert.equal((await call(founder())).statusCode, 500);
  });
});

describe('no player data', () => {
  test('nothing in the answer, and nothing asked of the database', async () => {
    const text = JSON.stringify((await call(founder())).body);
    assert.doesNotMatch(text, /سري|secret|ملاحظة خاصة|reporter|username|playerId/);
    const ours = reads.filter((r) => r.table !== 'admins');
    for (const r of ours.filter((x) => ['players', 'rooms', 'player_reports'].includes(x.table) && !x.head)) {
      assert.deepEqual([r.columns, r.rows], ['bestStreak', 1]);
    }
    for (const r of ours.filter((x) => x.table === 'question_reports' && !x.head)) {
      assert.ok(['id, question_source, question_id', 'question_text'].includes(r.columns), r.columns);
    }
  });
});

describe('the tab', () => {
  const html = async () => {
    const stats = (await call(founder())).body;
    return STATS_TABS.map(([tab]) => renderToStaticMarkup(React.createElement(StatsView, { stats, tab, details: undefined }))).join('');
  };
  test('shows the numbers, the questions with their source, and a failed section as failed (not 0)', async () => {
    let out = await html();
    for (const t of ['٤٠', 'أطول ستريك', 'سورة البقرة، آية 5', 'هذا السؤال محذوف', 'البلاغات: ٣']) assert.ok(out.includes(t), t);
    assert.ok(!out.includes('تعذر التحميل'));
    failing.add('rooms');
    out = await html();
    assert.equal(out.split('تعذر التحميل').length - 1, 2);
  });
  const details: any = {
    active: { day: 1, week: 2, month: 3, tokenRequired: false }, returning: { registered: 4, returned: 1 },
    series: { days: ['2027-05-19', '2027-05-20'], newPlayers: [0, 3], roomsCreated: [2, 4], roomsStarted: [1, 4] },
    streakGroups: { zero: 1, d1: 1, d3: 0, d7: 0, d30: 0 }, rooms: { started: 9, started30: 8, finished30: 4 },
    modes: [{ mode: 'SURAH', count: 3 }], categories: [], balances: 1234, ratings: { count: 2, average: 4.5, stars: [0, 0, 0, 1, 1] }, admins: 3,
    activity7: 6, replies: { players: { available: false }, questions: { available: true, total: 4, replied: 2, averageMinutes: 90 } },
  };
  const view = async (tab: any, more: any = {}) => renderToStaticMarkup(React.createElement(StatsView, { stats: (await call(founder())).body, details, tab, ...more }));
  test('the estimates and the balances say what they are, and missing reply columns are "غير متاح"', async () => {
    const people = await view('players');
    for (const t of ['أمس (تقريبي)', 'العودة بعد أسبوع (تقريبية)', '٢٥٪', '٤٠٪ من اللاعبين', 'بعد تفعيل رفض الطلبات بلا توكن']) assert.ok(people.includes(t), t);
    assert.ok(!(await view('players', { details: { ...details, active: { ...details.active, tokenRequired: true } } })).includes('بعد تفعيل رفض الطلبات بلا توكن'));
    const reports = await view('reports');
    assert.equal(reports.split('غير متاح').length - 1, 3);
    assert.ok(reports.includes('١٫٥ ساعة') && !reports.includes('تعذر التحميل'));
    const first = await view('overview');
    for (const t of ['أرصدة حالية', '١٬٢٣٤', 'وليس ما كسبوه']) assert.ok(first.includes(t), t);
  });
  test('the activity log and the challenges with their players: the founder only', async () => {
    assert.ok(!(await view('overview')).includes('عمليات السجل'));
    assert.ok((await view('overview', { isFounder: true })).includes('عمليات السجل'));
    assert.ok(!(await view('rooms', { token: 't' })).includes('data-stats-rooms'));
    assert.ok((await view('rooms', { token: 't', seesRoomDetails: true })).includes('data-stats-rooms'));
  });
  test('the second answer failed: its numbers say so, the first ones stay', async () => {
    const out = await view('overview', { details: null });
    assert.ok(out.includes('تعذر التحميل') && out.includes('كل اللاعبين'));
  });
  test('times and the top of the chart', () => {
    assert.deepEqual([null, 40, 90, 60 * 72].map(howLong), ['لا يوجد', '٤٠ دقيقة', '١٫٥ ساعة', '٣ يوم']);
    assert.deepEqual([0, 4, 7, 23, 51, 400].map(chartTop), [4, 4, 10, 40, 100, 400]);
  });
  test('an opened challenge: places, points, the cup and who left', () => {
    const player = { username: 'u', host: false, cup: false, left: false, correct: 5 };
    const out = renderToStaticMarkup(React.createElement(RoomDetails, { room: {
      id: 'x', name: 'غرفة', createdAt: ago(1), state: 'finished', mode: 'MIXED', category: '', questions: 10, together: true, isPrivate: false, players: 2, creator: 'منى', winner: 'أحمد',
      shown: [{ source: 'static', questionId: 'ayah:2:5', quran: true, text: 'نص', answer: 'جواب', place: '', answered: 2, correct: 1 }],
      reports: { players: [{ reason: 'cheating', note: null, status: 'new', at: ago(1), by: 'سعيد', exact: true, about: 'أحمد' }], questions: [{ here: [{ reason: 'unclear', note: 'غامض', status: 'new', at: ago(1), by: 'أحمد', exact: false }], others: 3 }] },
      reactions: [{ type: 'royal', emoji: '', name: 'أحمد', at: ago(1) }],
      ranking: [{ ...player, id: 1, name: 'أحمد', rank: 1, points: 30, cup: true }, { ...player, id: 2, name: 'سعيد', rank: null, points: 0, left: true }],
    } }));
    assert.ok(out.includes('(جديد)') && out.includes('(جديد، تقريبي)'));
    for (const t of ['أحمد', '٣٠', 'كأس', 'انسحب', '٥ صحيحة من ١٠', 'منى', 'سورة البقرة، آية 5', 'أصاب ١ من ٢', 'غش', 'السؤال غير واضح', 'غامض', 'بلاغات في أوقات أخرى: ٣', 'ما شاء الله تبارك الله', 'لم يصل إليها اللاعبون: ٩']) assert.ok(out.includes(t), t);
  });
  test('an opened challenge leads to each report and to the card of each question that has one', () => {
    const report = { note: null, status: 'new', at: ago(1), by: 'سعيد', exact: true };
    const question = { quran: false, text: 'نص', answer: '', place: '', answered: 0, correct: 0 };
    const room: any = {
      id: 'x', name: 'غرفة', createdAt: ago(1), state: 'finished', mode: 'MIXED', category: '', questions: 3, together: true, isPrivate: false, players: 0, creator: null, winner: null, ranking: [], reactions: [],
      shown: [{ ...question, source: 'challenges', questionId: '5' }, { ...question, source: 'who_am_i_questions', questionId: 'u' }, { ...question, source: 'static', questionId: 'ayah:2:5' }],
      reports: { players: [{ ...report, id: 'p1', reason: 'cheating', about: 'أحمد' }], questions: [{ here: [{ ...report, id: 'q1', reason: 'unclear' }], others: 0 }, { here: [], others: 0 }, { here: [], others: 0 }] },
    };
    const out = renderToStaticMarkup(React.createElement(RoomDetails, { room, onGo: () => {} }));
    assert.equal(out.split('title="فتح البلاغ"').length - 1, 2);
    assert.equal(out.split('data-stats-room-question-open').length - 1, 2);
    assert.ok(out.includes('(من كود التطبيق، بلا بطاقة)'));
    const plain = renderToStaticMarkup(React.createElement(RoomDetails, { room }));
    assert.ok(!plain.includes('فتح البلاغ') && !plain.includes('data-stats-room-question-open'));
  });
  test('its own tab, shown with the reports permission, apart from the users', () => {
    const dash = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    assert.match(dash, /activeTab === 'stats' \? \(\s*canSeeSystemSection \? <StatsPanel token=\{token\} isFounder=\{isCurrentUserFounder\} canEditPlayers=\{canManageUsersTab && allows\('users', 'streak'\)\} seesRoomDetails=\{allows\('room_details', 'view'\)\} sees=\{sees\} onGo=\{openFromRoom\} \/> : null/);
    assert.match(dash, /activeTab === 'stats'\) && !canSeeSystemSection/);
  });
});
