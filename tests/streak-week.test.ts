/** The daily "done" screen: the days of the week and the ring. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LeaderboardPage } from '../src/pages/LeaderboardPage';
import { getTodayStreakDay } from '../src/utils/streakManager';
import { calculateStreakInfo } from '../src/utils/streakManager';
import { dayPassed, daysLabel, flameState, playerFlame, streakLabel, streakWeek } from '../src/lib/streakWeek';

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
    return flameState(info.status, info.lostStreak);
  };
  assert.deepEqual(['22', '21', '20', '19', '18'].map((d) => at(5, `2026-12-${d}`)), ['lit', 'fading', 'broken', 'out', 'out']);
  assert.equal(at(0, null), 'out');
  assert.equal(at(0, '2026-12-20'), 'out', 'nothing left to restore');
});

test('the flame of each player of the leaderboard', () => {
  const at = (streak: number, day: any) => { const f = playerFlame(streak, day, '2026-12-22'); return [f.days, f.state]; };
  assert.deepEqual(at(7, '2026-12-22'), [7, 'lit']);
  assert.deepEqual(at(7, '2026-12-21'), [7, 'fading']);
  assert.deepEqual(at(7, '2026-12-20'), [0, 'out'], 'a list kept since yesterday');
  assert.deepEqual(at(0, null), [0, 'out']);
  assert.deepEqual([at(7, undefined), at(0, undefined)], [[7, 'fading'], [0, 'out']], 'an old list, without the day');

  const today = getTodayStreakDay();
  const player = (name: string, streak: number, lastStreakDay: string | null) => ({ name, streakCount: streak, lastStreakDay, totalPoints: 1, trophiesCount: 0 });
  const html = renderToStaticMarkup(React.createElement(LeaderboardPage as any, {
    syncLeaderboard() {}, isSyncing: false, totalUsersCount: 4, playerName: null, userLeaderboardRank: null, streak: 0, userAchievement: 'none', achievementStyles: {},
    leaderboard: [player('a', 5, today), player('b', 0, null), player('c', 0, '2020-01-01'), player('d', 3, today)],
  }));
  assert.deepEqual([...html.matchAll(/data-leader-flame="(\w+)"/g)].map((m) => m[1]), ['lit', 'out', 'out', 'lit']);
});

test('the streak button is on the home screen only, not over the leaderboard', () => {
  assert.match(readFileSync(new URL('../src/components/common/GlobalOverlays.tsx', import.meta.url), 'utf8'), /app\.view === 'home' && !app\.showScores && app\.streakInfo && \(\s*<StreakBadge/);
});
