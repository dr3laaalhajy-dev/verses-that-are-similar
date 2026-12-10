/**
 * Freeze power-up in SYNC rooms (api/1v1.ts use-powerup):
 *  - the server records the freeze (once per player and question, at most 3 per player in a room)
 *  - the freezer's answer gets a fixed 10 s more on that question; nobody else's does
 *  - moving on waits for a present freezer without an answer, at most 10 s
 *  - apps that never send use-powerup behave exactly as before
 *   node --import tsx --experimental-test-module-mocks --test tests/freeze-powerup.test.ts
 */
import { describe, it, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
class Db {
  tables: Record<string, Row[]> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Q(this, t); }
}
class Q {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any;
  constructor(private db: Db, private t: string) {}
  select() { return this; }
  static val(r: Row, c: string) { const m = c.match(/^(\w+)->>?(\w+)$/); return m ? r[m[1]]?.[m[2]] : r[c]; }
  eq(c: string, v: any) { this.f.push((r) => String(Q.val(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Q.val(r, c) ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  ilike() { return this; } limit() { return this; } order() { return this; } or() { return this; } neq() { return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  async run() {
    const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r)));
    if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p)));
    return { data: clone(m), error: null };
  }
  async maybeSingle() { const r = await this.run(); return { data: r.data[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
let db = new Db();
const proxy = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}) }) };
let handler: any;
let server: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  server = await import('../api/1v1.ts');
  handler = server.default;
});
beforeEach(() => { delete process.env.REQUIRE_PLAYER_TOKEN; });

const call = async (body: any, method = 'POST') => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const req: any = method === 'GET' ? { method, query: body, body: undefined, headers: {} } : { method, body, query: {}, headers: {} };
  const o = console.error, w = console.warn, i = console.info; console.error = console.warn = console.info = () => {};
  try { await handler(req, res); } finally { console.error = o; console.warn = w; console.info = i; }
  return res;
};

const T = 20; // seconds per question
const SLACK = 1500;
const EXTENDED = T * 1000 + SLACK + 10_000; // the freezer's deadline after the question started

/** SYNC room (2 players, 20 s per question) whose current question started `elapsedMs` ago. */
const seed = (elapsedMs: number, extra: Row = {}) => {
  db = new Db();
  const pp: any = {};
  for (const i of [1, 2]) pp[String(i)] = { name: 'P' + i, score: 0 };
  for (const i of [1, 2, 3]) db.rows('players').push({ id: i, name: 'P' + i, username: 'p' + i, points: 100 });
  db.rows('rooms').push({
    id: 'r', status: 'PLAYING', transitionMode: 'SYNC', player1Id: 1, questionCount: 8, currentQuestionIndex: 0,
    timePerQuestion: T, questionStartTime: Date.now() - elapsedMs, currentAnswers: {}, playersProgress: pp,
    challengeIds: [], participants: [{ id: 1, name: 'P1' }, { id: 2, name: 'P2' }], ...extra,
  });
};
const room = () => db.rows('rooms')[0];
const startedAgo = (ms: number) => { room().questionStartTime = Date.now() - ms; };
const freeze = (playerId: any = 1, questionIndex: any = 0, more: Row = {}) =>
  call({ action: 'use-powerup', type: 'freeze', roomId: 'r', playerId, questionIndex, ...more });
const answer = (playerId: number, questionIndex = 0) =>
  call({ action: 'submit-answer', roomId: 'r', playerId, questionIndex, isCorrect: true, timestamp: Date.now() });
const advance = (playerId = 2, questionIndex = 0) => call({ action: 'advance-question', roomId: 'r', playerId, questionIndex });

