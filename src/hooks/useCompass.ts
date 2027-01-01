import { useEffect, useState } from 'react';
import { createCompassCheck, createSteady, type CompassTrust } from '../lib/qibla/compassCheck';
import { norm, phoneHeading } from '../lib/qibla/direction';

export interface Compass {
  /** From the compass north, not yet the true one. null: nothing read. */
  heading: number | null;
  /** 0 lying on its back, 90 standing. */
  flat: number;
  trust: CompassTrust;
  progress: number;
  /** No compass answered: a computer, or a phone without the sensor. */
  missing: boolean;
}

const NOTHING: Compass = { heading: null, flat: 0, trust: 'checking', progress: 0, missing: false };
const WAIT_MS = 3500;
const GYRO_FRESH_MS = 120;
const DRAW_MS = 33;

/** An iPhone asks the player before it lets a page read the sensor, and only from a press. */
export const compassNeedsPress = (): boolean => typeof (window as any).DeviceOrientationEvent?.requestPermission === 'function';
export const askForCompass = async (): Promise<boolean> => {
  if (!compassNeedsPress()) return true;
  try {
    return (await (window as any).DeviceOrientationEvent.requestPermission()) === 'granted';
  } catch {
    return false;
  }
};

/** Reads the compass of the phone while `on`. */
export function useCompass(on: boolean): Compass {
  const [state, setState] = useState<Compass>(NOTHING);

  useEffect(() => {
    if (!on) return;
    setState(NOTHING);
    const check = createCompassCheck();
    const steady = createSteady();
    let gyro: { at: number; heading: number } | null = null;
    let drawn = 0;
    let read = false;

    const screenAngle = () => window.screen?.orientation?.angle ?? Number((window as any).orientation) ?? 0;
    const take = (heading: number, flat: number, doubt: number | null) => {
      const now = performance.now();
      read = true;
      const trust = check.add({ now, heading, gyro: gyro && now - gyro.at < GYRO_FRESH_MS ? gyro.heading : null, doubt });
      const calm = steady(heading, now);
      if (now - drawn < DRAW_MS) return;
      drawn = now;
      setState({ heading: calm, flat, trust, progress: check.progress(), missing: false });
    };
    const onAbsolute = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const p = phoneHeading(e.alpha, e.beta, e.gamma, screenAngle() || 0);
      take(p.heading, p.flat, null);
    };
    const onPlain = (e: DeviceOrientationEvent) => {
      const iphone = (e as any).webkitCompassHeading;
      if (typeof iphone === 'number') {
        const p = phoneHeading(0, e.beta ?? 0, e.gamma ?? 0);
        take(norm(iphone + (screenAngle() || 0)), p.flat, Number((e as any).webkitCompassAccuracy ?? -1));
        return;
      }
      if (e.absolute) {
        // Firefox: the plain event is the compass itself. Where the other event exists it already came.
        if (!('ondeviceorientationabsolute' in window)) onAbsolute(e);
        return;
      }
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      gyro = { at: performance.now(), heading: phoneHeading(e.alpha, e.beta, e.gamma, screenAngle() || 0).heading };
    };

    window.addEventListener('deviceorientationabsolute' as any, onAbsolute);
    window.addEventListener('deviceorientation', onPlain);
    const wait = setTimeout(() => { if (!read) setState({ ...NOTHING, missing: true }); }, WAIT_MS);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('deviceorientationabsolute' as any, onAbsolute);
      window.removeEventListener('deviceorientation', onPlain);
    };
  }, [on]);

  return state;
}
