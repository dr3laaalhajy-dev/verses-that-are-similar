/** The daily "done" screen: this week's days (Saturday to Friday, UTC like the streak) and the ring. */
const DAY_MS = 86_400_000;
const NAMES = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];

export interface WeekDay { name: string; done: boolean; today: boolean }

/** A day is done when it is one of the `streak` days that end at `lastDay` ("YYYY-MM-DD"). */
export function streakWeek(streak: number, lastDay: string, today: string): WeekDay[] {
  const now = Date.parse(today);
  const last = Date.parse(lastDay || today);
  const saturday = now - ((new Date(now).getUTCDay() + 1) % 7) * DAY_MS;
  return NAMES.map((name, i) => {
    const day = saturday + i * DAY_MS;
    return { name, done: day <= last && day > last - streak * DAY_MS, today: day === now };
  });
}

/** How much of the day has passed (0 to 1), from the time left "HH:MM:SS". */
export function dayPassed(timeLeft: string): number {
  const [h = 0, m = 0, s = 0] = timeLeft.split(':').map(Number);
  const left = (h * 3600 + m * 60 + s) / 86_400;
  return timeLeft && left >= 0 && left <= 1 ? 1 - left : 0;
}

export function streakLabel(n: number): string {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان متتاليان';
  return n >= 3 && n <= 10 ? `${n} أيام متتالية` : `${n} يوماً متتالياً`;
}
