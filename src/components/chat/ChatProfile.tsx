import React from 'react';
import { ArrowRight, Ban, Bell, BellOff, ChevronLeft, Clock, Flag, Lock, Pin, PinOff, Search, Swords, Trash2 } from 'lucide-react';
import type { ChatPlayer } from '../../lib/chatStore';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { showPrivacy } from './PrivacyNote';

const CARD = 'rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';

const Quick: React.FC<{ icon: React.ReactNode; label: string; on?: boolean; onClick: () => void }> = ({ icon, label, on, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={on}
    className={`flex-1 min-w-0 min-h-[72px] px-1 py-2.5 flex flex-col items-center justify-center gap-1.5 rounded-[16px] border-[0.5px] text-[11px] font-bold cursor-pointer transition active:scale-95 ${
      on
        ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/20 border-[#6ee7b7] dark:border-holyEmerald-500/40 text-[#065f46] dark:text-holyEmerald-200'
        : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
    }`}
  >
    <span className={on ? '' : 'text-[#065f46] dark:text-holyEmerald-400'}>{icon}</span>
    <span className="max-w-full truncate">{label}</span>
  </button>
);

const Line: React.FC<{ icon: React.ReactNode; title: string; hint?: string; danger?: boolean; onClick?: () => void }> = ({ icon, title, hint, danger, onClick }) => {
  const inside = (
    <>
      <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${danger ? 'bg-[#fee2e2] dark:bg-rose-500/15' : 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300'}`}>{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold">{title}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</span>}
      </span>
      {onClick && !danger && <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />}
    </>
  );
  const look = `w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right ${danger ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#1c1917] dark:text-regalGold-100'}`;
  return onClick
    ? <button type="button" onClick={onClick} className={`${look} cursor-pointer transition-colors ${danger ? 'hover:bg-[#fee2e2]/50 dark:hover:bg-rose-500/10' : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'}`}>{inside}</button>
    : <div className={look}>{inside}</div>;
};

export interface ChatProfileProps {
  player: ChatPlayer;
  muted: boolean;
  pinned: boolean;
  /** Muting and pinning: a conversation that exists, on a server that has them. */
  canSetPrefs: boolean;
  hasMessages: boolean;
  blocked: boolean;
  onClose: () => void;
  onMute: () => void;
  onPin: () => void;
  onSearch: () => void;
  /** undefined: challenges are closed, or the two cannot write to each other. */
  onChallenge?: () => void;
  onBlock: () => void;
  onReport: () => void;
  onDelete: () => void;
}

/** The friend inside the chat, opened from the name or the picture: what can be done with this conversation. */
export const ChatProfile: React.FC<ChatProfileProps> = (p) => {
  const { player } = p;
  return (
    <div role="dialog" aria-label={`معلومات المحادثة مع ${player.name}`} data-chat-profile className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="relative h-32 bg-gradient-to-b from-[#064e3b] to-[#0b6b52] dark:from-obsidian-850 dark:to-holyEmerald-900 rounded-b-[28px] overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 opacity-[0.14] bg-[url('/islamic_pattern_dark.webp')] bg-[length:220px]" />
          <button type="button" onClick={p.onClose} aria-label="رجوع إلى المحادثة" className="absolute right-3 top-2.5 w-10 h-10 rounded-full flex items-center justify-center text-white bg-black/15 hover:bg-black/30 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        </div>

        <div className="relative -mt-14 px-4 flex flex-col items-center text-center">
          <span className="w-28 h-28 p-1 rounded-full bg-gradient-to-br from-regalGold-300 via-regalGold-500 to-regalGold-300 shadow-lg">
            <span className="w-full h-full rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-4xl flex items-center justify-center border-[3px] border-[#fdfbf7] dark:border-obsidian-950">
              <PlayerAvatar avatarId={player.avatarId} name={player.name} />
            </span>
          </span>
          <h3 className="mt-3 max-w-full text-xl font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{player.name}</h3>
          {player.username && <p dir="ltr" className="mt-0.5 max-w-full truncate text-xs text-[#78716c] dark:text-regalGold-300/75">@{player.username}</p>}
          {(p.muted || p.blocked) && (
            <p className="mt-2 px-3 py-1 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-[#92400e] dark:text-amber-300">{p.blocked ? 'محظور من مراسلتك' : 'إشعارات المحادثة مكتومة'}</p>
          )}
        </div>

        <div className="mt-5 px-4 max-w-lg mx-auto space-y-4">
          <div className="flex gap-2">
            {p.onChallenge && <Quick icon={<Swords className="w-5 h-5" aria-hidden="true" />} label="تحدٍّ" onClick={p.onChallenge} />}
            {p.hasMessages && <Quick icon={<Search className="w-5 h-5" aria-hidden="true" />} label="بحث" onClick={p.onSearch} />}
            {p.canSetPrefs && (
              <>
                <Quick on={p.muted} icon={p.muted ? <BellOff className="w-5 h-5" aria-hidden="true" /> : <Bell className="w-5 h-5" aria-hidden="true" />} label={p.muted ? 'إلغاء الكتم' : 'كتم'} onClick={p.onMute} />
                <Quick on={p.pinned} icon={p.pinned ? <PinOff className="w-5 h-5" aria-hidden="true" /> : <Pin className="w-5 h-5" aria-hidden="true" />} label={p.pinned ? 'إلغاء التثبيت' : 'تثبيت'} onClick={p.onPin} />
              </>
            )}
          </div>

          <div className={CARD}>
            <Line icon={<Lock className="w-[18px] h-[18px]" aria-hidden="true" />} title="خصوصية المحادثة" hint="رسائلكما محفوظة مشفّرة. اضغط لمعرفة المزيد." onClick={showPrivacy} />
            <Line icon={<Clock className="w-[18px] h-[18px]" aria-hidden="true" />} title="تختفي الرسائل بعد شهرين" hint="عند الطرفين، من وقت إرسال كل رسالة." />
          </div>

          <div className={CARD}>
            <Line danger icon={<Ban className="w-[18px] h-[18px]" aria-hidden="true" />} title={p.blocked ? 'إلغاء الحظر' : 'حظر من الشات'} hint={p.blocked ? undefined : 'تبقى الصداقة كما هي.'} onClick={p.onBlock} />
            <Line danger icon={<Flag className="w-[18px] h-[18px]" aria-hidden="true" />} title="إبلاغ عن اللاعب" onClick={p.onReport} />
            {p.hasMessages && <Line danger icon={<Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />} title="حذف المحادثة من عندي" onClick={p.onDelete} />}
          </div>
        </div>
      </div>
    </div>
  );
};
