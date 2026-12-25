/**
 * Group rooms: many players at the same moment (api/1v1.ts, fake database with a random delay before
 * every query, so requests really interleave):
 *  - players entering together all stay; entering during a kick, an answer, the start or the next
 *    question erases nothing, and nothing erases it
 *  - leaving and kicks at the same moment are both kept; a kicked player never comes back by themselves
 *  - presence (join's back door before): only who is in the room; a player who comes back is accepted
 *  - answers and progress: only from who is in the room, away or not; a whole game still works
 *  - a finished room is not entered, whatever way it ended; "play again" and coming back still work
 *   node --import tsx --experimental-test-module-mocks --test tests/room-join-race.test.ts
 */
import { describe, it, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

type Row = Record<string, any>;
const clone = (x: any) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let maxDelay = 0;
/** When true, deleting a room "fails" like a real DB error would: { data: null, error }, no throw. */
let failRoomDeletes = false;
let broadcasts: { topic: string; event: string; payload: any }[] = [];
let seq = 0;

/** "playersProgress->__rematch->>nextRoomId" -> value in the row. */
const pathValue = (row: Row, path: string) => {
  const parts = path.split(/->>?/);
  let v: any = row[parts[0]];
  for (const k of parts.slice(1)) v = v == null ? undefined : v[k];
  return v;
};

class Db {
  tables: Record<string, Row[]> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Q(this, t); }
}
class Q {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any; wantRows = false; lim = Infinity;
  constructor(private db: Db, private t: string) {}
  select() { if (this.op !== 'select') this.wantRows = true; return this; }
  eq(c: string, v: any) { this.f.push((r) => String(pathValue(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (v === null ? pathValue(r, c) == null : pathValue(r, c) === v)); return this; }
  match(o: Row) { for (const [k, v] of Object.entries(o)) this.eq(k, v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, v: any) { this.f.push((r) => String(r[c] ?? '').toLowerCase() === String(v).toLowerCase()); return this; }
  limit(n: number) { this.lim = n; return this; }
  lt(c: string, v: any) { this.f.push((r) => String(r[c]) < String(v)); return this; }
  gte(c: string, v: any) { this.f.push((r) => String(r[c]) >= String(v)); return this; }
  order() { return this; } or() { return this; } neq() { return this; } gt() { return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  insert(p: any) { this.op = 'insert'; this.p = p; return this; }
  delete() { this.op = 'delete'; return this; }
  async run() {
    if (maxDelay) await sleep(Math.random() * maxDelay);
    const rows = this.db.rows(this.t);
    if (this.op === 'insert') {
      const row = { id: this.t === 'players' ? 1000 + ++seq : `new-${++seq}`, createdAt: new Date().toISOString(), ...clone(this.p) };
      rows.push(row);
      return { data: [clone(row)], error: null };
    }
    const m = rows.filter((r) => this.f.every((f) => f(r))).slice(0, this.lim);
    if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p)));
    if (this.op === 'delete') {
      if (failRoomDeletes && this.t === 'rooms') return { data: null, error: { message: 'delete failed (e.g. a row still references this room)' } };
      this.db.tables[this.t] = rows.filter((r) => !m.includes(r));
    }
    return { data: clone(m), error: null };
  }
  async maybeSingle() { const r = await this.run(); return { data: r.data[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
let db = new Db();
const proxy = {
  from: (t: string) => db.from(t),
  channel: (topic: string) => ({ send: async (m: any) => { broadcasts.push({ topic, event: m.event, payload: m.payload }); return 'ok'; } }),
};
let handler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  handler = (await import('../api/1v1.ts')).default;
});
beforeEach(() => { delete process.env.REQUIRE_PLAYER_TOKEN; maxDelay = 0; failRoomDeletes = false; broadcasts = []; });

const call = async (body: any) => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const req: any = { method: 'POST', body, query: {}, headers: {} };
  const o = console.error, w = console.warn, l = console.log; console.error = console.warn = console.log = () => {};
  try { await handler(req, res); } finally { console.error = o; console.warn = w; console.log = l; }
  return res;
};


const HOST = 1;
const ROUNDS = 25;
/** Room 'r' led by P1, with the players `inside` in it. P1..P40 are registered; nobody is a friend. */
const seed = (inside: number[] = [HOST], over: Row = {}) => {
  db = new Db();
  for (let i = 1; i <= 40; i++) db.rows('players').push({ id: i, name: 'P' + i, username: 'p' + i });
  const pp: any = { __roundState: { phase: 'QUESTION', questionIndex: 0 } };
  for (const i of inside) pp[String(i)] = { progress: 0, name: 'P' + i, joinedAt: Date.now(), isOnline: true };
  db.rows('rooms').push({ id: 'r', code: 'ROOM11', name: 'غرفة', status: 'WAITING', isPrivate: false, password: null, player1Id: HOST, player2Id: null,
    playersProgress: pp, currentAnswers: {}, currentQuestionIndex: 0, questionCount: 2, timePerQuestion: 0, gameMode: 'SURAH', transitionMode: 'SYNC',
    challengeIds: [{ id: 50001, type: 'SURAH', keyword: 'a' }, { id: 50002, type: 'SURAH', keyword: 'b' }], createdAt: new Date().toISOString(), ...over });
};
const room = (id = 'r') => db.rows('rooms').find((r) => r.id === id)!;
const progress = () => room().playersProgress;
const inside = (id = 'r') => Object.keys(room(id).playersProgress).filter((k) => !k.startsWith('_')).map(Number).sort((a, b) => a - b);
const join = (pid: number, extra: Row = {}) => call({ action: 'join', roomId: 'r', player2Id: pid, ...extra });
const leave = (pid: number) => call({ action: 'resign', roomId: 'r', playerId: pid });
const kick = (pid: number, hostId = HOST) => call({ action: 'kick-player', roomId: 'r', hostId, targetPlayerId: pid });
const start = () => call({ action: 'start', roomId: 'r' });
const answer = (pid: number) => call({ action: 'submit-answer', roomId: 'r', playerId: pid, questionIndex: 0, isCorrect: true });
const presence = (pid: number, isOnline = true) => call({ action: 'presence', roomId: 'r', playerId: pid, isOnline });
/** Runs the scene many times with random delays: a race is found, not hoped for. */
const many = async (scene: () => Promise<void>) => {
  for (let i = 0; i < ROUNDS; i++) { maxDelay = 6; await scene(); maxDelay = 0; }
};
const ok = (...rs: any[]) => rs.forEach((r) => assert.equal(r.statusCode, 200, JSON.stringify(r.body)));

describe('entering together', () => {
  for (const n of [2, 3, 12]) {
    it(`${n} players at the same moment: all of them stay, each once`, () => many(async () => {
      seed();
      const guests = Array.from({ length: n }, (_, i) => i + 2);
      ok(...await Promise.all(guests.map((g) => join(g))));
      assert.deepEqual(inside(), [HOST, ...guests]);
      assert.ok(guests.includes(room().player2Id));
    }));
  }
  it('29 players (a whole group) at once', async () => {
    seed();
    maxDelay = 4;
    const guests = Array.from({ length: 29 }, (_, i) => i + 2);
    ok(...await Promise.all(guests.map((g) => join(g))));
    assert.deepEqual(inside(), [HOST, ...guests]);
  });
  it('the same player pressing twice is one player', () => many(async () => {
    seed();
    ok(...await Promise.all([join(2), join(2), join(3)]));
    assert.deepEqual(inside(), [1, 2, 3]);
  }));
  it('"play again" pressed by many at once: all in one room', async () => {
    seed([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], { status: 'completed' });
    maxDelay = 5;
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => call({ action: 'rematch', roomId: 'r', playerId: i + 1 })));
    maxDelay = 0;
    ok(...rs);
    assert.equal(new Set(rs.map((r) => r.body.nextRoomId)).size, 1);
    assert.equal(inside(rs[0].body.nextRoomId).length, 12);
  });
});

