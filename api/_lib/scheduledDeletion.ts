import { cleanDeviceToken, cleanupPlayerData, type CleanupOptions } from './accountDeletion.js';

export const ACCOUNT_DELETION_GRACE_DAYS = 3;
export const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000;
export const ACCOUNT_PENDING_DELETION_MESSAGE =
  'طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟';
export const ACCOUNT_PERMANENTLY_DELETED_MESSAGE =
  'تم حذف هذا الحساب نهائياً بعد انقضاء مهلة الـ 3 أيام ولا يمكن استرداده إطلاقاً.';

/** The days have passed, and an open report still keeps the account (heldByOpenReport). The reason is not told. */
export const ACCOUNT_CLOSED_MESSAGE = 'انتهت مهلة استعادة هذا الحساب، ولم يعد يمكن الدخول إليه ولا استعادته.';

const SETTINGS_DELETION_ROW_ID = 3;
const NOT_THERE = new Set(['42P01', '42703', 'PGRST204', 'PGRST205']);

export interface PendingDeletionRecord {
  deletedAt: string;
  scheduledDeleteAt: string;
  expired: boolean;
}

function isMissingDeletionColumn(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('deletedAt') ||
    msg.includes('scheduledDeleteAt')
  );
}

async function readFallbackMap(db: any): Promise<Record<string, { deletedAt: string; scheduledDeleteAt: string }>> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('version_control')
      .eq('id', SETTINGS_DELETION_ROW_ID)
      .maybeSingle();
    if (error || !data) return {};
    const map = data?.version_control?.pendingDeletions;
    return map && typeof map === 'object' && !Array.isArray(map) ? { ...map } : {};
  } catch {
    return {};
  }
}

async function writeFallbackMap(
  db: any,
  map: Record<string, { deletedAt: string; scheduledDeleteAt: string }>
): Promise<void> {
  try {
    await db
      .from('system_settings')
      .upsert(
        {
          id: SETTINGS_DELETION_ROW_ID,
          version_control: { pendingDeletions: map },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
  } catch {
    // Fallback storage may not exist in minimal mocked unit-test DBs
  }
}

/**
 * Schedules a player's account for permanent deletion after 3 days.
 * Also removes only the caller device's push token (if provided).
 */
export async function schedulePlayerDeletion(
  db: any,
  playerId: number,
  options: CleanupOptions & { nowMs?: number } = {}
): Promise<{ deletedAt: string; scheduledDeleteAt: string }> {
  const nowMs = options.nowMs ?? Date.now();
  const deletedAt = new Date(nowMs).toISOString();
  const scheduledDeleteAt = new Date(nowMs + ACCOUNT_DELETION_GRACE_MS).toISOString();

  const deviceToken = cleanDeviceToken(options.deviceToken);
  if (deviceToken) {
    try {
      await db.from('device_tokens').delete().eq('token', deviceToken);
      await db.from('device_tokens').delete().eq('fcm_token', deviceToken);
    } catch {
      // ignore token table mismatch
    }
  }

  let savedOnPlayers = false;
  try {
    const { error } = await db
      .from('players')
      .update({ deletedAt, scheduledDeleteAt, updatedAt: deletedAt })
      .eq('id', playerId);
    if (!error) {
      savedOnPlayers = true;
    } else if (!isMissingDeletionColumn(error)) {
      throw error;
    }
  } catch (err: any) {
    if (!isMissingDeletionColumn(err)) throw err;
  }

  if (!savedOnPlayers) {
    const map = await readFallbackMap(db);
    map[String(playerId)] = { deletedAt, scheduledDeleteAt };
    await writeFallbackMap(db, map);
  }

  return { deletedAt, scheduledDeleteAt };
}

/**
 * Returns pending deletion metadata for a player if scheduled, or null.
 */
export async function getPendingDeletion(
  db: any,
  playerRow: any,
  nowMs: number = Date.now()
): Promise<PendingDeletionRecord | null> {
  if (!playerRow || playerRow.id == null) return null;

  const rowScheduled = playerRow.scheduledDeleteAt || (playerRow.deletedAt ? new Date(Date.parse(playerRow.deletedAt) + ACCOUNT_DELETION_GRACE_MS).toISOString() : null);
  if (rowScheduled) {
    const expMs = Date.parse(rowScheduled);
    if (Number.isFinite(expMs)) {
      return {
        deletedAt: String(playerRow.deletedAt || rowScheduled),
        scheduledDeleteAt: String(rowScheduled),
        expired: nowMs >= expMs,
      };
    }
  }

  const map = await readFallbackMap(db);
  const entry = map[String(playerRow.id)];
  if (!entry || !entry.scheduledDeleteAt) return null;
  const expMs = Date.parse(entry.scheduledDeleteAt);
  if (!Number.isFinite(expMs)) return null;
  return {
    deletedAt: entry.deletedAt,
    scheduledDeleteAt: entry.scheduledDeleteAt,
    expired: nowMs >= expMs,
  };
}

/**
 * Cancels scheduled deletion when the player logs in within the 3-day window and confirms restore.
 */
export async function clearPendingDeletion(db: any, playerId: number): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const { error } = await db
      .from('players')
      .update({ deletedAt: null, scheduledDeleteAt: null, updatedAt: nowIso })
      .eq('id', playerId);
    if (error && !isMissingDeletionColumn(error)) {
      throw error;
    }
  } catch (err: any) {
    if (!isMissingDeletionColumn(err)) throw err;
  }

  const map = await readFallbackMap(db);
  if (Object.prototype.hasOwnProperty.call(map, String(playerId))) {
    delete map[String(playerId)];
    await writeFallbackMap(db, map);
  }
}

