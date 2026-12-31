/**
 * What a message on the channel of a room carries (server and app): the game fields of the room.
 * How a private room is entered is between the player and the server (join in api/1v1.ts), so it is not part of a message.
 * A key that is left out changes nothing on the receiving side, in older versions of the app too.
 */
export function roomForMessage<T>(room: T): T {
  if (!room || typeof room !== 'object' || Array.isArray(room) || !('password' in room)) return room;
  const { password: _entry, ...rest } = room as Record<string, unknown>;
  return rest as T;
}

/** The same for a whole payload: the room settings themselves, or a payload with a `room` inside. */
export function roomPayload<T>(payload: T): T {
  const message = roomForMessage(payload) as any;
  return message && typeof message === 'object' && message.room ? { ...message, room: roomForMessage(message.room) } : message;
}
