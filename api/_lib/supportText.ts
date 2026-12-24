/** Names and limits of the support conversation that the server and the app share. Pure. */
export const SUPPORT_REQUEST_TITLE = 'طلب دعم جديد';
export const SUPPORT_BACK_TITLE = 'عاد طلب الدعم إلى القائمة';
export const SUPPORT_ADMIN_URL = '/settings?page=admin&section=support';
export const SUPPORT_PLAYER_URL = '/settings?page=support';

export const SUPPORT_TEXT_MIN = 10;
export const SUPPORT_TEXT_MAX = 1000;
export const SUPPORT_NOTE_MAX = 500;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 30;

/** The same three as in 42-support-chat.sql, which decides with the database's clock. */
export const SWITCH_AFTER_MS = 5 * 60_000;
export const REQUEUE_AFTER_MS = 15 * 60_000;
export const REOPEN_AFTER_MS = 5 * 60_000;

export const roleLabel = (role: string): string => (role === 'FOUNDER' ? 'المؤسس' : 'المشرف');
/** How the player sees an admin: the role always comes from the admin's row, never from what they typed. */
export const shownAdminName = (role: string, displayName: string): string => `${roleLabel(role)} ${displayName}`;
export const greeting = (role: string, displayName: string): string =>
  `السلام عليكم ورحمة الله وبركاته. أنا ${shownAdminName(role, displayName)} في إدارة متين. أهلاً بك، كيف أستطيع مساعدتك اليوم؟`;
