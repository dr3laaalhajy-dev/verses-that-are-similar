/**
 * "Complete the verse" / Islamic multiple choice: which option is right (api/_lib/optionMatch.ts).
 *   - the option flagged isCorrect, else the exact answer, else (fallback) the single option equal
 *     to it after normalization; an option that only contains the answer is never right
 *   node --import tsx --experimental-test-module-mocks --test tests/option-match.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { correctOptionIndexes, isChosenOptionCorrect, normalizeOptionText, optionText } from '../api/_lib/optionMatch.ts';
import { superNormalizeArabic } from '../src/utils/challengeHelpers.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';

/** A question as a room stores it (getTargetedIslamicQuestions / generated): option objects flagged by text. */
export const asRoomQuestion = (options: string[], answer: string) => ({
  correctText: answer,
  options: options.map((text) => ({ text, isCorrect: text === answer })),
});
/** Every option of a question judged like the app (handleConfirmAnswer). */
export const judgeAll = (q: { options: any[]; correctText: string }) =>
  q.options.map((o) => isChosenOptionCorrect(q.options, o, q.correctText));

export const findIslamic = (cat: string, slug: string, level: 1 | 2 | 3, id: number) => {
  const topic = (islamicCategoriesData as any)[cat].topics.find((t: any) => t.slug === slug);
  const q = topic.levels[level].find((x: any) => x.id === id);
  assert.ok(q, `${cat}/${slug}/L${level}#${id}`);
  return q as { question: string; options: string[]; answer: string };
};

describe('the shared rule', () => {
  test('normalization is the app superNormalizeArabic', () => {
    for (const t of ['يَجوزُ', 'إنْ شاءَ اللهُ', 'الصَّلاة', 'آل عمران', ' a b ', '', 'حِقْبَة']) {
      assert.equal(normalizeOptionText(t), superNormalizeArabic(t));
    }
    assert.equal(optionText({ text: 'x' }), 'x');
    assert.equal(optionText('y'), 'y');
    assert.equal(optionText(null), '');
  });

  test('flagged options win; else the exact answer; else one normalized match', () => {
    assert.deepEqual(correctOptionIndexes([{ text: 'a', isCorrect: false }, { text: 'b', isCorrect: true }], 'a'), [1]);
    assert.deepEqual(correctOptionIndexes(['الصلاة', 'الزكاة'], 'الزكاة'), [1]);
    assert.deepEqual(correctOptionIndexes(['الصلاة', 'الزكاة'], 'الصَّلَاةَ'), [0]); // diacritics in the stored answer only
    assert.deepEqual(correctOptionIndexes(['يَفْعِل', 'يَفْعَل'], 'يفعل'), []); // two equal after normalization: none
    assert.deepEqual(correctOptionIndexes(['يَفْعِل', 'يَفْعَل'], 'يَفْعَل'), [1]); // exact answer decides
    assert.deepEqual(correctOptionIndexes(['أ', 'ب'], ''), []);
  });

  test('an option containing the answer is not right (in either direction)', () => {
    const q = asRoomQuestion(['يعلمون', 'لا يعلمون', 'يعلمون غفور'], 'يعلمون');
    assert.deepEqual(judgeAll(q), [true, false, false]);
    const s = { correctText: 'يعلمون', options: ['يعلمون', 'لا يعلمون', 'يعلمون غفور'] };
    assert.deepEqual(s.options.map((o) => isChosenOptionCorrect(s.options, o, s.correctText)), [true, false, false]);
  });

  test('the chosen text (not the same object) and questions without options', () => {
    const q = asRoomQuestion(['السر', 'الجهر'], 'السر');
    assert.equal(isChosenOptionCorrect(q.options, 'السر', 'السر'), true);
    assert.equal(isChosenOptionCorrect(q.options, 'الجهر', 'السر'), false);
    assert.equal(isChosenOptionCorrect(q.options, 'السر الجهر', 'السر'), false);
    assert.equal(isChosenOptionCorrect([], 'يَعْلَمُونَ', 'يعلمون'), true);
    assert.equal(isChosenOptionCorrect([], 'لا يعلمون', 'يعلمون'), false);
    assert.equal(isChosenOptionCorrect(q.options, null, 'السر'), false);
  });
});

