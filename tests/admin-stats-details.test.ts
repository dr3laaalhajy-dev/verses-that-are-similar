/**
 * The new numbers of "الإحصائيات" and the founder's list of group challenges
 * (api/_lib/adminStatsDetails.ts, api/_lib/adminStatsRooms.ts), through api/admin.ts.
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stats-details.test.ts
 */
import { test, mock, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { signAdminToken } from '../api/_lib/jwt.ts';

type Row = Record<string, any>;
const NOW = Date.parse('2027-05-20T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * 86400000).toISOString();

let tables: Record<string, Row[]> = {};
let failing: Record<string, string> = {};
let noRoomColumn = false;
let reads: Array<{ table: string; columns: string; head: boolean }> = [];

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private sorts: Array<[string, boolean]> = [];
  private columns = '*';
  private head = false;
  private from = 0;
  private to = 999; // PostgREST: 1000 rows at most
  constructor(private table: string) {}
  select(c = '*', o?: any) { this.columns = c; this.head = !!o?.head; return this; }
  private compare(c: string, v: any, ok: (a: any, b: any) => boolean) {
    // player_sessions.x on a players row: any of the player's sessions
    const [table, column] = c.includes('.') ? c.split('.') : ['', c];
    const passes = (r: Row) => r[column] != null && ok(typeof v === 'number' ? r[column] : String(r[column]), v);
    this.filters.push((r) => (table ? (tables[table] || []).some((s) => s.player_id === r.id && passes(s)) : passes(r)));
    return this;
  }
  eq(c: string, v: any) { return this.compare(c, String(v), (a, b) => String(a) === b); }
  neq(c: string, v: any) { return this.compare(c, String(v), (a, b) => String(a) !== b); }
  gt(c: string, v: any) { return this.compare(c, v, (a, b) => a > b); }
  gte(c: string, v: any) { return this.compare(c, v, (a, b) => a >= b); }
  lte(c: string, v: any) { return this.compare(c, v, (a, b) => a <= b); }
  lt(c: string, v: any) { return this.compare(c, v, (a, b) => a < b); }
  is(c: string, _null: null) { this.filters.push((r) => r[c] == null); return this; }
  not(c: string, _is: 'is', _null: null) { this.filters.push((r) => r[c] != null); return this; }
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
    reads.push({ table: this.table, columns: this.columns, head: this.head });
    if (failing[this.table]) return { data: null, count: null, error: { code: failing[this.table] } };
    if (noRoomColumn && this.table.endsWith('_reports') && this.columns.includes('room_id')) return { data: null, count: null, error: { code: '42703' } };
    const all = (tables[this.table] ||= []).filter((r) => this.filters.every((f) => f(r)));
    for (const [c, up] of [...this.sorts].reverse()) all.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (up ? 1 : -1));
    if (this.head) return { data: null, count: all.length, error: null };
    const cols = this.columns.split(',').map((c) => c.trim());
    return { data: all.slice(this.from, this.to + 1).map((r) => (cols[0] === '*' ? r : Object.fromEntries(cols.map((c) => [c, r[c] ?? null])))), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

let handler: any;
let lib: any;
let roomsLib: any;
const admin = (id: number, role: string) => signAdminToken({ adminId: id, role, tv: 0 }, '1h');
const founder = () => admin(1, 'FOUNDER');
async function call(action: string, token?: string, query: Row = {}, method = 'GET') {
  const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
  await handler({ method, query: { action, ...query }, headers: token ? { authorization: `Bearer ${token}` } : {}, body: {} }, res);
  return res;
}

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = { from: (t: string) => new Query(t) };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  handler = (await import('../api/admin.ts')).default;
  lib = await import('../api/_lib/adminStatsDetails.ts');
  roomsLib = await import('../api/_lib/adminStatsRooms.ts');
});
after(() => mock.timers.reset());

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const played = (score: number, correct: number, extra: Row = {}) => ({ name: 'قديم', score, finalTotalScore: score, correctCount: correct, answersCount: 5, progress: 100, ...extra });
const room = (n: number, days: number, extra: Row = {}): Row => ({
  id: uuid(n), code: 'SECRET', password: 'سر', name: `غرفة ${n}`, status: 'completed', gameMode: 'MIXED', categoryFilter: '', questionCount: 5,
  transitionMode: 'SYNC', isPrivate: false, player1Id: 11, winnerId: null, playersProgress: {}, questionStartTime: 5, createdAt: ago(days), ...extra,
});

