/**
 * "دليل متين": every topic, in the order a new player reads them.
 * Add a topic: a file next to this one exporting a GuideTopic, then list it here.
 */
import type { GuideTopic } from './types';
import { GROUP_GUIDE } from './group';

export type { GuideIcon, GuideSection, GuideTopic } from './types';

export const APP_GUIDE_TITLE = 'دليل متين';
export const APP_GUIDE_SUBTITLE = 'شرح التطبيق وقواعده خطوة بخطوة';

export const GUIDE_TOPICS: GuideTopic[] = [GROUP_GUIDE];

export function findGuideTopic(id: string | null | undefined): GuideTopic | null {
  return GUIDE_TOPICS.find((t) => t.id === id) ?? null;
}
