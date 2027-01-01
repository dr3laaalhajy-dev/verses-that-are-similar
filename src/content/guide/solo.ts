/**
 * "التحديات الفردية": skills, speed, Islamic quiz and the power-ups, as "دليل متين" explains them.
 * The audio challenge can be hidden by the founder's setting, so it is not described.
 * Speed times come from src/utils/challengeHelpers.ts. Power-up prices, the freeze time and the
 * per-room freeze limit live in api/1v1.ts (a server handler, not imported here):
 * tests/app-guide.test.ts checks the numbers below against it.
 */
import { getSpeedQuestionDuration } from '../../utils/challengeHelpers';
import type { GuideTopic } from './types';

const SPEED_EASY = getSpeedQuestionDuration({ level: 'easy' });
const SPEED_MEDIUM = getSpeedQuestionDuration({ level: 'medium' });
const SPEED_HARD = getSpeedQuestionDuration({ level: 'hard' });

export const SOLO_GUIDE: GuideTopic = {
  id: 'solo',
  icon: 'play',
  title: 'التحديات الفردية',
  subtitle: 'المهارات والسرعة والمعلومات الإسلامية',
  sections: [
    {
      id: 'skills',
      icon: 'target',
      title: 'تحدي المهارات',
      items: [
        'إكمال الآية: اختر التكملة الصحيحة من الخيارات.',
        'تحديد اسم السورة: اكتب أسماء السور التي وردت فيها الآية.',
        'قبل البدء تحدد صعوبة الأسئلة وعددها ونطاق الأجزاء أو السور.',
        'إكمال الآية: نقطة لكل إجابة صحيحة.',
        'اسم السورة: نقطة لكل سورة صحيحة، حتى 5 نقاط في السؤال الواحد. لا نقاط إضافية للسور خارج النطاق في اللعب الفردي.',
      ],
    },
    {
      id: 'speed',
      icon: 'speed',
      title: 'تحدي السرعة',
      items: [
        'نفس أسئلة المهارات، لكن لكل سؤال وقت محدد.',
        `الوقت حسب صعوبة السؤال: ${SPEED_EASY} ثوانٍ للسهل، و${SPEED_MEDIUM} ثانية للمتوسط، و${SPEED_HARD} ثانية للصعب.`,
        'إذا انتهى الوقت تُرسل إجابتك كما هي، وتُحسب النقاط مثل تحدي المهارات.',
      ],
    },
    {
      id: 'quiz',
      icon: 'quiz',
      title: 'تحدي المعلومات الإسلامية',
      items: [
        'اختر المجال ثم المستوى، وكل مجموعة 20 سؤالاً.',
        'تُفتح المجموعة التالية بعد إتمام التي قبلها.',
        'هذا التحدي للتعلّم: لا يضيف نقاطاً إلى رصيدك، ومنه تُكسب شهادتا السيرة النبوية والمعلومات العامة.',
      ],
    },
    {
      id: 'powerups',
      icon: 'store',
      title: 'المساعدات',
      items: [
        'في أسئلة الاختيار من متعدد يظهر «متجر المساعدات»، ومنه تشتري: تجميد الوقت بـ 30 نقطة، وحذف إجابتين بـ 50 نقطة. الثمن يُخصم من رصيدك.',
        'تبقى المساعدة محفوظة على جهازك حتى تستعملها.',
        'مساعدة واحدة فقط في كل سؤال.',
        'تجميد الوقت يوقف العدّاد 10 ثوانٍ، فيفيد في الأسئلة التي لها وقت. في الغرفة الجماعية 3 مرات على الأكثر.',
        'حذف إجابتين يحذف إجابتين خاطئتين (أو واحدة إذا كانت الخيارات ثلاثة)، ولا يعمل إذا كان في السؤال خياران فقط.',
      ],
    },
  ],
};
