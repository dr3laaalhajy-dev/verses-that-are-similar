/**
 * Group challenge ranking (api/_lib/roomRanking.ts) and the rewards given by api/1v1.ts:
 *   - cup to every finisher with the top room score; nobody else, even on a tie below
 *   - order: room points, then the global leaderboard (effective streak), then the id
 *   - 6+ finishers: +30 / +20 / +10 by shown place; withdrawn players are not ranked
 *   - winnerId = first place; "من أنا؟" rooms get nothing
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ranking.test.ts
 */
import { describe, test, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rankRoomPlayers,
  toLeaderboardMap,
  isRoomFinisher,
  ROOM_RANK_BONUS,
  roomBalanceBonus,
} from '../api/_lib/roomRanking.ts';
import { streakDayOf } from '../api/_lib/streakDay.ts';
import { sortRoomResultPlayers, savedRoomRewards } from '../src/lib/roomResults.ts';
import {
  ROOM_MIN_QUESTIONS_FOR_REWARDS,
  ROOM_MIN_QUESTIONS_WARNING,
  ROOM_MIN_QUESTIONS_RESULTS_NOTE,
  roomRewardQuestionCount,
  roomQuestionsAllowRewards,
  showRoomMinQuestionsWarning,
  ROOM_MIN_ACCURACY_FOR_CUP,
  ROOM_CUP_ACCURACY_NOTE,
  meetsCupAccuracy,
} from '../api/_lib/roomRanking.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import GroupResultsBoard from '../src/components/GroupResultsBoard.tsx';

const Q = 10; // ROOM_MIN_QUESTIONS_FOR_REWARDS: rooms below it give no reward (S14-S18)
const TODAY = '2026-12-10';
/** 80% correct: enough for the cup (ROOM_MIN_ACCURACY_FOR_CUP). */
const MASTERED = Math.round(Q * 0.8);
const done = (score: number, extra: Record<string, any> = {}) => ({ answersCount: Q, progress: 100, finalTotalScore: score, score, correctCount: MASTERED, ...extra });
const ids = (r: { id: number }[]) => r.map((p) => p.id);

describe('rankRoomPlayers (pure)', () => {
  test('two tied at the top: both get a cup, the leaderboard decides who is shown first', () => {
    const board = toLeaderboardMap([
      { id: 1, points: 100, cups: 0, streak: 0 },
      { id: 2, points: 500, cups: 0, streak: 0 },
      { id: 3, points: 9999, cups: 9, streak: 0 },
    ]);
    const r = rankRoomPlayers({ 1: done(40), 2: done(40), 3: done(30) }, Q, board, TODAY);
    assert.deepEqual(ids(r), [2, 1, 3]);
    assert.deepEqual(r.map((p) => p.earnedTrophies), [1, 1, 0]);
    assert.deepEqual(r.map((p) => p.rank), [1, 2, 3]);
  });

  test('three tied at the top: all three get a cup', () => {
    const r = rankRoomPlayers({ 1: done(20), 2: done(20), 3: done(20), 4: done(10) }, Q, new Map(), TODAY);
    assert.deepEqual(r.map((p) => p.earnedTrophies), [1, 1, 1, 0]);
  });

  test('a tie on second place only: no cup for them', () => {
    const r = rankRoomPlayers({ 1: done(50), 2: done(30), 3: done(30) }, Q, new Map(), TODAY);
    assert.deepEqual(ids(r), [1, 2, 3]);
    assert.deepEqual(r.map((p) => p.earnedTrophies), [1, 0, 0]);
  });

  test('tied in the room and on the leaderboard: the smaller id first', () => {
    const board = toLeaderboardMap([
      { id: 7, points: 10, cups: 1, streak: 2 },
      { id: 3, points: 10, cups: 1, streak: 2 },
    ]);
    const r = rankRoomPlayers({ 7: done(15), 3: done(15) }, Q, board, TODAY);
    assert.deepEqual(ids(r), [3, 7]);
  });

  test('the effective streak is used: a broken streak counts as 0', () => {
    // same points / cups; 9 has streak 10 but its last day is long gone, 4 has 1 for today
    const board = toLeaderboardMap([
      { id: 9, points: 0, cups: 0, streak: 10, lastStreakDay: '2026-11-01' },
      { id: 4, points: 0, cups: 0, streak: 1, lastStreakDay: TODAY },
    ]);
    const r = rankRoomPlayers({ 9: done(5), 4: done(5) }, Q, board, TODAY);
    assert.deepEqual(ids(r), [4, 9]);
  });

  test('finishTime does not change the order', () => {
    const r = rankRoomPlayers({ 2: done(10, { finishTime: 1 }), 1: done(10, { finishTime: 999 }) }, Q, new Map(), TODAY);
    assert.deepEqual(ids(r), [1, 2]);
  });

  test('6 finishers: +30 / +20 / +10 by shown place, even when 1st and 2nd both get a cup', () => {
    const r = rankRoomPlayers({ 1: done(50), 2: done(50), 3: done(40), 4: done(30), 5: done(20), 6: done(10) }, Q, new Map(), TODAY);
    assert.deepEqual(r.map((p) => p.rankBonus), [30, 20, 10, 0, 0, 0]);
    assert.deepEqual(r.map((p) => p.earnedTrophies), [1, 1, 0, 0, 0, 0]);
    assert.ok(r.every((p) => p.isEligibleForBonus));
    assert.deepEqual([...ROOM_RANK_BONUS], [30, 20, 10]);
  });

  test('top score 0: nobody gets a cup, places stay', () => {
    const r = rankRoomPlayers({ 1: done(0), 2: done(0), 3: done(0) }, Q, new Map(), TODAY);
    assert.deepEqual(ids(r), [1, 2, 3]);
    assert.deepEqual(r.map((p) => p.rank), [1, 2, 3]);
    assert.ok(r.every((p) => p.earnedTrophies === 0));
    const neg = rankRoomPlayers({ 1: done(-5), 2: done(-9) }, Q, new Map(), TODAY);
    assert.ok(neg.every((p) => p.earnedTrophies === 0));
  });

  test('6 finishers with zero scores: no bonus for a score of 0, the others keep theirs', () => {
    const r = rankRoomPlayers({ 1: done(20), 2: done(0), 3: done(0), 4: done(0), 5: done(0), 6: done(0) }, Q, new Map(), TODAY);
    assert.deepEqual(r.map((p) => p.rank), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(r.map((p) => p.rankBonus), [30, 0, 0, 0, 0, 0]);
    assert.deepEqual(r.map((p) => p.earnedTrophies), [1, 0, 0, 0, 0, 0]);
    const allZero = rankRoomPlayers({ 1: done(0), 2: done(0), 3: done(0), 4: done(0), 5: done(0), 6: done(0) }, Q, new Map(), TODAY);
    assert.ok(allZero.every((p) => p.rankBonus === 0 && p.earnedTrophies === 0 && p.isEligibleForBonus));
  });

  test('5 finishers (a 6th withdrew): no bonus', () => {
    const r = rankRoomPlayers({ 1: done(50), 2: done(40), 3: done(30), 4: done(20), 5: done(10), 6: done(99, { isAbandoned: true }) }, Q, new Map(), TODAY);
    assert.equal(r.length, 5);
    assert.ok(r.every((p) => p.rankBonus === 0 && !p.isEligibleForBonus));
  });

  test('withdrawn, left, excluded or unfinished players are not ranked', () => {
    const r = rankRoomPlayers({
      1: done(10),
      2: done(90, { isResigned: true }),
      3: done(90, { hasLeft: true }),
      4: done(90, { status: 'abandoned' }),
      5: done(90, { isDisqualified: true }),
      6: { answersCount: 2, progress: 40, score: 90 },
      __rematch: { nextRoomId: 'x' },
      _firstCorrectUserId: 1,
    }, Q, new Map(), TODAY);
    assert.deepEqual(ids(r), [1]);
    assert.equal(r[0].earnedTrophies, 0); // a lone finisher gets no cup
    assert.equal(isRoomFinisher({ roundHistory: Array.from({ length: Q }, (_, i) => i) }, Q), true);
  });
});

// ---------------------------------------------------------------------------
// Server: api/1v1.ts with a fake database
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
class Db {
  tables: Record<string, Row[]> = {};
  noStreakColumns = false;
  /** Random delay before every query (to interleave concurrent requests). */
  delayMs = 0;
  /** players id -> how many updates of that row fail with a database error. */
  failUpdates: Record<number, number> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Qy(this, t); }
}
class Qy {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any; cols = '*';
  constructor(private db: Db, private t: string) {}
  select(c?: string) { if (this.op === 'select' && c) this.cols = c; return this; }
  /** 'col', 'col->key' or 'col->>key' (JSON path, like PostgREST). */
  static val(r: Row, c: string) {
    const m = c.match(/^(\w+)->>?(\w+)$/);
    return m ? r[m[1]]?.[m[2]] : r[c];
  }
  eq(c: string, v: any) { this.f.push((r) => String(Qy.val(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Qy.val(r, c) ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  match() { return this; } ilike() { return this; } limit() { return this; } order() { return this; } or() { return this; } neq() { return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  delete() { this.op = 'delete'; return this; }
  async run() {
    if (this.db.delayMs) await new Promise((r) => setTimeout(r, Math.random() * this.db.delayMs));
    if (this.op === 'select' && this.db.noStreakColumns && /lastStreakDay/.test(this.cols)) {
      return { data: null, error: { code: '42703', message: 'column players.lastStreakDay does not exist' } };
    }
    const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r)));
    if (this.op === 'update' && this.t === 'players' && m.length && (this.db.failUpdates[m[0].id] || 0) > 0) {
      this.db.failUpdates[m[0].id]--;
      return { data: null, error: { message: 'network error (test)' } };
    }
    if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p)));
    return { data: clone(m), error: null };
  }
  async maybeSingle() { const r = await this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
let db = new Db();
const proxy = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}) }) };
let handler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  handler = (await import('../api/1v1.ts')).default;
});
beforeEach(() => { delete process.env.REQUIRE_PLAYER_TOKEN; });

