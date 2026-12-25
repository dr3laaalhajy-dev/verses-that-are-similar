/**
 * The notifications that are only of use for a while, the automatic reminders and the room invitations, and
 * when they expire (expiresAt). The bell stops showing them, and the daily job (cleanup-deleted) deletes them.
 *  - adhkar, wird, Friday, room invitations, new messages in a group, a challenge card in it and requests to join it: 48 hours after they were created
 *  - an occasion ("tomorrow: ..."): at the end of the next day in Makkah, the day of the occasion
 *  - the streak ("before midnight"): at the end of the day it was sent, in Makkah
 *
 * The notifications table keeps no type, so a reminder is known by its whole text: exactly a title and a body
 * that the jobs below send, to everyone (the streak reminder: to one player). A room invitation holds two free
 * names, so it is known by the fixed start of both its title and its body, to one player; the three of the groups by
 * their exact title and the fixed words of the body (groupNotificationText.ts), to one player. Anything else never
 * expires: a text that is nearly the same, one an admin sent, a friend request, a reply to a report.
 * The texts are here, and the jobs send them from here. The last two are repeated from their own files, and
 * tests/daily-reminders.test.ts fails when they differ.
 *
 * Pure: the app uses it too.
 */
import { GROUP_CARD_TITLE, GROUP_MESSAGES_TITLE, GROUP_REQUESTS_TITLE, groupNamedIn } from './groupNotificationText.js';
import { addDays, streakDayOf, streakDayStart } from './streakDay.js';

export const REMINDER_LIFE_MS = 48 * 3600_000;

// نماذج أذكار الصباح مع الفضائل
export const MORNING_ADHKAR_TEMPLATES = [
  {
    title: 'أذكار الصباح | ابدأ يومك بحفظ الله',
    body: '«أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ» • أذكار الصباح حصنك الحصين وسبب لانشراح صدرك وتيسير يومك.'
  },
  {
    title: 'أشرقت أنوار الصباح | أذكار الصباح',
    body: '«اللَّهُمَّ بِكَ أَصْبَحْنَا وَبِكَ أَمْسَيْنَا» • من قالها حين يصبح كفاه الله ما أهمه وبارَك في رزقه.'
  },
  {
    title: 'حرز وبركة | أذكار الصباح',
    body: '«بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ» • من قالها ثلاثاً حين يصبح لم يضره شيء حتى يمسي.'
  },
  {
    title: 'سيد الاستغفار | أذكار الصباح',
    body: '«اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ» • من قالها موقناً بها حين يصبح فمات من يومه دخل الجنة.'
  }
];

// نماذج أذكار المساء مع الفضائل
export const EVENING_ADHKAR_TEMPLATES = [
  {
    title: 'أذكار المساء | حصنك ليلتك',
    body: '«أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ» • أقبل الليل فحصّن نفسك وأهلك بأذكار المساء لتنعم بالسكينة والأمان.'
  },
  {
    title: 'سكينة وطمأنينة | أذكار المساء',
    body: '«أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ» • من قالها ثلاثاً حين يمسي لم يضره مكروه في ليلته.'
  },
  {
    title: 'ختام اليوم بطاعة | أذكار المساء',
    body: '«اللَّهُمَّ مَا أَمْسَى بِي مِنْ نِعْمَةٍ فَمِنْكَ وَحْدَكَ» • من قالها حين يمسي فقد أدّى شكر ليلته.'
  },
  {
    title: 'أذكار المساء | حرز وأمان',
    body: '«حَسْبِيَ اللَّهُ لَا إِلَهَ إِلَّا هُوَ عَلَيْهِ تَوَكَّلْتُ» • من قالها سبع مرات حين يمسي كفاه الله ما أهمه.'
  }
];

// القالب الثابت ليوم الجمعة المبارك
export const FRIDAY_TEMPLATE = {
  title: 'يوم الجمعة المبارك',
  body: 'لا تنسَ قراءة سورة الكهف، والإكثار من الصلاة على النبي ﷺ، والدعاء في ساعة الاستجابة.'
};

export const WIRD_TITLE = 'حان وقت وردك القرآني اليومي';
export const wirdBody = (page: number | string, pages: number | string): string =>
  `وردك اليوم يبدأ من الصفحة ${page} (${pages} صفحات). انقر لفتح المصحف مباشرة والبدء في القراءة.`;
