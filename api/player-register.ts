import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { handleCors } from './_lib/cors.js';
import { getOrGenerateUniquePlayerId } from './_lib/uniquePlayerId.js';
import {
  verifyPassword,
  hashPassword,
  toSafePlayer,
  isUsableLookupValue,
  escapeLikePattern,
  isAcceptableNewUsername,
  findPlayerRow,
  findUsernameOwnerId,
  stripAt,
  isPlayerBlocked,
  MIN_NEW_PASSWORD_LENGTH,
  NO_PASSWORD_MESSAGE,
  NEW_PASSWORD_TOO_SHORT_MESSAGE,
  KNOWN_DEFAULT_PASSWORD,
  PASSWORD_CHANGE_REQUIRED_MESSAGE,
  type PasswordCheck
} from './_lib/playerSecurity.js';
import {
  issuePlayerSession,
  authenticatePlayer,
  verifyPlayerSession,
  sessionFailureStatus,
  revokeAllPlayerSessions,
  revokeSessionByToken,
  extractBearerToken,
  type IssuedPlayerSession
} from './_lib/playerSession.js';
import { enforcePlayerActor, rejectUnlistedAction, type ActorSpec } from './_lib/playerAuth.js';
import { isValidAvatarId } from './_lib/avatars.js';
import { isMissingAvatarColumn, logMissingAvatarColumn } from './_lib/playerAvatar.js';
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_PENDING_DELETION_MESSAGE,
  ACCOUNT_PERMANENTLY_DELETED_MESSAGE,
  schedulePlayerDeletion,
  getPendingDeletion,
  clearPendingDeletion,
  permanentlyDeletePlayer,
  purgeExpiredPendingDeletions,
  deletionWaits,
  DELETION_DELAY_NOTE,
  ACCOUNT_CLOSED_MESSAGE
} from './_lib/scheduledDeletion.js';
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

// POST actions that act for a player (playerTokenMode `enforce`): the account is the token's
// player and these fields (the CURRENT identity) must match it. For update-profile,
// username/name are the new values, so only currentUsername/currentName are checked.
export const ACTOR_SPECS: Record<string, ActorSpec> = {
  'change-password': { fields: { username: 'username', name: 'name', currentUsername: 'username' } },
  'update-profile': { fields: { currentUsername: 'username', currentName: 'name' } },
  'delete-account': { fields: { username: 'username', name: 'name', currentUsername: 'username' } },
  'set-avatar': { fields: { username: 'username', name: 'name', currentUsername: 'username', playerId: 'id' } },
};

// POST actions that need no player token (GET is always public). A request without an action
// is a registration (old app). Anything else is refused when playerTokenMode is `enforce`.
export const PUBLIC_ACTIONS: ReadonlySet<string> = new Set(['login', 'register', 'logout', 'check-session']);

const RESERVED_USERNAMES = ['alaa', 'علاء', 'founder', 'المؤسس', 'superadmin', 'admin', 'root', 'system'];

/** update-profile without the owner's session or password. */
const PROFILE_AUTH_MESSAGE = 'سجّل الدخول من جديد أو حدّث التطبيق لتغيير اسمك';

const INVALID_CHARS_MESSAGE = 'يحتوي الإدخال على رموز غير مسموحة';

/** Looks up a player by login identifier: username, legacy "@username", then exact display name. */
function findPlayerByIdentifier(identifier: string) {
  return findPlayerRow(supabaseAdmin, { username: identifier, name: identifier });
}

/**
 * Issues a session token, but never blocks login/register if that fails (e.g. the
 * player_sessions table is not created yet): tokens are not required in this phase.
 * Only a generic message is logged (no token, no hash).
 */
async function tryIssueSession(playerId: unknown): Promise<IssuedPlayerSession | null> {
  try {
    return await issuePlayerSession(Number(playerId));
  } catch (e: any) {
    console.error('[player-register] session not issued:', e?.message ?? 'unknown');
    return null;
  }
}

/**
 * Saves a matched plaintext password as a bcrypt hash. Never blocks the login: a failure is
 * logged (error code only: a DB message can echo the row) and tried again at the next login.
 */
