/**
 * Where this device is inside an ASYNC room ("تلقائي فردي"): the question on screen and the seconds
 * left on it. The server keeps the player's next question after every answer it receives; it does not
 * hear about audio questions (their answers are not sent one by one) nor about the question's own
 * clock, so those two are kept here. One room only: a new room replaces the old one.
 */
export interface RoomPosition { roomId: string; index: number; timeLeft: number }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export const ROOM_POSITION_KEY = 'quran_room_position';

function localStore(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function saveRoomPosition(position: RoomPosition, storage: StorageLike | null = localStore()): void {
  try {
    storage?.setItem(ROOM_POSITION_KEY, JSON.stringify(position));
  } catch {}
}

/** The saved position in this room; null for another room or an unreadable value. */
export function readRoomPosition(roomId: unknown, storage: StorageLike | null = localStore()): RoomPosition | null {
  try {
    const p = JSON.parse(storage?.getItem(ROOM_POSITION_KEY) || 'null');
    if (!p || roomId === undefined || roomId === null || p.roomId !== String(roomId)) return null;
    const index = Number(p.index);
    if (!Number.isInteger(index) || index < 0) return null;
    return { roomId: p.roomId, index, timeLeft: Math.max(0, Number(p.timeLeft) || 0) };
  } catch {
    return null;
  }
}
