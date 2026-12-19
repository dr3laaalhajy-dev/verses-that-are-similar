import type { VercelRequest, VercelResponse } from '@vercel/node';
import { broadcastNotification } from './broadcastNotification.js';
import { supabaseAdmin } from './supabaseAdmin.js';
import {
  formatOccasionReminderNotification,
  getOccasionsForReminder,
} from './islamicOccasions.js';

const DEDUPE_WINDOW_MS = 20 * 60 * 60 * 1000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers['authorization'];
  const querySecret = typeof req.query.secret === 'string' ? req.query.secret : null;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
    console.warn('[Cron-Occasions] Unauthorized cron trigger attempt rejected.');
    return res.status(401).json({
      success: false,
      message: 'غير مصرح: مفتاح CRON_SECRET غير صحيح أو مفقود',
    });
  }

  const now = new Date();
  const occasions = getOccasionsForReminder(1, now);

  if (occasions.length === 0) {
    return res.status(200).json({
      success: true,
      message: 'لا توجد مواسم طاعات غداً',
      sentCount: 0,
      occasions: [],
      checkedAt: now.toISOString(),
    });
  }

  const sent: Array<{ occasionId: string; title: string; targetUrl: string; stats: any }> = [];
  const skipped: string[] = [];

  try {
    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();

    for (const occ of occasions) {
      const payload = formatOccasionReminderNotification(occ);

      // Avoid duplicate reminder if cron runs twice on the same evening
      try {
        const { data: existing } = await supabaseAdmin
          .from('notifications')
          .select('id')
          .eq('target_url', payload.targetUrl)
          .gte('created_at', dedupeSince)
          .limit(1);
        if (Array.isArray(existing) && existing.length > 0) {
          skipped.push(occ.id);
          continue;
        }
      } catch {
        // Proceed if target_url or dedupe query is unavailable
      }

      const result = await broadcastNotification({
        title: payload.title,
        body: payload.body,
        targetUrl: payload.targetUrl,
        senderRole: 'SYSTEM_CRON',
        senderName: 'مواسم الطاعات وسنن الأيام',
        preferenceCategory: 'occasions',
        metadata: {
          type: 'OCCASION_REMINDER',
          occasionId: occ.id,
          daysRemaining: occ.daysRemaining,
          route: payload.targetUrl,
          extra: { route: payload.targetUrl, occasionId: occ.id },
          scheduled: true,
          sentAt: now.toISOString(),
        },
      });

      sent.push({
        occasionId: occ.id,
        title: payload.title,
        targetUrl: payload.targetUrl,
        stats: result.stats,
      });
    }

    return res.status(200).json({
      success: true,
      message: `تم إرسال ${sent.length} إشعار لمواسم الطاعات القادمة غداً`,
      sentCount: sent.length,
      skippedCount: skipped.length,
      occasions: sent,
      skipped,
      sentAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error('[Cron-Occasions] Error executing occasions cron:', error);
    return res.status(500).json({
      success: false,
      message: 'حدث خطأ أثناء إرسال تنبيهات مواسم الطاعات',
      error: error?.message,
    });
  }
}
