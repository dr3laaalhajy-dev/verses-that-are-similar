/**
 * "What is today?" and "is today's daily challenge done?" have one answer in the whole app: the
 * server's day (Makkah) and lastStreakDay. Bug of 2026-12-22: the banner said "do today's challenge"
 * while the challenge took itself as done (a flag of the device's own day), so it did not open.
 */
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  applyLocalDailyActivity, calculateStreakInfo, clearLocalStreak, dailySent, getTodayStreakDay,
  hasUnsentDaily, readLocalStreak, saveServerStreak, STREAK_DEADLINE_TEXT, timeToNextStreakDay,
} from '../src/utils/streakManager';
import { keepServerTime, needsServerTime, serverNow } from '../src/lib/serverClock';

const store = new Map<string, string>();
(globalThis as any).window ??= globalThis;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  },
});

const TZ = process.env.TZ;
const at = (iso: string) => mock.timers.setTime(Date.parse(iso));
const show = () => { const s = readLocalStreak(); return calculateStreakInfo(s.streak, s.lastStreakDay); };
const fromServer = (streak: number, lastStreakDay: string | null) => saveServerStreak({ streak, lastStreakDay });

beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-12-20T12:00:00Z') });
  clearLocalStreak();
  store.clear();
  keepServerTime(Date.now());
});
afterEach(() => {
  mock.timers.reset();
  if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ;
});

for (const [zone, name] of [['Africa/Cairo', 'UTC+2'], ['Asia/Riyadh', 'UTC+3'], ['America/New_York', 'UTC-5']]) {
  describe(`a device in ${name}`, () => {
    beforeEach(() => { process.env.TZ = zone; });

    test('the reported bug: solved around the local midnight, it is open again when the next day starts', () => {
      fromServer(5, '2027-12-21');
      // 01:30 in Makkah on the 22nd: 00:30 in Cairo, still the 21st in New York.
      at('2027-12-21T22:30:00Z');
      assert.equal(show().doneToday, false);
      applyLocalDailyActivity();
      assert.deepEqual([show().doneToday, show().status, show().streak], [true, 'active', 6]);
      at('2027-12-22T20:59:59Z');
      assert.deepEqual([show().doneToday, show().status], [true, 'active']);
      at('2027-12-22T21:00:00Z');
      assert.deepEqual([show().doneToday, show().status], [false, 'warning']);
    });

    test('the day changes at midnight in Makkah (21:00 UTC), not at the local midnight nor at midnight UTC', () => {
      fromServer(5, '2027-12-21');
      at('2027-12-21T20:59:59Z');
      assert.deepEqual([getTodayStreakDay(), show().doneToday, timeToNextStreakDay()], ['2027-12-21', true, '00:00:01']);
      at('2027-12-21T21:00:00Z');
      assert.deepEqual([getTodayStreakDay(), show().doneToday, timeToNextStreakDay()], ['2027-12-22', false, '24:00:00']);
      assert.equal(show().timeLeftFormatted, '24:00:00', 'the time to keep the streak is the same');
      at('2027-12-22T00:00:00Z');
      assert.deepEqual([getTodayStreakDay(), timeToNextStreakDay()], ['2027-12-22', '21:00:00']);
    });

    test('twice the same day: once; 12 hours later the same day: kept; a whole day missed: 0, then 1', () => {
      fromServer(5, '2027-12-20');
      at('2027-12-20T22:00:00Z');
      assert.equal(applyLocalDailyActivity().streak, 6);
      at('2027-12-21T10:00:00Z');
      assert.equal(show().streak, 6);
      assert.equal(applyLocalDailyActivity().streak, 6);
      at('2027-12-22T20:59:00Z');
      assert.equal(show().streak, 6, 'the 22nd is not over');
      at('2027-12-22T21:00:00Z');
      assert.deepEqual([show().streak, show().status], [0, 'zero']);
      assert.equal(applyLocalDailyActivity().streak, 1);
    });

    test('a day missed is over at midnight in Makkah in December 2026 too: 1 am is not the day before', () => {
      fromServer(5, '2026-12-22');
      at('2026-12-23T22:00:00Z');
      keepServerTime(Date.now());
      assert.deepEqual([show().status, show().streak, show().lostStreak, show().timeLeftFormatted], ['zero', 0, 5, '00:00:00']);
      assert.equal(applyLocalDailyActivity().streak, 1);
      assert.equal(show().doneToday, true);
    });
  });
}

describe('never two answers', () => {
  test('done today and "at risk" are never true together, at any hour', () => {
    fromServer(5, '2027-12-21');
    for (let h = 0; h < 96; h++) {
      at(new Date(Date.parse('2027-12-20T00:30:00Z') + h * 3_600_000).toISOString());
      const info = show();
      assert.equal(info.doneToday, info.status === 'active', new Date().toISOString());
    }
  });

  test('the old flag of the device is not read, and is removed', () => {
    fromServer(5, '2027-12-19');
    store.set('quran_daily_completed', '2027-12-20');
    assert.equal(show().doneToday, false);
    assert.equal(store.has('quran_daily_completed'), false);
  });

  test('a server without days (before the 08 SQL) never says "done"', () => {
    saveServerStreak({ streak: 5 });
    assert.deepEqual([show().status, show().doneToday], ['active', false]);
  });
});

