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

    test('7) day limits in Makkah: 23:59 and 00:00 (21:00 UTC) are two different days', () => {
      assert.equal(S.STREAK_UTC_OFFSET_HOURS, 3);
      assert.equal(S.streakDayOf(utc('2026-12-08T20:59:59Z')), '2026-12-08');
      assert.equal(S.streakDayOf(utc('2026-12-08T21:00:00Z')), '2026-12-09');
      assert.equal(S.streakDayOf(utc('2026-12-09T00:00:00Z')), '2026-12-09', 'midnight UTC changes nothing');
      assert.equal(S.streakDayOf(utc('2026-07-08T21:00:00Z')), '2026-07-09', 'no summer time');
      assert.equal(S.streakDayStart('2026-12-09'), utc('2026-12-08T21:00:00Z'));
      const d1 = S.streakDayOf(utc('2026-12-08T20:59:00Z'));
      const d2 = S.streakDayOf(utc('2026-12-08T21:00:00Z'));
      assert.equal(S.applyDailyActivity(1, d1, d2).streak, 2);
      // before and after midnight UTC: the same day in Makkah, no second +1.
      const d3 = S.streakDayOf(utc('2026-12-09T00:30:00Z'));
      assert.equal(S.applyDailyActivity(2, d2, d3).changed, false);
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
      const now = utc('2026-12-09T09:00:00Z'); // day 2026-12-09 (Makkah)
      // done today -> lost at 2026-12-11 00:00 in Makkah
      assert.equal(S.msUntilStreakLost(2, '2026-12-09', now), utc('2026-12-10T21:00:00Z') - now);
      // done yesterday -> lost at 2026-12-10 00:00 in Makkah
      assert.equal(S.msUntilStreakLost(2, '2026-12-08', now), utc('2026-12-09T21:00:00Z') - now);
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

test('the day ends at midnight in Makkah for everyone: no grace until midnight UTC (3 am in Makkah)', () => {
  const S = apiStreak;
  for (const [last, now] of [['2026-12-22', '2026-12-23T21:00:00Z'], ['2026-12-22', '2026-12-23T23:59:59Z'], ['2026-12-31', '2027-01-01T22:00:00Z']]) {
    const ms = utc(now);
    const today = S.streakDayOf(ms);
    assert.equal(S.effectiveStreak(6, last, today), 0, now);
    assert.equal(S.streakStatus(6, last, today), 'zero', now);
    assert.equal(S.restorableStreak(6, last, today), 6, 'can be restored that day');
    assert.equal(S.msUntilStreakLost(6, last, ms), 0, now);
    assert.equal(S.applyDailyActivity(6, last, today).streak, 1, now);
  }
  // The second before midnight in Makkah: still there.
  const before = utc('2026-12-23T20:59:59Z');
  assert.equal(S.effectiveStreak(6, '2026-12-22', S.streakDayOf(before)), 6);
  assert.equal(S.msUntilStreakLost(6, '2026-12-22', before), 1000);
});
