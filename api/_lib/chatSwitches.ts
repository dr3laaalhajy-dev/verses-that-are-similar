/**
 * The two switches that show the chat (system_settings row 12) and the support (row 13), and what is
 * done before their SQL files have run. Nothing here needs their tables: api/settings.ts sends both
 * switches to the app, which asks for nothing of a feature that is not shown.
 */
import { supabaseAdmin } from './supabaseAdmin.js';

/** Rows 1 to 11 of system_settings are taken by other features. */
export const CHAT_SETTINGS_ROW_ID = 12;
export const SUPPORT_SETTINGS_ROW_ID = 13;

const HIDDEN = { chatVisible: false, supportVisible: false };

/** Hidden unless the switch says otherwise: a missing row or a failed read hides the feature too. */
export async function readChatSwitches(db: any = supabaseAdmin): Promise<{ chatVisible: boolean; supportVisible: boolean }> {
  try {
    const { data, error } = await db.from('system_settings').select('*').in('id', [CHAT_SETTINGS_ROW_ID, SUPPORT_SETTINGS_ROW_ID]);
    if (error || !Array.isArray(data)) return HIDDEN;
    const row = (id: number) => data.find((r: any) => Number(r.id) === id);
    const chat = row(CHAT_SETTINGS_ROW_ID);
    return {
      chatVisible: (chat?.version_control?.chatVisible ?? chat?.versionControl?.chatVisible) === true,
      supportVisible: row(SUPPORT_SETTINGS_ROW_ID)?.version_control?.supportVisible === true,
    };
  } catch {
    return HIDDEN;
  }
}

/** The table, column or function is not in the database: its SQL file has not run yet. */
export const isNotThereYet = (code: unknown): boolean =>
  ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(String(code ?? ''));
