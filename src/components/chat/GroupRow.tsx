import React from 'react';
import { Ban, Bell, BellOff, Eye, EyeOff, MoreVertical, Pin, PinOff, UserPlus } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { isMuted, type MuteFor } from '../../lib/chatStore';
import { shortText } from '../../lib/chatChallenge';
import { groupStore, type GroupSummary, type GroupsState } from '../../lib/groupStore';
import { useLongPress, type MenuItem, type MenuPoint } from './ChatMenu';
import { GroupIcon } from './GroupIcon';
import { MuteSheet } from './MuteSheet';
import { countLabel, listTimeLabel } from './chatFormat';
import { nameOf, requestsLabel, systemText } from './groupFormat';

export async function changeGroupPrefs(groupId: number, patch: { mute?: MuteFor; pinned?: boolean; hidden?: boolean }): Promise<void> {
  const error = await groupStore.setPrefs(groupId, patch);
  if (error) toast.error(error);
}

export function groupMenu(g: GroupSummary, onMute: () => void): MenuItem[] {
  const icon = (I: typeof Pin) => <I className="w-4 h-4" aria-hidden="true" />;
  return [
    g.pinned ? { label: 'إلغاء التثبيت', icon: icon(PinOff), onSelect: () => void changeGroupPrefs(g.groupId, { pinned: false }) }
      : { label: 'تثبيت المجموعة', icon: icon(Pin), onSelect: () => void changeGroupPrefs(g.groupId, { pinned: true }) },
    isMuted(g) ? { label: 'إلغاء الكتم', icon: icon(Bell), onSelect: () => void changeGroupPrefs(g.groupId, { mute: 'off' }) }
      : { label: 'كتم المجموعة', icon: icon(BellOff), onSelect: onMute },
    g.hidden ? { label: 'إظهار المجموعة', icon: icon(Eye), onSelect: () => void changeGroupPrefs(g.groupId, { hidden: false }) }
      : { label: 'إخفاء المجموعة', icon: icon(EyeOff), onSelect: () => void changeGroupPrefs(g.groupId, { hidden: true }) },
  ];
}

/** One line of the list, beside the private chats (ChatList.tsx) and in their shape. */
export const GroupRow: React.FC<{ group: GroupSummary; players: GroupsState['players']; me: number; selected: boolean; onMenu: (at: MenuPoint) => void }> = ({ group, players, me, selected, onMenu }) => {
  const press = useLongPress(onMenu);
  const { name, unread, lastMessage: last } = group;
  return (
    <li className="group relative" data-group-row={group.groupId}>
      <button
        type="button"
        {...press}
        onClick={() => groupStore.open(group.groupId)}
        aria-current={selected || undefined}
        className={`w-full px-3.5 py-3 flex items-center gap-3 text-right cursor-pointer transition-colors ${
          selected ? 'bg-[#d1fae5]/50 dark:bg-holyEmerald-500/10' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
        }`}
      >
        <GroupIcon icon={group.icon} color={group.color} />
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-bold text-sm text-[#1c1917] dark:text-regalGold-100 truncate"><span className="sr-only">مجموعة </span>{name}</span>
            <span className={`shrink-0 text-[10px] tabular-nums ${unread ? 'font-bold text-[#065f46] dark:text-holyEmerald-400' : 'text-[#78716c] dark:text-regalGold-300/70'}`}>{listTimeLabel(group.activeAt)}</span>
          </span>
          <span className="mt-1 flex items-center justify-between gap-2">
            <span className={`truncate text-xs ${unread ? 'font-bold text-[#1c1917] dark:text-regalGold-100' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>
              {!last ? 'لا توجد رسائل بعد'
                : last.kind === 'system' ? systemText(last, players, me)
                  : last.deleted ? <><Ban className="inline w-3 h-3 ml-1" aria-hidden="true" />حُذفت هذه الرسالة</>
                    : <>{last.mine ? 'أنت' : <bdi>{nameOf(players, last.senderId)}</bdi>}: <bdi>{shortText(last.body ?? '')}</bdi></>}
            </span>
            <span className="shrink-0 flex items-center gap-1.5 text-[#78716c] dark:text-regalGold-300/70">
              {group.suspended && <span data-group-row-suspended className="h-5 px-1.5 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 text-[10px] font-bold text-[#92400e] dark:text-amber-300 inline-flex items-center">موقوفة</span>}
              {isMuted(group) && <BellOff role="img" aria-label="مكتومة" className="w-3.5 h-3.5" />}
              {group.pinned && <Pin role="img" aria-label="مثبتة" className="w-3.5 h-3.5" />}
              {group.requests ? <span role="img" aria-label={requestsLabel(group.requests)} title={requestsLabel(group.requests)} className="h-5 px-1.5 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 text-[10px] font-bold text-[#92400e] dark:text-amber-300 inline-flex items-center gap-1 tabular-nums"><UserPlus className="w-3 h-3" aria-hidden="true" />{countLabel(group.requests)}</span> : null}
              {unread > 0 && (
                <span aria-label={`${unread} غير مقروءة`} className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">{countLabel(unread)}</span>
              )}
            </span>
          </span>
        </span>
        <span className="w-5 shrink-0 pointer-coarse:hidden" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`خيارات مجموعة ${name}`}
        aria-haspopup="menu"
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu({ x: r.left + r.width / 2, y: r.bottom }); }}
        className="pointer-coarse:sr-only absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 hover:bg-[#efeae0] dark:hover:bg-obsidian-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
      >
        <MoreVertical className="w-4 h-4" aria-hidden="true" />
      </button>
    </li>
  );
};

export const GroupMute: React.FC<{ groupId: number; onClose: () => void }> = ({ groupId, onClose }) => (
  <MuteSheet title="كتم المجموعة" note="لا تصلك إشعارات هذه المجموعة. رسائلها وعددها يظهران في الشات كالمعتاد، ولا يعرف الأعضاء أنك كتمتها." choose={(mute) => changeGroupPrefs(groupId, { mute })} onClose={onClose} />
);
