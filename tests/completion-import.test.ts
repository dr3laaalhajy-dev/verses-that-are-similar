/**
 * Importing "complete the verse" questions: reading the pasted numbers, the checks of the preview,
 * and the server, which saves the good ones and says why it refused the others.
 *   node --experimental-test-module-mocks --import tsx --test tests/completion-import.test.ts
 */
import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { alsoRight, draftProblems, IMPORT_PROMPT, LONG_ANSWER, partsOf, readImport, toSave, wrongOptionsFor, type Draft } from '../src/services/completionDraft';
import { continuesInMushaf, locateCompletion } from '../src/services/completionBank';
import { splitAyahAtWordIndex, suggestSmartAyahSplitIndex } from '../src/services/completionHelpers';
import { quranData } from '../src/services/QuranRepository';
import { ALL_QURAN_SURAHS } from '../src/services/JuzRepository';
import { optionsProblem } from '../api/_lib/completionImport';
import CompletionImport from '../src/components/Admin/CompletionImport';

const read = (questions: any[], challenges: any[] = [], more: any = {}) => readImport(JSON.stringify({ version: 1, questions, ...more }), challenges) as any;
const saved = (surah: number, verse: number, cut = 2, extra: any = {}) => {
  const { keyword, correctText } = splitAyahAtWordIndex(quranData[surah - 1].verses[verse - 1].text, cut);
  return { id: surah * 1000 + verse, type: 'COMPLETION', surah: ALL_QURAN_SURAHS[surah - 1].name, keyword, correctText, ...extra };
};
const one = (surah: number, ayah: number, more: any = {}): Draft => ({ ...read([{ surah, ayah, ...more }]).drafts[0], wrong: ['خطأ أول', 'خطأ ثان', 'خطأ ثالث'] });

test('the code gives numbers only: the text, the surah and the juz are of the mushaf', () => {
  const { drafts, refused } = read([{ surah: 2, ayah: 3, cut: 5, level: 'easy' }, { surah: 2, ayah: 142 }]);
  assert.deepEqual(refused, []);
  assert.deepEqual([drafts[0].surah, drafts[0].juz, drafts[0].cut, drafts[0].level], ['البقرة', 1, 5, 'easy']);
  assert.equal(`${partsOf(drafts[0]).keyword.replace(' ...', '')} ${partsOf(drafts[0]).correctText}`, quranData[1].verses[2].text);
  assert.deepEqual([drafts[1].juz, drafts[1].level, drafts[1].cut], [2, 'medium', suggestSmartAyahSplitIndex(quranData[1].verses[141].text)]);
  assert.deepEqual(drafts[1].notes, []);
});

test('a cut outside the verse does not refuse it: the suggested one is used, with a notice', () => {
  for (const cut of [0, 8, 99, -1, 2.5, '5', null]) {
    const { drafts, refused } = read([{ surah: 2, ayah: 3, cut }]);
    assert.equal(refused.length, 0, String(cut));
    assert.equal(drafts[0].cut, suggestSmartAyahSplitIndex(quranData[1].verses[2].text));
    assert.match(drafts[0].notes[0], /مكان القص في الكود خارج الآية/);
  }
  for (const cut of [1, 7]) assert.deepEqual([read([{ surah: 2, ayah: 3, cut }]).drafts[0].cut, read([{ surah: 2, ayah: 3, cut }]).drafts[0].notes], [cut, []]);
  assert.match(read([{ surah: 2, ayah: 3, level: 'سهل' }]).drafts[0].notes[0], /المستوى/);
});

test('each wrong question is refused with its reason, and the others stay', () => {
  const { drafts, refused } = read([
    { surah: 2, ayah: 3 }, { surah: 2, ayah: 287 }, { surah: 115, ayah: 1 }, { surah: '2', ayah: 1 }, { surah: 2, ayah: 7, text: 'ختم' },
    { surah: 2, ayah: 1 }, { surah: 2, ayah: 3, cut: 2 }, 5, { surah: 2, ayah: 6 },
  ]);
  assert.deepEqual(drafts.map((d: Draft) => d.verse), [3, 6]);
  assert.deepEqual(refused.map((r: any) => r.where), ['السؤال 2 في الكود', 'السؤال 3 في الكود', 'السؤال 4 في الكود', 'سورة البقرة، الآية 7', 'سورة البقرة، الآية 1', 'سورة البقرة، الآية 3', 'السؤال 8 في الكود']);
  for (const [i, reason] of [/فيها 286 آية/, /من 1 إلى 114/, /رقم السورة/, /حقل غير مسموح: text/, /كلمة واحدة/, /مكررة في الكود/, /ليس سؤالاً/].entries()) assert.match(refused[i].reason, reason);
});

