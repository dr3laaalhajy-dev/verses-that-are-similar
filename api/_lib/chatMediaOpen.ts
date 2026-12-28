/**
 * May this player open the file of this message now? One answer for every kind of file, between friends (chatImages.ts,
 * chatVoice.ts). The app names a message; the number of the file comes from inside its encrypted text and is checked against
 * its row (fileOfMessage). In a group: groupImages.ts.
 */
import { supabaseAdmin } from './supabaseAdmin.js';
import { membership, otherPlace, visibleMessage } from './chat.js';
import type { ChatContent } from './chatContent.js';
import { fileOfMessage, type Media } from './chatImageEvidence.js';
import { must } from './support.js';

/** In the chat or from the profile. Their own files stay open to them: else the block would show at once. */
async function isBlockedBy(other: any, me: number): Promise<boolean> {
  if (other.chat_blocked) return true;
  return (await must<any[]>(supabaseAdmin.from('player_blocks').select('blocker_id').eq('blocker_id', Number(other.player_id)).eq('blocked_id', me).limit(1)) || []).length > 0;
}

/** null for every reason: not a member, not there, deleted, of another kind, or blocked by its sender. */
export async function fileToOpen(media: Media, me: number, conversationId: number, seq: number): Promise<{ row: any; content: ChatContent } | null> {
  const mine = await membership(conversationId, me);
  if (!mine) return null;
  const [message, other] = await Promise.all([visibleMessage(me, mine, conversationId, seq), otherPlace(conversationId, me)]);
  if (!message || !other) return null;
  const [file, blocked] = await Promise.all([fileOfMessage(media, me, Number(other.player_id), message), Number(message.sender_id) !== me && isBlockedBy(other, me)]);
  return blocked ? null : file;
}
