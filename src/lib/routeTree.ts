/**
 * The names of the places of the app, as the admin chooses them for a notification: a tree that follows the
 * address, one step after each "/". What each address opens is in appPlaces.ts; a test keeps the two together.
 */
import { ADMIN_PLACES } from '../../api/_lib/adminPlaces';
import { ALL_QURAN_SURAHS } from '../../api/_lib/quranScope';
import { GUIDE_TOPICS } from '../content/guide';
import { alabbadBook } from '../data/alabbadBook';
import { islamicCategoriesList } from '../data/islamicCategories';
import { INITIAL_ISLAMIC_VIDEOS, VIDEO_CATEGORIES } from '../data/islamicVideosData';
import { adhkarData } from '../services/AdhkarRepository';
import { HADITHS } from '../services/HadithRepository';
import { normalizeArabicWords } from '../utils/normalizeArabic';
import { HELP_VIDEOS } from '../content/help/videos';
import { PLAYER_CODE, pathOf, readPlace } from './appPlaces';
import { SETTINGS_PLACES } from './settingsPage';

export type HiddenKey = 'hideAudioChallenge' | 'hideCompletionChallenge' | 'hideSurahChallenge' | 'hideIslamicVideos' | 'hideCity' | 'hideGroupChallenge' | 'hideChat';
export interface RouteNode {
  /** What is written between two "/". */
  seg: string;
  label: string;
  /** The places inside it. */
  inside?: () => RouteNode[];
  /** Only a step on the way: it opens nothing by itself. */
  isStep?: boolean;
  /** The switch that hides it from the players. */
  hiddenBy?: HiddenKey;
  /** Inside the dashboard: only for the admins who have it. */
  isAdmin?: boolean;
}
export interface RouteChoice extends RouteNode { path: string }

const once = <T,>(make: () => T) => { let made: T | undefined; return () => (made ??= make()); };
const leaf = (seg: string | number, label: string, more: Partial<RouteNode> = {}): RouteNode => ({ seg: String(seg), label, ...more });
const branch = (seg: string, label: string, inside: () => RouteNode[], more: Partial<RouteNode> = {}): RouteNode => ({ seg, label, inside: once(inside), ...more });

const OCCASIONS: Array<[string, string]> = [
  ['monday', 'صيام يوم الإثنين'], ['thursday', 'صيام يوم الخميس'], ['friday', 'سنن وفضائل يوم الجمعة'], ['white-days', 'صيام الأيام البيض'],
  ['ramadan-start', 'شهر رمضان المبارك'], ['laylat-qadr', 'العشر الأواخر وليلة القدر'], ['eid-fitr', 'عيد الفطر'], ['shawwal-six', 'الست من شوال'],
  ['dhul-hijjah', 'عشر ذي الحجة'], ['arafah', 'يوم عرفة'], ['eid-adha', 'عيد الأضحى'], ['tashreeq', 'أيام التشريق'],
  ['ashura', 'عاشوراء وتاسوعاء'], ['shaban', 'شهر شعبان'], ['muharram', 'شهر المحرم'],
];

const skillModes = () => [
  leaf('audio', 'التحدي الصوتي', { hiddenBy: 'hideAudioChallenge' }),
  leaf('complete', 'إكمال الآية', { hiddenBy: 'hideCompletionChallenge' }),
  leaf('surah', 'تحديد اسم السورة', { hiddenBy: 'hideSurahChallenge' }),
];

/** The list of adhkar, as AdhkarPage shows it. */
const adhkar = () => Object.values(adhkarData)
  .filter((c) => c.id !== 'hisn_1' && !c.id.startsWith('hisn_1_') && !c.id.includes('_morning') && !c.id.includes('_evening') && c.title !== 'أذكار الصباح والمساء')
  .map((c) => leaf(c.id, c.title));

