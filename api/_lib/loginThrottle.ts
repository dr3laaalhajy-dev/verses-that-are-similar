/**
 * Locks repeated wrong logins (player login and admin login), stored in login_attempts
 * (supabase/hotfix/10-login-attempts.sql). Four counters per attempt:
 *
 *   device   account + this device + IP   5 fails / 10 min  -> 10 min lock (everyone)
 *   network  account + IP                20 fails / 10 min  -> 10 min lock (unknown devices)
 *   account  account alone               50 fails / 60 min  -> 15 min lock (unknown devices)
 *   ip       IP alone, any account       30 fails / 10 min  -> 10 min lock (unknown devices)
 *
 * A "known" device is one that logged in to this account before (kept 90 days): it is not
 * stopped by the network / account / ip locks, so an attack on an account or on a shared
 * mobile address does not lock out its owner on their usual phone. A success clears the
 * device and network counters only (never account or ip).
 *
 * Privacy: the table holds only keyed hashes (HMAC-SHA256 with JWT_SECRET when set,
 * plain SHA-256 otherwise): never the username, the IP or the device id. Nothing from here
 * is logged or returned except the table name and the minutes to wait.
 *
 * Fail-open: a missing table or any failed query never blocks a login; only the table
 * name is logged.
 */
import { createHash, createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const LOGIN_ATTEMPTS_TABLE = 'login_attempts';
export const LOGIN_FAILED_MESSAGE = 'اسم المستخدم أو كلمة المرور غير صحيحة';

const MINUTE = 60_000;
export const KNOWN_DEVICE_MS = 90 * 24 * 60 * MINUTE;
/** Counter rows are kept one day after their window or lock ends, then cleaned. */
const KEEP_AFTER_MS = 24 * 60 * MINUTE;

export type CounterLevel = 'device' | 'network' | 'account' | 'ip';
export type LoginArea = 'player' | 'admin';

export const LEVELS: Record<CounterLevel, { limit: number; windowMs: number; lockMs: number; knownExempt: boolean }> = {
  device: { limit: 5, windowMs: 10 * MINUTE, lockMs: 10 * MINUTE, knownExempt: false },
  network: { limit: 20, windowMs: 10 * MINUTE, lockMs: 10 * MINUTE, knownExempt: true },
  account: { limit: 50, windowMs: 60 * MINUTE, lockMs: 15 * MINUTE, knownExempt: true },
  ip: { limit: 30, windowMs: 10 * MINUTE, lockMs: 10 * MINUTE, knownExempt: true },
};
const COUNTER_LEVELS = Object.keys(LEVELS) as CounterLevel[];

export interface LoginSubject {
  area: LoginArea;
  /** Who is tried: "id:<n>" for an existing account, "name:<normalized>" otherwise. */
  account: string;
  ip: string;
  /** '' when the app did not send a valid one (older versions). */
  deviceId: string;
}

export interface ThrottleDeps {
  now?: () => number;
  /** Chance of cleaning expired rows after a failure (tests pass 0 or 1). */
  cleanupChance?: number;
  random?: () => number;
}

interface CounterRow {
  key_hash: string;
  scope: string;
  fail_count: number;
  first_failed_at: string;
  locked_until: string | null;
  expires_at: string;
}

export interface LoginAttempt {
  blocked: boolean;
  retryAfterSeconds: number;
  known: boolean;
  /** True when the table could not be read: nothing is written for this attempt. */
  failOpen: boolean;
  subject: LoginSubject;
  keys: Partial<Record<CounterLevel | 'known', string>>;
  rows: Map<string, CounterRow>;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The app's login device id (a uuid), or '' for anything else. */
export function cleanLoginDeviceId(value: unknown): string {
  return typeof value === 'string' && UUID.test(value.trim()) ? value.trim().toLowerCase() : '';
}

/** Lower case, no leading @, no spaces around. */
export function normalizeLoginIdentifier(value: unknown): string {
  return String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
}

/** "id:<n>" for an existing account (same counters whatever name it was typed with). */
export function loginAccountKey(existingId: unknown, typed: unknown): string {
  const id = existingId === undefined || existingId === null ? '' : String(existingId).trim();
  return id ? `id:${id}` : `name:${normalizeLoginIdentifier(typed)}`;
}

/** The caller's address as Vercel reports it ('' when unknown). */
export function clientIp(headers: Record<string, unknown> | undefined): string {
  const pick = (name: string) => {
    const v = headers?.[name];
    const s = Array.isArray(v) ? v[0] : v;
    return typeof s === 'string' ? s.split(',')[0].trim() : '';
  };
  const ip = pick('x-vercel-forwarded-for') || pick('x-forwarded-for') || pick('x-real-ip');
  return ip.slice(0, 100);
}

// ---------------------------------------------------------------------------
// Hashing
// ---------------------------------------------------------------------------

function hashKey(parts: string[]): string {
  const text = ['v1', ...parts].join('\u0000');
  const secret = process.env.JWT_SECRET;
  return secret && secret.trim()
    ? createHmac('sha256', secret).update(text).digest('hex')
    : createHash('sha256').update(text).digest('hex');
}

export function loginKeys(s: LoginSubject): LoginAttempt['keys'] {
  const keys: LoginAttempt['keys'] = {
    device: hashKey(['device', s.area, s.account, s.deviceId || '-', s.ip || '-']),
    account: hashKey(['account', s.area, s.account]),
  };
  if (s.ip) {
    keys.network = hashKey(['network', s.area, s.account, s.ip]);
    keys.ip = hashKey(['ip', s.area, s.ip]);
  }
  if (s.deviceId) keys.known = hashKey(['known', s.area, s.account, s.deviceId]);
  return keys;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** Minutes rounded up, in Arabic: دقيقة / دقيقتين / 3-10 دقائق / 11+ دقيقة. */
export function lockedMessage(retryAfterSeconds: number): string {
  const m = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  const words = m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  return `محاولات كثيرة، حاول بعد ${words}`;
}

/** A real bcrypt hash compared when the account does not exist, so both take the same time. */
let dummyHash: Promise<string> | null = null;
export function dummyPasswordHash(): Promise<string> {
  if (!dummyHash) dummyHash = bcrypt.hash('matin-no-such-account', 10);
  return dummyHash;
}

// ---------------------------------------------------------------------------
// Database (fail-open)
// ---------------------------------------------------------------------------

function logUnavailable() {
  // Table name only: never a key, a hash, an address or an account.
  console.error('[login-throttle] unavailable:', LOGIN_ATTEMPTS_TABLE);
}

async function attempt<T>(fn: () => PromiseLike<{ data?: T; error?: unknown }>): Promise<{ ok: boolean; data?: T }> {
  try {
    const { data, error } = await fn();
    if (error) {
      logUnavailable();
      return { ok: false };
    }
    return { ok: true, data };
  } catch {
    logUnavailable();
    return { ok: false };
  }
}

const iso = (ms: number) => new Date(ms).toISOString();
const ms = (value: string | null | undefined) => (value ? Date.parse(value) : NaN);

/** Reads the counters before the password is checked. Never throws. */
export async function beginLoginAttempt(db: any, subject: LoginSubject, deps: ThrottleDeps = {}): Promise<LoginAttempt> {
  const now = (deps.now ?? Date.now)();
  const keys = loginKeys(subject);
  const result: LoginAttempt = { blocked: false, retryAfterSeconds: 0, known: false, failOpen: false, subject, keys, rows: new Map() };

  const read = await attempt<CounterRow[]>(() =>
    db.from(LOGIN_ATTEMPTS_TABLE)
      .select('key_hash, scope, fail_count, first_failed_at, locked_until, expires_at')
      .in('key_hash', Object.values(keys)),
  );
  if (!read.ok) {
    result.failOpen = true;
    return result;
  }
  for (const row of read.data ?? []) result.rows.set(row.key_hash, row);

  const knownRow = keys.known ? result.rows.get(keys.known) : undefined;
  result.known = Boolean(knownRow && ms(knownRow.expires_at) > now);

  let waitMs = 0;
  for (const level of COUNTER_LEVELS) {
    const key = keys[level];
    if (!key || (LEVELS[level].knownExempt && result.known)) continue;
    const until = ms(result.rows.get(key)?.locked_until);
    if (until > now) waitMs = Math.max(waitMs, until - now);
  }
  if (waitMs > 0) {
    result.blocked = true;
    result.retryAfterSeconds = Math.ceil(waitMs / 1000);
  }
  return result;
}

function nextCounter(level: CounterLevel, key: string, row: CounterRow | undefined, now: number): CounterRow {
  const { limit, windowMs, lockMs } = LEVELS[level];
  const lockedUntil = ms(row?.locked_until);
  const lockEnded = Number.isFinite(lockedUntil) && lockedUntil <= now;
  const fresh = !row || lockEnded || now - ms(row.first_failed_at) > windowMs || !Number.isFinite(ms(row.first_failed_at));
  const count = fresh ? 1 : (Number(row!.fail_count) || 0) + 1;
  const first = fresh ? now : ms(row!.first_failed_at);
  let until: number | null = !fresh && lockedUntil > now ? lockedUntil : null;
  if (count >= limit && until === null) until = now + lockMs;
  return {
    key_hash: key,
    scope: level,
    fail_count: count,
    first_failed_at: iso(first),
    locked_until: until === null ? null : iso(until),
    expires_at: iso(Math.max(first + windowMs, until ?? 0) + KEEP_AFTER_MS),
  };
}

/** Counts a wrong login on every counter. Never throws. */
export async function recordLoginFailure(db: any, a: LoginAttempt, deps: ThrottleDeps = {}): Promise<void> {
  if (a.failOpen) return;
  const now = (deps.now ?? Date.now)();
  const rows = COUNTER_LEVELS
    .filter((level) => a.keys[level])
    .map((level) => ({ ...nextCounter(level, a.keys[level]!, a.rows.get(a.keys[level]!), now), updated_at: iso(now) }));
  await attempt(() => db.from(LOGIN_ATTEMPTS_TABLE).upsert(rows, { onConflict: 'key_hash' }));

  const chance = deps.cleanupChance ?? 0.05;
  if ((deps.random ?? Math.random)() < chance) {
    await attempt(() => db.from(LOGIN_ATTEMPTS_TABLE).delete().lt('expires_at', iso(now)));
  }
}

/** Clears this device's and this network's counters and remembers the device. Never throws. */
export async function recordLoginSuccess(db: any, a: LoginAttempt, deps: ThrottleDeps = {}): Promise<void> {
  if (a.failOpen) return;
  const now = (deps.now ?? Date.now)();
  const clear = [a.keys.device, a.keys.network].filter(Boolean) as string[];
  await attempt(() => db.from(LOGIN_ATTEMPTS_TABLE).delete().in('key_hash', clear));
  if (a.keys.known) {
    await attempt(() =>
      db.from(LOGIN_ATTEMPTS_TABLE).upsert(
        {
          key_hash: a.keys.known,
          scope: 'known',
          fail_count: 0,
          first_failed_at: iso(now),
          locked_until: null,
          expires_at: iso(now + KNOWN_DEVICE_MS),
          updated_at: iso(now),
        },
        { onConflict: 'key_hash' },
      ),
    );
  }
}
