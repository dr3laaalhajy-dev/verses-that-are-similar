/**
 * The app's new answer bodies (src/lib/roomAnswer.ts) against the real submit-answer handler
 * (api/1v1.ts, fake database), and the app's handling of the replies: 200 (the server's verdict is
 * read back), 409 (quiet re-sync) and 503 (retries, then re-sync).
 *   node --import tsx --experimental-test-module-mocks --test tests/room-answer-server.test.ts
 */
import { describe, test, mock, before } from 'node:test';
import assert from 'node:assert/strict';
import { choiceAnswer, serverAnswerVerdict, surahAnswer, verdictCorrection } from '../src/lib/roomAnswer.ts';
import { sendRoomAnswer } from '../src/lib/roomUi.ts';

type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
class Db { noTable = ''; tables: Record<string, Row[]> = {}; rows(t: string) { return (this.tables[t] ||= []); } from(t: string) { return new Q(this, t); } }
class Q {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any;
  constructor(private db: Db, private t: string) {}
  select() { return this; }
  static val(r: Row, c: string) { const m = c.match(/^(\w+)->>?(\w+)$/); return m ? r[m[1]]?.[m[2]] : r[c]; }
  eq(c: string, v: any) { this.f.push((r) => String(Q.val(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Q.val(r, c) ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  match() { return this; } ilike() { return this; } limit() { return this; } order() { return this; } or() { return this; } neq() { return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  insert(p: any) { this.op = 'insert'; this.p = p; return this; }
  async run() {
    if (this.op === 'insert') {
      if (this.db.noTable === this.t) return { data: null, error: { code: 'PGRST205' } };
      this.db.rows(this.t).push(clone(this.p));
      return { data: null, error: null };
    }
    const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r))); if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p))); return { data: clone(m), error: null }; }
  async maybeSingle() { const r = await this.run(); return { data: r.data[0] ?? null, error: null }; }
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
const call = async (body: any) => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const o = console.error, w = console.warn, i = console.info; console.error = console.warn = console.info = () => {};
  try { await handler({ method: 'POST', body, query: {}, headers: {} }, res); } finally { console.error = o; console.warn = w; console.info = i; }
  return res;
};

const ISLAMIC = { id: 990000, type: 'COMPLETION', keyword: 'أول الخلفاء؟', correctText: 'أبو بكر الصديق', options: [{ text: 'أبو بكر الصديق', isCorrect: true }, { text: 'عمر بن الخطاب', isCorrect: false }, { text: 'علي بن أبي طالب', isCorrect: false }] };
const VERSE = { id: 98000, type: 'COMPLETION', keyword: 'إن الله ...', correctText: 'غَفُورٌ رَّحِيمٌ', options: [{ text: 'غَفُورٌ رَّحِيمٌ', isCorrect: true }, { text: 'سَمِيعٌ عَلِيمٌ', isCorrect: false }, { text: 'عَزِيزٌ حَكِيمٌ', isCorrect: false }] };
const SURAH = { id: 85000, type: 'SURAH', keyword: 'نص', correctText: JSON.stringify(['البقرة']) };
const seed = (mode: 'SYNC' | 'ASYNC', players: number, questions: any[]) => {
  db = new Db();
  const pp: any = {};
  for (let i = 1; i <= players; i++) {
    db.rows('players').push({ id: i, name: 'P' + i, username: 'p' + i, points: 0, cups: 0, streak: 0 });
    pp[String(i)] = { name: 'P' + i, score: 0 };
  }
  db.rows('rooms').push({ id: 'r', status: 'PLAYING', transitionMode: mode, player1Id: 1, questionCount: questions.length,
    currentQuestionIndex: 0, currentAnswers: {}, playersProgress: pp, challengeIds: clone(questions) });
};
const body = (pid: number, q: number, answer: any) => ({ action: 'submit-answer', roomId: 'r', playerId: 'p' + pid, questionIndex: q, answer, awayFlag: false, timestamp: Date.now() });
const room = () => db.rows('rooms')[0];

