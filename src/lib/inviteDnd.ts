/**
 * "عدم استقبال دعوات من هذا اللاعب لمدة 5 دقائق", kept on the device until it ends.
 *  - 'from': on the invited player's device, who must not reach them. An invite that arrives anyway
 *    is not shown, and the sender is told how long is left.
 *  - 'to': on the sender's device, so the countdown survives leaving the waiting room.
 * The server (api/1v1.ts dnd-cooldown) only keeps it in the memory of one instance, so it can
 * forget it at any time; these copies are what makes the five minutes hold.
 */
export const INVITE_DND_SECONDS = 300;
const KEY = 'matin_invite_dnd';

type Side = 'from' | 'to';
type Id = string | number | null | undefined;

const keyOf = (side: Side, me: Id, other: Id) => [side, me, other].map((v) => String(v ?? '').trim().toLowerCase()).join('|');

function read(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

/** Who sent an invite, the same value for every invite of that player. */
export const inviteSender = (invite: { senderId?: Id; senderTarget?: Id; hostUsername?: Id; hostName?: Id }): Id =>
  invite.senderId || invite.senderTarget || invite.hostUsername || invite.hostName;

/** Seconds left, or 0. Never more than the five minutes (a clock moved back). */
export function dndRemaining(side: Side, me: Id, other: Id, now = Date.now()): number {
  if (!me || !other) return 0;
  const left = Math.ceil((Number(read()[keyOf(side, me, other)]) - now) / 1000);
  return left > 0 ? Math.min(left, INVITE_DND_SECONDS) : 0;
}

export function rememberDnd(side: Side, me: Id, other: Id, seconds = INVITE_DND_SECONDS, now = Date.now()): void {
  if (!me || !other) return;
  const all = Object.fromEntries(Object.entries(read()).filter(([, until]) => Number(until) > now));
  all[keyOf(side, me, other)] = now + seconds * 1000;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage is full or off: the countdown only lasts while the page is open.
  }
}

/**
 * For an invite that just arrived: true when it must not be shown. The sender is answered as if
 * the player had declined now, with the time that is left.
 */
export function refuseInviteDuringDnd(
  invite: { roomId: string; senderId?: Id; senderTarget?: Id; hostUsername?: Id; hostName?: Id },
  me: Id,
  respond: (target: string, event: 'invite_declined', payload: any) => Promise<unknown>
): boolean {
  const left = dndRemaining('from', me, inviteSender(invite));
  if (!left) return false;
  const target = invite.senderTarget || invite.hostUsername || invite.hostName;
  if (target) {
    void respond(String(target), 'invite_declined', {
      roomId: invite.roomId,
      friendId: me,
      senderId: inviteSender(invite),
      doNotDisturb: true,
      cooldownRemaining: left,
      action: 'declined',
    }).catch(() => {});
  }
  return true;
}
