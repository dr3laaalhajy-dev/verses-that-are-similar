/**
 * Islamic history holds the old eras only: no contemporary politics (the owner's choice).
 *   node --import tsx --experimental-test-module-mocks --test tests/history-questions.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';
import { getQuestionsPoolForCategory } from '../src/utils/dailyChestChallenge.ts';
import { getRandomIslamicRoomQuestions } from '../src/utils/islamicChallengeHelper.ts';

const plain = (s: string) => s.replace(/[\u064b-\u0652\u0670]/g, '');
const POLITICS = /الرئيس (المصري|مبارك|الروسي|اليمني|الفلسطيني)|السادات|صدام|داعش|القاعدة\b|الولايات المتحدة|جامعة الدول|الدبلوماسية|إسرائيل/;

test('six eras, topicsCount agrees; 20 questions in each level, 14 in the Ottoman era', () => {
  const { topics, topicsCount } = islamicCategoriesData.history;
  assert.deepEqual([topics.length, topicsCount], [6, 6]);
  assert.ok(!topics.some((t) => t.slug === 'moasir'));
  for (const t of topics) for (const lvl of [1, 2, 3] as const) assert.equal(t.levels[lvl].length, t.slug === 'osmany' ? 14 : 20, t.name);
});

test('no contemporary politics in the daily gift or in rooms', () => {
  const daily = getQuestionsPoolForCategory('history').map((q) => q.question);
  const room = getRandomIslamicRoomQuestions(['history'], [1, 2, 3], ['all'], 1000).map((q) => q.text);
  assert.ok(daily.length > 300 && room.length > 300);
  assert.deepEqual([...daily, ...room].filter((q) => POLITICS.test(plain(q))), []);
});

test('Ottoman era: no Muhammad Ali, French campaign or colonial occupation; the wars stay', () => {
  const levels = islamicCategoriesData.history.topics.find((t) => t.slug === 'osmany')!.levels;
  const all = Object.values(levels).flat().map((q) => plain(`${q.question} ${q.answer}`));
  assert.deepEqual(all.filter((q) => /محمد علي|الحملة الفرنسية|بونابرت|البريطاني|باحتلال الجزائر/.test(q)), []);
  for (const kept of ['ليبانتو', 'البرتغالي', 'سنوات المصيبة']) assert.ok(all.some((q) => q.includes(kept)), kept);
});
