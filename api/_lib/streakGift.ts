/** The texts and pages of the streak notifications; nothing here reads the database (the app uses it too). */
import { daysLabel } from './streakDay.js';

/** The daily notice of the admins (lostStreaks.ts). */
export const LOST_STREAKS_TARGET_URL = '/settings?page=admin&section=lost-streaks';
export const LOST_STREAKS_TITLE = 'لاعبون فقدوا سلسلتهم';

/** Opens the streak window. `gift` keeps it apart from the daily reminder, which a player may turn off. */
export const STREAK_GIFT_TARGET_URL = '/?streak=1&gift=1';
export const STREAK_GIFT_TITLE = 'هدية من إدارة متين';
/** Shorter streaks are not "all this time". */
const LONG_STREAK_DAYS = 7;

export function streakGiftCopy(days: number): { title: string; body: string } {
  const kept = days >= LONG_STREAK_DAYS ? ' كل هذه المدة' : '';
  return {
    title: STREAK_GIFT_TITLE,
    body: `لاحظنا أن سلسلتك انقطعت فجأة، وتقديراً لمواظبتك عليها${kept} أعدناها لك: ${daysLabel(days)}. نتمنى لك دوام الهمّة والاستمرار.`,
  };
}
