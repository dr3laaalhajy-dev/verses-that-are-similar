/**
 * Security sprint C1a: POST /api/player-score rules.
 *   - fields that are not allowed are ignored silently (still 200), so old app versions keep working;
 *   - points 1..5 per request, gift (mystery_gift / daily_gift) up to 50;
 *   - totalPoints / score / cups / totalCups / trophiesCount / ownedCosmetics / powerUps /
 *     equippedNameColor are ignored;
 *   - challengeId is added to completedChallengeIds only if it exists and is new; it never gives
 *     a cup (cups come only from group rooms, /api/1v1). No request to this endpoint raises cups;
 *   - streak numbers from the app are ignored (the server owns it: tests/streak-server.test.ts);
 *     these rows have no "lastStreakDay" (08 SQL not run), so the streak never changes here; certificates false -> true only; quranCompleted needs 100 challenges;
 *   - activeFrame: null or the frame of a certificate the player has;
 *   - room scores (roomId) are never written here;
 *   - enforcePlayerActor runs (only matters when REQUIRE_PLAYER_TOKEN is on).
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/player-score-c1.test.ts
 */
import { test, mock, before, beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  writes: string[] = []; // "<table>.<op>"
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string) { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
  lte(c: string, v: any) { this.filters.push((r) => String(r[c]) <= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  or() { return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    const all = this.db.rows(this.table);
    if (this.op !== 'select') this.db.writes.push(`${this.table}.${this.op}`);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = items.map((item: Row) => {
        const id = this.table === 'player_sessions' ? `sess-${++this.db.seq}` : item.id ?? all.length + 100;
        const row = this.table === 'player_sessions' ? { id, revoked_at: null, revoked_reason: null, ...item } : { id, ...item };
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

let S: typeof import('../api/_lib/playerSession.ts');
let handler: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  S = await import('../api/_lib/playerSession.ts');
  handler = (await import('../api/player-score.ts')).default;
});

const ORIGINAL_FLAG = process.env.REQUIRE_PLAYER_TOKEN;
const CHALLENGE_IDS = [11, 12, 13];
const BASE = {
  id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', isBlocked: false,
  points: 100, cups: 3, streak: 4, completedChallengeIds: [11],
  seerahCompleted: false, generalCompleted: false, quranCompleted: false, activeFrame: null,
  equippedNameColor: null, ownedCosmetics: [], powerUps: { deleteTwo: 3, freezeTime: 3 },
};

beforeEach(() => {
  db = new FakeDb();
  process.env.REQUIRE_PLAYER_TOKEN = 'false'; // production today
  db.rows('players').push(
    { ...BASE, completedChallengeIds: [...BASE.completedChallengeIds], ownedCosmetics: [], powerUps: { ...BASE.powerUps } },
    { ...BASE, id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', completedChallengeIds: [] },
  );
  db.rows('challenges').push(...CHALLENGE_IDS.map((id) => ({ id, keyword: `k${id}` })));
  db.rows('rooms').push({ id: 'room-1', status: 'PLAYING', playersProgress: { 1: { score: 2 } } });
});
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.REQUIRE_PLAYER_TOKEN;
  else process.env.REQUIRE_PLAYER_TOKEN = ORIGINAL_FLAG;
});

async function post(body: any, headers: Record<string, string> = {}) {
  const res = mockRes();
  await handler({ method: 'POST', headers, body, query: {} }, res);
  return res;
}
const alice = () => db.rows('players').find((r) => r.id === 1)!;
const who = { username: 'alice', name: 'Alice' };

/** Fields of alice that changed versus BASE (updatedAt left out). */
function changed(): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(alice())) {
    if (k === 'updatedAt') continue;
    if (JSON.stringify(v) !== JSON.stringify((BASE as Row)[k])) out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1) The ten callers in src, with the bodies they send today
// ---------------------------------------------------------------------------
describe('1) the ten callers keep working', () => {
  test('AppContext claimDailyGiftReward (gift): +points only', async () => {
    const res = await post({ ...who, points: 40, rewardPoints: 40, isReward: true, source: 'mystery_gift', totalPoints: 999999 });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.points, 140);
    assert.deepEqual(changed(), { points: 140 });
  });

  test('AppContext incrementStreak: nothing else changes (before the 08 SQL the streak stays as it is)', async () => {
    const res = await post({ ...who, streak: 5, streakCount: 5, totalPoints: 999999 });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), {});
  });

  test('AppContext addPoint (solo): +points, new real challenge added, no cup', async () => {
    const res = await post({ ...who, points: 1, totalPoints: 999999, challengeId: 12 });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { points: 101, completedChallengeIds: [11, 12] });
  });

  test('AppContext addPoint (room): +points, no challengeId, no cup', async () => {
    const res = await post({ ...who, points: 3, totalPoints: 999999, challengeId: undefined });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { points: 103 });
  });

  test('AppContext updateStatsAfterWin: no points/cups/streak change', async () => {
    const res = await post({
      ...who, score: 999999, totalPoints: 999999, streak: 5, streakCount: 5, totalCups: 0, trophiesCount: 0,
      seerahCompleted: false, generalCompleted: false, activeFrame: null,
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), {});
  });

  test('AppContext profile sync (certificates + frame)', async () => {
    const res = await post({ name: 'Alice', username: 'alice', seerahCompleted: true, generalCompleted: false, activeFrame: 'seerah' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { seerahCompleted: true, activeFrame: 'seerah' });
  });

  test('AppContext saveScore (solo): new challenge added, no cup, no points', async () => {
    const res = await post({
      ...who, totalPoints: 999999, cups: 0, totalCups: 0, challengeId: 13, roomId: undefined, score: 999999,
      seerahCompleted: false, generalCompleted: false, quranCompleted: false,
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { completedChallengeIds: [11, 13] });
  });

  test('AppContext saveScore (in a room): 400 as before, nothing written', async () => {
    const res = await post({ ...who, totalPoints: 1, cups: 0, totalCups: 0, challengeId: 12, roomId: 'room-1', score: 5 });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(db.writes, []);
  });

  test('IslamicQuiz: seerah certificate', async () => {
    const res = await post({ name: 'Alice', username: 'alice', seerahCompleted: true, generalCompleted: undefined });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { seerahCompleted: true });
  });

  test('GlobalOverlays: certificate + frame', async () => {
    const res = await post({ name: 'Alice', username: 'alice', seerahCompleted: true, generalCompleted: false, activeFrame: 'seerah' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { seerahCompleted: true, activeFrame: 'seerah' });
  });

  test('AppRouter open certificate: general + frame', async () => {
    const res = await post({ name: 'Alice', username: 'alice', seerahCompleted: false, generalCompleted: true, activeFrame: 'general' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(changed(), { generalCompleted: true, activeFrame: 'general' });
  });

  test('AppRouter select frame: remove the frame (null)', async () => {
    alice().seerahCompleted = true;
    alice().activeFrame = 'seerah';
    const res = await post({ name: 'Alice', username: 'alice', activeFrame: null });
    assert.equal(res.statusCode, 200);
    assert.equal(alice().activeFrame, null);
  });
});

// ---------------------------------------------------------------------------
// 2) - 5) points and cups
// ---------------------------------------------------------------------------
describe('2-5) points and cups', () => {
  test('2) totalPoints and score are ignored', async () => {
    for (const body of [{ totalPoints: 999999 }, { score: 999999 }, { totalPoints: 0 }]) {
      const res = await post({ ...who, ...body });
      assert.equal(res.statusCode, 200);
    }
    assert.equal(alice().points, 100);
  });

  test('3) cups / totalCups / trophiesCount are ignored (no reset, no raise)', async () => {
    for (const body of [{ totalCups: 0 }, { trophiesCount: 0 }, { cups: 50 }, { totalCups: 9999, trophiesCount: 9999 }]) {
      const res = await post({ ...who, ...body });
      assert.equal(res.statusCode, 200);
    }
    assert.equal(alice().cups, 3);
  });

  test('4) points: 100 gives 5; -3, "abc", 2.5, 0 give nothing', async () => {
    await post({ ...who, points: 100 });
    assert.equal(alice().points, 105);
    for (const p of [-3, 'abc', 2.5, 0, null, '']) {
      const res = await post({ ...who, points: p });
      assert.equal(res.statusCode, 200);
    }
    assert.equal(alice().points, 105);
  });

  test('5) gift up to 50; isReward with another source counts as normal points (<= 5)', async () => {
    await post({ ...who, rewardPoints: 5000, points: 5000, isReward: true, source: 'mystery_gift' });
    assert.equal(alice().points, 150);
    await post({ ...who, rewardPoints: 30, source: 'daily_gift' });
    assert.equal(alice().points, 180);
    await post({ ...who, rewardPoints: 5000, isReward: true, source: 'hacker' });
    assert.equal(alice().points, 185);
    await post({ ...who, points: 5000, action: 'reward' });
    assert.equal(alice().points, 190);
  });
});

// ---------------------------------------------------------------------------
// 7) challengeId
// ---------------------------------------------------------------------------
describe('7) challengeId', () => {
  test('existing and new: added to the list, cups unchanged; repeated: nothing', async () => {
    await post({ ...who, challengeId: 12 });
    assert.equal(alice().cups, 3);
    assert.deepEqual(alice().completedChallengeIds, [11, 12]);
    await post({ ...who, challengeId: 12 });
    await post({ ...who, challengeId: '12' });
    assert.equal(alice().cups, 3);
    assert.deepEqual(alice().completedChallengeIds, [11, 12]);
  });

  test('already completed before: nothing', async () => {
    await post({ ...who, challengeId: 11 });
    assert.equal(alice().cups, 3);
  });

  test('not in the challenges table, or not a whole number: nothing (still 200)', async () => {
    for (const id of [999, 424242, -1, 1.5, 'abc']) {
      const res = await post({ ...who, challengeId: id });
      assert.equal(res.statusCode, 200);
    }
    assert.equal(alice().cups, 3);
    assert.deepEqual(alice().completedChallengeIds, [11]);
  });

  test('a new challenge never gives a cup, even many of them with every other field', async () => {
    for (const id of CHALLENGE_IDS) {
      await post({ ...who, challengeId: id, cups: 1, totalCups: 50, trophiesCount: 50, points: 1, isReward: true, source: 'mystery_gift' });
    }
    assert.equal(alice().cups, 3);
    assert.deepEqual(alice().completedChallengeIds, [11, 12, 13]);
  });
});

// ---------------------------------------------------------------------------
// Streak (C1a part only)
// ---------------------------------------------------------------------------
describe('streak: numbers from the app are never used', () => {
  test('before the 08 SQL (no lastStreakDay column): any value, even current + 1, changes nothing', async () => {
    for (const s of [100, 0, 1, 4, 5, -5, 'x']) await post({ ...who, streak: s, streakCount: s });
    await post({ ...who, dailyDone: true });
    assert.equal(alice().streak, 4);
    assert.equal('lastStreakDay' in alice(), false);
  });
});

// ---------------------------------------------------------------------------
// 9) - 12) certificates, frame, cosmetics
// ---------------------------------------------------------------------------
describe('9-12) certificates, frame, cosmetics', () => {
  test('9) seerah/general false never removes a certificate; true sets it', async () => {
    alice().seerahCompleted = true;
    await post({ ...who, seerahCompleted: false, generalCompleted: false });
    assert.equal(alice().seerahCompleted, true);
    await post({ ...who, generalCompleted: true });
    assert.equal(alice().generalCompleted, true);
  });

  test('10) quranCompleted needs 100 completed challenges on the server', async () => {
    await post({ ...who, quranCompleted: true });
    assert.equal(alice().quranCompleted, false);
    alice().completedChallengeIds = Array.from({ length: 100 }, (_, i) => i + 1000);
    await post({ ...who, quranCompleted: true });
    assert.equal(alice().quranCompleted, true);
    await post({ ...who, quranCompleted: false });
    assert.equal(alice().quranCompleted, true);
  });

  test('11) activeFrame: no certificate -> ignored; unknown -> ignored; null -> accepted', async () => {
    await post({ ...who, activeFrame: 'seerah' });
    assert.equal(alice().activeFrame, null);
    alice().generalCompleted = true;
    await post({ ...who, activeFrame: 'hacker' });
    assert.equal(alice().activeFrame, null);
    await post({ ...who, activeFrame: 'general' });
    assert.equal(alice().activeFrame, 'general');
    await post({ ...who, activeFrame: null });
    assert.equal(alice().activeFrame, null);
  });

  test('12) ownedCosmetics / powerUps / equippedNameColor are never written', async () => {
    const res = await post({ ...who, ownedCosmetics: ['gold'], powerUps: { deleteTwo: 999, freezeTime: 999 }, equippedNameColor: '#fff' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(alice().ownedCosmetics, []);
    assert.deepEqual(alice().powerUps, BASE.powerUps);
    assert.equal(alice().equippedNameColor, null);
    assert.deepEqual(db.writes, []);
  });
});

// ---------------------------------------------------------------------------
// 13) - 15) rooms, blocked players, enforcePlayerActor
// ---------------------------------------------------------------------------
describe('13-15) rooms, blocked, token', () => {
  test('13) roomId + playerId + score: 200, the room is not written', async () => {
    const res = await post({ roomId: 'room-1', playerId: 1, score: 999 });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(db.rows('rooms')[0].playersProgress, { 1: { score: 2 } });
    assert.deepEqual(db.writes, []);
  });

  test('13) roomId alone: 400 as before; unknown room: 200 success (the room is not read any more)', async () => {
    assert.equal((await post({ roomId: 'room-1' })).statusCode, 400);
    const unknown = await post({ roomId: 'nope', playerId: 1, score: 1 });
    assert.equal(unknown.statusCode, 200);
    assert.deepEqual(unknown.body, { success: true, message: 'Room scores are saved by /api/1v1' });
    assert.deepEqual(db.writes, []);
  });

  test('13) no response to a roomId request ever holds the room (its questions and answers)', async () => {
    db.rows('rooms')[0].challengeIds = [{ id: 1, correctText: 'السر', options: [{ text: 'السر', isCorrect: true }] }];
    const bodies = [
      { roomId: 'room-1', playerId: 1, score: 999 },
      { roomId: 'room-1', playerId: 'alice', score: 0 },
      { roomId: 'nope', playerId: 1, score: 1 },
      { ...who, roomId: 'room-1', playerId: 1, score: 3, points: 1 },
    ];
    for (const b of bodies) {
      const res = await post(b);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(Object.keys(res.body).sort(), ['message', 'success']);
      const raw = JSON.stringify(res.body);
      assert.doesNotMatch(raw, /challengeIds|playersProgress|currentAnswers|correctText|السر/);
    }
    assert.deepEqual(db.writes, []);
  });

  test('14) a blocked player still gets 403 and nothing is written', async () => {
    alice().isBlocked = true;
    const res = await post({ ...who, points: 5 });
    assert.equal(res.statusCode, 403);
    assert.equal(alice().points, 100);
  });

  test('15) token on: A\'s token naming B -> 403; A\'s own -> 200', async () => {
    process.env.REQUIRE_PLAYER_TOKEN = 'true';
    const token = (await S.issuePlayerSession(1, { db: proxyDb as any, maxActiveSessions: 5 })).token;
    const auth = { authorization: `Bearer ${token}` };
    const bad = await post({ username: 'bob', name: 'Bob', points: 5 }, auth);
    assert.equal(bad.statusCode, 403);
    assert.equal(db.rows('players').find((r) => r.id === 2)!.points, 100);
    const ok = await post({ username: 'alice', name: 'Alice', points: 5 }, auth);
    assert.equal(ok.statusCode, 200);
    assert.equal(alice().points, 105);
  });

  test('15) token on, no token: 401 and nothing written', async () => {
    process.env.REQUIRE_PLAYER_TOKEN = 'true';
    const res = await post({ ...who, points: 5 });
    assert.equal(res.statusCode, 401);
    assert.equal(alice().points, 100);
  });

  test('15) token off (production today): no token needed, works as before', async () => {
    const res = await post({ username: 'bob', name: 'Bob', points: 2 });
    assert.equal(res.statusCode, 200);
    assert.equal(db.rows('players').find((r) => r.id === 2)!.points, 102);
  });

  test('15) the handler calls enforcePlayerActor on POST', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'api/player-score.ts'), 'utf8');
    assert.match(src, /await enforcePlayerActor\(req, res, SCORE_ACTOR_SPEC\)/);
  });
});

// ---------------------------------------------------------------------------
// 16) Every field the app sends to /api/player-score is a known field
// ---------------------------------------------------------------------------
const KNOWN_FIELDS = new Set([
  // identity
  'username', 'name', 'playerId',
  // buys a broken streak back (api/_lib/streakRestore.ts)
  'action',
  // used
  'points', 'rewardPoints', 'isReward', 'source', 'challengeId', 'mode', 'dailyDone',
  // old APKs only (the server ignores the number; the body shape marks the daily challenge)
  'streak', 'streakCount',
  'seerahCompleted', 'generalCompleted', 'quranCompleted', 'activeFrame', 'roomId', 'score',
  // sent but ignored by the server
  'totalPoints', 'cups', 'totalCups', 'trophiesCount',
]);

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...listSourceFiles(p));
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