const call = async (body: any, method: 'POST' | 'GET' = 'POST') => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const o = console.error, w = console.warn; console.error = console.warn = () => {};
  const req = method === 'GET' ? { method, body: undefined, query: body, headers: {} } : { method, body, query: {}, headers: {} };
  try { await handler(req, res); } finally { console.error = o; console.warn = w; }
  return res;
};

/**
 * A room where every player but the last already finished with `scores[i]` points; the last one
 * has `scores[last]` points judged by the server (basePoints) and then finishes through
 * submit-progress (the score it sends is not trusted any more: tests/server-judges.test.ts).
 * Players rows: given leaderboard data.
 */
const seedRoom = (scores: number[], players: Row[] = [], extraRoom: Row = {}, extraProgress: Record<number, Row> = {}) => {
  db = new Db();
  const pp: any = {};
  scores.forEach((s, i) => {
    const id = i + 1;
    const lb = players.find((p) => p.id === id) || {};
    db.rows('players').push({ id, name: 'P' + id, username: 'p' + id, points: 0, cups: 0, streak: 0, lastStreakDay: null, ...lb });
    if (i < scores.length - 1) {
      // finishTime is not a number: these players are "finished" but outside the +10 early-finish
      // bonus (which needs > 70% correct and would otherwise change the room scores of the fixture).
      pp[String(id)] = { name: 'P' + id, basePoints: s, score: s, correctCount: MASTERED, answersCount: Q, progress: 100, finishTime: 'seeded', ...(extraProgress[id] || {}) };
    } else {
      pp[String(id)] = { name: 'P' + id, basePoints: s, score: s, correctCount: MASTERED, finishTime: 'seeded', ...(extraProgress[id] || {}) };
    }
  });
  db.rows('rooms').push({ id: 'r', status: 'PLAYING', transitionMode: 'ASYNC', player1Id: 1, questionCount: Q, currentQuestionIndex: 0, currentAnswers: {}, playersProgress: pp, challengeIds: [], ...extraRoom });
};
const finishLast = (scores: number[]) =>
  call({ action: 'submit-progress', roomId: 'r', playerId: scores.length, progress: 100, isFinished: true, score: scores[scores.length - 1] });
const player = (id: number) => db.rows('players').find((p) => p.id === id)!;
const room = () => db.rows('rooms')[0];
const prog = (id: number) => room().playersProgress[String(id)];