describe('entering during something else', () => {
  it('a kick: the kicked player is out, the new one is in, the ban is kept', () => many(async () => {
    seed([1, 2]);
    ok(...await Promise.all([kick(2), join(3), join(4)]));
    assert.deepEqual(inside(), [1, 3, 4]);
    assert.ok(progress().__kicked.includes('2'));
  }));
  it('an invite sent at that moment is kept', () => many(async () => {
    seed();
    const server = await import('../api/1v1.ts');
    const invite = server.updatePlayersProgress('r', (p: any) => { p.__invited = { 9: 5 }; });
    ok(...(await Promise.all([join(2), invite, join(3)])).filter((r: any) => r.statusCode));
    assert.deepEqual(inside(), [1, 2, 3]);
    assert.equal(progress().__invited?.[9], 5);
  }));
  it('an answer: the answer and its points stay, the player is in', () => many(async () => {
    seed([1, 2, 3], { status: 'PLAYING' });
    ok(...await Promise.all([answer(1), join(4), answer(2)]));
    assert.deepEqual(inside(), [1, 2, 3, 4]);
    assert.ok(room().currentAnswers['1'] && room().currentAnswers['2']);
    assert.equal(progress()['1'].score, 1);
  }));
  it('the start: the game starts with its first question, and nobody is lost', () => many(async () => {
    seed([1, 2]);
    ok(...await Promise.all([join(3), start(), join(4)]));
    assert.equal(room().status, 'PLAYING');
    assert.deepEqual(progress().__roundState, { phase: 'QUESTION', questionIndex: 0 });
    assert.deepEqual(inside(), [1, 2, 3, 4]);
  }));
  it('the next question (a room without the reveal): one step, and nobody is lost', () => many(async () => {
    seed([1, 2], { status: 'PLAYING', timePerQuestion: 1, questionStartTime: Date.now() - 60_000 });
    delete progress().__roundState;
    const next = () => call({ action: 'advance-question', roomId: 'r', playerId: 1, questionIndex: 0 });
    ok(...await Promise.all([next(), join(3), next(), join(4)]));
    assert.equal(room().currentQuestionIndex, 1);
    assert.deepEqual(inside(), [1, 2, 3, 4]);
    assert.equal(progress()['1'].roundHistory.length, 1, 'scored once');
  }));
  it('the end of the last question: in and saved, or refused; never "in" and lost', () => many(async () => {
    seed([1, 2], { status: 'PLAYING', currentQuestionIndex: 1, timePerQuestion: 1, questionStartTime: Date.now() - 60_000 });
    delete progress().__roundState;
    const [end, r] = await Promise.all([call({ action: 'advance-question', roomId: 'r', playerId: 1, questionIndex: 1 }), join(3)]);
    ok(end);
    assert.equal(room().status, 'completed');
    assert.equal(r.statusCode === 200, inside().includes(3));
    assert.equal(progress().__rewardsGiven, true);
  }));
});

