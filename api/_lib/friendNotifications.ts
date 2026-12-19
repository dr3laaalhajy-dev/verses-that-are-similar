import { broadcastNotification } from './broadcastNotification.js';

export interface FriendNotifyPlayer {
  id: number | string;
  name?: string | null;
  username?: string | null;
}

function playerDisplayName(p: FriendNotifyPlayer, fallback = 'أحد اللاعبين'): string {
  const cleanName = typeof p?.name === 'string' ? p.name.trim() : '';
  if (cleanName) return cleanName;
  const cleanUser = typeof p?.username === 'string' ? p.username.trim().replace(/^@+/, '') : '';
  if (cleanUser) return `@${cleanUser}`;
  return fallback;
}

/**
 * Notifies `target` (in-app + FCM push) when `requester` sends a friend request.
 * Errors are caught and logged so friendship API responses never fail due to push delivery.
 */
export async function notifyFriendRequestReceived(
  requester: FriendNotifyPlayer,
  target: FriendNotifyPlayer,
  broadcastFn: typeof broadcastNotification = broadcastNotification
): Promise<void> {
  if (!requester?.id || !target?.id) return;
  const senderLabel = playerDisplayName(requester);
  try {
    await broadcastFn({
      title: 'طلب صداقة جديد',
      body: `أرسل لك ${senderLabel} طلب صداقة في متين`,
      targetUrl: '/friends?tab=requests',
      senderRole: 'PLAYER',
      senderName: senderLabel,
      receiverId: String(target.id),
      preferenceCategory: 'friends',
      metadata: {
        type: 'FRIEND_REQUEST',
        route: '/friends?tab=requests',
        requesterId: String(requester.id),
        targetId: String(target.id),
      },
    });
  } catch (err: any) {
    console.warn('[FriendNotifications] Failed to notify friend request:', err?.message || err);
  }
}

/**
 * Notifies `requester` (in-app + FCM push) when `accepter` accepts their friend request.
 */
export async function notifyFriendRequestAccepted(
  accepter: FriendNotifyPlayer,
  requester: FriendNotifyPlayer,
  broadcastFn: typeof broadcastNotification = broadcastNotification
): Promise<void> {
  if (!accepter?.id || !requester?.id) return;
  const accepterLabel = playerDisplayName(accepter, 'صديقك');
  try {
    await broadcastFn({
      title: 'تم قبول طلب الصداقة',
      body: `وافق ${accepterLabel} على طلب صداقتك ويمكنكم التنافس الآن`,
      targetUrl: '/friends',
      senderRole: 'PLAYER',
      senderName: accepterLabel,
      receiverId: String(requester.id),
      preferenceCategory: 'friends',
      metadata: {
        type: 'FRIEND_ACCEPTED',
        route: '/friends',
        friendId: String(accepter.id),
        requesterId: String(requester.id),
      },
    });
  } catch (err: any) {
    console.warn('[FriendNotifications] Failed to notify friend acceptance:', err?.message || err);
  }
}
