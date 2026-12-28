/**
 * A conversation opens at its first new message (docs/chat-open-at-unread.md): private chats and groups alike.
 *
 * The messages of a conversation are kept in one piece, without a gap: polling, reading and "older messages" all count on it. So
 * from the newest page the app goes back to the last message that was read, in one request more, and only when the page starts
 * after it. The server already answers that (before, until). When a message counts as read is not decided here.
 */
interface Seen { seq: number; mine?: boolean; kind?: string }
interface Page<T> { ok: boolean; body: any & { messages: T[] } }

/** Already read, above the first new one: where the player stopped. */
const CONTEXT = 10;

/** The first message this player did not read, or 0. */
export const firstNew = (messages: Seen[], readSeq: number): number => messages.find((m) => m.kind !== 'system' && !m.mine && m.seq > readSeq)?.seq ?? 0;

/**
 * The newest page with what is between it and the last message read. loaded: what is on the device already. ask: the messages from
 * `before` back to `until`; the server gives 1000 at most, and the rest comes as the player goes up. If it fails: the page as it is.
 */
export async function backToRead<A extends Page<Seen>>(answer: A, loaded: Seen[], ask: (before: number, until: number) => Promise<Page<Seen>>): Promise<A> {
  if (!answer.ok) return answer;
  const { messages, hasMore, myReadSeq } = answer.body;
  const first = messages[0]?.seq ?? 0;
  // Only my own messages after it: nothing new, and what is read by me is not told of them
  if (!hasMore || first <= myReadSeq + 1 || !firstNew(messages, myReadSeq)) return answer;
  if (loaded.length && loaded[0].seq <= myReadSeq + 1 && loaded.at(-1)!.seq >= first - 1) return answer;
  const older = await ask(first, Math.max(1, myReadSeq + 1 - CONTEXT));
  if (!older.ok) return answer;
  return {
    ...answer,
    body: {
      ...answer.body, messages: [...older.body.messages, ...messages], hasMore: older.body.hasMore,
      ...(answer.body.players ? { players: { ...older.body.players, ...answer.body.players } } : {}),
      ...(older.body.polls ? { polls: [...(answer.body.polls ?? []), ...older.body.polls] } : {}),
    },
  };
}

/** Under the top of the screen: the end of what was read stays in view. */
const ABOVE = 64;
type Box = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'> & { querySelector: (q: string) => Pick<HTMLElement, 'offsetTop'> | null };

/** Puts the line "new messages" at the top. False: what is new fits with the end of the conversation, which then stays in view. */
export function placeAtNew(el: Box, nearEnd: number): boolean {
  const line = el.querySelector('[data-chat-new]');
  if (!line) return false;
  const top = Math.max(0, line.offsetTop - ABOVE);
  if (el.scrollHeight - top - el.clientHeight < nearEnd) return false;
  el.scrollTop = top;
  return true;
}
