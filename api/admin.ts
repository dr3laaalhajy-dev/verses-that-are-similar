import { readWordWarnings, reportedMessage } from './_lib/chatSafety.js';
import { handleAutoStopLift, keptStops, noteBeforeConfirming } from './_lib/chatAutoStop.js';
import { deleteIfReleased, getPendingDeletionPlayerIds, heldByOpenReport, reportDeadlines } from './_lib/scheduledDeletion.js';
import { evidenceUntil, handleKeptDecide, handleKeptFile, keepsChildEvidence, keptEvidence } from './_lib/childEvidence.js';
import { handleImageDelete, handleImagesStop, handleReportImage, reportsWithoutFile, stoppedPlayers } from './_lib/chatImageAdmin.js';
import { ageStates } from './_lib/chatAge.js';
import { ageLock, handleAgeWithdraw, withdrawnPlayers } from './_lib/chatAgeAdmin.js';
import { handlePlayerStops } from './_lib/chatPlayerStops.js';
import { imageStops } from './_lib/chatImageEvidence.js';
import { compareAdminUsersList } from './_lib/ranking.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import bcrypt from 'bcryptjs';
import { getAdminJwtSecret, signAdminToken } from './_lib/jwt.js';
import { authenticateAdminRequest } from './_lib/adminAuth.js';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  hashPassword,
  isUsableLookupValue,
  escapeLikePattern,
  searchContains,
  isAcceptableNewUsername,
  findUsernameOwnerId,
  toSafePlayer,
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
  dummyPasswordHash
} from './_lib/loginThrottle.js';
import { requirePlayer, verifyPlayerSession, revokeAllPlayerSessions, sessionFailureStatus, type SessionFailureCode } from './_lib/playerSession.js';
import { sendAdminInviteNotification } from './_lib/adminInviteNotification.js';
import {
  getCoFounderCanAddAdmins,
  getCoFounderAddAdminsMap,
  setCoFounderCanAddAdmins,
} from './_lib/coFounderPermissions.js';
import {
  logAdminActivity,
  formatActorPhrase,
  type ActivityDiffItem,
  type AdminActorLike,
} from './_lib/adminActivity.js';
import {
  isReportReplyColumnError,
  notifyReporterOfReply,
  readFallbackReportReplies,
  replyPatch,
  writeFallbackReportReply,
} from './_lib/reportReplies.js';
import { isReplyRequest, parseReply } from './_lib/reportReplyRules.js';
import type { CurrentAdmin } from './_lib/adminAuth.js';
import { handleActivityLog } from './_lib/adminActivityPage.js';
import { handledNow, reportHandlers } from './_lib/reportHandlers.js';
import { HIDDEN_REPORTS_MSG, REPORT_KINDS, countHiddenOpen, handleReportHide, isHidden, readHiddenReports, NONE_HIDDEN, type HiddenReports, type ReportAction } from './_lib/hiddenReports.js';
import { handleAdminQuestionReports } from './_lib/questionReports.js';
import { handleAdminStats } from './_lib/adminStats.js';
import { handleAdminStatsDetails } from './_lib/adminStatsDetails.js';
import { handleAdminStatsRoom, handleAdminStatsRooms } from './_lib/adminStatsRooms.js';
import { handleAdminSupport } from './_lib/supportAdmin.js';
import { handleAdminGroups } from './_lib/groupAdmin.js';
import { handleAdminStreakRestore, handleAdminStreakView } from './_lib/adminStreak.js';
import { handleLostStreaks } from './_lib/lostStreaks.js';
import { BAD_CODE_HOURS, DEFAULT_CODE_HOURS, NOT_ALLOWED, PERMISSIONS_NEED_SQL, can, canAddCoFounder, cleanPermissions, permissionsWithin, isCodeHours, isNoPermissionsColumn, withPermissions, withoutTickOnly, type AdminPermissions, type PermissionHolder } from './_lib/adminPermissions.js';

