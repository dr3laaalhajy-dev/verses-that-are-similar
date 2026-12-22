/**
 * Development only: pairs of "expected word / heard word" that were refused, to fill the spelling
 * table in voiceWords.ts. Kept in memory, never sent or stored, with nothing about the player.
 * Shown in the browser console as they come, by __voiceLog(), and in VoiceDevPanel.
 */
import type { RejectedWord } from './voiceMatcher';

export type LoggedPair = RejectedWord & { times: number };

const MAX_PAIRS = 500;
const pairs = new Map<string, LoggedPair>();
/** Latest first; a new array on each change, as useSyncExternalStore needs. */
let latest: LoggedPair[] = [];
const listeners = new Set<() => void>();

export function logRejectedWord({ expected, heard }: RejectedWord) {
  const key = `${expected}|${heard}`;
  const times = (pairs.get(key)?.times ?? 0) + 1;
  if (times === 1 && pairs.size >= MAX_PAIRS) return;
  pairs.delete(key); // back in as the latest
  pairs.set(key, { expected, heard, times });
  latest = [...pairs.values()].reverse();
  console.info(`[voice] expected: ${expected || '(no card waiting)'} | heard: ${heard} | x${times}`);
  listeners.forEach((l) => l());
}

export const rejectedWords = () => [...pairs.values()].sort((a, b) => b.times - a.times);

export const latestRejected = () => latest;

export function onRejectedChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearRejected() {
  pairs.clear();
  latest = [];
  listeners.forEach((l) => l());
}

/** The logger, or undefined outside development: the matcher then collects nothing. */
export function devVoiceLogger(isDev: boolean): ((word: RejectedWord) => void) | undefined {
  if (!isDev) return undefined;
  (globalThis as any).__voiceLog = rejectedWords;
  return logRejectedWord;
}
