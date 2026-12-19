import { supabaseAdmin } from './supabaseAdmin.js';
import { identifierMatchesPlayer, isEmptyClaim } from './playerAuth.js';

const FALLBACK_READS_ROW_ID = 9;
const MAX_FALLBACK_PLAYER_ENTRIES = 1000;
const MAX_READ_IDS_PER_PLAYER = 100;

interface FallbackPlayerReads {
  playerId: number;
  ids: string[];
  updatedAt: string;
}

function isMissingTableOrColErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('notification_reads') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('column')
  );
}

async function readFallbackMap(db: any = supabaseAdmin): Promise<FallbackPlayerReads[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', FALLBACK_READS_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.notificationReads ??
      data?.versionControl?.notificationReads;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeFallbackMap(entries: FallbackPlayerReads[], db: any = supabaseAdmin): Promise<void> {
  const payload = { notificationReads: entries.slice(0, MAX_FALLBACK_PLAYER_ENTRIES) };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: FALLBACK_READS_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isMissingTableOrColErr(error)) {
    await db.from('system_settings').upsert(
      {
        id: FALLBACK_READS_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
  }
}

export async function recordBroadcastReadsForPlayer(
  playerId: number,
  notificationIds: ReadonlyArray<string>,
  db: any = supabaseAdmin
): Promise<void> {
  const cleanIds = [...new Set(notificationIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || cleanIds.length === 0) return;

  const nowIso = new Date().toISOString();
  let useFallback = false;

  try {
    const rows = cleanIds.map((notification_id) => ({
      notification_id,
      player_id: playerId,
      read_at: nowIso,
    }));
    const { error } = await db
      .from('notification_reads')
      .upsert(rows, { onConflict: 'notification_id,player_id' });
    if (!error) return;
    if (isMissingTableOrColErr(error)) useFallback = true;
  } catch {
    useFallback = true;
  }

  if (!useFallback) return;

  const entries = await readFallbackMap(db);
  const existing = entries.find((e) => Number(e.playerId) === playerId);
  const mergedIds = [...new Set([...cleanIds, ...(existing?.ids || [])])].slice(0, MAX_READ_IDS_PER_PLAYER);
  const next = entries.filter((e) => Number(e.playerId) !== playerId);
  next.unshift({ playerId, ids: mergedIds, updatedAt: nowIso });
  await writeFallbackMap(next, db);
}

export async function getBroadcastReadSetForPlayer(
  playerId: number,
  notificationIds: ReadonlyArray<string>,
  db: any = supabaseAdmin
): Promise<Set<string>> {
  const out = new Set<string>();
  const cleanIds = [...new Set(notificationIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || cleanIds.length === 0) return out;

  let useFallback = false;
  try {
    const { data, error } = await db
      .from('notification_reads')
      .select('notification_id')
      .eq('player_id', playerId)
      .in('notification_id', cleanIds);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row?.notification_id) out.add(String(row.notification_id));
      }
      return out;
    }
    if (isMissingTableOrColErr(error)) useFallback = true;
  } catch {
    useFallback = true;
  }

  if (useFallback) {
    const entries = await readFallbackMap(db);
    const mine = entries.find((e) => Number(e.playerId) === playerId);
    if (mine && Array.isArray(mine.ids)) {
      const target = new Set(cleanIds);
      for (const id of mine.ids) {
        if (target.has(String(id))) out.add(String(id));
      }
    }
  }

  return out;
}

/**
 * Marks notifications as read safely:
 * - Personal rows belonging to `player`: sets `notifications.is_read = true`.
 * - Shared broadcast rows (`receiver_id IS NULL && user_id IS NULL`): leaves `notifications.is_read`
 *   untouched so other users still see unread, and stores per-player read in `notification_reads`.
 */
export async function markNotificationIdsReadForPlayer(
  player: any,
  ids: ReadonlyArray<string>,
  db: any = supabaseAdmin
): Promise<{ personalUpdated: number; broadcastRecorded: number }> {
  const cleanIds = [...new Set(ids.map((id) => String(id || '').trim()).filter((id) => id && id !== 'undefined' && id !== 'null'))];
  if (!player?.id || cleanIds.length === 0) {
    return { personalUpdated: 0, broadcastRecorded: 0 };
  }

  let rows: any[] = [];
  try {
    const { data } = await db
      .from('notifications')
      .select('id, receiver_id, user_id')
      .in('id', cleanIds);
    if (Array.isArray(data)) rows = data;
  } catch {
    rows = [];
  }

  const personalIds: string[] = [];
  const broadcastIds: string[] = [];

  for (const row of rows) {
    const isBroadcast = isEmptyClaim(row.receiver_id) && isEmptyClaim(row.user_id);
    if (isBroadcast) {
      broadcastIds.push(String(row.id));
    } else if (identifierMatchesPlayer(row.receiver_id, player) || identifierMatchesPlayer(row.user_id, player)) {
      personalIds.push(String(row.id));
    }
  }

  if (personalIds.length > 0) {
    try {
      await db.from('notifications').update({ is_read: true }).in('id', personalIds);
    } catch {}
  }

  if (broadcastIds.length > 0) {
    await recordBroadcastReadsForPlayer(Number(player.id), broadcastIds, db);
  }

  return {
    personalUpdated: personalIds.length,
    broadcastRecorded: broadcastIds.length,
  };
}
