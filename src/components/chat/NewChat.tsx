import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, MessageSquarePlus, Search, UserPlus, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { chatStore, useChat } from '../../lib/chatStore';
import { useGroups } from '../../lib/groupStore';
import { withoutBlocked } from '../../lib/playerBlocks';
import { normalizeArabic } from '../../utils/normalizeArabic';
import { HiddenStateNote } from './ChatPrivacy';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { useFriends } from '../friends/useFriends';
import { EmptyChat, RetryButton } from './ChatList';

/** A friend, and before them a message with a plus: a new conversation. Its outline is the green of the floating button. */
const NewChatIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <g className="fill-white" transform="translate(1.5 2) scale(0.95)">
      <circle cx="7" cy="4.2" r="4.2" />
      <path d="M0 18.5v-1.5a7 7 0 0 1 14 0v1.5a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1z" />
    </g>
    <path className="fill-[#d1fae5] stroke-holyEmerald-600" strokeWidth="1.3" d="M12.5 11h8a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5H17l-3.5 2.8V20h-1a2.5 2.5 0 0 1-2.5-2.5v-4a2.5 2.5 0 0 1 2.5-2.5z" />
    <path className="fill-none stroke-[#064e3b]" strokeWidth="1.6" strokeLinecap="round" d="M16.5 13.2v4.6M14.2 15.5h4.6" />
  </svg>
);

/** A choice of the floating button: its name in one piece with its circle, which stands over the middle of the button. */
const Choice: React.FC<{ icon: React.ReactNode; onClick: () => void; children: React.ReactNode }> = ({ icon, onClick, children }) => (
  <button type="button" onClick={onClick} className="ml-1.5 h-11 pr-4 rounded-full bg-[#d1fae5] hover:brightness-95 dark:bg-[#0f3d33] text-[#065f46] dark:text-[#6ee7b7] text-sm font-bold shadow-lg inline-flex items-center gap-2.5 transition active:scale-95 cursor-pointer">
    <span>{children}</span>
    <span className="w-11 h-11 shrink-0 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white flex items-center justify-center">{icon}</span>
  </button>
);

/** Floats over the chats, and opens to its uses by name. A new group begins inside the new conversation, and a link opens its group by itself. */
export const NewChatButton: React.FC = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      {open && <div data-new-chat-backdrop aria-hidden="true" onClick={() => setOpen(false)} className="absolute inset-0 z-10 bg-black/25" />}
      <div className="absolute z-10 left-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] flex flex-col items-end gap-3">
        {open && (
          <div id="new-chat-choices" className="flex flex-col items-end gap-2.5">
            <Choice icon={<UserPlus className="w-5 h-5" aria-hidden="true" />} onClick={() => chatStore.openPanel('add')}>إضافة صديق</Choice>
            <Choice icon={<MessageSquarePlus className="w-5 h-5" aria-hidden="true" />} onClick={() => chatStore.openPanel('new')}>محادثة جديدة</Choice>
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="new-chat-choices"
          aria-label="محادثة جديدة أو إضافة صديق"
          title="محادثة جديدة أو إضافة صديق"
          className="w-14 h-14 rounded-full bg-holyEmerald-600 hover:brightness-95 text-white shadow-[0_2px_6px_rgba(0,0,0,0.12),0_8px_20px_-4px_rgba(0,0,0,0.3)] flex items-center justify-center transition active:scale-95 cursor-pointer"
        >
          {open ? <X className="w-7 h-7" aria-hidden="true" /> : <NewChatIcon className="w-8 h-8" />}
        </button>
      </div>
    </>
  );
};

export const PlayerRow: React.FC<{ player: any; online?: boolean; mutual?: number; onClick: () => void; children?: React.ReactNode }> = ({ player, online, mutual, onClick, children }) => (
  <li className="flex items-center gap-2 pl-3 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors">
    <button type="button" onClick={onClick} className="flex-1 min-w-0 pr-3.5 py-2.5 flex items-center gap-3 text-right cursor-pointer">
      <span className="w-11 h-11 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-base flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
        <PlayerAvatar avatarId={player.avatarId} name={player.name} />
      </span>
      <span className="min-w-0">
        <span className="block font-bold text-sm text-[#1c1917] dark:text-regalGold-100 truncate">{player.name}</span>
        <span className="mt-0.5 flex items-center gap-2 text-[10px] text-[#78716c] dark:text-regalGold-300/75">
          {player.uniquePlayerId && <span className="font-mono">{player.uniquePlayerId}</span>}
          {mutual ? <span className="font-bold text-[#065f46] dark:text-holyEmerald-300">{mutualLabel(mutual)}</span> : null}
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
export const GroupTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="px-3.5 py-1.5 mb-0.5 bg-[#faf8f2] dark:bg-obsidian-850 text-[11px] font-bold text-[#78716c] dark:text-regalGold-300/75">{children}</h3>
);

