import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCors } from './_lib/cors.js';
import sendHandler from './_lib/sendNotification.js';
import cronWirdHandler from './_lib/cronWird.js';
import cronFridayHandler from './_lib/cronFriday.js';
import cronAdhkarHandler from './_lib/cronAdhkar.js';
import cronOccasionsHandler from './_lib/cronOccasions.js';
import cronStreakHandler from './_lib/cronStreak.js';
import { handleLostStreaksCron } from './_lib/lostStreaks.js';
import {
  getBroadcastReadSetForPlayer,
  markNotificationIdsReadForPlayer,
} from './_lib/notificationReads.js';
import { savePlayerNotificationPrefs } from './_lib/notificationPrefs.js';
import { purgeExpiredPendingDeletions } from './_lib/scheduledDeletion.js';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { authenticateAdminRequest, type CurrentAdmin } from './_lib/adminAuth.js';
import { NOT_ALLOWED, can } from './_lib/adminPermissions.js';
import { fetchAdminActivityLogs, formatActorPhrase, logAdminActivity } from './_lib/adminActivity.js';
import {
  extractSentNotificationIds,
  filterAdminNotificationHistory,
  isNotificationOwnedByAdmin,
} from './_lib/notificationHistoryScope.js';
import {
  bindPlayerDeviceToken,
  unbindPlayerDeviceTokens,
} from './_lib/playerDeviceTokens.js';
import { purgeOldChat } from './_lib/chatSafety.js';
import { purgeOldSupport } from './_lib/support.js';
import { purgeOldGroups } from './_lib/groupSafety.js';
import { purgeChatImages } from './_lib/chatImageCleanup.js';
import { presenceFromOldApp, purgeOldPresence } from './_lib/chatPrivacy.js';
import { purgeExpiredReminders } from './_lib/reminderCleanup.js';
import { isExpiredReminder } from './_lib/dailyReminders.js';
import { purgeTokenWarnings } from './_lib/playerTokenWarnings.js';
import { requirePlayer } from './_lib/playerSession.js';
import { identifierMatchesPlayer, isEmptyClaim } from './_lib/playerAuth.js';
import { adminPlaceRefusal } from './_lib/adminPlaceGuard.js';
import { readAdminRoute } from './_lib/adminPlaces.js';
import { signalNotifications } from './_lib/notificationSignal.js';
const supabase = supabaseAdmin;

// ---------------------------------------------------------------------------
// Who may touch a notification / device token
// ---------------------------------------------------------------------------

/** True when the request carries an admin token that the admins table still accepts. */
async function isAdminRequest(req: VercelRequest): Promise<boolean> {
  return (await authenticateAdminRequest(req)).ok;
}

/** The player of the session token (players row), or null after sending 401. */
async function requireTokenPlayer(req: VercelRequest, res: VercelResponse): Promise<any | null> {
  const session = await requirePlayer(req, res);
  if (!session) return null;
  const { data: player } = await supabase
    .from('players')
    .select('id, name, username, uniquePlayerId')
    .eq('id', session.playerId)
    .maybeSingle();
  if (!player) {
    res.status(401).json({ code: 'SESSION_INVALID' });
    return null;
  }
  return player;
}

/**
 * Loads the notification and checks it belongs to the player (receiver_id or user_id names them).
 * A broadcast (no receiver) belongs to nobody: allowed only when allowBroadcast (mark-read).
 * Sends 404 / 403 and returns false otherwise.
 */
async function checkNotificationOwner(
  id: string,
  player: any,
  res: VercelResponse,
  allowBroadcast: boolean
): Promise<boolean> {
  const { data: row } = await supabase
    .from('notifications')
    .select('id, receiver_id, user_id')
    .eq('id', id)
    .maybeSingle();
  if (!row) {
    res.status(404).json({ error: 'Notification not found' });
    return false;
  }
  const broadcast = isEmptyClaim(row.receiver_id) && isEmptyClaim(row.user_id);
  const owns = identifierMatchesPlayer(row.receiver_id, player) || identifierMatchesPlayer(row.user_id, player);
  if (owns || (broadcast && allowBroadcast)) return true;
  res.status(403).json({ code: 'FORBIDDEN' });
  return false;
}

