import React, { useState } from 'react';
import { BellOff, ChevronLeft, Loader2 } from 'lucide-react';
import type { ChatPlayer, MuteFor } from '../../lib/chatStore';
import { Sheet } from '../profile/PlayerSafetySheets';
import { changePrefs } from './ChatList';

const CHOICES: ReadonlyArray<{ value: MuteFor; label: string }> = [
  { value: '8h', label: '8 ساعات' }, { value: 'week', label: 'أسبوع' }, { value: 'always', label: 'دائماً' },
];

type Of = { player: ChatPlayer; title?: undefined; note?: undefined; choose?: undefined }
  /** Another thing than a private conversation: a group. */
  | { player?: undefined; title: string; note: string; choose: (mute: MuteFor) => Promise<void> };

export const MuteSheet: React.FC<Of & { onClose: () => void }> = ({ player, title, note, choose: save, onClose }) => {
  const [busy, setBusy] = useState<MuteFor | null>(null);
  const choose = async (mute: MuteFor) => {
    setBusy(mute);
    await (player ? changePrefs(player.id, { mute }) : save(mute));
    onClose();
  };
  return (
    <Sheet title={title ?? 'كتم المحادثة'} icon={<BellOff className="w-4 h-4" aria-hidden="true" />} onClose={onClose}>
      <p className="mb-3 text-xs leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{note ?? `لا يصلك إشعار برسائل ${player!.name}. الرسائل وعددها يظهران في الشات كالمعتاد، ولا يعرف صديقك أنك كتمت المحادثة.`}</p>
      <div className="space-y-2">
        {CHOICES.map(({ value, label }) => (
          <button
            key={value} type="button" disabled={busy !== null} onClick={() => void choose(value)}
            className="w-full min-h-12 px-4 flex items-center justify-between rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 hover:border-[#065f46] cursor-pointer disabled:cursor-default"
          >
            <span>{label}</span>
            {busy === value ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ChevronLeft className="w-4 h-4 text-[#a8a29e]" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Sheet>
  );
};