beforeEach(() => {
  failing = {};
  noRoomColumn = false;
  const player = (id: number, streak: number, lastStreakDay: string | null, points: number, days: number) =>
    ({ id, name: `لاعب سري ${id}`, username: `secret${id}`, streak, lastStreakDay, points, createdAt: ago(days) });
  tables = {
    admins: [
      { id: 1, username: 'f', role: 'FOUNDER', player_id: 1, revoked_at: null, token_version: 0 },
      { id: 2, username: 'a', role: 'CO_FOUNDER', player_id: 2, revoked_at: null, token_version: 0 },
      { id: 3, username: 'x', role: 'ADMIN', player_id: 3, revoked_at: ago(1), token_version: 0 },
    ],
    players: [
      player(11, 8, '2027-05-20', 100, 0), player(12, 2, '2027-05-20', 50, 2), player(13, 5, '2027-05-19', 0, 10),
      player(14, 40, '2027-05-18', 7, 20), player(15, 31, '2027-05-20', 3, 90),
    ],
    player_sessions: [
      { player_id: 11, last_used_at: ago(0.1) }, { player_id: 11, last_used_at: ago(0.2) }, // one player
      { player_id: 12, last_used_at: ago(3) },
      { player_id: 13, last_used_at: ago(9.9) }, // never came back
      { player_id: 14, last_used_at: ago(5) },   // came back after two weeks
    ],
    rooms: [
      room(1, 1, {
        playersProgress: {
          11: played(4, 4, { rank: 2 }), 12: played(5, 5, { rank: 1, earnedTrophies: 1 }),
          13: played(0, 0, { isAbandoned: true, answersCount: 1, progress: 20 }), __v: 'x',
        },
      }),
      room(2, 2, { gameMode: 'COMPLETION', categoryFilter: 'العقيدة', status: 'PLAYING', playersProgress: { 11: played(1, 1, { answersCount: 1, progress: 20 }) } }),
      room(3, 3, { gameMode: 'WHO_AM_I', categoryFilter: 'الصحابة (5) + العقيدة (2)', playersProgress: { 11: played(0, 0, { rank: 1 }), 12: played(0, 0, { rank: 2 }) } }),
      room(4, 4, { status: 'CANCELLED', questionStartTime: 0 }),
      room(5, 5, { gameMode: 'NEW_ONE' }),
      room(6, 60),
    ],
    who_am_i_answers: [
      { room_id: uuid(3), user_id: 'secret12', is_correct: true, points: 2 }, { room_id: uuid(3), user_id: 'secret12', is_correct: true, points: 1 },
      { room_id: uuid(3), user_id: 'secret11', is_correct: true, points: 1 }, { room_id: uuid(9), user_id: 'secret11', is_correct: true, points: 50 },
    ],
    player_reports: [
      { id: 1, created_at: ago(2), replied_at: new Date(NOW - 2 * 86400000 + 3600000).toISOString() },
      { id: 2, created_at: ago(3), replied_at: new Date(NOW - 3 * 86400000 + 3 * 3600000).toISOString() },
      { id: 3, created_at: ago(1), replied_at: null }, { id: 4, created_at: ago(40), replied_at: ago(1) },
    ],
    question_reports: [],
    app_ratings: [{ id: 1, rating: 5 }, { id: 2, rating: 4 }, { id: 3, rating: 4 }],
    admin_activity_logs: [{ id: 1, created_at: ago(1) }, { id: 2, created_at: ago(8) }],
  };
  reads = [];
});

