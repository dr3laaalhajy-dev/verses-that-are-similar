/**
 * Server-owned daily streak through the API (items 9-14 of the streak report):
 *   9)  bodies of today's callers: incrementStreak (old + new) counts, updateStatsAfterWin does not,
 *       streak numbers sent by the app are ignored;
 *   10) leaderboard: a broken streak shows as 0 and does not lift the rank;
 *   11) toSafePlayer, /api/users/me, GET player, login, friends search/list/profile give the
 *       effective streak; the 30-day badge comes from bestStreak (never taken away);
 *   12) two requests the same day: +1 only;
 *   13) no "36 hours" rule left in the code, every server read of streak goes through the rules;
 *   14) without the 08 columns nothing breaks (stored streak shown, never raised).
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/streak-server.test.ts
 */
import { test, mock, before, after, beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import bcrypt from 'bcryptjs';
import { streakDayOf } from '../api/_lib/streakDay.ts';

type Row = Record<string, any>;
const STREAK_COLS = ['lastStreakDay', 'bestStreak'];

class FakeDb {
  tables: Record<string, Row[]> = {};
  /** true = the 08 SQL was not run: the columns do not exist. */
  noStreakColumns = false;
  selects: string[] = [];
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private max = Infinity;
  private columns = '*';
  constructor(private db: FakeDb, private table: string) {}
  select(c?: string) { if (this.op === 'select') this.columns = c ?? '*'; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  or(expr: string) {
    const conds = expr.split(',').map((p) => { const [c, , v] = p.split('.'); return (r: Row) => String(r[c]) === v; });
    this.filters.push((r) => conds.some((f) => f(r)));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    const all = this.db.rows(this.table);
    if (this.table === 'players' && this.db.noStreakColumns) {
      const asked = this.op === 'update' ? Object.keys(this.payload || {}) : this.columns.split(',').map((c) => c.trim());
      const missing = asked.find((c) => STREAK_COLS.includes(c));
      if (missing) return { data: null, error: { code: '42703', message: `column players.${missing} does not exist` } };
    }
    if (this.table === 'players' && this.op === 'select') this.db.selects.push(this.columns);
    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = items.map((item: Row) => {
        const row = { id: item.id ?? `${this.table}-${all.length + 1}`, revoked_at: null, ...item };
        all.push(row);
        return { ...row };
      });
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

function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

let scoreHandler: any;
let registerHandler: any;
let friendsHandler: any;
let meHandler: any;
let toSafePlayer: (row: any) => any;

// A fixed noon: day(-2) is really over (see STREAK_LAST_UTC_DAY), whatever the hour of the run.
const NOON = Date.parse('2027-12-21T12:00:00Z');
before(() => mock.timers.enable({ apis: ['Date'], now: NOON }));
after(() => mock.timers.reset());

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  scoreHandler = (await import('../api/player-score.ts')).default;
  registerHandler = (await import('../api/player-register.ts')).default;
  friendsHandler = (await import('../api/friends.ts')).default;
  meHandler = (await import('../api/users/me.ts')).default;
  toSafePlayer = (await import('../api/_lib/playerSecurity.ts')).toSafePlayer;
});

const DAY = 24 * 60 * 60 * 1000;
/** The streak day `n` days from today (Makkah). */
const day = (n: number) => streakDayOf(Date.now() + n * DAY);

const ORIGINAL_FLAG = process.env.REQUIRE_PLAYER_TOKEN;
let passwordHash = '';
before(async () => { passwordHash = await bcrypt.hash('secret-pass', 4); });

function player(id: number, name: string, extra: Row = {}): Row {
  return {
    id, name, username: name.toLowerCase(), uniquePlayerId: `MT-${String(id).padStart(4, '0')}`,
    isBlocked: false, points: 100, cups: 0, streak: 0, lastStreakDay: null, bestStreak: 0,
    completedChallengeIds: [], seerahCompleted: false, generalCompleted: false, quranCompleted: false,
    activeFrame: null, equippedNameColor: null, password: passwordHash, ...extra,
  };
}

beforeEach(() => {
  db = new FakeDb();
  process.env.REQUIRE_PLAYER_TOKEN = 'false'; // production today
});
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.REQUIRE_PLAYER_TOKEN;
  else process.env.REQUIRE_PLAYER_TOKEN = ORIGINAL_FLAG;
});

