import React, { useState } from 'react';
import { Ban, Bell, BellOff, ChevronDown, EyeOff, Loader2, MessageCircle, MoreVertical, Pin, PinOff, RotateCw, Trash2 } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { chatStore, isMuted, type ChatConversation, type ChatPlayer, type ChatState, type MuteFor } from '../../lib/chatStore';
import { shortText } from '../../lib/chatChallenge';
import { groupStore, useGroups, type GroupSummary } from '../../lib/groupStore';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { ChatMenu, useLongPress, type MenuPoint } from './ChatMenu';
import { MuteSheet } from './MuteSheet';
import { GroupMute, GroupRow, groupMenu } from './GroupRow';
import { countLabel, listTimeLabel } from './chatFormat';

export async function confirmDeleteConversation(player: ChatPlayer): Promise<void> {
  const sure = await appConfirm(`تُحذف محادثتك مع ${player.name} من عندك فقط، وتبقى عنده كما هي.`, {
    title: 'حذف المحادثة', tone: 'danger', confirmLabel: 'حذف المحادثة', cancelLabel: 'إلغاء',
  });
  if (!sure) return;
  const error = await chatStore.deleteConversation(player.id);
  if (error) toast.error(error);
}

export async function changePrefs(friendId: number, patch: { mute?: MuteFor; pinned?: boolean }): Promise<void> {
  const error = await chatStore.setPrefs(friendId, patch);
  if (error) toast.error(error);
}

export const EmptyChat: React.FC<{ title: string; hint?: string; children?: React.ReactNode }> = ({ title, hint, children }) => (
  <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center gap-2">
    <MessageCircle className="w-10 h-10 text-[#a8a29e] dark:text-regalGold-300/50" aria-hidden="true" />
    <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{title}</p>
    {hint && <p className="text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</p>}
    {children}
  </div>
);

export const RetryButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="mt-1 min-h-10 px-4 inline-flex items-center gap-1.5 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold cursor-pointer"
  >
    <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
    <span>إعادة المحاولة</span>
  </button>
);