/**
 * Admin token: FOUNDER can manage any notification; non-FOUNDER admins can only manage
 * notifications they sent. Otherwise the player token is required and the notification
 * must belong to that player. Returns the admin, or true for the player, when allowed (response sent otherwise).
 */
async function guardNotification(req: VercelRequest, res: VercelResponse, id: string, allowBroadcast: boolean): Promise<boolean | CurrentAdmin> {
  const adminAuth = await authenticateAdminRequest(req);
  if (adminAuth.ok) {
    if (adminAuth.admin.role === 'FOUNDER') return adminAuth.admin;
    if (!can(adminAuth.admin, 'notifications', 'send')) {
      res.status(403).json({ error: 'صلاحيات غير كافية', message: NOT_ALLOWED });
      return false;
    }
    const { data: row } = await supabase
      .from('notifications')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (!row) {
      res.status(404).json({ error: 'Notification not found' });
      return false;
    }
    const logs = await fetchAdminActivityLogs(supabase, { limit: 200, actorAdminId: adminAuth.admin.id, action: 'send_notification' });
    const sentIds = extractSentNotificationIds(logs, adminAuth.admin.id);
    if (isNotificationOwnedByAdmin(row, adminAuth.admin, sentIds)) return adminAuth.admin;
    res.status(403).json({
      error: 'صلاحيات غير كافية',
      message: 'يمكنك تعديل أو حذف التنبيهات التي أرسلتها فقط'
    });
    return false;
  }
  const player = await requireTokenPlayer(req, res);
  if (!player) return false;
  return checkNotificationOwner(String(id), player, res, allowBroadcast);
}

/** For an admin only: a player who deletes a notification of theirs is not in the log. The title, never the text: it may hold a code. */
async function logNotificationChange(by: boolean | CurrentAdmin, action: string, did: string, id: string, title: unknown) {
  if (typeof by === 'boolean') return;
  const name = String(title ?? '').trim();
  await logAdminActivity(supabase, {
    actor: by, action, summary: `قام ${formatActorPhrase(by)} ${did}${name ? `: "${name.slice(0, 80)}"` : ''}`, targetType: 'notification', targetId: id, targetName: name || null,
  });
}

/** Tells the bell of whoever these rows were for. */
async function signalReceivers(rows: any): Promise<void> {
  const row = Array.isArray(rows) ? rows[0] : null;
  if (row) await signalNotifications(isEmptyClaim(row.receiver_id) ? null : [row.receiver_id]);
}

