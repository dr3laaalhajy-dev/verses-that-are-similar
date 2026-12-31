/**
 * Saves rows of public.notifications, with as much as the database can hold.
 * Who sent it and where it leads are columns that not every database has (target_url: SQL 61). They are left out one after the other,
 * and target_url last: the place a notification opens is not lost because another column is missing.
 */
import { supabaseAdmin } from './supabaseAdmin.js';

const LEFT_OUT: ReadonlyArray<readonly string[]> = [[], ['sender_admin_id'], ['sender_admin_id', 'sender_role', 'sender_name'], ['sender_admin_id', 'sender_role', 'sender_name', 'target_url']];
const NO_COLUMN = ['42703', 'PGRST204'];
const isNoColumn = (error: any): boolean => NO_COLUMN.includes(String(error?.code)) || String(error?.message || '').includes('column');

export async function saveNotifications(rows: Record<string, unknown>[], db: any = supabaseAdmin): Promise<{ data: any[] | null; error: any }> {
  let answer: { data: any; error: any } = { data: null, error: null };
  let tried = '';
  for (const out of LEFT_OUT) {
    const values = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !out.includes(column))));
    const columns = [...new Set(values.flatMap((v) => Object.keys(v)))].join();
    if (columns === tried) continue;
    tried = columns;
    answer = await db.from('notifications').insert(values.length === 1 ? values[0] : values).select();
    if (!answer.error || !isNoColumn(answer.error)) break;
  }
  return { data: Array.isArray(answer.data) ? answer.data : answer.data ? [answer.data] : null, error: answer.error };
}
