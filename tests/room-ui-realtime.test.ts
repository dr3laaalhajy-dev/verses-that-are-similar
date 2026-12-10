/**
 * Moving to the next question over realtime (src/lib/roomUi.ts, AppContext resetQuestionUIState and
 * the room channel): the screen comes from the room's own questions, never from another list (the
 * general challenges list an old closure held), and a raw rooms row never replaces the room.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ui-realtime.test.ts
 */
import { describe, it, test, mock, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeRoomRow, roomQuestionList, roomQuestionMode } from '../src/lib/roomUi.ts';

// a mixed room: Q0 surah name, Q1 Islamic (stored as COMPLETION with options), Q2 audio
const QS = [
  { id: 85000, type: 'SURAH', keyword: 'نص', correctText: '["البقرة"]' },
  { id: 990000, type: 'COMPLETION', keyword: 'أول من أسلم؟', correctText: 'أبو بكر', options: [{ text: 'أبو بكر', isCorrect: true }, { text: 'عمر', isCorrect: false }, { text: 'علي', isCorrect: false }] },
  { id: 7, type: 'STANDARD', keyword: 'كلمة' },
];
/** The general challenges list (cached_challenges) a stale closure held: other questions, other types. */
const GENERAL = [{ id: 1, type: 'STANDARD' }, { id: 2, type: 'SURAH' }, { id: 3, type: 'COMPLETION' }];
const FULL_ROOM = { id: 'r', status: 'PLAYING', currentQuestionIndex: 0, challenges: QS, participants: [{ id: 1, name: 'P1', avatar: 'a' }], answeredCount: 1 };

describe('roomQuestionList: the room list only', () => {
  test('full room challenges, else raw challengeIds objects, else the room on screen (same id)', () => {
    assert.equal(roomQuestionList(FULL_ROOM, null), QS);
    const raw = { id: 'r', challengeIds: QS };
    assert.equal(roomQuestionList(raw, null), QS);
    const rawIds = { id: 'r', challengeIds: [85000, 990000, 7] }; // table ids: not questions
    assert.equal(roomQuestionList(rawIds, FULL_ROOM), QS);
  });
  test('never another list: another room on screen or nothing known -> empty', () => {
    assert.deepEqual(roomQuestionList({ id: 'r', challengeIds: [1, 2] }, { id: 'other', challenges: GENERAL }), []);
    assert.deepEqual(roomQuestionList({ id: 'r' }, null), []);
    assert.deepEqual(roomQuestionList(undefined, undefined), []);
  });
  test('roomQuestionMode: same rule as before', () => {
    assert.deepEqual(QS.map(roomQuestionMode), ['surah', 'complete', 'audio']);
    assert.equal(roomQuestionMode({ type: 'AUDIO' }), 'audio');
    assert.equal(roomQuestionMode({}), 'complete');
  });
});

describe('mergeRoomRow: a raw row never replaces the room', () => {
  test('game fields from the row; challenges, participants and the other API fields kept', () => {
    const row = { id: 'r', status: 'PLAYING', currentQuestionIndex: 1, questionStartTime: 5, currentAnswers: {}, playersProgress: { 1: { score: 2 } }, winnerId: null, challengeIds: QS, participants: [{ id: 1 }] };
    const next = mergeRoomRow(FULL_ROOM, row);
    assert.equal(next.challenges, QS);
    assert.deepEqual(next.participants, FULL_ROOM.participants);
    assert.equal(next.answeredCount, 1);
    assert.equal(next.currentQuestionIndex, 1);
    assert.equal(next.questionStartTime, 5);
    assert.deepEqual(next.playersProgress, { 1: { score: 2 } });
    assert.equal(next.challengeIds, undefined);
  });
  test("another room's row or no room: nothing changes", () => {
    assert.equal(mergeRoomRow(FULL_ROOM, { id: 'x', currentQuestionIndex: 4 }), FULL_ROOM);
    assert.equal(mergeRoomRow(null, { id: 'r' }), null);
  });
});

