import { isRoomFinished } from './whoAmI';

/**
 * Screens shown full-screen, without the app's top bar and bottom navigation
 * (src/components/layout/MainLayout.tsx):
 * - a room's group challenge (view 'challenge' with a room), as before;
 * - "من أنا؟" while it is being played (view 'group_game', gameMode WHO_AM_I, room not finished).
 * The results page and the other group_game pages keep the app's bars.
 */
export function isImmersiveRoomView(view: unknown, room: any): boolean {
  if (!room) return false;
  if (view === 'challenge') return true;
  return view === 'group_game' && room.gameMode === 'WHO_AM_I' && !isRoomFinished(room.status);
}
