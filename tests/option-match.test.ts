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
    // the 50/50 goes through deleteTwoTargets (src/lib/roomUi.ts), which uses correctOptionIndexes
    assert.match(ctx, /const toEliminate = deleteTwoTargets\(currentOpts, rawCorrect\)/);
    const roomUi = readFileSync(new URL('../src/lib/roomUi.ts', import.meta.url), 'utf8');
    assert.match(roomUi, /const right = correctOptionIndexes\(list, correctText \?\? ''\);/);
  });
});

// ---------------------------------------------------------------------------
// Generated "complete the verse" questions (src/services/challengeGenerator.ts)
// ---------------------------------------------------------------------------
import { generateCompletionChallenges, completionOptionKey } from '../src/services/challengeGenerator.ts';

/** Every verse the generator can pick (a juz filter opens the >= 6 words pool). */
const generateAll = () => [
  ...generateCompletionChallenges(100000, { juzs: Array.from({ length: 29 }, (_, i) => i + 1) }),
  ...generateCompletionChallenges(100000, { juzs: [30] }),
];
/** As the room stores it (AppContext: isCorrect = option === options[correctIndex]). */
const roomOf = (g: { options: string[]; correctIndex: number }) => asRoomQuestion(g.options, g.options[g.correctIndex]);

describe('generated questions: no wrong option equal to / containing the answer, no duplicates', () => {
  test('every verse, 3 runs (random endings): one right option, valid wrong options', () => {
    for (let run = 0; run < 3; run++) {
      const all = generateAll();
      assert.ok(all.length > 4000, `generated ${all.length}`);
      let short = 0;
      for (const g of all) {
        const answer = g.options[g.correctIndex];
        assert.ok(g.correctIndex >= 0 && answer, g.verseSource);
        const keys = g.options.map(completionOptionKey);
        assert.equal(new Set(keys).size, keys.length, `duplicate option: ${g.verseSource} ${JSON.stringify(g.options)}`);
        for (const [i, o] of g.options.entries()) {
          if (i === g.correctIndex) continue;
          assert.ok(o.trim(), `empty option: ${g.verseSource}`);
          assert.ok(!keys[i].includes(keys[g.correctIndex]), `wrong option contains the answer: ${g.verseSource} «${o}»`);
          assert.ok(!o.includes(answer), `wrong option contains the answer (raw): ${g.verseSource}`);
        }
        assert.deepEqual(judgeAll(roomOf(g)), g.options.map((_, i) => i === g.correctIndex), g.verseSource);
        if (g.options.length < 4) short++;
      }
      assert.ok(short / all.length < 0.01, `questions with fewer than 4 options: ${short}`);
    }
  });

  test('the 56 verses whose wrong option was the answer itself (e.g. Al-Baqarah 134, 141, 162)', () => {
    const baqarah = generateCompletionChallenges(100000, { surahs: ['البقرة'] });
    for (const n of [134, 141, 162]) {
      const g = baqarah.find((x) => x.verseSource.endsWith(`(آية ${n})`));
      assert.ok(g, `Al-Baqarah ${n}`);
      const answer = g!.options[g!.correctIndex];
      assert.equal(g!.options.filter((o) => o === answer).length, 1);
      assert.equal(g!.options.filter((o) => completionOptionKey(o) === completionOptionKey(answer)).length, 1);
    }
    // all of them: no option repeats the answer once marks and diacritics are removed
    const dup = generateAll().filter((g) => g.options.filter((o) => completionOptionKey(o) === completionOptionKey(g.options[g.correctIndex])).length > 1);
    assert.equal(dup.length, 0);
  });

  test('near-identical endings (stop mark / tanween form only) are not offered as wrong options', () => {
    const qalam = generateCompletionChallenges(100000, { surahs: ['القلم'] }).find((x) => x.verseSource.endsWith('(آية 7)'))!;
    assert.equal(new Set(qalam.options.map(completionOptionKey)).size, qalam.options.length);
    assert.equal(completionOptionKey('سَبِيلِهِۦ وَهُوَ'), completionOptionKey('سَبِيلِهِۦۖ وَهُوَ'));
    assert.equal(completionOptionKey('إِلَىٰ رَبِّهِۦ سَبِيلًا'), completionOptionKey('إِلَىٰ رَبِّهِۦ سَبِيلٗا'));
  });
});

// ---------------------------------------------------------------------------
// Every Islamic question of the app (room "Islamic questions" and the quiz banks)
// ---------------------------------------------------------------------------
import { quizQuestions } from '../src/data/quizQuestionsData.ts';

const allIslamic = () => {
  const out: { src: string; options: string[]; answer: string }[] = [];
  for (const cat of Object.values(islamicCategoriesData) as any[]) {
    for (const t of cat.topics) for (const lvl of [1, 2, 3]) for (const q of t.levels[lvl] || []) {
      out.push({ src: `${cat.id}/${t.slug}/L${lvl}#${q.id}`, options: q.options, answer: q.answer });
    }
  }
  for (const [i, q] of (quizQuestions as any[]).entries()) out.push({ src: `quizQuestionsData#${i}`, options: q.options, answer: q.answer });
  return out;
};

describe('every Islamic question: exactly the stored answer is right', () => {
  test('the empty option of arabia/al-insha/L1#12 is gone (two real options left)', () => {
    const q = findIslamic('arabia', 'al-insha', 1, 12);
    assert.equal(q.options.length, 2);
    assert.ok(q.options.every((o) => o.trim().length > 10));
    assert.equal(q.answer, q.options[0]);
    assert.match(q.options[1], /الخُطبَةِ/);
  });

  test('no empty option anywhere', () => {
    const empty = allIslamic().filter((q) => q.options.some((o) => typeof o !== 'string' || !o.trim()));
    assert.deepEqual(empty.map((q) => q.src), []);
  });

  test('room format (flagged options) and plain options + answer: one right option, the answer', () => {
    const all = allIslamic();
    assert.ok(all.length > 6000, `${all.length} questions`);
    const problems: string[] = [];
    for (const q of all) {
      const expected = q.options.map((o) => o === q.answer);
      if (expected.filter(Boolean).length !== 1) { problems.push(`${q.src}: the answer is ${expected.filter(Boolean).length} options`); continue; }
      const room = judgeAll(asRoomQuestion(q.options, q.answer));
      const plain = q.options.map((o) => isChosenOptionCorrect(q.options, o, q.answer));
      if (JSON.stringify(room) !== JSON.stringify(expected)) problems.push(`${q.src}: room ${JSON.stringify(room)}`);
      if (JSON.stringify(plain) !== JSON.stringify(expected)) problems.push(`${q.src}: plain ${JSON.stringify(plain)}`);
      if (correctOptionIndexes(q.options, q.answer).length !== 1) problems.push(`${q.src}: right options ${correctOptionIndexes(q.options, q.answer).length}`);
    }
    assert.deepEqual(problems, []);
  });

  test('before the fix 122 of these had a wrong option counted right (still present in the data)', () => {
    const oldRule = (o: string, a: string) => o === a || superNormalizeArabic(o) === superNormalizeArabic(a) || o.trim().includes(a.trim());
    const affected = allIslamic().filter((q) => q.options.some((o) => o !== q.answer && oldRule(o, q.answer)));
    assert.equal(affected.length, 122);
    for (const q of affected) assert.equal(judgeAll(asRoomQuestion(q.options, q.answer)).filter(Boolean).length, 1, q.src);
  });
});
