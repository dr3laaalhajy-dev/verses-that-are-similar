import { saveNotifications } from './saveNotifications.js';
import { signalNotifications } from './notificationSignal.js';
import {
  buildAdminInviteNotificationPayload,
  type AdminGrantNotificationKind,
} from './adminInviteMessage.js';

export interface SendAdminInviteParams {
  playerId: number;
  role: string;
  canManageUsers?: boolean;
  activationCode: string;
  kind?: AdminGrantNotificationKind;
}

/**
 * Best-effort delivery of the admin-grant / reactivation activation code into the
 * player's in-app notifications inbox (`public.notifications` + Realtime channel).
 * Failures are logged without secrets and never break the founder's grant call.
 */
export async function sendAdminInviteNotification(params: SendAdminInviteParams): Promise<void> {
  const { playerId, role, canManageUsers, activationCode, kind = 'grant' } = params;
  if (!Number.isInteger(playerId) || playerId <= 0 || !activationCode) return;

  const payload = buildAdminInviteNotificationPayload({
    role,
    canManageUsers,
    activationCode,
    kind,
  });

  try {
    const receiverId = String(playerId);
    const { data, error } = await saveNotifications([{
      title: payload.title,
      body: payload.body,
      receiver_id: receiverId,
      is_read: false,
      target_url: payload.target_url,
      sender_role: 'FOUNDER',
      sender_name: 'الإدارة',
    }]);
    if (error) {
      console.warn(`[admin] invite notification insert warning (code ${String(error.code || 'err')})`);
      return;
    }
    if (data?.length) await signalNotifications([receiverId]);
  } catch (err: any) {
    console.warn(`[admin] invite notification exception (code ${String(err?.code || 'exception')})`);
  }
}