const WIRD_BODY = /^وردك اليوم يبدأ من الصفحة \d+ \(\d+ صفحات\)\. انقر لفتح المصحف مباشرة والبدء في القراءة\.$/;

/** formatStreakReminderCopy (cronStreak.ts). */
const STREAK_TITLE = 'لا تدع سلسلتك اليومية تنقطع';
const STREAK_BODY = /^لديك سلسلة (نشطة ليوم واحد، شارك في تحدي اليوم قبل منتصف الليل لتصل إلى يومين|مستمرة من \d+ (يومان|أيام|يوماً)، شارك في تحدي اليوم قبل منتصف الليل للحفاظ عليها)!$/;

/** The invitation to a room in the friend's bell (api/1v1.ts send-invite; the app wrote the same text before). */
const INVITE_TITLE = 'دعوة تحدي من ';
const INVITE_BODY = 'أرسل لك دعوة للانضمام إلى: ';
export const roomInviteText = (host: string, room: string): { title: string; body: string } =>
  ({ title: INVITE_TITLE + host, body: INVITE_BODY + room });

/** "غداً: ..." of cronOccasions.ts: the title and the virtue of each occasion of islamicOccasions.ts. */
const TOMORROW = 'غداً: ';
const OCCASIONS: ReadonlyArray<readonly [string, string]> = [
  ['صيام يوم الإثنين', 'كان النبي ﷺ يتحرى صيام الإثنين ويقول: «تُعرَضُ الأعمالُ يومَ الإثنين والخميسِ، فأُحِبُّ أن يُعرَضَ عملي وأنا صائمٌ».'],
  ['صيام يوم الخميس', 'يوم مبارك تُرفع فيه صحائف الأعمال الأسبوعية إلى رب العالمين، والصيام خير ما تُختم به الأعمال وتُعرض به.'],
  ['سُنن وفضائل يوم الجمعة', 'خير يوم طلعت عليه الشمس؛ فيه خُلق آدم وفيه أُدخل الجنة وفيه أُخرج منها، وفيه ساعة لا يوافقها عبد مسلم يسأل الله خيراً إلا أعطاه إياه.'],
  ['صيام الأيام البيض', 'وصية رسول الله ﷺ لأصحابه، والحسنة بعشر أمثالها؛ فصيام ثلاثة أيام من كل شهر يعادل صيام الشهر كله (30 يوماً)، فمن داوم عليها فكأنما صام الدهر كله.'],
  ['شهر رمضان المبارك', 'تُفتح فيه أبواب الجنان، وتُغلق أبواب النيران، وتُصفد الشياطين، وفيه ليلة القدر التي هي خير من ألف شهر.'],
  ['العشر الأواخر وليلة القدر', 'كان النبي ﷺ إذا دخلت العشر شد مئزره وأحيا ليله وأيقظ أهله طلباً لليلة القدر وغفراناً للذنوب.'],
  ['عيد الفطر المبارك', 'يوم شكره تعالى وإظهار الفرح بالهداية وإتمام الصيام: ﴿وَلِتُكْمِلُوا الْعِدَّةَ وَلِتُكَبِّرُوا اللَّهَ عَلَىٰ مَا هَدَاكُمْ﴾.'],
  ['صيام الست من شوال', 'رمضان بعشرة أشهر، وصيام ستة أيام بشهرين، فذلك صيام سنة كاملة، فمن حافظ عليها كُتب له صيام الدهر.'],
  ['عشر ذي الحجة', 'أقسم الله تعالى بها في سورة الفجر، والعمل فيها أعظم عند الله من الجهاد إلا من استُشهد ونفد ماله.'],
  ['صيام يوم عرفة', 'يوم مغفرة الذنوب والعتق من النيران وإجابة الدعاء؛ صيامه لغير الحاج يكفر خطايا عامين كاملين.'],
  ['عيد الأضحى المبارك (يوم النحر)', 'أعظم الأيام عند الله تعالى، فيه تُذبح الهدايا والأضاحي تقرباً إلى الله اقتداءً بسيدنا إبراهيم ومحمد عليهما الصلاة والسلام.'],
  ['أيام التشريق والذكر', 'أيام أكل وشرب وذكر لله تعالى؛ وهي الأيام المعدودات المذكورة في القرآن: ﴿وَاذْكُرُوا اللَّهَ فِي أَيَّامٍ مَّعْدُودَاتٍ﴾.'],
  ['صيام يوم عاشوراء وتاسوعاء', 'يوم عظيم ونافلة جليلة، يكفّر الله بصيامه ذنوب السنة الماضية كلها فضلاً منه وكرماً، ويُسن صيام تاسوعاء معه لمخالفة أهل الكتاب.'],
  ['شهر شعبان ورفع الأعمال', 'كان النبي ﷺ يكثر من صيام شعبان حتى قيل لا يفطر، وسُئل فقال: «ذاك شهر يغفل الناس عنه... وأحب أن يُرفع عملي وأنا صائم».'],
  ['شهر الله المحرم وبداية العام الهجري', 'شهر عظيم نسبه النبي ﷺ إلى الله تشريفاً له، وأخبر أن صيام التطوع فيه أفضل الصيام بعد شهر رمضان المبارك.'],
];

