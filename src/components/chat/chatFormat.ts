/** Dates and times of the chat, in the device's own time zone, with the app's digits (0-9). */
const LOCALE = 'ar-EG-u-nu-latn';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** Whole calendar days between the two (rounded: a day of a clock change has 23 or 25 hours). */
const daysAgo = (d: Date, now: Date) => Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);

export const dayKey = (iso: string) => startOfDay(new Date(iso));

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
}

/** Between two days of a conversation. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = daysAgo(d, now);
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'أمس';
  if (days < 7) return d.toLocaleDateString(LOCALE, { weekday: 'long' });
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
}

/** A time to come: "اليوم" or "غداً" and the hour, or the date. */
export function untilLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = -daysAgo(d, now);
  const day = days <= 0 ? 'اليوم' : days === 1 ? 'غداً' : d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
  return `${day} ${timeLabel(iso)}`;
}

/** In the list: the time for today, else the day. */
export function listTimeLabel(iso: string, now = new Date()): string {
  return daysAgo(new Date(iso), now) <= 0 ? timeLabel(iso) : dayLabel(iso, now);
}

export const countLabel = (n: number) => (n > 99 ? '+99' : String(n));

export function muteLabel(until: string | null | undefined, now = new Date()): string {
  const d = new Date(until ?? '');
  if (Number.isNaN(d.getTime()) || d.getFullYear() >= 9999) return 'إشعارات المحادثة مكتومة';
  return `إشعارات المحادثة مكتومة حتى ${startOfDay(d) === startOfDay(now) ? '' : `${d.toLocaleDateString(LOCALE, { weekday: 'long' })} `}${timeLabel(until!)}`;
}
