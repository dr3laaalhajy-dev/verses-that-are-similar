import { createHash, createHmac } from 'node:crypto';
import type { VercelRequest } from '@vercel/node';
import { addDays, streakDayOf } from './streakDay.js';

/**
 * What the `warn` mode would have refused, for the founder's card (SQL 33, server only).
 *
 * One row for each different player, day, result and platform; nothing is written the second time.
 * Privacy: the player is a keyed hash, never an id or a name. No token, password, address or
 * request content is stored or logged.
 */
export const WARNINGS_TABLE = 'player_token_warnings';
export const WARNING_RESULTS = ['no_token', 'invalid_token', 'identity_mismatch', 'unlisted_action'] as const;
export type WarningResult = (typeof WARNING_RESULTS)[number];
export type Platform = 'app' | 'mobile_web' | 'desktop_web' | 'unknown';
export const WARNINGS_KEEP_DAYS = 30;

/** Requests that name no known player share this key, so invented names never fill the table. */
const UNKNOWN_PLAYER = 'unknown';
const PAGE = 1000;
const MAX_PAGES = 20;
const SEEN_MAX = 2000;
/** With SQL 33 not run, how long before trying to write again. */
const NO_TABLE_WAIT_MS = 60 * 1000;

const isNoTable = (error: any) => ['42P01', 'PGRST205'].includes(String(error?.code));

/** Already written by this instance today. */
let seenDay = '';
const seen = new Set<string>();
let noTableUntil = 0;

export function platformOf(req: Pick<VercelRequest, 'headers'>): Platform {
  const header = (name: string) => String(req.headers?.[name] ?? '');
  const agent = header('user-agent');
  if (/^(capacitor|ionic):|^https?:\/\/localhost$/i.test(header('origin')) || /; wv\)|^Dalvik|okhttp/i.test(agent)) return 'app';
  if (!agent) return 'unknown';
  if (/Mobi|Android|iPhone|iPad/i.test(agent)) return 'mobile_web';
  return /Mozilla/i.test(agent) ? 'desktop_web' : 'unknown';
}

function playerKey(playerId: number | null): string {
  if (playerId === null) return UNKNOWN_PLAYER;
  const text = `token-warning|${playerId}`;
  const secret = process.env.JWT_SECRET;
  return secret ? createHmac('sha256', secret).update(text).digest('hex') : createHash('sha256').update(text).digest('hex');
}

/**
 * Counts one player for today. `who` tells players apart in this instance's memory only;
 * `findId` (a database read) runs just once for it.
 */
export async function recordTokenWarning(
  db: any,
  req: Pick<VercelRequest, 'headers'>,
  result: WarningResult,
  who: string,
  findId: () => Promise<number | null>,
  now = Date.now()
): Promise<void> {
  if (now < noTableUntil) return;
  const day = streakDayOf(now);
  if (day !== seenDay || seen.size >= SEEN_MAX) {
    seen.clear();
    seenDay = day;
  }
  const platform = platformOf(req);
  const mark = [result, platform, who].join('|');
  if (seen.has(mark)) return;

  const { error } = await db.from(WARNINGS_TABLE).upsert(
    { day, result, platform, player_key: playerKey(await findId()) },
    { onConflict: 'day,result,platform,player_key', ignoreDuplicates: true }
  );
  if (!error) seen.add(mark);
  else if (isNoTable(error)) noTableUntil = now + NO_TABLE_WAIT_MS;
  else console.error(`[playerTokenWarnings] not saved (code ${String(error.code ?? 'unknown').slice(0, 16)})`);
}

type Counts = Record<WarningResult, number>;
export type WarningCounts =
  | { available: false }
  | { available: true; today: Counts; week: Counts; app: Counts; unknown: boolean };

/** Different players for each result, today and in the last 7 days (`app`: the week's, from the app). */
export async function countTokenWarnings(db: any, now = Date.now()): Promise<WarningCounts> {
  const today = streakDayOf(now);
  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from(WARNINGS_TABLE)
      .select('day, result, platform, player_key')
      .gte('day', addDays(today, -6))
      .order('day').order('result').order('platform').order('player_key')
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (isNoTable(error)) return { available: false };
    if (error) throw new Error('token warnings');
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  const known = rows.filter((r) => r.player_key !== UNKNOWN_PLAYER);
  const count = (keep: (r: any) => boolean) => Object.fromEntries(WARNING_RESULTS.map((result) => [
    result,
    new Set(known.filter((r) => r.result === result && keep(r)).map((r) => r.player_key)).size,
  ])) as Counts;
  return {
    available: true,
    today: count((r) => String(r.day) === today),
    week: count(() => true),
    app: count((r) => r.platform === 'app'),
    unknown: known.length < rows.length,
  };
}

/** Daily cleanup. Returns false when nothing could be deleted (SQL 33 not run, or a database failure). */
export async function purgeTokenWarnings(db: any, now = Date.now()): Promise<boolean> {
  try {
    const { error } = await db.from(WARNINGS_TABLE).delete().lt('day', addDays(streakDayOf(now), -WARNINGS_KEEP_DAYS));
    return !error;
  } catch {
    return false;
  }
}

/** Test helper. */
export function __forgetTokenWarningsForTests(): void {
  seen.clear();
  seenDay = '';
  noTableUntil = 0;
}
