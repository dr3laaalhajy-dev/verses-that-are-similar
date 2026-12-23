/**
 * "التحديات": the guide of the challenges page, one topic like the library's, put together from the topics of
 * what is on the page and in its order. The full guide lists those topics themselves, so this one is not in it.
 */
import { CITY_GUIDE } from './city';
import { GROUP_GUIDE } from './group';
import { SOLO_GUIDE } from './solo';
import type { GuideTopic } from './types';

/** Without what the founder hid from the page. */
export function challengesGuide({ group, city }: { group: boolean; city: boolean }): GuideTopic {
  const [idea] = GROUP_GUIDE.sections;
  const [enter, ...walk] = CITY_GUIDE.sections;
  return {
    id: 'challenges',
    icon: 'play',
    title: 'التحديات',
    subtitle: [...(group ? ['الجماعي'] : []), ...(city ? ['التجوال'] : []), 'المهارات', 'السرعة', 'المعلومات الإسلامية'].join(' و'),
    sections: [
      ...(group
        ? [{ ...idea, id: 'group', title: 'التحدي الجماعي', items: [...idea.items, 'القواعد كاملة، من النقاط والكؤوس إلى الانسحاب، في زر «دليل» في صفحة إنشاء الغرفة.'] }]
        : []),
      ...(city
        ? [{ ...enter, title: CITY_GUIDE.title }, ...walk.map((section) => ({ ...section, title: `التجوال: ${section.title}` }))]
        : []),
      ...SOLO_GUIDE.sections,
    ],
  };
}
