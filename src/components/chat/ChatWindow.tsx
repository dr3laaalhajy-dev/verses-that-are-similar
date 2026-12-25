import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Settings, WifiOff, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { chatStore, liveChannels, useChat, panelBefore } from '../../lib/chatStore';
import { groupChannels, groupStore, useGroups } from '../../lib/groupStore';
import { MatinChatLogo } from './MatinChatLogo';
import { EmptyChat } from './ChatList';
import { Chats } from './ChatFind';
import { AddFriend } from './AddFriend';
import { NewChat, NewChatButton } from './NewChat';
import { FriendRequests, RequestsButton } from './FriendRequests';
import { ChatThread } from './ChatThread';
import { GroupThread } from './GroupThread';
import { NewGroup } from './NewGroup';
import { JoinByLink } from './GroupLinks';
import { ChatSettings } from './ChatSettings';
import { BlockedInChat, PastGroups } from './GroupReports';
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
      if (panel) { chatStore.openPanel(panelBefore(panel)); mark(); return; }
      // On a wide screen the list is beside the conversation: one step closes both
      if ((openFriendId || groupStore.getState().openId) && !window.matchMedia('(min-width: 768px)').matches) { chatStore.closeThread(); groupStore.close(); mark(); } else chatStore.close();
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
  const groups = useGroups();
  const groupThread = !thread && groups.openId ? groups.threads[groups.openId] : undefined;
  const hasThread = Boolean(thread || groupThread);

  // Before the first paint: the top bar never shows the friends button first
  useLayoutEffect(() => { groupStore.start(app.playerId); chatStore.start(app.playerId); }, [app.playerId]);
  useEffect(() => sendWaitingInvite(app), [app.view, app.room?.code]);
  useChatChannels([...liveChannels(state), ...groupChannels(groups)]);
  useAboveKeyboard(box, isOpen);
  useBackCloses(isOpen, app.view, app.selectedProfilePlayer ? app.handleClosePlayerProfile : null);
  // A player's profile lies over the chat: a conversation opened by a notification is not left under it
  useEffect(() => { if (isOpen) app.handleClosePlayerProfile(); }, [isOpen, state.openFriendId, groups.openId]);

  // Blocked or unblocked, here or on a profile: the messages of the groups are read again
  const blocked = (app.blockedPlayers || []).map((p: { id: number }) => p.id).sort((a: number, b: number) => a - b).join();
  const blockedBefore = useRef(blocked);
  useEffect(() => {
    if (blockedBefore.current === blocked) return;
    blockedBefore.current = blocked;
    groupStore.blocksChanged();
  }, [blocked]);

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
          <div className={`${hasThread ? 'hidden md:flex' : 'flex'} relative w-full md:w-[320px] shrink-0 flex-col min-h-0 bg-white dark:bg-obsidian-900 md:border-l-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20`}>
            {state.panel === 'new' ? <NewChat /> : state.panel === 'add' ? <AddFriend /> : state.panel === 'requests' ? <FriendRequests />
              : groups.on && state.panel === 'new-group' ? <NewGroup /> : groups.on && state.panel === 'settings' ? <ChatSettings />
              : groups.on && state.panel === 'blocked' ? <BlockedInChat /> : groups.on && state.panel === 'group-past' ? <PastGroups />
              : groups.links && state.panel === 'group-join' ? <JoinByLink /> : (
              <>
                <header className="shrink-0 h-[60px] pr-3.5 pl-14 md:pl-3.5 flex items-center gap-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                  <MatinChatLogo />
                  <h2 className="text-lg font-bold whitespace-nowrap text-[#0a4a5e] dark:text-[#7fc4d6]">متين <span className="text-[#118a67] dark:text-[#dcbc68]">شات</span></h2>
                  <RequestsButton count={(app.pendingFriendRequestsCount || 0) + (groups.on ? groups.inviteCount : 0)} label={groups.on ? 'الطلبات' : undefined} onClick={() => chatStore.openPanel('requests')} />
                  {groups.on && (
                    <button type="button" onClick={() => chatStore.openPanel('settings')} aria-label="إعدادات الشات" title="إعدادات الشات" className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-[#57534e] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
                      <Settings className="w-5 h-5" aria-hidden="true" />
                    </button>
                  )}
                </header>
                {/* Over the list, whose last line has room under it (ChatList.tsx) */}
                <NewChatButton />
                <Chats state={state} />
              </>
            )}
          </div>

          <div className={`${hasThread ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col`}>
            {thread
              ? <ChatThread key={thread.player.id} thread={thread} outgoing={state.outbox[thread.player.id] ?? NONE} onBack={chatStore.closeThread} />
              : groupThread ? <GroupThread key={`g${groupThread.groupId}`} thread={groupThread} outgoing={groups.outbox[groupThread.groupId] ?? NONE} onBack={groupStore.close} />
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
