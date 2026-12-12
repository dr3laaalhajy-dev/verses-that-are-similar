/**
 * Server side of the preset profile pictures ("avatarId", 09-avatar-id.sql).
 * Until 09 is run the column does not exist: reads leave the rows as they are (first letter
 * shown) and set-avatar answers 200 without saving. Each case is logged once per instance.
 */
import { isValidAvatarId } from './avatars.js';

/** A missing "avatarId" column error (09 SQL not run on this database). */
export function isMissingAvatarColumn(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const text = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return (code === '42703' || code === 'PGRST204' || /column/i.test(text)) && text.includes('avatarId');
}

let loggedMissing = false;
/** Logs once per server instance that the 09 SQL is not run yet. */
export function logMissingAvatarColumn(where: string): void {
  if (loggedMissing) return;
  loggedMissing = true;
  console.warn(`[avatar] players."avatarId" is missing (09-avatar-id.sql not run yet); ${where}: pictures are not shown or saved.`);
}
/** Test helper. */
export function __resetAvatarLogForTests(): void { loggedMissing = false; }

/** Above this many rows the ids are not listed in the query (URL length); all set pictures are read instead. */
const IN_LIST_LIMIT = 200;

/**
 * Adds avatarId (a listed id or null) to each player row (rows with an `id`), with one extra
 * query. On any error (column missing, network) the rows are returned unchanged.
 */
export async function attachAvatarIds<T extends Record<string, any>>(db: any, rows: T[] | null | undefined): Promise<T[]> {
  const list = Array.isArray(rows) ? rows : [];
  const ids = [...new Set(list.map((r) => Number(r?.id)).filter((n) => Number.isInteger(n) && n > 0))];
  if (ids.length === 0) return list;
  try {
    let q = db.from('players').select('id, avatarId').not('avatarId', 'is', null);
    if (ids.length <= IN_LIST_LIMIT) q = q.in('id', ids);
    const { data, error } = await q;
    if (error) {
      if (isMissingAvatarColumn(error)) logMissingAvatarColumn('reading pictures');
      return list;
    }
    const byId = new Map<number, string>();
    for (const r of data || []) if (isValidAvatarId(r?.avatarId)) byId.set(Number(r.id), r.avatarId);
    return list.map((r) => (r && typeof r === 'object' ? { ...r, avatarId: byId.get(Number(r.id)) ?? null } : r));
  } catch {
    return list;
  }
}
