/**
 * Screen texts that must say what the code does (fix-screen-texts).
 *   node --import tsx --experimental-test-module-mocks --test tests/screen-texts.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getSpeedQuestionDuration } from '../src/utils/challengeHelpers.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('screen texts match the code', () => {
  test('speed card: the real time per question, from the game rule', () => {
    const hub = read('src/pages/ChallengesHubPage.tsx');
    assert.ok(!hub.includes('30 ثانية'));
    assert.match(hub, /\{SPEED_MIN_SECONDS\}–\{SPEED_MAX_SECONDS\} ثانية للسؤال/);
    assert.match(hub, /const SPEED_MIN_SECONDS = getSpeedQuestionDuration\(\{ level: 'easy' \}\);/);
    assert.match(hub, /const SPEED_MAX_SECONDS = getSpeedQuestionDuration\(\{ level: 'hard' \}\);/);
    assert.equal(getSpeedQuestionDuration({ level: 'easy' }), 10);
    assert.equal(getSpeedQuestionDuration({ level: 'medium' }), 15);
    assert.equal(getSpeedQuestionDuration({ level: 'hard' }), 20);
  });

  test('speed bonus and "waiting for the others" only show inside a group room', () => {
    for (const page of ['src/pages/SpeedChallengePage.tsx', 'src/pages/ChallengeGamePage.tsx']) {
      const src = read(page);
      for (const text of ['أول إجابة صحيحة تنال بونص سرعة', 'بانتظار باقي المتسابقين']) {
        const hits = [...src.matchAll(new RegExp(text, 'g'))].map((m) => m.index!);
        assert.ok(hits.length > 0, `${page}: ${text}`);
        for (const at of hits) {
          // inside a `{room && room.transitionMode ...}` block that starts just above it
          const block = src.lastIndexOf('{room && room.transitionMode', at);
          assert.ok(block > 0 && at - block < 1600, `${page}: "${text}" outside a room block`);
        }
      }
    }
  });

  test('leaderboard: flames are days of solving the daily challenge, not logins', () => {
    const board = read('src/pages/LeaderboardPage.tsx');
    assert.ok(!board.includes('أيام الدخول'));
    assert.ok(board.includes('أيام حل التحدي اليومي المتتالية'));
  });

  test('library card names the book that opens', () => {
    const hub = read('src/pages/LibraryHubPage.tsx');
    const reader = read('src/components/BookReader.tsx');
    assert.ok(!hub.includes('اللؤلؤ والمرجان'));
    for (const part of ['كتاب آيات متشابهات الألفاظ', 'عبد المحسن بن حمد العباد البدر']) {
      assert.ok(hub.includes(part) && reader.includes(part), part);
    }
  });
});
