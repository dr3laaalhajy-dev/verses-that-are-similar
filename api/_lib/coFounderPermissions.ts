import { supabaseAdmin } from './supabaseAdmin.js';

const SETTINGS_FALLBACK_ROW_ID = 2;

function isMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return code === '42703' || code === 'PGRST204' || msg.includes('canManageAdmins') || msg.includes('column');
}

async function readFallbackIds(db: any = supabaseAdmin): Promise<number[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', SETTINGS_FALLBACK_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.coFounderAddAdminsIds ??
      data?.versionControl?.coFounderAddAdminsIds;
    if (!Array.isArray(list)) return [];
    return list.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

async function writeFallbackIds(ids: number[], db: any = supabaseAdmin): Promise<void> {
  const unique = Array.from(new Set(ids.filter((n) => Number.isInteger(n) && n > 0)));
  const payload = { coFounderAddAdminsIds: unique };
  const nowIso = new Date().toISOString();

  const tryUpsert = (row: Record<string, any>) =>
    db.from('system_settings').upsert(row, { onConflict: 'id' });

  let { error } = await tryUpsert({
    id: SETTINGS_FALLBACK_ROW_ID,
    version_control: payload,
    versionControl: payload,
    updated_at: nowIso,
  });

  if (error && isMissingColumnError(error)) {
    ({ error } = await tryUpsert({
      id: SETTINGS_FALLBACK_ROW_ID,
      version_control: payload,
      updated_at: nowIso,
    }));
  }

  if (error && isMissingColumnError(error)) {
    ({ error } = await tryUpsert({
      id: SETTINGS_FALLBACK_ROW_ID,
      versionControl: payload,
      updatedAt: nowIso,
    }));
  }

  if (error) {
    throw error;
  }
}

/**
 * Checks whether a single CO_FOUNDER row is allowed to add moderators (ADMIN only).
 */
export async function getCoFounderCanAddAdmins(adminId: number, db: any = supabaseAdmin): Promise<boolean> {
  if (!Number.isInteger(adminId) || adminId <= 0) return false;
  try {
    const { data, error } = await db
      .from('admins')
      .select('canManageAdmins')
      .eq('id', adminId)
      .maybeSingle();
    if (!error) return Boolean(data?.canManageAdmins);
    if (!isMissingColumnError(error)) return false;
  } catch {
    // Fallback below
  }
  const ids = await readFallbackIds(db);
  return ids.includes(adminId);
}

/**
 * Batch lookup of `canManageAdmins` for linked admins list.
 */
export async function getCoFounderAddAdminsMap(adminIds: number[], db: any = supabaseAdmin): Promise<Map<number, boolean>> {
  const result = new Map<number, boolean>();
  const cleanIds = adminIds.filter((id) => Number.isInteger(id) && id > 0);
  if (cleanIds.length === 0) return result;

  try {
    const { data, error } = await db
      .from('admins')
      .select('id, canManageAdmins')
      .in('id', cleanIds);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        result.set(Number(row.id), Boolean(row.canManageAdmins));
      }
      return result;
    }
    if (!isMissingColumnError(error)) return result;
  } catch {
    // Fallback below
  }

  const ids = await readFallbackIds(db);
  const idSet = new Set(ids);
  for (const id of cleanIds) {
    result.set(id, idSet.has(id));
  }
  return result;
}

/**
 * Persists `canManageAdmins` on an admin row, falling back transparently if SQL 15
 * has not yet been executed in production.
 */
export async function setCoFounderCanAddAdmins(adminId: number, enabled: boolean, db: any = supabaseAdmin): Promise<void> {
  if (!Number.isInteger(adminId) || adminId <= 0) return;
  const flag = enabled === true;
  try {
    const { error } = await db
      .from('admins')
      .update({ canManageAdmins: flag })
      .eq('id', adminId);
    if (!error) return;
    if (!isMissingColumnError(error)) throw error;
  } catch (err: any) {
    if (!isMissingColumnError(err)) throw err;
  }

  const current = await readFallbackIds(db);
  const next = flag
    ? [...current, adminId]
    : current.filter((id) => id !== adminId);
  await writeFallbackIds(next, db);
}
