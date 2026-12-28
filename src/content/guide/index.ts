/**
 * "دليل متين": every topic, in the order a new player reads them.
 * Add a topic: a file next to this one exporting a GuideTopic, then list it here.
 */
import type { GuideTopic } from './types';
import { ACCOUNT_GUIDE } from './account';
import { ACHIEVEMENTS_GUIDE } from './achievements';
import { CITY_GUIDE } from './city';
import { DAILY_GUIDE } from './daily';
import { FRIENDS_GUIDE } from './friends';
import { GOOGLE_PLAY_GUIDE } from './googlePlay';
import { GROUP_GUIDE } from './group';
import { HOME_GUIDE } from './home';
import { LIBRARY_GUIDE } from './library';
import { MATIN_CHAT_GUIDE } from './matinChat';
import { POINTS_GUIDE } from './points';
import { READING_GUIDE } from './reading';
import { SOLO_GUIDE } from './solo';
import { START_GUIDE } from './start';

export type { GuideIcon, GuideNeed, GuideSection, GuideTopic } from './types';

export const APP_GUIDE_TITLE = 'دليل متين';
export const APP_GUIDE_SUBTITLE = 'شرح التطبيق وقواعده خطوة بخطوة';

export const GUIDE_TOPICS: GuideTopic[] = [
  START_GUIDE, HOME_GUIDE, READING_GUIDE, LIBRARY_GUIDE, DAILY_GUIDE, SOLO_GUIDE, GROUP_GUIDE, CITY_GUIDE,
  POINTS_GUIDE, ACHIEVEMENTS_GUIDE, FRIENDS_GUIDE, MATIN_CHAT_GUIDE, ACCOUNT_GUIDE, GOOGLE_PLAY_GUIDE,
];

/**
 * The guide shown on the welcome screen to a visitor (not logged in): the topics that describe
 * the app. "الأصدقاء", "متين شات" and "الحساب والإعدادات" are about one's own account, so they are left out.
 */
export const VISITOR_GUIDE_TOPIC_IDS: readonly string[] = [
  'start', 'home', 'reading', 'library', 'daily', 'solo', 'group', 'city', 'points', 'achievements', 'google-play',
];

export function findGuideTopic(id: string | null | undefined): GuideTopic | null {
  return GUIDE_TOPICS.find((t) => t.id === id) ?? null;
}
