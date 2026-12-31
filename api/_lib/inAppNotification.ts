/** A notification for one player, in the app's bell only: nothing is pushed to the phone. */
import { saveNotifications } from './saveNotifications.js';
import { signalNotifications } from './notificationSignal.js';

/** true when it was saved. Never throws: the action it tells about is already done. */
export async function notifyInApp(
  playerId: number,
  message: { title: string; body: string },
  targetUrl: string | null,
  sender: { sender_role: string; sender_name: string } | null = { sender_role: 'FOUNDER', sender_name: 'الإدارة' }
): Promise<boolean> {
  try {
    const row = { ...message, receiver_id: String(playerId), is_read: false };
    // A database without target_url: the app finds the page from the title (notificationRouting.ts).
    const { data, error } = await saveNotifications([{ ...row, ...(targetUrl ? { target_url: targetUrl } : {}), ...sender }]);
    if (error || !data?.length) {
      console.warn(`[notifyInApp] not saved (${String(error?.code || 'empty')})`);
      return false;
    }
    await signalNotifications([playerId]);
    return true;
  } catch {
    return false;
  }
}
