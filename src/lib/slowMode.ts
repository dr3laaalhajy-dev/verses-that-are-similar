/**
 * The slow mode of a group, as a member meets it: after a message the next one waits. The database decides (group_send, SQL 43);
 * this only shows the wait. The server says how much is left, not until when: a wrong clock on the device changes nothing.
 * The leader and the admins are never told of it: they do not wait.
 */
/** until: on the clock of this device. */
export interface SlowMode { seconds: number; until: number }

/** A new answer comes a little later than the last one: the countdown must not jump back up for that. */
const SAME_WAIT_MS = 1500;

/** From the server: { seconds, leftMs }. Anything else is no slow mode. */
export function readSlow(value: any, before?: SlowMode | null, now = Date.now()): SlowMode | null {
  const seconds = Number(value?.seconds);
  if (!(seconds > 0)) return null;
  const left = Math.min(Math.max(Number(value.leftMs) || 0, 0), seconds * 1000);
  if (!left) return { seconds, until: 0 };
  const until = now + left;
  return { seconds, until: before && before.until > now && Math.abs(before.until - until) < SAME_WAIT_MS ? Math.min(before.until, until) : until };
}
/** After a message that was sent now. */
export const slowAgain = (slow: SlowMode | null | undefined, now = Date.now()): SlowMode | null => (slow ? { ...slow, until: now + slow.seconds * 1000 } : null);
/** Never more than the whole wait, also when the clock of the device was set back meanwhile. */
export const slowLeftMs = (slow: SlowMode | null | undefined, now = Date.now()): number => (slow ? Math.min(Math.max(slow.until - now, 0), slow.seconds * 1000) : 0);

export const SLOW_TEXT = {
  /** While a message is on its way: the wait starts when it arrives. */
  sending: 'الوضع البطيء: انتظر حتى تُرسل رسالتك',
  refused: 'لم تُرسل بعد. أعد المحاولة عند انتهاء العدّاد',
};
export function slowLabel(ms: number): string {
  const n = Math.ceil(ms / 1000);
  return `يمكنك الإرسال بعد ${n === 1 ? 'ثانية واحدة' : n === 2 ? 'ثانيتين' : n <= 10 ? `${n} ثوانٍ` : `${n} ثانية`}`;
}
