import { norm, turnTo } from './direction';

/**
 * May the compass be trusted? A phone does not say, on Android, that a magnet or a car is turning its needle.
 * But it has a second sense that no magnet touches: the gyroscope, which knows how far it turned, not where the north is.
 * While the phone turns, both must turn by the same number of degrees. If they part, the needle is being pulled.
 * An iPhone gives the doubt of its compass in degrees itself.
 */
export type CompassTrust =
  /** The phone must turn a little first. */
  | 'checking'
  | 'good'
  | 'poor'
  /** Nothing in this phone can check it. */
  | 'unknown';

export interface Reading {
  now: number;
  /** From the compass north. */
  heading: number;
  /** The same by the gyroscope alone, from wherever it began. */
  gyro: number | null;
  /** iPhone: the doubt in degrees; under 0 it must be calibrated. */
  doubt: number | null;
}

const WINDOW_MS = 20000;
const EVERY_MS = 80;
/** Parts of the circle (of 45 degrees) that the phone must have looked at: a pull shows only in the turning. */
const SECTORS = 4;
/** The two senses may part by this much over a turn. A pull of 6 degrees each side is already 12. */
const MAX_PARTING = 12;
const MAX_IPHONE_DOUBT = 20;
/** Turning faster than this, one sense comes late and the other looks wrong. Degrees a second. */
const TOO_FAST = 120;
const NO_GYRO_MS = 2500;

export function createCompassCheck() {
  let kept: { now: number; sector: number; gap: number }[] = [];
  let last: Reading | null = null;
  let first: number | null = null;
  let sawGyro = false;
  let trust: CompassTrust = 'checking';

  return {
    /** 0..1: how much of the needed turn is done. */
    progress: () => Math.min(1, new Set(kept.map((k) => k.sector)).size / SECTORS),
    add(r: Reading): CompassTrust {
      first ??= r.now;
      if (r.doubt !== null) return (trust = r.doubt < 0 || r.doubt > MAX_IPHONE_DOUBT ? 'poor' : 'good');
      if (r.gyro === null) {
        if (!sawGyro && r.now - first > NO_GYRO_MS) trust = 'unknown';
        return trust;
      }
      sawGyro = true;
      if (trust === 'unknown') trust = 'checking';
      const before = last;
      if (before && r.now - before.now < EVERY_MS) return trust;
      last = r;
      if (!before || before.gyro === null) return trust;
      const speed = Math.abs(turnTo(before.gyro, r.gyro)) / ((r.now - before.now) / 1000);
      if (speed > TOO_FAST) return trust;

      kept = kept.filter((k) => r.now - k.now < WINDOW_MS);
      kept.push({ now: r.now, sector: Math.floor(norm(r.heading) / 45), gap: turnTo(r.gyro, r.heading) });
      const base = kept[0].gap;
      const gaps = kept.map((k) => turnTo(base, k.gap));
      const parting = Math.max(...gaps) - Math.min(...gaps);
      // A pull is known as soon as it is seen; that there is none, only after the turn.
      if (parting > MAX_PARTING) trust = 'poor';
      else if (new Set(kept.map((k) => k.sector)).size >= SECTORS) trust = 'good';
      return trust;
    },
  };
}

/** A calm needle: follows the hand, not every tremble. */
export function createSteady(ms = 160) {
  let at: number | null = null;
  let then = 0;
  return (heading: number, now: number): number => {
    at = at === null ? heading : norm(at + turnTo(at, heading) * (1 - Math.exp(-(now - then) / ms)));
    then = now;
    return at;
  };
}
