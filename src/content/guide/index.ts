/**
 * "دليل متين": every topic, in the order a new player reads them.
 * Add a topic: a file next to this one exporting a GuideTopic, then list it here.
 */
import type { GuideTopic } from './types';
import { ACCOUNT_GUIDE } from './account';
import { ACHIEVEMENTS_GUIDE } from './achievements';
import { DAILY_GUIDE } from './daily';
import { FRIENDS_GUIDE } from './friends';
import { GROUP_GUIDE } from './group';
import { POINTS_GUIDE } from './points';
import { READING_GUIDE } from './reading';
import { SOLO_GUIDE } from './solo';
import { START_GUIDE } from './start';

export type { GuideIcon, GuideSection, GuideTopic } from './types';

export const APP_GUIDE_TITLE = 'دليل متين';
export const APP_GUIDE_SUBTITLE = 'شرح التطبيق وقواعده خطوة بخطوة';

/** Phases add the other topics (daily, solo challenges, points, achievements, library) in place. */
export const GUIDE_TOPICS: GuideTopic[] = [
  START_GUIDE, READING_GUIDE, DAILY_GUIDE, SOLO_GUIDE, GROUP_GUIDE, POINTS_GUIDE,
  ACHIEVEMENTS_GUIDE, FRIENDS_GUIDE, ACCOUNT_GUIDE,
];

export function findGuideTopic(id: string | null | undefined): GuideTopic | null {
  return GUIDE_TOPICS.find((t) => t.id === id) ?? null;
}
