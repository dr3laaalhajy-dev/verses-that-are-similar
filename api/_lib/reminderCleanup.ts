/** The daily deletion of the reminders and room invitations that have expired (dailyReminders.ts), part of cleanup-deleted. */
import { fetchAdminActivityLogs } from './adminActivity.js';
import { isNotThereYet } from './chatSwitches.js';
import { REMINDER_TITLE_FILTER, isExpiredReminder } from './dailyReminders.js';
import { streakDayOf, streakDayStart } from './streakDay.js';

const BATCH = 200;
const TIME_MS = 5000;

const codeOf = (error: any): string => String(error?.code || 'unknown');

/** Of these notifications, the ones an admin sent by hand: the log knows them when the row does not say. */
async function sentByAdmins(db: any, ids: string[]): Promise<Set<string>> {
  const { data, error } = await db.from('admin_activity_logs').select('target_id').eq('action', 'send_notification').in('target_id', ids);
  if (!error) return new Set((data || []).map((r: any) => String(r.target_id)));
  if (!isNotThereYet(codeOf(error))) throw error;
  const logs = await fetchAdminActivityLogs(db);
  return new Set(logs.filter((l) => l.action === 'send_notification' && l.targetId).map((l) => String(l.targetId)));
}

/** Never throws: a failure is told in the result, and what is left waits for tomorrow (the bell hides it). */
export async function purgeExpiredReminders(db: any, now = Date.now()): Promise<{ deleted: number; failed: boolean }> {
  let deleted = 0;
  try {
    // Nothing expires on the day it was sent; of the days before, isExpiredReminder decides
    const today = new Date(streakDayStart(streakDayOf(now))).toISOString();
    const until = Date.now() + TIME_MS;
    // Rows that stay are passed over by the next batch
    let kept = 0;
    for (;;) {
      const { data, error } = await db.from('notifications').select('*')
        .or(REMINDER_TITLE_FILTER).lt('created_at', today)
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(kept, kept + BATCH - 1);
      if (error) throw error;
      const rows: any[] = data || [];
      let ids = rows.filter((r) => isExpiredReminder(r, now)).map((r) => String(r.id));
      if (ids.length) {
        const byAdmins = await sentByAdmins(db, ids);
        ids = ids.filter((id) => !byAdmins.has(id));
      }
      if (ids.length) {
        const { error: failed } = await db.from('notifications').delete().in('id', ids).lt('created_at', today);
        if (failed) throw failed;
      }
      deleted += ids.length;
      kept += rows.length - ids.length;
      if (rows.length < BATCH || Date.now() >= until) return { deleted, failed: false };
    }
  } catch (e: any) {
    console.error(`[reminders] not cleaned (code ${codeOf(e).slice(0, 16)})`);
    return { deleted, failed: true };
  }
}
