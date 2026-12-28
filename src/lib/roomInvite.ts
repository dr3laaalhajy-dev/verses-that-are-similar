import type { RoomInvitePayload } from '../services/friendsRealtimeService';

/** What inviting a friend sends. The server has recorded the invite (send-invite), and lets the friend in by it. */
export type SentRoomInvite = Omit<RoomInvitePayload, 'password'>;

export function roomInvitePayload(
  room: any,
  host: { id?: number; name?: string | null; username?: string | null; target?: string },
  friend: { id?: string | number },
): SentRoomInvite {
  return {
    roomId: room.id,
    roomCode: room.code,
    roomName: room.name || 'غرفة التحدي',
    hostName: host.name || 'صديقك',
    hostUsername: host.username || undefined,
    senderTarget: host.target,
    senderId: host.id,
    isPrivate: room.isPrivate,
    isInvite: true,
    invitedUserId: friend.id,
    gameMode: room.gameMode,
    timestamp: Date.now(),
  };
}
