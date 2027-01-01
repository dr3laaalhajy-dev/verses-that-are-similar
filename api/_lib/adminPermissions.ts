/**
 * What the founder lets one admin see and do, section by section (admins.permissions, SQL 28).
 * Pure: the server decides with it, and the dashboard draws with it.
 *   { stats: ['rooms'], users: ['points'] }: only these of the two sections; a section not named: all of it.
 *   null: all of every section the role has, as before SQL 28.
 *   room_details, support and groups are the exceptions: they show what players answered or wrote, so only a tick
 *   gives them. support is also the one section beside the questions that a plain ADMIN can be given.
 * The role comes first, as before: this only takes away. "إدارة المستخدمين" also needs canManageUsers.
 */
export type PermissionSection = 'users' | 'stats' | 'room_details' | 'reports' | 'question_reports' | 'ratings' | 'support' | 'groups' | 'notifications' | 'questions' | 'admins';

export const PERMISSION_SECTIONS: ReadonlyArray<{ id: PermissionSection; title: string; items: ReadonlyArray<readonly [string, string]> }> = [
  { id: 'users', title: 'إدارة المستخدمين', items: [
    ['points', 'تعديل النقاط'], ['cups', 'تعديل الكؤوس'], ['name', 'تغيير الاسم'], ['username', 'تغيير اسم المستخدم'],
    ['streak', 'استعادة الستريك'], ['password', 'تغيير كلمة المرور'], ['block', 'الحظر وإلغاؤه'], ['delete', 'حذف الحساب'],
  ] },
  { id: 'stats', title: 'الإحصائيات', items: [
    ['players', 'اللاعبون والنشاط'], ['streaks', 'الستريك والتحدي اليومي'], ['rooms', 'التحديات الجماعية'], ['reports', 'البلاغات وسرعة الرد'],
    ['ratings', 'تقييم التطبيق'], ['balances', 'أرصدة النقاط'], ['admins', 'عدد المشرفين'],
  ] },
  { id: 'room_details', title: 'قائمة التحديات وإجابات اللاعبين', items: [['view', 'مشاهدة كل تحدٍّ: أسماء لاعبيه وإجاباتهم']] },
  { id: 'reports', title: 'بلاغات اللاعبين', items: [['view', 'مشاهدة البلاغات'], ['handle', 'المراجعة والرد']] },
  { id: 'question_reports', title: 'بلاغات الأسئلة', items: [['view', 'مشاهدة البلاغات'], ['handle', 'المراجعة والرد']] },
  { id: 'ratings', title: 'التقييم والملاحظات', items: [['view', 'مشاهدة التقييمات'], ['handle', 'تعليمها كمُراجعة']] },
  { id: 'support', title: 'محادثات الدعم', items: [['view', 'مشاهدة الطلبات ومحادثاته'], ['handle', 'القبول والرد والإغلاق']] },
  { id: 'groups', title: 'المجموعات وبلاغاتها', items: [['view', 'مشاهدة البلاغات والدليل'], ['handle', 'الرد والإغلاق وإيقاف المجموعة']] },
  { id: 'notifications', title: 'إرسال التنبيهات', items: [['send', 'إرسال التنبيهات وإدارة ما أرسله']] },
  { id: 'questions', title: 'الأسئلة والتحديات', items: [
    ['STANDARD', 'قسم المتشابهات'], ['COMPLETION', 'قسم تكملة الآية'], ['SURAH', 'قسم اسم السورة'], ['videos', 'المكتبة المرئية'], ['who_am_i', 'تحدي من أنا؟'],
    ['add', 'إضافة الأسئلة'], ['edit', 'تعديل الأسئلة'], ['delete', 'حذف الأسئلة'],
  ] },
];

/**
 * A co-founder who may add another co-founder: the founder's tick alone, never passed on. Kept with the permissions
 * (no column of its own) and drawn as a switch, so it is not one of the sections above.
 */
const ADD_CO_FOUNDER = 'co_founder';
export const canAddCoFounder = (admin: PermissionHolder): boolean => can(admin, 'admins', ADD_CO_FOUNDER);
export const withAddCoFounder = (value: AdminPermissions, on: boolean): AdminPermissions => {
  const { admins: _, ...rest } = value;
  return on ? { ...rest, admins: [ADD_CO_FOUNDER] } : rest;
};

export type AdminPermissions = Partial<Record<PermissionSection, string[]>>;
export interface PermissionHolder { role: string; canManageUsers: boolean; permissions?: AdminPermissions | null }

/** How long an activation code lives, in hours: what the founder chooses, up to 30 days. */
export const DEFAULT_CODE_HOURS = 24;
export const MAX_CODE_HOURS = 30 * 24;
export const BAD_CODE_HOURS = 'مدة الرمز من ساعة واحدة إلى 30 يوماً';
export const isCodeHours = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_CODE_HOURS;

export const NOT_ALLOWED = 'هذه العملية غير متاحة في صلاحياتك';
export const PERMISSIONS_NEED_SQL = 'تخصيص الصلاحيات يحتاج تشغيل ملف 28-admin-permissions.sql أولاً';

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Given only by a tick: nothing chosen means no. */
export const TICK_ONLY: ReadonlySet<PermissionSection> = new Set(['room_details', 'support', 'groups', 'admins']);

