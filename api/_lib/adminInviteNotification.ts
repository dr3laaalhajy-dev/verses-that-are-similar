import { supabaseAdmin } from './supabaseAdmin.js';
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
    let savedRow: any = null;

    const { data, error } = await supabaseAdmin
      .from('notifications')
      .insert({
        title: payload.title,
        body: payload.body,
        receiver_id: receiverId,
        is_read: false,
        target_url: payload.target_url,
        sender_role: 'FOUNDER',
        sender_name: 'الإدارة',
      })
      .select()
      .maybeSingle();

    if (error && (error.code === 'PGRST204' || error.code === '42703' || String(error.message || '').includes('column'))) {
      const retry = await supabaseAdmin
        .from('notifications')
        .insert({
          title: payload.title,
          body: payload.body,
          receiver_id: receiverId,
          is_read: false,
        })
        .select()
        .maybeSingle();
      if (retry.error) {
        console.warn(`[admin] invite notification insert warning (code ${String(retry.error.code || 'err')})`);
        return;
      }
      savedRow = retry.data;
    } else if (error) {
      console.warn(`[admin] invite notification insert warning (code ${String(error.code || 'err')})`);
      return;
    } else {
      savedRow = data;
    }

    if (savedRow && typeof (supabaseAdmin as any).channel === 'function') {
      try {
        await (supabaseAdmin as any).channel('public:notifications').send({
          type: 'broadcast',
          event: 'NOTIFICATION_UPDATED',
          payload: savedRow,
        });
      } catch {
        // Realtime broadcast is best-effort
      }
    }
  } catch (err: any) {
    console.warn(`[admin] invite notification exception (code ${String(err?.code || 'exception')})`);
  }
}