const Row: React.FC<{ item: ChatConversation; selected: boolean; onMenu: (at: MenuPoint) => void }> = ({ item, selected, onMenu }) => {
  const press = useLongPress(onMenu);
  const { player, lastMessage, unread } = item;
  return (
    <li className="group relative">
      <button
        type="button"
        {...press}
        onClick={() => chatStore.openThread(player)}
        aria-current={selected || undefined}
        className={`w-full px-3.5 py-3 flex items-center gap-3 text-right cursor-pointer transition-colors ${
          selected ? 'bg-[#d1fae5]/50 dark:bg-holyEmerald-500/10' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
        }`}
      >
        <span className="w-12 h-12 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-base flex items-center justify-center border-[0.5px] border-[#e7e0cc]">
          <PlayerAvatar avatarId={player.avatarId} name={player.name} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100 truncate">{player.name}</span>
            <span className={`shrink-0 text-[10px] tabular-nums ${unread ? 'font-bold text-[#065f46] dark:text-holyEmerald-400' : 'text-[#78716c] dark:text-regalGold-300/70'}`}>
              {listTimeLabel(lastMessage.createdAt)}
            </span>
          </span>
          <span className="mt-1 flex items-center justify-between gap-2">
            <span className={`truncate text-xs ${unread ? 'font-bold text-[#1c1917] dark:text-regalGold-100' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
              {lastMessage.deleted ? <><Ban className="inline w-3 h-3 ml-1" aria-hidden="true" />حُذفت هذه الرسالة</> : <>{lastMessage.mine && 'أنت: '}<bdi>{shortText(lastMessage.body)}</bdi></>}
            </span>
            <span className="shrink-0 flex items-center gap-1.5 text-[#78716c] dark:text-regalGold-300/70">
            {isMuted(item) && <BellOff role="img" aria-label="مكتومة" className="w-3.5 h-3.5" />}
            {item.pinned && <Pin role="img" aria-label="مثبتة" className="w-3.5 h-3.5" />}
            {unread > 0 && (
              <span aria-label={`${unread} غير مقروءة`} className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {countLabel(unread)}
              </span>
            )}
            </span>
          </span>
        </span>
        {/* Room for the menu button, with a mouse only */}
        <span className="w-5 shrink-0 pointer-coarse:hidden" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`خيارات المحادثة مع ${player.name}`}
        aria-haspopup="menu"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu({ x: r.left + r.width / 2, y: r.bottom }); }}
        className="pointer-coarse:sr-only absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 hover:bg-[#efeae0] dark:hover:bg-obsidian-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" aria-hidden="true" />
      </button>
    </li>
  );
};

type Entry = { chat: ChatConversation; group?: undefined } | { group: GroupSummary; chat?: undefined };
const entryAt = (e: Entry) => Date.parse(e.chat ? e.chat.lastMessage.createdAt : e.group.activeAt);
const isPinned = (e: Entry) => Number(Boolean((e.chat ?? e.group).pinned));
/** The chats and the groups in one list, in the order of the chats: pinned first, then the newest. */
export const listTogether = (chats: ChatConversation[], groups: GroupSummary[]): Entry[] =>
  [...chats.map((chat): Entry => ({ chat })), ...groups.map((group): Entry => ({ group }))].sort((a, b) => isPinned(b) - isPinned(a) || entryAt(b) - entryAt(a));

export const ChatList: React.FC<{ state: ChatState }> = ({ state }) => {
  const app = useApp();
  const { groups, players, openId, on: hasGroups, listStatus: groupsStatus } = useGroups();
  const [groupAt, setGroupAt] = useState<{ group: GroupSummary; at: MenuPoint } | null>(null);
  const [mutingGroup, setMutingGroup] = useState<number | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [menu, setMenu] = useState<{ item: ChatConversation; at: MenuPoint } | null>(null);
  const [muting, setMuting] = useState<ChatPlayer | null>(null);
  const { conversations, listStatus } = state;

  const hidden = groups.filter((g) => g.hidden);
  const groupRow = (g: GroupSummary) => (
    <GroupRow key={`g${g.groupId}`} group={g} players={players} me={Number(app.playerId)} selected={openId === g.groupId} onMenu={(at) => setGroupAt({ group: g, at })} />
  );

  if (conversations.length === 0 && groups.length === 0) {
    if (listStatus === 'loading') {
      return <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل المحادثات"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>;
    }
    if (listStatus === 'error') return <EmptyChat title="تعذر تحميل المحادثات" hint={state.listError}><RetryButton onClick={() => chatStore.openList()} /></EmptyChat>;
    return <EmptyChat title="لا توجد محادثات بعد" hint="اضغط الزر في الزاوية السفلية لتضيف صديقاً أو تراسله." />;
  }
  return (
    <>
      <ul className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
        {hasGroups && groupsStatus === 'error' && (
          <li className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-[#78716c] dark:text-regalGold-300/75"><span>تعذر تحميل المجموعات</span><RetryButton onClick={() => void groupStore.refreshList()} /></li>
        )}
        {listTogether(conversations, groups.filter((g) => !g.hidden)).map(({ chat: c, group }) => (group ? groupRow(group) : (
          <Row key={c!.conversationId} item={c!} selected={state.openFriendId === c!.player.id} onMenu={(at) => setMenu({ item: c!, at })} />
        )))}
        {hidden.length > 0 && (
          <li>
            <button type="button" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)} className="w-full min-h-11 px-3.5 flex items-center gap-2 text-right text-xs font-bold text-[#78716c] dark:text-regalGold-300/75 bg-[#faf8f2] dark:bg-obsidian-850 cursor-pointer">
              <EyeOff className="w-4 h-4" aria-hidden="true" /><span className="flex-1">المجموعات المخفية ({hidden.length})</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${showHidden ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          </li>
        )}
        {showHidden && hidden.map(groupRow)}
      </ul>
      {mutingGroup !== null && <GroupMute groupId={mutingGroup} onClose={() => setMutingGroup(null)} />}
      {groupAt && <ChatMenu at={groupAt.at} onClose={() => setGroupAt(null)} items={groupMenu(groupAt.group, () => setMutingGroup(groupAt.group.groupId))} />}
      {muting && <MuteSheet player={muting} onClose={() => setMuting(null)} />}
      {menu && (
        <ChatMenu
          at={menu.at}
          onClose={() => setMenu(null)}
          items={[...(state.extras ? [
            menu.item.pinned
              ? { label: 'إلغاء التثبيت', icon: <PinOff className="w-4 h-4" aria-hidden="true" />, onSelect: () => void changePrefs(menu.item.player.id, { pinned: false }) }
              : { label: 'تثبيت المحادثة', icon: <Pin className="w-4 h-4" aria-hidden="true" />, onSelect: () => void changePrefs(menu.item.player.id, { pinned: true }) },
            isMuted(menu.item)
              ? { label: 'إلغاء الكتم', icon: <Bell className="w-4 h-4" aria-hidden="true" />, onSelect: () => void changePrefs(menu.item.player.id, { mute: 'off' }) }
              : { label: 'كتم المحادثة', icon: <BellOff className="w-4 h-4" aria-hidden="true" />, onSelect: () => setMuting(menu.item.player) },
          ] : []), { label: 'حذف المحادثة من عندي', icon: <Trash2 className="w-4 h-4" aria-hidden="true" />, danger: true, onSelect: () => void confirmDeleteConversation(menu.item.player) }]}
        />
      )}
    </>
  );
};