/** Of a screen in place of the list. Its left side has room for the closing button of the window. */
export const ScreenHeader: React.FC<{ title: string; onBack?: () => void }> = ({ title, onBack }) => (
  <header className="shrink-0 h-[60px] pr-2 pl-14 flex items-center gap-1.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
    <button type="button" onClick={onBack ?? (() => chatStore.openPanel(null))} aria-label={onBack ? 'رجوع' : 'رجوع إلى المحادثات'} className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[#57534e] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
      <ArrowRight className="w-5 h-5" aria-hidden="true" />
    </button>
    <h2 className="text-base font-bold text-[#1c1917] dark:text-regalGold-100">{title}</h2>
  </header>
);

export function mutualLabel(n: number): string {
  if (n === 1) return 'صديق مشترك';
  if (n === 2) return 'صديقان مشتركان';
  return n <= 10 ? `${n} أصدقاء مشتركين` : `${n} صديقًا مشتركًا`;
}

export const SearchField: React.FC<{ value: string; onChange: (text: string) => void; label: string; isBusy?: boolean }> = ({ value, onChange, label, isBusy }) => (
  <div className="shrink-0 p-3">
    <div className="relative flex items-center bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] focus-within:border-[#065f46] dark:focus-within:border-holyEmerald-400">
      <Search className="w-4 h-4 text-[#78716c] dark:text-regalGold-300/70 absolute right-3 pointer-events-none" aria-hidden="true" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className="w-full pr-9 pl-10 py-2.5 bg-transparent text-sm text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] focus:outline-none"
      />
      {isBusy ? (
        <Loader2 className="w-4 h-4 text-[#064e3b] dark:text-holyEmerald-400 animate-spin absolute left-3" aria-hidden="true" />
      ) : value && (
        <button type="button" onClick={() => onChange('')} aria-label="مسح البحث" className="w-8 h-8 absolute left-1 rounded-full text-[#78716c] dark:text-regalGold-300/75 flex items-center justify-center cursor-pointer">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  </div>
);

/** By name, username or id, forgiving the spelling. */
export function playerMatches(player: any, query: string): boolean {
  const plain = (text: unknown) => normalizeArabic(String(text || '')).trim().toLowerCase();
  return [player.name, player.username, player.uniquePlayerId].some((t) => plain(t).includes(plain(query)));
}

export const AddFriendButton: React.FC = () => (
  <button type="button" onClick={() => chatStore.openPanel('add')} className="mt-2 min-h-11 px-5 inline-flex items-center gap-2 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold cursor-pointer">
    <UserPlus className="w-4 h-4" aria-hidden="true" />
    <span>إضافة صديق</span>
  </button>
);

/** The two people of a group as before, with a plus beside them. */
const NewGroupIcon: React.FC = () => (
  <svg viewBox="0 0 31 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-[22px]" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87" /><circle cx="9" cy="7" r="4" />
    <path data-plus strokeWidth="2.4" d="M26 6v7M22.5 9.5h7" />
  </svg>
);

/** The first line of the new conversation screen, over the friends. */
export const NewGroupRow: React.FC = () => (
  <button type="button" data-new-group onClick={() => chatStore.openPanel('new-group')} className="shrink-0 w-full px-3.5 py-2.5 flex items-center gap-3 text-right bg-[#effaf5] hover:bg-[#ddf3e8] dark:bg-holyEmerald-500/15 dark:hover:bg-holyEmerald-500/25 transition-colors cursor-pointer">
    <span className="w-11 h-11 shrink-0 rounded-full bg-holyEmerald-600 text-white flex items-center justify-center"><NewGroupIcon /></span>
    <span className="font-bold text-sm text-[#064e3b] dark:text-holyEmerald-200">إنشاء مجموعة جديدة</span>
  </button>
);

/** In place of the list of the chats: the friends there is no conversation with yet, found by what is written without asking the server. */
export const NewChat: React.FC = () => {
  const app = useApp();
  const { friends, status, retry, isOnline } = useFriends();
  const [query, setQuery] = useState('');
  const { conversations, listStatus } = useChat();
  const { on: hasGroups } = useGroups();
  const mine = withoutBlocked(friends, app.blockedPlayers || []);
  const inList = (f: any) => conversations.some((c) => c.player.id === f.id);
  const all = mine.filter((f: any) => !inList(f));
  const wanted = query.trim();
  const shown = wanted ? all.filter((f: any) => playerMatches(f, wanted)) : all;

  return (
    <>
      <ScreenHeader title="محادثة جديدة" />
      {all.length > 0 && <SearchField value={query} onChange={setQuery} label="ابحث في أصدقائك" />}
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col pb-[env(safe-area-inset-bottom,0px)]">
        {hasGroups && !wanted && <NewGroupRow />}
        {!wanted && all.length > 0 && <HiddenStateNote />}
        {status === 'loading' || listStatus === 'loading' ? (
          <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الأصدقاء"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
        ) : status === 'error' ? (
          <EmptyChat title="تعذر تحميل أصدقائك"><RetryButton onClick={retry} /></EmptyChat>
        ) : mine.length > 0 && all.length === 0 ? (
          <EmptyChat title="عندك محادثة مع كل أصدقائك" hint="تجدها في واجهة متين شات. ولمحادثة غيرهم أضف صديقاً جديداً."><AddFriendButton /></EmptyChat>
        ) : all.length === 0 ? (
          <EmptyChat title="لا يوجد لديك أصدقاء بعد" hint="أضف صديقاً، وحين يقبل تتراسلان."><AddFriendButton /></EmptyChat>
        ) : shown.length === 0 && mine.some((f: any) => inList(f) && playerMatches(f, wanted)) ? (
          <EmptyChat title="عندك محادثة معه" hint="تجدها في واجهة متين شات." />
        ) : shown.length === 0 ? (
          <EmptyChat title="لا يوجد صديق بهذا الاسم" hint="إن لم يكن من أصدقائك فأضفه أولاً."><AddFriendButton /></EmptyChat>
        ) : (
          <>
            <GroupTitle>أصدقاء لم تراسلهم بعد</GroupTitle>
            <ul className={ROWS}>
              {shown.map((f: any) => <PlayerRow key={f.id} player={f} online={isOnline(f)} onClick={() => chatStore.openThread(f)} />)}
            </ul>
          </>
        )}
      </div>
    </>
  );
};
