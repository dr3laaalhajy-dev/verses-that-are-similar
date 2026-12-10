/**
 * The 50/50 power-up ("حذف إجابتين", src/lib/roomUi.ts deleteTwoTargets, AppContext handleExecuteDeleteTwo):
 * 4 options or more -> 2 wrong ones go; 3 -> 1 (two stay); 2 or fewer -> refused, nothing deducted.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ui-delete-two.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canDeleteOptions, deleteTwoOptions, deleteTwoTargets } from '../src/lib/roomUi.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';

const flagged = (texts: string[], answer: string) => texts.map((text) => ({ text, isCorrect: text === answer }));
/** Every shuffle order: a few fixed "random" sequences. */
const RANDOMS = [() => 0, () => 0.99, () => 0.5, (() => { let i = 0; return () => [0.1, 0.9, 0.3, 0.7][i++ % 4]; })()];

describe('deleteTwoTargets', () => {
  test('4 options: 2 wrong ones removed, the right one stays, 2 left', () => {
    const opts = flagged(['أ', 'ب', 'ج', 'د'], 'ج');
    for (const r of RANDOMS) {
      const out = deleteTwoTargets(opts, 'ج', r)!;
      assert.equal(out.length, 2);
      assert.ok(!out.includes(2), 'the right option is never removed');
      assert.equal(new Set(out).size, 2);
    }
  });

  test('5 options: still 2 removed', () => {
    assert.equal(deleteTwoTargets(['أ', 'ب', 'ج', 'د', 'ه'], 'أ')!.length, 2);
  });

  test('3 options: only 1 wrong option removed, the right one and one wrong stay', () => {
    const opts = flagged(['الوحي', 'الإلهام', 'الفيض'], 'الوحي');
    for (const r of RANDOMS) {
      const out = deleteTwoTargets(opts, 'الوحي', r)!;
      assert.equal(out.length, 1);
      assert.ok(!out.includes(0));
      assert.equal(opts.length - out.length, 2);
    }
    // plain string options + correctText (the exact answer decides)
    assert.deepEqual(deleteTwoTargets(['سبعة', 'عشرة', 'تسعة'], 'تسعة', () => 0)!.length, 1);
  });

  test('2, 1 or 0 options: refused (null)', () => {
    assert.equal(deleteTwoTargets(flagged(['أ', 'ب'], 'أ'), 'أ'), null);
    assert.equal(deleteTwoTargets(['أ'], 'أ'), null);
    assert.equal(deleteTwoTargets([], 'أ'), null);
    assert.equal(deleteTwoTargets(undefined as any, 'أ'), null);
  });

  test('every Islamic question (3 options): two options stay, the answer among them; the 2-option one is refused', () => {
    let three = 0, two = 0;
    for (const c of Object.values<any>(islamicCategoriesData)) for (const t of c.topics || []) for (const lvl of [1, 2, 3]) for (const q of (t.levels?.[lvl] || [])) {
      const opts = flagged(q.options, q.answer);
      const out = deleteTwoTargets(opts, q.answer);
      if (opts.length === 3) {
        three++;
        assert.equal(out?.length, 1, `${t.slug}#${q.id}`);
        const left = opts.filter((_, i) => !out!.includes(i));
        assert.equal(left.length, 2);
        assert.ok(left.some((o) => o.text === q.answer));
      } else if (opts.length === 2) {
        two++;
        assert.equal(out, null);
      }
    }
    assert.ok(three > 5000, `${three} questions with 3 options`);
    assert.equal(two, 1);
  });
});

describe('which options the button looks at', () => {
  test('same choice as handleExecuteDeleteTwo: skillsOptions, else the question options', () => {
    assert.deepEqual(deleteTwoOptions(['a', 'b', 'c'], ['x']), ['a', 'b', 'c']);
    assert.deepEqual(deleteTwoOptions(undefined, ['x', 'y', 'z']), ['x', 'y', 'z']);
    assert.deepEqual(deleteTwoOptions(null, null), []);
    assert.equal(canDeleteOptions(['a', 'b', 'c'], null), true);
    assert.equal(canDeleteOptions(['a', 'b'], ['x', 'y', 'z', 'w']), false);
    assert.equal(canDeleteOptions(undefined, ['x', 'y', 'z', 'w']), true);
  });
});

describe('app wiring', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const ctx = read('../src/contexts/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const handleExecuteDeleteTwo = () => {'), ctx.indexOf('// Reset Speed timer on each match'));

  test('handleExecuteDeleteTwo: refused before anything is deducted; the message says how many went', () => {
    const refuse = fn.indexOf('if (!toEliminate) {');
    assert.ok(refuse > 0);
    assert.ok(refuse < fn.indexOf('setPowerups('), 'the refusal comes before the deduction');
    assert.match(fn, /const toEliminate = deleteTwoTargets\(currentOpts, rawCorrect\);/);
    assert.match(fn, /toEliminate\.length >= 2 \? 'تم حذف إجابتين خاطئتين! ✂️' : 'تم حذف إجابة خاطئة! ✂️'/);
    assert.doesNotMatch(fn, /slice\(0, 2\)/);
  });

  test('the price is unchanged (50 points)', () => {
    assert.match(ctx, /const cost = type === 'freeze' \? 30 : 50;/);
  });

  test('the three buttons are disabled when the question cannot lose options', () => {
    const game = read('../src/pages/ChallengeGamePage.tsx');
    const speed = read('../src/pages/SpeedChallengePage.tsx');
    const near = (src: string) => [...src.matchAll(/onClick=\{handleExecuteDeleteTwo\}[\s\S]{0,400}?disabled=\{[\s\S]*?\}\n/g)].map((m) => m[0]);
    const buttons = [...near(game), ...near(speed)];
    assert.equal(buttons.length, 3);
    for (const b of buttons) assert.match(b, /!canDeleteOptions\(skillsOptions, currentChallenge\?\.options\)/);
  });
});
