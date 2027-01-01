/**
 * Pure notification route inference and user-preference filtering helpers.
 */
import {
  shouldSendAdhkarNotifications,
  shouldSendFriendNotifications,
  shouldSendOccasionsNotifications,
  shouldSendStreakNotifications,
} from './userPreferences';
import { isAdminGrantNotificationText } from './adminInviteMessage';
import { LOST_STREAKS_TARGET_URL, LOST_STREAKS_TITLE, STREAK_GIFT_TARGET_URL, STREAK_GIFT_TITLE } from '../../api/_lib/streakGift';
import { groupRouteOf, readGroupRoute } from '../../api/_lib/groupNotificationText';
import { MY_REPORTS_URL, REPORT_REPLY_TITLE } from '../../api/_lib/reportReplyRules';
import { SUPPORT_ADMIN_URL, SUPPORT_BACK_TITLE, SUPPORT_REQUEST_TITLE } from '../../api/_lib/supportText';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  target_url?: string | null;
  action_url?: string | null;
  route?: string | null;
  type?: string | null;
  sender_role?: string;
  sender_name?: string;
  metadata?: any;
  created_at: string;
  updated_at?: string;
  is_read?: boolean;
  user_id?: string | null;
  receiver_id?: string | null;
}

/**
 * Dynamically extracts or infers the destination route from notification fields or content.
 */
