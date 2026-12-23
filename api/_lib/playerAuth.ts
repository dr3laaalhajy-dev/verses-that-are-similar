import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { findPlayerRow } from './playerSecurity.js';
import { extractBearerToken, requirePlayer, sessionFailureStatus, verifyPlayerSession, type SessionDeps, type SessionFailureCode } from './playerSession.js';
import { readPlayerTokenMode, within } from './playerTokenMode.js';
import { recordTokenWarning, type WarningResult } from './playerTokenWarnings.js';

/**
 * "Who is acting?" for player endpoints, when playerTokenMode is `enforce`.
 *
 * - The acting player comes ONLY from the session token (requirePlayer -> 401 SESSION_*).
 * - Identity values the client still sends (playerId, username, name, x-player-* headers...)
 *   are used for verification only: each one must name the token's player, otherwise 403
 *   { code: 'FORBIDDEN' } with no details. A name nobody has any more (kept on the device from
 *   before a rename) claims nobody, so it is not refused.
 * - After the check, those values are replaced by the token player's own id/name/username, so
 *   the existing handler code always operates on the token player.
 * - `off`: nothing here runs. `warn`: the same checks run and are only counted; the request and the
 *   answer are unchanged.
 */

export type IdentityKind = 'id' | 'name' | 'username';

export interface ActorSpec {
  /** Body/query fields that name the ACTING player (never fields naming another player). */
  fields?: Record<string, IdentityKind>;
  /** Request headers that name the acting player (lower-case). */
  headers?: Record<string, IdentityKind>;
}

export interface ActingPlayer {
  id: number;
  name: string | null;
  username: string | null;
  uniquePlayerId: string | null;
  /** Full players row (server side only; never sent to the client as is). */
  row: any;
}

export type ActorGate =
  | { enforced: false; observed?: ActingPlayer }
  | { enforced: true; actor: ActingPlayer };

export type PlayerAuthDeps = SessionDeps;

export const FORBIDDEN_BODY = { code: 'FORBIDDEN' } as const;
export const UNKNOWN_ACTION_BODY = { code: 'UNKNOWN_ACTION' } as const;

function stripAt(v: string): string {
  return v.trim().replace(/^@+/, '');
}

/** Values the old app sends for "nothing": they claim no identity. */
export function isEmptyClaim(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') {
    const t = value.trim();
    return t === '' || t === 'undefined' || t === 'null';
  }
  return false;
}

/** True if the value names this player by id, uniquePlayerId, username (with or without @) or name. */
export function identifierMatchesPlayer(value: unknown, player: any): boolean {
  if (!player) return false;
  if (typeof value === 'number') return Number.isInteger(value) && value === Number(player.id);
  if (typeof value !== 'string') return false;
  const raw = value.trim();
  if (!raw) return false;
  if (/^\d+$/.test(raw) && Number(raw) === Number(player.id)) return true;
  if (player.uniquePlayerId && raw.toUpperCase() === String(player.uniquePlayerId).trim().toUpperCase()) return true;
  const lower = stripAt(raw).toLowerCase();
  if (player.username && lower && lower === stripAt(String(player.username)).toLowerCase()) return true;
  if (player.name && raw.toLowerCase() === String(player.name).trim().toLowerCase()) return true;
  return false;
}

function headerValue(req: Pick<VercelRequest, 'headers'>, name: string): unknown {
  const v = req.headers?.[name];
  return Array.isArray(v) ? v[0] : v;
}

function valueFor(kind: IdentityKind, actor: ActingPlayer): string {
  if (kind === 'id') return String(actor.id);
  if (kind === 'username') return actor.username || actor.name || String(actor.id);
  return actor.name || actor.username || String(actor.id);
}

function sendForbidden(res: VercelResponse): null {
  res.status(403).json(FORBIDDEN_BODY);
  return null;
}

type LoadedPlayer = { ok: true; actor: ActingPlayer } | { ok: false; code: SessionFailureCode };

/** The token's player (full row). A database failure is SESSION_UNAVAILABLE, never a signed-out player. */
async function loadPlayer(playerId: number, db: any): Promise<LoadedPlayer> {
  let row: any = null;
  try {
    const { data, error } = await db.from('players').select('*').eq('id', playerId).maybeSingle();
    if (error) return { ok: false, code: 'SESSION_UNAVAILABLE' };
    row = data;
  } catch {
    return { ok: false, code: 'SESSION_UNAVAILABLE' };
  }
  if (!row) return { ok: false, code: 'SESSION_INVALID' };
  return {
    ok: true,
    actor: {
      id: Number(row.id),
      name: row.name ?? null,
      username: row.username ?? null,
      uniquePlayerId: row.uniquePlayerId ?? null,
      row,
    },
  };
}

