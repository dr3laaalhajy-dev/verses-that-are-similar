/**
 * Calling a friend to a group challenge from the chat. The invitation is an ordinary message in a
 * fixed form, so a friend who is away finds it when they come back. The room itself is asked first
 * (send-invite of api/1v1.ts, like the waiting page): a refusal there and nothing is written.
 * The bubble shows it as a card with a button to join.
 * The card sent from the waiting room is another one, for friends and groups (roomCards.ts): `joinByCard`.
 */
import { toast } from '../contexts/AppContext';
import { chatStore, type ChatPlayer } from './chatStore';
import { roomCards } from './roomCards';

const INTRO = 'أدعوك إلى تحدٍّ جماعي في متين';
const FORM = new RegExp(`^${INTRO}\\nرمز الغرفة: ([A-Za-z0-9]{4,12})$`);
/** A room not opened by then: the friend is not invited to another one later by surprise. */
const WAIT_MS = 10 * 60_000;

export const challengeText = (code: string) => `${INTRO}\nرمز الغرفة: ${code}`;
export const readChallenge = (body: string): string | null => FORM.exec(body)?.[1] ?? null;
/** One line, for the list and the quotes. */
export const shortText = (body: string) => (readChallenge(body) ? 'دعوة إلى تحدٍّ جماعي' : body);

let waiting: { player: ChatPlayer; at: number } | null = null;

export const inRoom = (app: any) => app.view === 'group_waiting' || app.view === 'group_game';
/** The server checks the token, the block and that this is the host's room, and records who is invited. */
async function invite(app: any, player: ChatPlayer): Promise<void> {
  const { id, code } = app.room;
  let refused: string | null = 'تعذر إرسال الدعوة، تحقق من اتصالك وحاول مرة أخرى';
  try {
    const res = await fetch('/api/1v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'send-invite', senderId: String(app.playerId), receiverId: String(player.id), roomId: id }),
    });
    refused = res.ok ? null : (await res.json().catch(() => null))?.message || 'تعذر إرسال الدعوة';
  } catch { /* no connection */ }
  if (refused) { toast.error(refused); return; }
  void chatStore.send(player.id, challengeText(code));
  toast.success(`أُرسلت الدعوة إلى ${player.name}`);
}
export const leaveChat = (app: any) => {
  app.setIsFriendsModalOpen(false);
  app.handleClosePlayerProfile();
  chatStore.close();
};

/** In a waiting room: calls the friend to it. Else the player makes a room first, and the friend is called when it opens. */
export function startChallenge(app: any, player: ChatPlayer): void {
  if (app.view === 'group_waiting' && app.room?.code) { void invite(app, player); return; }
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
  if (app.view === 'group_waiting' && Date.now() - at < WAIT_MS) void invite(app, player);
}

export function joinChallenge(app: any, code: string): void {
  if (inRoom(app)) { toast.error('اخرج من غرفتك الحالية أولاً'); return; }
  leaveChat(app);
  void app.handleJoinV1(code, undefined, { byCode: true, viaInvite: true });
}

/** A card pressed: the server says which room, then the app enters it as always. getApp: the app may change while the server is asked. */
export async function joinByCard(getApp: () => any, cardId: string): Promise<void> {
  const busy = () => { if (!inRoom(getApp())) return false; toast.error('اخرج من غرفتك الحالية أولاً'); return true; };
  if (busy()) return;
  const pressed = await roomCards.press(cardId);
  if (!pressed) return;
  if ('error' in pressed) { toast.error(pressed.error); return; }
  if (busy()) return;
  const app = getApp();
  leaveChat(app);
  void app.handleJoinV1(pressed.roomId, undefined, { viaInvite: true });
}