describe('leaving and kicks', () => {
  it('both at the same moment are kept, with a player entering', () => many(async () => {
    seed([1, 2, 3, 4], { player2Id: 2 });
    ok(...await Promise.all([leave(2), kick(3), join(5)]));
    assert.deepEqual(inside(), [1, 4, 5]);
    assert.ok(progress().__kicked.includes('3'));
    assert.ok(![2, 3].includes(room().player2Id));
  }));
  it('the leader leaves while someone enters: the room goes on with a leader who is in it, or it was closed before', () => many(async () => {
    seed([1]);
    const [left, r] = await Promise.all([leave(1), join(2)]);
    ok(left);
    if (r.statusCode === 200) {
      assert.equal(room().status, 'WAITING');
      assert.deepEqual(inside(), [2]);
      assert.equal(room().player1Id, 2);
    } else {
      assert.equal(r.statusCode, 410);
      assert.equal(room().status, 'CANCELLED');
    }
  }));
  it('the leader leaves and kicks at once: the lead goes to who is still there', () => many(async () => {
    seed([1, 2, 3]);
    const [left, k] = await Promise.all([leave(1), kick(2)]);
    ok(left);
    assert.deepEqual(inside(), k.statusCode === 200 ? [3] : [2, 3]);
    assert.ok(inside().includes(room().player1Id));
  }));
  it('two withdraw during the game while a third answers: all three are kept', () => many(async () => {
    seed([1, 2, 3, 4], { status: 'PLAYING' });
    ok(...await Promise.all([leave(2), answer(1), leave(3)]));
    assert.equal(progress()['2'].isResigned && progress()['3'].isResigned, true);
    assert.equal(room().status, 'PLAYING');
    assert.ok(room().currentAnswers['1']);
  }));
});