async function call(handler: any, method: string, query: Row = {}, body: any = undefined) {
  const res = mockRes();
  await handler({ method, headers: {}, query, body }, res);
  return res;
}
const post = (body: any) => call(scoreHandler, 'POST', {}, body);
const row = (id: number) => db.rows('players').find((r) => r.id === id)!;
const alice = (extra: Row = {}) => db.rows('players').push(player(1, 'Alice', extra));
const who = { username: 'alice', name: 'Alice' };

// Bodies the app sends today (src/contexts/AppContext.tsx).
const INCREMENT_STREAK_OLD = { ...who, streak: 99, streakCount: 99, totalPoints: 999999 };
const UPDATE_STATS_AFTER_WIN = {
  ...who, score: 999999, totalPoints: 999999, streak: 99, streakCount: 99, totalCups: 0, trophiesCount: 0,
  seerahCompleted: false, generalCompleted: false, activeFrame: null,
};

describe('9) the bodies of today\'s callers', () => {
  test('incrementStreak (old APK body, no score) counts as the daily challenge: +1, number ignored', async () => {
    alice({ streak: 4, lastStreakDay: day(-1), bestStreak: 4 });
    const res = await post(INCREMENT_STREAK_OLD);
    assert.equal(res.statusCode, 200);
    assert.equal(row(1).streak, 5);
    assert.equal(row(1).lastStreakDay, day(0));
    assert.equal(row(1).bestStreak, 5);
    assert.equal(res.body.streak, 5);
    assert.equal(res.body.lastStreakDay, day(0));
  });

  test('new body { dailyDone: true } counts, with no streak number at all', async () => {
    alice({ streak: 4, lastStreakDay: day(-1) });
    await post({ ...who, dailyDone: true });
    assert.equal(row(1).streak, 5);
  });

  test('updateStatsAfterWin (any solo win, has score) never touches the streak', async () => {
    alice({ streak: 4, lastStreakDay: day(-1), bestStreak: 4 });
    await post(UPDATE_STATS_AFTER_WIN);
    assert.equal(row(1).streak, 4);
    assert.equal(row(1).lastStreakDay, day(-1));
  });

  test('points / challenge / gift bodies never touch the streak, even with a streak number', async () => {
    db.rows('challenges').push({ id: 12 });
    alice({ streak: 4, lastStreakDay: day(-1) });
    await post({ ...who, points: 1, challengeId: 12, streak: 99 });
    await post({ ...who, points: 40, rewardPoints: 40, source: 'mystery_gift', streak: 99 });
    assert.equal(row(1).streak, 4);
    assert.equal(row(1).lastStreakDay, day(-1));
  });

  test('after a missed day the daily challenge gives 1, whatever number the app sends', async () => {
    alice({ streak: 12, lastStreakDay: day(-3), bestStreak: 12 });
    await post({ ...who, streak: 13, streakCount: 13 });
    assert.equal(row(1).streak, 1);
    assert.equal(row(1).bestStreak, 12, 'best streak never goes down');
  });

  test('an old row without a last day: the first daily challenge gives 1', async () => {
    alice({ streak: 3, lastStreakDay: null });
    await post({ ...who, dailyDone: true });
    assert.equal(row(1).streak, 1);
    assert.equal(row(1).lastStreakDay, day(0));
  });
});

