import { appConfirm } from './appDialog';
import type { View } from '../types/challenges';
import { isRoomFinished } from './roomExitButtons';

/** The screen each screen was opened from: where back goes. A section of the bottom bar goes to the home screen. */
const PARENT: Record<Exclude<View, 'home'>, View> = {
  challenges: 'home',
  scores: 'home',
  library: 'home',
  settings: 'home',
  daily_chest_challenge: 'home',
  list: 'home',

  mushaf: 'library',
  adhkar: 'library',
  hadith: 'library',
  book: 'library',
  encyclopedia: 'library',
  islamic_videos: 'library',

  admin: 'settings',

  city: 'challenges',
  islamic_quiz: 'challenges',
  skills_menu: 'challenges',
  speed_menu: 'challenges',
  skills_results: 'challenges',
  group_menu: 'challenges',
  group_join: 'challenges',
  group_game: 'challenges',
  difficulty: 'challenges',
  speed_challenge: 'challenges',
  skills_count_selection: 'skills_menu',
  challenge: 'skills_count_selection',
  group_create: 'group_join',
  group_waiting: 'group_join',
};

export interface ViewContext {
  /** The daily challenge is started from the home screen. */
  isDaily: boolean;
  /** The group room on screen, if any. */
  room: any;
  /** Today's daily challenge is done: nothing is lost by leaving. */
  isDailyDone?: boolean;
}

export function viewParent(view: View, { isDaily, room }: ViewContext): View {
  if (view === 'home') return 'home';
  if (view === 'challenge') return isDaily ? 'home' : room?.id ? 'challenges' : PARENT.challenge;
  return PARENT[view] ?? 'home';
}

/** How many layers are under the home screen: 0 for home, 1 for a section, 2 for a page inside it... */
export function viewDepth(view: View, ctx: ViewContext): number {
  let depth = 0;
  for (let v = view; v !== 'home' && depth < 8; v = viewParent(v, ctx)) depth += 1;
  return depth;
}

/** A game or a room: back asks first. */
export function asksBeforeLeaving(view: View, { isDaily, isDailyDone, room }: ViewContext): boolean {
  if (view === 'challenge') return !(isDaily && isDailyDone);
  if (view === 'speed_challenge' || view === 'group_waiting') return true;
  return view === 'group_game' && Boolean(room?.id) && !isRoomFinished(room);
}

const LEAVE_TITLE = 'هل أنت متأكد من الخروج؟';
export const LEAVE_ROOM_TEXT = 'تبقى الغرفة مفتوحة، ويمكنك العودة إليها من صفحة التحديات ما لم تنتهِ.';
export const LEAVE_GAME_TEXT = 'ستخرج من التحدي قبل إكماله.';

let isAsking = false;
/** «هل أنت متأكد من الخروج؟»: true when the player chose to leave. */
export async function askToLeave(text: string): Promise<boolean> {
  if (isAsking) return false;
  isAsking = true;
  try {
    return await appConfirm(text, { title: LEAVE_TITLE, confirmLabel: 'خروج', cancelLabel: 'إلغاء' });
  } finally {
    isAsking = false;
  }
}
