/**
 * Admin token check against the database (admin stage 5).
 *
 * A valid signature is not enough. The admin row is read now, and the token is accepted only when:
 *  - the row exists and revoked_at is empty;
 *  - the token's tv equals the row's token_version (bumped by change-pin, reactivate, revoke and
 *    permission changes), so older tokens stop working at once;
 *  - a token without tv (the old username/password login) belongs to an admin NOT linked to a
 *    player (player_id empty). A linked admin's token must carry tv.
 * Any read error rejects the token (fail closed). Role and canManageUsers come from the row,
 * never from the token.
 *
 * Needs the SQL 11 columns (player_id, revoked_at, token_version) on the admins table.
 */
import type { VercelRequest } from '@vercel/node';
import { verifyAdminToken } from './jwt.js';
import { supabaseAdmin } from './supabaseAdmin.js';
import { withPermissions, type AdminPermissions } from './adminPermissions.js';

export interface CurrentAdmin {
  id: number;
  username: string;
  name: string | null;
  role: string;
  isSuperAdmin: boolean;
  /** Effective: FOUNDER always; CO_FOUNDER when the row allows it; never anyone else. */
  canManageUsers: boolean;
  player_id: number | null;
  /** What the founder chose for this admin (adminPermissions.ts); null: all the role has. */
  permissions: AdminPermissions | null;
}

export type AdminRejectReason = 'missing' | 'invalid' | 'not-found' | 'revoked' | 'stale' | 'unavailable';

export type AdminAuthResult =
  | { ok: true; admin: CurrentAdmin }
  | { ok: false; reason: AdminRejectReason };

/** Columns read for the check (explicit; all exist once SQL 11 is applied). */
export const ADMIN_AUTH_COLUMNS = 'id, username, name, role, isSuperAdmin, canManageUsers, player_id, revoked_at, token_version';

/** The Bearer value of the request, or null. */
export function bearerToken(req: Pick<VercelRequest, 'headers'>): string | null {
  const header = req.headers?.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string' || !value.startsWith('Bearer ')) return null;
  const token = value.slice(7).trim();
  return token || null;
}

/** Decides from the decoded token and the row read now (pure; exported for tests). */
export function judgeAdminRow(decoded: any, row: any): AdminAuthResult {
  if (!row) return { ok: false, reason: 'not-found' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };
  const linked = row.player_id !== null && row.player_id !== undefined;
  const hasTv = decoded && decoded.tv !== undefined && decoded.tv !== null;
  if (hasTv) {
    if (Number(decoded.tv) !== Number(row.token_version ?? 0)) return { ok: false, reason: 'stale' };
  } else if (linked) {
    return { ok: false, reason: 'stale' };
  }
  const role = typeof row.role === 'string' && row.role ? row.role : 'ADMIN';
  return {
    ok: true,
    admin: {
      id: Number(row.id),
      username: row.username,
      name: row.name ?? null,
      role,
      isSuperAdmin: !!row.isSuperAdmin,
      canManageUsers: role === 'FOUNDER' || (role === 'CO_FOUNDER' && row.canManageUsers === true),
      player_id: linked ? Number(row.player_id) : null,
      permissions: row.permissions ?? null,
    },
  };
}

/** Checks an admin token: signature, then the admin row read now. */
export async function authenticateAdminToken(token: string | null | undefined, db: any = supabaseAdmin): Promise<AdminAuthResult> {
  if (!token) return { ok: false, reason: 'missing' };
  let decoded: any;
  try {
    decoded = verifyAdminToken(token);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  const adminId = Number(decoded?.adminId);
  if (!Number.isInteger(adminId) || adminId <= 0) return { ok: false, reason: 'invalid' };
  try {
    const { data, error } = await withPermissions<{ data: any; error: any }>(ADMIN_AUTH_COLUMNS, (columns) => db.from('admins').select(columns).eq('id', adminId).maybeSingle());
    if (error) {
      console.warn(`[adminAuth] admin read failed (code ${String(error.code || 'unknown')})`);
      return { ok: false, reason: 'unavailable' };
    }
    return judgeAdminRow(decoded, data);
  } catch {
    console.warn('[adminAuth] admin read failed (code exception)');
    return { ok: false, reason: 'unavailable' };
  }
}

/** Checks the request's Bearer admin token. */
export function authenticateAdminRequest(req: Pick<VercelRequest, 'headers'>, db: any = supabaseAdmin): Promise<AdminAuthResult> {
  return authenticateAdminToken(bearerToken(req), db);
}