export const ROUTE_TREE: readonly RouteNode[] = [
  leaf('home', 'الرئيسية'),
  branch('mushaf', 'المصحف الشريف', () => [
    branch('surah', 'سورة، من أولها', () => ALL_QURAN_SURAHS.map((s) => leaf(s.id, `سورة ${s.name}`)), { isStep: true }),
    branch('page', 'صفحة برقمها', () => Array.from({ length: 604 }, (_, i) => leaf(i + 1, `صفحة ${i + 1}`)), { isStep: true }),
  ]),
  branch('library', 'المكتبة', () => [
    branch('adhkar', 'أذكار المسلم', adhkar),
    branch('hadith', 'الأربعون النووية', () => HADITHS.map((h) => leaf(h.id, h.title))),
    branch('book', 'كتاب المتشابهات', () => alabbadBook.map((c) => leaf(c.id, c.title))),
    branch('encyclopedia', 'موسوعة القرآن', () => [
      leaf('similar', 'المتشابهات القرآنية'), leaf('tafsir', 'التفاسير المعتمدة'), leaf('meanings', 'معاني الكلمات'),
      leaf('e3rab', 'إعراب الآيات'), leaf('qiraat', 'القراءات القرآنية'), leaf('asbab', 'أسباب النزول'),
    ]),
    branch('videos', 'المكتبة المرئية', () => VIDEO_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
      branch(c.id, c.name, () => INITIAL_ISLAMIC_VIDEOS.filter((v) => v.category === c.id).map((v) => leaf(v.id, v.title, { hiddenBy: 'hideIslamicVideos' })), { hiddenBy: 'hideIslamicVideos' })
    )), { hiddenBy: 'hideIslamicVideos' }),
  ]),
  branch('challenges', 'التحديات', () => [
    branch('skills', 'تحدي المهارات', skillModes),
    branch('speed', 'تحدي السرعة', skillModes),
    branch('quiz', 'تحدي معلومات إسلامية', () => islamicCategoriesList.map((c) => leaf(c.id, c.title))),
    branch('groups', 'التحدي الجماعي', () => [leaf('new', 'إنشاء غرفة', { hiddenBy: 'hideGroupChallenge' })], { hiddenBy: 'hideGroupChallenge' }),
    leaf('city', 'المدينة', { hiddenBy: 'hideCity' }),
  ]),
  leaf('leaderboard', 'المتصدرون'),
  leaf('streak', 'الستريك'),
  leaf('level', 'مستواي في الحفظ'),
  leaf('week', 'ملخص أسبوعي'),
  branch('help', 'المساعدة', () => [leaf('questions', 'الأسئلة المتكررة'), 
    branch('videos', 'فيديوهات الشرح', () => HELP_VIDEOS.map((v) => leaf(v.id, v.title, v.needs ? { hiddenBy: 'hideChat' } : {}))),
    leaf('guide', 'دليل متين'),
  ]),
  branch('occasions', 'مواسم الطاعات', () => OCCASIONS.map(([id, name]) => leaf(id, name))),
  branch('friends', 'الأصدقاء', () => [leaf('requests', 'طلبات الصداقة')]),
  branch('chat', 'متين شات', () => [
    leaf('requests', 'طلبات الصداقة والدعوات'), leaf('new', 'محادثة جديدة'), leaf('group', 'المجموعات'), leaf('settings', 'إعدادات الشات'),
  ], { hiddenBy: 'hideChat' }),
  branch('settings', 'الإعدادات', () => [
    ...Object.entries(SETTINGS_PLACES).map(([slug, p]) => (
      slug === 'guide' ? branch(slug, p.title, () => GUIDE_TOPICS.map((t) => leaf(t.id, t.title))) : leaf(slug, p.title)
    )),
    leaf('support', 'الدعم'),
    branch('admin', 'لوحة الإدارة', () => ADMIN_PLACES.map((p) => leaf(p.slug, p.title, { isAdmin: true })), { isAdmin: true }),
  ]),
];

const words = (text: string) => normalizeArabicWords(text).join(' ');
const isArabic = (text: string) => /[\u0600-\u06FF]/.test(text);
const westernDigits = (text: string) => text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
const LIMIT = 60;

/** The tree with the players the admin can choose, inside the chat: each by the code that never changes. */
export function routeTreeWith(players: ReadonlyArray<{ name?: string; username?: string; uniquePlayerId?: string }>): readonly RouteNode[] {
  const people = players.filter((p) => PLAYER_CODE.test(p.uniquePlayerId || ''))
    .map((p) => leaf(p.uniquePlayerId!, `محادثة مع ${p.name || p.username || p.uniquePlayerId}`));
  return ROUTE_TREE.map((n) => (n.seg === 'chat' ? { ...n, inside: once(() => [...n.inside!(), ...people]) } : n));
}