describe('api/1v1.ts gives the rewards by the shared ranking', () => {
  test('two tied at the top: both +1 cup, the leaderboard leader is winnerId and rank 1', async () => {
    const scores = [40, 40, 10];
    seedRoom(scores, [{ id: 1, points: 50 }, { id: 2, points: 900 }]);
    const res = await finishLast(scores);
    assert.equal(res.statusCode, 200);
    assert.equal(room().status, 'FINISHED');
    assert.equal(player(1).cups, 1);
    assert.equal(player(2).cups, 1);
    assert.equal(player(3).cups, 0);
    assert.equal(room().winnerId, 2);
    assert.deepEqual([1, 2, 3].map((id) => prog(id).rank), [2, 1, 3]);
    assert.deepEqual([1, 2, 3].map((id) => prog(id).earnedTrophies), [1, 1, 0]);
  });

  test('three tied at the top: three cups', async () => {
    const scores = [20, 20, 20, 5];
    seedRoom(scores);
    await finishLast(scores);
    assert.deepEqual([1, 2, 3, 4].map((id) => player(id).cups), [1, 1, 1, 0]);
    assert.equal(room().winnerId, 1); // all zero on the leaderboard: smallest id
  });

  test('a tie on second place only: no cup for them', async () => {
    const scores = [30, 30, 50];
    seedRoom(scores);
    await finishLast(scores);
    assert.deepEqual([1, 2, 3].map((id) => player(id).cups), [0, 0, 1]);
    assert.equal(room().winnerId, 3);
  });

  test('a full tie (room and leaderboard): the smaller id is first', async () => {
    const scores = [25, 25];
    seedRoom(scores, [{ id: 1, points: 7, cups: 2, streak: 1 }, { id: 2, points: 7, cups: 2, streak: 1 }]);
    await finishLast(scores);
    assert.equal(room().winnerId, 1);
    assert.equal(prog(1).rank, 1);
    assert.equal(prog(2).rank, 2);
    assert.equal(player(1).cups, 3);
    assert.equal(player(2).cups, 3);
  });

  test('top score 0 with 6 players: no cup and no bonus given or saved', async () => {
    const scores = [0, 0, 0, 0, 0, 0];
    seedRoom(scores, [{ id: 3, points: 100 }]);
    await finishLast(scores);
    assert.equal(room().status, 'FINISHED');
    assert.ok([1, 2, 3, 4, 5, 6].every((id) => player(id).cups === 0));
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => player(id).points), [0, 0, 100, 0, 0, 0]);
    assert.ok([1, 2, 3, 4, 5, 6].every((id) => prog(id).earnedTrophies === 0 && prog(id).rankBonus === 0));
    assert.equal(prog(3).rank, 1); // places stay: the leaderboard leader is first
    assert.equal(room().winnerId, 3);
  });

  test('6 finishers: +30 / +20 / +10 saved and given by shown place', async () => {
    const scores = [60, 50, 40, 30, 20, 10];
    seedRoom(scores);
    await finishLast(scores);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => player(id).points), [30, 20, 10, 0, 0, 0]);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).rankBonus), [30, 20, 10, 0, 0, 0]);
    assert.ok([1, 2, 3, 4, 5, 6].every((id) => prog(id).isEligibleForBonus === true));
    assert.equal(player(1).cups, 1);
  });

  test('a withdrawn player is not ranked and gets nothing, even with a higher score', async () => {
    const scores = [99, 10, 5];
    seedRoom(scores, [], {}, { 1: { isAbandoned: true, status: 'abandoned' } });
    await finishLast(scores);
    assert.equal(player(1).cups, 0);
    assert.equal(prog(1).rank, undefined);
    assert.equal(room().winnerId, 2);
    assert.equal(player(2).cups, 1);
  });

  test('finishing first no longer wins a tie', async () => {
    // P1 finished at 1001, P2 at 1002; same room score, P2 leads the leaderboard
    const scores = [15, 15];
    seedRoom(scores, [{ id: 2, cups: 1 }]);
    await finishLast(scores);
    assert.equal(room().winnerId, 2);
  });

  test('without the 08 streak columns the ranking still works (stored streak)', async () => {
    const scores = [15, 15];
    seedRoom(scores, [{ id: 1, streak: 0 }, { id: 2, streak: 3 }]);
    for (const p of db.rows('players')) delete p.lastStreakDay;
    db.noStreakColumns = true;
    await finishLast(scores);
    assert.equal(room().winnerId, 2);
    assert.equal(player(1).cups, 1); // tied at the top: both get a cup
    assert.equal(player(2).cups, 1);
  });

  test('"من أنا؟" rooms: no cup, no bonus', async () => {
    const scores = [60, 50, 40, 30, 20, 10];
    seedRoom(scores, [], { gameMode: 'WHO_AM_I' });
    await finishLast(scores);
    assert.ok([1, 2, 3, 4, 5, 6].every((id) => player(id).cups === 0 && player(id).points === 0));
    assert.equal(prog(1).earnedTrophies, undefined);
  });

  test('applyRoomTrophies and calculateResults share the ranking (source)', () => {
    const src = readFileSync(new URL('../api/1v1.ts', import.meta.url), 'utf8');
    const apply = src.slice(src.indexOf('async function applyRoomTrophies('), src.indexOf('function evaluateQuestionScores('));
    const calc = src.slice(src.indexOf('function calculateResults('), src.indexOf('const finalizeRoomScores'));
    assert.match(calc, /rankRoomPlayers\(/);
    assert.match(src, /function markRoomRanks[\s\S]*?rankRoomPlayers\(/);
    assert.match(apply, /markRoomRanks\(/);
    assert.doesNotMatch(apply + calc, /finishTime - b\.finishTime/);
    assert.doesNotMatch(apply, /bonusPoints = 50/);
    assert.equal(typeof streakDayOf(), 'string');
  });
});

// ---------------------------------------------------------------------------
// Results screen = server
// ---------------------------------------------------------------------------
/** What GroupGameResultsPage gets: getFullRoom participants + the saved playersProgress. */
const screenPlayers = async () => {
  const full = (await call({ action: 'poll', roomId: 'r', playerId: 1 }, 'GET')).body;
  const progress = full?.playersProgress || room().playersProgress;
  const participants = full?.participants?.length ? full.participants : db.rows('players');
  return participants.map((p: any) => {
    const prog = progress[String(p.id)] || {};
    const isAbandoned = Boolean(prog.isAbandoned || prog.status === 'abandoned' || prog.isResigned || prog.isDisqualified || prog.hasLeft);
    return {
      ...p,
      isAbandoned,
      score: isAbandoned ? 0 : (prog.finalTotalScore ?? prog.score ?? 0),
      rank: isAbandoned ? null : (typeof prog.rank === 'number' ? prog.rank : null),
      ...savedRoomRewards({ ...prog, isAbandoned }),
    };
  });
};

describe('the results screen shows the server order and rewards', () => {
  test('two tied at the top + 6 players: same order, cups and bonus as the server', async () => {
    const scores = [40, 40, 30, 20, 10, 40];
    seedRoom(scores, [{ id: 1, points: 10 }, { id: 2, points: 500 }, { id: 6, cups: 3 }]);
    await finishLast(scores);
    const shown = sortRoomResultPlayers(await screenPlayers());
    assert.equal(shown[0].id, room().winnerId);
    assert.deepEqual(shown.map((p: any) => p.id), [2, 6, 1, 3, 4, 5]); // 500 points > 3 cups (60) > 10 points
    assert.deepEqual(shown.map((p: any) => p.earnedTrophies), [1, 1, 1, 0, 0, 0]);
    assert.deepEqual(shown.map((p: any) => p.rankBonus), [30, 20, 10, 0, 0, 0]);
    for (const p of shown) {
      assert.equal(p.earnedTrophies, (player(p.id).cups || 0) - ([6].includes(p.id) ? 3 : 0));
    }
  });

  test('a withdrawn player is last on the screen with no reward', async () => {
    const scores = [99, 10, 5];
    seedRoom(scores, [], {}, { 1: { isAbandoned: true, status: 'abandoned' } });
    await finishLast(scores);
    const shown = sortRoomResultPlayers(await screenPlayers());
    assert.deepEqual(shown.map((p: any) => p.id), [2, 3, 1]);
    assert.deepEqual(savedRoomRewards(shown[2]), { earnedTrophies: 0, rankBonus: 0, balanceBonus: 0, balancePoints: 0 });
  });

  test('players without a saved rank follow the same shared rule (room points, leaderboard, id)', () => {
    const shown = sortRoomResultPlayers([
      { id: 5, score: 10, points: 0 },
      { id: 4, score: 10, points: 300 },
      { id: 2, score: 10, points: 0 },
      { id: 9, score: 30 },
    ]);
    assert.deepEqual(shown.map((p) => p.id), [9, 4, 2, 5]);
  });

  test('getFullRoom gives only browser-readable leaderboard columns', () => {
    const src = readFileSync(new URL('../api/1v1.ts', import.meta.url), 'utf8');
    const fn = src.slice(src.indexOf('async function getFullRoom('), src.indexOf('let orderedChallenges'));
    assert.match(fn, /'id, name, username, activeFrame, seerahCompleted, generalCompleted, points, cups, streak'/);
    assert.match(fn, /selectWithStreakColumns\(/);
    assert.match(fn, /bestStreak: _bestStreak/);
  });

  test('"من أنا؟": the results page adds no cup and no bonus', () => {
    const page = readFileSync(new URL('../src/pages/GroupGameResultsPage.tsx', import.meta.url), 'utf8');
    assert.match(page, /const isWhoAmIRoom = room\?\.gameMode === 'WHO_AM_I';\s*if \(isWhoAmIRoom\) return;/);
  });
});

// ---------------------------------------------------------------------------
// Final cup rules: one test per scenario
// ---------------------------------------------------------------------------
const cups = (n: number) => Array.from({ length: n }, (_, i) => player(i + 1).cups);
const pts = (n: number) => Array.from({ length: n }, (_, i) => player(i + 1).points);
/** Ends an ASYNC room where every player answered all but the last question (finish-room). */
const seedEndRoom = (scores: number[], extraProgress: Record<number, Row> = {}, players: Row[] = []) => {
  db = new Db();
  const pp: any = {};
  scores.forEach((s, i) => {
    const id = i + 1;
    const lb = players.find((p) => p.id === id) || {};
    db.rows('players').push({ id, name: 'P' + id, username: 'p' + id, points: 0, cups: 0, streak: 0, lastStreakDay: null, ...lb });
    pp[String(id)] = { name: 'P' + id, basePoints: s, score: s, correctCount: MASTERED, answersCount: Q - 1, ...(extraProgress[id] || {}) };
  });
  db.rows('rooms').push({ id: 'r', status: 'PLAYING', transitionMode: 'ASYNC', player1Id: 1, questionCount: Q, currentQuestionIndex: Q - 1, currentAnswers: {}, playersProgress: pp, challengeIds: [] });
};
const endRoom = () => call({ action: 'finish-room', roomId: 'r', playerId: 1 });

describe('final cup rules (scenario table)', () => {
  test('S1 one finisher (one withdrew, one did not finish): no cup', async () => {
    const scores = [50, 40, 30];
    seedRoom(scores, [], {}, {
      1: { isAbandoned: true, status: 'abandoned' },
      2: { answersCount: 2, progress: 40 }, // has a finishTime but did not answer every question
    });
    await finishLast(scores);
    assert.equal(room().status, 'FINISHED');
    assert.deepEqual(cups(3), [0, 0, 0]);
    assert.equal(prog(3).rank, 1);
    assert.equal(prog(3).earnedTrophies, 0);
    assert.equal(room().winnerId, 3);
  });

  test('S2 everybody withdrew / nobody finished: no cup, no winner', async () => {
    seedEndRoom([30, 20], { 1: { isAbandoned: true, status: 'abandoned' }, 2: { isResigned: true } });
    const res = await endRoom();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(cups(2), [0, 0]);
    assert.deepEqual(pts(2), [0, 0]);
    assert.equal(room().winnerId ?? null, null);
  });

  test('S3 a room with one player from the start: no cup', async () => {
    seedRoom([50]);
    await finishLast([50]);
    assert.equal(room().status, 'FINISHED');
    assert.deepEqual(cups(1), [0]);
    assert.equal(prog(1).rank, 1);
    assert.equal(room().winnerId, 1);
  });

  test('S4 two tied at the top (> 0): a cup each', async () => {
    seedRoom([40, 40]);
    await finishLast([40, 40]);
    assert.deepEqual(cups(2), [1, 1]);
  });

  test('S5 three tied at the top: a cup each', async () => {
    seedRoom([20, 20, 20, 10]);
    await finishLast([20, 20, 20, 10]);
    assert.deepEqual(cups(4), [1, 1, 1, 0]);
  });

  test('S6 two tied on second place only: no cup for them', async () => {
    seedRoom([50, 30, 30]);
    await finishLast([50, 30, 30]);
    assert.deepEqual(cups(3), [1, 0, 0]);
  });

  test('S7 a tie at the top with 0: no cup', async () => {
    seedRoom([0, 0, 0]);
    await finishLast([0, 0, 0]);
    assert.deepEqual(cups(3), [0, 0, 0]);
    assert.deepEqual([1, 2, 3].map((id) => prog(id).rank), [1, 2, 3]);
  });

  test('S8 a full tie (room + leaderboard): the id decides the places, both get a cup', async () => {
    seedRoom([25, 25], [{ id: 1, points: 9, cups: 2, streak: 1 }, { id: 2, points: 9, cups: 2, streak: 1 }]);
    await finishLast([25, 25]);
    assert.deepEqual([prog(1).rank, prog(2).rank], [1, 2]);
    assert.deepEqual(cups(2), [3, 3]);
  });

  test('S9 a player with no players row (deleted): ranking and rewards still work', async () => {
    seedRoom([40, 40, 10], [{ id: 3, points: 50 }]);
    db.tables.players = db.rows('players').filter((p) => p.id !== 2);
    const res = await finishLast([40, 40, 10]);
    assert.equal(res.statusCode, 200);
    assert.equal(player(1).cups, 1);
    assert.equal(prog(2).earnedTrophies, 1); // saved, but there is no row to give it to
    assert.equal(db.rows('players').some((p) => p.id === 2), false); // nothing created
    assert.deepEqual([prog(1).rank, prog(2).rank, prog(3).rank], [1, 2, 3]);
  });

  test('S10 a player who withdrew after answering some questions: not ranked, nothing given', async () => {
    seedRoom([90, 30, 20], [], {}, { 1: { answersCount: 3, progress: 60, isAbandoned: true, status: 'abandoned' } });
    await finishLast([90, 30, 20]);
    assert.deepEqual(cups(3), [0, 1, 0]);
    assert.equal(prog(1).rank, undefined);
    assert.equal(room().winnerId, 2);
  });

  test('S11a the same room ended by two requests at the same time: rewards once', async () => {
    seedEndRoom([60, 50, 40, 30, 20, 10]);
    db.delayMs = 5;
    const [a, b] = await Promise.all([endRoom(), endRoom()]);
    db.delayMs = 0;
    assert.equal(a.statusCode, 200);
    assert.equal(b.statusCode, 200);
    assert.deepEqual(cups(6), [1, 0, 0, 0, 0, 0]);
    // Place bonus + balanceBonus, once: player 1 also has the first-finish +10 (6 finishers, 10 questions).
    assert.deepEqual(pts(6), [40, 20, 10, 0, 0, 0]);
    assert.deepEqual(pts(6), [1, 2, 3, 4, 5, 6].map((id) => prog(id).rankBonus + prog(id).balanceBonus));
    assert.equal(room().playersProgress.__rewardsGiven, true);
    assert.equal(prog(1).rank, 1); // places kept by whichever write came last
  });

  test('S11b a room ended, then ended again: rewards once', async () => {
    seedEndRoom([60, 50]);
    await endRoom();
    room().status = 'PLAYING'; // as if a late request read the room before it was finished
    await endRoom();
    assert.deepEqual(cups(2), [1, 0]);
  });

  test('S11c two last players finishing at the same time (submit-progress): rewards once', async () => {
    seedRoom([40, 30, 20]);
    room().playersProgress['2'] = { name: 'P2', score: 0, correctCount: 0 };
    db.delayMs = 5;
    await Promise.all([
      call({ action: 'submit-progress', roomId: 'r', playerId: 2, progress: 100, isFinished: true, score: 30 }),
      call({ action: 'submit-progress', roomId: 'r', playerId: 3, progress: 100, isFinished: true, score: 20 }),
    ]);
    db.delayMs = 0;
    assert.equal(room().status, 'FINISHED');
    assert.deepEqual(cups(3), [1, 0, 0]);
  });

  test('S12 "من أنا؟": no cup and no bonus', async () => {
    seedRoom([60, 50, 40, 30, 20, 10], [], { gameMode: 'WHO_AM_I' });
    await finishLast([60, 50, 40, 30, 20, 10]);
    assert.deepEqual(cups(6), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [0, 0, 0, 0, 0, 0]);
  });

  test('S13 6 players with ties on places 1-3: bonus by the shown place', async () => {
    // 1 and 2 tie at 50 (2 leads the leaderboard), 3/4/5 tie at 40 (5 leads, then id)
    seedRoom([50, 50, 40, 40, 40, 10], [{ id: 2, points: 100 }, { id: 5, points: 100 }]);
    await finishLast([50, 50, 40, 40, 40, 10]);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).rank), [2, 1, 4, 5, 3, 6]);
    assert.deepEqual(cups(6), [1, 1, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [20, 130, 0, 0, 110, 0]); // 2: 100+30, 1: +20, 5: 100+10
  });
});

