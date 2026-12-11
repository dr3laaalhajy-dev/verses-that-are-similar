/**
 * "المكتبة": the library hub of "دليل متين" (LibraryHubPage).
 * The visual library is left out on purpose: its videos do not play yet.
 */
import type { GuideTopic } from './types';

export const LIBRARY_GUIDE: GuideTopic = {
  id: 'library',
  icon: 'library',
  title: 'المكتبة',
  subtitle: 'المصحف والأذكار والحديث والكتب',
  sections: [
    {
      id: 'mushaf',
      icon: 'mushaf',
      title: 'المصحف الشريف',
      items: [
        'القرآن الكريم كاملاً بالرسم العثماني. طريقة القراءة وحساب الختمة في قسم «المصحف والختمة».',
      ],
    },
    {
      id: 'adhkar',
      icon: 'sun',
      title: 'حصن المسلم',
      items: [
        'أذكار مقسّمة بالتصنيفات: أذكار اليوم، الصلاة والمساجد، التحصين والأدعية، المنزل، السفر، المناسبات.',
        'ابحث عن أي ذكر بكلمة منه.',
        'لكل ذكر عدد مرات تكراره وعدّاد، وزر لتصفير عدادات اليوم.',
      ],
    },
    {
      id: 'hadith',
      icon: 'hadith',
      title: 'الأربعون النووية',
      items: [
        'أحاديث الأربعين النووية، ومع كل حديث شرحه.',
      ],
    },
    {
      id: 'book',
      icon: 'book',
      title: 'كتاب المتشابهات',
      items: [
        'كتاب في ضبط الآيات المتشابهة الألفاظ، بفهرس تتنقل منه بين أبوابه.',
      ],
    },
    {
      id: 'encyclopedia',
      icon: 'globe',
      title: 'الموسوعة',
      items: [
        'اختر السورة والآية ونوع المحتوى: المتشابهات، التفاسير، معاني الكلمات، الإعراب، القراءات، أسباب النزول.',
        'المحتوى من موقع QuranPedia، فيحتاج اتصالاً بالإنترنت، وتستطيع فتحه في نافذة مستقلة.',
      ],
    },
  ],
};
