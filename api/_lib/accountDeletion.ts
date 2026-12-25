/**
 * Removes or anonymizes everything a player left in other tables when they delete
 * their account (the players row itself is deleted by the caller, last).
 *
 * Rules:
 * - Only unique identities are matched: the player id, uniquePlayerId and username
 *   (with and without "@"). A display name is never used: names are not unique.
 * - Every write is one plain equality on one column (no wide .or()).
 * - Column types differ between projects (uuid or text): each value is sent on its
 *   own, and "this value cannot exist in this column" (or a missing table/column) means
 *   there is nothing to remove there, not a failure.
 * - A table that really fails is reported by name only (no personal data in logs),
 *   and the other tables still run.
 * - Group rooms are kept: only this player's own entry (playersProgress[player.id])
 *   and a last reaction whose playerId is this player are anonymized. The one room
 *   deleted is a room this player created that never started (status WAITING).
 * - A device token sent by the app removes only the device_tokens rows whose token
 *   (or fcm_token) is exactly that value.
 * - In production notifications.user_id and device_tokens.user_id are uuid columns
 *   (they hold no player id), so they are not used: notifications go by receiver_id,
 *   and device_tokens has no column tied to the player, only this device's token.
 * - room_participants is legacy (nothing inserts into it); a missing table or column
 *   there is "nothing to remove", like everywhere else.
 */

export const DELETED_PLAYER_NAME = 'لاعب محذوف';

/** Postgres / PostgREST codes that mean "no such value / column / table here". */
const NOTHING_THERE = new Set([
  '22P02', // invalid text representation (e.g. "12" for a uuid column)
  '22003', // numeric value out of range
  '42703', // undefined column
  '42P01', // undefined table
  'PGRST204', // column not found in the schema cache
  'PGRST205', // table not found in the schema cache
]);

/** SQL 43 has not run: the function is not there. */
const NO_FUNCTION = new Set(['42883', 'PGRST202']);

export interface DeletablePlayer {
  id: number | string;
  uniquePlayerId?: string | null;
  username?: string | null;
}

export interface CleanupOptions {
  /** The FCM token of the device asking for deletion (exact match only). */
  deviceToken?: unknown;
}

/** A usable device token, or null: a non-empty string of sane length. */
export function cleanDeviceToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const token = value.trim();
  return token && token.length <= 4096 ? token : null;
}

export interface CleanupResult {
  /** Tables where a write really failed (names only). */
  failedTables: string[];
}

class TableFailure extends Error {}

/** The player's unique identities as text: id, uniquePlayerId, username, @username. */
export function playerIdentifiers(player: DeletablePlayer): string[] {
  const out = new Set<string>();
  const id = String(player.id ?? '').trim();
  if (id) out.add(id);
  const unique = String(player.uniquePlayerId ?? '').trim();
  if (unique) out.add(unique);
  const bare = String(player.username ?? '').trim().replace(/^@+/, '');
  if (bare) {
    out.add(bare);
    out.add(`@${bare}`);
  }
  return [...out];
}

async function run(query: PromiseLike<{ error?: any; data?: any }>): Promise<any> {
  const { error, data } = await query;
  if (error) {
    if (NOTHING_THERE.has(String(error.code ?? ''))) return null;
    throw new TableFailure(String(error.code ?? 'unknown'));
  }
  return data;
}

async function deleteEach(db: any, table: string, column: string, values: (string | number)[]) {
  for (const value of values) await run(db.from(table).delete().eq(column, value));
}

async function updateEach(db: any, table: string, column: string, values: (string | number)[], patch: Record<string, unknown>) {
  for (const value of values) await run(db.from(table).update(patch).eq(column, value));
}

const IDENTITY_FIELDS = ['username', 'uniquePlayerId', 'avatarId', 'activeFrame', 'equippedNameColor'];

/**
 * Deletes the rooms this player created that never started (WAITING): nobody has a
 * result there. A room that started or ended is never deleted here.
 */
async function deleteWaitingRooms(db: any, idNum: number) {
  if (!Number.isFinite(idNum)) return;
  await run(db.from('rooms').delete().eq('player1Id', idNum).eq('status', 'WAITING'));
}

