/**
 * Countdown shown on the login form after the server answers 429 with retryAfterSeconds
 * (repeated wrong logins, api/_lib/loginThrottle.ts).
 *
 * The end time is computed when the answer arrives (Date.now() + seconds) and the time
 * left is always read from the real clock, so it stays right after the app comes back
 * from the background. Nothing is saved: the server stays the reference, and a reopened
 * app simply gets a new 429 if it is still locked.
 */
import { useEffect, useState } from 'react';

/** The end time (ms) for a 429 answer carrying retryAfterSeconds, otherwise null. */
export function loginRetryUntil(status: number, data: unknown, now: number = Date.now()): number | null {
  if (status !== 429) return null;
  const seconds = Number((data as any)?.retryAfterSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return now + Math.ceil(seconds) * 1000;
}

/** Whole seconds left until `until` (0 when there is none or it has passed). */
export function secondsLeft(until: number | null | undefined, now: number = Date.now()): number {
  if (!until) return 0;
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** mm:ss, e.g. 581 -> "09:41". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function loginLockedText(seconds: number): string {
  return `محاولات كثيرة. يمكنك المحاولة بعد ${formatCountdown(seconds)}`;
}

/**
 * Seconds left, refreshed every second and whenever the page becomes visible or focused
 * again. Calls onDone once when it reaches zero.
 */
export function useLoginCountdown(until: number | null | undefined, onDone?: () => void): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!until) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
    };
  }, [until]);

  const left = secondsLeft(until, now);

  useEffect(() => {
    if (until && left === 0) onDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until, left]);

  return left;
}