// ---------------------------------------------------------------------------
// use-powerup
// ---------------------------------------------------------------------------
describe('use-powerup (freeze): accepted', () => {
  it('records the freeze for this player and question in the versioned write; 10 s fixed by the server', async () => {
    seed(5_000);
    const v0 = room().playersProgress.__v;
    const r = await freeze(1, 0, { extraSeconds: 999, extraMs: 999_000 });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.accepted, true);
    assert.equal(r.body.extraSeconds, 10);
    assert.equal(r.body.freezesLeft, 2);
    const p1 = room().playersProgress['1'];
    assert.equal(typeof p1.freezes['0'], 'number');
    assert.notEqual(room().playersProgress.__v, v0);
    assert.equal(room().playersProgress['2'].freezes, undefined);
    assert.equal(server.playerFreezeExtraMs(room(), '1', 0), 10_000);
    assert.equal(server.playerFreezeExtraMs(room(), '2', 0), 0);
  });

  it('the player may be named by username, like the other room actions', async () => {
    seed(5_000);
    const r = await freeze('p1');
    assert.equal(r.statusCode, 200);
    assert.ok(room().playersProgress['1'].freezes['0']);
  });
});

describe('use-powerup (freeze): refused, nothing written', () => {
  const refused = async (setup: () => void, send: () => Promise<any>, status: number, code: string) => {
    setup();
    const before = JSON.stringify(room()?.playersProgress ?? null);
    const r = await send();
    assert.equal(r.statusCode, status, code);
    assert.equal(r.body.accepted, false);
    assert.equal(r.body.code, code);
    assert.equal(JSON.stringify(room()?.playersProgress ?? null), before, `${code}: nothing written`);
  };

  it('another power-up type', () => refused(() => seed(5_000), () => freeze(1, 0, { type: 'fiftyFifty' }), 400, 'BAD_TYPE'));
  it('missing fields', () => refused(() => seed(5_000), () => call({ action: 'use-powerup', type: 'freeze', roomId: 'r', playerId: 1 }), 400, 'MISSING_FIELDS'));
  // (the fake DB ignores or() filters, so "unknown" means an empty players table here)
  it('unknown player', () => refused(() => { seed(5_000); db.tables.players = []; }, () => freeze(99), 404, 'PLAYER_NOT_FOUND'));
  it('unknown room', () => refused(() => seed(5_000), () => call({ action: 'use-powerup', type: 'freeze', roomId: 'nope', playerId: 1, questionIndex: 0 }), 404, 'ROOM_NOT_FOUND'));
  it('room not playing', () => refused(() => seed(5_000, { status: 'WAITING' }), () => freeze(), 409, 'NOT_PLAYING'));
  it('ASYNC room', () => refused(() => seed(5_000, { transitionMode: 'ASYNC' }), () => freeze(), 409, 'NOT_SYNC'));
  it('room without a timer', () => refused(() => seed(5_000, { timePerQuestion: 0 }), () => freeze(), 409, 'NO_TIMER'));
  it('not the current question (behind or ahead)', async () => {
    await refused(() => seed(5_000, { currentQuestionIndex: 2 }), () => freeze(1, 1), 409, 'STALE_QUESTION');
    await refused(() => seed(5_000, { currentQuestionIndex: 2 }), () => freeze(1, 3), 409, 'STALE_QUESTION');
    await refused(() => seed(5_000), () => freeze(1, 'x'), 409, 'STALE_QUESTION');
  });
  it("the question's time is over (20 s + 1.5 s slack)", () => refused(() => seed(T * 1000 + SLACK + 50), () => freeze(), 409, 'TIME_UP'));
  it('a player who is not in the room / withdrew', async () => {
    await refused(() => seed(5_000), () => freeze(3), 409, 'NOT_IN_ROOM');
    await refused(() => { seed(5_000); room().playersProgress['1'].isResigned = true; }, () => freeze(1), 409, 'NOT_IN_ROOM');
  });
  it('the player already answered this question', async () => {
    seed(5_000);
    await answer(1);
    await refused(() => {}, () => freeze(1), 409, 'ALREADY_ANSWERED');
  });
  it('once per question: a second freeze on the same question', async () => {
    seed(5_000);
    assert.equal((await freeze(1)).statusCode, 200);
    await refused(() => {}, () => freeze(1), 409, 'ALREADY_USED');
  });
  it('at most 3 per player in the room', async () => {
    seed(5_000);
    for (const q of [0, 1, 2]) {
      room().currentQuestionIndex = q;
      startedAgo(5_000);
      const r = await freeze(1, q);
      assert.equal(r.statusCode, 200, `freeze ${q + 1}`);
      assert.equal(r.body.freezesLeft, 2 - q);
    }
    room().currentQuestionIndex = 3;
    startedAgo(5_000);
    await refused(() => {}, () => freeze(1, 3), 409, 'LIMIT_REACHED');
    // the other player's own limit is untouched
    assert.equal((await freeze(2, 3)).statusCode, 200);
  });
});

