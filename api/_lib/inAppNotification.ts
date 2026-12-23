/** A notification for one player, in the app's bell only: nothing is pushed to the phone. */
import { supabaseAdmin } from './supabaseAdmin.js';

/** true when it was saved. Never throws: the action it tells about is already done. */
export async function notifyInApp(playerId: number, message: { title: string; body: string }, targetUrl: string): Promise<boolean> {
  try {
    const row = { ...message, receiver_id: String(playerId), is_read: false };
    const save = (values: Record<string, unknown>) => supabaseAdmin.from('notifications').insert(values).select().maybeSingle();
    let { data, error } = await save({ ...row, target_url: targetUrl, sender_role: 'FOUNDER', sender_name: 'الإدارة' });
    // A database without those columns: the app finds the page from the title (notificationRouting.ts).
    if (error && ['42703', 'PGRST204'].includes(String(error.code))) ({ data, error } = await save(row));
    if (error || !data) {
      console.warn(`[notifyInApp] not saved (${String(error?.code || 'empty')})`);
      return false;
    }
    try {
      await supabaseAdmin.channel('public:notifications').send({ type: 'broadcast', event: 'NOTIFICATION_UPDATED', payload: data });
    } catch {
      // Shown at the next load of the bell.
    }
    return true;
  } catch {
    return false;
  }
}
