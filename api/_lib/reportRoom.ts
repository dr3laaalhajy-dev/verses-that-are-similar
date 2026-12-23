/**
 * The room a report was sent from (SQL: supabase/hotfix/25-report-room.sql). Never a reason to lose a
 * report: an unknown room, or a database without the column, saves it as before, without the room.
 */
import { supabaseAdmin } from './supabaseAdmin.js';

const ROOM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The room_id column does not exist (SQL 25 has not run). */
export const isNoRoomColumn = (error: any): boolean => ['42703', 'PGRST204'].includes(String(error?.code || ''));

/** The room's id when this player (and `other`, for a report about a player) is in it; null otherwise. */
export async function reportRoomId(value: unknown, me: number, other: number = me): Promise<string | null> {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!ROOM_ID.test(id)) return null;
  try {
    const { data, error } = await supabaseAdmin.from('rooms').select('id, playersProgress').eq('id', id).maybeSingle();
    if (error || !data) return null;
    const progress = data.playersProgress || {};
    return progress[String(me)] && progress[String(other)] ? id : null;
  } catch {
    return null;
  }
}

/** Saves the report, with its room when there is one and the column exists. */
export async function insertReport(table: 'player_reports' | 'question_reports', row: Record<string, unknown>, roomId: string | null): Promise<{ error: any }> {
  if (roomId) {
    const { error } = await supabaseAdmin.from(table).insert({ ...row, room_id: roomId });
    if (!error || !isNoRoomColumn(error)) return { error };
  }
  const { error } = await supabaseAdmin.from(table).insert(row);
  return { error };
}
