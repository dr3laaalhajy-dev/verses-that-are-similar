/**
 * Why an admin stops the images and the voice of a player, or the whole chat, or gives them back: asked for on the page of the player,
 * where there is no report to tell it. Kept in the activity log alone. The buttons of a report send none. Used by the window too.
 */
export const STOP_REASON_MIN = 3;
export const STOP_REASON_MAX = 120;
export const STOP_REASON_MSG = `اكتب سبباً قصيراً، من ${STOP_REASON_MIN} أحرف إلى ${STOP_REASON_MAX} حرفاً`;

/** null: not a reason that can be kept. */
export function cleanStopReason(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return text.length >= STOP_REASON_MIN && text.length <= STOP_REASON_MAX ? text : null;
}

/** undefined: none was sent, as from a report. null: sent, and refused. */
export const sentStopReason = (body: any): string | null | undefined => (body?.reason === undefined ? undefined : cleanStopReason(body.reason));
/** What the activity log adds. */
export const reasonInLog = (reason?: string) => (reason ? { words: `. السبب: ${reason}`, details: { reason } } : { words: '', details: null });