describe('stats-details: the numbers', () => {
  test('every section', async () => {
    const { statusCode, body } = await call('stats-details', founder());
    assert.equal(statusCode, 200);
    assert.deepEqual(body.active, { day: 1, week: 3, month: 4, tokenRequired: false });
    assert.deepEqual(body.returning, { registered: 2, returned: 1 });
    assert.deepEqual(body.streakGroups, { zero: 1, d1: 1, d3: 1, d7: 1, d30: 1 });
    assert.deepEqual(body.rooms, { started: 5, started30: 4, finished30: 3 });
    assert.deepEqual(body.modes, [{ mode: 'COMPLETION', count: 1 }, { mode: 'WHO_AM_I', count: 1 }, { mode: 'MIXED', count: 1 }, { mode: 'OTHER', count: 1 }]);
    assert.deepEqual(body.categories, [{ name: 'العقيدة', count: 2 }, { name: 'الصحابة', count: 1 }]);
    assert.equal(body.balances, 160);
    assert.deepEqual(body.ratings, { count: 3, average: 4.3, stars: [0, 0, 0, 2, 1] });
    assert.equal(body.admins, 2);
    assert.equal(body.activity7, 1);
    assert.deepEqual(body.replies.players, { available: true, total: 3, replied: 2, averageMinutes: 120 });
    assert.deepEqual(body.replies.questions, { available: true, total: 0, replied: 0, averageMinutes: null });
  });
  test('30 days, the oldest first, each room and player on its day', async () => {
    const { series } = (await call('stats-details', founder())).body;
    assert.deepEqual([series.days.length, series.days[0], series.days[29]], [30, '2027-04-21', '2027-05-20']);
    assert.deepEqual([series.newPlayers[29], series.newPlayers[27], series.newPlayers[28]], [1, 1, 0]);
    assert.deepEqual([series.roomsCreated[25], series.roomsStarted[25]], [1, 0]); // the one cancelled before it began
    assert.equal(series.roomsStarted.reduce((a: number, b: number) => a + b), 4);
  });
  test('the day is the one of Makkah', async () => {
    tables.players.push({ id: 16, createdAt: '2027-05-19T21:30:00Z' }); // 00:30 on the 20th
    const { series } = (await call('stats-details', founder())).body;
    assert.deepEqual([series.newPlayers[28], series.newPlayers[29]], [0, 2]);
  });
  test('more than 1000 balances are all added', async () => {
    tables.players = Array.from({ length: 2300 }, (_, i) => ({ id: i + 1, points: 2, createdAt: ago(90) }));
    assert.equal((await call('stats-details', founder())).body.balances, 4600);
  });
  test('without the reply columns: not available, not an error; a missing table: only its section is null', async () => {
    failing = { player_reports: '42703', question_reports: '42P01', app_ratings: 'PGRST205' };
    const { statusCode, body } = await call('stats-details', founder());
    assert.equal(statusCode, 200);
    assert.deepEqual(body.replies, { players: { available: false }, questions: null });
    assert.equal(body.ratings, null);
    assert.equal(body.balances, 160);
  });
  test('categories are read without their numbers', () => {
    assert.deepEqual(lib.categoriesOf('الصحابة (5) + الأنبياء (3)'), ['الصحابة', 'الأنبياء']);
    assert.deepEqual(lib.categoriesOf('العقيدة، الفقه'), ['العقيدة', 'الفقه']);
    assert.deepEqual(lib.categoriesOf(''), []);
  });
});

describe('stats-details: who sees what', () => {
  test('401 without an admin, 405 to write, and the activity log for the founder only', async () => {
    assert.equal((await call('stats-details')).statusCode, 401);
    assert.equal((await call('stats-details', admin(3, 'ADMIN'))).statusCode, 401);
    assert.equal((await call('stats-details', founder(), {}, 'POST')).statusCode, 405);
    reads = [];
    const { body } = await call('stats-details', admin(2, 'CO_FOUNDER'));
    assert.equal('activity7' in body, false);
    assert.equal(reads.some((r) => r.table === 'admin_activity_logs'), false);
  });
  test('no player is named, and the rows read hold nothing about who', async () => {
    reads = [];
    const { body } = await call('stats-details', founder());
    assert.doesNotMatch(JSON.stringify(body), /سري|secret|username|"id"/);
    // The last one: a keyed hash, counted on the server and never sent.
    const allowed = ['points', 'categoryFilter', 'created_at, replied_at', 'day, result, platform, player_key'];
    for (const r of reads.filter((x) => !x.head && !['admins', 'system_settings'].includes(x.table))) assert.ok(allowed.includes(r.columns), r.columns);
  });
});

