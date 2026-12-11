/**
 * "الشهادات والإطارات": the achievements topic of "دليل متين".
 * The certificates list comes from src/services/milestoneProgressService.ts (MILESTONES_CONFIG).
 * The seerah / general certificates: only where they come from and that they are kept. Their
 * pass rule is not stated, because the code has more than one path to it (fix-guide-text).
 */
import { MILESTONES_CONFIG } from '../../services/milestoneProgressService';
import type { GuideTopic } from './types';

const titleOf = (id: string) => MILESTONES_CONFIG.find((m) => m.id === id)?.title ?? '';
const EXAMPLES = ['ayah_100', 'surah_50', 'daily_streak_30'].map(titleOf).filter(Boolean);

export const ACHIEVEMENTS_GUIDE: GuideTopic = {
  id: 'achievements',
  icon: 'medal',
  title: 'الشهادات والإطارات',
  subtitle: 'شهاداتك وإطار صورتك',
  sections: [
    {
      id: 'certificates',
      icon: 'medal',
      title: 'لوحة شهاداتي',
      items: [
        `في الإعدادات: «لوحة شهاداتي وإنجازاتي» فيها ${MILESTONES_CONFIG.length} شهادة، لكل منها شرط وحالة تقدّم.`,
        `أمثلة: ${EXAMPLES.join('، ')}.`,
        'عند إتمام شهادة تستطيع معاينتها وتنزيلها صورةً أو طباعتها.',
        'بعض التقدّم يُحفظ على جهازك، فقد يظهر مختلفاً إذا دخلت من جهاز آخر.',
      ],
    },
    {
      id: 'quiz-certificates',
      icon: 'quiz',
      title: 'شهادتا السيرة والمعلومات العامة',
      items: [
        'تُكسبان من «تحدي معلومات إسلامية».',
        'الشهادة لا تُسحب منك بعد الحصول عليها.',
      ],
    },
    {
      id: 'frames',
      icon: 'frame',
      title: 'إطارات الإنجاز',
      items: [
        'شهادة السيرة تفتح «إطار السيرة النبوية الذهبي»، وشهادة المعلومات العامة تفتح «إطار الأسئلة العامة الملكي».',
        'اختر الإطار من «إطارات الإنجاز» في الإعدادات، أو اختر «بدون إطار».',
        'يظهر الإطار حول صورتك في لوحة المتصدرين، ومعه لون مميز لاسمك.',
      ],
    },
  ],
};
