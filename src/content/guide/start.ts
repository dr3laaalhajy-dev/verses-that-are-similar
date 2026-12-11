/**
 * "البداية": the first topic of "دليل متين" (account, moving around the app, one device).
 * The password length is the server rule (api/_lib/playerSecurity.ts) and the one-device rule is
 * api/_lib/playerSession.ts; those server files are not imported here (they load server-only
 * packages), so tests/app-guide.test.ts checks the numbers match them.
 */
import type { GuideTopic } from './types';

export const START_GUIDE: GuideTopic = {
  id: 'start',
  icon: 'home',
  title: 'البداية',
  subtitle: 'الحساب والتنقل داخل التطبيق',
  sections: [
    {
      id: 'register',
      icon: 'login',
      title: 'إنشاء حساب والدخول',
      items: [
        'اختر «ليس لدي حساب، إنشاء حساب جديد»، ثم اكتب اسمك الظاهر واسم المستخدم وكلمة المرور.',
        'اسم المستخدم فريد لك، يظهر بعد @، ولا يقبل المسافات ولا الرموز مثل الفاصلة والأقواس وعلامات التنصيص.',
        'كلمة المرور 6 أحرف على الأقل.',
        'إذا كان لديك حساب اختر «لدي حساب بالفعل؟ تسجيل الدخول»، وادخل باسم المستخدم أو الاسم.',
      ],
    },
    {
      id: 'navigation',
      icon: 'compass',
      title: 'التنقل في التطبيق',
      items: [
        'الشريط السفلي: الرئيسية، التحديات، المتصدرين، المكتبة، الإعدادات.',
        'الرئيسية: آية اليوم، مواقيت الصلاة والقبلة، الورد والختمة، الأذكار، التحدي اليومي والهدية اليومية.',
        'التحديات: التحدي الجماعي، التحدي اليومي، تحدي المهارات، تحدي السرعة، والمعلومات الإسلامية.',
        'المكتبة: المصحف، حصن المسلم، الأربعون النووية، كتاب المتشابهات، الموسوعة، المكتبة المرئية.',
        'الشريط العلوي: عن التطبيق، الوضع الداكن، التنبيهات، الأصدقاء، وملفك الشخصي.',
      ],
    },
    {
      id: 'device',
      icon: 'device',
      title: 'حساب واحد على جهاز واحد',
      items: [
        'إذا دخلت بحسابك من جهاز آخر، يُسجَّل خروجك من الجهاز الأول.',
        'نقاطك وكؤوسك محفوظة في حسابك، فتجدها على أي جهاز تدخل منه.',
      ],
    },
  ],
};