describe('presence', () => {
  it('a stranger is refused and not added: waiting, private, playing', async () => {
    for (const over of [{}, { isPrivate: true, password: '1234' }, { status: 'PLAYING' }]) {
      seed([1, 2], over);
      const before = JSON.stringify(room());
      assert.equal((await presence(9)).statusCode, 403);
      assert.equal(JSON.stringify(room()), before);
    }
  });
  it('a kicked player and one who left do not come back by it', async () => {
    seed([1, 2, 3]);
    await kick(2);
    await leave(3);
    assert.equal((await presence(2)).statusCode, 403);
    assert.equal((await presence(3)).statusCode, 403);
    assert.deepEqual(inside(), [1]);
    assert.equal((await join(2)).statusCode, 403, 'the ban');
    ok(await join(3));
    ok(await presence(3));
  });
  it('a player of the room goes away and comes back, with what they had', async () => {
    for (const status of ['WAITING', 'PLAYING']) {
      seed([1, 2], { status });
      progress()['2'].score = 7;
      ok(await presence(2, false));
      assert.equal(progress()['2'].isOnline, false);
      assert.ok(progress()['2'].awaySince);
      ok(await presence(2));
      assert.equal(progress()['2'].isOnline, true);
      assert.equal(progress()['2'].awaySince, undefined);
      assert.equal(progress()['2'].score, 7);
    }
  });
  it('the leader always belongs to the room', async () => {
    seed([2]);
    ok(await presence(HOST));
    assert.deepEqual(inside(), [1, 2]);
  });
  it('going away at the moment of a kick never brings the kicked player back', () => many(async () => {
    seed([1, 2]);
    await Promise.all([kick(2), presence(2, false), presence(2)]);
    assert.deepEqual(inside(), [1]);
  }));
});

describe('answers and progress', () => {
  const sendProgress = (pid: number, extra: Row = {}) => call({ action: 'submit-progress', roomId: 'r', playerId: pid, progress: 50, ...extra });
  const buy = (pid: number) => call({ action: 'purchase-powerup', roomId: 'r', playerId: pid, powerupType: 'freeze' });
  const modes = ['SYNC', 'ASYNC'];
  /** Refused, and the room is exactly as it was. */
  const refused = async (send: () => any) => {
    const before = JSON.stringify(room());
    const r = await send();
    assert.equal(r.statusCode, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'NOT_IN_ROOM');
    assert.equal(JSON.stringify(room()), before);
  };

  for (const transitionMode of modes) {
    it(`${transitionMode}: a stranger is refused and not added, and the game goes on for the others`, async () => {
      seed([1, 2], { status: 'PLAYING', transitionMode });
      await refused(() => answer(9));
      await refused(() => sendProgress(9));
      await refused(() => sendProgress(9, { isFinished: true, score: 99 }));
      ok(await answer(1), await answer(2));
      assert.deepEqual(inside(), [1, 2]);
    });
    it(`${transitionMode}: a kicked player whose screen is still open is refused`, async () => {
      seed([1, 2, 3], { transitionMode });
      ok(await kick(3), await start());
      await refused(() => answer(3));
      await refused(() => sendProgress(3, { isFinished: true }));
      assert.deepEqual(inside(), [1, 2]);
    });
    it(`${transitionMode}: a player who was away or cut off answers as before, also after coming back`, async () => {
      for (const back of [false, true]) {
        seed([1, 2, 3], { status: 'PLAYING', transitionMode });
        ok(await presence(2, false));
        if (back) ok(await presence(2));
        ok(await answer(2), await sendProgress(2));
        assert.equal(progress()['2'].score, 1);
        assert.equal(progress()['2'].isOnline, true);
        assert.equal(progress()['2'].progress, 50);
      }
    });
    it(`${transitionMode}: a player who enters during the game answers`, async () => {
      seed([1, 2], { status: 'PLAYING', transitionMode });
      ok(await join(3), await answer(3));
      assert.equal(progress()['3'].score, 1);
    });
  }
  it('an answer sent at the moment of the kick never brings the player back', () => many(async () => {
    seed([1, 2, 3], { status: 'PLAYING' });
    const [k, a] = await Promise.all([kick(3), answer(3)]);
    ok(k);
    assert.ok([200, 403].includes(a.statusCode));
    assert.deepEqual(inside(), [1, 2]);
  }));
  it('the leader always belongs to the room', async () => {
    seed([2], { status: 'PLAYING' });
    ok(await answer(HOST));
    assert.equal(progress()['1'].score, 1);
  });
  it('a finished room is not entered by a late progress', async () => {
    seed([1, 2], { status: 'completed' });
    await refused(() => sendProgress(9, { isFinished: true }));
    ok(await sendProgress(2, { isFinished: true }));
  });
  it('a power-up bought with the number of a room the player is not in is not written in it', async () => {
    seed([1, 2], { status: 'PLAYING' });
    for (const p of db.rows('players')) p.points = 1000;
    const r = await buy(9);
    assert.equal(r.body.success, true, JSON.stringify(r.body));
    assert.deepEqual(inside(), [1, 2]);
    await buy(2);
    assert.ok(progress()['2'].spentPoints > 0);
  });
});

