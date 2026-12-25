import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { chatStore, type ChatState } from '../../lib/chatStore';
import { groupStore, useGroups } from '../../lib/groupStore';
import { normalizeArabic } from '../../utils/normalizeArabic';
import { withoutBlocked } from '../../lib/playerBlocks';
import { useFriends } from '../friends/useFriends';
import { ChatList } from './ChatList';
import { GroupIcon } from './GroupIcon';
import { membersLabel } from './groupFormat';
import { MessageResult, SEARCH_NOTE, useSearchAnswer } from './ChatSearch';
import { GroupTitle, PlayerRow, playerMatches, ROWS, SearchField } from './NewChat';

/** The chats, under a search in their names and their messages. The search stays while a result is open. */
export const Chats: React.FC<{ state: ChatState }> = ({ state }) => {
  const [text, setText] = useState('');
  const { groups } = useGroups();
  const wanted = text.trim();
  return (
    <>
      {(state.conversations.length > 0 || groups.length > 0 || wanted) && <SearchField value={text} onChange={(t) => setText(t.slice(0, 100))} label="ابحث عن اسم أو كلمة" />}
      {wanted ? <Found state={state} wanted={wanted} /> : <ChatList state={state} />}
    </>
  );
};

const Found: React.FC<{ state: ChatState; wanted: string }> = ({ state, wanted }) => {
  const app = useApp();
  const { friends, isOnline } = useFriends();
  const { answer, busy } = useSearchAnswer(wanted, chatStore.searchAll);
  const chats = state.conversations.filter((c) => playerMatches(c.player, wanted));
  const others = withoutBlocked(friends, app.blockedPlayers || [])
    .filter((f: any) => playerMatches(f, wanted) && !state.conversations.some((c) => c.player.id === f.id));
  const messages = answer?.results ?? [];
  const plain = (t: string) => normalizeArabic(t).trim().toLowerCase();
  const groups = useGroups().groups.filter((g) => plain(g.name).includes(plain(wanted)));

  return (
    <div role="status" aria-live="polite" className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
      {chats.length > 0 && (
        <>
          <GroupTitle>المحادثات</GroupTitle>
          <ul className={ROWS}>{chats.map((c) => <PlayerRow key={c.player.id} player={c.player} onClick={() => chatStore.openThread(c.player)} />)}</ul>
        </>
      )}
      {groups.length > 0 && (
        <>
          <GroupTitle>المجموعات</GroupTitle>
          <ul className={ROWS}>
            {groups.map((g) => (
              <li key={g.groupId}>
                <button type="button" onClick={() => groupStore.open(g.groupId)} className="w-full px-3.5 py-2.5 flex items-center gap-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors">
                  <GroupIcon icon={g.icon} color={g.color} className="w-11 h-11" iconClass="w-5 h-5" />
                  <span className="min-w-0">
                    <span className="block font-bold text-sm text-[#1c1917] dark:text-regalGold-100 truncate">{g.name}</span>
                    <span className="mt-0.5 block text-[10px] text-[#78716c] dark:text-regalGold-300/75">{membersLabel(g.members)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <>
          <GroupTitle>أصدقاء لم تراسلهم بعد</GroupTitle>
          <ul className={ROWS}>{others.map((f: any) => <PlayerRow key={f.id} player={f} online={isOnline(f)} onClick={() => chatStore.openThread(f)} />)}</ul>
        </>
      )}
      {messages.length > 0 && (
        <>
          <GroupTitle>الرسائل</GroupTitle>
          <ul className={ROWS}>
            {messages.map((m) => (
              <MessageResult key={`${m.conversationId}-${m.seq}`} message={m} from={m.mine ? `أنت إلى ${m.player.name}` : m.player.name} onClick={() => void chatStore.openMessage(m.player, m.seq)} />
            ))}
          </ul>
          {answer?.partial && <p className={SEARCH_NOTE}>هذه أحدث النتائج. اكتب كلمة أدق لتضييق البحث.</p>}
        </>
      )}
      {busy ? <div className="py-8 flex justify-center"><Loader2 aria-label="جاري البحث في الرسائل" className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
        : answer?.error ? <p className={SEARCH_NOTE}>{answer.error}</p>
          : wanted.length < 2 ? <p className={SEARCH_NOTE}>اكتب حرفين أو أكثر للبحث في الرسائل أيضاً.</p>
            : messages.length === 0 && (
              <p className={SEARCH_NOTE}>
                {answer?.partial ? `لا يوجد "${wanted}" في أحدث رسائلك. للأقدم ابحث داخل المحادثة نفسها.`
                  : chats.length + groups.length + others.length > 0 ? 'لا توجد رسالة فيها هذه الكلمة.' : `لا يوجد اسم أو رسالة فيها "${wanted}".`}
              </p>
            )}
    </div>
  );
};
