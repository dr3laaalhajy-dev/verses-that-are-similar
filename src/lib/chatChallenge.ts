/**
 * Calling a friend to a group challenge from the chat. The invitation is an ordinary message in a
 * fixed form: the server needs nothing new, and a friend who is away finds it when they come back.
 * The bubble shows it as a card with a button to join.
 */
import { toast } from '../contexts/AppContext';
import { chatStore, type ChatPlayer } from './chatStore';

const INTRO = 'أدعوك إلى تحدٍّ جماعي في متين';
const FORM = new RegExp(`^${INTRO}\\nرمز الغرفة: ([A-Za-z0-9]{4,12})$`);
/** A room not opened by then: the friend is not invited to another one later by surprise. */
const WAIT_MS = 10 * 60_000;

export const challengeText = (code: string) => `${INTRO}\nرمز الغرفة: ${code}`;
export const readChallenge = (body: string): string | null => FORM.exec(body)?.[1] ?? null;
/** One line, for the list and the quotes. */
export const shortText = (body: string) => (readChallenge(body) ? 'دعوة إلى تحدٍّ جماعي' : body);

let waiting: { player: ChatPlayer; at: number } | null = null;

const inRoom = (app: any) => app.view === 'group_waiting' || app.view === 'group_game';
const invite = (player: ChatPlayer, code: string) => {
  void chatStore.send(player.id, challengeText(code));
  toast.success(`أُرسلت الدعوة إلى ${player.name}`);
};
const leaveChat = (app: any) => {
  app.setIsFriendsModalOpen(false);
  app.handleClosePlayerProfile();
  chatStore.close();
};

/** In a waiting room: calls the friend to it. Else the player makes a room first, and the friend is called when it opens. */
export function startChallenge(app: any, player: ChatPlayer): void {
  if (app.view === 'group_waiting' && app.room?.code) return invite(player, app.room.code);
  if (inRoom(app)) { toast.error('أنهِ التحدي الحالي أولاً'); return; }
  waiting = { player, at: Date.now() };
  toast.success(`أنشئ الغرفة، وتصل الدعوة إلى ${player.name} تلقائياً`);
  app.setView('group_create');
  leaveChat(app);
}

/** Called when the page or the room changes. */
export function sendWaitingInvite(app: any): void {
  if (!waiting || app.view === 'group_create') return;
  const { player, at } = waiting;
  // The room arrives with the page, or a moment after it
  if (app.view === 'group_waiting' && !app.room?.code) return;
  waiting = null;
  if (app.view === 'group_waiting' && Date.now() - at < WAIT_MS) invite(player, app.room.code);
}

export function joinChallenge(app: any, code: string): void {
  if (inRoom(app)) { toast.error('اخرج من غرفتك الحالية أولاً'); return; }
  leaveChat(app);
  void app.handleJoinV1(code, undefined, { byCode: true });
}