/** Every identity value of the request, or null when a list names several players at once. */
function identityClaims(req: VercelRequest, spec: ActorSpec): unknown[] | null {
  const claims: unknown[] = [];
  for (const field of Object.keys(spec.fields ?? {})) {
    for (const source of [req.body, req.query] as any[]) {
      if (!source || typeof source !== 'object' || !(field in source)) continue;
      const v = source[field];
      if (Array.isArray(v) && v.length !== 1) return null;
      claims.push(Array.isArray(v) ? v[0] : v);
    }
  }
  for (const name of Object.keys(spec.headers ?? {})) claims.push(headerValue(req, name));
  return claims.filter((v) => !isEmptyClaim(v));
}

/**
 * A name or username that no player has: the device still holds the name from before a rename.
 * An id, or a name another player has today, is never "old".
 */
async function isOldName(claim: unknown, db: any): Promise<boolean> {
  if (typeof claim !== 'string' || /^\s*(\d+|MT-.*)\s*$/i.test(claim)) return false;
  return !(await findPlayerRow(db, { username: claim, usernameCaseInsensitive: true, name: claim }, 'id'));
}

/** True if the request claims to be nobody but this player. */
async function claimsOnlyPlayer(req: VercelRequest, spec: ActorSpec, player: any, db: any): Promise<boolean> {
  const claims = identityClaims(req, spec);
  if (!claims) return false;
  for (const claim of claims) {
    if (!identifierMatchesPlayer(claim, player) && !(await isOldName(claim, db))) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// warn: the same checks, counted only
// ---------------------------------------------------------------------------
const WARN_TIMEOUT_MS = 2 * 1000;
/** Used to tell players apart when an unlisted action has no spec of its own. */
const ANY_IDENTITY: ActorSpec = { fields: { playerId: 'id', username: 'username', name: 'name', currentUsername: 'username' } };

/** Runs a check of the warn mode: it can neither fail the request nor hold it for long. */
async function quietly<T>(work: () => Promise<T | null>): Promise<T | null> {
  try {
    return await within(WARN_TIMEOUT_MS, work());
  } catch {
    return null;
  }
}

/** The player a request without a valid token says it is (a claim, only used for counting). */
async function countClaimed(req: VercelRequest, spec: ActorSpec, result: WarningResult, db: any): Promise<void> {
  const claim = String(identityClaims(req, spec)?.[0] ?? '').trim().toLowerCase();
  await recordTokenWarning(db, req, result, `claim:${claim}`, async () => {
    const row = claim && (await findPlayerRow(db, {
      id: /^\d+$/.test(claim) ? claim : undefined, uniquePlayerId: claim, username: claim, usernameCaseInsensitive: true, name: claim,
    }, 'id'));
    return row ? Number(row.id) : null;
  });
}

const countActor = (req: VercelRequest, actor: ActingPlayer, result: WarningResult, db: any) =>
  recordTokenWarning(db, req, result, `player:${actor.id}`, async () => actor.id);

/** Counts what enforcePlayerActor would refuse; returns the player when it would accept. */
async function observeActor(req: VercelRequest, spec: ActorSpec, db: any, deps?: PlayerAuthDeps): Promise<ActingPlayer | null> {
  if (!extractBearerToken(req)) {
    const sent = /^Bearer\s+\S/i.test(String(headerValue(req, 'authorization') ?? ''));
    await countClaimed(req, spec, sent ? 'invalid_token' : 'no_token', db);
    return null;
  }
  const session = await verifyPlayerSession(req, deps);
  const loaded: LoadedPlayer = session.ok === true ? await loadPlayer(session.session.playerId, db) : session;
  if (loaded.ok === false) {
    if (loaded.code !== 'SESSION_UNAVAILABLE') await countClaimed(req, spec, 'invalid_token', db);
    return null;
  }
  if (await claimsOnlyPlayer(req, spec, loaded.actor.row, db)) return loaded.actor;
  await countActor(req, loaded.actor, 'identity_mismatch', db);
  return null;
}

/**
 * Default deny (enforce): an action that is neither in the endpoint's ACTOR_SPECS nor in its
 * explicit PUBLIC_ACTIONS list is refused with 400 { code: 'UNKNOWN_ACTION' }. Returns true if the
 * response was sent. `warn` counts it; `off` does nothing.
 */
export async function rejectUnlistedAction(
  req: VercelRequest,
  action: unknown,
  actorSpecs: Record<string, ActorSpec>,
  publicActions: ReadonlySet<string>,
  res: VercelResponse
): Promise<boolean> {
  const name = typeof action === 'string' ? action : '';
  if (Object.prototype.hasOwnProperty.call(actorSpecs, name) || publicActions.has(name)) return false;
  const mode = await readPlayerTokenMode(supabaseAdmin);
  if (mode === 'warn') {
    await quietly(async () => {
      const session = await verifyPlayerSession(req);
      if (session.ok === true) {
        const { playerId } = session.session;
        await recordTokenWarning(supabaseAdmin, req, 'unlisted_action', `player:${playerId}`, async () => playerId);
      } else {
        await countClaimed(req, ANY_IDENTITY, 'unlisted_action', supabaseAdmin);
      }
      return null;
    });
  }
  if (mode !== 'enforce') return false;
  res.status(400).json(UNKNOWN_ACTION_BODY);
  return true;
}

/**
 * Gate for an action that modifies data of / acts on behalf of a player.
 * off, warn: { enforced: false } and the caller continues exactly as before (`observed`, in warn:
 * the player who would have been accepted). enforce: { enforced: true, actor } when the token is
 * valid and every claimed identity matches, or null when a 401/403/503 response was already sent.
 */
export async function enforcePlayerActor(
  req: VercelRequest,
  res: VercelResponse,
  spec: ActorSpec = {},
  deps?: PlayerAuthDeps
): Promise<ActorGate | null> {
  const db = deps?.db ?? supabaseAdmin;
  const mode = await readPlayerTokenMode(db);
  if (mode === 'warn') {
    const observed = await quietly(() => observeActor(req, spec, db, deps));
    return observed ? { enforced: false, observed } : { enforced: false };
  }
  if (mode !== 'enforce') return { enforced: false };

  // No token at all while enforcement is on: tell the app this refusal comes from the switch,
  // so a player who signed in before tokens existed is sent to sign in again (and only then).
  if (!extractBearerToken(req)) {
    res.status(401).json({ code: 'SESSION_INVALID', tokenRequired: true });
    return null;
  }

  const session = await requirePlayer(req, res, deps);
  if (!session) return null;
  const loaded = await loadPlayer(session.playerId, db);
  if (loaded.ok === false) {
    res.status(sessionFailureStatus(loaded.code)).json({ code: loaded.code });
    return null;
  }
  const { actor } = loaded;

  const body: any = req.body && typeof req.body === 'object' ? req.body : null;
  const query: any = req.query && typeof req.query === 'object' ? req.query : null;
  const fields = spec.fields ?? {};
  const headers = spec.headers ?? {};

  // 1) Verify: every identity value present in the request must name the token's player.
  if (!(await claimsOnlyPlayer(req, spec, actor.row, db))) return sendForbidden(res);

  // 2) Act as the token's player: overwrite the identity values the handler will read.
  const isGet = (req.method || 'GET').toUpperCase() === 'GET';
  for (const [field, kind] of Object.entries(fields)) {
    const value = valueFor(kind, actor);
    if (body) body[field] = value;
    else if (!isGet) (req as any).body = { ...(req.body || {}), [field]: value };
    if (query && (isGet || field in query)) query[field] = value;
  }
  for (const [name, kind] of Object.entries(headers)) {
    if (headerValue(req, name) !== undefined) (req.headers as any)[name] = valueFor(kind, actor);
  }

  (req as any).actingPlayer = actor;
  return { enforced: true, actor };
}

/** The acting player set by enforcePlayerActor on this request, if enforcement ran. */
export function getActingPlayer(req: VercelRequest): ActingPlayer | null {
  return ((req as any).actingPlayer as ActingPlayer) ?? null;
}

/** Whether the player owns the room (rooms.player1Id); false for a missing room, null when unreadable. */
async function ownsRoom(roomId: unknown, playerId: unknown, db: any): Promise<boolean | null> {
  if (isEmptyClaim(roomId) || typeof roomId === 'object') return false;
  try {
    const { data, error } = await db.from('rooms').select('id, player1Id').eq('id', String(roomId)).maybeSingle();
    if (error) return null;
    return Boolean(data) && String(data.player1Id) === String(playerId);
  } catch {
    return null;
  }
}

/** 403 unless the actor is the room's owner (also if the room is missing); 503 on a database failure. */
export async function enforceRoomOwner(
  roomId: unknown,
  actor: ActingPlayer,
  res: VercelResponse,
  deps?: PlayerAuthDeps
): Promise<boolean> {
  const owns = await ownsRoom(roomId, actor.id, deps?.db ?? supabaseAdmin);
  if (owns === null) res.status(503).json({ code: 'SESSION_UNAVAILABLE' });
  else if (!owns) sendForbidden(res);
  return owns === true;
}

/** warn: counts what enforceRoomOwner would refuse. */
export async function observeRoomOwner(req: VercelRequest, roomId: unknown, actor: ActingPlayer): Promise<void> {
  await quietly(async () => {
    if ((await ownsRoom(roomId, actor.id, supabaseAdmin)) === false) await countActor(req, actor, 'identity_mismatch', supabaseAdmin);
    return null;
  });
}
