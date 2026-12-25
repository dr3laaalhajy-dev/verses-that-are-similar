import { isExpiredReminder } from '../../api/_lib/dailyReminders';
import { isNotificationAllowedByPreferences, type NotificationItem } from './notificationRouting';

/** What the bell lists and counts: the kinds the player wants, without the reminders and room invitations older than 48 hours. */
export const shownInBell = (
  items: NotificationItem[],
  prefs: Parameters<typeof isNotificationAllowedByPreferences>[1],
  now: number = Date.now()
): NotificationItem[] => items.filter((item) => isNotificationAllowedByPreferences(item, prefs) && !isExpiredReminder(item, now));
