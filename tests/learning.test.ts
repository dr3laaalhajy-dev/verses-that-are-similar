/**
 * "مستواي في الحفظ" and "ملخص أسبوعي": what an answer counts for, keeping and sending, the levels, the week, the server.
 *   node --import tsx --experimental-test-module-mocks --test tests/learning.test.ts
 */
import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const box = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) };
let posts: any[] = [];
let answer: (body: any) => { status: number; body: any } = () => ({ status: 503, body: {} });
(globalThis as any).fetch = async (_url: string, init: any) => {
  const body = JSON.parse(init.body); posts.push(body);
  const a = answer(body);
  return { ok: a.status < 400, status: a.status, json: async () => a.body };
};

const { VERSES_IN_SURAH } = await import('../api/_lib/versePlace.ts');
const rules = await import('../api/_lib/learningRules.ts');
const { addDays, streakDayOf } = await import('../api/_lib/streakDay.ts');
const L = await import('../src/lib/learning.ts');
const { learningStore, resultOf, surahLevels, weekSummary, wordFor } = L;
const { hasInnerPlace, readPlace } = await import('../src/lib/appPlaces.ts');
const { routeTitle } = await import('../src/lib/routeTree.ts');
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const today = streakDayOf();

describe('what an answer counts for', () => {
  const question = { type: 'COMPLETION', surah: 'طه' };
  test('a verse to complete: its surah', () => {
    assert.deepEqual(resultOf({ type: 'COMPLETION', challenge: question, userAnswer: 'x', isFullyCorrect: true }), { right: true, surahs: [{ id: 20, right: true }] });
    assert.deepEqual(resultOf({ type: 'COMPLETION', challenge: question, userAnswer: 'x', isFullyCorrect: false }), { right: false, surahs: [{ id: 20, right: false }] });
  });
  test('the names of the surahs: each one by itself', () => {
    const r = resultOf({ type: 'SURAH', correctSurahsList: ['البقرة', 'آل عمران'], userInputs: ['ال عمران', ''], isFullyCorrect: false });
    assert.deepEqual(r, { right: false, surahs: [{ id: 2, right: false }, { id: 3, right: true }] });
  });
  test('an Islamic question is counted for the day alone', () => {
    assert.deepEqual(resultOf({ type: 'ISLAMIC', challenge: { type: 'ISLAMIC', surah: 'طه' }, userAnswer: 'x', isFullyCorrect: true }), { right: true, surahs: [] });
  });
  test('skipped, over in time or left empty: nothing', () => {
    assert.equal(resultOf({ challenge: question, userAnswer: 'تخطي السؤال' }), null);
    assert.equal(resultOf({ challenge: question, userAnswer: 'لم يتم اختيار إجابة (انتهى الوقت)' }), null);
    assert.equal(resultOf({ correctSurahsList: ['طه'], userInputs: ['', ' '] }), null);
    assert.equal(resultOf({ type: 'AUDIO', verses: [{ surah: 'طه', opened: false }] }), null);
    assert.equal(resultOf(undefined), null);
  });
  test('a recited verse that opened is right', () => {
    assert.deepEqual(resultOf({ type: 'AUDIO', verses: [{ surah: 'طه', opened: true }, { surah: 'هود', opened: false }] })!.surahs, [{ id: 20, right: true }, { id: 11, right: false }]);
  });
});

describe('what is kept and sent', () => {
  test('only what is valid, and nothing of another time', () => {
    const c = rules.cleanLearning({ surahs: { 20: '101', 0: '1', 115: '1', 3: '12', 4: '1'.repeat(50) }, days: { [today]: { answered: 3, right: 9, pages: -1 }, [addDays(today, 1)]: { answered: 1 }, [addDays(today, -15)]: { answered: 1 }, x: {} } }, today);
    assert.deepEqual(c, { surahs: { 4: '1'.repeat(20), 20: '101' }, days: { [today]: { answered: 3, right: 3, pages: 0 } } });
    assert.equal(rules.cleanBatch({ id: 'x' }, today), null);
    assert.equal(rules.cleanBatch(null, today), null);
  });
  test('before SQL 65 it is shown from the device; then sent once, with the same id', async () => {
    box.clear(); posts = []; answer = () => ({ status: 503, body: {} });
    learningStore.setPlayer('7', '7');
    learningStore.answered({ right: true, surahs: [{ id: 20, right: true }] });
    learningStore.pageRead(5); learningStore.pageRead(5);
    await new Promise((r) => setTimeout(r, 900)); // the first question to the server is over
    await learningStore.send();
    assert.deepEqual(learningStore.getState(), { surahs: { 20: '1' }, days: { [today]: { answered: 1, right: 1, pages: 1 } } });
    const first = posts.at(-1).batch;
    answer = (b) => ({ status: 200, body: { learning: rules.joinLearning(b.batch) } });
    await learningStore.send();
    assert.equal(posts.at(-1).batch.id, first.id);
    assert.deepEqual(learningStore.getState().surahs, { 20: '1' });
    // The batch is not sent again
    answer = () => ({ status: 200, body: { learning: { surahs: { 20: '1' }, days: {} } } });
    await learningStore.send();
    assert.equal(posts.at(-1).batch, null);
    // Another player on this device sees nothing of it
    learningStore.setPlayer('8', null);
    assert.deepEqual(learningStore.getState(), { surahs: {}, days: {} });
  });
});

