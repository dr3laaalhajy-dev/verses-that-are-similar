/**
 * "المصحف والختمة": the Quran reading topic of "دليل متين".
 * Numbers come from the server rules in api/_lib/khatma.ts (pages, reading time, daily cap).
 */
import {
  KHATMA_DAILY_CAP, PAGE_READ_SECONDS, SHORT_PAGE_READ_SECONDS, SHORT_PAGES, TOTAL_PAGES,
} from '../../../api/_lib/khatma';
import type { GuideTopic } from './types';

const SHORT_COUNT = SHORT_PAGES.length === 2 ? 'لأول صفحتين' : `لأول ${SHORT_PAGES.length} صفحات`;

export const READING_GUIDE: GuideTopic = {
  id: 'reading',
  icon: 'mushaf',
  title: 'المصحف والختمة',
  subtitle: 'القراءة ومتابعة ختمتك',
  sections: [
    {
      id: 'mushaf',
      icon: 'mushaf',
      title: 'المصحف',
      items: [
        'افتح المصحف من المكتبة، أو من بطاقة «ورد التلاوة» في الرئيسية.',
        'تنقّل بالسورة أو بالجزء أو بالصفحة التالية والسابقة، وكبّر الصفحة أو صغّرها.',
        'زر «ملء الشاشة» يخفي كل شيء إلا الصفحة. اضغط خارج الآيات لإظهار الأزرار.',
        'زر السماعة أعلى المصحف يوقف صوت التقليب أو يشغّله، وزر القمر يبدّل بين الوضع الداكن والفاتح.',
        'اضغط على أي آية لترى تفسيرها ومتشابهاتها وتستمع إليها.',
        '«متابعة القراءة» في الرئيسية تعيدك إلى آخر صفحة قرأتها.',
      ],
    },
    {
      id: 'khatma',
      icon: 'pages',
      title: 'كيف تُحسب الختمة',
      items: [
        `الختمة تتابع الصفحات التي قرأتها من ${TOTAL_PAGES} صفحة، بأي ترتيب.`,
        `تُحسب الصفحة مقروءة إذا بقيت ظاهرة أمامك ${PAGE_READ_SECONDS} ثانية (${SHORT_PAGE_READ_SECONDS} ثانية ${SHORT_COUNT}).`,
        'إذا خرجت من التطبيق أو أطفأت الشاشة يتوقف العدّ، ويكمل عند عودتك.',
        'كل صفحة تُحسب مرة واحدة في الختمة.',
        `الحد ${KHATMA_DAILY_CAP} صفحة جديدة في اليوم (بالتوقيت العالمي)، وما زاد يُحسب في اليوم التالي.`,
      ],
    },
    {
      id: 'finish',
      icon: 'medal',
      title: 'إتمام الختمة',
      items: [
        `إذا أكملت ${TOTAL_PAGES} صفحة يزيد عدد ختماتك واحدة، وتبدأ ختمة جديدة.`,
        'يرى أصدقاؤك تقدّم ختمتك في ملفك الشخصي.',
      ],
    },
  ],
};
