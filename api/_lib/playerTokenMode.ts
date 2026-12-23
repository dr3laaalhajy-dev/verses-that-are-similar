/**
 * The one switch for player tokens: `playerTokenMode`, the same for every player.
 *
 *   off      nothing is checked (the default)
 *   warn     every request is checked and counted (playerTokenWarnings.ts); none is changed or refused
 *   enforce  no token: 401, another player's identity: 403, an unlisted action: 400
 *
 * Kept in its own system_settings row, inside the JSON column (SQL 32), like the other settings of
 * rows 2 to 10. The old REQUIRE_PLAYER_TOKEN environment variable is no longer read.
 *
 * Read at most once in MODE_CACHE_MS per server instance. A failed read never refuses anyone by
 * itself: the last known mode stays, or `off` when none is known.
 */
export const PLAYER_TOKEN_MODES = ['off', 'warn', 'enforce'] as const;
export type PlayerTokenMode = (typeof PLAYER_TOKEN_MODES)[number];

export const TOKEN_MODE_ROW_ID = 11;
export const MODE_CACHE_MS = 30 * 1000;
/** After a failed read: soon enough to recover, without a read for every request. */
export const MODE_RETRY_MS = 5 * 1000;
const READ_TIMEOUT_MS = 2 * 1000;

let known: PlayerTokenMode | null = null;
let validUntil = 0;
let reading: Promise<void> | null = null;
let pinned: PlayerTokenMode | null = null;

/** Rejects when `work` takes longer than `ms`. */
export async function within<T>(ms: number, work: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The saved mode; null when it was never set (or is not one of the three). Throws when unreadable. */
export async function loadPlayerTokenMode(db: any): Promise<PlayerTokenMode | null> {
  const { data, error } = await within<any>(
    READ_TIMEOUT_MS,
    db.from('system_settings').select('*').eq('id', TOKEN_MODE_ROW_ID).maybeSingle()
  );
  if (error) throw new Error('unreadable');
  const saved = data?.version_control?.playerTokenMode ?? data?.versionControl?.playerTokenMode;
  return PLAYER_TOKEN_MODES.includes(saved) ? saved : null;
}

/** The mode to apply now. Never throws. */
export async function readPlayerTokenMode(db: any, now: () => number = Date.now): Promise<PlayerTokenMode> {
  if (pinned) return pinned;
  if (now() >= validUntil) {
    reading ??= loadPlayerTokenMode(db)
      .then(
        (mode) => { known = mode ?? 'off'; validUntil = now() + MODE_CACHE_MS; },
        () => {
          console.error(`[playerTokenMode] not readable, staying on "${known ?? 'off'}"`);
          validUntil = now() + MODE_RETRY_MS;
        }
      )
      .finally(() => { reading = null; });
    await reading;
  }
  return known ?? 'off';
}

/** Test helper: a fixed mode, or null to forget everything and read again. */
export function __setPlayerTokenModeForTests(mode: PlayerTokenMode | null): void {
  pinned = mode;
  known = null;
  validUntil = 0;
}