export const getNotificationTargetRoute = (item: NotificationItem): string | null => {
  const explicitRoute =
    item.route ||
    item.action_url ||
    item.target_url ||
    item.metadata?.route ||
    item.metadata?.action_url ||
    item.metadata?.target_url ||
    null;

  const titleText = (item.title || '').trim();
  const bodyText = (item.body || '').trim();
  const typeText = (item.type || item.metadata?.type || '').trim();
  const fullContent = `${titleText} ${bodyText} ${typeText}`.toLowerCase();

  if (explicitRoute && typeof explicitRoute === 'string' && explicitRoute.trim()) {
    const trimmed = explicitRoute.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;

    if (
      trimmed.includes('/morning') ||
      trimmed.includes('/evening') ||
      trimmed.includes('category=') ||
      trimmed.includes('type=')
    ) {
      return trimmed;
    }

    if (
      trimmed === '/adhkar' ||
      trimmed === '/library/adhkar' ||
      trimmed === 'adhkar' ||
      trimmed === '/adhkar/' ||
      trimmed === '/library/adhkar/'
    ) {
      if (fullContent.includes('صباح') || fullContent.includes('morning')) return '/library/adhkar/morning';
      if (fullContent.includes('مساء') || fullContent.includes('evening')) return '/library/adhkar/evening';
      if (fullContent.includes('نوم') || fullContent.includes('sleep')) return '/library/adhkar/hisn_2';
      if (fullContent.includes('استيقاظ') || fullContent.includes('waking')) return '/library/adhkar/hisn_3';
      if (fullContent.includes('بعد الصلاة') || fullContent.includes('الصلاة')) return '/library/adhkar/hisn_27';
      return '/library/adhkar';
    }

    return trimmed;
  }

  // Before the words below: the name of a group can hold any of them
  const ofGroup = groupRouteOf(titleText, bodyText);
  if (ofGroup) return ofGroup;
  // Before the words below too: a reply can say "سورة". The number of the report may follow the title
  if (/^( #\d+)?$/.test(titleText.replace(REPORT_REPLY_TITLE, '')) && titleText.startsWith(REPORT_REPLY_TITLE)) return MY_REPORTS_URL;
  if (titleText === STREAK_GIFT_TITLE) return STREAK_GIFT_TARGET_URL;
  if (titleText === LOST_STREAKS_TITLE) return LOST_STREAKS_TARGET_URL;
  if (titleText === SUPPORT_REQUEST_TITLE || titleText === SUPPORT_BACK_TITLE) return SUPPORT_ADMIN_URL;
  if (fullContent.includes('أذكار الصباح') || fullContent.includes('اذكار الصباح') || (fullContent.includes('صباح') && fullContent.includes('أذكار'))) {
    return '/library/adhkar/morning';
  }
  if (fullContent.includes('أذكار المساء') || fullContent.includes('اذكار المساء') || (fullContent.includes('مساء') && fullContent.includes('أذكار'))) {
    return '/library/adhkar/evening';
  }
  if (fullContent.includes('أذكار النوم') || fullContent.includes('اذكار النوم')) return '/library/adhkar/hisn_2';
  if (fullContent.includes('أذكار الاستيقاظ') || fullContent.includes('اذكار الاستيقاظ')) return '/library/adhkar/hisn_3';
  if (fullContent.includes('أذكار بعد الصلاة') || fullContent.includes('أذكار الصلاة')) return '/library/adhkar/hisn_27';
  if (fullContent.includes('أذكار') || fullContent.includes('اذكار') || fullContent.includes('حصن المسلم')) {
    return '/library/adhkar';
  }
  if (fullContent.includes('مصحف') || fullContent.includes('القرآن الكريم') || fullContent.includes('سورة')) {
    return '/mushaf';
  }
  if (fullContent.includes('حديث') || fullContent.includes('أحاديث') || fullContent.includes('النووية')) {
    return '/hadith';
  }
  if (fullContent.includes('friend_request') || fullContent.includes('طلب صداقة جديد')) {
    return '/friends?tab=requests';
  }
  if (fullContent.includes('friend_accepted') || fullContent.includes('قبول طلب الصداقة')) {
    return '/friends';
  }
  if (fullContent.includes('streak_reminder') || fullContent.includes('سلسلتك اليومية')) {
    return '/?streak=1';
  }
  if (fullContent.includes('متصدرين') || fullContent.includes('لوحة الشرف') || fullContent.includes('الترتيب')) {
    return '/leaderboard';
  }
  if (isAdminGrantNotificationText(item)) {
    return '/settings?page=admin';
  }
  if (
    fullContent.includes('occasion_reminder') ||
    fullContent.includes('مواسم الطاعات') ||
    fullContent.includes('صيام يوم الخميس') ||
    fullContent.includes('صيام يوم الإثنين') ||
    fullContent.includes('الأيام البيض') ||
    fullContent.includes('يوم عرفة') ||
    fullContent.includes('عاشوراء') ||
    fullContent.includes('الست من شوال') ||
    fullContent.includes('عشر ذي الحجة') ||
    fullContent.includes('أيام التشريق') ||
    fullContent.includes('ليلة القدر') ||
    fullContent.includes('عيد الفطر') ||
    fullContent.includes('عيد الأضحى') ||
    fullContent.includes('شهر رمضان') ||
    fullContent.includes('شعبان') ||
    fullContent.includes('يوم الجمعة')
  ) {
    if (fullContent.includes('الخميس')) return '/occasions?occasion=thursday';
    if (fullContent.includes('الإثنين') || fullContent.includes('الاثنين')) return '/occasions?occasion=monday';
    if (fullContent.includes('الجمعة')) return '/occasions?occasion=friday';
    if (fullContent.includes('البيض')) return '/occasions?occasion=white-days';
    if (fullContent.includes('عرفة')) return '/occasions?occasion=arafah';
    if (fullContent.includes('عاشوراء')) return '/occasions?occasion=ashura';
    if (fullContent.includes('شوال')) return '/occasions?occasion=shawwal-six';
    if (fullContent.includes('ذي الحجة')) return '/occasions?occasion=dhul-hijjah';
    if (fullContent.includes('التشريق')) return '/occasions?occasion=tashreeq';
    if (fullContent.includes('القدر')) return '/occasions?occasion=laylat-qadr';
    if (fullContent.includes('عيد الفطر')) return '/occasions?occasion=eid-fitr';
    if (fullContent.includes('عيد الأضحى')) return '/occasions?occasion=eid-adha';
    if (fullContent.includes('رمضان')) return '/occasions?occasion=ramadan-start';
    if (fullContent.includes('شعبان')) return '/occasions?occasion=shaban';
    return '/occasions';
  }

  return null;
};

export function isNotificationAllowedByPreferences(
  item: NotificationItem,
  prefs: {
    notificationsEnabled?: boolean;
    adhkarNotifications?: boolean;
    occasionsNotifications?: boolean;
    streakNotifications?: boolean;
    friendNotifications?: boolean;
  } | null | undefined
): boolean {
  const route = getNotificationTargetRoute(item) || '';
  const typeText = `${item.type || ''} ${item.metadata?.type || ''}`.toLowerCase();
  const isAdhkar =
    route.includes('/adhkar') ||
    typeText.includes('morning_adhkar') ||
    typeText.includes('evening_adhkar');
  if (isAdhkar && !shouldSendAdhkarNotifications(prefs)) return false;

  const isOccasion =
    route.includes('/occasions') ||
    typeText.includes('occasion_reminder') ||
    typeText.includes('friday_cron');
  if (isOccasion && !shouldSendOccasionsNotifications(prefs)) return false;

  const isStreak =
    route.includes('streak=1') ||
    route.includes('/streak') ||
    typeText.includes('streak_reminder');
  // A streak given back by the admin (gift=1) is not a reminder.
  if (isStreak && !route.includes('gift=1') && !shouldSendStreakNotifications(prefs)) return false;

  const isFriend =
    route.includes('/friends') ||
    readGroupRoute(route) !== null ||
    typeText.includes('friend_request') ||
    typeText.includes('friend_accepted');
  if (isFriend && !shouldSendFriendNotifications(prefs)) return false;

  return true;
}
