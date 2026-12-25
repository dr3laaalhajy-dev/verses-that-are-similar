import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Copy, Loader2, Search, X } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { chatStore } from '../../lib/chatStore';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { withoutBlocked } from '../../lib/playerBlocks';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { SearchResultAction } from '../friends/SearchResultAction';
import { useFriends } from '../friends/useFriends';
import { usePlayerSearch } from '../friends/usePlayerSearch';
import { EmptyChat, RetryButton } from './ChatList';

/** A friend, and a message with three dots: a new conversation. */
export const NewChatIcon: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <g className="fill-[#065f46] dark:fill-[#6ee7b7]">
      <circle cx="8" cy="8" r="4" />
      <path d="M1 20a7 6.5 0 0 1 11-5.2V20z" />
    </g>
    <path className="fill-[#118a67] dark:fill-[#3fc79c]" d="M15 12h6a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2.500L15.500 22.500V20H15a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z" />
    {[16, 18, 20].map((x) => <circle key={x} cx={x} cy="16" r="0.9" className="fill-white dark:fill-obsidian-900" />)}
  </svg>
);

const TIP_SEEN = 'matin_chat_add_friend_tip';
const tipSeen = () => { try { return localStorage.getItem(TIP_SEEN) === '1'; } catch { return false; } };

/** Floats over the chats. Until it is pressed once on this device, a note over it says what it is for. */
export const NewChatButton: React.FC = () => {
  const [tip, setTip] = useState(() => !tipSeen());
  const hideTip = () => {
    setTip(false);
    try { localStorage.setItem(TIP_SEEN, '1'); } catch { /* shown again next time */ }
  };
  return (
    <div className="absolute z-10 left-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] flex flex-col items-end gap-3">
      {tip && (
        <div data-new-chat-tip className="relative w-60 pr-3.5 pl-1 py-2 rounded-[14px] bg-[#064e3b] text-white shadow-lg flex items-start gap-1">
          <p id="new-chat-tip" className="flex-1 py-1 text-xs leading-relaxed"><b className="block text-[13px]">أضف أصدقاءك من هنا</b>ابحث عن لاعب وأضفه، أو راسل صديقاً.</p>
          <button type="button" onClick={hideTip} aria-label="إخفاء التلميح" className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-white/80 hover:text-white cursor-pointer"><X className="w-4 h-4" aria-hidden="true" /></button>
          <span aria-hidden="true" className="absolute -bottom-1.5 left-5 w-4 h-4 rotate-45 rounded-[3px] bg-[#064e3b]" />
        </div>
      )}
      <button
        type="button"
        onClick={() => { hideTip(); chatStore.openPanel('new'); }}
        aria-label="محادثة جديدة أو إضافة صديق"
        aria-describedby={tip ? 'new-chat-tip' : undefined}
        title="محادثة جديدة أو إضافة صديق"
        className="w-14 h-14 rounded-2xl bg-[#d1fae5] hover:brightness-95 dark:bg-[#0f3d33] shadow-[0_2px_6px_rgba(0,0,0,0.12),0_8px_20px_-4px_rgba(0,0,0,0.3)] flex items-center justify-center transition active:scale-95 cursor-pointer"
      >
        <NewChatIcon className="w-8 h-8" />
      </button>
    </div>
  );
};

