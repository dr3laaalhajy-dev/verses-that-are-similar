import { cleanDeviceToken, cleanupPlayerData, type CleanupOptions } from './accountDeletion.js';

export const ACCOUNT_DELETION_GRACE_DAYS = 3;
export const ACCOUNT_DELETION_GRACE_MS = ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000;
export const ACCOUNT_PENDING_DELETION_MESSAGE =
  'طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟';
export const ACCOUNT_PERMANENTLY_DELETED_MESSAGE =
  'تم حذف هذا الحساب نهائياً بعد انقضاء مهلة الـ 3 أيام ولا يمكن استرداده إطلاقاً.';

/** An open report of a file delays the last step by this much at most, after the grace. Then the account goes, reviewed or not. */
export const DELETION_DELAY_MAX_DAYS = 30;
const DELETION_DELAY_MAX_MS = DELETION_DELAY_MAX_DAYS * 24 * 60 * 60 * 1000;
/** Said to everybody who asks for the deletion, so it tells nobody of a report. The same words are in src/lib/deletionTimeLeft.ts. */
export const DELETION_DELAY_NOTE = 'قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة.';
/** The grace has passed, and the account still waits (deletionWaits). */
export const ACCOUNT_CLOSED_MESSAGE = `انتهت مهلة استعادة هذا الحساب، ولم يعد يمكن الدخول إليه ولا استعادته. ${DELETION_DELAY_NOTE}`;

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

/** The open reports about an image or a voice message of this player: their copies go with the account, except of a child in danger (childEvidence.ts). Throws when this cannot be read. */
async function openFileReports(db: any, playerId: number): Promise<string[]> {
  const read = async (query: PromiseLike<{ data: any; error: any }>): Promise<any[]> => {
    const { data, error } = await query;
    // Before SQL 52 or 47 there is no such copy, or no such report
    if (error && !NOT_THERE.has(String(error.code ?? ''))) throw new Error(`open reports not read (${String(error.code || 'db')})`);
    return error || !Array.isArray(data) ? [] : data;
  };
  const copies = await read(db.from('chat_images').select('report_kind, report_id').eq('kind', 'evidence').eq('sender_id', playerId));
  if (copies.length === 0) return [];
  const open = await Promise.all([['chat', 'player_reports'], ['group', 'group_reports']].map(([kind, table]) => {
    const ids = copies.filter((c) => c.report_kind === kind).map((c) => c.report_id);
    return ids.length ? read(db.from(table).select('id').eq('status', 'new').in('id', ids)) : [];
  }));
  return open.flat().map((r) => String(r.id));
}

/** Throws when this cannot be read: whoever asks deletes nothing then. */
export const heldByOpenReport = async (db: any, playerId: number): Promise<boolean> => (await openFileReports(db, playerId)).length > 0;

/** The grace is over: does the account still wait, closed, for the review of such a report? Never past the 30 days, whatever can be read. */
export const deletionWaits = async (db: any, playerId: number, scheduledDeleteAt: string, nowMs: number = Date.now()): Promise<boolean> =>
  nowMs < Date.parse(scheduledDeleteAt) + DELETION_DELAY_MAX_MS && heldByOpenReport(db, playerId);

/** For the admins. daysLeft: until the account goes even if the report is still open. closed: the grace is over, so closing the report deletes it. others: not before the other such reports of the account are closed. */
export interface ReportDeadline { daysLeft: number; closed: boolean; others?: true }

/** By the id of the report: the open reports that hold the deletion of one of these players. */
export async function reportDeadlines(db: any, players: unknown[], nowMs: number = Date.now()): Promise<Map<string, ReportDeadline>> {
  const found = new Map<string, ReportDeadline>();
  const ids = [...new Set(players.map(Number).filter((id) => id > 0))];
  if (ids.length === 0) return found;
  const { data, error } = await db.from('players').select('id, deletedAt, scheduledDeleteAt').in('id', ids).not('scheduledDeleteAt', 'is', null);
  if (error && !isMissingDeletionColumn(error)) throw new Error(String(error.code || 'db'));
  const map = await readFallbackMap(db);
  const at = new Map<number, string>(ids.filter((id) => map[String(id)]?.scheduledDeleteAt).map((id) => [id, map[String(id)].scheduledDeleteAt]));
  for (const row of error ? [] : data || []) if (row.scheduledDeleteAt) at.set(Number(row.id), row.scheduledDeleteAt);
  await Promise.all([...at].map(async ([id, scheduled]) => {
    const left = Date.parse(scheduled) + DELETION_DELAY_MAX_MS - nowMs;
    if (!(left > 0)) return;
    const reports = await openFileReports(db, id);
    for (const report of reports) found.set(report, { daysLeft: Math.ceil(left / 86_400_000), closed: nowMs >= Date.parse(scheduled), ...(reports.length > 1 ? { others: true as const } : {}) });
  }));
  return found;
}

/** After a report of this player was closed: an account that waited only for it goes now. Never throws: the daily deletion tries again. */
export async function deleteIfReleased(db: any, playerId: number): Promise<boolean> {
  try {
    const { data: player, error } = await db.from('players').select('*').eq('id', playerId).maybeSingle();
    if (error) throw new Error(String(error.code || 'db'));
    const pending = player ? await getPendingDeletion(db, player) : null;
    if (!pending?.expired || (await deletionWaits(db, playerId, pending.scheduledDeleteAt))) return false;
    await permanentlyDeletePlayer(db, player);
    return true;
  } catch (e: any) {
    console.error('[scheduled-deletion] not deleted after the review:', e?.message ?? 'unknown');
    return false;
  }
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
 * Finds and permanently deletes all player accounts whose 3-day grace period has elapsed. One with an open report of a file waits for its review, 30 days at most.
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
      if (await deletionWaits(db, id, player.scheduledDeleteAt ?? map[String(id)]?.scheduledDeleteAt)) continue;
      await permanentlyDeletePlayer(db, player);
      purgedIds.push(id);
    } catch (e: any) {
      console.error('[scheduled-deletion] purge failed for player:', id, e?.message ?? 'unknown');
    }
  }

  return { purgedCount: purgedIds.length, purgedIds };
}
