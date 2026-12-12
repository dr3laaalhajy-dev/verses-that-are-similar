import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import bcrypt from 'bcryptjs';
import { getAdminJwtSecret, signAdminToken, verifyAdminToken } from './_lib/jwt.js';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import {
  hashPassword,
  isUsableLookupValue,
  escapeLikePattern,
  searchContains,
  isAcceptableNewUsername,
  findUsernameOwnerId,
  toSafePlayer,
  toSafeAdmin,
  MIN_NEW_PASSWORD_LENGTH,
  NEW_PASSWORD_TOO_SHORT_MESSAGE
} from './_lib/playerSecurity.js';
import {
  beginLoginAttempt,
  recordLoginFailure,
  recordLoginSuccess,
  loginAccountKey,
  cleanLoginDeviceId,
  clientIp,
  lockedMessage,
  dummyPasswordHash,
  LOGIN_FAILED_MESSAGE
} from './_lib/loginThrottle.js';
import { requirePlayer, verifyPlayerSession } from './_lib/playerSession.js';

const RESERVED_USERNAMES = ['alaa', 'علاء', 'founder', 'المؤسس', 'superadmin', 'admin', 'root', 'system'];

/**
 * Finds an admin by username without filter injection:
 * exact .eq() first, then a case-insensitive .ilike() with wildcards escaped (literal match).
 */
async function findAdminByUsername(username: string, columns: string) {
  const clean = (username || '').trim();
  if (!clean) return null;
  const { data: exact } = await supabaseAdmin
    .from('admins')
    .select(columns)
    .eq('username', clean)
    .limit(1)
    .maybeSingle();
  if (exact) return exact as any;
  if (!isUsableLookupValue(clean)) return null;
  const { data: ci } = await supabaseAdmin
    .from('admins')
    .select(columns)
    .ilike('username', escapeLikePattern(clean))
    .limit(1)
    .maybeSingle();
  return (ci as any) || null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = (req.query.action as string) || (req.body && req.body.action);

  // Actions that DON'T require auth
  if (req.method === 'POST' && action === 'login') {
    return handleLogin(req, res);
  }
  if (req.method === 'POST' && action === 'register') {
    return handleRegister(req, res);
  }

  // Admin through the player's own session (stage 1). These use the player's Bearer token,
  // not an admin token, so they come before the admin check below.
  if (action === 'status') {
    if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
    return handleAdminStatus(req, res);
  }
  if (action === 'player-login') {
    if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
    return handlePlayerAdminLogin(req, res);
  }

  // Stage 2. With the player's session: first activation and PIN change.
  if (action === 'activate' || action === 'change-pin') {
    if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
    return action === 'activate' ? handleActivateAdmin(req, res) : handleChangePin(req, res);
  }
  // Stage 2. Founder only, checked against the admins table (not the token's role).
  if (action === 'grant-admin' || action === 'revoke-admin' || action === 'reactivate-admin' || action === 'set-admin-permissions' || action === 'linked-admins') {
    const wanted = action === 'linked-admins' ? 'GET' : 'POST';
    if (req.method !== wanted) return res.status(405).json({ message: 'Method not allowed' });
    const founder = await requireFounder(req, res);
    if (!founder) return;
    if (action === 'grant-admin') return handleGrantAdmin(req, res, founder);
    if (action === 'revoke-admin') return handleRevokeAdmin(req, res, founder);
    if (action === 'reactivate-admin') return handleReactivateAdmin(req, res, founder);
    if (action === 'set-admin-permissions') return handleSetAdminPermissions(req, res, founder);
    return handleLinkedAdmins(res);
  }

  // Authorization check for all other actions
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.split(' ')[1];
  let decoded: any;
  try {
    decoded = verifyAdminToken(token);
  } catch (err) {
    return res.status(401).json({ message: 'Invalid token' });
  }

  // Fetch current admin directly from Supabase
  const { data: currentAdmin, error: adminErr } = await supabaseAdmin
    .from('admins')
    .select('id, username, name, role, isSuperAdmin, canManageUsers')
    .eq('id', decoded.adminId)
    .maybeSingle();

  if (adminErr || !currentAdmin) {
    return res.status(401).json({ message: 'حساب المشرف غير موجود' });
  }

  const isFounder = currentAdmin.role === 'FOUNDER';
  const isPrivileged = isFounder || currentAdmin.role === 'CO_FOUNDER';

  // Privileged actions restriction (change-password is open to any authenticated admin to change their own password)
  if ((action === 'invite' || action === 'manage' || action === 'testers') && !isPrivileged) {
    return res.status(403).json({ message: 'هذا الإجراء مسموح للمؤسس ومساعدي المؤسس فقط' });
  }

  const canManageUsers = isFounder || (currentAdmin.role === 'CO_FOUNDER' && currentAdmin.canManageUsers);

  if (action === 'users' && !canManageUsers) {
    return res.status(403).json({ message: 'ليس لديك صلاحية لإدارة المستخدمين' });
  }

  if (action === 'toggle-user-permission' && !isFounder) {
    return res.status(403).json({ message: 'تعديل صلاحيات إدارة المستخدمين متاح للمؤسس فقط' });
  }

  switch (action) {
    case 'me':
      return res.status(200).json({
        id: currentAdmin.id,
        username: currentAdmin.username,
        name: currentAdmin.name,
        role: currentAdmin.role || 'ADMIN',
        isSuperAdmin: currentAdmin.isSuperAdmin,
        canManageUsers: !!canManageUsers
      });
    case 'invite':
      return handleInvite(req, res, currentAdmin);
    case 'manage':
      return handleManage(req, res, currentAdmin);
    case 'change-password':
      return handleChangePassword(req, res, currentAdmin);
    case 'users':
      return handleUsers(req, res, currentAdmin);
    case 'toggle-user-permission':
      return handleToggleUserPermission(req, res, currentAdmin);
    case 'testers':
      return handleTesters(req, res, currentAdmin);
    default:
      return res.status(400).json({ message: 'Invalid action' });
  }
}

// ---------------------------------------------------------------------------
// Admin through the player's session (stage 1)
// Explicit selects, and only columns that exist in production (SQL 11 adds the link ones).
// ---------------------------------------------------------------------------

/** The answer to any failed player-login: one message, whatever the reason. */
export const PLAYER_ADMIN_LOGIN_FAILED = 'بيانات الدخول غير صحيحة';
/** No valid player session (an old app that sends none). */
export const PLAYER_ADMIN_NEEDS_UPDATE = 'حدّث التطبيق';
/** Lifetime of an admin token issued by player-login. */
export const PLAYER_ADMIN_TOKEN_TTL = '12h';

