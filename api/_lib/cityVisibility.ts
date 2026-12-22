import { supabaseAdmin } from './supabaseAdmin.js';

/**
 * "إخفاء المدينة": the founder hides the 3D city card from the challenges screen.
 * Kept in its own system_settings row (rows 2 to 9 are taken by other features), inside the
 * JSON column, so no database change is needed.
 */
export const CITY_SETTINGS_ROW_ID = 10;

/** Shown unless the founder hid it; a read problem never hides it. */
export async function readHideCity(db: any = supabaseAdmin): Promise<boolean> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', CITY_SETTINGS_ROW_ID)
      .maybeSingle();
    if (error || !data) return false;
    return (data.version_control?.hideCity ?? data.versionControl?.hideCity) === true;
  } catch {
    return false;
  }
}

/** Throws when nothing was saved, so the founder is told. */
export async function writeHideCity(hide: boolean, db: any = supabaseAdmin): Promise<void> {
  const value = { hideCity: hide };
  const row = { id: CITY_SETTINGS_ROW_ID, updated_at: new Date().toISOString() };
  const save = (columns: Record<string, any>) =>
    db.from('system_settings').upsert({ ...row, ...columns }, { onConflict: 'id' });

  let { error } = await save({ version_control: value, versionControl: value });
  // A database with only one of the two columns
  if (error) ({ error } = await save({ version_control: value }));
  if (error) ({ error } = await save({ versionControl: value }));
  if (error) throw error;
}