// ---------------------------------------------------------------------------
// Answer time
// ---------------------------------------------------------------------------
describe('submit-answer: the freezer has 10 s more on that question only', () => {
  it('after the original time, before the extended one: accepted for the freezer, refused for the other player', async () => {
    seed(5_000);
    assert.equal((await freeze(1)).statusCode, 200);
    startedAgo(25_000);
    const a1 = await answer(1);
    assert.equal(a1.statusCode, 200);
    assert.ok(room().currentAnswers['1']);
    const a2 = await answer(2);
    assert.equal(a2.statusCode, 409);
    assert.equal(a2.body.reason, 'TIME_UP');
    assert.equal(room().currentAnswers['2'], undefined);
  });

  it('just before the extended time: accepted; after it: refused (TIME_UP)', async () => {
    seed(5_000);
    await freeze(1);
    startedAgo(EXTENDED - 300);
    assert.equal((await answer(1)).statusCode, 200);

    seed(5_000);
    await freeze(1);
    startedAgo(EXTENDED + 100);
    const late = await answer(1);
    assert.equal(late.statusCode, 409);
    assert.equal(late.body.reason, 'TIME_UP');
    assert.equal(room().currentAnswers['1'], undefined);
  });

  it('a freeze on one question gives nothing on the next', async () => {
    seed(5_000);
    await freeze(1, 0);
    room().currentQuestionIndex = 1;
    room().currentAnswers = {};
    startedAgo(25_000);
    const r = await answer(1, 1);
    assert.equal(r.statusCode, 409);
    assert.equal(r.body.reason, 'TIME_UP');
  });

  it('a player who did not freeze is refused after their time (the slack only)', async () => {
    seed(T * 1000 + SLACK - 300);
    assert.equal((await answer(2)).statusCode, 200);
    seed(T * 1000 + SLACK + 100);
    const r = await answer(2);
    assert.equal(r.statusCode, 409);
    assert.equal(r.body.reason, 'TIME_UP');
  });
});

