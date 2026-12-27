import React from 'react';
import { useApp } from '../../contexts/AppContext';
import { chatOffered, chatStore, unreadTotal, useChat } from '../../lib/chatStore';
import { groupsWaiting, useGroups } from '../../lib/groupStore';
import { MatinChatLogo } from './MatinChatLogo';

/**
 * In the top bar, in the place of the friends button, once the server has said the chat is shown. Not for an account closed for its age: the friends button is there.
 * Asks the server nothing of its own.
 */
export const ChatButton: React.FC = () => {
  const app = useApp();
  const chat = useChat();
  const groups = useGroups();
  if (!chatOffered(chat)) return null;
  // Friend requests are answered in there too, and the invitations to groups
  const waiting = unreadTotal(chat) + (app.pendingFriendRequestsCount || 0) + groupsWaiting(groups);
  return (
    <button
      type="button"
      data-chat-button
      onClick={chatStore.openList}
      title="متين شات"
      aria-label="متين شات"
      className="relative h-9 w-9 sm:w-auto px-0 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-[11px] bg-white hover:bg-[#faf8f2] dark:bg-obsidian-900 dark:hover:bg-obsidian-850 text-[#0a4a5e] dark:text-regalGold-200 border-[0.5px] border-white/15 dark:border-regalGold-500/25 transition-colors text-xs font-bold active:scale-95 cursor-pointer shrink-0"
    >
      <MatinChatLogo className="w-6 h-6" />
      <span className="hidden sm:inline whitespace-nowrap">متين شات</span>
      {waiting > 0 && (
        <span data-chat-unread dir="ltr" className="absolute -top-1 -left-1 flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[10px] font-bold text-white bg-red-600 rounded-full border-[1.5px] border-[#064e3b] dark:border-obsidian-950 tabular-nums">
          {waiting > 9 ? '9+' : waiting}
        </span>
      )}
    </button>
  );
};
