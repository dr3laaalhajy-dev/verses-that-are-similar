/**
 * Server-owned daily streak: the shared rules (api/_lib/streakDay.ts, re-exported by
 * src/utils/streakDay.ts). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/streak-day.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as apiStreak from '../api/_lib/streakDay.ts';
import * as appStreak from '../src/utils/streakDay.ts';

const utc = (iso: string) => Date.parse(iso);

for (const [label, S] of [['api', apiStreak], ['app (src re-export)', appStreak]] as const) {
  describe(`streak rules — ${label}`, () => {
    test('1) a new day after yesterday: +1', () => {
      assert.deepEqual(S.applyDailyActivity(4, '2026-12-08', '2026-12-09'), { streak: 5, lastStreakDay: '2026-12-09', changed: true });
    });

    test('2) the same day twice: no increase (and no decrease)', () => {
      const first = S.applyDailyActivity(4, '2026-12-08', '2026-12-09');
      const second = S.applyDailyActivity(first.streak, first.lastStreakDay, '2026-12-09');
      assert.deepEqual(second, { streak: 5, lastStreakDay: '2026-12-09', changed: false });
    });

    test('3) a whole day missed: shown as 0, the next activity makes it 1', () => {
      assert.equal(S.effectiveStreak(7, '2026-12-07', '2026-12-09'), 0);
      assert.deepEqual(S.applyDailyActivity(7, '2026-12-07', '2026-12-09'), { streak: 1, lastStreakDay: '2026-12-09', changed: true });
    });

    test('4) after a break: 1, then +1 the next day', () => {
      const a = S.applyDailyActivity(12, '2026-11-01', '2026-12-09');
      assert.equal(a.streak, 1);
      const b = S.applyDailyActivity(a.streak, a.lastStreakDay, '2026-12-10');
      assert.deepEqual(b, { streak: 2, lastStreakDay: '2026-12-10', changed: true });
    });

    test('5) reading: broken = 0; done yesterday = kept (at risk); done today = active', () => {
      assert.equal(S.effectiveStreak(3, '2026-12-01', '2026-12-09'), 0);
      assert.equal(S.streakStatus(3, '2026-12-01', '2026-12-09'), 'zero');
      assert.equal(S.effectiveStreak(3, '2026-12-08', '2026-12-09'), 3);
      assert.equal(S.streakStatus(3, '2026-12-08', '2026-12-09'), 'at_risk');
      assert.equal(S.effectiveStreak(3, '2026-12-09', '2026-12-09'), 3);
      assert.equal(S.streakStatus(3, '2026-12-09', '2026-12-09'), 'active');
    });

    test('6) an old row without a last day: 0 when read, 1 at the first activity', () => {
      for (const last of [null, undefined, '', 'not-a-date', '2026-02-30']) {
        assert.equal(S.effectiveStreak(3, last, '2026-12-09'), 0);
        assert.deepEqual(S.applyDailyActivity(3, last, '2026-12-09'), { streak: 1, lastStreakDay: '2026-12-09', changed: true });
      }
    });

    test('7) day limits in UTC: 23:59 UTC and 00:00 UTC are two different days', () => {
      assert.equal(S.STREAK_UTC_OFFSET_HOURS, 0);
      assert.equal(S.streakDayOf(utc('2026-12-08T23:59:59Z')), '2026-12-08');
      assert.equal(S.streakDayOf(utc('2026-12-09T00:00:00Z')), '2026-12-09');
      // 21:00 UTC is still the same day (no +3 any more).
      assert.equal(S.streakDayOf(utc('2026-12-08T21:00:00Z')), '2026-12-08');
      // 23:59 then 00:00 UTC: a new day, so +1.
      const d1 = S.streakDayOf(utc('2026-12-08T23:59:00Z'));
      const d2 = S.streakDayOf(utc('2026-12-09T00:00:00Z'));
      assert.equal(S.applyDailyActivity(1, d1, d2).streak, 2);
      // twice before midnight UTC: the same day, no second +1.
      const d3 = S.streakDayOf(utc('2026-12-08T21:30:00Z'));
      assert.equal(S.applyDailyActivity(2, d1, d3).changed, false);
    });

    test('8) end of month / year / 29 February', () => {
      assert.equal(S.applyDailyActivity(5, '2026-11-30', '2026-12-01').streak, 6);
      assert.equal(S.applyDailyActivity(5, '2026-12-31', '2027-01-01').streak, 6);
      assert.equal(S.applyDailyActivity(5, '2028-02-28', '2028-02-29').streak, 6);
      assert.equal(S.applyDailyActivity(5, '2028-02-29', '2028-03-01').streak, 6);
      assert.equal(S.applyDailyActivity(5, '2027-02-28', '2027-03-01').streak, 6); // no 29th in 2027
      assert.equal(S.effectiveStreak(5, '2028-02-28', '2028-03-01'), 0); // 29th missed
    });

    test('a clock ahead (last day after today) is treated as today', () => {
      assert.equal(S.effectiveStreak(4, '2026-12-10', '2026-12-09'), 4);
      assert.equal(S.applyDailyActivity(4, '2026-12-10', '2026-12-09').changed, false);
    });

    test('time left: end of tomorrow when done today, end of today when done yesterday, 0 when broken', () => {
      const now = utc('2026-12-09T09:00:00Z'); // day 2026-12-09 (UTC)
      // done today -> lost at 2026-12-11 00:00 UTC
      assert.equal(S.msUntilStreakLost(2, '2026-12-09', now), utc('2026-12-11T00:00:00Z') - now);
      // done yesterday -> lost at 2026-12-10 00:00 UTC
      assert.equal(S.msUntilStreakLost(2, '2026-12-08', now), utc('2026-12-10T00:00:00Z') - now);
      assert.equal(S.msUntilStreakLost(2, '2026-12-01', now), 0);
    });

    test('best streak for the 30-day badge never goes down', () => {
      assert.equal(S.bestStreakOf(31, 1), 31);
      assert.equal(S.bestStreakOf(null, 12), 12);
      assert.equal(S.bestStreakOf(undefined, undefined), 0);
    });
  });
}

test('the app and the API use the very same functions', () => {
  assert.equal(appStreak.applyDailyActivity, apiStreak.applyDailyActivity);
  assert.equal(appStreak.effectiveStreak, apiStreak.effectiveStreak);
});
