/**
 * Development only: pairs of "expected word / heard word" that were refused, to fill the spelling
 * table in voiceWords.ts. Kept in memory, never sent or stored, with nothing about the player.
 * Read it in the browser console with __voiceLog().
 */
import type { RejectedWord } from './voiceMatcher';

const MAX_PAIRS = 500;
const pairs = new Map<string, RejectedWord & { times: number }>();

export function logRejectedWord({ expected, heard }: RejectedWord) {
  const key = `${expected}|${heard}`;
  const seen = pairs.get(key);
  if (seen) seen.times++;
  else if (pairs.size < MAX_PAIRS) pairs.set(key, { expected, heard, times: 1 });
}

export const rejectedWords = () => [...pairs.values()].sort((a, b) => b.times - a.times);

/** The logger, or undefined outside development: the matcher then collects nothing. */
export function devVoiceLogger(isDev: boolean): ((word: RejectedWord) => void) | undefined {
  if (!isDev) return undefined;
  (globalThis as any).__voiceLog = rejectedWords;
  return logRejectedWord;
}
