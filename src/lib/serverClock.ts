/**
 * The server's clock on this device: "today" for the streak and the daily challenge is the
 * server's, a wrong (or changed) device clock does not move it. Until the server answers, and
 * offline, the device's clock is used; the server decides anyway what it records.
 */
const RETRY_MS = 30_000;
const JUMP_MS = 30_000;

let offset = 0;
/** Device clock minus the monotonic clock at the last answer: it moves when the clock is changed. */
let mark: number | null = null;
let nextTry = -Infinity;

const drift = () => Date.now() - performance.now();

export const serverNow = (): number => Date.now() + offset;

export function keepServerTime(serverTime: unknown): void {
  if (typeof serverTime !== 'number' || !Number.isFinite(serverTime)) return;
  offset = serverTime - Date.now();
  mark = drift();
}

export const needsServerTime = (): boolean => mark === null || Math.abs(drift() - mark) > JUMP_MS;

/** Asks the server for its time, only at start and after the device clock jumped (or slept). */
export async function syncServerTime(): Promise<void> {
  if (!needsServerTime() || performance.now() < nextTry) return;
  nextTry = performance.now() + RETRY_MS;
  try {
    const res = await fetch('/api/player-score?action=clock', { cache: 'no-store' });
    if (res.ok) keepServerTime((await res.json())?.serverTime);
  } catch { /* offline: tried again later */ }
}