describe('the levels', () => {
  const levels = surahLevels({ days: {}, surahs: { 20: '000111000', 11: '1111000000', 18: '1'.repeat(19) + '0', 12: '11110', 2: '00', 108: '111' } });
  test('the weakest first, the strongest first, and none from a few answers', () => {
    assert.deepEqual(levels.weak.map((s) => s.name), ['طه', 'هود']);
    assert.deepEqual(levels.strong.map((s) => s.id), [108, 18, 12]);
    assert.deepEqual(levels.few.map((s) => s.id), [2]);
    assert.ok(L.MIN_RESULTS <= Math.min(...VERSES_IN_SURAH)); // every surah can be judged
    assert.deepEqual([levels.weak[0].right, levels.weak[0].total], [3, 9]);
  });
});

describe('the week', () => {
  const days = { '2027-01-02': { answered: 12, right: 9, pages: 4 }, '2027-01-08': { answered: 19, right: 16, pages: 2 }, '2027-01-01': { answered: 7, right: 7, pages: 0 } };
  test('Saturday to Friday, its best day and the days of the streak', () => {
    const w = weekSummary({ surahs: {}, days }, '2027-01-08', 0, 4, '2027-01-07');
    assert.deepEqual([w.days[0].day, w.days[6].day, w.answered, w.right, w.pages, w.best, w.streakDays], ['2027-01-02', '2027-01-08', 31, 25, 6, 6, 4]);
    assert.equal(w.days[w.best!].name, 'الجمعة');
  });
  test('the week before, and an empty one', () => {
    assert.equal(weekSummary({ surahs: {}, days }, '2027-01-02', 1, 0, '').answered, 7);
    const empty = weekSummary({ surahs: {}, days: {} }, '2027-01-02', 0, 0, '');
    assert.deepEqual([empty.best, empty.streakDays, empty.days[0].day], [null, 0, '2027-01-02']);
  });
  test('the words after the numbers', () => {
    assert.deepEqual([0, 1, 2, 5, 11, 64, 100, 103].map((n) => wordFor(n, L.QUESTIONS)), ['سؤال', 'سؤال', 'سؤالان', 'أسئلة', 'سؤالاً', 'سؤالاً', 'سؤال', 'أسئلة']);
  });
});

describe('the way to them', () => {
  test('/level and /week', () => {
    for (const page of ['level', 'week'] as const) {
      assert.deepEqual(readPlace(`/${page}`), { kind: 'learning', page });
      assert.ok(hasInnerPlace(`/${page}`) && routeTitle(`/${page}`));
    }
    assert.match(read('src/contexts/AppContext.tsx'), /case 'learning':\s+setIsMushafFullscreen\(false\);\s+learningWindow\.open\(place\.page\);\s+keepPageAddress\(\);/);
  });
  test('"تقدّمي" is in the place of "التقدم الكلي"', () => {
    const home = read('src/pages/HomePage.tsx');
    assert.ok(home.includes('<ProgressCard />') && !home.includes('التقدم الكلي'));
    // One button, and the two pages are in one window
    const card = read('src/components/learning/ProgressCard.tsx');
    assert.equal(card.match(/<button/g)?.length, 1);
    assert.match(read('src/components/learning/LearningWindow.tsx'), /data-learning-tab=\{p\} aria-pressed=\{p === page\}/);
  });
});

describe('the server', () => {
  const calls: any[] = [];
  let result: any;
  let handler: any; let friends: any;
  const row = { id: 7, name: 'قارئ', username: 'reader', isBlocked: false };
  const query = (table: string): any => {
    const q: any = new Proxy({}, { get: (_t, name) => {
      if (name === 'then') return (ok: any) => Promise.resolve({ data: table === 'players' ? [row] : [], error: null }).then(ok);
      if (name === 'maybeSingle' || name === 'single') return async () => (table === 'players' ? { data: row, error: null } : table === 'player_learning' ? result : { data: null, error: null });
      return () => q;
    } });
    return q;
  };
  before(async () => {
    const db = { from: query, rpc: async (name: string, args: any) => { calls.push([name, args]); return result; } };
    mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
    friends = await import('../api/friends.ts'); handler = friends.default;
  });
  beforeEach(() => { calls.length = 0; delete process.env.REQUIRE_PLAYER_TOKEN; });
  const call = async (batch: unknown) => {
    const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {}, end() { return this; } };
    const old = console.error; console.error = () => {};
    try { await handler({ method: 'POST', body: { action: 'learning-progress', playerId: 7, batch }, query: {}, headers: {} }, res); } finally { console.error = old; }
    return res;
  };
  test('only for the player of the token', () => assert.deepEqual(friends.ACTOR_SPECS['learning-progress'], { fields: { playerId: 'id' } }));
  test('a batch is cleaned, then added', async () => {
    result = { data: [{ surahs: { 20: '01' }, days: {} }], error: null };
    const res = await call({ id: 'batch-0001', surahs: { 20: '1', 999: '1' }, days: {} });
    assert.deepEqual(calls, [['learning_add', { p_player: 7, p_batch: 'batch-0001', p_surahs: { 20: '1' }, p_days: {}, p_today: today }]]);
    assert.deepEqual([res.statusCode, res.body], [200, { learning: { surahs: { 20: '01' }, days: {} } }]);
  });
  test('nothing to add only reads, and before SQL 65 the app is told to keep it', async () => {
    result = { data: null, error: null };
    assert.deepEqual((await call(null)).body, { learning: { surahs: {}, days: {} } });
    assert.equal(calls.length, 0);
    result = { data: null, error: { code: '42P01' } };
    assert.equal((await call(null)).statusCode, 503);
  });
  test('SQL 65 is closed to the browser', () => {
    const sql = read('supabase/hotfix/65-player-learning.sql');
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /REVOKE ALL ON public\.player_learning FROM PUBLIC, anon, authenticated/);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.learning_add\([^)]*\) FROM PUBLIC, anon, authenticated/);
  });
});