describe('the group challenges', () => {
  test('the founder only', async () => {
    for (const action of ['stats-rooms', 'stats-room']) {
      assert.equal((await call(action)).statusCode, 401);
      reads = [];
      assert.equal((await call(action, admin(2, 'CO_FOUNDER'), { id: uuid(1) })).statusCode, 403);
      assert.deepEqual(reads.filter((r) => r.table !== 'admins'), []);
      assert.equal((await call(action, founder(), { id: uuid(1) }, 'POST')).statusCode, 405);
    }
  });
  test('the list: those that began, the newest first; all of them when asked', async () => {
    const { body } = await call('stats-rooms', founder());
    assert.deepEqual([body.total, body.pages, body.rooms.length], [5, 1, 5]);
    const [first, second, third] = body.rooms;
    assert.deepEqual([first.name, first.state, first.players, first.creator, first.winner], ['غرفة 1', 'finished', 3, 'لاعب سري 11', 'لاعب سري 12']);
    assert.deepEqual([second.state, second.winner], ['unfinished', null]); // "playing" for two days
    assert.equal(third.winner, 'لاعب سري 12');
    assert.equal((await call('stats-rooms', founder(), { all: '1' })).body.total, 6);
  });
  test('pages of 10', async () => {
    tables.rooms = Array.from({ length: 40 }, (_, i) => room(i + 1, i));
    const { body } = await call('stats-rooms', founder(), { page: '2' });
    assert.deepEqual([body.total, body.page, body.pages, body.rooms.length, body.rooms[0].name], [40, 2, 4, 10, 'غرفة 21']);
  });
  test('one challenge: the saved places, the points, the cup, and who left last', async () => {
    const { body } = await call('stats-room', founder(), { id: uuid(1) });
    assert.deepEqual(body.ranking.map((p: Row) => [p.id, p.rank, p.points, p.correct, p.cup, p.left, p.host]), [
      [12, 1, 5, 5, true, false, false], [11, 2, 4, 4, false, false, true], [13, null, 0, 0, false, true, false],
    ]);
    assert.doesNotMatch(JSON.stringify(body), /SECRET|سر"|code|password/);
  });
  test('"من أنا؟": its own points decide the order', async () => {
    const { body } = await call('stats-room', founder(), { id: uuid(3) });
    assert.deepEqual(body.ranking.map((p: Row) => [p.id, p.rank, p.points, p.correct]), [[12, 1, 3, 2], [11, 2, 1, 1]]);
  });
  describe('what is inside one', () => {
    const at = (minutes: number) => new Date(NOW - 86400000 + minutes * 60000).toISOString(); // after room 1 was made
    const history = (...right: boolean[]) => right.map((isCorrect, i) => ({ isCorrect, timestamp: Date.parse(at(i + 1)) }));
    beforeEach(() => {
      const [first] = tables.rooms;
      first.questionCount = 5;
      first.currentQuestionIndex = 2;
      first.challengeIds = [
        { id: 98001, type: 'COMPLETION', sourceKey: 'ayah:2:5', keyword: 'نص أول', correctText: 'جواب', verses: [{ id: 'gen-comp-0', surah: 'البقرة', number: 1 }] },
        7,
        { id: 98002, type: 'COMPLETION', keyword: 'نص ثالث', correctText: 'جواب', verses: [{ id: 'gen-comp-1', surah: 'النحل', number: 1 }] },
        { id: 9, keyword: 'لم يظهر' }, { id: 10, keyword: 'لم يظهر' },
      ];
      first.playersProgress[11].roundHistory = history(true, false);
      first.playersProgress[12].roundHistory = history(true, true);
      first.playersProgress[13].roundHistory = history(false); // left after one
      tables.challenges = [{ id: 7, type: 'STANDARD', keyword: 'نص ثانٍ', verses: [{ surah: 'النساء', number: 3 }] }];
      const said = (reporter_id: number, question_source: string, question_id: string, created_at: string) => ({ reporter_id, question_source, question_id, reason: 'unclear', note: null, status: 'new', created_at });
      tables.question_reports = [
        said(11, 'static', 'ayah:2:5', at(30)), said(11, 'static', 'ayah:2:5', at(500)), said(99, 'static', 'ayah:2:5', at(3)),
        said(12, 'who_am_i_questions', '7', at(5)), said(12, 'challenges', '9', at(5)),
      ];
      tables.player_reports = [
        { reporter_id: 11, reported_id: 12, reason: 'cheating', note: 'ملاحظة', status: 'new', created_at: at(10) },
        { reporter_id: 11, reported_id: 15, reason: 'other', status: 'new', created_at: at(10) }, // not in the room
        { reporter_id: 11, reported_id: 12, reason: 'other', status: 'new', created_at: ago(9) },
      ];
      tables.reactions = [
        { room_id: uuid(1), reaction_type: 'royal', emoji: 'x', sender_id: 'secret12', sender_name: 'قديم', created_at: at(2) },
        { room_id: uuid(2), reaction_type: 'hurry', emoji: 'x', sender_id: 'secret12', sender_name: 'قديم', created_at: at(2) },
      ];
    });
    const open = async (n = 1) => (await call('stats-room', founder(), { id: uuid(n) })).body;
    test('the questions shown, with how many were right; the ones never reached are not listed', async () => {
      const { shown } = await open();
      assert.deepEqual(shown.map((q: Row) => [q.text, q.source, q.questionId, q.place, q.correct, q.answered]), [
        ['نص أول', 'static', 'ayah:2:5', 'سورة البقرة، آية 1', 2, 2], ['نص ثانٍ', 'challenges', '7', 'سورة النساء، آية 3', 1, 2], ['نص ثالث', null, null, 'سورة النحل', 0, 0],
      ]);
    });
    test('what each player answered: their words when kept, else right or wrong only', async () => {
      const kept = (question_index: number, player_id: number, answer_text: string | null, more: Row = {}) => ({ room_id: uuid(1), question_index, player_id, answer_text, was_correct: false, away: false, late: false, ...more });
      tables.room_answers = [kept(0, 12, 'جواب', { was_correct: true }), kept(1, 11, 'خيار', { was_correct: true, away: true }), kept(1, 12, null), { ...kept(0, 11, 'غرفة أخرى'), room_id: uuid(2) }];
      const { shown } = await open();
      assert.deepEqual(shown[0].given, [
        { name: 'لاعب سري 12', text: 'جواب', correct: true, away: false, late: false },
        { name: 'لاعب سري 11', correct: true, away: false },
      ]);
      assert.deepEqual(shown[1].given.map((g: Row) => [g.text, g.correct, g.away]), [[null, false, false], ['خيار', true, true]]);
      assert.deepEqual(shown[2].given, []);
    });
    test('before SQL 27 the questions are still shown; each on their own time: the room keeps the verdicts', async () => {
      failing = { room_answers: '42P01' };
      Object.assign(tables.rooms[0], { transitionMode: 'ASYNC', currentAnswers: { 0: { 11: { isCorrect: true }, 12: { isCorrect: false, away: true, wasCorrect: true } } } });
      for (const id of [11, 12, 13]) delete tables.rooms[0].playersProgress[id].roundHistory;
      const { shown } = await open();
      assert.deepEqual([shown[0].correct, shown[0].answered, shown[0].given.map((g: Row) => [g.name, g.correct, g.away])], [1, 2, [['لاعب سري 12', true, true], ['لاعب سري 11', true, false]]]);
    });
    test('the reports sent by its players around the game, and the others only counted', async () => {
      const { reports } = await open();
      assert.deepEqual(reports.players.map((r: Row) => [r.by, r.about, r.reason, r.note]), [['لاعب سري 11', 'لاعب سري 12', 'cheating', 'ملاحظة']]);
      // Its id, for the button that opens it in the reports section.
      assert.equal(reports.players[0].id, String(tables.player_reports[0].id ?? ''));
      assert.deepEqual(reports.questions.map((q: Row) => [q.here.length, q.others]), [[1, 2], [0, 0], [0, 0]]);
    });
    test('a report the founder hid is not in the room either, except for the founder; not read, no report is shown', async () => {
      const [id, other] = [uuid(91), uuid(92)];
      tables.player_reports[0].id = id; tables.question_reports[2].id = other;
      tables.system_settings = [...(tables.system_settings || []), { id: 19, version_control: { hiddenReports: [id, other] } }];
      tables.admins[1].permissions = { room_details: ['view'] };
      const seen = async (token: string) => { const { reports } = (await call('stats-room', token, { id: uuid(1) })).body; return reports && [reports.players.length, reports.questions[0].others]; };
      assert.deepEqual([await seen(admin(2, 'CO_FOUNDER')), await seen(founder())], [[0, 1], [1, 2]]);
      failing = { system_settings: '08006' }; assert.equal(await seen(admin(2, 'CO_FOUNDER')), null);
    });
    test('a saved room decides, whatever the time and the sender; before SQL 25 the reports are still read', async () => {
      tables.question_reports[0].room_id = uuid(2);           // sent in time, but from another room
      tables.question_reports[1].room_id = uuid(1);           // sent late, from this one
      tables.question_reports[1].reporter_id = null;          // its sender deleted the account
      tables.player_reports[0].room_id = uuid(2);
      const { reports } = await open();
      assert.deepEqual(reports.players, []);
      assert.deepEqual([reports.questions[0].here.map((r: Row) => [r.by, r.exact]), reports.questions[0].others], [[['لاعب', true]], 2]);
      noRoomColumn = true;
      const before = (await open()).reports;
      assert.equal(before.questions[0].here.length + before.players.length, 2);
      assert.equal(before.players[0].exact, false);
    });
    test('its reactions, with the player\'s name now', async () => {
      assert.deepEqual((await open()).reactions.map((r: Row) => [r.type, r.name]), [['royal', 'لاعب سري 12']]);
    });
    test('"من أنا؟": the rounds that were played', async () => {
      tables.who_am_i_rounds = [{ id: 'r1', room_id: uuid(3), question_id: 'q1', round_no: 1 }];
      tables.who_am_i_questions = [{ id: 'q1', category: 'الصحابة', hint_1: 'تلميح', answer: 'اسم' }];
      tables.who_am_i_answers = [{ room_id: uuid(3), round_id: 'r1', user_id: 'secret12', is_correct: true, points: 2, answer_text: 'اسمه', overridden: true }, { room_id: uuid(3), round_id: 'r1', user_id: 'secret11', is_correct: false, points: 0, answer_text: 'غيره' }];
      const { shown } = await open(3);
      assert.deepEqual(shown.map((q: Row) => [q.text, q.answer, q.correct, q.answered]), [['تلميح', 'اسم', 1, 2]]);
      assert.deepEqual(shown[0].given.map((g: Row) => [g.name, g.text, g.correct, g.accepted]), [['لاعب سري 12', 'اسمه', true, true], ['لاعب سري 11', 'غيره', false, false]]);
    });
    test('one of them cannot be read: null, and the players are still there', async () => {
      failing = { question_reports: '42P01', reactions: '42P01' };
      const body = await open();
      assert.deepEqual([body.reports, body.reactions, body.shown.length, body.ranking.length], [null, null, 3, 3]);
    });
  });
  test('no saved places: the same rule as the results screen', () => {
    const players = roomsLib.roomPlayers(room(7, 1, { playersProgress: { 11: played(2, 2), 12: played(4, 4), 13: played(9, 1, { answersCount: 2, progress: 40 }) } }), new Map(), []);
    assert.deepEqual(players.map((p: Row) => [p.id, p.rank]), [[12, 1], [11, 2], [13, null]]);
  });
  test('a bad id is 400, an unknown one 404, a database error 500', async () => {
    assert.equal((await call('stats-room', founder(), { id: 'x' })).statusCode, 400);
    assert.equal((await call('stats-room', founder(), { id: uuid(99) })).statusCode, 404);
    failing = { rooms: '57014' };
    assert.equal((await call('stats-room', founder(), { id: uuid(1) })).statusCode, 500);
    assert.equal((await call('stats-rooms', founder())).statusCode, 500);
  });
});
