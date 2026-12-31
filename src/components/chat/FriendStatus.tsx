import React from 'react';
import { lastSeenText, useFriendPresence, useFriendsPresence } from '../../lib/presenceStore';

/**
 * The one line under the friend's name in a private conversation: typing, then online, then the last seen.
 * Nothing to show: it is empty, and never says why. The states are the server's (SQL 60): with its switch off only "typing" is here, as before.
 * shown: false when the player hides their own state, or cannot write to this friend.
 */
export function FriendStatus({ friendId, typing, shown }: { friendId: number; typing: boolean; shown: boolean }) {
  useFriendsPresence(shown);
  const known = useFriendPresence(friendId);
  const state = shown ? known : null;
  const seen = !typing && typeof state === 'number';
  return (
    <span role="status" className={`block text-[11px] leading-tight truncate ${seen ? 'text-[#78716c] dark:text-regalGold-300/75' : 'text-[#065f46] dark:text-holyEmerald-400'}`}>
      {typing ? 'يكتب الآن' : state === 'online' ? (
        <>
          <svg viewBox="0 0 8 8" className="inline-block w-2 h-2 ml-1 text-emerald-500" aria-hidden="true"><circle cx="4" cy="4" r="4" fill="currentColor" /></svg>
          متصل الآن
        </>
      ) : typeof state === 'number' ? lastSeenText(state) : ''}
    </span>
  );
}
