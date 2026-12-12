/**
 * The top bar's "انسحاب" / "إلغاء الغرفة" buttons (MainLayout.tsx). They make sense only while
 * the room is waiting or being played: once it is finished (FINISHED / completed) the results
 * screen keeps only "العودة للرئيسية", "العب مرة أخرى" and the guide.
 * "أنهيت التحدي" while others still play: the room is not finished yet, so they stay.
 * The waiting room hides them too: it has its own buttons (إلغاء الغرفة next to "ابدأ التحدي الآن",
 * الانسحاب for the other players).
 * The handlers themselves are unchanged (used before the room ends).
 */
export function isRoomFinished(room: any): boolean {
  const status = room?.status;
  return status === 'FINISHED' || status === 'completed';
}

export function showRoomExitButtons(room: any, view: string | null | undefined): boolean {
  if (!room) return false;
  if (view !== 'group_game') return false;
  return !isRoomFinished(room);
}