describe('the five real examples that were counted right', () => {
  test('Islamic: "لا يجوز ..." / a longer option is wrong now', () => {
    for (const [cat, slug, lvl, id] of [['figh', 'tahara', 1, 14], ['akida', 'e-nawagid', 2, 14], ['figh', 'tahara', 2, 8]] as const) {
      const raw = findIslamic(cat, slug, lvl, id);
      const q = asRoomQuestion(raw.options, raw.answer);
      const result = judgeAll(q);
      assert.deepEqual(result, raw.options.map((o) => o === raw.answer), `${cat}/${slug}/L${lvl}#${id}`);
      const containing = raw.options.filter((o) => o !== raw.answer && o.includes(raw.answer));
      assert.ok(containing.length > 0, 'the example still has an option containing the answer');
    }
  });

  test('generated verse endings with " غفور" added are wrong now (Al-Fatiha 7, Al-Baqarah 2)', () => {
    for (const answer of ['عَلَيۡهِمۡ وَلَا ٱلضَّآلِّينَ', 'فِيهِۛ هُدٗى لِّلۡمُتَّقِينَ']) {
      const q = asRoomQuestion([answer, answer + ' غفور', 'عليم حكيم'], answer);
      assert.deepEqual(judgeAll(q), [true, false, false]);
    }
  });
});

describe('options that differ only by their diacritics (7 Arabic questions)', () => {
  const SEVEN: [string, 1 | 2 | 3, number][] = [
    ['al-srf', 1, 2], ['al-srf', 2, 8], ['al-imla', 1, 3], ['al-imla', 3, 2], ['al-imla', 3, 7], ['al-imla', 3, 14], ['al-imla', 3, 20],
  ];
  test('only the stored answer is right (room questions: flagged options)', () => {
    for (const [slug, lvl, id] of SEVEN) {
      const raw = findIslamic('arabia', slug, lvl, id);
      const twins = raw.options.filter((o) => o !== raw.answer && superNormalizeArabic(o) === superNormalizeArabic(raw.answer));
      assert.ok(twins.length > 0, `arabia/${slug}/L${lvl}#${id} has diacritic-only twins`);
      assert.deepEqual(judgeAll(asRoomQuestion(raw.options, raw.answer)), raw.options.map((o) => o === raw.answer), `arabia/${slug}/L${lvl}#${id}`);
    }
  });

  test('also with plain string options + correctText (the exact answer decides)', () => {
    for (const [slug, lvl, id] of SEVEN) {
      const raw = findIslamic('arabia', slug, lvl, id);
      assert.deepEqual(raw.options.map((o) => isChosenOptionCorrect(raw.options, o, raw.answer)), raw.options.map((o) => o === raw.answer));
      assert.equal(correctOptionIndexes(raw.options, raw.answer).length, 1);
    }
  });
});

describe('the app uses the shared rule', () => {
  const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
  test('handleConfirmAnswer: no "contains" rule, isChosenOptionCorrect decides', () => {
    const start = ctx.indexOf('const handleConfirmAnswer = () => {');
    const body = ctx.slice(start, ctx.indexOf('if (isCorrect) {', start));
    assert.match(body, /const isCorrect = isChosenOptionCorrect\(/);
    assert.doesNotMatch(body, /\.includes\(/);
    assert.doesNotMatch(ctx, /String\(rawSelected\)\.trim\(\)\.includes/);
  });

  test('generateOptions and the 50/50 use correctOptionIndexes', () => {
    const gen = ctx.slice(ctx.indexOf('const generateOptions = useCallback('), ctx.indexOf('setSkillsOptions(shuffled);'));
    assert.match(gen, /correctOptionIndexes\(presentOptions, correctValue\)/);
    assert.doesNotMatch(gen, /superNormalizeArabic/);
    assert.match(ctx, /const rightIdx = correctOptionIndexes\(currentOpts, rawCorrect\)/);
  });
});
