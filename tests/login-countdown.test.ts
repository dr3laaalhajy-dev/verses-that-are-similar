/**
 * Countdown on the login form after a 429 (src/lib/loginCountdown.ts, WelcomeGate, AppContext).
 *   node --import tsx --experimental-test-module-mocks --test tests/login-countdown.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loginRetryUntil, secondsLeft, formatCountdown, loginLockedText } from '../src/lib/loginCountdown.ts';

const T = Date.parse('2026-12-11T12:00:00Z');
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GATE = read('src/components/auth/WelcomeGate.tsx');
const APP = read('src/contexts/AppContext.tsx');
const LIB = read('src/lib/loginCountdown.ts');

describe('login countdown: from the 429 answer', () => {
  test('the end is the time of the answer plus retryAfterSeconds', () => {
    assert.equal(loginRetryUntil(429, { retryAfterSeconds: 581 }, T), T + 581_000);
    assert.equal(loginRetryUntil(429, { retryAfterSeconds: 0.2 }, T), T + 1000);
  });
  test('no countdown for other answers or without a usable retryAfterSeconds', () => {
    assert.equal(loginRetryUntil(401, { retryAfterSeconds: 60 }, T), null);
    for (const data of [{}, null, { retryAfterSeconds: 0 }, { retryAfterSeconds: -5 }, { retryAfterSeconds: 'x' }]) {
      assert.equal(loginRetryUntil(429, data, T), null, JSON.stringify(data));
    }
  });
});

describe('login countdown: the text', () => {
  test('mm:ss', () => {
    assert.equal(formatCountdown(581), '09:41');
    assert.equal(formatCountdown(600), '10:00');
    assert.equal(formatCountdown(59), '00:59');
    assert.equal(formatCountdown(0), '00:00');
  });
  test('the message', () => {
    assert.equal(loginLockedText(581), 'محاولات كثيرة. يمكنك المحاولة بعد 09:41');
  });
});

describe('login countdown: locked, then free again (real clock)', () => {
  test('the button is disabled while seconds are left and free when the time is up', () => {
    const until = loginRetryUntil(429, { retryAfterSeconds: 600 }, T)!;
    // What WelcomeGate does: isLoginLocked = secondsLeft(...) > 0, the text from the same seconds.
    const state = (now: number) => {
      const left = secondsLeft(until, now);
      return { disabled: left > 0, text: left > 0 ? loginLockedText(left) : null };
    };
    assert.deepEqual(state(T), { disabled: true, text: 'محاولات كثيرة. يمكنك المحاولة بعد 10:00' });
    assert.deepEqual(state(T + 19_000), { disabled: true, text: 'محاولات كثيرة. يمكنك المحاولة بعد 09:41' });
    assert.deepEqual(state(T + 599_500), { disabled: true, text: 'محاولات كثيرة. يمكنك المحاولة بعد 00:01' });
    // Back from the background after the end: read from the clock, free at once.
    assert.deepEqual(state(T + 600_000), { disabled: false, text: null });
    assert.deepEqual(state(T + 3_600_000), { disabled: false, text: null });
  });

  test('WelcomeGate disables the button and shows the text from the countdown', () => {
    assert.match(GATE, /const lockSecondsLeft = useLoginCountdown\(app\.loginRetryUntil, \(\) => app\.setLoginRetryUntil\?\.\(null\)\);/);
    assert.match(GATE, /const isLoginLocked = lockSecondsLeft > 0;/);
    // Disabled while sending and while locked (merged with login-cleanup's busy button).
    assert.match(GATE, /disabled=\{isSending \|\| isLoginLocked\}/);
    assert.match(GATE, /<Loader2 className="w-5 h-5 animate-spin"/);
    assert.match(GATE, /\{isLoginLocked && \([\s\S]*?\{loginLockedText\(lockSecondsLeft\)\}/);
  });

  test('the countdown is refreshed every second and when the app comes back', () => {
    assert.match(LIB, /setInterval\(tick, 1000\)/);
    assert.match(LIB, /addEventListener\('visibilitychange'/);
    assert.match(LIB, /addEventListener\('focus', tick\)/);
    assert.match(LIB, /setNow\(Date\.now\(\)\)/);
  });

  test('the app keeps the end time on a 429, in memory only', () => {
    const handled = APP.match(/const retryUntil = retryUntilFromAnswer\(res\.status, data\);\s*if \(retryUntil\) \{\s*setLoginRetryUntil\(retryUntil\);\s*return;\s*\}/g) || [];
    assert.equal(handled.length, 2, 'login and register');
    assert.ok(!/localStorage|sessionStorage/.test(LIB.replace(/\/\*[\s\S]*?\*\//g, '')));
    assert.ok(!APP.includes("'loginRetryUntil'"));
  });
});