describe('the server is the judge of the day', () => {
  test('a device clock ahead or behind changes nothing', () => {
    fromServer(5, '2027-12-19');
    const real = Date.parse('2027-12-20T12:00:00Z');
    for (const wrong of ['2027-12-23T12:00:00Z', '2027-12-10T12:00:00Z']) {
      at(wrong);
      keepServerTime(real);
      assert.deepEqual([serverNow(), getTodayStreakDay(), show().status], [real, '2027-12-20', 'warning']);
    }
  });

  test('a clock changed while the app is open is noticed, and the server is asked again', () => {
    assert.equal(needsServerTime(), false);
    at('2027-12-21T12:00:00Z');
    assert.equal(needsServerTime(), true);
    keepServerTime(Date.parse('2027-12-20T12:00:01Z'));
    assert.deepEqual([needsServerTime(), getTodayStreakDay()], [false, '2027-12-20']);
    keepServerTime(undefined);
    assert.equal(getTodayStreakDay(), '2027-12-20', 'an answer without a time changes nothing');
  });

  test('solved with the clock a day ahead, before the server time is known: the server day wins', () => {
    fromServer(5, '2027-12-19');
    at('2027-12-21T12:00:00Z');
    applyLocalDailyActivity();
    const answer = { streak: 6, lastStreakDay: '2027-12-20' };
    dailySent(answer);
    saveServerStreak(answer);
    assert.deepEqual(readLocalStreak(), { streak: 6, lastStreakDay: '2027-12-20' });
  });
});

describe('server answers and the challenge just done', () => {
  test('an answer read before the challenge does not undo it, also after the confirmation', () => {
    fromServer(5, '2027-12-19');
    applyLocalDailyActivity();
    assert.equal(fromServer(5, '2027-12-19'), null);
    assert.equal(show().doneToday, true);
    dailySent({ streak: 6, lastStreakDay: '2027-12-20' });
    assert.equal(hasUnsentDaily(), false);
    assert.equal(fromServer(5, '2027-12-19'), null);
    assert.equal(show().streak, 6);
  });

  test('no connection: kept to be sent again that day only; the next day the server decides', () => {
    fromServer(5, '2027-12-19');
    applyLocalDailyActivity();
    assert.equal(hasUnsentDaily(), true);
    at('2027-12-21T00:00:00Z');
    assert.equal(hasUnsentDaily(), false);
    fromServer(0, '2027-12-19');
    assert.deepEqual([show().doneToday, show().streak], [false, 0]);
  });

  test('refused by the server: its answer is shown', () => {
    fromServer(5, '2027-12-19');
    applyLocalDailyActivity();
    dailySent(null);
    fromServer(5, '2027-12-19');
    assert.deepEqual([show().doneToday, show().status], [false, 'warning']);
  });

  test('logout forgets it: another player on the same device starts from the server', () => {
    applyLocalDailyActivity();
    dailySent({ lastStreakDay: '2027-12-20' });
    clearLocalStreak();
    fromServer(3, '2027-12-19');
    assert.deepEqual([show().doneToday, show().streak], [false, 3]);
  });
});

describe('the screens', () => {
  test('the texts say Makkah time, not UTC', () => {
    assert.equal(STREAK_DEADLINE_TEXT, 'أكمل تحدي اليوم قبل منتصف الليل بتوقيت مكة');
    assert.match(read('src/pages/HomePage.tsx'), /ينتهي اليوم عند منتصف الليل بتوقيت مكة: متبقي/);
    for (const f of ['src/pages/HomePage.tsx', 'src/components/StreakModal.tsx', 'src/components/DailyDone.tsx']) assert.doesNotMatch(read(f), /UTC|العالمي/);
  });

  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const app = read('src/contexts/AppContext.tsx');

  test('one source: every screen takes "done" from the streak', () => {
    assert.match(app, /const dailyCompleted = Boolean\(streakInfo\?\.doneToday\);/);
    for (const f of readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(f) || f.endsWith('streakManager.ts')) continue;
      assert.doesNotMatch(read(`src/${f}`), /quran_daily_completed|setDailyCompleted|isDailyCompleted/, f);
    }
    assert.doesNotMatch(read('src/pages/ChallengesHubPage.tsx'), /completedChallengeIds|toISOString/,
      'a question solved on another day does not make today done');
  });

  test('the banner shows only when not done, and its button is stopped only when done', () => {
    assert.match(read('src/pages/HomePage.tsx'), /\{dailyCompleted \? \([\s\S]+?\) : streakInfo\?\.status === 'warning' \? \([\s\S]+?onClick=\{handleStartDaily\}/);
    assert.match(read('src/components/common/GlobalOverlays.tsx'), /onStartChallenge=\{[\s\S]+?app\.handleStartDaily\(\)/);
    assert.match(app, /const handleStartDaily = \(\) => \{\s*if \(dailyCompleted\) return;/);
  });

  test('the question of the day follows the same day', () => {
    assert.match(app, /Date\.parse\(dailyDay\) \/ 86400000/);
    assert.doesNotMatch(app, /daysSinceEpoch/);
  });
});
