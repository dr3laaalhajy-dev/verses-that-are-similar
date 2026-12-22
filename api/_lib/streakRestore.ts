/**
 * POST /api/player-score { action: 'restore-streak' }: buys back a broken streak (until midnight in Makkah).
 *   - Always with the player's session (requirePlayer): it spends points, so never by name.
 *   - The points and the streak change in one write, only if neither changed since they were read:
 *     two taps, or a point won at the same moment, never cost twice.
 *   - The missed days are bridged, not counted: the streak keeps its number, and today's daily
 *     challenge adds one as usual. After that challenge (without restoring) nothing is left to buy.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { requirePlayer } from './playerSession.js';
import { findPlayerRow, toSafePlayer } from './playerSecurity.js';
import { STREAK_RESTORE_COST, addDays, restorableStreak, streakDayOf } from './streakDay.js';

export const RESTORE_STREAK_ACTION = 'restore-streak';

export async function handleStreakRestore(req: VercelRequest, res: VercelResponse) {
  const session = await requirePlayer(req, res);
  if (!session) return;

  try {
    const player = await findPlayerRow(supabaseAdmin, { id: session.playerId });
    if (!player) return res.status(404).json({ error: 'الحساب غير موجود' });
    if (player.isBlocked) return res.status(403).json({ error: 'تم حظر هذا الحساب من قِبل إدارة التطبيق' });

    const today = streakDayOf();
    if (!restorableStreak(player.streak, player.lastStreakDay, today)) {
      return res.status(409).json({ error: 'لا توجد سلسلة يمكن استعادتها' });
    }
    const points = Number(player.points || 0);
    if (points < STREAK_RESTORE_COST) {
      return res.status(400).json({ error: `تحتاج إلى ${STREAK_RESTORE_COST} نقطة لاستعادة السلسلة` });
    }

    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('players')
      .update({
        points: points - STREAK_RESTORE_COST,
        lastStreakDay: addDays(today, -1),
        updatedAt: now,
        ...('scoreUpdatedAt' in player ? { scoreUpdatedAt: now } : {}),
      })
      .eq('id', player.id)
      .eq('points', player.points)
      .eq('lastStreakDay', player.lastStreakDay)
      .select()
      .maybeSingle();
    if (error) throw new Error('update');
    if (!data) return res.status(409).json({ error: 'تغيّر رصيدك للتو، حاول مرة أخرى' });
    return res.status(200).json(toSafePlayer(data));
  } catch {
    console.error('[streakRestore] failed');
    return res.status(500).json({ error: 'تعذرت استعادة السلسلة، حاول مرة أخرى' });
  }
}