// ---------------------------------------------------------------------------
// Room metadata in playersProgress ("__..." keys) is never a player
// ---------------------------------------------------------------------------
const META = {
  __v: 'abc',
  __rewardsGiven: false,
  __rewardsFailed: [{ id: 99, cups: 1, points: 0 }],
  __rematch: { nextRoomId: 'next', playAgainUsers: [{ id: 1 }] },
  __kicked: [77],
  __lastReaction: { emoji: '👍', playerId: 1, timestamp: 1 },
  _firstCorrectUserId: 2,
};

describe('"__" keys in playersProgress change no ranking, count or display', () => {
  test('pure ranking: same result with and without the metadata keys', () => {
    const base = { 1: done(40), 2: done(40), 3: done(10) };
    const board = toLeaderboardMap([{ id: 2, points: 5 }]);
    assert.deepEqual(
      rankRoomPlayers({ ...base, ...META, __rewardsGiven: true } as any, Q, board, TODAY),
      rankRoomPlayers(base, Q, board, TODAY)
    );
  });

  test('server: same ranks, cups, winner and player count with the metadata keys', async () => {
    const run = async (withMeta: boolean) => {
      seedRoom([40, 40, 10], [{ id: 2, points: 5 }]);
      if (withMeta) Object.assign(room().playersProgress, clone({ ...META, __v: undefined }));
      await finishLast([40, 40, 10]);
      const full = (await call({ action: 'poll', roomId: 'r', playerId: 1 }, 'GET')).body;
      return {
        cups: cups(3),
        ranks: [1, 2, 3].map((id) => prog(id).rank),
        winnerId: room().winnerId,
        participants: (full?.participants || []).map((p: any) => p.id).sort(),
        totalParticipants: full?.totalParticipants,
      };
    };
    const plain = await run(false);
    const withMeta = await run(true);
    assert.deepEqual(withMeta, plain);
    assert.deepEqual(plain.participants, [1, 2, 3]);
    assert.equal(plain.totalParticipants, 3);
  });

  test('server: the rewards flag stays in the room after the rewards', async () => {
    seedRoom([40, 10]);
    await finishLast([40, 10]);
    assert.equal(room().playersProgress.__rewardsGiven, true);
    assert.deepEqual(cups(2), [1, 0]);
  });

  test('screen: same order and rewards with the metadata keys', () => {
    const progress: any = { 1: done(10, { rank: 2 }), 2: done(10, { rank: 1, earnedTrophies: 1 }), ...META, __rewardsGiven: true };
    const players = [{ id: 1 }, { id: 2 }].map((p) => ({ ...p, score: progress[p.id].score, rank: progress[p.id].rank, ...savedRoomRewards(progress[p.id]) }));
    assert.deepEqual(sortRoomResultPlayers(players).map((p) => p.id), [2, 1]);
  });

  test('every loop over playersProgress keys in api/1v1.ts skips the metadata keys (source)', () => {
    const src = readFileSync(new URL('../api/1v1.ts', import.meta.url), 'utf8');
    const lines = src.split('\n');
    lines.forEach((line, i) => {
      if (!/Object\.(keys|entries|values)\(\(?(room\.)?(updatedProgress|playersProgress|progress)\b/.test(line)) return;
      const near = lines.slice(i, i + 3).join('\n');
      assert.match(near, /isRoomPlayerKey/, `line ${i + 1} reads playersProgress without isRoomPlayerKey: ${line.trim()}`);
    });
    const hub = readFileSync(new URL('../src/pages/ChallengesHubPage.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(hub, /Object\.values\(data\.playersProgress\)/);
  });
});

// ---------------------------------------------------------------------------
// A reward that fails after the flag was written
// ---------------------------------------------------------------------------
describe('rewards that fail after the claim', () => {
  test('a database error is retried: the reward is given once', async () => {
    seedRoom([40, 10]);
    db.failUpdates = { 1: 1 };
    await finishLast([40, 10]);
    assert.deepEqual(cups(2), [1, 0]);
    assert.equal(room().playersProgress.__rewardsFailed, undefined);
  });

  test('failing every time: the others still get theirs, the failure is recorded, nothing is given twice', async () => {
    // (P1 finishes first in this path and gets the +10 early-finish bonus: 20)
    seedEndRoom([10, 50, 50]);
    db.failUpdates = { 2: Infinity };
    await endRoom();
    assert.deepEqual(cups(3), [0, 0, 1]);
    assert.deepEqual(room().playersProgress.__rewardsFailed, [{ id: 2, cups: 1, points: 0 }]);
    assert.equal(room().playersProgress.__rewardsGiven, true);
    // the room is ended again later: still no second reward for player 2
    db.failUpdates = {};
    room().status = 'PLAYING';
    await endRoom();
    assert.deepEqual(cups(3), [0, 0, 1]);
  });
});

// ---------------------------------------------------------------------------
// Minimum questions for the cup and the rank bonus (S14-S18)
// ---------------------------------------------------------------------------
/** Room with `n` questions (n challengeIds), every player finished but the last one. */
const seedQuestions = (n: number, scores: number[], extraRoom: Row = {}) => {
  seedRoom(scores, [], { questionCount: n, challengeIds: Array.from({ length: n }, (_, i) => 1000 + i), ...extraRoom });
  for (const [k, p] of Object.entries(room().playersProgress) as [string, any][]) {
    if (p && p.answersCount === Q) p.answersCount = n;
    if (p) p.correctCount = Math.ceil(n * 0.8); // 80% of this room's questions
  }
};
const finishQ = (n: number, scores: number[]) =>
  call({ action: 'submit-progress', roomId: 'r', playerId: scores.length, progress: 100, isFinished: true, score: scores[scores.length - 1] });

describe('minimum questions for rewards (S14-S18)', () => {
  test('one shared constant: 10', () => {
    assert.equal(ROOM_MIN_QUESTIONS_FOR_REWARDS, 10);
    for (const f of ['../api/_lib/roomRanking.ts']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      assert.equal((src.match(/= 10;/g) || []).length, 1);
    }
  });

  test('the real count: challengeIds when present, else questionCount', () => {
    assert.equal(roomRewardQuestionCount({ challengeIds: [1, 2, 3], questionCount: 12 }), 3);
    assert.equal(roomRewardQuestionCount({ challengeIds: [], questionCount: 12 }), 12);
    assert.equal(roomRewardQuestionCount({ questionCount: 9 }), 9);
    assert.equal(roomQuestionsAllowRewards({ challengeIds: Array(10).fill({ id: 1 }) }), true);
    assert.equal(roomQuestionsAllowRewards({ challengeIds: Array(9).fill(1), questionCount: 15 }), false);
  });

  test('S14 1 question: no cup, places stay', async () => {
    seedQuestions(1, [40, 10]);
    await finishQ(1, [40, 10]);
    assert.equal(room().status, 'FINISHED');
    assert.deepEqual(cups(2), [0, 0]);
    assert.deepEqual([prog(1).rank, prog(2).rank], [1, 2]);
    assert.equal(prog(1).earnedTrophies, 0);
    assert.equal(room().winnerId, 1);
  });

  test('S15 9 questions: no cup', async () => {
    seedQuestions(9, [40, 40, 10]);
    await finishQ(9, [40, 40, 10]);
    assert.deepEqual(cups(3), [0, 0, 0]);
  });

  test('S16 10 questions: normal rewards (cup to all tied at the top)', async () => {
    seedQuestions(10, [40, 40, 10]);
    await finishQ(10, [40, 40, 10]);
    assert.deepEqual(cups(3), [1, 1, 0]);
  });

  test('S17 15 questions: normal rewards, 30/20/10 with 6 players', async () => {
    seedQuestions(15, [60, 50, 40, 30, 20, 10]);
    await finishQ(15, [60, 50, 40, 30, 20, 10]);
    assert.deepEqual(cups(6), [1, 0, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [30, 20, 10, 0, 0, 0]);
  });

  test('S18 9 questions with 6 players: no bonus and no cup, places stay', async () => {
    seedQuestions(9, [60, 50, 40, 30, 20, 10]);
    await finishQ(9, [60, 50, 40, 30, 20, 10]);
    assert.deepEqual(cups(6), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).rank), [1, 2, 3, 4, 5, 6]);
    assert.ok([1, 2, 3, 4, 5, 6].every((id) => prog(id).rankBonus === 0 && prog(id).isEligibleForBonus === false));
  });

  test('pure: fewer than 10 real questions -> no cup / bonus even when the finish count is higher', () => {
    const p = { 1: done(50), 2: done(40), 3: done(30), 4: done(20), 5: done(10), 6: done(5) };
    const r9 = rankRoomPlayers(p, Q, new Map(), TODAY, 9);
    assert.ok(r9.every((x) => x.earnedTrophies === 0 && x.rankBonus === 0));
    const r10 = rankRoomPlayers(p, Q, new Map(), TODAY, 10);
    assert.deepEqual(r10.map((x) => x.rankBonus), [30, 20, 10, 0, 0, 0]);
  });

  test('create / settings warning: below 10 only, never for "من أنا؟", never blocks', () => {
    assert.equal(ROOM_MIN_QUESTIONS_WARNING, 'جائزة الكأس تحتاج 10 أسئلة أو أكثر، وأن تحصل على 80% على الأقل بشكل صحيح');
    assert.equal(showRoomMinQuestionsWarning(1, false), true);
    assert.equal(showRoomMinQuestionsWarning(9, false), true);
    assert.equal(showRoomMinQuestionsWarning(10, false), false);
    assert.equal(showRoomMinQuestionsWarning(15, false), false);
    assert.equal(showRoomMinQuestionsWarning(5, true), false); // "من أنا؟"
    assert.equal(showRoomMinQuestionsWarning(0, false), false); // nothing chosen yet
    const page = readFileSync(new URL('../src/pages/GroupCreatePage.tsx', import.meta.url), 'utf8');
    assert.match(page, /showRoomMinQuestionsWarning\(totalQuestions, isWhoAmISelected\) && \(/);
    assert.match(page, /\{ROOM_MIN_QUESTIONS_WARNING\}/);
    // the submit buttons do not depend on it
    const submit = page.slice(page.indexOf('const isSubmitDisabled'), page.indexOf('const isSubmitDisabled') + 400);
    assert.doesNotMatch(submit, /ROOM_MIN_QUESTIONS|showRoomMinQuestionsWarning/);
  });

  test('results card: the note and no "+1 كأس" below 10 questions; normal card at 10+', () => {
    const players = [
      { id: 1, name: 'أ', score: 40, correctCount: 4, accuracy: 50, earnedTrophies: 1, rankBonus: 30, isAbandoned: false },
      { id: 2, name: 'ب', score: 30, correctCount: 3, accuracy: 40, earnedTrophies: 0, rankBonus: 20, isAbandoned: false },
    ];
    const html = (props: any) => renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'race', players, questionCount: 9, isMe: () => false, ...props }));
    const few = html({ tooFewQuestionsForCups: true });
    assert.match(few, new RegExp(ROOM_MIN_QUESTIONS_RESULTS_NOTE));
    assert.doesNotMatch(few, /\+1 كأس/);
    assert.doesNotMatch(few, /بونص المركز/);
    assert.doesNotMatch(few, /التحديات التي تضم أكثر من 5 لاعبين/);
    const normal = html({ tooFewQuestionsForCups: false, isEligibleForBonus: true });
    assert.doesNotMatch(normal, new RegExp(ROOM_MIN_QUESTIONS_RESULTS_NOTE));
    assert.match(normal, /\+1 كأس/);
    // "من أنا؟" card: never the note
    const who = renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'who_am_i', players, questionCount: 3, tooFewQuestionsForCups: true, isMe: () => false } as any));
    assert.doesNotMatch(who, new RegExp(ROOM_MIN_QUESTIONS_RESULTS_NOTE));
  });

  test('the results page passes the room rule to the card', () => {
    const page = readFileSync(new URL('../src/pages/GroupGameResultsPage.tsx', import.meta.url), 'utf8');
    assert.match(page, /const tooFewQuestionsForCups = !roomQuestionsAllowRewards\(room\);/);
    assert.match(page, /tooFewQuestionsForCups=\{tooFewQuestionsForCups\}/);
  });
});

