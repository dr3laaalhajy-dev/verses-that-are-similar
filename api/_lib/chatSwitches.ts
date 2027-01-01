/**
 * The two switches that show the chat (system_settings row 12) and the support (row 13), and what is
 * done before their SQL files have run. Nothing here needs their tables: api/settings.ts sends both
 * switches to the app, which asks for nothing of a feature that is not shown.
 */
import { supabaseAdmin } from './supabaseAdmin.js';

/** Rows 1 to 11 of system_settings are taken by other features. */
export const CHAT_SETTINGS_ROW_ID = 12;
export const SUPPORT_SETTINGS_ROW_ID = 13;
/** SQL 43: the groups, and their invitation links. */
export const GROUPS_SETTINGS_ROW_ID = 14;
export const GROUP_LINKS_SETTINGS_ROW_ID = 15;
/** SQL 52: the images of the chat. */
export const IMAGES_SETTINGS_ROW_ID = 16;
/** SQL 57: its voice messages. */
export const VOICE_SETTINGS_ROW_ID = 17;

/** SQL 60: online and last seen, "typing" and "read" from the server (chatPrivacy.ts). Row 17 is left for the voice messages. */
export const PRIVACY_SETTINGS_ROW_ID = 18;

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

export interface GroupSwitches { groups: boolean; links: boolean }
/** The groups: their own switch, and only while the chat itself is shown. Their links: a third one, and only with both. Hidden unless all say so. */
export async function readGroupSwitches(db: any = supabaseAdmin): Promise<GroupSwitches> {
  try {
    const { data, error } = await db.from('system_settings').select('*').in('id', [CHAT_SETTINGS_ROW_ID, GROUPS_SETTINGS_ROW_ID, GROUP_LINKS_SETTINGS_ROW_ID]);
    if (error || !Array.isArray(data)) return { groups: false, links: false };
    const settings = (id: number) => data.find((r: any) => Number(r.id) === id)?.version_control;
    const groups = settings(CHAT_SETTINGS_ROW_ID)?.chatVisible === true && settings(GROUPS_SETTINGS_ROW_ID)?.groupsVisible === true;
    return { groups, links: groups && settings(GROUP_LINKS_SETTINGS_ROW_ID)?.groupInviteLinks === true };
  } catch {
    return { groups: false, links: false };
  }
}

/** A switch of its own, and only while the chat itself is shown. Hidden unless both say so. */
async function shownInChat(db: any, row: number, name: string): Promise<boolean> {
  try {
    const { data, error } = await db.from('system_settings').select('*').in('id', [CHAT_SETTINGS_ROW_ID, row]);
    if (error || !Array.isArray(data)) return false;
    const settings = (id: number) => data.find((r: any) => Number(r.id) === id)?.version_control;
    return settings(CHAT_SETTINGS_ROW_ID)?.chatVisible === true && settings(row)?.[name] === true;
  } catch {
    return false;
  }
}
/** The images of the chat. */
export const readImagesVisible = (db: any = supabaseAdmin): Promise<boolean> => shownInChat(db, IMAGES_SETTINGS_ROW_ID, 'chatImagesVisible');
/** The voice messages: not with the images, each alone. */
export const readVoiceVisible = (db: any = supabaseAdmin): Promise<boolean> => shownInChat(db, VOICE_SETTINGS_ROW_ID, 'chatVoiceVisible');

/** The chat, and its privacy (SQL 60), in one read. The privacy is on only while the chat is shown. null: not read. */
export async function readChatAndPrivacy(db: any = supabaseAdmin): Promise<{ chat: boolean; privacy: boolean } | null> {
  try {
    const { data, error } = await db.from('system_settings').select('*').in('id', [CHAT_SETTINGS_ROW_ID, PRIVACY_SETTINGS_ROW_ID]);
    if (error || !Array.isArray(data)) return null;
    const settings = (id: number) => { const row = data.find((r: any) => Number(r.id) === id); return row?.version_control ?? row?.versionControl; };
    const chat = settings(CHAT_SETTINGS_ROW_ID)?.chatVisible === true;
    return { chat, privacy: chat && settings(PRIVACY_SETTINGS_ROW_ID)?.chatPrivacy === true };
  } catch {
    return null;
  }
}
/** null: not read. Then nobody is shown, and nobody's setting changes to "shown". */
export const readPrivacyOn = async (db: any = supabaseAdmin): Promise<boolean | null> => (await readChatAndPrivacy(db))?.privacy ?? null;

/** The table, column or function is not in the database: its SQL file has not run yet. */
export const isNotThereYet = (code: unknown): boolean =>
  ['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(String(code ?? ''));
