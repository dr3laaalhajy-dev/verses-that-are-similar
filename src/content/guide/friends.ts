/** "الأصدقاء": the friends topic of "دليل متين" (FriendsModal, PublicProfileModal, room invites). */
import type { GuideTopic } from './types';

export const FRIENDS_GUIDE: GuideTopic = {
  id: 'friends',
  icon: 'invite',
  title: 'الأصدقاء',
  subtitle: 'أضف أصدقاءك وتحدَّهم',
  sections: [
    {
      id: 'add',
      icon: 'search',
      title: 'إضافة صديق',
      items: [
        'افتح «الأصدقاء» من الشريط العلوي.',
        'ابحث بالمعرّف الفريد أو بالاسم، ثم اضغط «إضافة صديق».',
        'معرّفك يظهر أعلى النافذة، أعطه لأصدقائك ليجدوك.',
      ],
    },
    {
      id: 'requests',
      icon: 'requests',
      title: 'طلبات الصداقة',
      items: [
        'تجد الطلبات التي وصلتك في «الطلبات الواردة»، فاختر «قبول» أو «رفض».',
      ],
    },
    {
      id: 'list',
      icon: 'profile',
      title: 'قائمة أصدقائي والملف الشخصي',
      items: [
        'في «أصدقائي» ترى من هو «متصل» الآن.',
        'اضغط على أي لاعب لترى ملفه: نقاطه وكؤوسه وسلسلته وشهاداته.',
      ],
    },
    {
      id: 'invite',
      icon: 'mail',
      title: 'دعوة صديق إلى تحدٍّ',
      items: [
        'من قاعة انتظار التحدي الجماعي تستطيع دعوة أصدقائك المتصلين الآن.',
        'تصل الدعوة إلى صديقك في التنبيهات (الجرس).',
      ],
    },
  ],
};