// ---------------------------------------------------------------------------
// Mastery: the cup needs 80% correct answers (S19-S25)
// correctCount = playersProgress[id].correctCount (counted by the answer handlers)
// ---------------------------------------------------------------------------
/** `n` questions; scores[i] and correct[i] per player; the last one finishes through submit-progress. */
const seedMastery = (n: number, scores: number[], correct: number[], extraRoom: Row = {}) => {
  const extra: Record<number, Row> = {};
  correct.forEach((c, i) => { extra[i + 1] = { correctCount: c }; });
  seedRoom(scores, [], { questionCount: n, challengeIds: Array.from({ length: n }, (_, i) => 2000 + i), ...extraRoom }, extra);
  for (const p of Object.values(room().playersProgress) as any[]) {
    if (p && p.answersCount === Q) p.answersCount = n;
  }
};

describe('mastery: the cup needs 80% correct (S19-S25)', () => {
  test('one shared constant 0.8; exact percents (8/10, 12/15)', () => {
    assert.equal(ROOM_MIN_ACCURACY_FOR_CUP, 0.8);
    assert.equal(meetsCupAccuracy(8, 10), true);
    assert.equal(meetsCupAccuracy(7, 10), false);
    assert.equal(meetsCupAccuracy(12, 15), true); // 0.8 * 15 = 12.000000000000002 in floating point
    assert.equal(meetsCupAccuracy(11, 15), false);
    assert.equal(meetsCupAccuracy(5, 0), false);
  });

  test('S19 exactly 80% (8 of 10): cup', async () => {
    seedMastery(10, [40, 10], [8, 8]);
    await finishQ(10, [40, 10]);
    assert.deepEqual(cups(2), [1, 0]);
    assert.equal(prog(1).cupNeedsAccuracy, false);
  });

  test('S20 70% (7 of 10): no cup, saved as cupNeedsAccuracy', async () => {
    seedMastery(10, [40, 10], [7, 10]);
    await finishQ(10, [40, 10]);
    assert.deepEqual(cups(2), [0, 0]);
    assert.equal(prog(1).rank, 1);
    assert.equal(prog(1).cupNeedsAccuracy, true);
    assert.equal(prog(2).cupNeedsAccuracy, false);
  });

  test('S21 two tied at the top, 90% and 70%: only the 90% one', async () => {
    seedMastery(10, [40, 40, 10], [9, 7, 10]);
    await finishQ(10, [40, 40, 10]);
    assert.deepEqual(cups(3), [1, 0, 0]);
    assert.equal(prog(2).cupNeedsAccuracy, true);
  });

  test('S22 top score at 60%, another at 90% with less: no cup for anyone', async () => {
    seedMastery(10, [40, 30, 10], [6, 9, 9]);
    await finishQ(10, [40, 30, 10]);
    assert.deepEqual(cups(3), [0, 0, 0]);
    assert.deepEqual([1, 2, 3].map((id) => prog(id).rank), [1, 2, 3]);
  });

  test('S23 15 questions, 12 correct (80%): cup', async () => {
    seedMastery(15, [40, 10], [12, 15]);
    await finishQ(15, [40, 10]);
    assert.deepEqual(cups(2), [1, 0]);
  });

  test('S24 15 questions, 11 correct: no cup', async () => {
    seedMastery(15, [40, 10], [11, 15]);
    await finishQ(15, [40, 10]);
    assert.deepEqual(cups(2), [0, 0]);
  });

  test('places and 30/20/10 do not depend on mastery', async () => {
    seedMastery(10, [60, 50, 40, 30, 20, 10], [1, 1, 1, 1, 1, 1]);
    await finishQ(10, [60, 50, 40, 30, 20, 10]);
    assert.deepEqual(cups(6), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [30, 20, 10, 0, 0, 0]);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).rank), [1, 2, 3, 4, 5, 6]);
  });

  test('S25 "من أنا؟": unchanged (no cup, no note)', async () => {
    seedMastery(10, [40, 10], [10, 10], { gameMode: 'WHO_AM_I' });
    await finishQ(10, [40, 10]);
    assert.deepEqual(cups(2), [0, 0]);
    assert.equal(prog(1).cupNeedsAccuracy, undefined);
    const who = renderToStaticMarkup(React.createElement(GroupResultsBoard, {
      mode: 'who_am_i', questionCount: 10, isMe: () => false,
      players: [{ id: 1, name: 'أ', score: 4, correctCount: 1, isAbandoned: false, cupNeedsAccuracy: true }],
    } as any));
    assert.doesNotMatch(who, new RegExp(ROOM_CUP_ACCURACY_NOTE));
  });

  test('results card: the note when a top player missed the cup on mastery, no cup badge for them', () => {
    const players = [
      { id: 1, name: 'أ', score: 40, correctCount: 9, accuracy: 90, earnedTrophies: 1, cupNeedsAccuracy: false, rankBonus: 0, isAbandoned: false },
      { id: 2, name: 'ب', score: 40, correctCount: 7, accuracy: 70, earnedTrophies: 0, cupNeedsAccuracy: true, rankBonus: 0, isAbandoned: false },
    ];
    const html = renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'race', players, questionCount: 10, isMe: () => false } as any));
    assert.match(html, new RegExp(ROOM_CUP_ACCURACY_NOTE));
    assert.equal((html.match(/\+1 كأس الفوز/g) || []).length, 1);
    const clean = renderToStaticMarkup(React.createElement(GroupResultsBoard, {
      mode: 'race', questionCount: 10, isMe: () => false,
      players: players.map((p) => ({ ...p, cupNeedsAccuracy: false })),
    } as any));
    assert.doesNotMatch(clean, new RegExp(ROOM_CUP_ACCURACY_NOTE));
    const page = readFileSync(new URL('../src/pages/GroupGameResultsPage.tsx', import.meta.url), 'utf8');
    assert.match(page, /cupNeedsAccuracy: !isAbandoned && prog\.cupNeedsAccuracy === true/);
  });
});