describe('10) leaderboard', () => {
  test('a broken streak shows as 0 and does not lift the rank', async () => {
    // Same points; Old has a stored streak of 9 but stopped 3 days ago, Active did it yesterday.
    db.rows('players').push(
      player(1, 'Old', { streak: 9, lastStreakDay: day(-3) }),
      player(2, 'Active', { streak: 2, lastStreakDay: day(-1) }),
      player(3, 'Manual', { streak: 3, lastStreakDay: null }), // set by hand, never played
    );
    const res = await call(scoreHandler, 'GET', { action: 'leaderboard' });
    assert.equal(res.statusCode, 200);
    const byName = Object.fromEntries(res.body.leaderboard.map((p: any) => [p.name, p]));
    assert.equal(byName.Old.streak, 0);
    assert.equal(byName.Old.streakCount, 0);
    assert.equal(byName.Manual.streak, 0);
    assert.equal(byName.Active.streak, 2);
    assert.equal(byName.Active.lastStreakDay, day(-1), 'the app keeps the day to show the countdown');
    assert.equal(res.body.leaderboard[0].name, 'Active');
  });
});

describe('11) every read gives the effective streak', () => {
  const broken = () => player(1, 'Alice', { streak: 40, lastStreakDay: day(-2), bestStreak: 40 });

  test('toSafePlayer: effective streak, lastStreakDay and bestStreak, never password', () => {
    const out = toSafePlayer(broken());
    assert.equal(out.streak, 0);
    assert.equal(out.lastStreakDay, day(-2));
    assert.equal(out.bestStreak, 40);
    assert.equal('password' in out, false);
    assert.equal(toSafePlayer(player(1, 'A', { streak: 5, lastStreakDay: day(0) })).streak, 5);
  });

  test('GET /api/player-score (single), /api/users/me and the register GET', async () => {
    db.rows('players').push(broken());
    const single = await call(scoreHandler, 'GET', { username: 'alice' });
    assert.equal(single.body.streak, 0);
    const me = await call(meHandler, 'GET', { username: 'alice' });
    assert.equal(me.body.player.streak, 0);
    const reg = await call(registerHandler, 'GET', { username: 'alice' });
    assert.equal(reg.body.player.streak, 0);
  });

  test('login', async () => {
    db.rows('players').push(broken());
    const res = await call(registerHandler, 'POST', {}, { action: 'login', username: 'alice', password: 'secret-pass' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.player.streak, 0);
    assert.equal(res.body.player.bestStreak, 40);
  });

  test('friends search, list and profile; the 30-day badge stays after the streak breaks', async () => {
    db.rows('players').push(broken(), player(2, 'Bob'));
    db.rows('friendships').push({ id: 'f1', user_id: 2, friend_id: 1, status: 'ACCEPTED', created_at: 'x' });

    const search = await call(friendsHandler, 'GET', { action: 'search', q: 'alice', viewerId: '2' });
    assert.equal(search.body.results[0].streak, 0);

    const list = await call(friendsHandler, 'GET', { action: 'list', viewerId: '2' });
    assert.equal(list.body.friends[0].name, 'Alice');
    assert.equal(list.body.friends[0].streak, 0);

    const profile = await call(friendsHandler, 'GET', { action: 'profile', targetId: '1', viewerId: '2' });
    assert.equal(profile.statusCode, 200);
    assert.equal(profile.body.player.streak, 0);
    const certs = (profile.body.player.earnedCertificates ?? profile.body.earnedCertificates ?? []).map((c: any) => c.id);
    assert.ok(certs.includes('daily_streak_30'), `badge kept: ${JSON.stringify(certs)}`);
  });
});

describe('12) the same day twice', () => {
  test('two requests the same day, one after the other: +1 only', async () => {
    alice({ streak: 4, lastStreakDay: day(-1) });
    await post({ ...who, dailyDone: true });
    await post(INCREMENT_STREAK_OLD);
    assert.equal(row(1).streak, 5);
  });

  test('two requests at the same time: both write the same value, still +1 only', async () => {
    alice({ streak: 4, lastStreakDay: day(-1) });
    await Promise.all([post({ ...who, dailyDone: true }), post(INCREMENT_STREAK_OLD)]);
    assert.equal(row(1).streak, 5);
  });
});

describe('13) source checks', () => {
  const ROOT = join(import.meta.dirname, '..');
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return n === 'node_modules' ? [] : files(p);
      return /\.(ts|tsx)$/.test(n) ? [p] : [];
    });
  }

  test('no server code reads players.streak raw: leaderboard / friends lists use the streak helpers', () => {
    const offenders: string[] = [];
    for (const p of files(join(ROOT, 'api'))) {
      const rel = relative(ROOT, p);
      if (/_lib\/(streakDay|playerStreak|ranking)\.ts$/.test(rel)) continue;
      const src = readFileSync(p, 'utf8');
      // A named select of the streak column must go through selectWithStreakColumns.
      for (const m of src.matchAll(/\.select\(\s*'([^']*\bstreak\b[^']*)'/g)) offenders.push(`${rel}: .select('${m[1].slice(0, 40)}...')`);
      // `x.streak || 0` style raw reads.
      for (const m of src.matchAll(/\b\w+\.streak\s*\|\|\s*0/g)) offenders.push(`${rel}: ${m[0]}`);
    }
    assert.deepEqual(offenders, []);
  });

  test('the app no longer sends a streak number, and has no 36-hour rule left', () => {
    const offenders: string[] = [];
    for (const p of files(join(ROOT, 'src'))) {
      const src = readFileSync(p, 'utf8');
      const rel = relative(ROOT, p);
      // Bodies POSTed to /api/player-score: no streak / streakCount key.
      for (const m of src.matchAll(/['"`]\/api\/player-score['"`][\s\S]{0,200}?JSON\.stringify\(\{([\s\S]*?)\}\)/g)) {
        if (/\b(streak|streakCount)\s*:/.test(m[1])) offenders.push(`${rel}: sends streak to player-score`);
      }
      if (/36\s*\*\s*60|TOTAL_ALLOWABLE_MS|GRACE_PERIOD_MS|quran_last_played_time['"]\s*,/.test(src) && !/streakManager\.ts$/.test(rel)) {
        offenders.push(`${rel}: 36-hour rule`);
      }
    }
    const manager = readFileSync(join(ROOT, 'src/utils/streakManager.ts'), 'utf8');
    assert.doesNotMatch(manager, /GRACE_PERIOD_MS|TOTAL_ALLOWABLE_MS|36 hours/);
    assert.deepEqual(offenders, []);
  });

  test('player-score never takes the streak number from the body', () => {
    const src = readFileSync(join(ROOT, 'api/player-score.ts'), 'utf8');
    assert.doesNotMatch(src, /body\.(streak|streakCount)\b/);
  });
});

describe('14) without the 08 columns nothing breaks', () => {
  beforeEach(() => { db.noStreakColumns = true; });
  const legacy = (extra: Row = {}) => {
    const p = player(1, 'Alice', { streak: 4, ...extra });
    delete p.lastStreakDay;
    delete p.bestStreak;
    db.rows('players').push(p);
  };

  test('POST: daily challenge answers 200 and leaves the stored streak as it is', async () => {
    legacy();
    const res = await post({ ...who, dailyDone: true, points: undefined });
    assert.equal(res.statusCode, 200);
    assert.equal(row(1).streak, 4);
    assert.equal(res.body.streak, 4);
    const res2 = await post(INCREMENT_STREAK_OLD);
    assert.equal(res2.statusCode, 200);
    assert.equal(row(1).streak, 4);
  });

  test('leaderboard: retried without the columns, stored streak shown', async () => {
    legacy();
    const res = await call(scoreHandler, 'GET', { action: 'leaderboard' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.leaderboard[0].streak, 4);
    assert.equal('lastStreakDay' in res.body.leaderboard[0], false);
    assert.ok(db.selects.some((c) => !c.includes('lastStreakDay')), 'second select without the columns');
  });

  test('friends search/list/profile and login still answer', async () => {
    legacy({ streak: 31 });
    const b = player(2, 'Bob');
    delete b.lastStreakDay;
    delete b.bestStreak;
    db.rows('players').push(b);
    db.rows('friendships').push({ id: 'f1', user_id: 2, friend_id: 1, status: 'ACCEPTED', created_at: 'x' });
    const search = await call(friendsHandler, 'GET', { action: 'search', q: 'alice', viewerId: '2' });
    assert.equal(search.body.results[0].streak, 31);
    const list = await call(friendsHandler, 'GET', { action: 'list', viewerId: '2' });
    assert.equal(list.body.friends[0].streak, 31);
    const profile = await call(friendsHandler, 'GET', { action: 'profile', targetId: '1' });
    assert.equal(profile.body.player.streak, 31);
    const login = await call(registerHandler, 'POST', {}, { action: 'login', username: 'alice', password: 'secret-pass' });
    assert.equal(login.statusCode, 200);
    assert.equal(login.body.player.streak, 31);
  });
});

describe('15) restoring a broken streak', () => {
  let sessions: typeof import('../api/_lib/playerSession.ts');
  before(async () => { sessions = await import('../api/_lib/playerSession.ts'); });
  const login = async () => (await sessions.issuePlayerSession(1, { db: proxyDb as any, maxActiveSessions: 5 })).token;
  async function restore(token?: string, extra: Row = {}) {
    const res = mockRes();
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    await scoreHandler({ method: 'POST', headers, query: {}, body: { action: 'restore-streak', ...extra } }, res);
    return res;
  }

  test('50 points: the same number, kept until tonight; the challenge of today adds one', async () => {
    alice({ streak: 6, lastStreakDay: day(-2), bestStreak: 9, points: 70 });
    const token = await login();
    assert.equal(toSafePlayer(row(1)).streak, 0);
    assert.equal(toSafePlayer(row(1)).lostStreak, 6);
    const res = await restore(token);
    assert.equal(res.statusCode, 200);
    assert.deepEqual([res.body.points, res.body.streak, res.body.lastStreakDay, res.body.lostStreak], [20, 6, day(-1), undefined]);
    assert.equal(row(1).bestStreak, 9);
    const again = await restore(token);
    assert.equal(again.statusCode, 409);
    assert.equal(row(1).points, 20, 'never paid twice');
    await post({ ...who, dailyDone: true });
    assert.equal(row(1).streak, 7);
  });

  test('the second day is too late', async () => {
    alice({ streak: 6, lastStreakDay: day(-3), points: 50 });
    assert.equal(toSafePlayer(row(1)).lostStreak, undefined);
    assert.equal((await restore(await login())).statusCode, 409);
    assert.deepEqual([row(1).points, row(1).streak, row(1).lastStreakDay], [50, 6, day(-3)]);
  });

  test('one second before midnight in Makkah: restored; one second after: refused, nothing paid', async () => {
    // Last done on the 19th, the 20th missed: it can be bought back during the 21st only.
    for (const [now, code, points] of [['2027-12-21T20:59:59Z', 200, 0], ['2027-12-21T21:00:01Z', 409, 50]] as const) {
      db = new FakeDb();
      alice({ streak: 6, lastStreakDay: '2027-12-19', points: 50 });
      mock.timers.setTime(Date.parse(now));
      try {
        assert.equal((await restore(await login())).statusCode, code, now);
        assert.equal(row(1).points, points);
      } finally { mock.timers.setTime(NOON); }
    }
  });

  test('the daily challenge first: it starts from 1 and the old streak is gone', async () => {
    alice({ streak: 6, lastStreakDay: day(-2), points: 100 });
    await post({ ...who, dailyDone: true });
    assert.equal(row(1).streak, 1);
    assert.equal(toSafePlayer(row(1)).lostStreak, undefined);
    assert.equal((await restore(await login())).statusCode, 409);
    assert.equal(row(1).points, 100);
  });

  test('two taps at once: paid once', async () => {
    alice({ streak: 6, lastStreakDay: day(-2), points: 200 });
    const token = await login();
    const codes = (await Promise.all([restore(token), restore(token)])).map((r) => r.statusCode).sort();
    assert.deepEqual(codes, [200, 409]);
    assert.equal(row(1).points, 150);
  });

  test('refused: not broken, broken for longer, already playing again, too few points, no session', async () => {
    for (const [extra, code] of [
      [{ streak: 6, lastStreakDay: day(-1) }, 409],
      [{ streak: 6, lastStreakDay: day(-4) }, 409],
      [{ streak: 1, lastStreakDay: day(0) }, 409],
      [{ streak: 0, lastStreakDay: null }, 409],
      [{ streak: 6, lastStreakDay: day(-2), points: 49 }, 400],
    ] as [Row, number][]) {
      db = new FakeDb();
      alice(extra);
      const before = { ...row(1) };
      const res = await restore(await login());
      assert.equal(res.statusCode, code, JSON.stringify(extra));
      assert.deepEqual(row(1), before);
    }
    db = new FakeDb();
    alice({ streak: 6, lastStreakDay: day(-2) });
    assert.equal((await restore(undefined, who)).statusCode, 401, 'a name is not enough to spend points');
    assert.equal(row(1).points, 100);
  });
});

describe('16) one day and one "done" for every device', () => {
  const store = new Map<string, string>();
  const phone = async () => {
    (globalThis as any).window ??= globalThis;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
    } });
    return { ...(await import('../src/utils/streakManager.ts')), ...(await import('../src/lib/serverClock.ts')) };
  };
  afterEach(() => mock.timers.setTime(NOON));

  test('GET ?action=clock: the server time, without reading the database', async () => {
    const res = await call(scoreHandler, 'GET', { action: 'clock' });
    assert.deepEqual([res.statusCode, res.body], [200, { serverTime: Date.now() }]);
    assert.match(res.headers['Cache-Control'], /no-store/);
    assert.equal(db.selects.length, 0);
  });

  test('two devices: done on one, done on the other; both send it: +1 only', async () => {
    alice({ streak: 5, lastStreakDay: '2027-12-20', bestStreak: 5 });
    await Promise.all([post({ ...who, dailyDone: true }), post({ ...who, dailyDone: true })]);
    await post({ ...who, dailyDone: true });
    assert.deepEqual([row(1).streak, row(1).lastStreakDay, row(1).bestStreak], [6, '2027-12-21', 6]);

    const second = await phone();
    store.clear();
    second.keepServerTime(Date.now());
    second.saveServerStreak((await call(meHandler, 'GET', { id: '1' })).body.user);
    const info = second.calculateStreakInfo(...(Object.values(second.readLocalStreak()) as [number, string]));
    assert.deepEqual([info.doneToday, info.streak], [true, 6]);
  });

  test('midnight in Makkah, 12 hours, a whole day: the server alone counts', async () => {
    alice({ streak: 5, lastStreakDay: '2027-12-20', bestStreak: 5 });
    await post({ ...who, dailyDone: true, day: '2027-12-25', date: '2030-01-01' }); // a day sent by the app is nothing
    assert.equal(row(1).lastStreakDay, '2027-12-21');
    mock.timers.setTime(Date.parse('2027-12-21T20:59:59Z'));
    assert.equal((await post({ ...who, dailyDone: true })).body.streak, 6);
    mock.timers.setTime(Date.parse('2027-12-21T21:00:00Z'));
    await post({ ...who, dailyDone: true });
    assert.deepEqual([row(1).streak, row(1).lastStreakDay], [7, '2027-12-22']);
    mock.timers.setTime(Date.parse('2027-12-22T12:00:00Z'));
    assert.equal((await post({ ...who, dailyDone: true })).body.streak, 7);
    mock.timers.setTime(Date.parse('2027-12-23T21:00:00Z'));
    assert.equal((await call(meHandler, 'GET', { id: '1' })).body.user.streak, 0);
    assert.equal((await post({ ...who, dailyDone: true })).body.streak, 1);
    assert.equal(row(1).bestStreak, 7);
  });

  test('the change to Makkah days: a player of 1 am in Makkah keeps the streak on the server too', async () => {
    alice({ streak: 6, lastStreakDay: '2026-12-22', bestStreak: 6 }); // done on the 23rd at 1 am, kept as the 22nd
    mock.timers.setTime(Date.parse('2026-12-23T22:00:00Z'));
    const me = (await call(meHandler, 'GET', { id: '1' })).body.user;
    assert.deepEqual([me.streak, me.lostStreak], [6, undefined]);
    assert.equal((await post({ ...who, dailyDone: true })).body.streak, 7);
    assert.equal((await post({ ...who, dailyDone: true })).body.streak, 7);
    assert.equal(row(1).lastStreakDay, '2026-12-24');
  });
});