/** The place an address of the tree names, or null. */
export function findRoute(route: string, tree: readonly RouteNode[] = ROUTE_TREE): RouteChoice | null {
  const segs = pathOf(route).split('/').filter(Boolean);
  let list: readonly RouteNode[] = tree;
  let found: RouteNode | undefined;
  for (const seg of segs) {
    found = list.find((n) => n.seg.toLowerCase() === seg.toLowerCase());
    if (!found) return null;
    list = found.inside?.() ?? [];
  }
  return found ? { ...found, path: `/${segs.join('/')}` } : null;
}

/** All the names on the way to it: "الإعدادات، دليل متين". */
export function routeTitle(route: string, tree: readonly RouteNode[] = ROUTE_TREE): string | null {
  const segs = pathOf(route).split('/').filter(Boolean);
  const names = segs.map((_, i) => findRoute(segs.slice(0, i + 1).join('/'), tree)?.label);
  return names.length && names.every(Boolean) ? names.join('، ') : null;
}

function searchAll(tree: readonly RouteNode[], matches: (n: RouteNode) => boolean, under = ''): RouteChoice[] {
  const out: RouteChoice[] = [];
  for (const n of tree) {
    const path = `${under}/${n.seg}`;
    if (matches(n)) out.push({ ...n, path });
    if (n.inside) out.push(...searchAll(n.inside(), matches, path));
  }
  return out;
}

/**
 * What is shown while the admin writes: "s" -> settings; "settings/" -> what is inside it; an Arabic word -> every
 * place with that name, or only those inside the part already written.
 */
export function suggestRoutes(text: string, tree: readonly RouteNode[] = ROUTE_TREE): RouteChoice[] {
  const typed = westernDigits(text.trim()).replace(/^\/+/, '');
  const cut = typed.lastIndexOf('/');
  const before = cut < 0 ? '' : typed.slice(0, cut);
  const last = typed.slice(cut + 1).trim().toLowerCase();
  const parent = before ? findRoute(before, tree) : null;
  if (before && !parent) return [];
  const list = parent ? parent.inside?.() ?? [] : tree;
  const under = parent ? parent.path : '';
  const here = (nodes: readonly RouteNode[]) => nodes.map((n) => ({ ...n, path: `${under}/${n.seg}` }));
  if (!last) return here(list).slice(0, LIMIT);
  if (isArabic(last)) {
    const asked = words(last);
    return asked ? searchAll(list, (n) => words(n.label).includes(asked), under).sort((a, b) => a.path.split('/').length - b.path.split('/').length).slice(0, LIMIT) : [];
  }
  const starts = here(list.filter((n) => n.seg.toLowerCase().startsWith(last)));
  return (starts.length || parent ? starts : searchAll(list, (n) => n.seg.toLowerCase().startsWith(last))).slice(0, LIMIT);
}

/** Why this address cannot be sent, or null. A link to another site is as before: the bell opens it. */
export function routeProblem(route: string, tree: readonly RouteNode[] = ROUTE_TREE): string | null {
  const asked = route.trim();
  if (!asked || /^https?:\/\//i.test(asked)) return null;
  if (findRoute(asked, tree)?.isStep) return 'أكمل الاختيار: هذا قسم، اختر مكاناً داخله.';
  if (/^\/?room(\/|$)/i.test(asked) || readPlace(asked) === null) return 'هذا المكان غير موجود في التطبيق. اختر مكاناً من القائمة.';
  // A place of the tree that was misspelled: /settings/notificatons. The older addresses with "?" are understood
  if (!asked.includes('?') && pathOf(asked).split('/').filter(Boolean).length > 1 && !findRoute(asked, tree) && !/^\/?(adhkar|chat|hadith|settings\/my-reports)\//i.test(asked)) {
    return 'هذا المكان غير موجود في التطبيق. اختر مكاناً من القائمة.';
  }
  return null;
}