/** Every action of this endpoint (stage 6). Anything else answers 404. */
export const ADMIN_ACTIONS: ReadonlySet<string> = new Set([
  // with the player's session
  'status', 'player-login', 'activate', 'change-pin',
  // founder only
  'grant-admin', 'revoke-admin', 'reactivate-admin', 'pause-admin', 'set-admin-permissions', 'linked-admins',
  // with an admin token (checked by adminAuth)
  'me', 'users', 'testers', 'reports', 'question-reports', 'ratings', 'activity-log', 'stats', 'stats-details',
  // the founder, or a co-founder the founder gave 'room_details', with an admin token
  'stats-rooms', 'stats-room',
  // the founder, or an admin the founder gave 'support'
  'support',
  // the founder, or a co-founder the founder gave 'groups'
  'groups',
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = (req.query.action as string) || (req.body && req.body.action);

  // Stage 6: the old username/password login, invite-code registration, invite codes, direct
  // admin add/delete, old password change and old permission toggle are gone. Any action not
  // listed here does not exist (404), before any auth check.
  if (!ADMIN_ACTIONS.has(String(action || ''))) {
    return res.status(404).json({ message: 'Not found' });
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
  // Stage 2. Founder only for revoke, reactivate, set-permissions;
  // grant-admin and linked-admins also allow CO_FOUNDER delegated with canManageAdmins (ADMIN only, and
  // CO_FOUNDER too with the founder's tick, canAddCoFounder).
  if (action === 'grant-admin' || action === 'linked-admins') {
    const wanted = action === 'linked-admins' ? 'GET' : 'POST';
    if (req.method !== wanted) return res.status(405).json({ message: 'Method not allowed' });
    const granter = await requireAdminGranter(req, res);
    if (!granter) return;
    if (action === 'grant-admin') return handleGrantAdmin(req, res, granter);
    return handleLinkedAdmins(res, granter);
  }
  if (action === 'revoke-admin' || action === 'reactivate-admin' || action === 'pause-admin' || action === 'set-admin-permissions') {
    if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
    const founder = await requireFounder(req, res);
    if (!founder) return;
    if (action === 'revoke-admin') return handleRevokeAdmin(req, res, founder);
    if (action === 'reactivate-admin') return handleReactivateAdmin(req, res, founder);
    if (action === 'pause-admin') return handlePauseAdmin(req, res, founder);
    return handleSetAdminPermissions(req, res, founder);
  }

  // Authorization check for all other actions: the token, then the admin row read now
  // (not revoked, current token_version). Role and permissions come from the row.
  const auth = await authenticateAdminRequest(req);
  if (!auth.ok) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  const currentAdmin = auth.admin;

  const isFounder = currentAdmin.role === 'FOUNDER';

  // Google Play testers restriction: strictly Founder only
  if (action === 'testers' && !isFounder) {
    return res.status(403).json({ message: 'هذا الإجراء مسموح للمؤسس فقط' });
  }

  const canManageUsers = isFounder || (currentAdmin.role === 'CO_FOUNDER' && currentAdmin.canManageUsers);

  if (action === 'users' && !canManageUsers) {
    return res.status(403).json({ message: 'ليس لديك صلاحية لإدارة المستخدمين' });
  }

  // What the founder took from this admin (adminPermissions.ts).
  const reading = req.method === 'GET' ? 'view' : 'handle';
  if ((action === 'reports' && !can(currentAdmin, 'reports', reading))
    || (action === 'question-reports' && !can(currentAdmin, 'question_reports', reading))
    || (action === 'ratings' && !can(currentAdmin, 'ratings', reading))
    || (action === 'support' && !can(currentAdmin, 'support', reading))
    || (action === 'groups' && !can(currentAdmin, 'groups', reading))) {
    return res.status(403).json({ message: NOT_ALLOWED });
  }

  // What the founder hid (hiddenReports.ts): for anybody else such a report does not exist, whatever is asked of it.
  let hidden: HiddenReports = NONE_HIDDEN;
  if (typeof action === 'string' && Object.hasOwn(REPORT_KINDS, action)) {
    if (req.method === 'POST' && req.body?.op === 'report-hide') return handleReportHide(req, res, currentAdmin, action as ReportAction);
    try {
      hidden = await readHiddenReports();
    } catch {
      console.error('[admin/reports] the hidden reports were not read');
      return res.status(503).json({ message: HIDDEN_REPORTS_MSG.failed });
    }
    if (!isFounder && (isHidden(hidden, req.query.reportId) || isHidden(hidden, req.body?.reportId))) {
      return res.status(404).json({ message: HIDDEN_REPORTS_MSG.noReport });
    }
  }

  switch (action) {
    case 'me': {
      const canAddAdmins = isFounder || (currentAdmin.role === 'CO_FOUNDER' && await getCoFounderCanAddAdmins(currentAdmin.id));
      return res.status(200).json({
        id: currentAdmin.id,
        username: currentAdmin.username,
        name: currentAdmin.name,
        role: currentAdmin.role || 'ADMIN',
        isSuperAdmin: currentAdmin.isSuperAdmin,
        canManageUsers: !!canManageUsers,
        canAddAdmins: !!canAddAdmins,
        permissions: isFounder ? null : currentAdmin.permissions
      });
    }
    case 'users':
      return handleUsers(req, res, currentAdmin);
    case 'testers':
      return handleTesters(req, res, currentAdmin);
    case 'reports':
      return handleReports(req, res, currentAdmin, hidden);
    case 'question-reports':
      return handleAdminQuestionReports(req, res, currentAdmin, hidden);
    case 'ratings':
      return handleRatings(req, res, currentAdmin);
    case 'support':
      return handleAdminSupport(req, res, currentAdmin);
    case 'groups':
      return handleAdminGroups(req, res, currentAdmin, hidden);
    case 'stats':
      return handleAdminStats(req, res, currentAdmin);
    case 'stats-details':
      return handleAdminStatsDetails(req, res, currentAdmin);
    case 'stats-rooms':
    case 'stats-room':
      // These name the players of a challenge.
      if (!can(currentAdmin, 'room_details', 'view')) return res.status(403).json({ message: NOT_ALLOWED });
      return action === 'stats-room' ? handleAdminStatsRoom(req, res, currentAdmin) : handleAdminStatsRooms(req, res);
    case 'activity-log': {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
      if (!isFounder) {
        return res.status(403).json({ message: 'سجل النشاط متاح للمؤسس فقط' });
      }
      return handleActivityLog(req, res);
    }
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

/** The player's session was refused (401), or could not be checked because the database failed (503). */
function playerSessionRefused(res: VercelResponse, code: SessionFailureCode) {
  const status = sessionFailureStatus(code);
  return res.status(status).json({
    code,
    message: status === 503 ? 'تعذر الاتصال بقاعدة البيانات، حاول بعد قليل' : PLAYER_ADMIN_NEEDS_UPDATE
  });
}

/** POST ?action=player-login { pin, loginDeviceId }: the PIN of the admin linked to this player. */
async function handlePlayerAdminLogin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) return playerSessionRefused(res, check.code);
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
    const canAddAdmins = role === 'FOUNDER' || (role === 'CO_FOUNDER' && (await getCoFounderCanAddAdmins(Number(admin.id))));
    return res.status(200).json({
      token,
      role,
      canManageUsers: role === 'FOUNDER' || (role === 'CO_FOUNDER' && !!admin.canManageUsers),
      canAddAdmins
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
const HOUR_MS = 60 * 60 * 1000;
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

async function issuePlayerAdminToken(admin: any, playerId: number) {
  const role = admin.role || 'ADMIN';
  const token = signAdminToken(
    { adminId: admin.id, playerId, role, tv: Number(admin.token_version) || 0 },
    PLAYER_ADMIN_TOKEN_TTL
  );
  const canAddAdmins = role === 'FOUNDER' || (role === 'CO_FOUNDER' && (await getCoFounderCanAddAdmins(Number(admin.id))));
  return {
    token,
    role,
    canManageUsers: role === 'FOUNDER' || (role === 'CO_FOUNDER' && !!admin.canManageUsers),
    canAddAdmins
  };
}

/**
 * The founder making this request: a valid admin token whose admin row, read now, is
 * FOUNDER and not revoked. Otherwise sends 401 / 403 and returns null.
 */
async function requireFounder(req: VercelRequest, res: VercelResponse): Promise<CurrentAdmin | null> {
  const auth = await authenticateAdminRequest(req);
  if (!auth.ok) {
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  if (auth.admin.role !== 'FOUNDER') {
    res.status(403).json({ message: 'هذا الإجراء للمؤسس فقط' });
    return null;
  }
  return auth.admin;
}

async function requireAdminGranter(
  req: VercelRequest,
  res: VercelResponse
): Promise<{ id: number; player_id: number | null; role: 'FOUNDER' | 'CO_FOUNDER'; name?: string; username?: string; canManageUsers: boolean; permissions?: AdminPermissions | null } | null> {
  const auth = await authenticateAdminRequest(req);
  if (!auth.ok) {
    res.status(401).json({ message: 'Unauthorized' });
    return null;
  }
  if (auth.admin.role === 'FOUNDER') {
    return {
      id: auth.admin.id,
      player_id: auth.admin.player_id,
      role: 'FOUNDER',
      name: auth.admin.name,
      username: auth.admin.username,
      canManageUsers: true,
    };
  }
  if (auth.admin.role === 'CO_FOUNDER' && (await getCoFounderCanAddAdmins(auth.admin.id))) {
    return {
      id: auth.admin.id,
      player_id: auth.admin.player_id,
      role: 'CO_FOUNDER',
      name: auth.admin.name,
      username: auth.admin.username,
      canManageUsers: auth.admin.canManageUsers,
      permissions: auth.admin.permissions,
    };
  }
  res.status(403).json({ message: 'هذا الإجراء للمؤسس فقط' });
  return null;
}

/** SQL 28 has run, so permissions can be saved. */
async function permissionsReady(): Promise<boolean> {
  const { error } = await supabaseAdmin.from('admins').select('id, permissions').limit(1);
  if (error && !isNoPermissionsColumn(error)) throw error;
  return !error;
}

/**
 * Paused, not revoked: revoked_at closes both the same way (login, tokens, every check), but only
 * a revoke clears the PIN. So a paused admin comes back with the PIN they have.
 */
const isPaused = (row: any): boolean => row.revoked_at != null && row.activated_at != null && !!row.password;

/** One line in the activity log about an admin's account. Never the code, the PIN or what they were. */
async function logAboutAdmin(actor: AdminActorLike, target: { id: unknown; player_id?: unknown }, action: string, says: (name: string) => string, details?: Record<string, unknown>) {
  let name = `#${target.id}`;
  if (target.player_id != null) {
    try {
      const { data } = await supabaseAdmin.from('players').select('name, username').eq('id', target.player_id).maybeSingle();
      name = data?.name || data?.username || name;
    } catch { /* the line is written without the name */ }
  }
  await logAdminActivity(supabaseAdmin, { actor, action, summary: `قام ${formatActorPhrase(actor)} ${says(name)}`, targetType: 'admin', targetId: Number(target.id), targetName: name, details });
}

/** The admin row by id, with only what the founder routes need. */
async function findAdminById(id: number) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { data, error } = await supabaseAdmin
    .from('admins')
    .select('id, role, canManageUsers, player_id, activated_at, revoked_at, password, token_version')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

/** POST ?action=grant-admin { username, role, canManageUsers, canAddAdmins } (founder, or delegated co-founder: an ADMIN, and a CO_FOUNDER with the founder's tick). */
async function handleGrantAdmin(
  req: VercelRequest,
  res: VercelResponse,
  caller: { id: number; player_id: number | null; role: 'FOUNDER' | 'CO_FOUNDER'; name?: string; username?: string; canManageUsers: boolean; permissions?: AdminPermissions | null }
) {
  const { username, role, canManageUsers, canAddAdmins } = req.body || {};
  if (role === 'FOUNDER') return res.status(403).json({ message: 'لا يمكن منح دور المؤسس' });
  if (role !== 'ADMIN' && role !== 'CO_FOUNDER') return res.status(400).json({ message: 'الدور يجب أن يكون ADMIN أو CO_FOUNDER' });
  if (role === 'CO_FOUNDER' && !canAddCoFounder(caller)) {
    return res.status(403).json({ message: 'يمكنك إضافة مشرفين فقط ولا يمكنك إضافة مساعد مؤسس' });
  }
  // An admin added by a co-founder gets no more of the questions than the co-founder has, and never
  // what only the founder's tick gives.
  // A co-founder added by one gets what was chosen, and only what the giver has (permissionsWithin).
  const manage = role === 'CO_FOUNDER' && canManageUsers === true && caller.canManageUsers;
  const permissions = caller.role === 'FOUNDER'
    ? cleanPermissions(req.body?.permissions ?? null, role, manage)
    : role === 'CO_FOUNDER' ? permissionsWithin(caller, req.body?.permissions ?? null, manage)
    : cleanPermissions(withoutTickOnly(caller.permissions), role, false);
  if (permissions === undefined) return res.status(400).json({ message: 'صلاحيات غير صالحة' });
  // How long the code lives is the founder's choice.
  const codeHours = caller.role === 'FOUNDER' ? req.body?.codeHours ?? DEFAULT_CODE_HOURS : DEFAULT_CODE_HOURS;
  if (!isCodeHours(codeHours)) return res.status(400).json({ message: BAD_CODE_HOURS });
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
    if (caller.player_id != null && Number(player.id) === Number(caller.player_id)) {
      return res.status(400).json({ message: 'لا يمكنك منح الصلاحية لنفسك' });
    }

    const { data: existing, error: existingErr } = await supabaseAdmin
      .from('admins')
      .select('id, activated_at, revoked_at, password, token_version')
      .eq('player_id', player.id)
      .maybeSingle();
    if (existingErr) throw existingErr;
    if (existing && !existing.revoked_at) return res.status(409).json({ message: 'هذا اللاعب مشرف أصلاً' });
    if (existing && isPaused(existing)) return res.status(409).json({ message: 'هذا المشرف موقوف مؤقتاً، والمؤسس يلغي الإيقاف من بطاقته' });

    // Before anything is written: never an admin with more than what was chosen.
    const ready = await permissionsReady();
    if (permissions && !ready) return res.status(409).json({ message: PERMISSIONS_NEED_SQL });

    const code = newActivationCode();
    const expiresAt = new Date(Date.now() + codeHours * HOUR_MS).toISOString();
    const allowAddAdmins = role === 'CO_FOUNDER' && canAddAdmins === true;
    const fields = {
      role,
      canManageUsers: manage,
      isSuperAdmin: false,
      password: null,
      activated_at: null,
      revoked_at: null,
      activation_code_hash: hashActivationCode(code),
      activation_expires_at: expiresAt,
      ...(ready ? { permissions } : {})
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

    if (allowAddAdmins || existing) {
      await setCoFounderCanAddAdmins(adminId, allowAddAdmins);
    }

    await sendAdminInviteNotification({
      playerId: Number(player.id),
      role,
      canManageUsers: fields.canManageUsers,
      activationCode: code,
      kind: 'grant',
    });

    const roleText = role === 'CO_FOUNDER' ? 'مساعد مؤسس' : 'مشرف';
    await logAdminActivity(supabaseAdmin, {
      actor: caller,
      action: 'grant_admin',
      summary: `قام ${formatActorPhrase(caller)} بمنح صلاحية ${roleText} للاعب ${player.name || player.username} (@${player.username})`,
      targetType: 'admin',
      targetId: adminId,
      targetName: player.name || player.username,
      details: { grantedRole: role, canManageUsers: fields.canManageUsers, canAddAdmins: allowAddAdmins, ...(permissions ? { permissions } : {}) },
    });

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

/** POST ?action=revoke-admin { adminId, remove? } (founder). */
async function handleRevokeAdmin(req: VercelRequest, res: VercelResponse, founder: CurrentAdmin) {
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

    if (req.body?.remove === true) {
      const { error: deleteErr } = await supabaseAdmin
        .from('admins')
        .delete()
        .eq('id', target.id);
      // The right was taken either way
      await logAboutAdmin(founder, target, deleteErr ? 'revoke_admin' : 'delete_admin', (name) => (deleteErr ? `بسحب صلاحية المشرف ${name}` : `بحذف المشرف ${name}`));
      if (deleteErr) throw deleteErr;
      return res.status(200).json({ success: true, adminId: Number(target.id), deleted: true });
    }

    await logAboutAdmin(founder, target, 'revoke_admin', (name) => `بسحب صلاحية المشرف ${name}`);
    return res.status(200).json({ success: true, adminId: Number(target.id) });
  } catch (error: any) {
    console.error(`[admin] revoke failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: req.body?.remove === true ? 'فشل حذف المشرف' : 'فشل سحب الصلاحية' });
  }
}

/** POST ?action=pause-admin { adminId, paused } (founder): closes the dashboard to them, or opens it again with the same PIN. */
async function handlePauseAdmin(req: VercelRequest, res: VercelResponse, founder: CurrentAdmin) {
  const paused = req.body?.paused;
  if (typeof paused !== 'boolean') return res.status(400).json({ message: 'طلب غير صالح' });
  try {
    const target = await findAdminById(Number(req.body?.adminId));
    if (!target) return res.status(404).json({ message: 'المشرف غير موجود' });
    if (target.role === 'FOUNDER' || Number(target.id) === founder.id) {
      return res.status(403).json({ message: 'لا يمكن إيقاف المؤسس' });
    }
    const already = paused ? isPaused(target) : !target.revoked_at;
    if (already) return res.status(200).json({ adminId: Number(target.id), paused });
    if (target.revoked_at && !isPaused(target)) return res.status(409).json({ message: 'صلاحية هذا المشرف مسحوبة' });
    if (paused && (target.activated_at == null || !target.password)) {
      return res.status(409).json({ message: 'هذا المشرف لم يفعّل حسابه بعد' });
    }
    // A revoke in between clears the PIN, and is not undone here.
    const change: any = supabaseAdmin
      .from('admins')
      .update({ revoked_at: paused ? new Date().toISOString() : null })
      .eq('id', target.id)
      .not('password', 'is', null);
    const { data: updated, error } = await (paused ? change.is('revoked_at', null) : change.not('revoked_at', 'is', null))
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!updated) return res.status(409).json({ message: 'تغيّرت حالة هذا المشرف، حدّث القائمة' });
    await logAboutAdmin(founder, target, paused ? 'pause_admin' : 'resume_admin', (name) => (paused ? `بإيقاف المشرف ${name} مؤقتاً` : `بإلغاء إيقاف المشرف ${name}`));
    return res.status(200).json({ adminId: Number(target.id), paused });
  } catch (error: any) {
    console.error(`[admin] pause failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: paused ? 'فشل الإيقاف المؤقت' : 'فشل إلغاء الإيقاف' });
  }
}

/** POST ?action=reactivate-admin { adminId, codeHours? } (founder): a new code, PIN cleared. */
async function handleReactivateAdmin(req: VercelRequest, res: VercelResponse, founder: CurrentAdmin) {
  const codeHours = req.body?.codeHours ?? DEFAULT_CODE_HOURS;
  if (!isCodeHours(codeHours)) return res.status(400).json({ message: BAD_CODE_HOURS });
  try {
    const target = await findAdminById(Number(req.body?.adminId));
    if (!target) return res.status(404).json({ message: 'المشرف غير موجود' });
    if (target.role === 'FOUNDER' || Number(target.id) === founder.id) {
      return res.status(403).json({ message: 'لا يمكن إعادة تفعيل المؤسس من هنا' });
    }
    if (target.player_id == null) return res.status(400).json({ message: 'المشرف غير مرتبط بحساب لعب' });

    const code = newActivationCode();
    const expiresAt = new Date(Date.now() + codeHours * HOUR_MS).toISOString();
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
    await sendAdminInviteNotification({
      playerId: Number(target.player_id),
      role: target.role || 'ADMIN',
      canManageUsers: !!target.canManageUsers,
      activationCode: code,
      kind: 'reactivate',
    });
    await logAboutAdmin(founder, target, 'reactivate_admin', (name) => `بإصدار رمز تفعيل جديد للمشرف ${name}`);

    return res.status(200).json({ adminId: Number(target.id), activationCode: code, activationExpiresAt: expiresAt });
  } catch (error: any) {
    console.error(`[admin] reactivate failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل إعادة التفعيل' });
  }
}

/** POST ?action=set-admin-permissions { adminId, role, canManageUsers, canAddAdmins? } (founder): a linked, not revoked admin. */
async function handleSetAdminPermissions(req: VercelRequest, res: VercelResponse, founder: CurrentAdmin) {
  const { role, canManageUsers, canAddAdmins } = req.body || {};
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
    const addAdmins = role === 'CO_FOUNDER' && canAddAdmins === true;
    // Not sent (an older app): what is saved stays.
    const sent = req.body?.permissions !== undefined;
    const permissions = sent ? cleanPermissions(req.body.permissions, role, manage) : null;
    if (permissions === undefined) return res.status(400).json({ message: 'صلاحيات غير صالحة' });
    const ready = sent && await permissionsReady();
    if (permissions && !ready) return res.status(409).json({ message: PERMISSIONS_NEED_SQL });
    const { data: updated, error } = await supabaseAdmin
      .from('admins')
      .update({ role, canManageUsers: manage, ...(ready ? { permissions } : {}), token_version: (Number(target.token_version) || 0) + 1 })
      .eq('id', target.id)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!updated) return res.status(409).json({ message: 'صلاحية هذا المشرف مسحوبة' });

    if (canAddAdmins !== undefined || role !== 'CO_FOUNDER') {
      await setCoFounderCanAddAdmins(Number(target.id), addAdmins);
    }

    const yesNo = (on: boolean) => (on ? 'نعم' : 'لا');
    const roleName = (r: string) => (r === 'CO_FOUNDER' ? 'مساعد مؤسس' : 'مشرف');
    const changes: ActivityDiffItem[] = [
      ...((target.role || 'ADMIN') !== role ? [{ field: 'role', label: 'الدور', from: roleName(target.role), to: roleName(role) }] : []),
      ...(!!target.canManageUsers !== manage ? [{ field: 'canManageUsers', label: 'إدارة المستخدمين', from: yesNo(!!target.canManageUsers), to: yesNo(manage) }] : []),
    ];
    await logAboutAdmin(founder, target, 'set_admin_permissions', (name) => `بتعديل صلاحيات المشرف ${name}`, {
      ...(changes.length ? { changes } : {}), ...(canAddAdmins !== undefined ? { canAddAdmins: addAdmins } : {}), ...(ready ? { permissions } : {}),
    });

    return res.status(200).json({
      adminId: Number(target.id),
      role,
      canManageUsers: manage,
      ...(canAddAdmins !== undefined ? { canAddAdmins: addAdmins } : {}),
      ...(ready ? { permissions } : {}),
    });
  } catch (error: any) {
    console.error(`[admin] set-permissions failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل تعديل الصلاحيات' });
  }
}

/** GET ?action=linked-admins (founder, or delegated co-founder seeing those they can add, with no buttons). */
async function handleLinkedAdmins(res: VercelResponse, caller: PermissionHolder) {
  try {
    const { data: rows, error, ready } = await withPermissions<{ data: any; error: any }>('id, role, canManageUsers, player_id, activated_at, revoked_at, password, activation_code_hash, activation_expires_at', (columns) => {
      const query = supabaseAdmin
        .from('admins')
        .select(columns)
        .not('player_id', 'is', null)
        .order('id', { ascending: true });
      return caller.role === 'FOUNDER' ? query : query.in('role', canAddCoFounder(caller) ? ['ADMIN', 'CO_FOUNDER'] : ['ADMIN']);
    });
    if (error) throw error;
    const coFounderIds = (rows || [])
      .filter((r: any) => r.role === 'CO_FOUNDER')
      .map((r: any) => Number(r.id));
    const addAdminsMap = await getCoFounderAddAdminsMap(coFounderIds);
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
      const canAddAdmins = r.role === 'CO_FOUNDER' && Boolean(addAdminsMap.get(Number(r.id)));
      return {
        adminId: Number(r.id),
        role: r.role || 'ADMIN',
        canManageUsers: r.role === 'FOUNDER' || !!r.canManageUsers,
        ...(canAddAdmins ? { canAddAdmins: true } : {}),
        ...(caller.role === 'FOUNDER' && r.permissions ? { permissions: r.permissions } : {}),
        playerUsername: player?.username ?? null,
        playerName: player?.name ?? null,
        activated: r.activated_at != null,
        revoked: r.revoked_at != null,
        ...(isPaused(r) ? { paused: true } : {}),
        ...(codeLive ? { activationExpiresAt: r.activation_expires_at } : {})
      };
    });
    return res.status(200).json({ admins, ...(canAddCoFounder(caller) ? { permissionsReady: ready } : {}) });
  } catch (error: any) {
    console.error(`[admin] linked-admins failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل جلب المشرفين' });
  }
}

/** POST ?action=activate { code, pin, loginDeviceId }: the linked player sets the PIN once. */
async function handleActivateAdmin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) return playerSessionRefused(res, check.code);
  const playerId = check.session.playerId;

  const code = normalizeActivationCode(req.body?.code);
  const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
  if (!code) return res.status(400).json({ message: 'رمز التفعيل مطلوب' });
  if (pin.length < PIN_MIN_LENGTH) return res.status(400).json({ message: PIN_TOO_SHORT });

  try {
    const admin = await findAdminByPlayer(playerId, 'id, name, username, role, canManageUsers, activated_at, activation_code_hash, activation_expires_at, token_version');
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
    await logAboutAdmin({ ...admin, player_id: playerId }, { id: admin.id, player_id: playerId }, 'activate_admin', () => 'بتفعيل حسابه في لوحة الإدارة');
    return res.status(200).json(await issuePlayerAdminToken(admin, playerId));
  } catch (error: any) {
    console.error(`[admin] activate failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'حدث خطأ أثناء التفعيل' });
  }
}

/** POST ?action=change-pin { currentPin, newPin, loginDeviceId }: an active linked admin. */
async function handleChangePin(req: VercelRequest, res: VercelResponse) {
  const check = await verifyPlayerSession(req);
  if (check.ok === false) return playerSessionRefused(res, check.code);
  const playerId = check.session.playerId;

  const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin : '';
  const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin : '';
  if (!currentPin) return res.status(400).json({ message: 'الرمز الحالي مطلوب' });
  if (newPin.length < PIN_MIN_LENGTH) return res.status(400).json({ message: PIN_TOO_SHORT });

  try {
    const admin = await findAdminByPlayer(playerId, 'id, name, username, role, password, activated_at, token_version');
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
    await logAboutAdmin({ ...admin, player_id: playerId }, { id: admin.id, player_id: playerId }, 'change_admin_pin', () => 'بتغيير رمز دخوله إلى لوحة الإدارة');
    return res.status(200).json({ success: true, message: 'تم تغيير الرمز. سجّل الدخول من جديد.' });
  } catch (error: any) {
    console.error(`[admin] change-pin failed (code ${String(error?.code || 'exception')})`);
    return res.status(500).json({ message: 'فشل تغيير الرمز' });
  }
}

async function handleUsers(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    if (req.query.streakOf) return handleAdminStreakView(req, res);
    if (req.query.lostStreaks) {
      return can(currentAdmin, 'users', 'streak') ? handleLostStreaks(res) : res.status(403).json({ message: NOT_ALLOWED });
    }
    const search = String(req.query.search || '').trim();
    const isMissingScoreCol = (err: any) => {
      if (!err) return false;
      const code = String(err.code || '');
      const text = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`;
      return (code === '42703' || code === 'PGRST204' || /column/i.test(text)) && text.includes('scoreUpdatedAt');
    };
    const coreCols = 'id, name, username, points, cups, isBlocked, activeFrame, seerahCompleted, generalCompleted, quranCompleted, createdAt, updatedAt';
    const makeBaseQuery = (withScoreCol: boolean) => supabaseAdmin
      .from('players')
      .select(withScoreCol ? `${coreCols}, scoreUpdatedAt` : coreCols)
      .order('cups', { ascending: false })
      .order('points', { ascending: false })
      .order('updatedAt', { ascending: true })
      .order('createdAt', { ascending: true })
      .order('id', { ascending: true });

    let players: any[] | null = null;
    let error: any = null;
    if (search) {
      // Separate escaped .ilike() searches instead of a string-built .or(); re-sorted like the base query
      try {
        try {
          players = (await searchContains(() => makeBaseQuery(true), ['name', 'username'], search)).sort(compareAdminUsersList);
        } catch (innerErr: any) {
          if (isMissingScoreCol(innerErr)) {
            players = (await searchContains(() => makeBaseQuery(false), ['name', 'username'], search)).sort(compareAdminUsersList);
          } else {
            throw innerErr;
          }
        }
      } catch (e: any) {
        error = e;
      }
    } else {
      let r = await makeBaseQuery(true);
      if (r.error && isMissingScoreCol(r.error)) {
        r = await makeBaseQuery(false);
      }
      players = Array.isArray(r.data) ? [...r.data].sort(compareAdminUsersList) : r.data;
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
    const needs = { 'restore-streak': 'streak', 'reset-password': 'password', 'toggle-block': 'block' }[String(subAction)];
    if (needs && !can(currentAdmin, 'users', needs)) return res.status(403).json({ message: NOT_ALLOWED });
    if (subAction === 'restore-streak') return handleAdminStreakRestore(req, res, currentAdmin);

    const { data: player, error: fetchErr } = await supabaseAdmin
      .from('players')
      .select('id, name, username, points, cups, isBlocked')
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

      // Only what really changes needs the permission: an app may send every field.
      const changed: Array<[string, string, boolean]> = [
        ['name', 'الاسم', !!cleanN && cleanN !== String(player.name ?? '')],
        ['username', 'اسم المستخدم', !!cleanU && cleanU !== String(player.username ?? '').replace(/^@+/, '')],
        ['points', 'النقاط', parsedPoints !== undefined && parsedPoints !== Number(player.points ?? 0)],
        ['cups', 'الكؤوس', parsedCups !== undefined && parsedCups !== Number(player.cups ?? 0)],
      ];
      const refused = changed.filter(([item, , changes]) => changes && !can(currentAdmin, 'users', item));
      if (refused.length) {
        return res.status(403).json({ message: `غير متاح في صلاحياتك: تعديل ${refused.map(([, label]) => label).join(' و')}` });
      }

      const updateData: any = {};
      if (cleanN) updateData.name = cleanN;
      if (cleanU) updateData.username = cleanU;
      if (parsedPoints !== undefined) updateData.points = parsedPoints;
      if (parsedCups !== undefined) updateData.cups = parsedCups;

      const scoreChangedByAdmin =
        (parsedPoints !== undefined && Number(player.points ?? 0) !== parsedPoints) ||
        (parsedCups !== undefined && Number(player.cups ?? 0) !== parsedCups);
      if (scoreChangedByAdmin) {
        const nowIso = new Date().toISOString();
        updateData.updatedAt = nowIso;
        updateData.scoreUpdatedAt = nowIso;
      }

      const selectCols = 'id, name, username, points, cups, isBlocked, activeFrame, seerahCompleted, generalCompleted, quranCompleted, createdAt, updatedAt';
      let { data: updated, error: updateErr } = await supabaseAdmin
        .from('players')
        .update(updateData)
        .eq('id', player.id)
        .select(selectCols)
        .single();

      if (updateErr && 'scoreUpdatedAt' in updateData) {
        const text = `${updateErr.message || ''} ${updateErr.details || ''}`;
        if (updateErr.code === '42703' || updateErr.code === 'PGRST204' || text.includes('scoreUpdatedAt')) {
          const { scoreUpdatedAt: _omit, ...fallbackPatch } = updateData;
          ({ data: updated, error: updateErr } = await supabaseAdmin
            .from('players')
            .update(fallbackPatch)
            .eq('id', player.id)
            .select(selectCols)
            .single());
        }
      }

      if (updateErr) {
        console.error('[Admin update-info error]:', updateErr);
        return res.status(500).json({ message: 'فشل تحديث بيانات المستخدم' });
      }

      const changes: ActivityDiffItem[] = [];
      if (parsedPoints !== undefined && Number(player.points ?? 0) !== parsedPoints) {
        changes.push({
          field: 'points',
          label: 'النقاط',
          from: String(Number(player.points ?? 0)),
          to: String(parsedPoints),
        });
      }
      if (parsedCups !== undefined && Number(player.cups ?? 0) !== parsedCups) {
        changes.push({
          field: 'cups',
          label: 'الكؤوس',
          from: String(Number(player.cups ?? 0)),
          to: String(parsedCups),
        });
      }
      if (cleanN && cleanN !== String(player.name ?? '')) {
        changes.push({
          field: 'name',
          label: 'الاسم',
          from: String(player.name ?? ''),
          to: cleanN,
        });
      }
      if (cleanU && cleanU !== String(player.username ?? '').replace(/^@+/, '')) {
        changes.push({
          field: 'username',
          label: 'اسم المستخدم',
          from: String(player.username ?? ''),
          to: cleanU,
        });
      }
      if (changes.length > 0) {
        const playerLabel = updated?.name || player.name || `@${player.username}`;
        const parts = changes.map((c) => `${c.label} من ${c.from} إلى ${c.to}`);
        await logAdminActivity(supabaseAdmin, {
          actor: currentAdmin,
          action: 'update_player',
          summary: `قام ${formatActorPhrase(currentAdmin)} بتعديل بيانات اللاعب ${playerLabel}: ${parts.join('، ')}`,
          targetType: 'player',
          targetId: player.id,
          targetName: playerLabel,
          details: { changes, username: updated?.username || player.username },
        });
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

      // Whoever was signed in with the old password is signed out on every device.
      let sessionsEnded = true;
      try {
        await revokeAllPlayerSessions(Number(player.id), 'password_changed');
      } catch (e: any) {
        sessionsEnded = false;
        console.error('[admin] revoke after password reset failed:', e?.message ?? 'unknown');
      }
      await logAdminActivity(supabaseAdmin, {
        actor: currentAdmin,
        action: 'reset_player_password',
        summary: `قام ${formatActorPhrase(currentAdmin)} بإعادة تعيين كلمة مرور اللاعب ${player.name || `@${player.username}`}`,
        targetType: 'player',
        targetId: player.id,
        targetName: player.name || player.username,
      });
      return res.status(200).json({
        success: true,
        sessionsEnded,
        message: sessionsEnded
          ? 'تم إعادة تعيين كلمة المرور بنجاح'
          : 'تم إعادة تعيين كلمة المرور، لكن تعذر تسجيل خروج اللاعب من أجهزته. أعد المحاولة.'
      });
    }

    if (subAction === 'toggle-block') {
      // Never the founder's player account, by anyone, nor the admin's own: both would be locked out. Unblocking is always open.
      if (isBlocked) {
        if (currentAdmin.player_id != null && Number(currentAdmin.player_id) === Number(player.id)) {
          return res.status(403).json({ message: 'لا يمكنك حظر حسابك' });
        }
        const { data: founders, error: foundersErr } = await supabaseAdmin.from('admins').select('id').eq('role', 'FOUNDER').eq('player_id', player.id).limit(1);
        if (foundersErr) return res.status(500).json({ message: 'فشل تغيير حالة الحظر' });
        if (founders?.length) return res.status(403).json({ message: 'لا يمكن حظر حساب المؤسس' });
      }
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

      const playerLabel = player.name || `@${player.username}`;
      await logAdminActivity(supabaseAdmin, {
        actor: currentAdmin,
        action: updated.isBlocked ? 'block_player' : 'unblock_player',
        summary: updated.isBlocked
          ? `قام ${formatActorPhrase(currentAdmin)} بحظر اللاعب ${playerLabel}`
          : `قام ${formatActorPhrase(currentAdmin)} بإلغاء حظر اللاعب ${playerLabel}`,
        targetType: 'player',
        targetId: player.id,
        targetName: playerLabel,
      });

      return res.status(200).json({
        success: true,
        message: updated.isBlocked ? 'تم حظر المستخدم ومنعه من تسجيل الدخول' : 'تم إلغاء حظر المستخدم بنجاح',
        player: toSafePlayer(updated)
      });
    }

    return res.status(400).json({ message: 'إجراء غير معروف' });
  }

  if (req.method === 'DELETE') {
    if (!can(currentAdmin, 'users', 'delete')) return res.status(403).json({ message: NOT_ALLOWED });
    const id = Number(req.query.id);
    if (!id) return res.status(400).json({ message: 'معرف المستخدم مطلوب' });

    // The founder's own player account: nobody deletes it from here. When this cannot be read, nothing is deleted.
    const { data: founders, error: foundersErr } = await supabaseAdmin.from('admins').select('id').eq('role', 'FOUNDER').eq('player_id', id).limit(1);
    if (foundersErr) return res.status(500).json({ message: 'فشل حذف حساب المستخدم' });
    if (founders?.length) return res.status(403).json({ message: 'لا يمكن حذف حساب المؤسس' });

    // The copy in a report would go with the account. When this cannot be read, nothing is deleted.
    let held: boolean;
    try { held = await heldByOpenReport(supabaseAdmin, id); } catch { return res.status(500).json({ message: 'فشل حذف حساب المستخدم' }); }
    if (held) return res.status(409).json({ message: 'على هذا الحساب بلاغ مفتوح عن صورة أو رسالة صوتية، وحذفه يمحو الدليل. أغلق البلاغ أولاً، وإن لم تجده فراجع المؤسس.' });

    const { data: targetBeforeDelete } = await supabaseAdmin
      .from('players')
      .select('id, name, username, points, cups')
      .eq('id', id)
      .maybeSingle();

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
    const targetLabel = targetBeforeDelete?.name || (targetBeforeDelete?.username ? `@${targetBeforeDelete.username}` : `#${id}`);
    await logAdminActivity(supabaseAdmin, {
      actor: currentAdmin,
      action: 'delete_player',
      summary: `قام ${formatActorPhrase(currentAdmin)} بحذف حساب اللاعب ${targetLabel}`,
      targetType: 'player',
      targetId: id,
      targetName: targetLabel,
      details: targetBeforeDelete ? { points: targetBeforeDelete.points ?? 0, cups: targetBeforeDelete.cups ?? 0 } : null,
    });
    return res.status(200).json({ success: true, message: 'تم حذف حساب المستخدم نهائياً' });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}

const isTesterColumnErr = (err: any): boolean => {
  const code = String(err?.code || '');
  return code === '42703' || code === 'PGRST204' || /column .* does not exist|schema cache/i.test(String(err?.message || ''));
};

async function updateTesterRow(
  id: number | null,
  patch: Record<string, unknown>,
  filter?: (q: any) => any
) {
  const nowIso = new Date().toISOString();
  const candidates: Record<string, unknown>[] = [
    { ...patch, updatedAt: nowIso },
    { ...patch, updated_at: nowIso },
    patch,
  ];
  let lastError: any = null;
  for (const payload of candidates) {
    let q = supabaseAdmin.from('app_testers').update(payload);
    if (id !== null) q = q.eq('id', id);
    if (filter) q = filter(q);
    const { data, error } = await q.select();
    if (!error) return { data, error: null };
    lastError = error;
    if (!isTesterColumnErr(error)) break;
  }
  return { data: null, error: lastError };
}

async function insertManualTesterPayload(basePayload: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const email = String(basePayload.email || '');
  const fallbackName = email.split('@')[0] || 'tester';
  const candidates: Record<string, unknown>[] = [
    { ...basePayload, updatedAt: nowIso },
    { ...basePayload, updated_at: nowIso },
    { ...basePayload },
    { ...basePayload, name: fallbackName, updatedAt: nowIso },
    { ...basePayload, name: fallbackName },
  ];
  let lastError: any = null;
  for (const payload of candidates) {
    const { data, error } = await supabaseAdmin
      .from('app_testers')
      .insert(payload)
      .select()
      .single();
    if (!error) return { data, error: null };
    lastError = error;
    if (!isTesterColumnErr(error) && String(error?.code || '') !== '23502') break;
  }
  return { data: null, error: lastError };
}

async function upsertManualTester(cleanEmail: string) {
  const { data: existing, error: selErr } = await supabaseAdmin
    .from('app_testers')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle();
  if (selErr) return { data: null, error: selErr };
  if (existing?.id) {
    const { data, error } = await updateTesterRow(existing.id, { status: 'APPROVED' });
    return { data: Array.isArray(data) ? data[0] : data, error };
  }
  let attempt = await insertManualTesterPayload({ email: cleanEmail, status: 'APPROVED' });
  for (let i = 0; i < 5 && String(attempt.error?.code || '') === '23505'; i++) {
    const { data: byEmail } = await supabaseAdmin.from('app_testers').select('*').eq('email', cleanEmail).maybeSingle();
    if (byEmail?.id) {
      const { data, error } = await updateTesterRow(byEmail.id, { status: 'APPROVED' });
      return { data: Array.isArray(data) ? data[0] : data, error };
    }
    const { data: topRows } = await supabaseAdmin.from('app_testers').select('id').order('id', { ascending: false }).limit(1);
    const maxId = Array.isArray(topRows) && topRows.length > 0 ? Number(topRows[0]?.id) : 0;
    const nextId = (Number.isFinite(maxId) && maxId > 0 ? maxId : 0) + 1 + i;
    attempt = await insertManualTesterPayload({ id: nextId, email: cleanEmail, status: 'APPROVED' });
  }
  return attempt;
}

async function handleTesters(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    try {
      let result = await supabaseAdmin
        .from('app_testers')
        .select('*')
        .order('createdAt', { ascending: false });

      if (result.error && isTesterColumnErr(result.error)) {
        result = await supabaseAdmin
          .from('app_testers')
          .select('*')
          .order('created_at', { ascending: false });
      }
      if (result.error && isTesterColumnErr(result.error)) {
        result = await supabaseAdmin
          .from('app_testers')
          .select('*');
      }

      if (result.error) {
        console.error('Fetch testers DB error:', result.error.code, result.error.message);
        return res.status(500).json({ message: 'فشل في جلب طلبات المختبرين' });
      }

      const allTesters = (result.data || [])
        .map((t: any) => ({
          ...t,
          status: String(t.status || 'PENDING').trim().toUpperCase(),
          createdAt: t.createdAt ?? t.created_at ?? null,
          approvedAt: t.approvedAt ?? t.approved_at ?? null,
          updatedAt: t.updatedAt ?? t.updated_at ?? null,
        }))
        .sort((a: any, b: any) => {
          const ta = Date.parse(String(a.createdAt || ''));
          const tb = Date.parse(String(b.createdAt || ''));
          return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
        });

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
      /** By the number of the request: an address stays out of the log, so that deleting it here deletes it. Nothing changed, nothing logged. */
      const log = async (did: string, changed: unknown, id?: number) => {
        if (!changed) return;
        await logAdminActivity(supabaseAdmin, {
          actor: currentAdmin, action: `tester_${String(subAction).replace(/-/g, '_')}`, summary: `قام ${formatActorPhrase(currentAdmin)} ${did}`, targetType: 'tester', targetId: id ?? null,
        });
      };

      if (subAction === 'approve') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data, error } = await updateTesterRow(id, { status: 'APPROVED' });
        if (error) throw error;
        const updated = Array.isArray(data) ? data[0] : data;
        await log(`بقبول طلب المختبر رقم ${id}`, updated, id);
        return res.status(200).json({ success: true, message: 'تم قبول طلب المختبر بنجاح', tester: updated });
      }

      if (subAction === 'reject') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data, error } = await updateTesterRow(id, { status: 'REJECTED' });
        if (error) throw error;
        const updated = Array.isArray(data) ? data[0] : data;
        await log(`برفض طلب المختبر رقم ${id}`, updated, id);
        return res.status(200).json({ success: true, message: 'تم رفض الطلب', tester: updated });
      }

      if (subAction === 'reset-status') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data, error } = await updateTesterRow(id, { status: 'PENDING' });
        if (error) throw error;
        const updated = Array.isArray(data) ? data[0] : data;
        await log(`بإعادة طلب المختبر رقم ${id} إلى الانتظار`, updated, id);
        return res.status(200).json({ success: true, message: 'تم إعادة حالة الطلب إلى قيد الانتظار', tester: updated });
      }

      if (subAction === 'delete') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data: gone, error } = await supabaseAdmin.from('app_testers').delete().eq('id', id).select('id');
        if (error) throw error;
        await log(`بحذف طلب المختبر رقم ${id}`, gone?.length, id);
        return res.status(200).json({ success: true, message: 'تم حذف الطلب بنجاح' });
      }

      if (subAction === 'approve-all') {
        const { data: approved, error } = await updateTesterRow(null, { status: 'APPROVED' }, (q) => q.or('status.eq.PENDING,status.is.null'));
        if (error) throw error;
        await log(`بقبول كل طلبات المختبرين المعلقة، وعددها ${approved?.length}`, approved?.length);
        return res.status(200).json({ success: true, message: 'تم قبول جميع الطلبات المعلقة بنجاح' });
      }

      if (subAction === 'clear-approved' || subAction === 'mark-copied') {
        const { data: resData, error } = await updateTesterRow(null, { status: 'EXPORTED' }, (q) => q.eq('status', 'APPROVED'));
        if (error) throw error;
        const count = resData?.length || 0;
        await log(`بنقل ${count} من المختبرين المقبولين إلى قائمة المنسوخين`, count);
        return res.status(200).json({
          success: true,
          message: `تم نسخ وإزالة ${count} إيميل من قائمة المقبولين بنجاح حتى لا تتكرر في Google Play`,
          count
        });
      }

      if (subAction === 'delete-approved') {
        const { data: resData, error } = await supabaseAdmin
          .from('app_testers')
          .delete()
          .or('status.eq.APPROVED,status.eq.EXPORTED,status.eq.ADDED')
          .select();
        if (error) throw error;
        const count = resData?.length || 0;
        await log(`بحذف المختبرين المقبولين، وعددهم ${count}`, count);
        return res.status(200).json({
          success: true,
          message: `تم حذف ${count} مختبر نهائياً من قاعدة البيانات`,
          count
        });
      }

      if (subAction === 'delete-rejected') {
        const { data: resData, error } = await supabaseAdmin
          .from('app_testers')
          .delete()
          .eq('status', 'REJECTED')
          .select();
        if (error) throw error;
        const count = resData?.length || 0;
        await log(`بحذف طلبات المختبرين المرفوضة، وعددها ${count}`, count);
        return res.status(200).json({
          success: true,
          message: `تم حذف ${count} طلب مرفوض نهائياً من قاعدة البيانات`,
          count
        });
      }

      if (subAction === 'reset-to-approved') {
        const id = Number(testerId);
        if (!id) return res.status(400).json({ message: 'معرّف الطلب غير صالح' });
        const { data, error } = await updateTesterRow(id, { status: 'APPROVED' });
        if (error) throw error;
        const updated = Array.isArray(data) ? data[0] : data;
        await log(`بإعادة طلب المختبر رقم ${id} إلى قائمة المقبولين`, updated, id);
        return res.status(200).json({ success: true, message: 'تمت إعادة الطلب إلى قائمة المقبولين للنسخ', tester: updated });
      }

      if (subAction === 'add-manual') {
        const clean = (email || '').trim().toLowerCase();
        if (!clean || !clean.includes('@') || !clean.includes('.')) {
          return res.status(400).json({ message: 'يرجى إدخال بريد إلكتروني صحيح' });
        }
        const { data: tester, error } = await upsertManualTester(clean);
        if (error) throw error;
        await log('بإضافة مختبر يدوياً', true, Number(tester?.id) || undefined);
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

// ---------------------------------------------------------------------------
// Player reports (SQL 13). Any admin adminAuth accepts (FOUNDER, CO_FOUNDER, ADMIN).
//   GET              newest first (200 at most) and the number of 'new' reports
//   GET &view=chat-warnings[&playerId]  the warnings of the chat's word filter: counts, or one player's
//   GET &view=image|voice&reportId, POST {op: 'images-stop'}  the file of a report, and stopping a player's images and voice (chatImageAdmin.ts)
//   POST {op: 'image-delete' | 'voice-delete', reportId}  the original of a reported file, for both sides
//   POST {op: 'auto-stop-lift', playerId}  the automatic stop, without closing its reports (chatAutoStop.ts)
//   POST {op: 'report-hide', reportId, hidden}  the founder alone: nobody else sees the report (hiddenReports.ts)
//   POST {op: 'age-withdraw', playerId | username, withdrawn}  a player who turns out to be younger than 13 (chatAgeAdmin.ts)
//   POST {reportId, status: 'reviewed' | 'dismissed', replyTemplate?, replyText?}
// Blocking the reported player is the users action (isBlocked), with its own rules.
// ---------------------------------------------------------------------------
export const REPORTS_LIMIT = 200;
const REPORT_REVIEW_STATUSES = ['reviewed', 'dismissed'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handleReports(req: VercelRequest, res: VercelResponse, currentAdmin: any, hidden: HiddenReports) {
  /** Left out for this admin. The founder has them all, marked. */
  const without = currentAdmin.role === 'FOUNDER' ? NONE_HIDDEN : hidden;
  // Private messages: only for the roles that have this section in the dashboard, not a plain ADMIN.
  const seesMessages = currentAdmin.role === 'FOUNDER' || currentAdmin.role === 'CO_FOUNDER';
  if (req.method === 'GET' && req.query.view === 'chat-warnings') {
    if (!seesMessages) return res.status(403).json({ message: NOT_ALLOWED });
    try {
      const playerId = Number(req.query.playerId);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(await readWordWarnings(Number.isSafeInteger(playerId) && playerId > 0 ? playerId : null));
    } catch {
      console.error('[admin/reports] chat warnings failed');
      return res.status(500).json({ message: 'تعذر تحميل تنبيهات المحادثات' });
    }
  }
  if (req.method === 'GET' && req.query.view === 'player-stops') {
    if (!seesMessages || !can(currentAdmin, 'reports', 'handle')) return res.status(403).json({ message: NOT_ALLOWED });
    return handlePlayerStops(req, res);
  }
  // What a deleted account left: the founder alone
  if (req.method === 'GET' && req.query.view === 'kept-file') return handleKeptFile(req, res, currentAdmin);
  if (req.method === 'POST' && req.body?.op === 'kept-decide') return handleKeptDecide(req, res, currentAdmin);
  const what = req.method === 'POST' ? req.body?.op : undefined;
  const deleteVoice: typeof handleImagesStop = (q, s, a) => handleImageDelete(q, s, a, 'chat', 'voice');
  const op = what === 'images-stop' ? handleImagesStop : what === 'image-delete' ? handleImageDelete : what === 'voice-delete' ? deleteVoice : what === 'auto-stop-lift' ? handleAutoStopLift : what === 'age-withdraw' ? handleAgeWithdraw : undefined;
  const view = req.query.view;
  if (op || (req.method === 'GET' && (view === 'image' || view === 'voice'))) {
    if (!seesMessages) return res.status(403).json({ message: NOT_ALLOWED });
    return op ? op(req, res, currentAdmin) : handleReportImage(req, res, currentAdmin, 'chat', view as 'image' | 'voice');
  }
  if (req.method === 'GET') {
    // '*': the reply columns depend on which SQL files ran (19, 23). Only the fields below go out.
    const { data: rows, error } = await supabaseAdmin
      .from('player_reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(REPORTS_LIMIT + without.size);
    if (error) return res.status(500).json({ message: 'تعذر تحميل البلاغات' });
    const { count, error: countErr } = await supabaseAdmin
      .from('player_reports')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'new');
    if (countErr) return res.status(500).json({ message: 'تعذر تحميل البلاغات' });

    const { count: totalCount } = await supabaseAdmin
      .from('player_reports')
      .select('id', { count: 'exact', head: true });

    const fallbackReplies = await readFallbackReportReplies(supabaseAdmin);
    let hiddenOpen = 0;
    try { hiddenOpen = await countHiddenOpen('player_reports', without); } catch { return res.status(500).json({ message: 'تعذر تحميل البلاغات' }); }

    // Its number comes from its place among all of them
    const all: any[] = Array.isArray(rows) ? rows : [];
    const places = new Map(all.map((r, i) => [r.id, i]));
    const list = all.filter((r) => !isHidden(without, r.id)).slice(0, REPORTS_LIMIT);
    if (list.length >= REPORTS_LIMIT) {
      // "A child in danger", or the report of an account that is leaving, is never too old for the list while it is open
      const open = () => supabaseAdmin.from('player_reports').select('*').eq('status', 'new').limit(REPORTS_LIMIT);
      const leaving = [...await getPendingDeletionPlayerIds(supabaseAdmin)];
      const more = await Promise.all([open().eq('reason', 'child_danger'), ...(leaving.length ? [open().in('reported_id', leaving)] : [])]);
      const urgent = [...new Map(more.flatMap((m) => m.data || []).map((r: any) => [r.id, r])).values()];
      list.push(...urgent.filter((r: any) => !isHidden(without, r.id) && !list.some((x: any) => x.id === r.id)));
    }
    const baseTotal = Math.max(Number(totalCount ?? all.length), all.length);
    const ids = [...new Set(list.flatMap((r: any) => [r.reporter_id, r.reported_id]).filter((n: any) => Number.isSafeInteger(Number(n)) && Number(n) > 0).map(Number))];
    const players = new Map<number, any>();
    if (ids.length) {
      const { data, error: pErr } = await supabaseAdmin
        .from('players')
        .select('id, name, username, isBlocked')
        .in('id', ids);
      if (pErr) return res.status(500).json({ message: 'تعذر تحميل البلاغات' });
      for (const p of data || []) players.set(Number(p.id), p);
    }
    let stops: Awaited<ReturnType<typeof imageStops>> = new Map();
    let stoppedImages: Awaited<ReturnType<typeof stoppedPlayers>> = [];
    let withdrawnAges: Awaited<ReturnType<typeof withdrawnPlayers>> = [];
    let ages: Awaited<ReturnType<typeof ageStates>> = new Map();
    let fileGone = new Set<string>();
    let waitingStops: Awaited<ReturnType<typeof keptStops>> = [];
    let deadlines: Awaited<ReturnType<typeof reportDeadlines>> = new Map();
    // null: not read
    let kept: Awaited<ReturnType<typeof keptEvidence>> | null = null;
    let keepsChild = false;
    // The reports are read without any of these too
    const quietly = (what: string, work: Promise<void>) => work.catch(() => console.error(`[admin/reports] ${what} not read`));
    await quietly('the accounts that are leaving were', reportDeadlines(supabaseAdmin, list.filter((r) => r.status === 'new').map((r) => r.reported_id)).then((d) => { deadlines = d; }));
    if (seesMessages) {
      await Promise.all([
        quietly('the stopped images were', Promise.all([imageStops([...players.keys()]), stoppedPlayers()]).then(([s, p]) => { stops = s; stoppedImages = p; })),
        quietly('the stops that wait for a decision were', keptStops().then((p) => { waitingStops = p; })),
        quietly('the evidence of deleted accounts was', (async () => { if (currentAdmin.role === 'FOUNDER') kept = await keptEvidence(); })()),
        quietly('how the evidence is kept was', keepsChildEvidence().then((k) => { keepsChild = k; })),
        quietly('the withdrawn ages were', Promise.all([withdrawnPlayers(), ageStates([...players.keys()])]).then(([p, a]) => { withdrawnAges = p; ages = a; })),
        quietly('the reported images were', reportsWithoutFile(list).then((g) => { fileGone = g; })),
      ]);
    }
    const who = (id: any, withBlocked: boolean) => {
      const p = id == null ? null : players.get(Number(id));
      if (!p) return null;
      const out: any = { id: Number(p.id), name: p.name ?? '', username: p.username ?? '' };
      if (withBlocked) out.isBlocked = !!p.isBlocked;
      if (withBlocked && stops.has(out.id)) out.imagesStopped = stops.get(out.id);
      const lock = withBlocked ? ageLock(ages.get(out.id)) : undefined;
      if (lock) out.ageWithdrawn = lock;
      return out;
    };
    const handlers = await reportHandlers(currentAdmin, list);
    return res.status(200).json({
      newCount: Math.max(0, (count ?? 0) - hiddenOpen) + (kept ?? []).filter((k) => k.decision === 'new' && k.kind === 'chat').length,
      ...(currentAdmin.role === 'FOUNDER' && seesMessages && keepsChild ? { keptEvidence: kept } : {}),
      ...(stoppedImages.length ? { stoppedImages } : {}),
      ...(waitingStops.length ? { waitingStops } : {}),
      ...(withdrawnAges.length ? { withdrawnAges } : {}),
      reports: list.map((r: any, idx: number) => {
        const fb = fallbackReplies[String(r.id)];
        const reply = r.admin_reply ?? fb?.reply ?? null;
        const repliedAt = r.replied_at ?? r.admin_replied_at ?? fb?.repliedAt ?? null;
        return {
          id: r.id,
          reportNumber: r.report_number != null ? Number(r.report_number) : Math.max(1, baseTotal - (places.get(r.id) ?? idx)),
          reason: r.reason,
          note: r.note ?? null,
          status: r.status,
          createdAt: r.created_at,
          reviewedAt: r.reviewed_at ?? null,
          ...(reply ? { adminReply: reply, adminRepliedAt: repliedAt } : {}),
          ...handlers(r),
          reporter: who(r.reporter_id, false),
          reported: who(r.reported_id, true),
          ...(deadlines.has(String(r.id)) ? { deletion: deadlines.get(String(r.id)) } : {}),
          ...(keepsChild && r.reason === 'child_danger' && r.status === 'new' ? { evidenceUntil: evidenceUntil(r.created_at) } : {}),
          ...(isHidden(hidden, r.id) ? { hidden: true } : {}),
          ...(seesMessages ? reportedMessage(r, fileGone.has(String(r.id))) : {}),
        };
      }),
    });
  }

  if (req.method === 'POST') {
    const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId.trim() : '';
    const hasStatus = REPORT_REVIEW_STATUSES.includes(req.body?.status);
    if (!UUID_RE.test(reportId) || !hasStatus) {
      return res.status(400).json({ message: 'طلب غير صالح' });
    }
    const reply = isReplyRequest(req.body) ? parseReply('player', req.body) : null;
    if (reply && !reply.ok) return res.status(400).json({ message: (reply as { message: string }).message });

    const { data: existing, error: findErr } = await supabaseAdmin
      .from('player_reports')
      .select('id, reporter_id, reported_id, reason, status, reviewed_at')
      .eq('id', reportId)
      .maybeSingle();
    if (findErr) return res.status(500).json({ message: 'تعذر تحديث البلاغ' });
    if (!existing) return res.status(404).json({ message: 'البلاغ غير موجود' });

    const nextStatus = req.body.status as 'reviewed' | 'dismissed';
    try { await noteBeforeConfirming(existing, nextStatus); } catch { return res.status(500).json({ message: 'تعذر تحديث البلاغ' }); }
    const nowIso = new Date().toISOString();
    const corePatch = { status: nextStatus, reviewed_at: nowIso, reviewed_by: Number(currentAdmin.id) };
    const replyText = reply?.ok ? reply.text : null;
    // The newest columns the database has: SQL 23, then SQL 19, then none (system_settings below).
    const patches: Record<string, any>[] = reply?.ok
      ? [
          { ...corePatch, ...replyPatch(reply, currentAdmin.id, nowIso) },
          { ...corePatch, admin_reply: reply.text, admin_replied_at: nowIso },
          corePatch,
        ]
      : [corePatch];

    let data: any = null;
    let error: any = null;
    let used = 0;
    for (; used < patches.length; used++) {
      ({ data, error } = await supabaseAdmin
        .from('player_reports')
        .update(patches[used])
        .eq('id', reportId)
        .select('id, status, reviewed_at')
        .maybeSingle());
      if (!error || !isReportReplyColumnError(error)) break;
    }
    const usedFallback = replyText !== null && used === 2;
    if (error) return res.status(500).json({ message: 'تعذر تحديث البلاغ' });
    if (!data) return res.status(404).json({ message: 'البلاغ غير موجود' });

    if (replyText && usedFallback) {
      await writeFallbackReportReply(data.id, { reply: replyText, repliedAt: nowIso }, supabaseAdmin);
    }

    await logAdminActivity(supabaseAdmin, {
      actor: currentAdmin,
      action: replyText ? 'reply_report' : nextStatus === 'reviewed' ? 'review_report' : 'dismiss_report',
      summary: replyText
        ? `قام ${formatActorPhrase(currentAdmin)} بالرد على البلاغ (${data.id}): "${replyText.slice(0, 80)}"`
        : `قام ${formatActorPhrase(currentAdmin)} بـ${nextStatus === 'reviewed' ? 'مراجعة' : 'تجاهل'} البلاغ (${data.id})`,
      targetType: 'report',
      targetId: data.id,
      ...(replyText ? { details: { adminReply: replyText } } : {}),
    });

    if (replyText) {
      if (existing.reporter_id) {
        await notifyReporterOfReply({ reporterId: existing.reporter_id, reportId: data.id, replyText, db: supabaseAdmin });
      }
      await deleteIfReleased(supabaseAdmin, Number(existing.reported_id));
      return res.status(200).json({
        id: data.id,
        status: data.status,
        reviewedAt: data.reviewed_at,
        adminReply: replyText,
        adminRepliedAt: nowIso,
        ...handledNow(currentAdmin, used === 0),
      });
    }
    await deleteIfReleased(supabaseAdmin, Number(existing.reported_id));
    return res.status(200).json({ id: data.id, status: data.status, reviewedAt: data.reviewed_at, ...handledNow(currentAdmin, false) });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}

// ---------------------------------------------------------------------------
// App ratings & feedback notes (SQL 14). Any admin adminAuth accepts (FOUNDER, CO_FOUNDER, ADMIN).
//   GET              newest/updated first (200 at most), summary stats, and 'new' count
//   POST {ratingId, status: 'reviewed'}
// ---------------------------------------------------------------------------
export const RATINGS_LIMIT = 200;
const RATING_REVIEW_STATUSES = ['reviewed'];

async function handleRatings(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  if (req.method === 'GET') {
    const { data: rows, error } = await supabaseAdmin
      .from('app_ratings')
      .select('id, player_id, rating, note, status, created_at, updated_at, reviewed_at')
      .order('updated_at', { ascending: false })
      .limit(RATINGS_LIMIT);
    if (error) {
      const code = String(error.code || '');
      if (code === 'PGRST205' || code === '42P01') {
        console.error(`[admin/ratings] public.app_ratings missing (${code}) — run supabase/hotfix/14-app-ratings.sql`);
        return res.status(500).json({
          message: 'تعذر تحميل التقييمات: جدول التقييمات غير مهيأ في قاعدة البيانات (شغّل 14-app-ratings.sql)',
        });
      }
      return res.status(500).json({ message: 'تعذر تحميل التقييمات' });
    }

    const { count, error: countErr } = await supabaseAdmin
      .from('app_ratings')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'new');
    if (countErr) return res.status(500).json({ message: 'تعذر تحميل التقييمات' });

    const list = Array.isArray(rows) ? rows : [];
    const ids = [...new Set(list.map((r: any) => r.player_id).filter((n: any) => Number.isSafeInteger(Number(n)) && Number(n) > 0).map(Number))];
    const players = new Map<number, any>();
    if (ids.length) {
      const { data, error: pErr } = await supabaseAdmin
        .from('players')
        .select('id, name, username')
        .in('id', ids);
      if (pErr) return res.status(500).json({ message: 'تعذر تحميل التقييمات' });
      for (const p of data || []) players.set(Number(p.id), p);
    }

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let ratingSum = 0;
    let notesCount = 0;
    for (const r of list) {
      const stars = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 0)));
      distribution[stars] = (distribution[stars] || 0) + 1;
      ratingSum += stars;
      if (typeof r.note === 'string' && r.note.trim()) notesCount += 1;
    }
    const averageRating = list.length > 0 ? Math.round((ratingSum / list.length) * 10) / 10 : 0;

    const who = (id: any) => {
      const p = id == null ? null : players.get(Number(id));
      if (!p) return null;
      return { id: Number(p.id), name: p.name ?? '', username: p.username ?? '' };
    };

    return res.status(200).json({
      newCount: count ?? 0,
      totalCount: list.length,
      notesCount,
      averageRating,
      distribution,
      ratings: list.map((r: any) => ({
        id: r.id,
        rating: Number(r.rating),
        note: r.note ?? null,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at ?? r.created_at,
        reviewedAt: r.reviewed_at ?? null,
        player: who(r.player_id),
      })),
    });
  }

  if (req.method === 'POST') {
    const ratingId = typeof req.body?.ratingId === 'string' ? req.body.ratingId.trim() : '';
    const status = req.body?.status;
    if (!UUID_RE.test(ratingId) || !RATING_REVIEW_STATUSES.includes(status)) {
      return res.status(400).json({ message: 'طلب غير صالح' });
    }
    const { data, error } = await supabaseAdmin
      .from('app_ratings')
      .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: Number(currentAdmin.id) })
      .eq('id', ratingId)
      .select('id, status, reviewed_at')
      .maybeSingle();
    if (error) return res.status(500).json({ message: 'تعذر تحديث التقييم' });
    if (!data) return res.status(404).json({ message: 'التقييم غير موجود' });
    await logAdminActivity(supabaseAdmin, {
      actor: currentAdmin,
      action: 'review_rating',
      summary: `قام ${formatActorPhrase(currentAdmin)} بمراجعة تقييم في التطبيق`,
      targetType: 'rating',
      targetId: data.id,
    });
    return res.status(200).json({ id: data.id, status: data.status, reviewedAt: data.reviewed_at });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}