/**
 * The admin row linked to this player and not revoked, or null.
 * Any read error (e.g. the SQL 11 columns are not there yet) counts as "no admin", logged
 * with the error code only.
 */
async function findAdminByPlayer(playerId: number, columns: string): Promise<any | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('admins')
      .select(columns)
      .eq('player_id', playerId)
      .is('revoked_at', null)
      .limit(1)
      .maybeSingle();
    if (error) {
      console.warn(`[admin] player link unavailable (code ${String(error.code || 'unknown')})`);
      return null;
    }
    return data || null;
  } catch {
    console.warn('[admin] player link unavailable (code exception)');
    return null;
  }
}

/** GET ?action=status: is the signed-in player an admin? Nothing else is returned. */
async function handleAdminStatus(req: VercelRequest, res: VercelResponse) {
  const session = await requirePlayer(req, res);
  if (!session) return;

  const admin = await findAdminByPlayer(session.playerId, 'id, role, activated_at');
  if (!admin) return res.status(200).json({ admin: false });
  return res.status(200).json({
    admin: true,
    role: admin.role || 'ADMIN',
    activated: admin.activated_at != null
  });
}

/** POST ?action=player-login { pin, loginDeviceId }: the PIN of the admin linked to this player. */
async function handlePlayerAdminLogin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) {
    return res.status(401).json({ code: check.code, message: PLAYER_ADMIN_NEEDS_UPDATE });
  }
  const playerId = check.session.playerId;

  const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
  if (!pin) return res.status(400).json({ message: 'الرمز مطلوب' });

  try {
    const admin = await findAdminByPlayer(playerId, 'id, role, canManageUsers, password, activated_at, token_version');

    // Same lock as the admin login (area admin), one counter per admin, or per player when none.
    const attempt = await beginLoginAttempt(supabaseAdmin, {
      area: 'admin',
      account: loginAccountKey(admin?.id, `player-${playerId}`),
      ip: clientIp(req.headers as any),
      deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
    });
    if (attempt.blocked) {
      res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
      return res.status(429).json({
        message: lockedMessage(attempt.retryAfterSeconds),
        retryAfterSeconds: attempt.retryAfterSeconds
      });
    }

    // Always one bcrypt compare (a dummy hash when there is nothing to check): same time, same answer.
    const usable = !!admin && admin.activated_at != null && typeof admin.password === 'string' && !!admin.password;
    let matches = false;
    try {
      matches = await bcrypt.compare(pin, usable ? admin.password : await dummyPasswordHash());
    } catch {
      matches = false;
    }
    if (!usable || !matches) {
      await recordLoginFailure(supabaseAdmin, attempt);
      return res.status(401).json({ message: PLAYER_ADMIN_LOGIN_FAILED });
    }
    await recordLoginSuccess(supabaseAdmin, attempt);

    const role = admin.role || 'ADMIN';
    const token = signAdminToken(
      { adminId: admin.id, playerId, role, tv: Number(admin.token_version) || 0 },
      PLAYER_ADMIN_TOKEN_TTL
    );
    return res.status(200).json({
      token,
      role,
      canManageUsers: role === 'FOUNDER' || (role === 'CO_FOUNDER' && !!admin.canManageUsers)
    });
  } catch {
    console.error('[admin] player-login failed (code exception)');
    return res.status(500).json({ message: 'حدث خطأ في تسجيل الدخول' });
  }
}

// ---------------------------------------------------------------------------
// Stage 2: grant, revoke and re-activate (founder), first activation and PIN change (player)
// Explicit selects only. Never answers with password or activation_code_hash.
// ---------------------------------------------------------------------------

/** One message for any failed activation: wrong, expired, used, or nothing to activate. */
export const ACTIVATION_FAILED = 'رمز التفعيل غير صحيح أو منتهي';
export const PIN_MIN_LENGTH = 6;
export const PIN_TOO_SHORT = 'الرمز يجب ألا يقل عن 6 خانات';
export const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;
/** Code letters: no 0/O, 1/I/L. */
export const ACTIVATION_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Username of an admin row granted to a player: never typed at the old login. */
export function grantedAdminUsername(playerId: number): string {
  return `player-${playerId}`;
}
export function isGrantedAdminUsername(username: unknown): boolean {
  return typeof username === 'string' && /^player-\d+$/i.test(username.trim());
}