export const PlayerRow: React.FC<{ player: any; online?: boolean; onClick: () => void; children?: React.ReactNode }> = ({ player, online, onClick, children }) => (
  <li className="flex items-center gap-2 pl-3 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors">
    <button type="button" onClick={onClick} className="flex-1 min-w-0 pr-3.5 py-2.5 flex items-center gap-3 text-right cursor-pointer">
      <span className="w-11 h-11 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-base flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
        <PlayerAvatar avatarId={player.avatarId} name={player.name} />
      </span>
      <span className="min-w-0">
        <span className="block font-bold text-sm text-[#1c1917] dark:text-regalGold-100 truncate">{player.name}</span>
        <span className="mt-0.5 flex items-center gap-2 text-[10px] text-[#78716c] dark:text-regalGold-300/75">
          {player.uniquePlayerId && <span className="font-mono">{player.uniquePlayerId}</span>}
          {online !== undefined && (
            <span className={`inline-flex items-center gap-1 font-bold ${online ? 'text-[#065f46] dark:text-holyEmerald-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
              <span aria-hidden="true" className={`w-2 h-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-[#a8a29e]'}`} />
              {online ? 'متصل' : 'غير متصل'}
            </span>
          )}
        </span>
      </span>
    </button>
    {children}
  </li>
);

export const ROWS = 'divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';
const GroupTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="px-3.5 py-1.5 mb-0.5 bg-[#faf8f2] dark:bg-obsidian-850 text-[11px] font-bold text-[#78716c] dark:text-regalGold-300/75">{children}</h3>
);

/** Of a screen in place of the list. Its left side has room for the closing button of the window. */
export const ScreenHeader: React.FC<{ title: string }> = ({ title }) => (
  <header className="shrink-0 h-[60px] pr-2 pl-14 flex items-center gap-1.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
    <button type="button" onClick={() => chatStore.openPanel(null)} aria-label="رجوع إلى المحادثات" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[#57534e] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
      <ArrowRight className="w-5 h-5" aria-hidden="true" />
    </button>
    <h2 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">{title}</h2>
  </header>
);

/** In place of the list of the chats: the player's friends, and the search for any player. */
export const NewChat: React.FC = () => {
  const app = useApp();
  const { viewer, friends, status, reload, retry, isOnline } = useFriends();
  const { searchQuery, searchResults, isSearching, sendingId, handleSearch, handleSendRequest } = usePlayerSearch(viewer, reload);

  // Back from a player's profile: added, removed or blocked there (the friends are read again by useFriends)
  const profileOpen = Boolean(app.selectedProfilePlayer);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !profileOpen && searchQuery.trim()) void handleSearch(searchQuery);
    wasOpen.current = profileOpen;
  }, [profileOpen]);

  const copyMyId = async () => {
    if (await copyTextToClipboard(String(app.uniquePlayerId))) toast.success('نُسخ معرّفك');
    else toast.error('تعذر النسخ');
  };

  const blocked = app.blockedPlayers || [];
  const shownFriends = withoutBlocked(friends, blocked);
  const found = withoutBlocked(searchResults, blocked);
  const isFriend = (player: any) => player.status === 'ACCEPTED' || friends.some((f) => f.id === player.id);

  return (
    <>
      <ScreenHeader title="محادثة جديدة أو إضافة صديق" />
      <div className="shrink-0 p-3">
        <div className="relative flex items-center bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
          <Search className="w-4 h-4 text-[#78716c] dark:text-regalGold-300/70 absolute right-3 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => void handleSearch(e.target.value)}
            placeholder="ابحث عن لاعب لتضيفه أو تراسله"
            aria-label="ابحث عن لاعب"
            className="w-full pr-9 pl-10 py-2.5 bg-transparent text-sm text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
          />
          {isSearching ? (
            <Loader2 className="w-4 h-4 text-[#064e3b] dark:text-holyEmerald-400 animate-spin absolute left-3" aria-hidden="true" />
          ) : searchQuery && (
            <button type="button" onClick={() => void handleSearch('')} aria-label="مسح البحث" className="w-8 h-8 absolute left-1 rounded-full text-[#78716c] dark:text-regalGold-300/75 flex items-center justify-center cursor-pointer">
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {app.uniquePlayerId && !searchQuery.trim() && (
        <button type="button" onClick={() => void copyMyId()} className="shrink-0 mx-3 mb-3 px-3 min-h-11 rounded-[12px] border-[0.5px] border-[#fde68a] dark:border-amber-500/25 bg-[#fef3c7]/60 dark:bg-amber-500/10 flex items-center gap-2 text-xs text-[#92400e] dark:text-amber-300 cursor-pointer">
          <span>معرّفك، أرسله لصديقك ليضيفك</span>
          <span className="mr-auto font-mono font-bold">{app.uniquePlayerId}</span>
          <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      )}
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col pb-[env(safe-area-inset-bottom,0px)]">
        {searchQuery.trim() ? (
          found.length > 0 ? (
            <>
              {[{ title: 'أصدقاؤك', players: found.filter(isFriend) }, { title: 'لاعبون آخرون', players: found.filter((p) => !isFriend(p)) }].map(({ title, players }) => players.length > 0 && (
                <section key={title} className="pb-4">
                  <GroupTitle>{title}</GroupTitle>
                  <ul className={ROWS}>
                    {players.map((p) => (
                      <PlayerRow key={p.id} player={p} online={isFriend(p) ? isOnline(p) : undefined} onClick={() => (isFriend(p) ? chatStore.openThread(p) : app.handleOpenPlayerProfile(p))}>
                        <div className="shrink-0">
                          <SearchResultAction
                            name={p.name} isFriend={isFriend(p)} isSent={p.status === 'PENDING_SENT'} chatVisible isBusy={sendingId === p.id}
                            onAdd={() => void handleSendRequest(p)} onChat={() => chatStore.openThread(p)}
                          />
                        </div>
                      </PlayerRow>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          ) : !isSearching && <p className="py-10 px-6 text-center text-xs text-[#78716c] dark:text-regalGold-300/75">لا يوجد لاعب بهذا الاسم أو المعرّف</p>
        ) : status === 'loading' ? (
          <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الأصدقاء"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
        ) : status === 'error' ? (
          <EmptyChat title="تعذر تحميل أصدقائك"><RetryButton onClick={retry} /></EmptyChat>
        ) : shownFriends.length === 0 ? (
          <EmptyChat title="لا يوجد لديك أصدقاء بعد" hint="ابحث عن لاعب بالاسم أو المعرّف وأضفه، ثم راسله." />
        ) : (
          <>
            <GroupTitle>أصدقاؤك</GroupTitle>
            <ul className={ROWS}>
              {shownFriends.map((f) => <PlayerRow key={f.id} player={f} online={isOnline(f)} onClick={() => chatStore.openThread(f)} />)}
            </ul>
          </>
        )}
      </div>
    </>
  );
};