test('a verse that has a question, here or by its text in another surah, is refused with the place of it', () => {
  assert.match(read([{ surah: 2, ayah: 255 }], [saved(2, 255, 7)]).refused[0].reason, /لها سؤال محفوظ/);
  assert.match(read([{ surah: 2, ayah: 5, cut: 1 }], [saved(31, 5, 4)]).refused[0].reason, /سورة لقمان، الآية 5/);
  assert.match(read([{ surah: 54, ayah: 22 }], [saved(54, 17, 5)]).refused[0].reason, /الآية 17 من السورة نفسها/);
  assert.match(read([{ surah: 2, ayah: 5 }, { surah: 31, ayah: 5 }]).refused[0].reason, /سورة البقرة، الآية 5 في الكود نفسه/);
  assert.equal(read([{ surah: 2, ayah: 6 }], [saved(2, 5), { ...saved(2, 6), type: 'STANDARD' }]).drafts.length, 1);
});

test('what is not the code is told, and is never run', () => {
  const error = (text: string) => (readImport(text, []) as any).error;
  assert.match(error('  '), /الصق الكود/);
  assert.match(error('globalThis.hacked = 1'), /ليس كوداً صحيحاً/);
  assert.equal((globalThis as any).hacked, undefined);
  assert.match(error('[]'), /شكل الكود/);
  assert.match(error('null'), /شكل الكود/);
  assert.match(error('{"version":2,"questions":[{}]}'), /version/);
  assert.match(error('{"version":1,"questions":[{}],"x":1}'), /حقل غير/);
  assert.match(error('{"version":1,"questions":[]}'), /لا توجد أسئلة/);
  assert.match(error(' '.repeat(20_001)), /أطول/);
  assert.match(read(Array.from({ length: 51 }, (_, i) => ({ surah: 2, ayah: i + 2 }))).error, /51 سؤالاً، والحد 50/);
  assert.equal(read(Array.from({ length: 50 }, (_, i) => ({ surah: 2, ayah: i + 2 }))).drafts.length, 50);
  assert.equal((readImport('```json\n{"version":1,"questions":[{"surah":2,"ayah":3}]}\n```', []) as any).drafts.length, 1);
});

test('an answer of more than 12 words is not saved until the cut is moved', () => {
  const d = one(2, 255, { cut: 7 });
  assert.match(draftProblems(d, [], [d])[0], /التكملة 43 كلمة، والحد 12/);
  const words = d.text.split(/\s+/).length;
  assert.deepEqual(draftProblems({ ...d, cut: words - LONG_ANSWER }, [], []), []);
  assert.equal(draftProblems({ ...d, cut: words - LONG_ANSWER - 1 }, [], []).length, 1);
});

test('missing or equal options, and a taken start, stop the saving', () => {
  const d = one(2, 5, { cut: 4 });
  assert.deepEqual(draftProblems(d, [], [d]), []);
  assert.match(draftProblems({ ...d, wrong: ['أ', '', 'ب'] }, [], [])[0], /ينقصه خيار/);
  assert.match(draftProblems({ ...d, wrong: ['أ', ' أ ', 'ب'] }, [], [])[0], /متطابقان/);
  assert.match(draftProblems({ ...d, wrong: [partsOf(d).correctText, 'أ', 'ب'] }, [], [])[0], /متطابقان/);
  assert.match(draftProblems(d, [{ ...saved(31, 5), keyword: partsOf(d).keyword }], [])[0], /مستعملة.*سورة لقمان، الآية 5/);
  const [a, b] = [one(88, 1, { cut: 2 }), one(20, 9, { cut: 2 })];
  assert.notEqual(partsOf(a).keyword, partsOf(b).keyword);
  const [x, y] = [one(77, 15, { cut: 1 }), one(83, 10, { cut: 1 })];
  if (partsOf(x).keyword === partsOf(y).keyword) assert.match(draftProblems(x, [], [x, y])[0], /بدايته مثل/);
});

test('an option typed by hand that is right in another verse is noticed', () => {
  const d = one(85, 1, { cut: 2 });
  assert.deepEqual(alsoRight({ ...d, wrong: ['الْحُبُكِ', 'الشُّهُبِ', 'الرَّجْعِ'] }), ['الْحُبُكِ', 'الرَّجْعِ']);
});

test('the options are built, none is right elsewhere, and what is sent is accepted by the server', () => {
  for (const [surah, ayah] of [[2, 3], [2, 10], [17, 34], [85, 1]]) {
    const draft = read([{ surah, ayah }]).drafts[0];
    const d = { ...draft, wrong: wrongOptionsFor(draft, []) };
    for (const w of d.wrong.filter(Boolean)) assert.ok(!continuesInMushaf(partsOf(d).keyword, w));
    if (d.wrong.some((w: string) => !w)) continue;
    const sent = toSave(d);
    assert.equal(optionsProblem(sent.options, sent.correctText), null);
    assert.deepEqual([sent.surah_id, sent.verse_number, sent.options.length], [surah, ayah, 4]);
    const place = locateCompletion({ type: 'COMPLETION', surah: d.surah, ...sent });
    assert.deepEqual([place?.surahId, place?.verse], [surah, ayah]);
  }
});

