/**
 * Adhkar & Islamic Occasions Local Notification Scheduling Service.
 * Schedules daily Morning/Evening Adhkar notifications and 1-day-before reminders for upcoming
 * Islamic occasions & sunan with deep-link routes to each specific screen or event.
 */
import {
  type IslamicOccasion,
  formatOccasionReminderNotification,
  getUpcomingOccasions,
} from './IslamicOccasionsService';

export interface AdhkarNotificationOptions {
  type: 'morning' | 'evening';
  hour?: number;
  minute?: number;
}

export const ADHKAR_NOTIFICATION_IDS = [1001, 1002] as const;
export const STREAK_NOTIFICATION_ID = 1003;
export const OCCASION_NOTIFICATION_ID_BASE = 2001;
export const OCCASION_NOTIFICATION_MAX_COUNT = 15;

export function getOccasionReminderScheduleDate(
  daysRemaining: number,
  now: Date = new Date(),
  hour: number = 19,
  minute: number = 0
): Date | null {
  if (!Number.isFinite(daysRemaining) || daysRemaining < 1) return null;
  // Trigger 1 day before the occasion (e.g. Wednesday evening for Thursday fasting)
  const target = new Date(now);
  target.setDate(target.getDate() + (daysRemaining - 1));
  target.setHours(hour, minute, 0, 0);
  if (target.getTime() <= now.getTime()) {
    // If today's 19:00 already passed and daysRemaining === 1, schedule 1 minute from now so it isn't missed
    if (daysRemaining === 1) {
      return new Date(now.getTime() + 60_000);
    }
    return null;
  }
  return target;
}

function getLocalNotificationsPlugin(): any | null {
  try {
    const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
    const plugin = cap?.Plugins?.LocalNotifications;
    return plugin && typeof plugin.schedule === 'function' ? plugin : null;
  } catch {
    return null;
  }
}

export async function scheduleAdhkarNotification(options: AdhkarNotificationOptions): Promise<boolean> {
  const isMorning = options.type === 'morning';
  const route = isMorning ? '/library/adhkar/morning' : '/library/adhkar/evening';
  const title = isMorning ? 'أذكار الصباح | ابدأ يومك بحفظ الله' : 'أذكار المساء | حصنك ليلتك';
  const body = isMorning
    ? '«أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ» • أذكار الصباح حصنك الحصين وسبب لانشراح صدرك وتيسير يومك.'
    : '«أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ» • أقبل الليل فحصّن نفسك وأهلك بأذكار المساء لتنعم بالسكينة والأمان.';

  const notifId = isMorning ? 1001 : 1002;
  const targetHour = options.hour ?? (isMorning ? 6 : 17);
  const targetMinute = options.minute ?? (isMorning ? 30 : 0);

  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin) return false;

  try {
    await localPlugin.schedule({
      notifications: [
        {
          id: notifId,
          title,
          body,
          schedule: {
            on: { hour: targetHour, minute: targetMinute },
            allowWhileIdle: true,
          },
          extra: { route, type: options.type },
          data: { route, type: options.type },
        },
      ],
    });
    return true;
  } catch (err) {
    console.warn('[AdhkarNotificationService] Failed to schedule Adhkar:', err);
    return false;
  }
}

export async function scheduleAllAdhkarNotifications(): Promise<boolean> {
  const m = await scheduleAdhkarNotification({ type: 'morning', hour: 6, minute: 30 });
  const e = await scheduleAdhkarNotification({ type: 'evening', hour: 17, minute: 0 });
  return m || e;
}

export async function cancelAdhkarNotifications(): Promise<void> {
  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin?.cancel) return;
  try {
    await localPlugin.cancel({
      notifications: ADHKAR_NOTIFICATION_IDS.map((id) => ({ id })),
    });
  } catch {}
}

export async function cancelOccasionsNotifications(): Promise<void> {
  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin?.cancel) return;
  try {
    const notifications = Array.from({ length: OCCASION_NOTIFICATION_MAX_COUNT }, (_, i) => ({
      id: OCCASION_NOTIFICATION_ID_BASE + i,
    }));
    await localPlugin.cancel({ notifications });
  } catch {}
}