/**
 * An open report about an image or a voice message of this player: its copy goes with the account, so the account waits, closed, until
 * the report is reviewed. Throws when this cannot be read: whoever asks deletes nothing then.
 */
export async function heldByOpenReport(db: any, playerId: number): Promise<boolean> {
  const read = async (query: PromiseLike<{ data: any; error: any }>): Promise<any[]> => {
    const { data, error } = await query;
    // Before SQL 52 or 47 there is no such copy, or no such report
    if (error && !NOT_THERE.has(String(error.code ?? ''))) throw new Error(`open reports not read (${String(error.code || 'db')})`);
    return error || !Array.isArray(data) ? [] : data;
  };
  const copies = await read(db.from('chat_images').select('report_kind, report_id').eq('kind', 'evidence').eq('sender_id', playerId));
  if (copies.length === 0) return false;
  const open = await Promise.all([['chat', 'player_reports'], ['group', 'group_reports']].map(([kind, table]) => {
    const ids = copies.filter((c) => c.report_kind === kind).map((c) => c.report_id);
    return ids.length ? read(db.from(table).select('id').eq('status', 'new').in('id', ids).limit(1)) : [];
  }));
  return open.some((rows) => rows.length > 0);
}

/**
 * Permanently cleans up all data linked to the player and removes the `players` row itself.
 */
export async function permanentlyDeletePlayer(
  db: any,
  player: any,
  options: CleanupOptions = {}
): Promise<{ failedTables: string[] }> {
  const { failedTables } = await cleanupPlayerData(db, player, options);

  const { error: delErr } = await db
    .from('players')
    .delete()
    .eq('id', player.id);

  if (delErr) throw delErr;

  const map = await readFallbackMap(db);
  if (Object.prototype.hasOwnProperty.call(map, String(player.id))) {
    delete map[String(player.id)];
    await writeFallbackMap(db, map);
  }

  return { failedTables };
}

/**
 * Returns the set of player IDs currently scheduled for deletion (non-expired or pending purge)
 * so leaderboard / friends views can exclude them without wiping data during the 3-day grace window.
 */
export async function getPendingDeletionPlayerIds(db: any): Promise<Set<number>> {
  const ids = new Set<number>();
  // Beside the other read: every message sent waits for both
  const fallback = readFallbackMap(db);

  try {
    const { data, error } = await db
      .from('players')
      .select('id, scheduledDeleteAt')
      .not('scheduledDeleteAt', 'is', null);
    if (!error && Array.isArray(data)) {
      for (const r of data) {
        if (r?.scheduledDeleteAt == null) continue;
        const n = Number(r?.id);
        if (Number.isInteger(n) && n > 0) ids.add(n);
      }
    }
  } catch {
    // ignore missing column
  }

  const map = await fallback;
  for (const key of Object.keys(map)) {
    const n = Number(key);
    if (Number.isInteger(n) && n > 0) ids.add(n);
  }

  return ids;
}

/**
 * Finds and permanently deletes all player accounts whose 3-day grace period has elapsed. One with an open report waits for its review.
 */
export async function purgeExpiredPendingDeletions(
  db: any,
  nowMs: number = Date.now()
): Promise<{ purgedCount: number; purgedIds: number[] }> {
  const nowIso = new Date(nowMs).toISOString();
  const candidates = new Map<number, any>();

  try {
    const { data, error } = await db
      .from('players')
      .select('id, uniquePlayerId, username, scheduledDeleteAt')
      .not('scheduledDeleteAt', 'is', null)
      .lte('scheduledDeleteAt', nowIso);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        if (row?.id != null && Date.parse(row.scheduledDeleteAt) <= nowMs) {
          candidates.set(Number(row.id), row);
        }
      }
    }
  } catch {
    // ignore missing column
  }

  const map = await readFallbackMap(db);
  const expiredFallbackIds = Object.entries(map)
    .filter(([, v]) => v?.scheduledDeleteAt && Date.parse(v.scheduledDeleteAt) <= nowMs)
    .map(([k]) => Number(k))
    .filter((n) => Number.isInteger(n) && n > 0 && !candidates.has(n));

  if (expiredFallbackIds.length > 0) {
    try {
      const { data: rows } = await db
        .from('players')
        .select('id, uniquePlayerId, username')
        .in('id', expiredFallbackIds);
      for (const row of rows || []) {
        candidates.set(Number(row.id), row);
      }
      // Clean orphan fallback keys whose player row no longer exists
      const foundIds = new Set((rows || []).map((r: any) => String(r.id)));
      let dirty = false;
      for (const idNum of expiredFallbackIds) {
        if (!foundIds.has(String(idNum))) {
          delete map[String(idNum)];
          dirty = true;
        }
      }
      if (dirty) await writeFallbackMap(db, map);
    } catch {
      // ignore
    }
  }

  const purgedIds: number[] = [];
  for (const [id, player] of candidates.entries()) {
    try {
      if (await heldByOpenReport(db, id)) continue;
      await permanentlyDeletePlayer(db, player);
      purgedIds.push(id);
    } catch (e: any) {
      console.error('[scheduled-deletion] purge failed for player:', id, e?.message ?? 'unknown');
    }
  }

  return { purgedCount: purgedIds.length, purgedIds };
}
