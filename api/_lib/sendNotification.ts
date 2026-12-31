import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCors } from '../_lib/cors.js';
import { broadcastNotification, resolveFullUrl } from '../_lib/broadcastNotification.js';
import { supabaseAdmin } from '../_lib/supabaseAdmin.js';
import { signalNotifications } from './notificationSignal.js';
import { authenticateAdminRequest } from './adminAuth.js';
import { NOT_ALLOWED, can } from './adminPermissions.js';
import { adminPlaceRefusal } from './adminPlaceGuard.js';
import { logAdminActivity, formatActorPhrase } from './adminActivity.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (handleCors(req, res)) return;

  try {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'الطريقة غير مسموحة', details: 'Method Not Allowed' });
    }

    // 1. Authorization: the admin token, then the admin row read now (no fallback to the
    // token's own claims: a missing, revoked or outdated admin is refused).
    const auth = await authenticateAdminRequest(req);
    if (!auth.ok) {
      return res.status(401).json({ error: 'غير مصرح', details: 'رمز الجلسة غير صالح أو منتهي الصلاحية' });
    }
    const currentAdmin = auth.admin;

    // Founder or co-founder, by the role in the admins table
    const isFounder = currentAdmin.role === 'FOUNDER';
    const isCoFounder = currentAdmin.role === 'CO_FOUNDER';

    if (!isFounder && !isCoFounder) {
      return res.status(403).json({
        error: 'صلاحيات غير كافية',
        details: 'إرسال التنبيهات الشاملة مقتصر على المؤسس ومساعد المؤسس فقط.'
      });
    }

    if (!can(currentAdmin, 'notifications', 'send')) {
      return res.status(403).json({ error: 'صلاحيات غير كافية', details: NOT_ALLOWED });
    }

    // 3. Extract and validate notification payload
    const { title, body, target_url, targetUrl, metadata, receiver_id, receiverId, receiver_ids, receiverIds, type } = req.body || {};
    if (!title || !title.trim() || !body || !body.trim()) {
      return res.status(400).json({ error: 'بيانات ناقصة', details: 'يرجى إدخال عنوان الإشعار ونصه بالكامل' });
    }

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    const cleanTargetUrl = (target_url || targetUrl || '').trim() || null;
    
    // Resolve single or multiple receiver IDs
    let targetReceiverIds: string[] = [];
    if (Array.isArray(receiver_ids)) {
      targetReceiverIds = receiver_ids.map(id => String(id).trim()).filter(Boolean);
    } else if (Array.isArray(receiverIds)) {
      targetReceiverIds = receiverIds.map(id => String(id).trim()).filter(Boolean);
    } else {
      const effectiveReceiverId = receiver_id !== undefined ? receiver_id : (receiverId !== undefined ? receiverId : null);
      if (effectiveReceiverId !== null && effectiveReceiverId !== undefined && String(effectiveReceiverId).trim() !== '') {
        targetReceiverIds = [String(effectiveReceiverId).trim()];
      }
    }

    // A section of the dashboard goes only to the admins who have it: checked before anything is saved or sent
    const refusal = await adminPlaceRefusal(cleanTargetUrl, targetReceiverIds)
      // The phone follows metadata.route when there is one
      ?? await adminPlaceRefusal(typeof metadata?.route === 'string' ? metadata.route : null, targetReceiverIds);
    if (refusal) return res.status(400).json({ error: refusal, code: 'PLACE_NOT_OPEN' });

    // If target_url starts with '/' (relative path), resolve it to full URL using base URL
    const fullTargetUrl = resolveFullUrl(cleanTargetUrl);
    const senderRole = isFounder ? 'FOUNDER' : 'CO_FOUNDER';
    const senderName = currentAdmin.name || currentAdmin.username || (isFounder ? 'المؤسس' : 'مساعد المؤسس');

    // 4. Mandatory Supabase persistence using Service Role client (Single Source of Truth)
    let savedNotification: any = null;
    let savedIds: string[] = [];
    try {
      const insertRows = targetReceiverIds.length > 0
        ? targetReceiverIds.map(rId => ({
            title: cleanTitle,
            body: cleanBody,
            receiver_id: rId,
            ...(cleanTargetUrl ? { target_url: cleanTargetUrl } : {}),
            ...(senderRole ? { sender_role: senderRole } : {}),
            ...(senderName ? { sender_name: senderName } : {}),
            sender_admin_id: Number(currentAdmin.id)
          }))
        : [{
            title: cleanTitle,
            body: cleanBody,
            receiver_id: null,
            ...(cleanTargetUrl ? { target_url: cleanTargetUrl } : {}),
            ...(senderRole ? { sender_role: senderRole } : {}),
            ...(senderName ? { sender_name: senderName } : {}),
            sender_admin_id: Number(currentAdmin.id)
          }];

      const { data, error } = await supabaseAdmin.from('notifications').insert(insertRows).select();

      if (error) {
        console.error('Failed to save notification to Supabase:', error);
        // Schema fallback in case optional columns (sender_admin_id, target_url, sender_role, sender_name) are missing
        if (error.code === 'PGRST204' || error.code === '42703' || error.message?.includes('column')) {
          console.warn('[sendNotification] Schema column mismatch on notifications table, retrying...');
          const withMetaRows = targetReceiverIds.length > 0
            ? targetReceiverIds.map(rId => ({
                title: cleanTitle,
                body: cleanBody,
                receiver_id: rId,
                ...(cleanTargetUrl ? { target_url: cleanTargetUrl } : {}),
                ...(senderRole ? { sender_role: senderRole } : {}),
                ...(senderName ? { sender_name: senderName } : {})
              }))
            : [{
                title: cleanTitle,
                body: cleanBody,
                receiver_id: null,
                ...(cleanTargetUrl ? { target_url: cleanTargetUrl } : {}),
                ...(senderRole ? { sender_role: senderRole } : {}),
                ...(senderName ? { sender_name: senderName } : {})
              }];
          const metaRetry = await supabaseAdmin.from('notifications').insert(withMetaRows).select();
          if (!metaRetry.error && Array.isArray(metaRetry.data) && metaRetry.data.length > 0) {
            savedNotification = metaRetry.data[0];
            savedIds = metaRetry.data.map((r: any) => String(r.id)).filter(Boolean);
          } else {
            const retryRows = targetReceiverIds.length > 0
              ? targetReceiverIds.map(rId => ({ title: cleanTitle, body: cleanBody, receiver_id: rId }))
              : [{ title: cleanTitle, body: cleanBody, receiver_id: null }];
            const retry = await supabaseAdmin.from('notifications').insert(retryRows).select();
            if (retry.error) {
              console.error('Failed to save notification to Supabase (core retry):', retry.error);
            } else if (retry.data && retry.data.length > 0) {
              savedNotification = retry.data[0];
              savedIds = retry.data.map((r: any) => String(r.id)).filter(Boolean);
            }
          }
        }
      } else if (data && data.length > 0) {
        savedNotification = data[0];
        savedIds = data.map((r: any) => String(r.id)).filter(Boolean);
      }
    } catch (dbEx: any) {
      console.error('[sendNotification] Exception saving notification in Supabase:', dbEx?.message || dbEx);
    }

    if (savedNotification) await signalNotifications(targetReceiverIds.length > 0 ? targetReceiverIds : null);

    // 5. Broadcast FCM Push Notifications
    const result = await broadcastNotification({
      title: cleanTitle,
      body: cleanBody,
      targetUrl: cleanTargetUrl,
      fullUrl: fullTargetUrl,
      senderRole,
      senderName,
      savedNotification,
      receiverId: targetReceiverIds.length === 1 ? targetReceiverIds[0] : null,
      receiverIds: targetReceiverIds.length > 0 ? targetReceiverIds : null,
      metadata: {
        ...(metadata || {}),
        fullUrl: fullTargetUrl,
        sentByAdminId: currentAdmin.id,
        receiverIds: targetReceiverIds,
        sentAt: new Date().toISOString()
      }
    });

    const successMessage = targetReceiverIds.length > 1
      ? `تم إرسال التنبيه وحفظه بنجاح إلى ${targetReceiverIds.length} مستخدمين`
      : targetReceiverIds.length === 1
        ? `تم إرسال التنبيه وحفظه بنجاح للمستخدم (المعرف: ${targetReceiverIds[0]})`
        : 'تم إرسال التنبيه وحفظه بنجاح لجميع المشتركين';

    await logAdminActivity(supabaseAdmin, {
      actor: currentAdmin,
      action: 'send_notification',
      summary: `قام ${formatActorPhrase(currentAdmin)} بإرسال إشعار ${targetReceiverIds.length > 0 ? `لـ ${targetReceiverIds.length} مستخدم` : 'عام'}: «${cleanTitle}»`,
      targetType: 'notification',
      targetId: savedIds[0] ?? null,
      targetName: cleanTitle,
      details: {
        notificationIds: savedIds,
        receiverIds: targetReceiverIds,
      },
    });

    return res.status(200).json({
      success: true,
      message: successMessage,
      notification: savedNotification || result.savedNotification,
      stats: result.stats
    });
  } catch (error: any) {
    console.error('[sendNotification] Error sending notification:', error);
    return res.status(500).json({
      error: 'حدث خطأ أثناء إرسال التنبيه',
      details: error?.message || 'خطأ داخلي غير معروف في الخادم'
    });
  }
}
