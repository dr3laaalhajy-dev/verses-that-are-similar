/**
 * The texts of the notifications of the groups (groupNotifications.ts). Never a message, nor who wrote it.
 * The notifications table keeps no type, and not every database keeps the address either. So the first two and the card,
 * which expire after 48 hours (dailyReminders.ts), and the screen each one opens are known by a fixed title and fixed
 * words of the body. Changing one of them leaves the saved ones without an end.
 * Pure: the app uses it too.
 */
export const GROUP_MESSAGES_TITLE = 'رسائل المجموعات';
const MESSAGES_BODY = 'رسائل جديدة في مجموعة ';
export const GROUP_REQUESTS_TITLE = 'طلبات الانضمام إلى مجموعة';
const REQUESTS_BODY = 'طلب انضمام أو أكثر ينتظر الموافقة في مجموعة ';
export const GROUP_CARD_TITLE = 'تحدٍّ في مجموعة';
const CARD_WORDS = ' يدعو إلى تحدٍّ في مجموعة ';
export const GROUP_INVITE_TITLE = 'دعوة إلى مجموعة';
const ADDED_TITLE = 'أُضفت إلى مجموعة';
const REMOVED_TITLE = 'خروج من مجموعة';
const SUSPENDED_TITLE = 'إيقاف مجموعة';

/** Of every notification of the groups. */
export const GROUP_TITLES: readonly string[] = [GROUP_MESSAGES_TITLE, GROUP_REQUESTS_TITLE, GROUP_CARD_TITLE, GROUP_INVITE_TITLE, ADDED_TITLE, REMOVED_TITLE, SUSPENDED_TITLE];

export interface GroupNotificationText { title: string; body: string }
export const groupMessagesText = (group: string): GroupNotificationText => ({ title: GROUP_MESSAGES_TITLE, body: MESSAGES_BODY + group });
export const groupRequestsText = (group: string): GroupNotificationText => ({ title: GROUP_REQUESTS_TITLE, body: REQUESTS_BODY + group });
export const groupCardText = (host: string, group: string): GroupNotificationText => ({ title: GROUP_CARD_TITLE, body: host + CARD_WORDS + group });
export const groupInviteText = (inviter: string, group: string): GroupNotificationText => ({ title: GROUP_INVITE_TITLE, body: `يدعوك ${inviter} إلى مجموعة ${group}` });
export const groupAddedText = (inviter: string, group: string): GroupNotificationText => ({ title: ADDED_TITLE, body: `أضافك ${inviter} إلى مجموعة ${group}` });
/** The same for a removal and a ban, and it does not say who did it. */
export const groupRemovedText = (group: string): GroupNotificationText => ({ title: REMOVED_TITLE, body: `لم تعد عضواً في مجموعة ${group}` });
export const groupSuspendedText = (group: string): GroupNotificationText => ({ title: SUSPENDED_TITLE, body: `أوقفت الإدارة مجموعة ${group}، ولا يمكن الكتابة فيها الآن` });

const STARTS: Record<string, string> = { [GROUP_MESSAGES_TITLE]: MESSAGES_BODY, [GROUP_REQUESTS_TITLE]: REQUESTS_BODY };
/** The name of the group in one of the three that expire. null: it is none of them. */
export function groupNamedIn(title: unknown, body: unknown): string | null {
  if (title === GROUP_CARD_TITLE && typeof body === 'string') {
    const at = body.indexOf(CARD_WORDS);
    return at > 0 ? body.slice(at + CARD_WORDS.length) || null : null;
  }
  const start = typeof title === 'string' && Object.hasOwn(STARTS, title) ? STARTS[title] : null;
  return start && typeof body === 'string' && body.startsWith(start) ? body.slice(start.length) : null;
}

/** Where they lead. Not under /friends: an app from before the groups opens as usual, and nothing else. */
const ROUTE = '/group?';
export const groupRoute = (groupId: number): string => `${ROUTE}open=${groupId}`;
export const GROUP_INVITES_ROUTE = `${ROUTE}open=invites`;
export const GROUP_LIST_ROUTE = `${ROUTE}open=list`;
export type GroupPlace = 'invites' | 'list' | { id: number } | { name: string };
/** What an address (with or without the site's name) asks for. null: it is not one of these. */
export function readGroupRoute(route: string): GroupPlace | null {
  const path = route.replace(/^https?:\/\/[^/]+/i, '');
  if (!path.startsWith(ROUTE)) return null;
  const asked = new URLSearchParams(path.slice(ROUTE.length));
  const name = asked.get('named');
  if (name) return { name };
  const open = asked.get('open');
  if (open === 'invites' || open === 'list') return open;
  return open && /^[1-9]\d{0,15}$/.test(open) ? { id: Number(open) } : null;
}
/** For a saved one without its address. null: not of the groups. */
export function groupRouteOf(title: string, body: string): string | null {
  const name = groupNamedIn(title, body);
  if (name) return `${ROUTE}${new URLSearchParams({ named: name })}`;
  if (title === GROUP_INVITE_TITLE) return GROUP_INVITES_ROUTE;
  return [ADDED_TITLE, REMOVED_TITLE, SUSPENDED_TITLE].includes(title) ? GROUP_LIST_ROUTE : null;
}
