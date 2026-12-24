import React, { useEffect, useRef } from 'react';
import { WifiOff, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { chatStore, liveChannels, useChat } from '../../lib/chatStore';
import { MatinChatLogo } from './MatinChatLogo';
import { ChatList, EmptyChat } from './ChatList';
import { NewChat, NewChatIcon } from './NewChat';
import { FriendRequests, RequestsButton } from './FriendRequests';
import { ChatThread } from './ChatThread';
import { sendWaitingInvite } from '../../lib/chatChallenge';
import { useChatChannels } from './useChatLive';

/** The part of the screen above the keyboard: on iPhone the keyboard covers a fixed window. */
export function useAboveKeyboard(box: React.RefObject<HTMLDivElement | null>, isOpen: boolean) {
  useEffect(() => {
    const screen = window.visualViewport;
    if (!isOpen || !screen) return;
    const fit = () => {
      box.current?.style.setProperty('--chat-height', `${screen.height}px`);
      box.current?.style.setProperty('--chat-top', `${screen.offsetTop}px`);
    };
    fit();
    screen.addEventListener('resize', fit);
    screen.addEventListener('scroll', fit);
    return () => { screen.removeEventListener('resize', fit); screen.removeEventListener('scroll', fit); };
  }, [box, isOpen]);
}

/**
 * Back (browser or Android) closes a player's profile over the chat, the conversation, then the window, and does not leave the page.
 * Only where the page's own history entry names the page shown now: going back to it changes nothing.
 */
function useBackCloses(isOpen: boolean, view: string, closeProfile: (() => void) | null) {
  const viewRef = useRef(view);
  viewRef.current = view;
  const profileRef = useRef(closeProfile);
  profileRef.current = closeProfile;
  useEffect(() => {
    if (!isOpen || window.history.state?.view !== viewRef.current) return;
    const mark = () => window.history.pushState({ ...window.history.state, chat: true }, '', window.location.href);
    mark();
    const onPop = () => {
      if (profileRef.current) { profileRef.current(); mark(); return; }
      const { openFriendId, panel } = chatStore.getState();
      if (panel) { chatStore.openPanel(null); mark(); return; }
      // On a wide screen the list is beside the conversation: one step closes both
      if (openFriendId && !window.matchMedia('(min-width: 768px)').matches) { chatStore.closeThread(); mark(); } else chatStore.close();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.chat) window.history.back();
    };
  }, [isOpen]);
}

/** The chat over the page: on a phone the whole screen, on a wide one the list beside the conversation. */
export const ChatWindow: React.FC = () => {
  const app = useApp();
  const state = useChat();
  const box = useRef<HTMLDivElement>(null);
  const isOpen = state.visible && state.isOpen;
  const thread = state.openFriendId ? state.threads[state.openFriendId] : undefined;

  useEffect(() => { chatStore.start(app.playerId); }, [app.playerId]);
  useEffect(() => sendWaitingInvite(app), [app.view, app.room?.code]);
  useChatChannels(liveChannels(state));
  useAboveKeyboard(box, isOpen);
  useBackCloses(isOpen, app.view, app.selectedProfilePlayer ? app.handleClosePlayerProfile : null);
  // A player's profile lies over the chat: a conversation opened by a notification is not left under it
  useEffect(() => { if (isOpen) app.handleClosePlayerProfile(); }, [isOpen, state.openFriendId]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 md:flex md:items-center md:justify-center md:p-4 bg-[#fdfbf7] dark:bg-obsidian-950 md:bg-black/50 md:dark:bg-black/60 md:backdrop-blur-xs" dir="rtl">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="متين شات"
        className="absolute md:relative inset-x-0 top-[var(--chat-top,0px)] md:top-0 h-[var(--chat-height,100dvh)] md:h-[min(86dvh,760px)] w-full md:max-w-4xl flex flex-col overflow-hidden bg-[#fdfbf7] dark:bg-obsidian-950 text-[#1c1917] dark:text-regalGold-100 md:rounded-[20px] md:shadow-xl md:border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 pt-[env(safe-area-inset-top,0px)] md:pt-0"
      >
        {!state.online && (
          <p role="status" className="shrink-0 px-3 py-2 flex items-center justify-center gap-1.5 bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-[#92400e] dark:text-amber-300">
            <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
            <span>لا يوجد اتصال. تُرسل رسائلك عند عودته.</span>
          </p>
        )}
        <div className="relative flex flex-1 min-h-0">
          <div className={`${thread ? 'hidden md:flex' : 'flex'} relative w-full md:w-[320px] shrink-0 flex-col min-h-0 bg-white dark:bg-obsidian-900 md:border-l-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20`}>
            {state.panel === 'new' ? <NewChat /> : state.panel === 'requests' ? <FriendRequests /> : (
              <>
                <header className="shrink-0 h-[60px] pr-3.5 pl-14 md:pl-3.5 flex items-center gap-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                  <MatinChatLogo />
                  <h2 className="text-lg font-bold whitespace-nowrap text-[#0a4a5e] dark:text-[#7fc4d6]">متين <span className="text-[#118a67] dark:text-[#dcbc68]">شات</span></h2>
                  <RequestsButton count={app.pendingFriendRequestsCount || 0} onClick={() => chatStore.openPanel('requests')} />
                </header>
                {/* Over the list, whose last line has room under it (ChatList.tsx) */}
                <button
                  type="button"
                  onClick={() => chatStore.openPanel('new')}
                  aria-label="محادثة جديدة"
                  title="محادثة جديدة"
                  className="absolute z-10 right-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] w-14 h-14 rounded-2xl bg-[#d1fae5] hover:brightness-95 dark:bg-[#0f3d33] shadow-[0_2px_6px_rgba(0,0,0,0.12),0_8px_20px_-4px_rgba(0,0,0,0.3)] flex items-center justify-center transition active:scale-95 cursor-pointer"
                >
                  <NewChatIcon className="w-8 h-8" />
                </button>
                <ChatList state={state} />
              </>
            )}
          </div>

          <div className={`${thread ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col`}>
            {thread
              ? <ChatThread key={thread.player.id} thread={thread} outgoing={state.outbox[thread.player.id] ?? NONE} onBack={chatStore.closeThread} />
              : <EmptyChat title="اختر محادثة" hint="أو ابدأ واحدة جديدة من قائمة أصدقائك." />}
          </div>

          <button
            type="button"
            onClick={chatStore.close}
            aria-label="إغلاق المحادثات"
            className="absolute left-3 top-3.5 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#1c1917] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

const NONE: never[] = [];
