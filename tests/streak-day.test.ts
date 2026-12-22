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

describe('the change from UTC days to Makkah days', () => {
  const H = 3_600_000;
  const S = apiStreak;
  const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  type P = { streak: number; last: string };
  /** One solved challenge: with the old rule (UTC days) before the change, with the real code after it. */
  const solve = (p: P, ms: number, change: number): P => {
    const today = ms < change ? utcDay(ms) : S.streakDayOf(ms);
    const r = S.applyDailyActivity(p.streak, p.last, today, ms < change ? 0 : ms);
    return { streak: r.streak, last: r.lastStreakDay };
  };
  const D = utc('2026-12-22T00:00:00Z');

  test('done a few hours before: still done, nothing to win again, nothing lost', () => {
    const change = utc('2026-12-23T07:00:00Z'); // 10 am in Makkah
    const p = solve({ streak: 5, last: '2026-12-22' }, change - 3 * H, change);
    assert.deepEqual(p, { streak: 6, last: '2026-12-23' });
    assert.equal(S.streakStatus(p.streak, p.last, S.streakDayOf(change), change), 'active');
    assert.deepEqual(solve(p, change + H, change), p);
    assert.equal(solve(p, utc('2026-12-24T10:00:00Z'), change).streak, 7);
  });

  test('done between midnight in Makkah and midnight UTC: the same hour the next night keeps the streak', () => {
    const change = utc('2026-12-23T07:00:00Z');
    const p = solve({ streak: 5, last: '2026-12-21' }, utc('2026-12-22T22:00:00Z'), change);
    assert.deepEqual(p, { streak: 6, last: '2026-12-22' }, 'the 23rd in Makkah, kept as the 22nd');
    const next = utc('2026-12-23T22:00:00Z');
    const at = [p.streak, p.last, S.streakDayOf(next), next] as const;
    assert.equal(S.streakStatus(...at), 'at_risk');
    assert.equal(S.restorableStreak(...at), 0, 'nothing to pay for');
    assert.equal(S.msUntilStreakLost(p.streak, p.last, next), 2 * H, 'until the old end of the day');
    const q = solve(p, next, change);
    assert.deepEqual(q, { streak: 7, last: '2026-12-24' });
    assert.deepEqual(solve(q, next + H, change), q, 'once');
    // A whole day really missed: broken at the old end of the day.
    const late = utc('2026-12-24T00:00:00Z');
    assert.equal(S.effectiveStreak(p.streak, p.last, S.streakDayOf(late), late), 0);
  });

  test('any daily habit, any hour of the change (outside midnight to 3 am in Makkah): never lost, one per day', () => {
    for (let c = 0; c < 21; c++) for (let h = 0; h < 24; h += 0.5) {
      const change = D + c * H;
      let p: P = { streak: 5, last: '2026-12-18' };
      for (let day = -3; day <= 5; day++) p = solve(p, D + (day * 24 + h) * H, change);
      assert.equal(p.streak, 14, `change ${c}h, habit ${h}h`);
    }
  });

  test('the change itself never opens the same day again (outside midnight to 3 am in Makkah)', () => {
    for (let c = 0; c < 21; c += 0.5) for (let h = 0; h < c; h += 0.5) {
      const change = D + c * H;
      const p = solve({ streak: 5, last: '2026-12-21' }, D + h * H, change);
      assert.deepEqual(solve(p, change, change), p, `change ${c}h, solved ${h}h`);
    }
  });

  test('later the old end of the day is over', () => {
    const now = utc('2027-01-10T22:00:00Z');
    assert.equal(S.effectiveStreak(5, '2027-01-09', S.streakDayOf(now), now), 0);
  });
});
