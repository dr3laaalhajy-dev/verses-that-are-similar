/**
 * The time left before an account scheduled for deletion is deleted, for the restore dialog
 * (components/auth/RestoreAccountDialog.tsx). Only shown: the server alone decides if it can be restored.
 */
const HOUR = 60 * 60 * 1000;

/** As ACCOUNT_DELETION_GRACE_DAYS in api/_lib/scheduledDeletion.ts. */
export const DELETION_GRACE_DAYS = 3;

/** As DELETION_DELAY_NOTE there: for everybody, whatever the reason. */
export const DELETION_DELAY_NOTE = 'قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة.';

export interface DeletionTimeLeft {
  /** What is left of the grace, 0 to 1. */
  part: number;
  /** "يومان", "5 ساعات" */
  main: string;
  /** "و20 ساعة", or empty. */
  more: string;
}

const days = (n: number) => (n === 1 ? 'يوم' : n === 2 ? 'يومان' : `${n} أيام`);
const hours = (n: number) => (n === 1 ? 'ساعة' : n === 2 ? 'ساعتان' : n <= 10 ? `${n} ساعات` : `${n} ساعة`);

/** null when the date is missing or unreadable. */
export function deletionTimeLeft(scheduledDeleteAt: string | null | undefined, nowMs: number = Date.now()): DeletionTimeLeft | null {
  const end = Date.parse(String(scheduledDeleteAt ?? ''));
  if (!Number.isFinite(end)) return null;
  const grace = DELETION_GRACE_DAYS * 24 * HOUR;
  const left = Math.min(grace, Math.max(0, end - nowMs));
  const h = Math.floor(left / HOUR);
  const d = Math.floor(h / 24);
  const part = left / grace;
  if (h === 0) return { part, main: 'أقل من', more: 'ساعة' };
  if (d === 0) return { part, main: hours(h), more: '' };
  return { part, main: days(d), more: h % 24 ? `و${hours(h % 24)}` : '' };
}
