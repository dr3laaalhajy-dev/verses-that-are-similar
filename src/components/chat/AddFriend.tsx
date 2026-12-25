import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { chatStore } from '../../lib/chatStore';
import { withoutBlocked } from '../../lib/playerBlocks';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { SearchResultAction } from '../friends/SearchResultAction';
import { useFriends } from '../friends/useFriends';
import { usePlayerSearch } from '../friends/usePlayerSearch';
import { EmptyChat } from './ChatList';
import { GroupTitle, PlayerRow, ROWS, ScreenHeader, SearchField } from './NewChat';

/** In place of the list of the chats: players who are not friends yet. Those with shared friends first, any other by the search. */
export const AddFriend: React.FC = () => {
  const app = useApp();
  const { viewer, friends, status, reload } = useFriends();
  const { searchQuery, searchResults, isSearching, sendingId, answers, handleSearch, handleSendRequest } = usePlayerSearch(viewer, reload);
  const [suggestions, setSuggestions] = useState<any[]>([]);

  const suggest = useCallback(async () => {
    try {
      const res = await fetch('/api/friends?action=friend-suggestions');
      if (res.ok) setSuggestions((await res.json()).suggestions || []);
    } catch { /* the search is still there */ }
  }, []);
  useEffect(() => { void suggest(); }, [suggest]);

  // Back from a player's profile: added, removed or blocked there (the friends are read again by useFriends)
  const profileOpen = Boolean(app.selectedProfilePlayer);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !profileOpen) {
      void suggest();
      if (searchQuery.trim()) void handleSearch(searchQuery);
    }
    wasOpen.current = profileOpen;
  }, [profileOpen]);

  const copyMyId = async () => {
    if (await copyTextToClipboard(String(app.uniquePlayerId))) toast.success('نُسخ معرّفك');
    else toast.error('تعذر النسخ');
  };

  const blocked = app.blockedPlayers || [];
  const isFriend = (p: any) => p.status === 'ACCEPTED' || friends.some((f) => f.id === p.id);
  // One who became a friend by the button here stays, to be written to
  const strangers = (list: any[]) => withoutBlocked(list, blocked).filter((p: any) => answers[p.id] || !isFriend(p));
  const found = strangers(searchResults);
  const suggested = strangers(suggestions);
  const mutual = new Map(suggestions.map((p) => [p.id, p.mutual as number]));
  const isWriting = Boolean(searchQuery.trim());

  const row = (p: any) => {
    const became = answers[p.id] === 'ACCEPTED';
    return (
      <PlayerRow key={p.id} player={p} mutual={mutual.get(p.id)} onClick={() => app.handleOpenPlayerProfile(p)}>
        <div className="shrink-0">
          <SearchResultAction
            name={p.name} isFriend={became} isSent={(answers[p.id] ?? p.status) === 'PENDING_SENT'} chatVisible isBusy={sendingId === p.id}
            onAdd={() => void handleSendRequest(p)} onChat={() => chatStore.openThread(p)}
          />
        </div>
      </PlayerRow>
    );
  };

  return (
    <>
      <ScreenHeader title="إضافة صديق" />
      <SearchField value={searchQuery} onChange={(text) => void handleSearch(text)} label="ابحث عن لاعب بالاسم أو المعرّف" isBusy={isSearching} />
      {app.uniquePlayerId && !isWriting && (
        <button type="button" onClick={() => void copyMyId()} className="shrink-0 mx-3 mb-3 px-3 min-h-11 rounded-[12px] border-[0.5px] border-[#fde68a] dark:border-amber-500/25 bg-[#fef3c7]/60 dark:bg-amber-500/10 flex items-center gap-2 text-xs text-[#92400e] dark:text-amber-300 cursor-pointer">
          <span>معرّفك، أرسله لصديقك ليضيفك</span>
          <span className="mr-auto font-mono font-bold">{app.uniquePlayerId}</span>
          <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>
      )}
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col pb-[env(safe-area-inset-bottom,0px)]">
        {isWriting ? (
          found.length > 0 ? <ul className={ROWS}>{found.map(row)}</ul> : !isSearching && status !== 'loading' && (
            searchResults.some(isFriend)
              ? <EmptyChat title="هو من أصدقائك" hint="تجده في «محادثة جديدة»." />
              : <EmptyChat title="لا يوجد لاعب بهذا الاسم أو المعرّف" />
          )
        ) : suggested.length > 0 ? (
          <>
            <GroupTitle>قد تعرفهم</GroupTitle>
            <ul className={ROWS}>{suggested.map(row)}</ul>
          </>
        ) : <EmptyChat title="ابحث عن صديقك" hint="اكتب اسمه أو معرّفه. ومن بينك وبينه أصدقاء مشتركون يظهر هنا وحده." />}
      </div>
    </>
  );
};