async function upgradeStoredPassword(playerId: unknown, plain: string): Promise<void> {
  let code: string;
  try {
    const { error } = await supabaseAdmin
      .from('players')
      .update({ password: await hashPassword(plain) })
      .eq('id', playerId as any);
    if (!error) return;
    code = String(error.code ?? '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 16) || 'unknown';
  } catch {
    code = 'exception';
  }
  console.error(`[player-register] password hash upgrade failed (code ${code})`);
}

/**
 * Checks an existing account's password outside login (change-password, update-profile,
 * delete-account) under the login's own counters, so guesses cannot be spread between them.
 * Returns null when the attempt is locked: the 429 answer has been sent.
 */
async function verifyPasswordThrottled(
  req: VercelRequest,
  res: VercelResponse,
  player: any,
  input: string
): Promise<PasswordCheck | null> {
  const attempt = await beginLoginAttempt(supabaseAdmin, {
    area: 'player',
    account: loginAccountKey(player.id, player.username),
    ip: clientIp(req.headers as any),
    deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
  });
  if (attempt.blocked) {
    res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
    res.status(429).json({
      error: lockedMessage(attempt.retryAfterSeconds),
      retryAfterSeconds: attempt.retryAfterSeconds
    });
    return null;
  }
  const check = await verifyPassword(input, player.password);
  if (check.ok) await recordLoginSuccess(supabaseAdmin, attempt);
  else if (!check.noPassword) await recordLoginFailure(supabaseAdmin, attempt);
  return check;
}

function sessionFields(session: IssuedPlayerSession | null) {
  return session ? { playerToken: session.token, playerTokenExpiresAt: session.expiresAt } : {};
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  // Handle GET request: retrieve player by id, username, uniquePlayerId, or name
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const { id, playerId, username, name, uniquePlayerId } = req.query;
    const targetId = Number(id || playerId);
    const cleanU = stripAt(username);
    const cleanN = String(name || '').trim();
    const cleanUnique = String(uniquePlayerId || '').trim().toUpperCase();

    if (!targetId && !cleanU && !cleanN && !cleanUnique) {
      return res.status(400).json({ error: 'Missing user identifier' });
    }

    try {
      const player = await findPlayerRow(supabaseAdmin, {
        id: targetId,
        uniquePlayerId: cleanUnique,
        username: cleanU,
        name: cleanN
      });

      if (!player) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (!player.uniquePlayerId) {
        try {
          const uid = await getOrGenerateUniquePlayerId(player.id);
          player.uniquePlayerId = uid;
        } catch (e) {
          console.error('Failed to generate uniquePlayerId:', e);
        }
      }

      const safePlayer = toSafePlayer(player);
      return res.status(200).json({
        success: true,
        user: safePlayer,
        player: safePlayer
      });
    } catch (err: any) {
      console.error('Error fetching player in /api/player-register:', err);
      return res.status(500).json({ error: 'Failed to fetch user' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const {
    action,
    name,
    username,
    currentUsername,
    currentName,
    password,
    currentPassword,
    newPassword,
    deviceToken
  } = req.body || {};

  if (await rejectUnlistedAction(req, action === undefined || action === null || action === '' ? 'register' : action, ACTOR_SPECS, PUBLIC_ACTIONS, res)) return;

  try {
    // ==========================================
    // 0. LOGOUT (إلغاء الجلسة الحالية)
    // ==========================================
    if (action === 'logout') {
      const token = extractBearerToken(req);
      if (token) {
        try {
          await revokeSessionByToken(token, 'logout');
        } catch (e: any) {
          console.error('[player-register] logout revoke failed:', e?.message ?? 'unknown');
        }
      }
      // Same answer whether or not a session existed (nothing to learn from it).
      return res.status(200).json({ success: true });
    }

    // ==========================================
    // 0b. CHECK-SESSION (فحص الجلسة عند فتح التطبيق أو العودة إليه)
    // ==========================================
    // Never enforces anything: a request without an Authorization header (old app) is fine.
    // With a header, the answer is exactly what requirePlayer would give.
    if (action === 'check-session') {
      res.setHeader('Cache-Control', 'no-store');
      if (!req.headers?.authorization) {
        return res.status(200).json({ ok: true, anonymous: true });
      }
      const check = await verifyPlayerSession(req);
      if (check.ok === false) {
        return res.status(sessionFailureStatus(check.code)).json({ code: check.code });
      }
      // The account's names today: a device that still holds the ones from before a rename saves them.
      const { data: me } = await supabaseAdmin
        .from('players')
        .select('id, name, username, uniquePlayerId')
        .eq('id', check.session.playerId)
        .maybeSingle();
      return res.status(200).json({
        ok: true,
        ...(me ? { player: { id: me.id, name: me.name, username: me.username, uniquePlayerId: me.uniquePlayerId } } : {})
      });
    }

    // ==========================================
    // 1. LOGIN MODE (تسجيل الدخول لحساب موجود)
    // ==========================================
    if (action === 'login') {
      const rawIdentifier = String(username || name || '').trim();
      const inputPass = String(password || '').trim();

      if (!rawIdentifier || !inputPass) {
        return res.status(400).json({
          error: 'يرجى إدخال اسم المستخدم وكلمة المرور'
        });
      }

      const player = await findPlayerByIdentifier(rawIdentifier);

      // Repeated wrong logins are locked (api/_lib/loginThrottle.ts). Fail-open: if the
      // login_attempts table is missing or fails, the login goes on as before.
      const attempt = await beginLoginAttempt(supabaseAdmin, {
        area: 'player',
        account: loginAccountKey(player?.id, rawIdentifier),
        ip: clientIp(req.headers as any),
        deviceId: cleanLoginDeviceId(req.body?.loginDeviceId)
      });
      if (attempt.blocked) {
        res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
        return res.status(429).json({
          error: lockedMessage(attempt.retryAfterSeconds),
          retryAfterSeconds: attempt.retryAfterSeconds
        });
      }

      // The same check and the same answer whether the account exists, has no password
      // or the password is wrong, so the answer never tells whether an account exists.
      const check = await verifyPassword(inputPass, player?.password);
      if (!player || check.noPassword) {
        await verifyPassword(inputPass, await dummyPasswordHash());
      }
      if (!player || !check.ok) {
        await recordLoginFailure(supabaseAdmin, attempt);
        return res.status(401).json({ error: LOGIN_FAILED_MESSAGE });
      }

      // Only told to someone who knows the password.
      if (isPlayerBlocked(player)) {
        return res.status(403).json({
          error: 'تم حظر هذا الحساب من تسجيل الدخول من قِبل إدارة التطبيق'
        });
      }

      await recordLoginSuccess(supabaseAdmin, attempt);

      // The known default password: no session until a new one is chosen. The app sends the same
      // login again with newPassword; an app without that form shows the message.
      let passwordReplaced = false;
      if (inputPass === KNOWN_DEFAULT_PASSWORD) {
        const chosen = String(newPassword || '').trim();
        if (!chosen) {
          return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', error: PASSWORD_CHANGE_REQUIRED_MESSAGE });
        }
        if (chosen.length < MIN_NEW_PASSWORD_LENGTH) {
          return res.status(400).json({ error: NEW_PASSWORD_TOO_SHORT_MESSAGE });
        }
        const { error: saveErr } = await supabaseAdmin
          .from('players')
          .update({ password: await hashPassword(chosen), updatedAt: new Date().toISOString() })
          .eq('id', player.id);
        if (saveErr) throw new Error('new password not saved');
        passwordReplaced = true;
        try {
          await revokeAllPlayerSessions(Number(player.id), 'password_changed');
        } catch (e: any) {
          console.error('[player-register] revoke after required password change failed:', e?.message ?? 'unknown');
        }
      }

      const pending = await getPendingDeletion(supabaseAdmin, player);
      let accountRestored = false;
      if (pending) {
        if (pending.expired) {
          if (await deletionWaits(supabaseAdmin, Number(player.id), pending.scheduledDeleteAt)) {
            return res.status(401).json({ error: ACCOUNT_CLOSED_MESSAGE, permanentlyDeleted: true });
          }
          await permanentlyDeletePlayer(supabaseAdmin, player);
          return res.status(401).json({
            error: ACCOUNT_PERMANENTLY_DELETED_MESSAGE,
            permanentlyDeleted: true
          });
        }
        const confirmRestore = req.body?.confirmRestore === true || req.body?.confirmRestore === 'true';
        if (!confirmRestore) {
          return res.status(200).json({
            success: false,
            requiresRestoreConfirmation: true,
            code: 'ACCOUNT_PENDING_DELETION',
            message: ACCOUNT_PENDING_DELETION_MESSAGE,
            deletedAt: pending.deletedAt,
            scheduledDeleteAt: pending.scheduledDeleteAt
          });
        }
        await clearPendingDeletion(supabaseAdmin, Number(player.id));
        accountRestored = true;
      }

      // Progressive upgrade: legacy plaintext password matched -> re-save as bcrypt hash
      if (check.needsUpgrade && !passwordReplaced) await upgradeStoredPassword(player.id, inputPass);

      if (!player.uniquePlayerId) {
        try {
          const uid = await getOrGenerateUniquePlayerId(player.id);
          player.uniquePlayerId = uid;
        } catch (e) {
          console.error('Failed to set uniquePlayerId for player:', e);
        }
      }

      const session = await tryIssueSession(player.id);

      return res.status(200).json({
        success: true,
        ...(accountRestored ? { restored: true, message: 'تم إلغاء حذف حسابك واستعادته بنجاح' } : {}),
        player: toSafePlayer(player),
        ...sessionFields(session)
      });
    }

    // ==========================================
    // 2. CHANGE PASSWORD MODE (تغيير كلمة المرور)
    // ==========================================
    if (action === 'change-password') {
      // playerTokenMode `enforce`: the account is the token's player; these fields must match it.
      const gate = await enforcePlayerActor(req, res, ACTOR_SPECS['change-password']);
      if (!gate) return;

      const targetUser = String(username || name || currentUsername || '').trim();

      if (!gate.enforced && !stripAt(targetUser)) {
        return res.status(400).json({ error: 'اسم المستخدم مطلوب لتغيير كلمة المرور' });
      }

      const curPass = String(currentPassword || '').trim();
      const newPass = String(newPassword || '').trim();

      if (!curPass) {
        return res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية' });
      }
      if (!newPass || newPass.length < MIN_NEW_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `كلمة المرور الجديدة يجب أن تتكون من ${MIN_NEW_PASSWORD_LENGTH} خانات على الأقل` });
      }

      const player = gate.enforced ? gate.actor.row : await findPlayerByIdentifier(targetUser);

      if (!player) {
        return res.status(404).json({ error: 'لم يتم العثور على حساب اللاعب' });
      }

      const check = await verifyPasswordThrottled(req, res, player, curPass);
      if (!check) return;
      if (check.noPassword) {
        return res.status(400).json({ error: NO_PASSWORD_MESSAGE });
      }
      if (!check.ok) {
        return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
      }

      const hashedNew = await hashPassword(newPass);
      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('players')
        .update({ password: hashedNew, updatedAt: new Date().toISOString() })
        .eq('id', player.id)
        .select()
        .single();

      if (updateErr) throw updateErr;

      // Revoke every other session of this player. Keep the caller's own session only if the
      // request carries a valid token for THIS player; otherwise issue a fresh one.
      const current = await authenticatePlayer(req);
      const keepSessionId = current && current.playerId === Number(player.id) ? current.sessionId : undefined;
      try {
        await revokeAllPlayerSessions(Number(player.id), 'password_changed', { exceptSessionId: keepSessionId });
      } catch (e: any) {
        console.error('[player-register] revoke after password change failed:', e?.message ?? 'unknown');
      }
      const freshSession = keepSessionId ? null : await tryIssueSession(player.id);

      return res.status(200).json({
        success: true,
        message: 'تم تغيير كلمة المرور بنجاح',
        player: toSafePlayer(updated),
        ...sessionFields(freshSession)
      });
    }

    // ==========================================
    // 3. UPDATE PROFILE MODE (تغيير الاسم واسم المستخدم)
    // ==========================================
    if (action === 'update-profile') {
      // playerTokenMode `enforce`: the account is the token's player. Only the CURRENT identity
      // fields are checked; username/name here are the new values.
      const gate = await enforcePlayerActor(req, res, ACTOR_SPECS['update-profile']);
      if (!gate) return;

      const targetUser = String(currentUsername || username || currentName || name || '').trim();

      if (!gate.enforced && !stripAt(targetUser)) {
        return res.status(400).json({ error: 'بيانات الحساب الحالي مطلوبة' });
      }

      // Whatever playerTokenMode says, the caller must prove the account is theirs: the
      // current password (checked when sent, under the login's lock) or their own session token.
      // An app from before tokens sends neither and gets PROFILE_AUTH_MESSAGE.
      const curPass = String(currentPassword || password || '').trim();

      const player = gate.enforced ? gate.actor.row : await findPlayerByIdentifier(targetUser);

      if (!player) {
        return res.status(404).json({ error: 'لم يتم العثور على حساب اللاعب' });
      }

      if (curPass) {
        const check = await verifyPasswordThrottled(req, res, player, curPass);
        if (!check) return;
        if (check.noPassword) {
          return res.status(400).json({ error: NO_PASSWORD_MESSAGE });
        }
        if (!check.ok) {
          return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
        }
      } else if (!gate.enforced) {
        if (!extractBearerToken(req)) {
          return res.status(401).json({ code: 'PROFILE_AUTH_REQUIRED', error: PROFILE_AUTH_MESSAGE });
        }
        const session = await verifyPlayerSession(req);
        if (session.ok === false) {
          return res.status(sessionFailureStatus(session.code)).json({
            code: session.code,
            error: session.code === 'SESSION_UNAVAILABLE' ? 'تعذر الاتصال بقاعدة البيانات، حاول بعد قليل' : PROFILE_AUTH_MESSAGE
          });
        }
        if (session.session.playerId !== Number(player.id)) {
          return res.status(403).json({ code: 'FORBIDDEN', error: PROFILE_AUTH_MESSAGE });
        }
      }

      const trimmedName = String(name || '').trim();
      const cleanNewUsername = stripAt(username);
      // The settings screen always sends the username, even to change the display name alone: the
      // player's own one (whatever its case or @) is not a new choice, so it is not refused here.
      const isNewUsername = cleanNewUsername.toLowerCase() !== stripAt(player.username).toLowerCase();

      if (cleanNewUsername && isNewUsername && !isAcceptableNewUsername(cleanNewUsername)) {
        return res.status(400).json({ error: INVALID_CHARS_MESSAGE });
      }

      if (cleanNewUsername && isNewUsername && RESERVED_USERNAMES.includes(cleanNewUsername.toLowerCase())) {
        return res.status(400).json({ error: 'اسم مستخدم غير متاح أو محجوز' });
      }

      const updateData: any = {};

      // 1. Check Display Name
      if (trimmedName && trimmedName !== player.name) {
        if (!isUsableLookupValue(trimmedName)) {
          return res.status(400).json({ error: INVALID_CHARS_MESSAGE });
        }
        const { data: existingName } = await supabaseAdmin
          .from('players')
          .select('id')
          .ilike('name', escapeLikePattern(trimmedName))
          .neq('id', player.id)
          .limit(1)
          .maybeSingle();

        if (existingName) {
          return res.status(400).json({ error: 'هذا الاسم مستخدم بالفعل، يرجى اختيار اسم آخر' });
        }
        updateData.name = trimmedName;
      }

      // 2. Check Username
      if (cleanNewUsername && cleanNewUsername !== player.username) {
        const changedAt = (player as any).usernameChangedAt;
        if (changedAt) {
          const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
          const elapsed = Date.now() - new Date(changedAt).getTime();
          if (elapsed < thirtyDaysMs) {
            const daysRemaining = Math.ceil((thirtyDaysMs - elapsed) / (1000 * 60 * 60 * 24));
            return res.status(400).json({
              error: `لا يمكنك تغيير اسم المستخدم إلا بعد مرور 30 يوماً من آخر تغيير (متبقي ${daysRemaining} يوم).`,
              daysRemaining
            });
          }
        }

        const existingUsernameId = await findUsernameOwnerId(supabaseAdmin, cleanNewUsername, player.id);

        if (existingUsernameId) {
          return res.status(400).json({ error: 'اسم المستخدم هذا مستخدم بالفعل، يرجى اختيار اسم آخر' });
        }

        updateData.username = cleanNewUsername;
        updateData.usernameChangedAt = new Date().toISOString();
      }

      if (Object.keys(updateData).length === 0) {
        return res.status(200).json({
          success: true,
          message: 'لم يتم إجراء أي تغييرات',
          player: toSafePlayer(player)
        });
      }

      updateData.updatedAt = new Date().toISOString();
      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('players')
        .update(updateData)
        .eq('id', player.id)
        .select()
        .single();

      if (updateErr) throw updateErr;

      return res.status(200).json({
        success: true,
        message: 'تم تحديث بيانات الحساب بنجاح',
        player: toSafePlayer(updated)
      });
    }

    // ==========================================
    // 3b. SET AVATAR (صورة البروفايل الجاهزة)
    // ==========================================
    // avatarId: one of api/_lib/avatars.ts, or null to go back to the first letter.
    if (action === 'set-avatar') {
      const gate = await enforcePlayerActor(req, res, ACTOR_SPECS['set-avatar']);
      if (!gate) return;

      const raw = req.body?.avatarId;
      const avatarId = raw === null || raw === undefined || raw === '' ? null : raw;
      if (avatarId !== null && !isValidAvatarId(avatarId)) {
        return res.status(400).json({ error: 'هذه الصورة غير متاحة', code: 'INVALID_AVATAR' });
      }

      let player: any = null;
      if (gate.enforced) {
        player = gate.actor.row;
      } else {
        const targetUser = String(currentUsername || username || name || '').trim();
        if (!stripAt(targetUser)) {
          return res.status(400).json({ error: 'بيانات الحساب الحالي مطلوبة' });
        }
        player = await findPlayerByIdentifier(targetUser);
        if (!player) {
          return res.status(404).json({ error: 'لم يتم العثور على حساب اللاعب' });
        }
        // Even with playerTokenMode not `enforce`: a request that carries a valid player token may only
        // change its own picture.
        if (req.headers?.authorization) {
          const check = await verifyPlayerSession(req);
          if (check.ok && Number(check.session.playerId) !== Number(player.id)) {
            return res.status(403).json({ code: 'FORBIDDEN' });
          }
        }
      }

      const { error: avatarErr } = await supabaseAdmin
        .from('players')
        .update({ avatarId, updatedAt: new Date().toISOString() })
        .eq('id', player.id);

      if (avatarErr) {
        if (isMissingAvatarColumn(avatarErr)) {
          // 09 SQL not run yet: nothing breaks, the picture is simply not kept.
          logMissingAvatarColumn('set-avatar');
          return res.status(200).json({ success: true, saved: false, avatarId });
        }
        throw avatarErr;
      }
      return res.status(200).json({ success: true, saved: true, avatarId });
    }

    // ==========================================
    // 4. DELETE ACCOUNT MODE (حذف الحساب والبيانات)
    // ==========================================
    if (action === 'delete-account') {
      // playerTokenMode `enforce`: the account is the token's player; these fields must match it.
      const gate = await enforcePlayerActor(req, res, ACTOR_SPECS['delete-account']);
      if (!gate) return;

      const rawIdentifier = String(username || name || currentUsername || '').trim();
      const inputPass = String(password || currentPassword || '').trim();

      if (!gate.enforced && !rawIdentifier) {
        return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم أو الاسم' });
      }

      if (!inputPass) {
        return res.status(400).json({ error: 'يرجى إدخال كلمة المرور لتأكيد الحذف' });
      }

      const player = gate.enforced ? gate.actor.row : await findPlayerByIdentifier(rawIdentifier);

      if (!player) {
        return res.status(404).json({ error: 'لم يتم العثور على حساب بهذا الاسم أو اسم المستخدم' });
      }

      const check = await verifyPasswordThrottled(req, res, player, inputPass);
      if (!check) return;
      if (check.noPassword) {
        return res.status(401).json({ error: NO_PASSWORD_MESSAGE });
      }
      if (!check.ok) {
        return res.status(401).json({ error: 'كلمة المرور غير صحيحة' });
      }

      // Revoke all sessions first so the player is logged out cleanly across devices.
      try {
        await revokeAllPlayerSessions(Number(player.id), 'account_deleted');
      } catch (e: any) {
        console.error('[player-register] revoke before account deletion failed:', e?.message ?? 'unknown');
      }

      // Schedule permanent deletion after the 3-day grace window instead of wiping data immediately.
      // Only this device's push token is removed now; restoring via login within 3 days keeps the account intact.
      const scheduled = await schedulePlayerDeletion(supabaseAdmin, Number(player.id), { deviceToken });

      return res.status(200).json({
        success: true,
        scheduled: true,
        graceDays: ACCOUNT_DELETION_GRACE_DAYS,
        deletedAt: scheduled.deletedAt,
        scheduledDeleteAt: scheduled.scheduledDeleteAt,
        message: `تم جدولة حذف حسابك نهائياً بعد 3 أيام. يمكنك التراجع عن هذا القرار بتسجيل الدخول قبل انتهاء المدة. ${DELETION_DELAY_NOTE}`
      });
    }

    // ==========================================
    // 5. REGISTER MODE (إنشاء حساب جديد للاعب)
    // ==========================================
    const trimmedName = String(name || '').trim();
    const cleanUsername = stripAt(username);
    const userPass = String(password || '').trim();

    if (!trimmedName) {
      return res.status(400).json({
        error: 'يرجى إدخال الاسم'
      });
    }

    if (!cleanUsername) {
      return res.status(400).json({
        error: 'يرجى إدخال اسم المستخدم'
      });
    }

    if (!isAcceptableNewUsername(cleanUsername) || !isUsableLookupValue(trimmedName)) {
      return res.status(400).json({
        error: INVALID_CHARS_MESSAGE
      });
    }

    if (RESERVED_USERNAMES.includes(cleanUsername.toLowerCase())) {
      return res.status(400).json({
        error: 'اسم مستخدم غير متاح أو محجوز'
      });
    }

    if (userPass.length < MIN_NEW_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: NEW_PASSWORD_TOO_SHORT_MESSAGE
      });
    }

    // Purge expired scheduled deletions before checking availability so old usernames/names are freed.
    try {
      await purgeExpiredPendingDeletions(supabaseAdmin);
    } catch (purgeErr) {
      console.error('[player-register] purge expired deletions before register failed:', purgeErr);
    }

    // 1. Check if the username is already taken
    const existingPlayerWithUsername = await findUsernameOwnerId(supabaseAdmin, cleanUsername);

    if (existingPlayerWithUsername) {
      return res.status(400).json({
        message: 'USERNAME_TAKEN',
        error: 'اسم المستخدم هذا مستخدم بالفعل، يرجى اختيار اسم مستخدم آخر'
      });
    }

    // 2. Check if the display name is already taken
    const { data: existingPlayerWithName } = await supabaseAdmin
      .from('players')
      .select('id')
      .ilike('name', escapeLikePattern(trimmedName))
      .limit(1)
      .maybeSingle();

    if (existingPlayerWithName) {
      return res.status(400).json({
        message: 'NAME_TAKEN',
        error: 'هذا الاسم مستخدم بالفعل، يرجى اختيار اسم آخر'
      });
    }

    let newUniqueId: string | undefined;
    try {
      newUniqueId = await getOrGenerateUniquePlayerId();
    } catch (e) {
      console.error('Failed to generate uniquePlayerId:', e);
    }

    const hashedPass = await hashPassword(userPass);

    const { data: newPlayer, error: insertError } = await supabaseAdmin
      .from('players')
      .insert({
        name: trimmedName,
        username: cleanUsername,
        password: hashedPass,
        uniquePlayerId: newUniqueId,
        points: 0,
        cups: 0,
        streak: 0,
        completedChallengeIds: [],
        seerahCompleted: false,
        generalCompleted: false,
        quranCompleted: false
      })
      .select()
      .single();

    if (insertError) {
      console.error('Player insert error in Supabase:', insertError);
      throw insertError;
    }

    const session = await tryIssueSession(newPlayer?.id);

    return res.status(200).json({
      success: true,
      player: toSafePlayer(newPlayer),
      ...sessionFields(session)
    });
  } catch (error: any) {
    console.error('Player Auth Database Error:', error);
    return res.status(500).json({
      message: 'Internal server error',
      error: 'حدث خطأ في الخادم'
    });
  }
}