describe('200: the server judges the new bodies; the app reads its verdict back', () => {
  test('ASYNC: Islamic, complete the verse and surah name', async () => {
    seed('ASYNC', 2, [ISLAMIC, VERSE, SURAH]);
    const r0 = await call(body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })));
    assert.equal(r0.statusCode, 200);
    assert.deepEqual(serverAnswerVerdict(r0.body, 'P1', 'p1', 0), { isCorrect: true, pointsEarned: 1 });
    const r1 = await call(body(1, 1, choiceAnswer({ text: 'سَمِيعٌ عَلِيمٌ' })));
    assert.deepEqual(serverAnswerVerdict(r1.body, 'P1', 'p1', 1), { isCorrect: false, pointsEarned: 0 });
    const r2 = await call(body(1, 2, surahAnswer(['سورة البقره'])));
    assert.deepEqual(serverAnswerVerdict(r2.body, 'P1', 'p1', 2), { isCorrect: true, pointsEarned: 1 });
    assert.equal(room().playersProgress['1'].score, 2);
    // the local verdict said "right" for the wrong option: the tallies follow the server
    assert.deepEqual(verdictCorrection(serverAnswerVerdict(r1.body, 'P1', 'p1', 1), { isCorrect: true, points: 1 }), { points: -1, correct: -1 });
    assert.equal(verdictCorrection(serverAnswerVerdict(r0.body, 'P1', 'p1', 0), { isCorrect: true, points: 1 }), null);
  });

  test('SYNC: verdict while the question is current; none once the room moved on (local stays)', async () => {
    seed('SYNC', 2, [ISLAMIC, VERSE]);
    const r1 = await call(body(1, 0, choiceAnswer({ text: 'عمر بن الخطاب' })));
    assert.deepEqual(serverAnswerVerdict(r1.body, 'P1', 'p1', 0), { isCorrect: false, pointsEarned: 0 });
    const r2 = await call(body(2, 0, null)); // skip
    assert.equal(r2.statusCode, 200);
    assert.equal(room().playersProgress['2'].score || 0, 0);
    // once the room is on the next question its answers are cleared: no verdict, the local one stays
    const movedOn = { ...r1.body, currentQuestionIndex: 1, currentAnswers: {} };
    assert.equal(serverAnswerVerdict(movedOn, 'P1', 'p1', 0), null);
    assert.equal(verdictCorrection(serverAnswerVerdict(movedOn, 'P1', 'p1', 0), { isCorrect: true, points: 1 }), null);
  });

  test('skip / time over (answer null) scores 0', async () => {
    seed('ASYNC', 1, [ISLAMIC]);
    const r = await call(body(1, 0, null));
    assert.deepEqual(serverAnswerVerdict(r.body, 'P1', 'p1', 0), { isCorrect: false, pointsEarned: 0 });
  });

  test('another player, a missing record or an away answer', () => {
    const r = { transitionMode: 'SYNC', participants: [{ id: 1, name: 'P1' }, { id: 2, name: 'P2', username: 'P2u' }], currentAnswers: { 2: { isCorrect: false, away: true, wasCorrect: true, pointsEarned: 0, questionIndex: 3 } } };
    assert.equal(serverAnswerVerdict(r, 'P1', null, 3), null);
    assert.deepEqual(serverAnswerVerdict(r, null, 'p2u', 3), { isCorrect: true, pointsEarned: 0 });
    assert.equal(serverAnswerVerdict(r, 'P2', null, 4), null);
    assert.equal(serverAnswerVerdict(null, 'P1', null, 0), null);
  });
});

