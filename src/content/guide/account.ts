/**
 * "الحساب والإعدادات": the settings topic of "دليل متين" (SettingsView).
 * The pictures count is imported; the password length and the 30 days between username changes
 * are checked against the server by tests/app-guide.test.ts.
 */
import { AVATAR_COUNT } from '../../../api/_lib/avatars';
import type { GuideTopic } from './types';

export const ACCOUNT_GUIDE: GuideTopic = {
  id: 'account',
  icon: 'settings',
  title: 'الحساب والإعدادات',
  subtitle: 'بياناتك وصورتك وأمان حسابك',
  sections: [
    {
      id: 'name',
      icon: 'user',
      title: 'الاسم واسم المستخدم',
      items: [
        'تغيّر اسمك الظاهر من «البيانات الشخصية»، ولا يُقبل اسم يستخدمه لاعب آخر.',
        'اسم المستخدم يمكن تغييره مرة كل 30 يوماً، ويطلب التطبيق تأكيدك قبل الحفظ.',
      ],
    },
    {
      id: 'password',
      icon: 'key',
      title: 'كلمة المرور',
      items: [
        'من «كلمة المرور»: اكتب كلمة المرور الحالية، ثم الجديدة مرتين.',
        'كلمة المرور الجديدة 6 أحرف على الأقل.',
      ],
    },
    {
      id: 'avatar',
      icon: 'image',
      title: 'صورة البروفايل',
      items: [
        'اضغط على صورتك في أعلى الإعدادات لتغييرها.',
        `اختر صورتك من ${AVATAR_COUNT} صورة جاهزة، أو اترك الحرف الأول من اسمك.`,
        'تظهر صورتك في المتصدرين والأصدقاء وغرف التحدي.',
      ],
    },
    {
      id: 'frames',
      icon: 'frame',
      title: 'إطارات الإنجاز',
      items: [
        'إطار يحيط بصورتك في لوحة المتصدرين، ويُفتح بشهادة من مسابقات المعلومات الإسلامية.',
        'تختار إطاراً مفتوحاً أو «بدون إطار» في أي وقت.',
      ],
    },
    {
      id: 'notifications',
      icon: 'bell',
      title: 'الإشعارات',
      items: [
        'فعّل الإشعارات على جهازك ليصلك التذكير بالأذكار والمسابقات.',
      ],
    },
    {
      id: 'privacy',
      icon: 'shield',
      title: 'الخصوصية والخروج',
      items: [
        'تجد سياسة الخصوصية وشروط الاستخدام في مجموعة «القانونية» في الإعدادات.',
        '«تسجيل الخروج» يخرجك من هذا الجهاز، وحسابك يبقى كما هو.',
      ],
    },
    {
      id: 'delete',
      icon: 'trash',
      title: 'حذف الحساب',
      items: [
        '«حذف الحساب نهائياً» يطلب كلمة المرور للتأكيد.',
        'يحذف نقاطك وكؤوسك وسجلاتك، ولا يمكن استرجاعها بعد الحذف.',
      ],
    },
  ],
};