/** A new one-time code, shown once as XXXX-XXXX. */
export function newActivationCode(): string {
  let raw = '';
  for (let i = 0; i < 8; i++) raw += ACTIVATION_ALPHABET[randomInt(ACTIVATION_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** What the player typed, as stored: capitals, no dash or spaces. */
export function normalizeActivationCode(value: unknown): string {
  return typeof value === 'string' ? value.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

/** Keyed hash of a code (HMAC-SHA256 with the admin JWT secret). Only this is stored. */
export function hashActivationCode(code: string): string {
  return createHmac('sha256', getAdminJwtSecret()).update(`admin-activation:${normalizeActivationCode(code)}`).digest('hex');
}

/** Constant-time check of a typed code against a stored hash (a dummy when there is none). */
function activationCodeMatches(typed: string, storedHash: unknown): boolean {
  const typedBuf = Buffer.from(hashActivationCode(typed), 'hex');
  const valid = typeof storedHash === 'string' && /^[0-9a-f]{64}$/.test(storedHash);
  const storedBuf = valid ? Buffer.from(storedHash as string, 'hex') : Buffer.alloc(32);
  return timingSafeEqual(typedBuf, storedBuf) && valid;
}

function lockedResponse(res: VercelResponse, retryAfterSeconds: number) {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  return res.status(429).json({ message: lockedMessage(retryAfterSeconds), retryAfterSeconds });
}

function issuePlayerAdminToken(admin: any, playerId: number) {
  const role = admin.role || 'ADMIN';
  const token = signAdminToken(
    { adminId: admin.id, playerId, role, tv: Number(admin.token_version) || 0 },
    PLAYER_ADMIN_TOKEN_TTL
  );
  return { token, role, canManageUsers: role === 'FOUNDER' || (role === 'CO_FOUNDER' && !!admin.canManageUsers) };
}

/**
 * The founder making this request: a valid admin token whose admin row, read now, is
 * FOUNDER and not revoked. Otherwise sends 401 / 403 and returns null.
 */
async function requireFounder(req: VercelRequest, res: VercelResponse): Promise<{ id: number; player_id: number | null } | null> {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !value.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  let decoded: any;
  try {
    decoded = verifyAdminToken(value.slice(7).trim());
  } catch {
    res.status(401).json({ message: 'Invalid token' });
    return null;
  }
  const { data, error } = await supabaseAdmin
    .from('admins')
    .select('id, role, revoked_at, player_id')
    .eq('id', Number(decoded?.adminId))
    .maybeSingle();
  if (error) {
    console.warn(`[admin] founder check failed (code ${String(error.code || 'unknown')})`);
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  if (!data || data.role !== 'FOUNDER' || data.revoked_at) {
    res.status(403).json({ message: 'هذا الإجراء للمؤسس فقط' });
    return null;
  }
  return { id: Number(data.id), player_id: data.player_id ?? null };
}

/** The admin row by id, with only what the founder routes need. */
async function findAdminById(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { data, error } = await supabaseAdmin
    .from('admins')
    .select('id, role, player_id, revoked_at, token_version')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

/** POST ?action=grant-admin { username, role, canManageUsers } (founder). */
async function handleGrantAdmin(req: VercelRequest, res: VercelResponse, founder: { id: number; player_id: number | null }) {
  const { username, role, canManageUsers } = req.body || {};
  if (role === 'FOUNDER') return res.status(403).json({ message: 'لا يمكن منح دور المؤسس' });
  if (role !== 'ADMIN' && role !== 'CO_FOUNDER') return res.status(400).json({ message: 'الدور يجب أن يكون ADMIN أو CO_FOUNDER' });
  const clean = String(username || '').trim().replace(/^@+/, '');
  if (!clean || !isUsableLookupValue(clean)) return res.status(400).json({ message: 'اسم المستخدم مطلوب' });

  try {
    // Exact name, letter case ignored (wildcards escaped).
    const { data: matches, error: playerErr } = await supabaseAdmin
      .from('players')
      .select('id, username, name')
      .ilike('username', escapeLikePattern(clean))
      .limit(2);
    if (playerErr) throw playerErr;
    const player = (matches || []).find((p: any) => String(p.username || '').toLowerCase() === clean.toLowerCase());
    if (!player) return res.status(404).json({ message: 'لا يوجد لاعب بهذا الاسم' });
    if (founder.player_id != null && Number(player.id) === Number(founder.player_id)) {
      return res.status(400).json({ message: 'لا يمكنك منح الصلاحية لنفسك' });
    }

    const { data: existing, error: existingErr } = await supabaseAdmin
      .from('admins')
      .select('id, revoked_at, token_version')
      .eq('player_id', player.id)
      .maybeSingle();
    if (existingErr) throw existingErr;
    if (existing && !existing.revoked_at) return res.status(409).json({ message: 'هذا اللاعب مشرف أصلاً' });

    const code = newActivationCode();
    const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS).toISOString();
    const fields = {
      role,
      canManageUsers: role === 'CO_FOUNDER' && canManageUsers === true,
      isSuperAdmin: false,
      password: null,
      activated_at: null,
      revoked_at: null,
      activation_code_hash: hashActivationCode(code),
      activation_expires_at: expiresAt
    };

    let adminId: number;
    if (existing) {
      // A revoked row of this player (player_id is unique): granted again in place.
      const { data: updated, error } = await supabaseAdmin
        .from('admins')
        .update({ ...fields, token_version: (Number(existing.token_version) || 0) + 1 })
        .eq('id', existing.id)
        .not('revoked_at', 'is', null)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!updated) return res.status(409).json({ message: 'هذا اللاعب مشرف أصلاً' });
      adminId = Number(updated.id);
    } else {
      const { data: created, error } = await supabaseAdmin
        .from('admins')
        .insert({
          ...fields,
          username: grantedAdminUsername(Number(player.id)),
          name: player.name || player.username,
          player_id: player.id,
          token_version: 0
        })
        .select('id')
        .single();
      if (error) {
        if (error.code === '23505') return res.status(409).json({ message: 'هذا اللاعب مشرف أصلاً' });
        throw error;
      }
      adminId = Number(created.id);
    }

    return res.status(201).json({
      adminId,
      role,
      canManageUsers: fields.canManageUsers,
      playerUsername: player.username,
      activationCode: code,
      activationExpiresAt: expiresAt
    });
  } catch (error: any) {
    console.error(`[admin] grant failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل منح الصلاحية' });
  }
}

/** POST ?action=revoke-admin { adminId } (founder). */
async function handleRevokeAdmin(req: VercelRequest, res: VercelResponse, founder: { id: number }) {
  try {
    const target = await findAdminById(Number(req.body?.adminId));
    if (!target) return res.status(404).json({ message: 'المشرف غير موجود' });
    if (target.role === 'FOUNDER' || Number(target.id) === founder.id) {
      return res.status(403).json({ message: 'لا يمكن سحب صلاحية المؤسس' });
    }
    const { error } = await supabaseAdmin
      .from('admins')
      .update({
        revoked_at: new Date().toISOString(),
        token_version: (Number(target.token_version) || 0) + 1,
        activation_code_hash: null,
        activation_expires_at: null,
        password: null
      })
      .eq('id', target.id);
    if (error) throw error;
    return res.status(200).json({ success: true, adminId: Number(target.id) });
  } catch (error: any) {
    console.error(`[admin] revoke failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل سحب الصلاحية' });
  }
}

/** POST ?action=reactivate-admin { adminId } (founder): a new 24-hour code, PIN cleared. */
async function handleReactivateAdmin(req: VercelRequest, res: VercelResponse, founder: { id: number }) {
  try {
    const target = await findAdminById(Number(req.body?.adminId));
    if (!target) return res.status(404).json({ message: 'المشرف غير موجود' });
    if (target.role === 'FOUNDER' || Number(target.id) === founder.id) {
      return res.status(403).json({ message: 'لا يمكن إعادة تفعيل المؤسس من هنا' });
    }
    if (target.player_id == null) return res.status(400).json({ message: 'المشرف غير مرتبط بحساب لعب' });

    const code = newActivationCode();
    const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS).toISOString();
    const { error } = await supabaseAdmin
      .from('admins')
      .update({
        password: null,
        activated_at: null,
        revoked_at: null,
        token_version: (Number(target.token_version) || 0) + 1,
        activation_code_hash: hashActivationCode(code),
        activation_expires_at: expiresAt
      })
      .eq('id', target.id);
    if (error) throw error;
    return res.status(200).json({ adminId: Number(target.id), activationCode: code, activationExpiresAt: expiresAt });
  } catch (error: any) {
    console.error(`[admin] reactivate failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل إعادة التفعيل' });
  }
}

/** POST ?action=set-admin-permissions { adminId, role, canManageUsers } (founder): a linked, not revoked admin. */
async function handleSetAdminPermissions(req: VercelRequest, res: VercelResponse, founder: { id: number }) {
  const { role, canManageUsers } = req.body || {};
  if (role === 'FOUNDER') return res.status(403).json({ message: 'لا يمكن منح دور المؤسس' });
  if (role !== 'ADMIN' && role !== 'CO_FOUNDER') return res.status(400).json({ message: 'الدور يجب أن يكون ADMIN أو CO_FOUNDER' });
  try {
    const target = await findAdminById(Number(req.body?.adminId));
    if (!target) return res.status(404).json({ message: 'المشرف غير موجود' });
    if (target.role === 'FOUNDER' || Number(target.id) === founder.id) {
      return res.status(403).json({ message: 'لا يمكن تعديل صلاحيات المؤسس' });
    }
    if (target.player_id == null) return res.status(400).json({ message: 'المشرف غير مرتبط بحساب لعب' });
    if (target.revoked_at) return res.status(409).json({ message: 'صلاحية هذا المشرف مسحوبة' });

    const manage = role === 'CO_FOUNDER' && canManageUsers === true;
    const { data: updated, error } = await supabaseAdmin
      .from('admins')
      .update({ role, canManageUsers: manage, token_version: (Number(target.token_version) || 0) + 1 })
      .eq('id', target.id)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!updated) return res.status(409).json({ message: 'صلاحية هذا المشرف مسحوبة' });
    return res.status(200).json({ adminId: Number(target.id), role, canManageUsers: manage });
  } catch (error: any) {
    console.error(`[admin] set-permissions failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل تعديل الصلاحيات' });
  }
}

/** GET ?action=linked-admins (founder): admins linked to players. Never the code or the PIN. */
async function handleLinkedAdmins(res: VercelResponse) {
  try {
    const { data: rows, error } = await supabaseAdmin
      .from('admins')
      .select('id, role, canManageUsers, player_id, activated_at, revoked_at, activation_code_hash, activation_expires_at')
      .not('player_id', 'is', null)
      .order('id', { ascending: true });
    if (error) throw error;
    const ids = (rows || []).map((r: any) => r.player_id);
    const players = new Map<number, any>();
    if (ids.length) {
      const { data: list, error: pErr } = await supabaseAdmin.from('players').select('id, username, name').in('id', ids);
      if (pErr) throw pErr;
      for (const p of list || []) players.set(Number(p.id), p);
    }
    const now = Date.now();
    const admins = (rows || []).map((r: any) => {
      const player = players.get(Number(r.player_id));
      const codeLive = !!r.activation_code_hash && Date.parse(r.activation_expires_at) > now;
      return {
        adminId: Number(r.id),
        role: r.role || 'ADMIN',
        canManageUsers: r.role === 'FOUNDER' || !!r.canManageUsers,
        playerUsername: player?.username ?? null,
        playerName: player?.name ?? null,
        activated: r.activated_at != null,
        revoked: r.revoked_at != null,
        ...(codeLive ? { activationExpiresAt: r.activation_expires_at } : {})
      };
    });
    return res.status(200).json({ admins });
  } catch (error: any) {
    console.error(`[admin] linked-admins failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل جلب المشرفين' });
  }
}

/** POST ?action=activate { code, pin, loginDeviceId }: the linked player sets the PIN once. */
async function handleActivateAdmin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) return res.status(401).json({ code: check.code, message: PLAYER_ADMIN_NEEDS_UPDATE });
  const playerId = check.session.playerId;

  const code = normalizeActivationCode(req.body?.code);
  const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
  if (!code) return res.status(400).json({ message: 'رمز التفعيل مطلوب' });
  if (pin.length < PIN_MIN_LENGTH) return res.status(400).json({ message: PIN_TOO_SHORT });

  try {
    const admin = await findAdminByPlayer(playerId, 'id, role, canManageUsers, activated_at, activation_code_hash, activation_expires_at, token_version');
    const attempt = await beginLoginAttempt(supabaseAdmin, {
      area: 'admin',
      account: loginAccountKey(admin?.id, `player-${playerId}`),
      ip: clientIp(req.headers as any),
      deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
    });
    if (attempt.blocked) return lockedResponse(res, attempt.retryAfterSeconds);

    const pending = !!admin && admin.activated_at == null;
    const matches = activationCodeMatches(code, pending ? admin.activation_code_hash : null);
    const live = pending && Date.parse(admin.activation_expires_at) > Date.now();
    let activated: any = null;
    if (pending && matches && live) {
      // One use only: the row changes only while it still holds this code.
      const { data, error } = await supabaseAdmin
        .from('admins')
        .update({
          password: await bcrypt.hash(pin, 10),
          activated_at: new Date().toISOString(),
          activation_code_hash: null,
          activation_expires_at: null
        })
        .eq('id', admin.id)
        .eq('activation_code_hash', admin.activation_code_hash)
        .is('activated_at', null)
        .is('revoked_at', null)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      activated = data;
    }
    if (!activated) {
      await recordLoginFailure(supabaseAdmin, attempt);
      return res.status(401).json({ message: ACTIVATION_FAILED });
    }
    await recordLoginSuccess(supabaseAdmin, attempt);
    return res.status(200).json(issuePlayerAdminToken(admin, playerId));
  } catch (error: any) {
    console.error(`[admin] activate failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'حدث خطأ أثناء التفعيل' });
  }
}

/** POST ?action=change-pin { currentPin, newPin, loginDeviceId }: an active linked admin. */
async function handleChangePin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) return res.status(401).json({ code: check.code, message: PLAYER_ADMIN_NEEDS_UPDATE });
  const playerId = check.session.playerId;

  const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin : '';
  const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin : '';
  if (!currentPin) return res.status(400).json({ message: 'الرمز الحالي مطلوب' });
  if (newPin.length < PIN_MIN_LENGTH) return res.status(400).json({ message: PIN_TOO_SHORT });

  try {
    const admin = await findAdminByPlayer(playerId, 'id, password, activated_at, token_version');
    const attempt = await beginLoginAttempt(supabaseAdmin, {
      area: 'admin',
      account: loginAccountKey(admin?.id, `player-${playerId}`),
      ip: clientIp(req.headers as any),
      deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
    });
    if (attempt.blocked) return lockedResponse(res, attempt.retryAfterSeconds);

    const usable = !!admin && admin.activated_at != null && typeof admin.password === 'string' && !!admin.password;
    let matches = false;
    try {
      matches = await bcrypt.compare(currentPin, usable ? admin.password : await dummyPasswordHash());
    } catch {
      matches = false;
    }
    if (!usable || !matches) {
      await recordLoginFailure(supabaseAdmin, attempt);
      return res.status(401).json({ message: PLAYER_ADMIN_LOGIN_FAILED });
    }
    const { error } = await supabaseAdmin
      .from('admins')
      .update({ password: await bcrypt.hash(newPin, 10), token_version: (Number(admin.token_version) || 0) + 1 })
      .eq('id', admin.id);
    if (error) throw error;
    await recordLoginSuccess(supabaseAdmin, attempt);
    return res.status(200).json({ success: true, message: 'تم تغيير الرمز. سجّل الدخول من جديد.' });
  } catch (error: any) {
    console.error(`[admin] change-pin failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل تغيير الرمز' });
  }
}

async function handleLogin(req: VercelRequest, res: VercelResponse) {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ message: 'اسم المستخدم وكلمة المرور مطلوبة' });

  const rawUsername = String(username || '').trim();
  const cleanUsername = rawUsername.replace(/^@+/, '');

  try {
    const found = await findAdminByUsername(cleanUsername, 'id, username, name, password, role, isSuperAdmin, canManageUsers');
    // Admins granted to a player (stage 2) sign in only through the player's session.
    const admin = found && isGrantedAdminUsername(found.username) ? null : found;

    // Repeated wrong logins are locked, counted apart from player logins (fail-open).
    const attempt = await beginLoginAttempt(supabaseAdmin, {
      area: 'admin',
      account: loginAccountKey(admin?.id, cleanUsername),
      ip: clientIp(req.headers as any),
      deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
    });
    if (attempt.blocked) {
      res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
      return res.status(429).json({
        message: lockedMessage(attempt.retryAfterSeconds),
        retryAfterSeconds: attempt.retryAfterSeconds
      });
    }

    // Always one bcrypt compare (a dummy hash when there is no such admin): same time, same answer.
    const hasPassword = !!admin && typeof admin.password === 'string' && !!admin.password;
    const matches = await bcrypt.compare(String(password), hasPassword ? admin.password : await dummyPasswordHash());
    if (!hasPassword || !matches) {
      await recordLoginFailure(supabaseAdmin, attempt);
      return res.status(401).json({ message: LOGIN_FAILED_MESSAGE });
    }
    await recordLoginSuccess(supabaseAdmin, attempt);

    const effectiveRole = admin.role || 'ADMIN';
    const isSuper = effectiveRole === 'FOUNDER' || effectiveRole === 'CO_FOUNDER' || !!admin.isSuperAdmin;

    const token = signAdminToken(
      { adminId: admin.id, username: admin.username, isSuperAdmin: isSuper, role: effectiveRole },
      '7d'
    );

    return res.status(200).json({
      token,
      username: admin.username,
      name: admin.name || admin.username,
      adminId: admin.id,
      isSuperAdmin: isSuper,
      role: effectiveRole,
      canManageUsers: effectiveRole === 'FOUNDER' || !!admin.canManageUsers
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'حدث خطأ في تسجيل الدخول' });
  }
}

async function handleRegister(req: VercelRequest, res: VercelResponse) {
  const { username, password, code, name } = req.body || {};
  if (!username || !password || !code) return res.status(400).json({ message: 'جميع الحقول مطلوبة' });

  const rawUsername = String(username || '').trim();
  const cleanUsername = rawUsername.replace(/^@+/, '');

  if (!isAcceptableNewUsername(cleanUsername)) {
    return res.status(400).json({ message: 'اسم المستخدم يحتوي على رموز غير مسموحة' });
  }

  if (RESERVED_USERNAMES.includes(cleanUsername.toLowerCase())) {
    return res.status(400).json({ message: 'اسم مستخدم غير متاح أو محجوز' });
  }

  if (password.length < 8) {
    return res.status(400).json({ message: 'كلمة المرور يجب أن لا تقل عن 8 خانات' });
  }

  try {
    const cleanCode = String(code).trim().toUpperCase();
    const { data: adminCode } = await supabaseAdmin
      .from('admin_codes')
      .select('*')
      .eq('code', cleanCode)
      .eq('isUsed', false)
      .maybeSingle();

    if (!adminCode) return res.status(400).json({ message: 'كود التسجيل غير صحيح أو تم استخدامه مسبقاً' });

    const existing = await findAdminByUsername(cleanUsername, 'id');

    if (existing) return res.status(409).json({ message: 'اسم المستخدم موجود مسبقاً' });

    // Atomically mark code as used to prevent concurrency race conditions
    const { data: updatedCode, error: codeErr } = await supabaseAdmin
      .from('admin_codes')
      .update({ isUsed: true, usedAt: new Date().toISOString() })
      .eq('id', adminCode.id)
      .eq('isUsed', false)
      .select()
      .maybeSingle();

    if (codeErr || !updatedCode) {
      return res.status(400).json({ message: 'كود التسجيل مستخدم بالفعل أو انتهت صلاحيته' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const assignedRole = adminCode.role === 'CO_FOUNDER' || adminCode.role === 'SUPERADMIN' ? 'CO_FOUNDER' : 'ADMIN';

    const { data: admin, error: createErr } = await supabaseAdmin
      .from('admins')
      .insert({
        username: cleanUsername,
        name: name?.trim() || cleanUsername,
        password: hashedPassword,
        isSuperAdmin: assignedRole === 'CO_FOUNDER',
        role: assignedRole
      })
      .select('id, username, name, role, isSuperAdmin, canManageUsers, createdAt')
      .single();

    if (createErr) {
      console.error('Create admin error:', createErr);
      return res.status(500).json({ message: 'حدث خطأ أثناء إنشاء حساب المشرف' });
    }

    return res.status(201).json({ message: 'تم التسجيل بنجاح!', username: admin.username, name: admin.name, role: admin.role });
  } catch (error) {
    console.error('Register error:', error);
    return res.status(500).json({ message: 'حدث خطأ أثناء التسجيل' });
  }
}

async function handleInvite(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    const { data: codes } = await supabaseAdmin
      .from('admin_codes')
      .select('*')
      .order('createdAt', { ascending: false });
    return res.status(200).json(codes || []);
  }

  if (req.method === 'POST') {
    const { role } = req.body || {};
    
    if (role === 'CO_FOUNDER' && currentAdmin.role !== 'FOUNDER') {
      return res.status(403).json({ message: 'فقط المؤسس يمكنه توليد كود دعوة لمساعد مؤسس' });
    }

    const code = uuidv4().substring(0, 8).toUpperCase();
    const { data: newCode, error } = await supabaseAdmin
      .from('admin_codes')
      .insert({
        code,
        role: role === 'CO_FOUNDER' ? 'CO_FOUNDER' : 'ADMIN',
        createdBy: currentAdmin.username
      })
      .select()
      .single();

    if (error) {
      console.error('Invite code creation error:', error);
      return res.status(500).json({ message: 'فشل في توليد كود الدعوة' });
    }
    return res.status(201).json(newCode);
  }

  if (req.method === 'DELETE') {
    const { id } = req.query;
    await supabaseAdmin.from('admin_codes').delete().eq('id', parseInt(id as string));
    return res.status(200).json({ message: 'Deleted' });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}

async function handleManage(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    const { data: admins } = await supabaseAdmin
      .from('admins')
      .select('id, username, name, isSuperAdmin, role, canManageUsers')
      .order('id', { ascending: true });

    let mapped = (admins || []).map(a => ({
      ...a,
      role: a.role || 'ADMIN',
      canManageUsers: a.role === 'FOUNDER' ? true : !!a.canManageUsers
    }));

    const isCallerFounder = currentAdmin.role === 'FOUNDER';
    if (!isCallerFounder) {
      mapped = mapped.filter(a => a.role !== 'FOUNDER');
    }

    return res.status(200).json(mapped);
  }

  if (req.method === 'POST') {
    const { username, password, role: targetRole, isSuperAdmin, name } = req.body || {};
    if (!username || !password) return res.status(400).json({ message: 'اسم المستخدم وكلمة المرور مطلوبة' });

    const rawUsername = String(username || '').trim();
    const cleanUsername = rawUsername.replace(/^@+/, '');

    if (!isAcceptableNewUsername(cleanUsername)) {
      return res.status(400).json({ message: 'اسم المستخدم يحتوي على رموز غير مسموحة' });
    }

    if (RESERVED_USERNAMES.includes(cleanUsername.toLowerCase())) {
      return res.status(400).json({ message: 'اسم مستخدم غير متاح أو محجوز' });
    }

    if (password.length < 8) {
      return res.status(400).json({ message: 'كلمة المرور يجب أن لا تقل عن 8 خانات' });
    }

    const existing = await findAdminByUsername(cleanUsername, 'id');

    if (existing) return res.status(409).json({ message: 'اسم المستخدم موجود مسبقاً' });

    let assignedRole = 'ADMIN';
    if (targetRole === 'CO_FOUNDER') {
      if (currentAdmin.role !== 'FOUNDER') {
        return res.status(403).json({ message: 'فقط المؤسس يمكنه تعيين مساعد مؤسس' });
      }
      assignedRole = 'CO_FOUNDER';
    } else if (targetRole === 'FOUNDER') {
      return res.status(403).json({ message: 'لا يمكن تعيين مؤسس إضافي' });
    }

    // isSuperAdmin can only be explicitly granted by the FOUNDER
    const canAssignSuper = currentAdmin.role === 'FOUNDER';
    const assignedSuper = canAssignSuper ? (assignedRole === 'CO_FOUNDER' || Boolean(isSuperAdmin)) : false;

    const hashedPassword = await bcrypt.hash(password, 10);
    const { data: admin, error } = await supabaseAdmin
      .from('admins')
      .insert({
        username: cleanUsername,
        name: name?.trim() || cleanUsername,
        password: hashedPassword,
        isSuperAdmin: assignedSuper,
        role: assignedRole
      })
      .select('id, username, name, role, isSuperAdmin, canManageUsers, createdAt')
      .single();

    if (error) {
      console.error('Manage create admin error:', error);
      return res.status(500).json({ message: 'فشل إنشاء المشرف' });
    }
    return res.status(201).json({ id: admin.id, username: admin.username, name: admin.name, role: admin.role, isSuperAdmin: admin.isSuperAdmin });
  }

  if (req.method === 'DELETE') {
    const { id } = req.query;
    const targetId = parseInt(id as string);

    const { data: targetAdmin } = await supabaseAdmin
      .from('admins')
      .select('id, username, role')
      .eq('id', targetId)
      .maybeSingle();

    if (!targetAdmin) return res.status(404).json({ message: 'المشرف غير موجود' });

    if (targetAdmin.role === 'FOUNDER') {
      return res.status(403).json({ message: 'خط أحمر: لا يمكن حذف حساب المؤسس نهائياً' });
    }

    if (targetAdmin.role === 'CO_FOUNDER' && currentAdmin.role !== 'FOUNDER') {
      return res.status(403).json({ message: 'فقط المؤسس يمكنه حذف مساعد المؤسس' });
    }

    if (currentAdmin.role !== 'FOUNDER' && currentAdmin.role !== 'CO_FOUNDER') {
      return res.status(403).json({ message: 'ليس لديك صلاحية لحذف المشرفين' });
    }

    await supabaseAdmin.from('admins').delete().eq('id', targetId);
    return res.status(200).json({ message: 'تم حذف المشرف بنجاح' });
  }

  if (req.method === 'PATCH') {
    return handleChangePassword(req, res, currentAdmin);
  }

  return res.status(405).json({ message: 'Method not allowed' });
}

async function handleChangePassword(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  const { id, newPassword } = req.body || {};
  if (!id || !newPassword) {
    return res.status(400).json({ message: 'معرف المشرف وكلمة المرور الجديدة مطلوبة' });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ message: 'كلمة المرور يجب أن لا تقل عن 8 خانات' });
  }

  const targetId = parseInt(id.toString());
  const { data: targetAdmin } = await supabaseAdmin
    .from('admins')
    .select('id, username, role')
    .eq('id', targetId)
    .maybeSingle();

  if (!targetAdmin) return res.status(404).json({ message: 'المشرف غير موجود' });

  // 1. Target is FOUNDER: only founder can change their own password
  if (targetAdmin.role === 'FOUNDER' && currentAdmin.id !== targetAdmin.id) {
    return res.status(403).json({ message: 'لا يمكن تعديل كلمة مرور المؤسس إلا من قبل المؤسس نفسه' });
  }

  // 2. Target is CO_FOUNDER: founder can change, or co-founder themselves
  if (targetAdmin.role === 'CO_FOUNDER' && currentAdmin.role !== 'FOUNDER' && currentAdmin.id !== targetAdmin.id) {
    return res.status(403).json({ message: 'فقط المؤسس يمكنه تعديل كلمة مرور مساعد المؤسس' });
  }

  // 3. Regular admin: founder or co-founder or admin themselves can change
  if (currentAdmin.role === 'CO_FOUNDER') {
    if (targetAdmin.role !== 'ADMIN' && currentAdmin.id !== targetAdmin.id) {
      return res.status(403).json({ message: 'مساعد المؤسس يمكنه تعديل كلمات مرور المشرفين العاديين فقط' });
    }
  } else if (currentAdmin.role !== 'FOUNDER' && currentAdmin.id !== targetAdmin.id) {
    return res.status(403).json({ message: 'ليس لديك صلاحية لتعديل كلمة مرور هذا المشرف' });
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await supabaseAdmin
    .from('admins')
    .update({ password: hashedPassword, updatedAt: new Date().toISOString() })
    .eq('id', targetId);

  return res.status(200).json({ message: `تم تغيير كلمة المرور للمشرف (${targetAdmin.username}) بنجاح` });
}

async function handleUsers(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    const search = String(req.query.search || '').trim();
    const baseQuery = () => supabaseAdmin
      .from('players')
      .select('id, name, username, points, cups, isBlocked, activeFrame, seerahCompleted, generalCompleted, quranCompleted, createdAt, updatedAt')
      .order('cups', { ascending: false })
      .order('points', { ascending: false })
      .order('createdAt', { ascending: false });

    let players: any[] | null = null;
    let error: any = null;
    if (search) {
      // Separate escaped .ilike() searches instead of a string-built .or(); re-sorted like the base query
      try {
        players = (await searchContains(baseQuery, ['name', 'username'], search)).sort((a, b) =>
          (Number(b.cups) || 0) - (Number(a.cups) || 0)
          || (Number(b.points) || 0) - (Number(a.points) || 0)
          || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
      } catch (e: any) {
        error = e;
      }
    } else {
      const r = await baseQuery();
      players = r.data;
      error = r.error;
    }
    if (error) {
      console.error('[Admin handleUsers GET error]:', error);
      return res.status(500).json({ message: 'فشل جلب المستخدمين' });
    }
    return res.status(200).json((players || []).map(toSafePlayer));
  }

  if (req.method === 'POST') {
    const { subAction, id, name, username, points, cups, newPassword, isBlocked } = req.body || {};
    if (!id) return res.status(400).json({ message: 'معرف المستخدم مطلوب' });

    const { data: player, error: fetchErr } = await supabaseAdmin
      .from('players')
      .select('id, name, username')
      .eq('id', Number(id))
      .maybeSingle();

    if (fetchErr || !player) return res.status(404).json({ message: 'المستخدم غير موجود' });

    if (subAction === 'update-info') {
      const cleanU = String(username || '').trim().replace(/^@+/, '');
      const cleanN = String(name || '').trim();

      if (cleanU && !isAcceptableNewUsername(cleanU)) {
        return res.status(400).json({ message: 'اسم المستخدم يحتوي على رموز غير مسموحة' });
      }

      if (cleanU && cleanU !== player.username?.replace(/^@+/, '')) {
        const existing = await findUsernameOwnerId(supabaseAdmin, cleanU, player.id);
        if (existing) {
          return res.status(400).json({ message: 'اسم المستخدم هذا مستخدم بالفعل لمستخدم آخر' });
        }
      }

      const parsedPoints = (points !== undefined && points !== null && !isNaN(Number(points)))
        ? Math.max(0, parseInt(String(points), 10))
        : undefined;
      const parsedCups = (cups !== undefined && cups !== null && !isNaN(Number(cups)))
        ? Math.max(0, parseInt(String(cups), 10))
        : undefined;

      const updateData: any = {};
      if (cleanN) updateData.name = cleanN;
      if (cleanU) updateData.username = cleanU;
      if (parsedPoints !== undefined) updateData.points = parsedPoints;
      if (parsedCups !== undefined) updateData.cups = parsedCups;

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('players')
        .update(updateData)
        .eq('id', player.id)
        .select('id, name, username, points, cups, isBlocked, activeFrame, seerahCompleted, generalCompleted, quranCompleted, createdAt, updatedAt')
        .single();

      if (updateErr) {
        console.error('[Admin update-info error]:', updateErr);
        return res.status(500).json({ message: 'فشل تحديث بيانات المستخدم' });
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      return res.status(200).json({ success: true, message: 'تم تحديث بيانات المستخدم بنجاح', player: toSafePlayer(updated) });
    }

    if (subAction === 'reset-password') {
      const trimmedPass = String(newPassword || '').trim();
      if (!trimmedPass || trimmedPass.length < MIN_NEW_PASSWORD_LENGTH) {
        return res.status(400).json({ message: NEW_PASSWORD_TOO_SHORT_MESSAGE });
      }
      const hashedReset = await hashPassword(trimmedPass);
      const { error: resetErr } = await supabaseAdmin
        .from('players')
        .update({ password: hashedReset, updatedAt: new Date().toISOString() })
        .eq('id', player.id);

      if (resetErr) {
        console.error('[Admin reset password error]:', resetErr);
        return res.status(500).json({ message: 'فشل إعادة تعيين كلمة المرور' });
      }
      return res.status(200).json({ success: true, message: 'تم إعادة تعيين كلمة المرور بنجاح' });
    }

    if (subAction === 'toggle-block') {
      const { data: updated, error: blockErr } = await supabaseAdmin
        .from('players')
        .update({ isBlocked: Boolean(isBlocked), updatedAt: new Date().toISOString() })
        .eq('id', player.id)
        .select('id, name, username, points, cups, isBlocked, activeFrame, seerahCompleted, generalCompleted, quranCompleted, createdAt, updatedAt')
        .single();

      if (blockErr) {
        console.error('[Admin toggle block error]:', blockErr);
        return res.status(500).json({ message: 'فشل تغيير حالة الحظر' });
      }

      return res.status(200).json({
        success: true,
        message: updated.isBlocked ? 'تم حظر المستخدم ومنعه من تسجيل الدخول' : 'تم إلغاء حظر المستخدم بنجاح',
        player: toSafePlayer(updated)
      });
    }

    return res.status(400).json({ message: 'إجراء غير معروف' });
  }

  if (req.method === 'DELETE') {
    const id = Number(req.query.id);
    if (!id) return res.status(400).json({ message: 'معرف المستخدم مطلوب' });

    try {
      await supabaseAdmin
        .from('rooms')
        .delete()
        .or(`player1Id.eq.${id},player2Id.eq.${id},winnerId.eq.${id}`);
    } catch (_) {}

    try {
      await supabaseAdmin
        .from('challenge_progress')
        .delete()
        .eq('user_id', id);
    } catch (_) {}

    try {
      await supabaseAdmin
        .from('certificates')
        .delete()
        .eq('user_id', id);
    } catch (_) {}

    const { error: delErr } = await supabaseAdmin
      .from('players')
      .delete()
      .eq('id', id);

    if (delErr) {
      console.error('[Admin delete player error]:', delErr);
      return res.status(500).json({ message: 'فشل حذف حساب المستخدم' });
    }
    return res.status(200).json({ success: true, message: 'تم حذف حساب المستخدم نهائياً' });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}

async function handleToggleUserPermission(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
  const { adminId, canManageUsers } = req.body || {};
  if (!adminId) return res.status(400).json({ message: 'معرف المشرف مطلوب' });

  const { data: targetAdmin } = await supabaseAdmin
    .from('admins')
    .select('id, username')
    .eq('id', Number(adminId))
    .maybeSingle();

  if (!targetAdmin) return res.status(404).json({ message: 'المشرف غير موجود' });

  const { data: updated, error } = await supabaseAdmin
    .from('admins')
    .update({ canManageUsers: Boolean(canManageUsers), updatedAt: new Date().toISOString() })
    .eq('id', targetAdmin.id)
    .select('id, username, name, role, isSuperAdmin, canManageUsers, updatedAt')
    .single();

  if (error) {
    console.error('Toggle permission error:', error);
    return res.status(500).json({ message: 'فشل تعديل صلاحيات المشرف' });
  }

  return res.status(200).json({
    success: true,
    message: updated.canManageUsers ? 'تم منح صلاحية إدارة المستخدمين' : 'تم سحب صلاحية إدارة المستخدمين',
    admin: toSafeAdmin(updated)
  });
}

async function handleTesters(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    try {
      const { data: testers } = await supabaseAdmin
        .from('app_testers')
        .select('*')
        .order('createdAt', { ascending: false });

      const allTesters = testers || [];
      const approvedTesters = allTesters.filter((t: any) => t.status === 'APPROVED');
      const pendingTesters = allTesters.filter((t: any) => t.status === 'PENDING' || !t.status);
      const rejectedTesters = allTesters.filter((t: any) => t.status === 'REJECTED');
      const approvedEmails = approvedTesters.map((t: any) => t.email);

      return res.status(200).json({
        success: true,
        testers: allTesters,
        stats: {
          total: allTesters.length,
          pending: pendingTesters.length,
          approved: approvedTesters.length,
          rejected: rejectedTesters.length
        },
        approvedCommaSeparated: approvedEmails.join(', ')
      });
    } catch (err: any) {
      console.error('Fetch testers error:', err);
      return res.status(500).json({ message: 'فشل في جلب طلبات المختبرين' });
    }
  }

  if (req.method === 'POST') {
    try {
      const { subAction, testerId, email } = req.body || {};

      if (subAction === 'approve') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data: updated, error } = await supabaseAdmin
          .from('app_testers')
          .update({ status: 'APPROVED', updatedAt: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        return res.status(200).json({ success: true, message: 'تم قبول طلب المختبر بنجاح', tester: updated });
      }

      if (subAction === 'reject') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data: updated, error } = await supabaseAdmin
          .from('app_testers')
          .update({ status: 'REJECTED', updatedAt: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        return res.status(200).json({ success: true, message: 'تم رفض الطلب', tester: updated });
      }

      if (subAction === 'reset-status') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data: updated, error } = await supabaseAdmin
          .from('app_testers')
          .update({ status: 'PENDING', updatedAt: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        return res.status(200).json({ success: true, message: 'تم إعادة حالة الطلب إلى قيد الانتظار', tester: updated });
      }

      if (subAction === 'delete') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        await supabaseAdmin.from('app_testers').delete().eq('id', id);
        return res.status(200).json({ success: true, message: 'تم حذف الطلب بنجاح' });
      }

      if (subAction === 'approve-all') {
        await supabaseAdmin
          .from('app_testers')
          .update({ status: 'APPROVED', updatedAt: new Date().toISOString() })
          .or('status.eq.PENDING,status.is.null');
        return res.status(200).json({ success: true, message: 'تم قبول جميع الطلبات المعلقة بنجاح' });
      }

      if (subAction === 'clear-approved' || subAction === 'mark-copied') {
        const { data: resData } = await supabaseAdmin
          .from('app_testers')
          .update({ status: 'EXPORTED', updatedAt: new Date().toISOString() })
          .eq('status', 'APPROVED')
          .select();
        const count = resData?.length || 0;
        return res.status(200).json({
          success: true,
          message: `تم نسخ وإزالة ${count} إيميل من قائمة المقبولين بنجاح حتى لا تتكرر في Google Play`,
          count
        });
      }

      if (subAction === 'delete-approved') {
        const { data: resData } = await supabaseAdmin
          .from('app_testers')
          .delete()
          .or('status.eq.APPROVED,status.eq.EXPORTED,status.eq.ADDED')
          .select();
        const count = resData?.length || 0;
        return res.status(200).json({
          success: true,
          message: `تم حذف ${count} مختبر نهائياً من قاعدة البيانات`,
          count
        });
      }

      if (subAction === 'reset-to-approved') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data: updated, error } = await supabaseAdmin
          .from('app_testers')
          .update({ status: 'APPROVED', updatedAt: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        return res.status(200).json({ success: true, message: 'تمت إعادة الطلب إلى قائمة المقبولين للنسخ', tester: updated });
      }

      if (subAction === 'add-manual') {
        const clean = (email || '').trim().toLowerCase();
        if (!clean || !clean.includes('@') || !clean.includes('.')) {
          return res.status(400).json({ message: 'يرجى إدخال بريد إلكتروني صحيح' });
        }
        const { data: tester, error } = await supabaseAdmin
          .from('app_testers')
          .upsert({ email: clean, name: clean.split('@')[0], status: 'APPROVED', updatedAt: new Date().toISOString() }, { onConflict: 'email' })
          .select()
          .single();
        if (error) throw error;
        return res.status(200).json({ success: true, message: 'تمت إضافة البريد واعتماده بنجاح', tester });
      }

      return res.status(400).json({ message: 'إجراء غير معروف' });
    } catch (err: any) {
      console.error('Testers action error:', err);
      return res.status(500).json({ message: 'حدث خطأ أثناء معالجة الطلب' });
    }
  }

  return res.status(405).json({ message: 'Method not allowed' });
}