describe('16) fields sent by the app', () => {
  test('every POST body sent to /api/player-score uses known fields only', () => {
    const root = join(import.meta.dirname, '..');
    const found: { where: string; keys: string[] }[] = [];
    for (const p of listSourceFiles(join(root, 'src'))) {
      const src = readFileSync(p, 'utf8');
      for (const m of src.matchAll(/fetch\(\s*['"`]\/api\/player-score['"`]\s*,\s*\{/g)) {
        const seg = src.slice(m.index!, m.index! + 2000);
        const b = seg.indexOf('JSON.stringify({');
        assert.ok(b >= 0, `${relative(root, p)}: POST without JSON.stringify({ ... })`);
        let depth = 0, end = b + 'JSON.stringify('.length;
        for (; end < seg.length; end++) {
          if (seg[end] === '{') depth++;
          else if (seg[end] === '}' && --depth === 0) break;
        }
        const obj = seg.slice(b + 'JSON.stringify({'.length, end)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        const keys: string[] = [];
        let d = 0, cur = '';
        for (const ch of obj) {
          if ('([{'.includes(ch)) d++;
          if (')]}'.includes(ch)) d--;
          if (ch === ',' && d === 0) { keys.push(cur); cur = ''; } else cur += ch;
        }
        keys.push(cur);
        const names = keys.map((k) => (k.trim().match(/^([A-Za-z_$][\w$]*)/) ?? [])[1]).filter(Boolean) as string[];
        found.push({ where: `${relative(root, p)}:${src.slice(0, m.index!).split('\n').length}`, keys: names });
      }
    }
    assert.equal(found.length, 11, `expected the 11 POST callers, found ${found.length}`);
    const unknown = found.map((f) => ({ where: f.where, extra: f.keys.filter((k) => !KNOWN_FIELDS.has(k)) })).filter((f) => f.extra.length);
    assert.deepEqual(unknown, []);
  });
});

// ---------------------------------------------------------------------------
// Cups come only from group rooms: no path in player-score writes cups
// ---------------------------------------------------------------------------
describe('no player-score path raises cups', () => {
  test('source: the POST handler never writes cups', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'api/player-score.ts'), 'utf8');
    const post = src.slice(src.indexOf("if (req.method !== 'POST')"));
    assert.doesNotMatch(post, /updateData\.cups|\bcups\s*:/);
  });

  test('behaviour: every caller body (and the room branch) leaves cups unchanged', async () => {
    const bodies = [
      { ...who, points: 40, rewardPoints: 40, isReward: true, source: 'mystery_gift', totalPoints: 1 },
      { ...who, streak: 5, streakCount: 5, totalPoints: 1 },
      { ...who, points: 1, totalPoints: 1, challengeId: 12 },
      { ...who, score: 1, totalPoints: 1, streak: 6, streakCount: 6, totalCups: 99, trophiesCount: 99, seerahCompleted: true, activeFrame: 'seerah' },
      { ...who, totalPoints: 1, cups: 1, totalCups: 99, challengeId: 13, score: 1, quranCompleted: true },
      { roomId: 'room-1', playerId: 1, score: 99 },
      { ...who, cups: 5 },
    ];
    for (const b of bodies) {
      const res = await post(b);
      assert.equal(res.statusCode, 200);
    }
    assert.equal(alice().cups, 3);
  });
});