// ---------------------------------------------------------------------------
// The real server's question_advanced broadcast (raw rooms row) -> the right screen
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
class Db { tables: Record<string, Row[]> = {}; rows(t: string) { return (this.tables[t] ||= []); } from(t: string) { return new Q(this, t); } }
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
  async run() { const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r))); if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p))); return { data: clone(m), error: null }; }
  async maybeSingle() { const r = await this.run(); return { data: r.data[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
const db = new Db();
const sent: any[] = [];
const proxy = { from: (t: string) => db.from(t), channel: () => ({ send: async (m: any) => { sent.push(clone(m)); return {}; } }) };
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

describe('realtime advance in a mixed room gives the next question its own screen', () => {
  it('surah question -> Islamic question: complete (options), from the broadcast row and the room on screen', async () => {
    for (const i of [1, 2]) db.rows('players').push({ id: i, name: 'P' + i, username: 'p' + i, points: 0 });
    db.rows('rooms').push({ id: 'r', status: 'PLAYING', transitionMode: 'SYNC', player1Id: 1, questionCount: 3, currentQuestionIndex: 0,
      timePerQuestion: 0, currentAnswers: {}, playersProgress: { 1: { name: 'P1' }, 2: { name: 'P2' } }, challengeIds: QS, participants: [] });
    await call({ action: 'submit-answer', roomId: 'r', playerId: 1, questionIndex: 0, answer: { surahs: ['البقرة'] } });
    await call({ action: 'submit-answer', roomId: 'r', playerId: 2, questionIndex: 0, answer: { surahs: [] } });
    const adv = sent.find((m) => m.event === 'question_advanced');
    assert.ok(adv, 'question_advanced was broadcast');
    const row = adv.payload.room;
    assert.equal(row.challenges, undefined); // a raw rooms row
    const onScreen = FULL_ROOM; // the room this device holds (Q0, surah)

    // resetQuestionUIState now: roomQuestionList(currentRoomData || roomRef.current, roomRef.current)[newIndex]
    const nextQ = roomQuestionList(row, onScreen)[adv.payload.currentQuestionIndex];
    assert.equal(roomQuestionMode(nextQ), 'complete');
    // the same with a row whose challengeIds are table ids: the room on screen decides
    assert.equal(roomQuestionMode(roomQuestionList({ ...row, challengeIds: [85000, 990000, 7] }, onScreen)[1]), 'complete');
    // before: the closure's general list decided (GENERAL[1] is a surah question -> text field)
    assert.equal(roomQuestionMode(GENERAL[1]), 'surah');
    // and the room keeps its questions after the row is applied
    assert.equal(mergeRoomRow(onScreen, row).challenges, QS);
  });
});

describe('app wiring', () => {
  const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
  test('resetQuestionUIState picks the question from the room list only', () => {
    const start = ctx.indexOf('const resetQuestionUIState = useCallback(');
    const body = ctx.slice(start, ctx.indexOf('}, [challenges, room?.timePerQuestion]);', start));
    assert.match(body, /const nextQ = roomQuestionList\(currentRoomData \|\| roomRef\.current, roomRef\.current\)\[newIndex\];/);
    assert.match(body, /if \(nextQ\) setSkillsType\(roomQuestionMode\(nextQ\)\);/);
    assert.doesNotMatch(body, /challenges\.length|currentChallengesList/);
  });
  test('the realtime subscription calls the latest function (ref) and never stores a raw row as the room', () => {
    assert.match(ctx, /const resetQuestionUIStateRef = useRef\(resetQuestionUIState\);\s*resetQuestionUIStateRef\.current = resetQuestionUIState;/);
    const sub = ctx.slice(ctx.indexOf('const stopRoomChannel = joinRoomChannel(supabase, room.id, {'), ctx.indexOf("} else if (event === 'player_kicked') {"));
    assert.match(sub, /resetQuestionUIStateRef\.current\(payload\.new\.currentQuestionIndex, payload\.new\);/);
    assert.match(sub, /resetQuestionUIStateRef\.current\(payload\.currentQuestionIndex, payload\.room\);/);
    assert.match(sub, /setRoom\(\(prev: any\) => mergeRoomRow\(prev, payload\.new\)\)/);
    assert.match(sub, /setRoom\(\(prev: any\) => mergeRoomRow\(prev, payload\.room\)\)/);
    assert.doesNotMatch(sub, /resetQuestionUIState\(payload|setRoom\(payload\./);
  });
});