// ---------------------------------------------------------------------------
// Moving on
// ---------------------------------------------------------------------------
describe('moving on waits for the freezer (at most 10 s)', () => {
  it('advance-question: TOO_EARLY while the freezer is inside their extra time, then accepted', async () => {
    seed(5_000);
    await freeze(1);
    await answer(2);
    startedAgo(25_000);
    const early = await advance(2);
    assert.equal(early.statusCode, 409);
    assert.equal(early.body.code, 'TOO_EARLY');
    assert.equal(room().currentQuestionIndex, 0);

    startedAgo(EXTENDED + 100); // never more than 10 s after the question's own time
    const r = await advance(2);
    assert.equal(r.statusCode, 200);
    assert.equal(room().currentQuestionIndex, 1);
  });

  it('the freezer answers inside their extra time: everyone answered, the room moves on at once', async () => {
    seed(5_000);
    await freeze(1);
    await answer(2);
    startedAgo(25_000);
    assert.equal((await answer(1)).statusCode, 200);
    const r = await advance(2);
    assert.equal(r.statusCode, 200);
    assert.equal(room().currentQuestionIndex, 1);
  });

  it('poll does not auto-advance during the extra time, and does after it', async () => {
    seed(5_000);
    await freeze(1);
    startedAgo(25_000);
    await call({ action: 'poll', roomId: 'r', playerId: 'p2' }, 'GET');
    assert.equal(room().currentQuestionIndex, 0);
    startedAgo(EXTENDED + 100);
    await call({ action: 'poll', roomId: 'r', playerId: 'p2' }, 'GET');
    assert.equal(room().currentQuestionIndex, 1);
  });

  it('a freezer who is away (isOnline false) is not waited for', async () => {
    seed(5_000);
    await freeze(1);
    room().playersProgress['1'].isOnline = false;
    startedAgo(T * 1000 + SLACK + 500);
    assert.equal((await advance(2)).statusCode, 200);
    assert.equal(room().currentQuestionIndex, 1);
  });

  it('end-room on the last question waits for the freezer the same way', async () => {
    seed(5_000, { currentQuestionIndex: 7 });
    await freeze(1, 7);
    await answer(2, 7);
    startedAgo(25_000);
    const early = await call({ action: 'end-room', roomId: 'r', playerId: 2 });
    assert.equal(early.statusCode, 409);
    assert.equal(early.body.code, 'TOO_EARLY');
    startedAgo(EXTENDED + 100);
    const r = await call({ action: 'end-room', roomId: 'r', playerId: 2 });
    assert.equal(r.statusCode, 200);
    assert.ok(['FINISHED', 'completed'].includes(room().status), room().status);
  });

  it('roomQuestionTimeIsOver is never later than the question time + 10 s', () => {
    const now = Date.now();
    const r: any = {
      transitionMode: 'SYNC', timePerQuestion: T, questionStartTime: now - EXTENDED, currentQuestionIndex: 0, currentAnswers: {},
      playersProgress: { 1: { name: 'P1', freezes: { 0: now - 20_000 } }, 2: { name: 'P2', freezes: { 0: now - 20_000 } } },
    };
    assert.equal(server.roomQuestionTimeIsOver(r, now), true);
    assert.equal(server.roomQuestionTimeIsOver(r, now - 200), false);
    assert.equal(server.roomQuestionTimeIsOver({ ...r, playersProgress: { 1: { name: 'P1' } } }, now - 10_000), true);
  });
});

// ---------------------------------------------------------------------------
// Old apps (never send use-powerup): unchanged
// ---------------------------------------------------------------------------
describe('apps without use-powerup behave as before', () => {
  it('the app froze its own timer only: answer after the original time is refused, the room moves on on time', async () => {
    seed(T * 1000 + SLACK - 300);
    assert.equal((await answer(2)).statusCode, 200);
    startedAgo(25_000);
    const late = await answer(1);
    assert.equal(late.statusCode, 409);
    assert.equal(late.body.reason, 'TIME_UP');

    seed(T * 1000 + SLACK + 100);
    assert.equal((await advance(2)).statusCode, 200);
    assert.equal(room().currentQuestionIndex, 1);
  });
});

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------
describe('app: handleExecuteFreezeTime asks the server first in a SYNC room', () => {
  const ctx = readFileSync(fileURLToPath(new URL('../src/contexts/AppContext.tsx', import.meta.url)), 'utf8');
  const start = ctx.indexOf('const handleExecuteFreezeTime = async () => {');
  const body = ctx.slice(start, ctx.indexOf('const handleExecuteDeleteTwo', start));

  it('sends use-powerup (type freeze, current question) before deducting or stopping the timer', () => {
    assert.ok(start > 0);
    const send = body.indexOf("action: 'use-powerup'");
    assert.ok(send > 0);
    assert.match(body, /type: 'freeze'/);
    assert.ok(send < body.indexOf('setPowerups('));
    assert.ok(send < body.indexOf('setIsFreezeActive(true)'));
    assert.match(body, /room\.transitionMode !== 'ASYNC'/);
  });

  it('anything but accepted: returns before the deduction and the freeze', () => {
    assert.match(body, /ok = res\.ok && data\?\.accepted === true/);
    const refusedReturn = body.indexOf('if (!ok) {');
    assert.ok(refusedReturn > 0 && refusedReturn < body.indexOf('setPowerups('));
    assert.ok(body.slice(refusedReturn, body.indexOf('setPowerups(')).includes('return;'));
  });

  it('the extra time is never sent by the app', () => {
    assert.doesNotMatch(body, /extraSeconds|extraMs/);
  });
});