describe('409 and 503: the app re-syncs quietly; no verdict is applied', () => {
  test('409 STALE_QUESTION (an answer for a past question): resync, onAccepted not called', async () => {
    seed('SYNC', 2, [ISLAMIC, VERSE]);
    room().currentQuestionIndex = 1;
    let accepted = 0, resynced = 0;
    await sendRoomAnswer(body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })), {
      post: async (b: any) => { const r = await call(b); return { ok: r.statusCode < 300, status: r.statusCode, data: r.body }; },
      onAccepted: () => { accepted++; },
      resync: () => { resynced++; },
    });
    assert.deepEqual([accepted, resynced], [0, 1]);
    assert.deepEqual(room().currentAnswers, {});
  });

  test('503 every time: retried, then one resync, never accepted', async () => {
    let posts = 0, accepted = 0, resynced = 0;
    await sendRoomAnswer(body(1, 0, null), {
      post: async () => { posts++; return { ok: false, status: 503, data: { message: 'Room busy, try again' } }; },
      onAccepted: () => { accepted++; },
      resync: () => { resynced++; },
    });
    assert.ok(posts >= 2);
    assert.deepEqual([accepted, resynced], [0, 1]);
  });

  test('503 then 200: accepted once with the room', async () => {
    seed('SYNC', 2, [ISLAMIC]);
    let posts = 0; let got: any = null;
    await sendRoomAnswer(body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })), {
      post: async (b: any) => { posts++; if (posts === 1) return { ok: false, status: 503, data: null }; const r = await call(b); return { ok: true, status: 200, data: r.body }; },
      onAccepted: (d: any) => { got = d; },
      resync: () => { throw new Error('no resync expected'); },
    });
    assert.deepEqual(serverAnswerVerdict(got, 'P1', 'p1', 0), { isCorrect: true, pointsEarned: 1 });
  });
});

describe('what was answered is kept for the founder (room_answers)', () => {
  const kept = () => db.rows('room_answers').map((a) => [a.player_id, a.question_index, a.answer_text, a.was_correct, a.points, a.away, a.late]);

  test('the words chosen or typed, and the verdict; a skip has no words; an old app that sends no answer keeps nothing', async () => {
    seed('ASYNC', 1, [ISLAMIC, SURAH, VERSE, ISLAMIC]);
    await call(body(1, 0, choiceAnswer({ text: 'عمر بن الخطاب' })));
    await call(body(1, 1, surahAnswer(['سورة البقره', ''], 'النساء')));
    await call(body(1, 2, null));
    const { answer: _none, ...old } = body(1, 3, null);
    await call({ ...old, isCorrect: true });
    assert.deepEqual(kept(), [
      [1, 0, 'عمر بن الخطاب', false, 0, false, false], [1, 1, 'سورة البقره، النساء', true, 1, false, false], [1, 2, null, false, 0, false, false],
    ]);
  });

  test('right but away: no points, and it says why; an answer sent twice is kept once', async () => {
    seed('SYNC', 2, [ISLAMIC, VERSE]);
    const away = { ...body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })), awayFlag: true };
    await call(away);
    await call(away);
    assert.deepEqual(kept(), [[1, 0, 'أبو بكر الصديق', true, 0, true, false]]);
  });

  test('after the time is over: refused as before, and kept as late', async () => {
    seed('SYNC', 2, [ISLAMIC, VERSE]);
    Object.assign(room(), { timePerQuestion: 10, questionStartTime: Date.now() - 60_000 });
    const r = await call(body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })));
    assert.deepEqual([r.statusCode, r.body.reason], [409, 'TIME_UP']);
    assert.deepEqual(kept(), [[1, 0, 'أبو بكر الصديق', true, 0, false, true]]);
  });

  test('no player is sent another\'s words, and without the table the answer still counts', async () => {
    seed('ASYNC', 2, [ISLAMIC]);
    db.noTable = 'room_answers';
    const r = await call(body(1, 0, choiceAnswer({ text: 'أبو بكر الصديق' })));
    assert.equal(r.statusCode, 200);
    assert.equal(room().playersProgress['1'].score, 1);
    assert.doesNotMatch(JSON.stringify([r.body.currentAnswers, r.body.playersProgress, room().currentAnswers]), /أبو بكر|answer_text/);
  });
});