const isValidUuid = (val: any): boolean => {
  if (!val || typeof val !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (handleCors(req, res)) return;

  try {
    const action = (req.query.action as string) || (req.body && req.body.action);
    const job = (req.query.job as string) || (action === 'cron' ? (req.query.type as string || req.body?.type) : '');

    // 1. Cron Job Actions consolidated from /api/cron
    if (job === 'wird' || job === 'cron-wird') {
      return await cronWirdHandler(req, res);
    }
    if (job === 'friday' || job === 'cron-friday') {
      return await cronFridayHandler(req, res);
    }
    if (job === 'adhkar' || job === 'cron-adhkar') {
      return await cronAdhkarHandler(req, res);
    }
    if (job === 'occasions' || job === 'cron-occasions') {
      return await cronOccasionsHandler(req, res);
    }
    if (job === 'streak' || job === 'cron-streak') {
      return await cronStreakHandler(req, res);
    }
    if (job === 'streak-lost') {
      return await handleLostStreaksCron(req, res);
    }
    if (job === 'cleanup-deleted' || job === 'cron-cleanup-deleted') {
      if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
      }
      const cronSecret = process.env.CRON_SECRET;
      const authHeader = req.headers['authorization'];
      const querySecret = typeof req.query.secret === 'string' ? req.query.secret : null;
      const secretOk = Boolean(cronSecret && (authHeader === `Bearer ${cronSecret}` || querySecret === cronSecret));
      if (cronSecret && !secretOk && !(await isAdminRequest(req))) {
        return res.status(401).json({ success: false, message: 'غير مصرح: مفتاح CRON_SECRET غير صحيح أو مفقود' });
      }
      // Beside the rest: a failure of one does not stop the others (the purges never throw)
      const oldChat = purgeOldChat(supabaseAdmin);
      const oldSupport = purgeOldSupport(supabaseAdmin);
      const oldReminders = purgeExpiredReminders(supabaseAdmin);
      const oldPresence = purgeOldPresence(supabaseAdmin);
      const deletions = purgeExpiredPendingDeletions(supabaseAdmin);
      // After the accounts: it also puts right a group that a deletion left without a leader
      const oldGroups = deletions.then(() => {}, () => {}).then(() => purgeOldGroups(supabaseAdmin));
      // Last: a file is deleted when its message is gone
      const oldImages = Promise.all([oldChat, oldGroups]).then(() => purgeChatImages(supabaseAdmin));
      try {
        const result = await deletions;
        await purgeTokenWarnings(supabaseAdmin);
        return res.status(200).json({ success: true, ...result, chat: await oldChat, support: await oldSupport, groups: await oldGroups, reminders: await oldReminders, images: await oldImages, presence: await oldPresence });
      } finally {
        await Promise.all([oldChat, oldSupport, oldReminders, oldPresence, oldGroups, oldImages]);
      }
    }

    // 2. Send Notification Action (Delegates to send handler)
    if (action === 'send' || req.query.send !== undefined) {
      return await sendHandler(req, res);
    }

    // 2.5 Mark as Read Actions
    if (action === 'mark-read') {
      const id = (req.query.id as string) || req.body?.id;
      if (!id || id === 'undefined' || id === 'null') {
        return res.status(400).json({ error: 'Missing notification id' });
      }
      const adminAuth = await authenticateAdminRequest(req);
      if (adminAuth.ok) {
        if (adminAuth.admin.role !== 'FOUNDER') {
          if (!(await guardNotification(req, res, id, true))) return;
        }
        try {
          await supabaseAdmin.from('notifications').update({ is_read: true }).eq('id', id);
          return res.status(200).json({ success: true, message: 'Notification marked as read' });
        } catch (err: any) {
          return res.status(500).json({ error: 'Failed to mark as read', details: err?.message });
        }
      }

      const tokenPlayer = await requireTokenPlayer(req, res);
      if (!tokenPlayer) return;
      if (!(await checkNotificationOwner(String(id), tokenPlayer, res, true))) return;

      try {
        await markNotificationIdsReadForPlayer(tokenPlayer, [String(id)], supabase);
        return res.status(200).json({ success: true, message: 'Notification marked as read' });
      } catch (err: any) {
        return res.status(500).json({ error: 'Failed to mark as read', details: err?.message });
      }
    }

    if (action === 'mark-all-read') {
      const tokenPlayer = await requireTokenPlayer(req, res);
      if (!tokenPlayer) return;

      const { ids, userId, receiverId } = req.body || {};
      const targetUserId = userId || receiverId || (req.query.userId as string);
      if (!isEmptyClaim(targetUserId) && !identifierMatchesPlayer(targetUserId, tokenPlayer)) {
        return res.status(403).json({ code: 'FORBIDDEN' });
      }

      try {
        const cleanIds = Array.isArray(ids) ? ids.filter(i => Boolean(i) && i !== 'undefined' && i !== 'null') : [];
        if (cleanIds.length > 0) {
          await markNotificationIdsReadForPlayer(tokenPlayer, cleanIds.map(String), supabase);
        }
        try {
          await supabaseAdmin
            .from('notifications')
            .update({ is_read: true })
            .eq('receiver_id', String(tokenPlayer.id))
            .eq('is_read', false);
        } catch (_) {}
        return res.status(200).json({ success: true, message: 'All notifications marked as read' });
      } catch (err: any) {
        return res.status(500).json({ error: 'Failed to mark all as read', details: err?.message });
      }
    }

    // 2.8 Sync player notification category preferences (Adhkar / Occasions / Overall)
    if (req.method === 'POST' && action === 'sync-preferences') {
      const tokenPlayer = await requireTokenPlayer(req, res);
      if (!tokenPlayer) return;
      const {
        playerId,
        notificationsEnabled,
        adhkarNotifications,
        occasionsNotifications,
        streakNotifications,
        friendNotifications,
        showOnlineStatus,
      } = req.body || {};
      if (!isEmptyClaim(playerId) && !identifierMatchesPlayer(playerId, tokenPlayer)) {
        return res.status(403).json({ code: 'FORBIDDEN' });
      }
      try {
        await savePlayerNotificationPrefs(
          {
            playerId: Number(tokenPlayer.id),
            notificationsEnabled: notificationsEnabled !== false,
            adhkarEnabled: adhkarNotifications !== false,
            occasionsEnabled: occasionsNotifications !== false,
            streakEnabled: streakNotifications !== false,
            friendsEnabled: friendNotifications !== false,
          },
          supabase
        );
        if (typeof showOnlineStatus === 'boolean') {
          await presenceFromOldApp(Number(tokenPlayer.id), showOnlineStatus, supabase);
        }
        return res.status(200).json({ success: true });
      } catch (err: any) {
        return res.status(500).json({ error: 'فشل حفظ تفضيلات التنبيهات', details: err?.message });
      }
    }

    // 3. Register FCM Device Token
    if (req.method === 'POST' && (action === 'register-token' || (!action && req.body?.fcmToken))) {
      const { userId, fcmToken, platform } = req.body || {};
      if (!fcmToken) {
        return res.status(400).json({ error: 'بيانات غير مكتملة', details: 'fcmToken is required' });
      }

      // The token's player registers their own device; a userId naming someone else is refused.
      const tokenPlayer = await requireTokenPlayer(req, res);
      if (!tokenPlayer) return;
      if (!isEmptyClaim(userId) && !identifierMatchesPlayer(userId, tokenPlayer)) {
        return res.status(403).json({ code: 'FORBIDDEN' });
      }

      const cleanToken = String(fcmToken).trim();
      const cleanPlatform = String(platform || 'web').trim();

      try {
        await bindPlayerDeviceToken(
          {
            playerId: tokenPlayer.id,
            token: cleanToken,
            platform: cleanPlatform,
            rawUserId: isEmptyClaim(userId) ? String(tokenPlayer.id) : String(userId).trim(),
          },
          supabase
        );

        return res.status(200).json({ success: true, message: 'Device token registered successfully' });
      } catch (err: any) {
        console.error('[Notifications] Register token error:', err);
        return res.status(500).json({
          error: 'فشل تسجيل رمز الجهاز',
          details: err?.message || 'Unknown registration error'
        });
      }
    }

    // 3.5 Unregister FCM Device Token (when player disables notifications in app)
    if (req.method === 'POST' && action === 'unregister-token') {
      const tokenPlayer = await requireTokenPlayer(req, res);
      if (!tokenPlayer) return;

      const rawToken = req.body?.fcmToken || req.body?.token;
      const cleanToken = typeof rawToken === 'string' ? rawToken.trim() : '';

      try {
        if (cleanToken) {
          await unbindPlayerDeviceTokens([cleanToken], supabase);
        }
        return res.status(200).json({ success: true, message: 'Device token unregistered successfully' });
      } catch (err: any) {
        console.error('[Notifications] Unregister token error:', err);
        return res.status(500).json({
          error: 'فشل إيقاف إشعارات الجهاز',
          details: err?.message || 'Unknown unregistration error'
        });
      }
    }

    // 4. GET: Admin-scoped notification history OR player recent notifications
    if (req.method === 'GET' && action === 'admin-history') {
      const adminAuth = await authenticateAdminRequest(req);
      if (!adminAuth.ok) {
        return res.status(401).json({ error: 'غير مصرح', message: 'رمز الجلسة غير صالح أو منتهي الصلاحية' });
      }
      const currentAdmin = adminAuth.admin;
      if (currentAdmin.role !== 'FOUNDER' && currentAdmin.role !== 'CO_FOUNDER') {
        return res.status(403).json({ error: 'صلاحيات غير كافية', message: 'سجل التنبيهات متاح للمؤسس ومساعد المؤسس فقط' });
      }
      if (!can(currentAdmin, 'notifications', 'send')) {
        return res.status(403).json({ error: 'صلاحيات غير كافية', message: NOT_ALLOWED });
      }
      try {
        const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || '50', 10)));
        const fetchLimit = currentAdmin.role === 'FOUNDER' ? limit : 200;
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(fetchLimit);

        if (error) {
          console.warn('[Notifications] Admin history fetch warning:', error.message);
        }

        let sentIds = new Set<string>();
        if (currentAdmin.role !== 'FOUNDER') {
          const logs = await fetchAdminActivityLogs(supabase, { limit: 200, actorAdminId: currentAdmin.id, action: 'send_notification' });
          sentIds = extractSentNotificationIds(logs, currentAdmin.id);
        }

        const scoped = filterAdminNotificationHistory(data || [], currentAdmin, sentIds, limit);

        let deviceTokensCount: number | null = null;
        try {
          const { count } = await supabase
            .from('device_tokens')
            .select('*', { count: 'exact', head: true });
          if (count !== null) deviceTokensCount = count;
        } catch {
          // Non-blocking count read
        }

        return res.status(200).json({
          success: true,
          scope: currentAdmin.role === 'FOUNDER' ? 'all' : 'own',
          notifications: scoped,
          deviceTokensCount,
        });
      } catch (err: any) {
        console.error('[Notifications] Admin history error:', err);
        return res.status(500).json({
          error: 'فشل جلب سجل التنبيهات',
          details: err?.message || 'Database query error'
        });
      }
    }

    if (req.method === 'GET') {
      try {
        // Whose notifications: the token says, and an id sent by the app can only agree with it.
        const player = await requireTokenPlayer(req, res);
        if (!player) return;
        const claims = [req.query.receiverId, req.query.receiver_id, req.query.userId].flat();
        if (claims.some((claim) => !isEmptyClaim(claim) && !identifierMatchesPlayer(claim, player))) {
          return res.status(403).json({ code: 'FORBIDDEN' });
        }
        res.setHeader('Cache-Control', 'private, no-store');

        const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '20', 10) || 20));
        const includeGlobal = req.query.includeGlobal === '1' || req.query.includeGlobal === 'true';
        const own = Number(player.id);

        const list = supabase
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        const { data, error } = await (includeGlobal
          ? list.or(`receiver_id.eq.${own},receiver_id.is.null`)
          : list.eq('receiver_id', String(own)));

        if (error) {
          console.error(`[Notifications] list failed (code ${String(error.code || 'err')})`);
          return res.status(500).json({ error: 'فشل جلب قائمة الإشعارات' });
        }

        // Reminders and room invitations that have expired (also for an installed app from before this rule)
        let notificationsList: any[] = (Array.isArray(data) ? data : []).filter((n: any) =>
          // A row without a receiver but with an owner is not for everybody
          (!isEmptyClaim(n?.receiver_id) || isEmptyClaim(n?.user_id)) && !isExpiredReminder(n));
        if (notificationsList.length > 0) {
          const broadcastIds = notificationsList
            .filter((n) => isEmptyClaim(n?.receiver_id) && isEmptyClaim(n?.user_id) && n?.id)
            .map((n) => String(n.id));
          if (broadcastIds.length > 0) {
            try {
              const readSet = await getBroadcastReadSetForPlayer(own, broadcastIds, supabase);
              if (readSet.size > 0) {
                notificationsList = notificationsList.map((n) =>
                  readSet.has(String(n.id)) ? { ...n, is_read: true } : n
                );
              }
            } catch {}
          }
        }

        return res.status(200).json({ success: true, notifications: notificationsList });
      } catch (err: any) {
        console.error('[Notifications] Fetch error:', err);
        return res.status(500).json({
          error: 'فشل جلب قائمة الإشعارات',
          details: err?.message || 'Database query error'
        });
      }
    }

    // 5. DELETE: Delete Notification exclusively in Supabase
    if (req.method === 'DELETE' || action === 'delete') {
      const id = (req.query.id as string) || req.body?.id;
      if (!id) {
        return res.status(400).json({ error: 'بيانات غير مكتملة', details: 'Notification ID is required' });
      }
      const by = await guardNotification(req, res, id, false);
      if (!by) return;

      try {
        const { data: gone, error: sbErr } = await supabase.from('notifications').delete().eq('id', id).select('receiver_id, title');
        if (sbErr) throw sbErr;
        await signalReceivers(gone);
        if (gone?.length) await logNotificationChange(by, 'delete_notification', 'بحذف إشعار', id, gone[0].title);

        return res.status(200).json({ success: true, message: 'Notification deleted successfully' });
      } catch (err: any) {
        console.error('[Notifications] Delete error:', err);
        return res.status(500).json({
          error: 'فشل حذف الإشعار',
          details: err?.message || 'Delete operation error'
        });
      }
    }

    // 6. UPDATE: Edit Notification exclusively in Supabase
    if (req.method === 'PUT' || req.method === 'PATCH' || action === 'update') {
      const { id, title, body, target_url, targetUrl } = req.body || {};
      const notificationId = id || (req.query.id as string);
      if (!notificationId) {
        return res.status(400).json({ error: 'بيانات غير مكتملة', details: 'Notification ID is required' });
      }
      if (!title?.trim() || !body?.trim()) {
        return res.status(400).json({ error: 'بيانات غير مكتملة', details: 'Title and body are required' });
      }
      const by = await guardNotification(req, res, notificationId, false);
      if (!by) return;

      const cleanTitle = title.trim();
      const cleanBody = body.trim();
      const cleanTargetUrl = target_url !== undefined ? (target_url ? target_url.trim() : null) : (targetUrl ? targetUrl.trim() : null);
      const nowIso = new Date().toISOString();
      if (cleanTargetUrl && readAdminRoute(cleanTargetUrl)) {
        const { data: sent } = await supabase.from('notifications').select('receiver_id, target_url').eq('id', notificationId).maybeSingle();
        const refusal = sent?.target_url === cleanTargetUrl ? null
          : await adminPlaceRefusal(cleanTargetUrl, sent?.receiver_id ? [String(sent.receiver_id)] : []);
        if (refusal) return res.status(400).json({ error: refusal, code: 'PLACE_NOT_OPEN' });
      }

      try {
        const save = (values: Record<string, unknown>) =>
          supabase.from('notifications').update(values).eq('id', notificationId).select('receiver_id');
        let { data: saved, error: sbErr } = await save({ title: cleanTitle, body: cleanBody, target_url: cleanTargetUrl, updated_at: nowIso });
        // A database without one of those columns: the place is given up last.
        if (sbErr && ['42703', 'PGRST204'].includes(String(sbErr.code))) {
          ({ data: saved, error: sbErr } = await save({ title: cleanTitle, body: cleanBody, target_url: cleanTargetUrl }));
        }
        let routeSaved = true;
        if (sbErr && ['42703', 'PGRST204'].includes(String(sbErr.code))) {
          routeSaved = false;
          ({ data: saved, error: sbErr } = await save({ title: cleanTitle, body: cleanBody }));
        }
        if (sbErr) throw sbErr;
        await signalReceivers(saved);
        if (saved?.length) await logNotificationChange(by, 'update_notification', 'بتعديل إشعار', notificationId, cleanTitle);

        return res.status(200).json({
          success: true,
          message: 'Notification updated successfully',
          ...(cleanTargetUrl ? { routeSaved } : {}),
          notification: {
            id: notificationId,
            title: cleanTitle,
            body: cleanBody,
            target_url: cleanTargetUrl,
            updated_at: nowIso
          }
        });
      } catch (err: any) {
        console.error('[Notifications] Update error:', err);
        return res.status(500).json({
          error: 'فشل تحديث الإشعار',
          details: err?.message || 'Update operation error'
        });
      }
    }

    return res.status(404).json({ error: 'المسار غير موجود', details: 'Endpoint not found' });
  } catch (globalErr: any) {
    console.error('[Notifications API Handler] Uncaught global error:', globalErr);
    return res.status(500).json({
      error: 'حدث خطأ في الخادم أثناء معالجة الإشعارات',
      details: globalErr?.message || 'Internal Server Error'
    });
  }
}
