/** A notification that opens a section of the dashboard goes only to the admins who have that section. */
import { readAdminRoute } from './adminPlaces.js';
import { withPermissions } from './adminPermissions.js';
import { getCoFounderAddAdminsMap } from './coFounderPermissions.js';
import { supabaseAdmin } from './supabaseAdmin.js';

const NAMES_SHOWN = 5;

/** Why it cannot be sent, or null. Nobody receives it when one of the receivers does not have the section. */
export async function adminPlaceRefusal(targetUrl: string | null | undefined, receiverIds: string[], db: any = supabaseAdmin): Promise<string | null> {
  const asked = readAdminRoute(targetUrl || '');
  if (!asked) return null;
  const title = asked.place?.title ?? 'لوحة الإدارة';
  if (!receiverIds.length) return `«${title}» مكان داخل لوحة الإدارة، فلا يُرسل للجميع. اختر المشرفين الذين يملكونه.`;
  try {
    const { data: admins, error } = await withPermissions<{ data: any; error: any }>('id, player_id, role, canManageUsers', (columns) => (
      db.from('admins').select(columns).in('player_id', receiverIds.map(Number).filter(Number.isSafeInteger)).is('revoked_at', null)
    ));
    if (error) throw error;
    const rows: any[] = admins || [];
    const adding = asked.place?.slug === 'admins' ? await getCoFounderAddAdminsMap(rows.map((a) => Number(a.id)), db) : new Map<number, boolean>();
    const allowed = new Set(rows
      .filter((a) => !asked.place || asked.place.mayOpen({ ...a, canManageUsers: a.canManageUsers === true, canAddAdmins: adding.get(Number(a.id)) === true }))
      .map((a) => String(a.player_id)));
    const without = receiverIds.filter((id) => !allowed.has(id));
    if (!without.length) return null;
    const { data: players } = await db.from('players').select('id, name, username').in('id', without.map(Number).filter(Number.isSafeInteger));
    const names = without.slice(0, NAMES_SHOWN).map((id) => {
      const p = (players || []).find((x: any) => String(x.id) === id);
      return p?.name || p?.username || `رقم ${id}`;
    });
    const more = without.length > NAMES_SHOWN ? ` و${without.length - NAMES_SHOWN} غيرهم` : '';
    return `قسم «${title}» غير مفتوح لـ: ${names.join('، ')}${more}. لم يُرسل الإشعار لأحد.`;
  } catch (err: any) {
    console.error('[adminPlaceRefusal]', err?.message || err);
    return 'تعذر التحقق من صلاحية المستلم لهذا القسم. لم يُرسل الإشعار، حاول مرة أخرى.';
  }
}
