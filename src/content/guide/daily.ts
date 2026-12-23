/**
 * "التحدي اليومي والسلسلة والهدية": the daily topic of "دليل متين".
 * Numbers come from the rules: api/_lib/streakDay.ts (Makkah days, the 30-day badge) and
 * src/utils/dailyChestChallenge.ts (gift points, lives, tasks).
 */
import { STREAK_BADGE_DAYS, STREAK_RESTORE_COST } from '../../../api/_lib/streakDay';
import {
  DAILY_CHEST_PRESETS, MAX_POINTS, MIN_POINTS, PENALTY_PER_RETRY,
} from '../../utils/dailyChestChallenge';
import type { GuideTopic } from './types';

const GIFT_LIVES = DAILY_CHEST_PRESETS[0]?.maxLives ?? 3;
const GIFT_EXAMPLE = DAILY_CHEST_PRESETS[0]?.title ?? '';

export const DAILY_GUIDE: GuideTopic = {
  id: 'daily',
  icon: 'flame',
  title: 'التحدي اليومي والسلسلة',
  subtitle: 'الشعلة اليومية والهدية اليومية',
  sections: [
    {
      id: 'daily-challenge',
      icon: 'calendar',
      title: 'التحدي اليومي',
      items: [
        'سؤال واحد من نوع إكمال الآية. تفتحه من زر الشعلة في الرئيسية.',
        'إذا أخطأت يُستبدل السؤال بسؤال جديد، وتحاول مرة أخرى بلا عقوبة.',
        'إذا أجبت صحيحاً تأخذ نقطة، وتزيد سلسلتك يوماً.',
        'تحدٍّ واحد في اليوم، وبعد حلّه يظهر لك موعد التحدي القادم.',
      ],
    },
    {
      id: 'streak',
      icon: 'flame',
      title: 'السلسلة (الشعلة)',
      items: [
        'كل يوم تحل فيه التحدي اليومي تزيد سلسلتك يوماً واحداً، مرة واحدة في اليوم.',
        'اليوم يبدأ وينتهي عند منتصف الليل بتوقيت مكة، وهو نفس الموعد لكل اللاعبين.',
        'إذا حللت تحدي الأمس ولم تحل تحدي اليوم بعد، فالشعلة في خطر: حلّه قبل منتصف الليل لتحافظ عليها.',
        'إذا مرّ يوم كامل دون أن تحل التحدي، تنكسر السلسلة وتبدأ من الصفر.',
        `إذا انكسرت السلسلة يمكنك استعادتها في اليوم نفسه حتى منتصف الليل بتوقيت مكة مقابل ${STREAK_RESTORE_COST} نقطة، ثم تكمل من نفس الرقم. إذا حللت التحدي اليومي قبل استعادتها تبدأ من جديد ولا تعود السلسلة القديمة.`,
        'اضغط على الشعلة لترى أيام أسبوعك والوقت المتبقي.',
      ],
    },
    {
      id: 'streak-badge',
      icon: 'medal',
      title: `وسام ${STREAK_BADGE_DAYS} يوماً`,
      items: [
        `يُمنح الوسام إذا وصلت سلسلتك إلى ${STREAK_BADGE_DAYS} يوماً متتالية.`,
        'يُحسب من أطول سلسلة وصلت إليها، فلا يضيع إذا انكسرت السلسلة بعد ذلك.',
      ],
    },
    {
      id: 'gift',
      icon: 'gift',
      title: 'الهدية اليومية',
      items: [
        `في الرئيسية صندوق «الهدية اليومية» فيه مهمة جديدة كل يوم، مثل: ${GIFT_EXAMPLE}.`,
        `لديك ${GIFT_LIVES} أرواح، وكل إجابة خاطئة تُفقدك روحاً. أكمل العدد المطلوب لتفتح الصندوق.`,
        `جائزة المحاولة الأولى ${MAX_POINTS} نقطة، وتنقص ${PENALTY_PER_RETRY} مع كل محاولة جديدة حتى ${MIN_POINTS} نقطة.`,
        'إذا نفدت أرواحك تستطيع إعادة المحاولة فوراً.',
      ],
    },
  ],
};
