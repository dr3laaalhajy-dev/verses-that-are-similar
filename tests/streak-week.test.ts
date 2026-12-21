/** The daily "done" screen: the days of the week and the ring. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayPassed, streakLabel, streakWeek } from '../src/lib/streakWeek';

const done = (streak: number, last: string, today: string) => streakWeek(streak, last, today).map((d) => (d.done ? 1 : 0)).join('');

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

test('the ring fills as the next challenge comes', () => {
  assert.equal(dayPassed(''), 0);
  assert.equal(dayPassed('12:00:00'), 0.5);
  assert.equal(dayPassed('00:00:00'), 1);
  assert.equal(dayPassed('24:00:00'), 0);
});

test('the number of days in words', () => {
  assert.deepEqual([1, 2, 3, 10, 11].map(streakLabel), ['يوم واحد', 'يومان متتاليان', '3 أيام متتالية', '10 أيام متتالية', '11 يوماً متتالياً']);
});
