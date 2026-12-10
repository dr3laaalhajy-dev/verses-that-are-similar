/**
 * A whole category mixed with another category's chosen topics: its count is split over its topics
 * (IslamicInfoSettingsForm -> splitQuestionCount). The sum must be exactly the count asked for.
 *   node --import tsx --experimental-test-module-mocks --test tests/islamic-topic-split.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTargetedIslamicQuestions, splitQuestionCount } from '../src/utils/islamicChallengeHelper.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

test('the split always adds up to the count, never below 0, parts differ by at most 1', () => {
  for (const total of [0, 1, 3, 5, 10, 39, 40, 41, 100]) {
    for (const parts of [1, 2, 7, 13, 17, 40]) {
      const split = splitQuestionCount(total, parts);
      assert.equal(split.length, parts);
      assert.equal(sum(split), total, `${total} over ${parts}`);
      assert.ok(split.every((c) => c >= 0 && Number.isInteger(c)));
      assert.ok(Math.max(...split) - Math.min(...split) <= 1);
    }
  }
  assert.deepEqual(splitQuestionCount(10, 4), [3, 3, 2, 2]);
  assert.deepEqual(splitQuestionCount(5, 0), []);
});

test('tafseer (40 topics) with 10 questions gives a room of 10, not ~39', () => {
  const topics = islamicCategoriesData.tafseer.topics.map((t) => t.name);
  assert.equal(topics.length, 40);
  const split = splitQuestionCount(10, topics.length);
  const allocations: Record<string, number> = {};
  topics.forEach((t, i) => { allocations[t] = split[i]; });
  // the old formula: first topic = 10 - 1*39 = -29, the 39 others 1 each
  assert.equal(sum(topics.map((_, i) => (i === 0 ? 10 - 1 * 39 : 1)).filter((c) => c > 0)), 39);
  const qs = getTargetedIslamicQuestions(allocations, [1, 2, 3], ['tafseer']);
  assert.equal(qs.length, 10);
});

test('the settings form uses the split for a whole category', () => {
  const src = readFileSync('src/components/challenge/IslamicInfoSettingsForm.tsx', 'utf8');
  assert.ok(src.includes('splitQuestionCount(catCount, catTopics.length)'));
  assert.ok(!src.includes('catCount - perTopic * (catTopics.length - 1)'));
});
