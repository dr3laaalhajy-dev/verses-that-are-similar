import type { VercelRequest, VercelResponse } from '@vercel/node';
import { broadcastNotification } from './broadcastNotification.js';
import { supabaseAdmin } from './supabaseAdmin.js';
import { effectiveStreak, streakDayOf, streakStatus } from './streakDay.js';
import { hasStreakColumns, selectWithStreakColumns } from './playerStreak.js';

const DEDUPE_WINDOW_MS = 18 * 60 * 60 * 1000;
export const STREAK_REMINDER_TARGET_URL = '/?streak=1';

export function formatStreakReminderCopy(streakDays: number): { title: string; body: string } {
  const days = Math.max(1, Math.floor(streakDays));
  const unit = days === 1 ? 'يوم' : days === 2 ? 'يومان' : days <= 10 ? 'أيام' : 'يوماً';
  return {
    title: 'لا تدع سلسلتك اليومية تنقطع',
    body:
      days === 1
        ? 'لديك سلسلة نشطة ليوم واحد، شارك في تحدي اليوم قبل منتصف الليل لتصل إلى يومين!'
        : `لديك سلسلة مستمرة من ${days} ${unit}، شارك في تحدي اليوم قبل منتصف الليل للحفاظ عليها!`,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers['authorization'];
  const querySecret = typeof req.query.secret === 'string' ? req.query.secret : null;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
    console.warn('[Cron-Streak] Unauthorized cron trigger attempt rejected.');
    return res.status(401).json({
      success: false,
      message: 'غير مصرح: مفتاح CRON_SECRET غير صحيح أو مفقود',
    });
  }

  const now = new Date();
  const today = streakDayOf(now.getTime());

  try {
    const { data, error } = await selectWithStreakColumns(
      'id, name, streak, "isBlocked"',
      (cols) => supabaseAdmin.from('players').select(cols).gt('streak', 0)
    );

    if (error) throw error;
    const players: any[] = Array.isArray(data) ? data : [];

    if (players.length > 0 && !hasStreakColumns(players[0])) {
      return res.status(200).json({
        success: true,
        message: 'عمود lastStreakDay غير متوفر بعد في قاعدة البيانات',
        sentCount: 0,
        skippedCount: 0,
      });
    }

    const atRiskPlayers = players.filter((p) => {
      if (p?.isBlocked) return false;
      return streakStatus(p.streak, p.lastStreakDay, today) === 'at_risk';
    });

    if (atRiskPlayers.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'لا يوجد لاعبون مهددون بانقطاع السلسلة اليوم',
        sentCount: 0,
        skippedCount: 0,
        checkedAt: now.toISOString(),
      });
    }

    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();
    let alreadyNotifiedSet = new Set<string>();
    try {
      const { data: recentNotifs } = await supabaseAdmin
        .from('notifications')
        .select('receiver_id, target_url, created_at')
        .eq('target_url', STREAK_REMINDER_TARGET_URL)
        .gte('created_at', dedupeSince);

      if (Array.isArray(recentNotifs)) {
        for (const n of recentNotifs) {
          if (n?.receiver_id != null) alreadyNotifiedSet.add(String(n.receiver_id));
        }
      }
    } catch {
      alreadyNotifiedSet = new Set<string>();
    }

    let sentCount = 0;
    let skippedCount = 0;

    for (const p of atRiskPlayers) {
      const playerIdStr = String(p.id);
      if (alreadyNotifiedSet.has(playerIdStr)) {
        skippedCount++;
        continue;
      }

      const days = effectiveStreak(p.streak, p.lastStreakDay, today);
      const copy = formatStreakReminderCopy(days);

      await broadcastNotification({
        title: copy.title,
        body: copy.body,
        targetUrl: STREAK_REMINDER_TARGET_URL,
        senderRole: 'SYSTEM_CRON',
        senderName: 'السلسلة اليومية',
        receiverId: playerIdStr,
        preferenceCategory: 'streak',
        metadata: {
          type: 'STREAK_REMINDER',
          streakDays: days,
          streakDay: today,
          route: STREAK_REMINDER_TARGET_URL,
          scheduled: true,
          sentAt: now.toISOString(),
        },
      });
      sentCount++;
    }

    return res.status(200).json({
      success: true,
      message: `تم إرسال ${sentCount} تذكير بالسلسلة اليومية قبل منتصف الليل`,
      sentCount,
      skippedCount,
      streakDay: today,
      sentAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error('[Cron-Streak] Error executing daily streak reminder cron:', error);
    return res.status(500).json({
      success: false,
      message: 'حدث خطأ أثناء إرسال تذكير السلسلة اليومية',
      error: error?.message,
    });
  }
}