/** Anonymizes this player's entry in the rooms they played in; other entries are left alone. */
async function anonymizeRooms(db: any, idStr: string, idNum: number) {
  const columns = 'id, playersProgress, lastReaction';
  const found = new Map<string, any>();
  const add = (rows: any[] | null) => { for (const r of rows ?? []) found.set(String(r.id), r); };

  // Rooms whose progress has this player's key (group and 1v1), plus the 1v1 seats.
  add(await run(db.from('rooms').select(columns).filter('playersProgress', 'cs', JSON.stringify({ [idStr]: {} }))));
  if (Number.isFinite(idNum)) {
    add(await run(db.from('rooms').select(columns).eq('player1Id', idNum)));
    add(await run(db.from('rooms').select(columns).eq('player2Id', idNum)));
  }

  const isMine = (r: any) => r && typeof r === 'object' && String(r.playerId ?? '') === idStr;
  const anonymizeReaction = (r: any) => (isMine(r) ? { ...r, playerName: DELETED_PLAYER_NAME } : r);

  for (const room of found.values()) {
    const patch: Record<string, unknown> = {};
    const progress = room.playersProgress && typeof room.playersProgress === 'object' ? { ...room.playersProgress } : null;
    if (progress) {
      let changed = false;
      const mine = progress[idStr];
      if (mine && typeof mine === 'object') {
        const entry = { ...mine, name: DELETED_PLAYER_NAME };
        for (const f of IDENTITY_FIELDS) delete entry[f];
        progress[idStr] = entry;
        changed = true;
      }
      if (isMine(progress.__lastReaction)) {
        progress.__lastReaction = anonymizeReaction(progress.__lastReaction);
        changed = true;
      }
      if (changed) patch.playersProgress = progress;
    }
    if (isMine(room.lastReaction)) patch.lastReaction = anonymizeReaction(room.lastReaction);
    if (Object.keys(patch).length) await run(db.from('rooms').update(patch).eq('id', room.id));
  }
}

/**
 * Cleans every table except players. Never throws: failures come back as table names.
 */
export async function cleanupPlayerData(db: any, player: DeletablePlayer, options: CleanupOptions = {}): Promise<CleanupResult> {
  const ids = playerIdentifiers(player);
  const idStr = String(player.id);
  const idNum = Number(player.id);
  const numericId = Number.isFinite(idNum) ? [idNum] : [];
  const deviceToken = cleanDeviceToken(options.deviceToken);
  const tokenValues = deviceToken ? [deviceToken] : [];

  const steps: [string, () => Promise<void>][] = [
    // Before the row goes: the player leaves every group, so its lead passes on. The rest goes with the row (SQL 43)
    ['groups', async () => {
      if (!Number.isFinite(idNum)) return;
      const { error } = await db.rpc('group_remove_player', { p_player: idNum });
      if (error && !NO_FUNCTION.has(String(error.code ?? ''))) throw new TableFailure(String(error.code ?? 'unknown'));
    }],
    ['friendships', async () => {
      await deleteEach(db, 'friendships', 'user_id', [idStr]);
      await deleteEach(db, 'friendships', 'friend_id', [idStr]);
      await deleteEach(db, 'friendships', 'requesterId', numericId);
      await deleteEach(db, 'friendships', 'addresseeId', numericId);
    }],
    ['notifications', () => deleteEach(db, 'notifications', 'receiver_id', numericId)],
    ['device_tokens', async () => {
      await deleteEach(db, 'device_tokens', 'token', tokenValues);
      await deleteEach(db, 'device_tokens', 'fcm_token', tokenValues);
    }],
    ['user_wird', () => deleteEach(db, 'user_wird', 'user_id', ids)],
    ['user_answers', () => deleteEach(db, 'user_answers', 'user_id', ids)],
    ['challenge_progress', () => deleteEach(db, 'challenge_progress', 'user_id', ids)],
    ['certificates', () => deleteEach(db, 'certificates', 'user_id', ids)],
    ['reactions', () => deleteEach(db, 'reactions', 'sender_id', ids)],
    ['room_participants', async () => {
      await deleteEach(db, 'room_participants', 'user_id', ids);
      await deleteEach(db, 'room_participants', 'player_id', ids);
    }],
    ['who_am_i_answers', () => updateEach(db, 'who_am_i_answers', 'user_id', ids, { player_name: DELETED_PLAYER_NAME, answer_text: '' })],
    ['who_am_i_submissions', () => updateEach(db, 'who_am_i_submissions', 'user_id', ids, { player_name: DELETED_PLAYER_NAME })],
    ['rooms', async () => {
      await deleteWaitingRooms(db, idNum);
      await anonymizeRooms(db, idStr, idNum);
    }],
  ];

  const failedTables: string[] = [];
  for (const [table, step] of steps) {
    try {
      await step();
    } catch (e: any) {
      failedTables.push(table);
      // Table name and error code only: never the player's identities or the row.
      console.error('[account-deletion] cleanup failed for table:', table, e instanceof TableFailure ? e.message : 'unexpected');
    }
  }
  return { failedTables };
}