const key = (title: string, body: string): string => `${title}\n${body}`;
const TEXTS: ReadonlySet<string> = new Set(
  [...MORNING_ADHKAR_TEMPLATES, ...EVENING_ADHKAR_TEMPLATES, FRIDAY_TEMPLATE].map((t) => key(t.title, t.body)));
const OCCASION_TEXTS: ReadonlySet<string> = new Set(OCCASIONS.map(([title, virtue]) => key(TOMORROW + title, virtue)));

/** Finds every title that can expire in the database, and some others: isExpiredReminder decides. */
export const REMINDER_TITLE_FILTER = ['أذكار الصباح', 'أذكار المساء', FRIDAY_TEMPLATE.title, WIRD_TITLE, STREAK_TITLE, 'غداً', INVITE_TITLE.trim(), GROUP_MESSAGES_TITLE, GROUP_REQUESTS_TITLE, GROUP_CARD_TITLE]
  .map((part) => `title.like.*${part}*`).join(',');

/** The same texts were once sent with a small picture before or after them. */
const words = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').trim() : '';
const empty = (value: unknown): boolean => value === null || value === undefined || String(value).trim() === '';

/** Columns that not every database has: an admin sent it, so it never expires. */
const fromAdmin = (row: any): boolean =>
  !empty(row.sender_admin_id) || (!empty(row.sender_role) && !String(row.sender_role).startsWith('SYSTEM'));

type Kind = 'streak' | 'occasion' | 'text' | 'invite' | 'group';

/** Which of these a notification is; null for any other, which never expires. */
export function reminderKind(row: any): Kind | null {
  if (!row || fromAdmin(row)) return null;
  const toOne = !empty(row.receiver_id);
  if (toOne && String(row.title ?? '').startsWith(INVITE_TITLE) && String(row.body ?? '').startsWith(INVITE_BODY)) return 'invite';
  if (toOne && groupNamedIn(row.title, row.body)) return 'group';
  const title = words(row.title);
  const body = words(row.body);
  if (title === STREAK_TITLE) return toOne && STREAK_BODY.test(body) ? 'streak' : null;
  if (toOne || !empty(row.user_id)) return null;
  if (OCCASION_TEXTS.has(key(title, body))) return 'occasion';
  return TEXTS.has(key(title, body)) || (title === WIRD_TITLE && WIRD_BODY.test(body)) ? 'text' : null;
}

/** The first moment it is no longer shown; null when it never expires, or has no readable date. */
export function expiresAt(row: any): number | null {
  const sentAt = Date.parse(String(row?.created_at ?? ''));
  const kind = Number.isFinite(sentAt) ? reminderKind(row) : null;
  if (!kind) return null;
  if (kind === 'text' || kind === 'invite' || kind === 'group') return sentAt + REMINDER_LIFE_MS;
  return streakDayStart(addDays(streakDayOf(sentAt), kind === 'occasion' ? 2 : 1));
}

export function isExpiredReminder(row: any, now: number = Date.now()): boolean {
  const end = expiresAt(row);
  return end !== null && now >= end;
}
