/**
 * "النقاط والكؤوس والترتيب": where points and cups come from and how the leaderboard is ordered.
 * Cup numbers are imported from api/_lib/roomRanking.ts. The leaderboard weights
 * (api/_lib/ranking.ts) are not described: only what the order depends on.
 * Room answer points reach the balance through addPoint (AppContext) -> /api/player-score;
 * the place bonus and, with the same condition, the speed / first finish / mastery bonuses
 * (balanceBonus) through grantRoomReward (api/1v1.ts).
 */
import {
  ROOM_BONUS_MIN_PLAYERS, ROOM_CUP_MIN_PLAYERS, ROOM_MIN_ACCURACY_FOR_CUP,
  ROOM_MIN_QUESTIONS_FOR_REWARDS, ROOM_RANK_BONUS,
} from '../../../api/_lib/roomRanking';
import { MAX_POINTS as GIFT_MAX_POINTS } from '../../utils/dailyChestChallenge';
import type { GuideTopic } from './types';

const [BONUS_1, BONUS_2, BONUS_3] = ROOM_RANK_BONUS;
const CUP_PCT = Math.round(ROOM_MIN_ACCURACY_FOR_CUP * 100);

export const POINTS_GUIDE: GuideTopic = {
  id: 'points',
  icon: 'cup',
  title: 'النقاط والكؤوس والترتيب',
  subtitle: 'كيف تجمع النقاط والكؤوس وكيف يُرتَّب المتصدرون',
  sections: [
    {
      id: 'earn',
      icon: 'coins',
      title: 'من أين تأتي النقاط؟',
      items: [
        'التحدي اليومي: نقطة عند الحل.',
        'تحدي المهارات وتحدي السرعة: حسب نوع السؤال (انظر «التحديات الفردية»).',
        `الهدية اليومية: حتى ${GIFT_MAX_POINTS} نقطة.`,
        'التحدي الجماعي: نقاط إجاباتك الصحيحة تُضاف إلى رصيدك أثناء اللعب.',
        `مكافأة المراكز في التحدي الجماعي +${BONUS_1} و+${BONUS_2} و+${BONUS_3} تُضاف إلى رصيدك إذا أنهى ${ROOM_BONUS_MIN_PLAYERS} لاعبين أو أكثر.`,
        `بونص السرعة والإنهاء الأول والتمكّن في الغرفة تُضاف إلى رصيدك أيضاً مع مكافأة المراكز وبشرطها: أن يُنهي ${ROOM_BONUS_MIN_PLAYERS} لاعبين أو أكثر، وأن يكون في الغرفة ${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر. دون ذلك تُحسب في ترتيب الغرفة فقط.`,
        'تحدي المعلومات الإسلامية لا يضيف نقاطاً.',
      ],
    },
    {
      id: 'spend',
      icon: 'store',
      title: 'أين تُصرف النقاط؟',
      items: [
        'في شراء المساعدات من «متجر المساعدات»، والثمن يُخصم من رصيدك.',
      ],
    },
    {
      id: 'cups',
      icon: 'cup',
      title: 'الكؤوس',
      items: [
        'الكؤوس تأتي من التحدي الجماعي فقط.',
        `كأس واحد لصاحب أعلى نقاط في الغرفة، بشرط: ${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر، وألّا يقل عدد من أنهوا التحدي عن ${ROOM_CUP_MIN_PLAYERS}، وأن تحصل على ${CUP_PCT}% على الأقل بشكل صحيح.`,
        'التفاصيل كاملة في «دليل التحدي الجماعي».',
      ],
    },
    {
      id: 'leaderboard',
      icon: 'ranking',
      title: 'لوحة المتصدرين',
      items: [
        'تعرض أفضل 10 لاعبين: النقاط والكؤوس والشعلات، وترى ترتيبك أنت أيضاً.',
        'الترتيب يعتمد على نقاطك وكؤوسك وسلسلتك.',
        'عند التساوي يتقدّم الأكثر كؤوساً، ثم الأطول سلسلة، ثم الأكثر نقاطاً.',
      ],
    },
  ],
};
