/** The page inside the settings that an address asks for: /settings/<slug>, or the older /settings?page=<id>. */
import { REPORT_ID } from '../../api/_lib/reportReplyRules';
import { askPart } from './askedPart';
import { onAppRoute, settingsQuery } from './appRoute';

/** slug -> what SettingsView opens. Support and the dashboard have their own (supportStore.ts, adminSection.ts). */
export const SETTINGS_PLACES: Readonly<Record<string, { open: string; title: string }>> = {
  profile: { open: 'profile', title: 'البيانات الشخصية' },
  password: { open: 'password', title: 'كلمة المرور' },
  avatar: { open: 'avatar', title: 'صورة البروفايل' },
  frames: { open: 'frames', title: 'إطارات الصورة' },
  certificates: { open: 'certificates', title: 'إنجازاتي' },
  fonts: { open: 'fontSettings', title: 'إعدادات الخط' },
  notifications: { open: 'notifications', title: 'إشعارات' },
  blocked: { open: 'blocked', title: 'اللاعبون المحظورون' },
  'my-reports': { open: 'myReports', title: 'بلاغاتي' },
  guide: { open: 'guide', title: 'دليل متين' },
  'whats-new': { open: 'whatsNew', title: 'التحديثات الجديدة' },
  rate: { open: 'rate', title: 'تقييم التطبيق' },
  install: { open: 'install', title: 'تثبيت التطبيق' },
  privacy: { open: 'privacy', title: 'سياسة الخصوصية' },
  terms: { open: 'terms', title: 'شروط الاستخدام' },
};

/** 'guide:group' for a topic of the guide, 'myReports:<id>' for one report. null: the main list, or a page that somebody else opens. */
export function settingsPageOf(route: string): string | null {
  const query = settingsQuery(route);
  const asked = query?.get('page');
  if (!asked) return null;
  const place = Object.prototype.hasOwnProperty.call(SETTINGS_PLACES, asked) ? SETTINGS_PLACES[asked] : Object.values(SETTINGS_PLACES).find((p) => p.open === asked);
  if (!place) return null;
  const section = query?.get('section');
  if (place.open === 'myReports' && section && REPORT_ID.test(section)) return `myReports:${section.toLowerCase()}`;
  return place.open === 'guide' && section ? `guide:${section}` : place.open;
}

/** The address of a page that is open: 'main' is the list, and the dashboard has the one of adminSection.ts. */
export function settingsAddress(open: string): string {
  const slug = open === 'admin' ? 'admin' : Object.keys(SETTINGS_PLACES).find((s) => SETTINGS_PLACES[s].open === open);
  return slug ? `/settings/${slug}` : '/settings';
}

onAppRoute((route) => {
  const page = settingsPageOf(route);
  if (page) askPart('settings', page);
});