test('the four options', () => {
  const o = (...texts: string[]) => texts.map((text, i) => ({ text, isCorrect: i === 0 }));
  assert.equal(optionsProblem(o('أ', 'ب', 'ج', 'د'), 'أ'), null);
  assert.equal(optionsProblem(['أ', 'ب', 'ج', 'د'], 'ج'), null);
  assert.equal(optionsProblem(o('يَفْعِل', 'يَفْعَل', 'ج', 'د'), 'يَفْعِل'), null, 'they may differ by the marks alone');
  for (const [options, right] of [[o('أ', 'ب', 'ج'), 'أ'], [o('أ', 'ب', 'ج', 'د', 'ه'), 'أ'], [o('أ', 'ب', 'ب ', 'د'), 'أ'], [o('أ', 'ب', ' ', 'د'), 'أ'], [o('أ', 'ب', 'ج', 'د'), 'ز'], [o('أ', 'ب', 'ج', 'د'), 'ب'], [o('أ', 'ب', 'ج', 'د'), ''], [null, 'أ']] as any[]) {
    assert.ok(optionsProblem(options, right), JSON.stringify(options));
  }
});

test('the ready text and the screen', () => {
  assert.match(IMPORT_PROMPT, /تزيد عن 20 كلمة/);
  assert.doesNotMatch(IMPORT_PROMPT, /سورة البقرة|من \d+ إلى|\d+ أسئلة/, 'the admin says which verses, above it');
  const shape = IMPORT_PROMPT.match(/^\{.*\}$/m)![0].replace('رقم السورة', '2').replace('رقم الآية', '3').replace('المستوى', 'hard');
  assert.deepEqual((readImport(shape, []) as any).drafts.map((d: Draft) => [d.id, d.level]), [['2:3', 'hard']]);
  const html = renderToStaticMarkup(React.createElement(CompletionImport, { challenges: [], token: 't', onSaved() {}, onClose() {} }));
  assert.match(html, /الصق الكود هنا/);
  for (const f of ['src/components/Admin/CompletionImport.tsx', 'src/services/completionDraft.ts', 'api/_lib/completionImport.ts']) {
    assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /\p{Extended_Pictographic}/u, f);
  }
});

