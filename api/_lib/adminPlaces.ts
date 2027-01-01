/**
 * The sections of the admin dashboard that an address can open: /settings/admin/<slug>, and the older
 * /settings?page=admin&section=<slug>. One table for the dashboard, the list of places of a notification,
 * and the server, which refuses to send one of them to somebody who does not have it.
 * Pure: no database here (adminPlaceGuard.ts reads it).
 */
import { can, sectionsOf, PERMISSION_SECTIONS, type PermissionHolder, type PermissionSection } from './adminPermissions.js';

export interface AdminHolder extends PermissionHolder { canAddAdmins?: boolean }
export interface AdminPlace {
  slug: string;
  title: string;
  /** The tab of AdminDashboard.tsx. */
  tab: string;
  mayOpen: (admin: AdminHolder) => boolean;
}

const has = (section: PermissionSection, item: string) => (a: AdminHolder) =>
  a.role === 'FOUNDER' || (sectionsOf(a.role).some((s) => s.id === section) && can(a, section, item));
const hasAny = (section: PermissionSection) => (a: AdminHolder) =>
  (PERMISSION_SECTIONS.find((s) => s.id === section)?.items ?? []).some(([item]) => has(section, item)(a));
const founder = (a: AdminHolder) => a.role === 'FOUNDER';

export const ADMIN_PLACES: readonly AdminPlace[] = [
  { slug: 'similar', title: 'أسئلة المتشابهات', tab: 'STANDARD', mayOpen: has('questions', 'STANDARD') },
  { slug: 'completion', title: 'أسئلة تكملة الآية', tab: 'COMPLETION', mayOpen: has('questions', 'COMPLETION') },
  { slug: 'surah', title: 'أسئلة اسم السورة', tab: 'SURAH', mayOpen: has('questions', 'SURAH') },
  { slug: 'videos', title: 'المكتبة المرئية', tab: 'videos', mayOpen: has('questions', 'videos') },
  { slug: 'who-am-i', title: 'تحدي من أنا؟', tab: 'who_am_i', mayOpen: has('questions', 'who_am_i') },
  { slug: 'stats', title: 'الإحصائيات', tab: 'stats', mayOpen: hasAny('stats') },
  { slug: 'lost-streaks', title: 'السلاسل المنقطعة', tab: 'stats', mayOpen: (a) => hasAny('stats')(a) && has('users', 'streak')(a) },
  { slug: 'reports', title: 'بلاغات اللاعبين', tab: 'reports', mayOpen: has('reports', 'view') },
  { slug: 'question-reports', title: 'بلاغات الأسئلة', tab: 'question_reports', mayOpen: has('question_reports', 'view') },
  { slug: 'ratings', title: 'التقييم والملاحظات', tab: 'ratings', mayOpen: has('ratings', 'view') },
  { slug: 'support', title: 'محادثات الدعم', tab: 'support', mayOpen: has('support', 'view') },
  { slug: 'groups', title: 'بلاغات المجموعات', tab: 'groups', mayOpen: has('groups', 'view') },
  { slug: 'notifications', title: 'إرسال التنبيهات', tab: 'notifications', mayOpen: has('notifications', 'send') },
  { slug: 'users', title: 'إدارة المستخدمين', tab: 'users', mayOpen: (a) => founder(a) || (a.role === 'CO_FOUNDER' && a.canManageUsers) },
  { slug: 'admins', title: 'المشرفون', tab: 'admins', mayOpen: (a) => founder(a) || (a.role === 'CO_FOUNDER' && a.canAddAdmins === true) },
  { slug: 'testers', title: 'طلبات Google Play', tab: 'testers', mayOpen: founder },
  { slug: 'app-update', title: 'نظام تحديث التطبيق', tab: 'app_update', mayOpen: founder },
  { slug: 'whats-new', title: 'التحديثات الجديدة', tab: 'whats_new', mayOpen: founder },
  { slug: 'activity', title: 'سجل نشاط الإدارة', tab: 'activity', mayOpen: founder },
];

/** What an address asks of the dashboard: null when it is not one of its addresses. */
export function readAdminRoute(route: string): { place: AdminPlace | null } | null {
  const path = String(route || '').trim().replace(/^https?:\/\/[^/]+/i, '').replace(/^(?!\/)/, '/');
  const query = new URLSearchParams(path.includes('?') ? path.slice(path.indexOf('?')) : '');
  const [first, second, third] = path.split(/[?#]/)[0].split('/').filter(Boolean).map((s) => s.toLowerCase());
  let slug: string | null | undefined;
  if (first === 'admin') slug = second;
  else if (first === 'settings' && second === 'admin') slug = third;
  else if (first === 'settings' && query.get('page') === 'admin') slug = query.get('section');
  else return null;
  return { place: ADMIN_PLACES.find((p) => p.slug === slug) ?? null };
}
