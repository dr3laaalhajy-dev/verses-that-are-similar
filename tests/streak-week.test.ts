/** The daily "done" screen: the days of the week and the ring. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateStreakInfo } from '../src/utils/streakManager';
import { restoreDaysLeft } from '../api/_lib/streakDay';
import { dayPassed, daysLabel, flameState, streakLabel, streakWeek } from '../src/lib/streakWeek';

const done = (streak: number, last: string, today: string, restored?: [string, string]) => streakWeek(streak, last, today, restored).map((d) => (d.state === 'done' ? 1 : d.state === 'missed' ? 'x' : d.state === 'restored' ? 'r' : 0)).join('');

test('the days of the streak, Saturday to Friday', () => {
  // 2026-12-22 is a Tuesday.
  assert.equal(done(3, '2026-12-22', '2026-12-22'), '0111000');
  assert.equal(done(1, '2026-12-22', '2026-12-22'), '0001000');
  assert.equal(done(40, '2026-12-22', '2026-12-22'), '1111000', 'never a day that has not come');
  assert.equal(done(2, '2026-12-21', '2026-12-22'), '0110000', 'today not counted yet');
  assert.equal(done(0, '', '2026-12-22'), '0000000');
  assert.equal(done(2, '', '2026-12-22'), '0011000', 'last day unknown');
  assert.equal(done(5, '2026-12-19', '2026-12-19'), '1000000', 'a new week starts on Saturday');
  assert.equal(done(7, '2026-12-25', '2026-12-25'), '1111111');
  assert.deepEqual(streakWeek(1, '', '2026-12-22').filter((d) => d.today).map((d) => d.name), ['ثلاثاء']);
});

test('missed and restored days', () => {
  assert.equal(done(2, '2026-12-20', '2026-12-22'), '11x0000', 'yesterday missed');
  assert.equal(done(0, '2026-12-19', '2026-12-22'), '1xx0000', 'broken for longer: the last day is still known');
  assert.equal(done(2, '2026-12-21', '2026-12-22', ['2026-12-21', '2026-12-21']), '11r0000', 'restored, not counted');
  assert.equal(done(3, '2026-12-22', '2026-12-22', ['2026-12-21', '2026-12-21']), '11r1000', 'and then the challenge of the day');
  assert.equal(done(1, '2026-12-21', '2026-12-22', ['2026-12-20', '2026-12-21']), '1rr0000', 'two days');
  assert.equal(done(1, '2026-12-22', '2026-12-22', ['2026-12-10', '2026-12-10']), '0001000', 'an old restored day changes nothing');
});

test('the ring fills as the next challenge comes', () => {
  assert.equal(dayPassed(''), 0);
  assert.equal(dayPassed('12:00:00'), 0.5);
  assert.equal(dayPassed('00:00:00'), 1);
  assert.equal(dayPassed('24:00:00'), 0);
});

test('the number of days in words', () => {
  assert.deepEqual([1, 2, 3, 10, 11].map(streakLabel), ['يوم واحد', 'يومان متتاليان', '3 أيام متتالية', '10 أيام متتالية', '11 يوماً متتالياً']);
  assert.deepEqual([1, 2, 3, 10, 11, 128].map(daysLabel), ['يوم واحد', 'يومان', '3 أيام', '10 أيام', '11 يوماً', '128 يوماً']);
});

test('the flame of the home button, day after day without a challenge', () => {
  const at = (streak: number, last: string | null) => {
    const info = calculateStreakInfo(streak, last, Date.parse('2026-12-22T10:00:00Z'));
    return flameState(info.status, info.lostStreak, restoreDaysLeft(info.lastPlayedDate, '2026-12-22'));
  };
  assert.deepEqual(['22', '21', '20', '19', '18'].map((d) => at(5, `2026-12-${d}`)), ['lit', 'fading', 'broken', 'lastChance', 'out']);
  assert.equal(at(0, null), 'out');
  assert.equal(at(0, '2026-12-20'), 'out', 'nothing left to restore');
});
