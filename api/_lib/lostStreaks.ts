/**
 * The players whose streak is broken, for the admins who may give it back (adminStreak.ts).
 *   GET /api/admin?action=users&lostStreaks=1             the list in "الإحصائيات"
 *   GET /api/notifications?job=streak-lost (daily cron)   one line in the bell of those admins
 * A broken streak keeps its number in the row until the player's next daily challenge starts again
 * from 1: whoever did that is not found here any more.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { can, withPermissions } from './adminPermissions.js';
import { notifyInApp } from './inAppNotification.js';
import { LOST_STREAKS_TARGET_URL, LOST_STREAKS_TITLE } from './streakGift.js';
import { addDays, daysLabel, normalizeStreakDay, streakDayOf, streakDayStart } from './streakDay.js';

/** Lost longer ago than this: not listed. */
export const LOST_WINDOW_DAYS = 30;
/** Shorter streaks wake no admin. */
export const LOST_NOTICE_FROM = 3;
/** The number as it is kept in the row: what was lost, which the streak helpers show as 0. */
const COLUMNS = 'id, name, username, streak, lastStreakDay, isBlocked';
const LIST_LIMIT = 300;
const GIVEN_LIMIT = 200;

/** Broken streaks whose last day is between the two days; the newest first. */
async function brokenBetween(from: string, to: string, atLeast = 1) {
  const { data, error } = await supabaseAdmin
    .from('players')
    .select(COLUMNS)
    .gte('streak', atLeast)
    .gte('lastStreakDay', from)
    .lte('lastStreakDay', to)
    .order('lastStreakDay', { ascending: false })
    .order('streak', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error('players');
  return (data || []).filter((p: any) => !p.isBlocked);
}

/** Streaks given back, from the activity log; null when it cannot be read. */
async function givenBack() {
  const { data, error } = await supabaseAdmin
    .from('admin_activity_logs')
    .select('target_id, target_name, actor_name, details, created_at')
    .eq('action', 'restore_player_streak')
    .order('created_at', { ascending: false })
    .limit(GIVEN_LIMIT);
  if (error) return null;
  return (data || []).map((r: any) => ({
    id: Number(r.target_id),
    name: String(r.target_name || 'لاعب'),
    days: Number((r.details?.changes || []).find((c: any) => c?.field === 'streak')?.to) || null,
    by: String(r.actor_name || ''),
    at: r.created_at,
  }));
}

export async function handleLostStreaks(res: VercelResponse) {
  const today = streakDayOf();
  try {
    const [players, given] = await Promise.all([brokenBetween(addDays(today, -1 - LOST_WINDOW_DAYS), addDays(today, -2)), givenBack()]);
    return res.status(200).json({
      players: players.map((p: any) => ({
        id: Number(p.id),
        name: String(p.name || 'لاعب'),
        username: String(p.username || ''),
        days: Math.floor(Number(p.streak)),
        /** The day that passed without a challenge. */
        lostOn: addDays(normalizeStreakDay(p.lastStreakDay)!, 1),
        givenAt: given?.find((g) => g.id === Number(p.id))?.at ?? null,
      })),
      given,
    });
  } catch {
    return res.status(500).json({ message: 'تعذر تحميل القائمة' });
  }
}

export function lostStreaksCopy(streaks: number[]): { title: string; body: string } {
  const n = streaks.length;
  const who = n === 1 ? 'لاعب واحد' : n === 2 ? 'لاعبين' : n <= 10 ? `${n} لاعبين` : `${n} لاعباً`;
  const longest = daysLabel(Math.max(...streaks));
  return {
    title: LOST_STREAKS_TITLE,
    body: `انقطعت أمس سلسلة ${who}، ${n === 1 ? 'وكانت' : 'أطولها'} ${longest}. يمكنك إعادتها هدية من لوحة الإدارة: الإحصائيات، ثم اللاعبون.`,
  };
}

/** Once a day, one notification for each admin who may give streaks back; none when nobody lost one. */
export async function handleLostStreaksCron(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers['authorization'] !== `Bearer ${secret}` && req.query.secret !== secret) {
    return res.status(401).json({ message: 'غير مصرح' });
  }
  const today = streakDayOf();
  try {
    const missedYesterday = addDays(today, -2);
    const lost = await brokenBetween(missedYesterday, missedYesterday, LOST_NOTICE_FROM);
    if (!lost.length) return res.status(200).json({ success: true, lost: 0, sentCount: 0 });

    const [{ data: admins, error }, { data: sent, error: sentError }] = await Promise.all([
      withPermissions<{ data: any; error: any }>('player_id, role, canManageUsers', (columns) => supabaseAdmin.from('admins').select(columns).is('revoked_at', null)),
      supabaseAdmin.from('notifications').select('receiver_id').eq('title', LOST_STREAKS_TITLE).gte('created_at', new Date(streakDayStart(today)).toISOString()),
    ]);
    if (error || sentError) throw new Error('admins');
    const told = new Set((sent || []).map((n: any) => String(n.receiver_id)));
    const copy = lostStreaksCopy(lost.map((p: any) => Math.floor(Number(p.streak))));
    let sentCount = 0;
    for (const a of admins || []) {
      const may = can({ ...a, canManageUsers: a.canManageUsers === true }, 'users', 'streak');
      if (!may || !a.player_id || told.has(String(a.player_id))) continue;
      if (await notifyInApp(Number(a.player_id), copy, LOST_STREAKS_TARGET_URL)) sentCount++;
    }
    return res.status(200).json({ success: true, lost: lost.length, sentCount });
  } catch {
    return res.status(500).json({ message: 'تعذر إرسال تنبيه السلاسل المنقطعة' });
  }
}
