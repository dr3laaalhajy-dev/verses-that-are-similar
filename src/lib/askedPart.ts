/**
 * The part of a screen that an address asks for (a chapter, a video, a section of the quiz), kept until the
 * screen is there to open it. Taken once.
 */
import { useEffect, useRef } from 'react';

const asked = new Map<string, string>();
const listeners = new Set<() => void>();

export function askPart(screen: string, part: string): void {
  asked.set(screen, part);
  listeners.forEach((l) => l());
}
export function takePart(screen: string): string | null {
  const part = asked.get(screen) ?? null;
  asked.delete(screen);
  return part;
}

/** open is called with what was asked for before the screen appeared, and with what is asked for while it is shown. */
export function useAskedPart(screen: string, open: (part: string) => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const look = () => { const part = takePart(screen); if (part !== null) latest.current(part); };
    look();
    listeners.add(look);
    return () => { listeners.delete(look); };
  }, [screen]);
}
