/**
 * The streak of one player in "إدارة المستخدمين" (api/admin.ts, action 'users': the caller has
 * already passed adminAuth and the permission that edits points and cups).
 *   GET  ?streakOf=<player id>                            what the edit window shows
 *   POST { subAction: 'restore-streak', id, streak }      a gift from the admin
 * The gift costs no points and has no time limit, unlike the player's own restore (streakRestore.ts).
 * The player is told in the app's notifications (streakGift.ts).
 * The number is the admin's choice, above the current streak and never above the best one.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { badgeStreak, isMissingStreakColumn } from './playerStreak.js';
import { notifyInApp } from './inAppNotification.js';
import { STREAK_GIFT_TARGET_URL, streakGiftCopy } from './streakGift.js';
import { addDays, effectiveStreak, normalizeStreakDay, streakDayOf } from './streakDay.js';

const COLUMNS = 'id, name, username, streak, lastStreakDay, bestStreak';

/** What an admin sees of a player's streak, and the number suggested to restore. */
export function adminStreakView(row: any, today: string = streakDayOf()) {
  const streak = effectiveStreak(row.streak, row.lastStreakDay, today);
  const bestStreak = badgeStreak(row);
  const lastStreakDay = normalizeStreakDay(row.lastStreakDay);
  // A broken streak keeps its number in the row until the next daily challenge starts again from 1.
  const kept = streak === 0 ? Math.floor(Number(row.streak)) || 0 : 0;
  return {
    streak,
    bestStreak,
    lastStreakDay,
    doneToday: lastStreakDay !== null && lastStreakDay >= today,
    canRestore: streak < bestStreak,
    suggested: kept > 0 ? kept : bestStreak,
  };
}

async function readPlayer(id: unknown) {
  return supabaseAdmin.from('players').select(COLUMNS).eq('id', Number(id)).maybeSingle();
}

export async function handleAdminStreakView(req: VercelRequest, res: VercelResponse) {
  const { data, error } = await readPlayer(req.query.streakOf);
  if (error) {
    return res.status(500).json({ message: isMissingStreakColumn(error) ? 'بيانات الستريك غير متاحة' : 'تعذر تحميل الستريك' });
  }
  if (!data) return res.status(404).json({ message: 'المستخدم غير موجود' });
  return res.status(200).json(adminStreakView(data));
}

export async function handleAdminStreakRestore(req: VercelRequest, res: VercelResponse, currentAdmin: any) {
  const { data: player, error } = await readPlayer(req.body?.id);
  if (error) return res.status(500).json({ message: 'تعذرت استعادة الستريك' });
  if (!player) return res.status(404).json({ message: 'المستخدم غير موجود' });

  const row: any = player;
  const today = streakDayOf();
  const before = adminStreakView(row, today);
  if (!before.canRestore) return res.status(409).json({ message: 'لا يوجد ستريك يمكن استعادته' });
  const wanted = req.body?.streak;
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > before.bestStreak) {
    return res.status(400).json({ message: `اختر رقماً من ${before.streak + 1} إلى ${before.bestStreak}` });
  }
  // Also the second of two presses: the streak is already the wanted number.
  if (wanted <= before.streak) return res.status(409).json({ message: `الستريك الحالي ${before.streak}، ولا يوجد ما يُستعاد` });

  // Done today: today stays counted. Not yet: as if done yesterday, so today's challenge adds one.
  const lastStreakDay = before.doneToday ? today : addDays(today, -1);
  // Written only if the streak is still the one read above (two presses, or a challenge done meanwhile).
  let update = supabaseAdmin
    .from('players')
    .update({ streak: wanted, lastStreakDay, bestStreak: before.bestStreak })
    .eq('id', row.id)
    .eq('streak', row.streak);
  update = row.lastStreakDay == null ? update.is('lastStreakDay', null) : update.eq('lastStreakDay', row.lastStreakDay);
  const { data: saved, error: saveError } = await update.select(COLUMNS).maybeSingle();
  if (saveError) return res.status(500).json({ message: 'تعذرت استعادة الستريك' });
  if (!saved) return res.status(409).json({ message: 'تغيّر ستريك اللاعب للتو، حاول مرة أخرى' });

  const label = row.name || `@${row.username}`;
  await logAdminActivity(supabaseAdmin, {
    actor: currentAdmin,
    action: 'restore_player_streak',
    summary: `قام ${formatActorPhrase(currentAdmin)} باستعادة ستريك اللاعب ${label} من ${before.streak} إلى ${wanted}`,
    targetType: 'player',
    targetId: row.id,
    targetName: label,
    details: {
      changes: [
        { field: 'streak', label: 'الستريك', from: String(before.streak), to: String(wanted) },
        { field: 'lastStreakDay', label: 'آخر يوم حل', from: before.lastStreakDay ?? 'لا يوجد', to: lastStreakDay },
      ],
      username: row.username,
    },
  });
  const told = await notifyInApp(row.id, streakGiftCopy(wanted), STREAK_GIFT_TARGET_URL);
  return res.status(200).json({ success: true, message: `أصبح ستريك ${label} ${wanted}${told ? '، ووصله تنبيه بالهدية' : ''}`, streak: adminStreakView(saved, today) });
}
