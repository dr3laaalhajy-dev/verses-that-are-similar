import { supabaseAdmin } from './supabaseAdmin.js';

/**
 * Global visibility flag for Group Challenge (`hideGroupChallenge`).
 *
 * Uses `system_settings.hideGroupChallenge` on row `id = 1` when the column exists,
 * and seamlessly falls back to `system_settings` row `id = 8` (`version_control` /
 * `versionControl` JSON `{ hideGroupChallenge }`) when production SQL hasn't added the
 * column yet — matching the fallback pattern used across `api/_lib/`.
 */
export const GROUP_VISIBILITY_FALLBACK_ROW_ID = 8;

function isMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`;
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('hideGroupChallenge') ||
    msg.includes('version_control') ||
    msg.includes('versionControl') ||
    /column/i.test(msg)
  );
}

export async function readHideGroupChallenge(
  db: any = supabaseAdmin,
  prefetchedRow1?: Record<string, any> | null
): Promise<boolean> {
  try {
    let row1 = prefetchedRow1;
    if (row1 === undefined) {
      const { data, error } = await db
        .from('system_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (!error) row1 = data;
    }

    if (row1 && (row1.hideGroupChallenge !== undefined || row1.hide_group_challenge !== undefined)) {
      return Boolean(row1.hideGroupChallenge ?? row1.hide_group_challenge);
    }

    const { data: fallbackRow, error: fbErr } = await db
      .from('system_settings')
      .select('*')
      .eq('id', GROUP_VISIBILITY_FALLBACK_ROW_ID)
      .maybeSingle();
    if (fbErr || !fallbackRow) return false;

    const json = fallbackRow.version_control ?? fallbackRow.versionControl;
    return Boolean(json && typeof json === 'object' && json.hideGroupChallenge);
  } catch {
    return false;
  }
}

export async function writeHideGroupChallenge(
  hidden: boolean,
  db: any = supabaseAdmin
): Promise<boolean> {
  const value = Boolean(hidden);
  const nowIso = new Date().toISOString();

  // 1. Try native column on row id = 1 if present in schema
  try {
    const { error } = await db
      .from('system_settings')
      .upsert(
        {
          id: 1,
          hideGroupChallenge: value,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      )
      .select()
      .maybeSingle();

    if (!error) {
      // Keep fallback row aligned if it exists so reads never diverge
      await db
        .from('system_settings')
        .upsert(
          {
            id: GROUP_VISIBILITY_FALLBACK_ROW_ID,
            version_control: { hideGroupChallenge: value },
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        )
        .catch(() => {});
      return value;
    }

    if (!isMissingColumnError(error)) {
      throw error;
    }
  } catch (err: any) {
    if (!isMissingColumnError(err)) throw err;
  }

  // 2. Fallback to dedicated JSON row (id = 8) on system_settings
  const payload = { hideGroupChallenge: value };
  const tryUpsert = (row: Record<string, any>) =>
    db.from('system_settings').upsert(row, { onConflict: 'id' });

  let { error } = await tryUpsert({
    id: GROUP_VISIBILITY_FALLBACK_ROW_ID,
    version_control: payload,
    versionControl: payload,
    updated_at: nowIso,
  });

  if (error && isMissingColumnError(error)) {
    ({ error } = await tryUpsert({
      id: GROUP_VISIBILITY_FALLBACK_ROW_ID,
      version_control: payload,
      updated_at: nowIso,
    }));
  }

  if (error && isMissingColumnError(error)) {
    ({ error } = await tryUpsert({
      id: GROUP_VISIBILITY_FALLBACK_ROW_ID,
      versionControl: payload,
      updatedAt: nowIso,
    }));
  }

  if (error) throw error;
  return value;
}