// ---------------------------------------------------------------------------
// bonuses-to-balance: speed + first finish + mastery go to players.points with the place bonus
// ---------------------------------------------------------------------------
describe('room bonuses to the balance (balanceBonus)', () => {
  const SIX = [60, 50, 40, 30, 20, 10];
  // P1: 3 speed, 100% correct (+15 mastery) and first finisher (+10); P2: 2 speed; others none.
  // correctCount 7 (70%) for the others: no first-finish bonus and no mastery.
  const bonusProgress = (n: number): Record<number, Row> => {
    const extra: Record<number, Row> = { 1: { speedBonusCount: 3, correctCount: Q }, 2: { speedBonusCount: 2, correctCount: 7 } };
    for (let id = 3; id <= n; id++) extra[id] = { correctCount: 7 };
    return extra;
  };

  test('roomBalanceBonus: server fields only, whole numbers >= 0, nothing for a player who is out', () => {
    assert.equal(roomBalanceBonus({ speedBonusCount: 3, completionBonus: 10, accuracyBonus: 15 }), 28);
    assert.equal(roomBalanceBonus({ speedBonusCount: -4, completionBonus: '10', accuracyBonus: 'x' }), 10);
    assert.equal(roomBalanceBonus({ speedBonusCount: 2.9 }), 2);
    assert.equal(roomBalanceBonus({ balanceBonus: 99, finalTotalScore: 99, score: 99 }), 0);
    assert.equal(roomBalanceBonus({ speedBonusCount: 3, isAbandoned: true }), 0);
    assert.equal(roomBalanceBonus(null), 0);
  });

  test('6 finishers: place bonus + speed + first finish + mastery reach the balance, once', async () => {
    seedEndRoom(SIX, bonusProgress(6));
    await endRoom();
    assert.equal(prog(1).balanceBonus, 3 + 10 + 15);
    assert.equal(prog(2).balanceBonus, 2);
    assert.deepEqual(pts(6), [30 + 28, 20 + 2, 10, 0, 0, 0]);
    // finalTotalScore and the room order are unchanged by this
    assert.equal(prog(1).finalTotalScore, 60 + 3 + 10 + 15);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).rank), [1, 2, 3, 4, 5, 6]);
  });

  test('the room ended a second time: nothing is given twice', async () => {
    seedEndRoom(SIX, bonusProgress(6));
    await endRoom();
    const first = pts(6);
    room().status = 'PLAYING';
    await endRoom();
    await call({ action: 'submit-progress', roomId: 'r', playerId: 1, progress: 100, isFinished: true, score: 999 });
    assert.deepEqual(pts(6), first);
    assert.deepEqual(first, [58, 22, 10, 0, 0, 0]);
  });

  test('fewer than 6 finishers: no bonus reaches the balance (it stays in the room score)', async () => {
    seedEndRoom([60, 50, 40, 30, 20], bonusProgress(5));
    await endRoom();
    assert.deepEqual(pts(5), [0, 0, 0, 0, 0]);
    assert.equal(prog(1).balanceBonus, 0);
    assert.equal(prog(1).finalTotalScore, 60 + 3 + 10 + 15);
  });

  test('a withdrawn player gets nothing; the 6 finishers still get theirs', async () => {
    const extra = bonusProgress(7);
    extra[7] = { speedBonusCount: 5, correctCount: Q, isAbandoned: true, status: 'abandoned' };
    seedEndRoom([...SIX, 90], extra);
    await endRoom();
    assert.equal(player(7).points, 0);
    assert.equal(prog(7).balanceBonus, undefined);
    assert.deepEqual(pts(6), [58, 22, 10, 0, 0, 0]);
  });

  test('zero bonuses: only the place bonus, balanceBonus 0', async () => {
    seedEndRoom(SIX, Object.fromEntries([1, 2, 3, 4, 5, 6].map((id) => [id, { correctCount: 7 }])));
    await endRoom();
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((id) => prog(id).balanceBonus), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(pts(6), [30, 20, 10, 0, 0, 0]);
  });

  test('numbers sent by the app change nothing: balanceBonus comes from the saved progress', async () => {
    seedRoom(SIX);
    await call({
      action: 'submit-progress', roomId: 'r', playerId: 6, progress: 100, isFinished: true, score: 10,
      speedBonusCount: 99, completionBonus: 99, accuracyBonus: 99, balanceBonus: 99, rankBonus: 99, finalTotalScore: 999,
    });
    for (let id = 1; id <= 6; id++) {
      assert.equal(prog(id).balanceBonus, roomBalanceBonus(prog(id)), String(id));
      assert.ok(prog(id).balanceBonus < 99, String(id));
      assert.equal(player(id).points, prog(id).rankBonus + prog(id).balanceBonus, String(id));
    }
    assert.notEqual(prog(6).speedBonusCount, 99);
  });

  test('a reward that keeps failing is recorded with place bonus + balanceBonus', async () => {
    seedEndRoom(SIX, bonusProgress(6));
    db.failUpdates = { 1: Infinity };
    await endRoom();
    assert.deepEqual(room().playersProgress.__rewardsFailed, [{ id: 1, cups: 1, points: 30 + 28 }]);
    assert.deepEqual(pts(6), [0, 22, 10, 0, 0, 0]);
  });

  test('the results screen adds locally exactly what the server added (then syncLeaderboard sets it)', () => {
    assert.deepEqual(savedRoomRewards({ earnedTrophies: 1, rankBonus: 30, balanceBonus: 28 }), { earnedTrophies: 1, rankBonus: 30, balanceBonus: 28, balancePoints: 58 });
    assert.deepEqual(savedRoomRewards({ rankBonus: 30, balanceBonus: 28, isAbandoned: true }), { earnedTrophies: 0, rankBonus: 0, balanceBonus: 0, balancePoints: 0 });
    const page = readFileSync(new URL('../src/pages/GroupGameResultsPage.tsx', import.meta.url), 'utf8');
    assert.match(page, /balancePoints: bonusPoints \} = savedRoomRewards\(sortedPlayers\[myIndex\]\)/);
    assert.match(page, /localStorage\.setItem\('quran_total_points', updated\.toString\(\)\)/);
    assert.doesNotMatch(page, /'quran_points'/);
  });
});