/** The sections a role has: a plain ADMIN only works on the questions, and on the support when it is given. */
export function sectionsOf(role: string) {
  return PERMISSION_SECTIONS.filter((s) => role === 'CO_FOUNDER' || s.id === 'questions' || s.id === 'support');
}

export function can(admin: PermissionHolder, section: PermissionSection, item: string): boolean {
  if (admin.role === 'FOUNDER') return true;
  if (section === 'users' && !(admin.role === 'CO_FOUNDER' && admin.canManageUsers)) return false;
  const all = admin.permissions;
  if (section === 'admins') {
    return admin.role === 'CO_FOUNDER' && isPlainObject(all) && Array.isArray(all.admins) && all.admins.includes(item);
  }
  if (section === 'room_details') {
    return admin.role === 'CO_FOUNDER' && isPlainObject(all) && Array.isArray(all.room_details) && all.room_details.includes(item)
      && can(admin, 'stats', 'rooms'); // it is drawn inside that part
  }
  if (section === 'support') {
    return (admin.role === 'CO_FOUNDER' || admin.role === 'ADMIN') && isPlainObject(all) && Array.isArray(all.support) && all.support.includes(item);
  }
  // The messages of a group: never a plain ADMIN, like the reported messages of the private chat
  if (section === 'groups') {
    return admin.role === 'CO_FOUNDER' && isPlainObject(all) && Array.isArray(all.groups) && all.groups.includes(item);
  }
  if (all === null || all === undefined) return true;
  if (!isPlainObject(all)) return false; // not something this file wrote
  const list = (all as AdminPermissions)[section];
  return list === undefined || (Array.isArray(list) && list.includes(item));
}

/** The section of a question by its type in the challenges table. */
export function questionSection(type: unknown): 'STANDARD' | 'COMPLETION' | 'SURAH' {
  return type === 'COMPLETION' || type === 'SURAH' ? type : 'STANDARD';
}

/** What is saved for this role; null: everything. undefined: not a valid choice. */
export function cleanPermissions(value: unknown, role: string, canManageUsers: boolean): AdminPermissions | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  const out: AdminPermissions = {};
  for (const [id, list] of Object.entries(value)) {
    if (id === 'admins') {
      if (!Array.isArray(list) || !list.every((item) => item === ADD_CO_FOUNDER)) return undefined;
      if (role === 'CO_FOUNDER' && list.length) out.admins = [ADD_CO_FOUNDER];
      continue;
    }
    const section = PERMISSION_SECTIONS.find((s) => s.id === id);
    const known = section?.items.map(([item]) => item);
    if (!section || !known || !Array.isArray(list) || !list.every((item) => known.includes(item))) return undefined;
    if (!sectionsOf(role).includes(section) || (section.id === 'users' && !canManageUsers)) continue;
    if (TICK_ONLY.has(section.id) && !list.length) continue; // the same as not given
    // Handling needs seeing.
    out[section.id] = known.filter((item) => list.includes(item) && (item !== 'handle' || list.includes('view')));
  }
  return Object.keys(out).length ? out : null;
}

/** What a co-founder can pass on: never what only the founder's tick gives. */
export function withoutTickOnly(value: AdminPermissions | null | undefined): AdminPermissions | null {
  if (!isPlainObject(value)) return value ?? null;
  return Object.fromEntries(Object.entries(value).filter(([id]) => !TICK_ONLY.has(id as PermissionSection)));
}

/**
 * What a co-founder gives the co-founder they add: what was asked for, and only what they have themselves, the
 * ticked sections too. Adding co-founders is not in it, whatever was sent. undefined: not a valid choice.
 */
export function permissionsWithin(giver: PermissionHolder, asked: unknown, canManageUsers: boolean): AdminPermissions | null | undefined {
  const clean = cleanPermissions(asked, 'CO_FOUNDER', canManageUsers);
  if (clean === undefined) return undefined;
  const out: AdminPermissions = {};
  for (const { id, items } of sectionsOf('CO_FOUNDER')) {
    const all = items.map(([item]) => item);
    const given = (clean?.[id] ?? (TICK_ONLY.has(id) ? [] : all)).filter((item) => can(giver, id, item));
    if (TICK_ONLY.has(id) || given.length < all.length) out[id] = given;
  }
  return cleanPermissions(out, 'CO_FOUNDER', canManageUsers);
}

/** The permissions column does not exist (SQL 28 has not run). */
export const isNoPermissionsColumn = (error: any): boolean => ['42703', 'PGRST204'].includes(String(error?.code || ''));

/** Reads admins with their permissions; before SQL 28 without them (nobody can have any yet). */
export async function withPermissions<T extends { error: any }>(columns: string, read: (columns: string) => PromiseLike<T>): Promise<T & { ready: boolean }> {
  const full = await read(`${columns}, permissions`);
  if (!isNoPermissionsColumn(full.error)) return { ...full, ready: true };
  return { ...(await read(columns)), ready: false };
}
