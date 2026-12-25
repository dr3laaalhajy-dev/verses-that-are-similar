import React, { useState } from 'react';
import { Pin } from 'lucide-react';
import type { GroupMessage, GroupsState } from '../../lib/groupStore';
import { shortText } from '../../lib/chatChallenge';
import { nameOf } from './groupFormat';

/** The pinned messages, one at a time: pressed, it goes to the message, and the next one takes its place. */
export const GroupPinned: React.FC<{ pinned: GroupMessage[]; players: GroupsState['players']; onGo: (seq: number) => void }> = ({ pinned, players, onGo }) => {
  const [turn, setTurn] = useState(0);
  if (pinned.length === 0) return null;
  // One may have been unpinned meanwhile
  const i = turn % pinned.length;
  const m = pinned[i];
  return (
    <button type="button" data-group-pinned={m.seq} onClick={() => { onGo(m.seq); setTurn(i + 1); }} className="shrink-0 w-full min-h-12 px-3.5 py-1.5 flex items-center gap-2.5 text-right bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
      <Pin className="w-4 h-4 shrink-0 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">رسالة مثبّتة{pinned.length > 1 && <span className="font-normal tabular-nums"> ({i + 1} من {pinned.length})</span>}</span>
        <span className="block truncate text-xs text-[#57534e] dark:text-regalGold-300/80">
          {m.fromBlocked ? 'رسالة من لاعب حظرته' : <><bdi>{m.mine ? 'أنت' : nameOf(players, m.senderId)}</bdi>: <bdi>{shortText(m.body ?? '')}</bdi></>}
        </span>
      </span>
    </button>
  );
};
