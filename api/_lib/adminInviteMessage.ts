/**
 * Pure shared helpers for admin-grant / reactivation inbox messages.
 * Re-exported to the frontend via `src/lib/adminInviteMessage.ts`.
 */

export type AdminGrantNotificationKind = 'grant' | 'reactivate';

export interface AdminGrantPayloadParams {
  role: string;
  canManageUsers?: boolean;
  activationCode: string;
  kind?: AdminGrantNotificationKind;
}

export interface AdminGrantNotificationPayload {
  title: string;
  body: string;
  target_url: string;
}

export interface ParsedAdminGrantNotification {
  activationCode: string;
  roleTitle: string | null;
  isReactivation: boolean;
  targetRoute: string;
}

const CODE_PATTERN = /([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4})/i;
const GENERIC_CODE_PATTERN = /رمز التفعيل:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i;

export function formatGrantedRoleText(role: string, canManageUsers?: boolean): { short: string; full: string } {
  if (role === 'CO_FOUNDER') {
    const short = 'مساعد مؤسس';
    const full = canManageUsers ? 'مساعد مؤسس (مع صلاحية إدارة المستخدمين)' : short;
    return { short, full };
  }
  if (role === 'FOUNDER') {
    return { short: 'المؤسس', full: 'المؤسس' };
  }
  return { short: 'مشرف', full: 'مشرف' };
}

export function buildAdminInviteNotificationPayload({
  role,
  canManageUsers,
  activationCode,
  kind = 'grant',
}: AdminGrantPayloadParams): AdminGrantNotificationPayload {
  const { short, full } = formatGrantedRoleText(role, canManageUsers);
  const cleanCode = String(activationCode || '').trim().toUpperCase();
  const target_url = '/settings?page=admin';

  if (kind === 'reactivate') {
    return {
      title: `إعادة تفعيل صلاحية ${short}`,
      body:
        `تم إصدار رمز تفعيل جديد لصلاحية "${full}" من قبل الإدارة لتتمكن من الدخول كـ ${short} في التطبيق.\n` +
        `توجّه إلى لوحة الإدارة وقم بوضع هذا الرمز ثم تعيين كلمة المرور الخاصة بك:\n` +
        `رمز التفعيل: ${cleanCode}`,
      target_url,
    };
  }

  return {
    title: `تم منحك صلاحية ${short}`,
    body:
      `تم منحك صلاحية "${full}" من قبل الإدارة لتصبح ${short} في التطبيق.\n` +
      `توجّه إلى لوحة الإدارة وقم بوضع هذا الرمز ثم اختر كلمة المرور الخاصة بك:\n` +
      `رمز التفعيل: ${cleanCode}`,
    target_url,
  };
}

export function isAdminGrantNotificationText(item: {
  title?: string | null;
  body?: string | null;
  target_url?: string | null;
}): boolean {
  const title = String(item?.title || '');
  const body = String(item?.body || '');
  const target = String(item?.target_url || '');
  return (
    title.includes('تم منحك صلاحية') ||
    title.includes('إعادة تفعيل صلاحية') ||
    (body.includes('رمز التفعيل:') && (body.includes('لوحة الإدارة') || target.includes('page=admin')))
  );
}

export function parseAdminGrantNotification(item: {
  title?: string | null;
  body?: string | null;
  target_url?: string | null;
} | null | undefined): ParsedAdminGrantNotification | null {
  if (!item || !isAdminGrantNotificationText(item)) return null;

  const title = String(item.title || '');
  const body = String(item.body || '');

  const labeledMatch = body.match(GENERIC_CODE_PATTERN) || body.match(CODE_PATTERN);
  const activationCode = labeledMatch ? labeledMatch[1].toUpperCase() : '';
  if (!activationCode) return null;

  const roleMatch = body.match(/صلاحية\s*"([^"]+)"/);
  let roleTitle = roleMatch ? roleMatch[1].trim() : null;
  if (!roleTitle) {
    if (title.includes('مساعد مؤسس')) roleTitle = 'مساعد مؤسس';
    else if (title.includes('مشرف')) roleTitle = 'مشرف';
  }

  return {
    activationCode,
    roleTitle,
    isReactivation: title.includes('إعادة تفعيل'),
    targetRoute: '/settings?page=admin',
  };
}

export function maskAdminGrantCodeInBody(body: string): string {
  return String(body || '').replace(
    /رمز التفعيل:\s*[A-Z0-9]{4}-[A-Z0-9]{4}/gi,
    'رمز التفعيل: ••••-•••• (مرسل لصاحب الصلاحية فقط)'
  );
}
