import React from 'react';
import { ArrowRight, Ban, BellOff, ChevronLeft, Clock, Flag, Lock, Pin, Search, Swords, Trash2 } from 'lucide-react';
import type { ChatPlayer } from '../../lib/chatStore';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { showPrivacy } from './PrivacyNote';

const CARD = 'rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';

const Action: React.FC<{ icon: React.ReactNode; label: string; main?: boolean; onClick: () => void }> = ({ icon, label, main, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex-1 min-w-0 min-h-12 px-3 flex items-center justify-center gap-2 rounded-[14px] text-sm font-bold cursor-pointer transition active:scale-[0.98] ${
      main
        ? 'bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white'
        : 'bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850'
    }`}
  >
    {icon}
    <span className="truncate">{label}</span>
  </button>
);

const ICON = 'w-5 h-5 shrink-0 text-[#78716c] dark:text-regalGold-300/75';

const Toggle: React.FC<{ icon: React.ReactNode; title: string; hint: string; on: boolean; onClick: () => void }> = ({ icon, title, hint, on, onClick }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={title} onClick={onClick} className="w-full min-h-14 px-4 py-2.5 flex items-center gap-3.5 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer transition-colors">
    {icon}
    <span className="flex-1 min-w-0">
      <span className="block text-sm font-bold">{title}</span>
      <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</span>
    </span>
    <span aria-hidden="true" className={`w-11 h-6 p-0.5 shrink-0 flex rounded-full transition-colors ${on ? 'justify-end bg-[#065f46] dark:bg-holyEmerald-600' : 'justify-start bg-[#d6d3d1] dark:bg-obsidian-700'}`}>
      <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
    </span>
  </button>
);

const Line: React.FC<{ icon: React.ReactNode; title: string; hint?: string; danger?: boolean; onClick?: () => void }> = ({ icon, title, hint, danger, onClick }) => {
  const inside = (
    <>
      {icon}
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold">{title}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</span>}
      </span>
      {onClick && !danger && <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />}
    </>
  );
  const look = `w-full min-h-14 px-4 py-2.5 flex items-center gap-3.5 text-right ${danger ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#1c1917] dark:text-regalGold-100'}`;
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
      <header className="shrink-0 h-[60px] px-3 flex items-center gap-2">
        <button type="button" onClick={p.onClose} aria-label="رجوع إلى المحادثة" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[#1c1917] dark:text-regalGold-100 hover:bg-white dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        <h3 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">معلومات المحادثة</h3>
      </header>
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="px-4 max-w-md mx-auto space-y-3.5">
          <div className="pt-3 pb-2 flex flex-col items-center text-center">
            <span className="w-24 h-24 rounded-full overflow-hidden bg-[#efeae0] dark:bg-obsidian-800 text-[#57534e] dark:text-regalGold-200 font-bold text-3xl flex items-center justify-center ring-2 ring-regalGold-400/70 ring-offset-4 ring-offset-[#fdfbf7] dark:ring-offset-obsidian-950">
              <PlayerAvatar avatarId={player.avatarId} name={player.name} />
            </span>
            <p className="mt-4 max-w-full text-xl font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{player.name}</p>
            {player.username && <p dir="ltr" className="mt-0.5 max-w-full truncate text-xs text-[#78716c] dark:text-regalGold-300/75">@{player.username}</p>}
            {p.blocked && <p className="mt-2 text-xs font-bold text-[#b91c1c] dark:text-rose-300">محظور من مراسلتك</p>}
          </div>

          {(p.onChallenge || p.hasMessages) && (
            <div className="flex gap-2.5">
              {p.onChallenge && <Action main icon={<Swords className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />} label="تحدٍّ" onClick={p.onChallenge} />}
              {p.hasMessages && <Action icon={<Search className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />} label="بحث" onClick={p.onSearch} />}
            </div>
          )}

          {p.canSetPrefs && (
            <div className={CARD}>
              <Toggle on={p.muted} icon={<BellOff className={ICON} aria-hidden="true" />} title="كتم الإشعارات" hint="تصلك الرسائل دون إشعار." onClick={p.onMute} />
              <Toggle on={p.pinned} icon={<Pin className={ICON} aria-hidden="true" />} title="تثبيت المحادثة" hint="تبقى أعلى قائمة محادثاتك." onClick={p.onPin} />
            </div>
          )}

          <div className={CARD}>
            <Line icon={<Lock className={ICON} aria-hidden="true" />} title="خصوصية المحادثة" hint="رسائلكما محفوظة مشفّرة. اضغط لمعرفة المزيد." onClick={showPrivacy} />
            <Line icon={<Clock className={ICON} aria-hidden="true" />} title="تختفي الرسائل بعد شهرين" hint="عند الطرفين، من وقت إرسال كل رسالة." />
          </div>

          <div className={CARD}>
            <Line danger icon={<Ban className="w-5 h-5 shrink-0" aria-hidden="true" />} title={p.blocked ? 'إلغاء الحظر' : 'حظر من الشات'} hint={p.blocked ? undefined : 'تبقى الصداقة كما هي.'} onClick={p.onBlock} />
            <Line danger icon={<Flag className="w-5 h-5 shrink-0" aria-hidden="true" />} title="إبلاغ عن اللاعب" onClick={p.onReport} />
            {p.hasMessages && <Line danger icon={<Trash2 className="w-5 h-5 shrink-0" aria-hidden="true" />} title="حذف المحادثة من عندي" onClick={p.onDelete} />}
          </div>
        </div>
      </div>
    </div>
  );
};
