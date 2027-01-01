/**
 * "المساعدة": the questions players ask most, each with a short answer. The long version is in "دليل متين"
 * (src/content/guide/). To add one: a line here. Numbers come from the rules, so an answer changes with them.
 */
import { ROOM_MIN_ACCURACY_FOR_CUP, ROOM_MIN_QUESTIONS_FOR_REWARDS, ROOM_CUP_MIN_PLAYERS } from '../../../api/_lib/roomRanking';
import { AWAY_NO_SCORE_MS } from '../../../api/_lib/roomRules';
import { STREAK_RESTORE_COST } from '../../../api/_lib/streakDay';
import type { GuideNeed } from '../guide/types';

export interface HelpQuestion {
  id: string;
  question: string;
  answer: string;
  /** Shown only while this is shown to the player. 'chat-switch': the chat is on, also for an account it is closed for. */
  needs?: GuideNeed | 'chat-switch';
}

const CUP_PCT = Math.round(ROOM_MIN_ACCURACY_FOR_CUP * 100);
const AWAY_SEC = Math.round(AWAY_NO_SCORE_MS / 1000);

export const HELP_QUESTIONS: readonly HelpQuestion[] = [
  {
    id: 'message-not-sent', needs: 'chat', question: 'لماذا لم تُرسل رسالتي؟',
    answer: 'الساعة بجانب الرسالة تعني أن الإنترنت مقطوع، وتُرسل وحدها عندما يعود. وإن ظهر «لم تُرسل» فاضغط «إعادة المحاولة».',
  },
  {
    id: 'chat-closed', needs: 'chat-switch', question: 'لماذا لا يفتح لي الشات؟',
    answer: 'الشات لمن عمره 13 سنة أو أكثر. من أجاب «لا» عن سؤال العمر يُغلق الشات في حسابه، ولا يتغير الجواب إلا من الإدارة.',
  },
  {
    id: 'add-friend', question: 'كيف أضيف صديقاً؟',
    answer: 'من «متين شات» اضغط الزر في الزاوية السفلية، ثم «إضافة صديق»، وابحث باسمه أو معرّفه. وإن ظهر لك زر «الأصدقاء» في الشريط العلوي بدل الشات فابحث من هناك.',
  },
  {
    id: 'delete-message', needs: 'chat', question: 'كيف أحذف رسالة أرسلتها بالخطأ؟',
    answer: 'اضغط عليها مطولاً واختر «حذف عند الطرفين»، خلال ساعة من إرسالها. بعد الساعة تستطيع حذفها من عندك فقط.',
  },
  {
    id: 'bad-player', question: 'أزعجني لاعب، ماذا أفعل؟',
    answer: 'افتح ملفه، ثم اختر الإبلاغ عنه أو حظره. وفي الشات اضغط على رسالته مطولاً واختر «إبلاغ عن الرسالة». لا يعرف أنك أبلغت.',
  },
  {
    id: 'streak-back', question: 'انكسرت سلسلتي، كيف أستعيدها؟',
    answer: `اضغط على الشعلة في اليوم نفسه، قبل منتصف الليل بتوقيت مكة. ثمن الاستعادة ${STREAK_RESTORE_COST} نقطة. لا تحل التحدي اليومي قبل استعادتها، فإن حللته بدأت سلسلة جديدة.`,
  },
  {
    id: 'day-start', question: 'متى يُفتح التحدي اليومي الجديد؟',
    answer: 'عند منتصف الليل بتوقيت مكة، وهو الموعد نفسه لكل اللاعبين.',
  },
  {
    id: 'points', question: 'كيف أجمع النقاط؟',
    answer: 'من التحدي اليومي، والهدية اليومية، وتحدي المهارات، وتحدي السرعة، والتحدي الجماعي. أما تحدي المعلومات الإسلامية فلا يضيف نقاطاً.',
  },
  {
    id: 'no-cup', question: 'كنت الأول في التحدي الجماعي، لماذا لم أحصل على كأس؟',
    answer: `للكأس شروط: ${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر، وأن يُنهي التحدي ${ROOM_CUP_MIN_PLAYERS} لاعبين على الأقل، وأن تكون دقتك ${CUP_PCT}% أو أكثر. وغرف «من أنا؟» لا تمنح كؤوساً.`,
  },
  {
    id: 'lost-question', question: 'لماذا لم تُحسب نقاط سؤال؟',
    answer: `إذا غادرت الشاشة أكثر من ${AWAY_SEC} ثوانٍ أثناء سؤال في التحدي الجماعي، لا تُحسب نقاط ذلك السؤال وحده.`,
  },
  {
    id: 'room-connection', question: 'انقطع الاتصال في التحدي الجماعي، ماذا أفعل؟',
    answer: 'ارجع إلى التطبيق عندما يعود الإنترنت. لا تُطرد ولا تُعتبر منسحباً، لكن السؤال الذي فاتك قد يُحسب بلا إجابة.',
  },
  {
    id: 'room-missing', question: 'لماذا لا أرى غرفة صديقي في القائمة؟',
    answer: 'لأنها بدأت، أو انتهت صلاحيتها. تبقى الغرفة في الانتظار 10 دقائق فقط.',
  },
  {
    id: 'password', question: 'كيف أغيّر كلمة المرور؟',
    answer: 'من «الإعدادات» اختر «كلمة المرور»، واكتب الحالية ثم الجديدة مرتين. الجديدة 6 أحرف على الأقل.',
  },
  {
    id: 'logged-out', question: 'لماذا خرج حسابي وحده؟',
    answer: 'لأنك دخلت به من جهاز آخر. الحساب يعمل على جهاز واحد، ونقاطك وكؤوسك محفوظة.',
  },
  {
    id: 'notifications', question: 'لماذا لا تصلني الإشعارات؟',
    answer: 'من «الإعدادات» افتح «إشعارات» وفعّلها على هذا الجهاز. وعلى الآيفون أضف التطبيق إلى الشاشة الرئيسية أولاً.',
  },
];
