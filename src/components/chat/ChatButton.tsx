import React, { useEffect, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { chatStore, unreadTotal, useChat } from '../../lib/chatStore';
import { FLOATING_CARD } from '../StreakBadge';
import { REFRESH_PAGES } from '../../lib/pullToRefresh';
import { MatinChatLogo } from './MatinChatLogo';

/** The five main pages, once the server has said the chat is shown. */
export const showsChatButton = (view: string, chatVisible: boolean) => chatVisible && REFRESH_PAGES.has(view);

/** At the end of a main page: its last line can be scrolled above the button. */
export function ChatButtonRoom({ view }: { view: string }) {
  if (!showsChatButton(view, useChat().visible)) return null;
  return <div data-chat-button-room aria-hidden="true" className="h-[calc(64px+env(safe-area-inset-bottom,0px))]" />;
}

/** Fields that bring the keyboard up. */
const TYPING = 'textarea, [contenteditable="true"], input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=file], [type=color])';

/** A phone's keyboard is up: a field is being written in. */
function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const check = () => setUp(window.matchMedia('(pointer: coarse)').matches && Boolean(document.activeElement?.matches(TYPING)));
    // Between two fields nothing has the focus for a moment
    const later = () => { setTimeout(check, 0); };
    check();
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', later);
    return () => { document.removeEventListener('focusin', check); document.removeEventListener('focusout', later); };
  }, []);
  return up;
}

/**
 * The same card as StreakBadge.tsx. Over it by 8px, or in its place where it is not shown:
 * the streak button is 64px high on phones and 53px on wider screens.
 */
export function ChatButtonCard({ unread, overStreak, onClick }: { unread: number; overStreak: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-refresh-hides
      data-chat-button
      onClick={onClick}
      aria-label="متين شات"
      className={`fixed [--gap:8px] sm:[--gap:12px] lg:[--gap:20px] ${overStreak ? '[--under:72px] sm:[--under:61px]' : '[--under:0px]'} right-[var(--gap)] bottom-[calc(57px+max(6px,env(safe-area-inset-bottom,0px))+var(--gap)+var(--under))] ${FLOATING_CARD}`}
    >
      <span className="h-[33px] sm:w-[33px] flex items-center justify-center shrink-0">
        <MatinChatLogo className="w-[33px] h-[33px]" />
      </span>
      <b className="text-[13px] leading-none font-bold whitespace-nowrap text-[#1c1917] dark:text-regalGold-100">متين شات</b>
      {unread > 0 && (
        <span data-chat-unread dir="ltr" className="absolute -top-1.5 -left-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-red-600 text-white text-[11px] leading-none font-bold tabular-nums flex items-center justify-center ring-2 ring-white dark:ring-obsidian-900">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </button>
  );
}

/** The friends window on its "المحادثات" tab: closing the chat leaves that window. */
export function openChats(app: { setIsFriendsModalOpen: (open: boolean) => void }) {
  app.setIsFriendsModalOpen(true);
  chatStore.openList();
}

/** Asks the server nothing of its own. Hidden under an open window by index.css (data-page-locked). */
export function ChatButton() {
  const app = useApp();
  const chat = useChat();
  const keyboardUp = useKeyboardUp();
  if (!showsChatButton(app.view, chat.visible) || keyboardUp) return null;
  return (
    <ChatButtonCard
      unread={unreadTotal(chat)}
      overStreak={app.view === 'home' && Boolean(app.streakInfo)}
      onClick={() => openChats(app)}
    />
  );
}