describe('api/challenges.ts import', () => {
  let rows: any[] = []; let logs: any[] = []; let columns = true; let admin: any; let broken = '';
  class Query {
    f: [string, any][] = []; op = 'select'; row: any = null;
    select() { return this; } limit() { return this; }
    eq(k: string, v: any) { this.f.push([k, v]); return this; }
    insert(r: any) { this.op = 'insert'; this.row = r; return this; }
    run(): any {
      if (this.op === 'select') return { data: rows.filter((r) => this.f.every(([k, v]) => String(r[k]) === String(v))), error: null };
      if (broken && this.row.keyword.includes(broken)) return { data: null, error: { code: '08006', message: 'secret detail' } };
      if (!columns && 'surah_id' in this.row) return { data: null, error: { code: '42703', message: 'column "surah_id" does not exist' } };
      if (rows.some((r) => r.keyword === this.row.keyword)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "challenges_keyword_key"' } };
      const r = { id: rows.length + 1, ...this.row }; rows.push(r); return { data: r, error: null };
    }
    async single() { return this.run(); }
    async maybeSingle() { return { data: this.run().data[0] ?? null, error: null }; }
    then(done: any) { return Promise.resolve(this.run()).then(done); }
  }
  let handler: any;
  before(async () => {
    mock.module('../api/_lib/supabaseAdmin.js', { namedExports: { supabaseAdmin: { from: () => new Query() } } });
    mock.module('../api/_lib/adminAuth.js', { namedExports: { authenticateAdminRequest: async () => (admin ? { ok: true, admin } : { ok: false }) } });
    mock.module('../api/_lib/adminActivity.js', { namedExports: { logAdminActivity: async (_: any, e: any) => { logs.push(e); }, formatActorPhrase: () => 'المؤسس', challengeTypeArabic: () => 'تكملة الآية' } });
    handler = (await import('../api/challenges.ts')).default;
  });
  beforeEach(() => { rows = []; logs = []; columns = true; broken = ''; admin = { id: 1, role: 'FOUNDER' }; });
  const post = async (body: any) => {
    const out: any = {};
    const res: any = { status(c: number) { out.code = c; return res; }, json(b: any) { out.body = b; return res; } };
    await handler({ method: 'POST', query: {}, body }, res);
    return out;
  };
  const send = (...drafts: any[]) => post({ import: drafts });
  const q = (surah: number, ayah: number, more: any = {}) => ({ ...toSave(one(surah, ayah)), ...more });

  test('the good ones are saved, the refused come back with the reason, in the same order', async () => {
    const four = q(2, 6);
    const { code, body } = await send(
      q(2, 3), { ...four, options: four.options.slice(1) }, q(2, 7), q(2, 8, { verse_number: 999 }), q(2, 3), q(2, 9, { correctText: 'غيره' }), q(31, 5), q(2, 5), null, q(2, 10, { surah_id: null }),
    );
    assert.equal(code, 200);
    assert.deepEqual(body.results.map((r: any) => r.saved), [true, false, true, false, false, false, true, false, false, false]);
    for (const [i, reason] of [[1, /أربعة/], [3, /فيها 286 آية/], [4, /لهذه الآية سؤال/], [5, /ليس بين الخيارات/], [7, /سورة لقمان، الآية 5/]] as any[]) assert.match(body.results[i].reason, reason);
    assert.deepEqual(rows.map((r) => [r.surah_id, r.verse_number]), [[2, 3], [2, 7], [31, 5]]);
    assert.deepEqual([rows[0].surah, rows[0].juz, rows[0].category, rows[0].type, rows[0].verses], ['البقرة', 1, 'سورة البقرة - الجزء الأول', 'COMPLETION', []]);
    assert.equal(rows[0].options.filter((o: any) => o.isCorrect).length, 1);
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0].details.ids, [1, 2, 3]);
  });

  test('what the app sends beyond the question is not saved', async () => {
    await send(q(2, 3, { type: 'QUIZ', surah: 'الناس', juz: 30, id: 77, extra: 1, level: 'x' }));
    assert.deepEqual([rows[0].type, rows[0].surah, rows[0].juz, rows[0].id, 'extra' in rows[0], rows[0].level], ['COMPLETION', 'البقرة', 1, 1, false, 'medium']);
  });

  test('a saved verse, a taken start, a failure of one, and a database without the columns', async () => {
    await send(q(2, 3));
    assert.match((await send(q(2, 3))).body.results[0].reason, /سؤال محفوظ/);
    const start = q(2, 6);
    const no = (await send({ ...start, keyword: rows[0].keyword })).body.results[0];
    assert.deepEqual([no.saved, no.taken.surah], [false, 'البقرة']);
    broken = q(2, 7).keyword;
    const mixed = await send(q(2, 7), q(2, 8));
    assert.deepEqual(mixed.body.results.map((r: any) => r.saved), [false, true]);
    assert.doesNotMatch(JSON.stringify(mixed.body), /secret/);
    columns = false;
    assert.equal((await send(q(2, 9))).body.results[0].saved, true);
    assert.equal('surah_id' in rows.at(-1), false);
    assert.match((await send(q(2, 9))).body.results[0].reason, /سؤال محفوظ/);
  });

  test('50 at most, and only for who may add to this section', async () => {
    assert.equal((await post({ import: Array(51).fill(q(2, 3)) })).code, 400);
    assert.equal((await post({ import: [] })).code, 400);
    assert.equal((await post({ import: 'x' })).code, 400);
    const all = await send(...Array.from({ length: 50 }, (_, i) => q(26, i + 2)));
    assert.equal(all.body.results.length, 50);
    rows = [];
    admin = { id: 2, role: 'ADMIN', permissions: { questions: { add: false, edit: true, completion: true } } };
    assert.equal((await send(q(2, 3))).code, 403);
    // Of the founder alone, whatever the others may add
    for (const role of ['ADMIN', 'CO_FOUNDER']) {
      admin = { id: 2, role, permissions: null };
      assert.equal((await send(q(2, 3))).code, 403, role);
    }
    assert.equal(rows.length, 0);
    const dashboard = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    assert.match(dashboard, /\{isCurrentUserFounder && challengesRead && \(\s*<button\s+type="button"\s+onClick=\{\(\) => setImporting\(true\)\}/);
    assert.match(dashboard, /activeTab === 'COMPLETION' && isCurrentUserFounder && importing/);
    admin = null;
    assert.equal((await send(q(2, 3))).code, 401);
    assert.equal(rows.length, 0);
  });

  test('a single question is checked too', async () => {
    const good = { type: 'COMPLETION', surah: 'البقرة', ...q(2, 3) };
    assert.equal((await post({ ...good, options: good.options.slice(1) })).code, 400);
    assert.equal((await post(good)).code, 201);
    assert.equal((await post({ type: 'STANDARD', keyword: 'كلمة', verses: [{}] })).code, 201);
  });
});