export async function scheduleOccasionsNotifications(
  occasions?: ReadonlyArray<IslamicOccasion>,
  now: Date = new Date()
): Promise<number> {
  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin) return 0;

  await cancelOccasionsNotifications();

  const source = Array.isArray(occasions) && occasions.length > 0 ? occasions : getUpcomingOccasions(15, now);
  const toSchedule: any[] = [];

  for (const occ of source) {
    if (toSchedule.length >= OCCASION_NOTIFICATION_MAX_COUNT) break;
    const at = getOccasionReminderScheduleDate(occ.daysRemaining, now, 19, 0);
    if (!at) continue;
    const payload = formatOccasionReminderNotification(occ);
    toSchedule.push({
      id: OCCASION_NOTIFICATION_ID_BASE + toSchedule.length,
      title: payload.title,
      body: payload.body,
      schedule: { at, allowWhileIdle: true },
      extra: {
        route: payload.targetUrl,
        occasionId: occ.id,
        type: 'OCCASION_REMINDER',
      },
      data: {
        route: payload.targetUrl,
        occasionId: occ.id,
        type: 'OCCASION_REMINDER',
      },
    });
  }

  if (toSchedule.length === 0) return 0;

  try {
    await localPlugin.schedule({ notifications: toSchedule });
    return toSchedule.length;
  } catch (err) {
    console.warn('[AdhkarNotificationService] Failed to schedule occasions:', err);
    return 0;
  }
}

export async function cancelStreakReminderNotification(): Promise<void> {
  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin?.cancel) return;
  try {
    await localPlugin.cancel({
      notifications: [{ id: STREAK_NOTIFICATION_ID }],
    });
  } catch {}
}

export async function scheduleStreakReminderNotification(options?: {
  hour?: number;
  minute?: number;
  streakDays?: number;
}): Promise<boolean> {
  const localPlugin = getLocalNotificationsPlugin();
  if (!localPlugin) return false;

  const targetHour = options?.hour ?? 22; // 10:00 PM
  const targetMinute = options?.minute ?? 0;
  const days = options?.streakDays && options.streakDays > 0 ? Math.floor(options.streakDays) : 1;
  const body =
    days === 1
      ? 'لديك سلسلة نشطة ليوم واحد، شارك في تحدي اليوم قبل منتصف الليل للحفاظ عليها!'
      : `لديك سلسلة مستمرة من ${days} أيام، شارك في تحدي اليوم قبل منتصف الليل حتى لا تنقطع!`;

  try {
    await localPlugin.schedule({
      notifications: [
        {
          id: STREAK_NOTIFICATION_ID,
          title: 'لا تدع سلسلتك اليومية تنقطع',
          body,
          schedule: {
            on: { hour: targetHour, minute: targetMinute },
            allowWhileIdle: true,
          },
          extra: { route: '/?streak=1', type: 'STREAK_REMINDER' },
          data: { route: '/?streak=1', type: 'STREAK_REMINDER' },
        },
      ],
    });
    return true;
  } catch (err) {
    console.warn('[AdhkarNotificationService] Failed to schedule streak reminder:', err);
    return false;
  }
}

export async function syncScheduledIslamicNotifications(options: {
  enabled: boolean;
  adhkarEnabled: boolean;
  occasionsEnabled: boolean;
  occasions?: ReadonlyArray<IslamicOccasion>;
  streakAtRisk?: boolean;
  streakDays?: number;
}): Promise<void> {
  if (!options.enabled) {
    await cancelAdhkarNotifications();
    await cancelOccasionsNotifications();
    await cancelStreakReminderNotification();
    return;
  }
  if (options.adhkarEnabled) {
    await scheduleAllAdhkarNotifications();
  } else {
    await cancelAdhkarNotifications();
  }
  if (options.occasionsEnabled) {
    await scheduleOccasionsNotifications(options.occasions);
  } else {
    await cancelOccasionsNotifications();
  }
  if (options.streakAtRisk) {
    await scheduleStreakReminderNotification({ hour: 22, minute: 0, streakDays: options.streakDays });
  } else {
    await cancelStreakReminderNotification();
  }
}
