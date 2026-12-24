/** Names and limits of the support conversation that the server and the app share. Pure. */
export const SUPPORT_REQUEST_TITLE = 'طلب دعم جديد';
export const SUPPORT_BACK_TITLE = 'عاد طلب الدعم إلى القائمة';
export const SUPPORT_ADMIN_URL = '/settings?page=admin&section=support';
export const SUPPORT_PLAYER_URL = '/settings?page=support';

export const SUPPORT_TEXT_MIN = 10;
export const SUPPORT_TEXT_MAX = 1000;
export const SUPPORT_NOTE_MAX = 500;

/** The same three as in 42-support-chat.sql, which decides with the database's clock. */
export const SWITCH_AFTER_MS = 5 * 60_000;
export const REQUEUE_AFTER_MS = 15 * 60_000;
export const REOPEN_AFTER_MS = 5 * 60_000;

export const roleLabel = (role: string): string => (role === 'FOUNDER' ? 'المؤسس' : 'المشرف');
const FIRST_NAME_MAX = 30;
/** Half of a name: "عبد الرحمن", "أبو بكر". */
const NEEDS_NEXT = new Set(['عبد', 'أبو', 'ابو', 'أم', 'ام', 'ابن', 'بنت']);

/** The first name of an account, without the family name. '' when there is none, or when it claims a role. */
export function firstName(accountName: unknown): string {
  const words = String(accountName ?? '').replace(/\p{Cf}/gu, '').trim().split(/\s+/);
  const bare = words[0].replace(/\p{M}/gu, '');
  const name = NEEDS_NEXT.has(bare) && words[1] ? `${words[0]} ${words[1]}` : words[0];
  if (!/\p{L}/u.test(name) || [...name].length > FIRST_NAME_MAX) return '';
  return /م[ؤو]?سس|مشرف|founder|admin/i.test(name.replace(/[\p{M}ـ]/gu, '')) ? '' : name;
}

/** How the player sees an admin: the role from the admin's row, and the first name of their account. */
export const shownAdminName = (role: string, accountName: unknown): string => `${roleLabel(role)} ${firstName(accountName)}`.trim();
export const greeting = (role: string, accountName: unknown): string =>
  `السلام عليكم ورحمة الله وبركاته. أنا ${shownAdminName(role, accountName)} في إدارة متين. أهلاً بك، كيف أستطيع مساعدتك اليوم؟`;