describe('a whole game', () => {
  for (const transitionMode of ['SYNC', 'ASYNC']) {
    it(`${transitionMode}: enter, start, leave the app and return, answer all, results, "play again"`, async () => {
      seed([1], { transitionMode });
      ok(...await Promise.all([join(2), join(3)]), await start());
      for (const q of [0, 1]) {
        ok(await presence(2, false), await presence(2));
        const rs = await Promise.all([1, 2, 3].map((p) => call({ action: 'submit-answer', roomId: 'r', playerId: p, questionIndex: q, isCorrect: true })));
        ok(...rs);
        if (transitionMode === 'SYNC') {
          assert.equal(progress().__roundState.phase, 'REVEAL');
          ok(...await Promise.all([1, 2, 3].map((p) => call({ action: 'reveal-ready', roomId: 'r', playerId: p, questionIndex: q }))));
        }
      }
      assert.equal(room().status, transitionMode === 'SYNC' ? 'completed' : 'FINISHED');
      for (const p of ['1', '2', '3']) assert.equal(progress()[p].score, 2);
      const again = await Promise.all([1, 2, 3].map((p) => call({ action: 'rematch', roomId: 'r', playerId: p })));
      ok(...again);
      assert.deepEqual(inside(again[0].body.nextRoomId), [1, 2, 3]);
      assert.equal(room(again[0].body.nextRoomId).player1Id, HOST);
    });
  }
});

describe('who may enter', () => {
  it('a finished room is refused however it ended, to a player of it too, and stays as it is', async () => {
    for (const [status, code] of [['FINISHED', 400], ['completed', 400], ['CANCELLED', 410], ['EXPIRED', 410]] as const) {
      seed([1, 2], { status });
      const before = JSON.stringify(room());
      for (const pid of [3, 2]) {
        const r = await join(pid);
        assert.equal(r.statusCode, code, status);
        assert.ok(r.body.message);
      }
      assert.equal(JSON.stringify(room()), before, status);
    }
  });
  it('coming back during the game keeps the entry; "play again" opens from a finished room', async () => {
    seed([1, 2], { status: 'PLAYING' });
    progress()['2'].score = 4;
    ok(await join(2));
    assert.equal(progress()['2'].score, 4);
    assert.ok(progress()['2'].rejoinedAt);
    room().status = 'completed';
    const again = await call({ action: 'rematch', roomId: 'r', playerId: 1 });
    ok(again, await call({ action: 'join', roomId: again.body.nextRoomId, player2Id: 2 }));
    assert.deepEqual(inside(again.body.nextRoomId), [1, 2]);
  });
  it('a private room: the right password enters, a wrong one does not, also many at once', () => many(async () => {
    seed([1], { isPrivate: true, password: '1234' });
    const [a, b, c] = await Promise.all([join(2, { password: '1234' }), join(3, { password: '9' }), join(4, { password: '1234' })]);
    ok(a, c);
    assert.equal(b.statusCode, 403);
    assert.deepEqual(inside(), [1, 2, 4]);
  }));
  it('a room that cannot be saved says so, and never "you are in"', async () => {
    seed();
    const from = db.from.bind(db);
    db.from = (t: string) => { const q: any = from(t); if (t === 'rooms') q.update = () => ({ eq() { return this; }, is() { return this; }, select: async () => ({ data: [], error: null }) }); return q; };
    const r = await join(2);
    assert.equal(r.statusCode, 503);
    assert.ok(r.body.message);
    assert.deepEqual(inside(), [1]);
  });
});
