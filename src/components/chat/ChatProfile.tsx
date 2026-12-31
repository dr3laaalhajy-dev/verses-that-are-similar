import React, { useState } from 'react';
import { ArrowRight, Ban, Bell, BellOff, Check, ChevronDown, ChevronLeft, CircleUserRound, Clock, Copy, Flag, ImageOff, Lock, MicOff, Palette, Pin, PinOff, Search, Swords, Trash2 } from 'lucide-react';
import type { ChatPlayer, ChatTheme } from '../../lib/chatStore';
import { toast } from '../../contexts/AppContext';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { muteLabel } from './chatFormat';
import { showPrivacy } from './PrivacyNote';
import { CHAT_THEMES } from './chatTheme';

export const CARD = 'rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';

export const Quick: React.FC<{ icon: React.ReactNode; label: string; on?: boolean; onClick: () => void }> = ({ icon, label, on, onClick }) => (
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
    <span className="max-w-full leading-tight text-center">{label}</span>
  </button>
);

/** `tone`: the colours of the box of the icon, in place of the green. */
export const Line: React.FC<{ icon: React.ReactNode; title: string; hint?: string; danger?: boolean; tone?: string; onClick?: () => void }> = ({ icon, title, hint, danger, tone, onClick }) => {
  const inside = (
    <>
      <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${danger ? 'bg-[#fee2e2] dark:bg-rose-500/15' : tone ?? 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300'}`}>{icon}</span>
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

/** One line that opens to the themes, each drawn as a small conversation. `open`: given in the tests. */
export const ThemeChoice: React.FC<{ theme: ChatTheme; onTheme: (theme: ChatTheme) => void; open?: boolean }> = ({ theme, onTheme, open: first = false }) => {
  const [open, setOpen] = useState(first);
  return (
    <div className={CARD}>
      <button
        type="button" aria-expanded={open} aria-controls="chat-themes" onClick={() => setOpen(!open)}
        className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 cursor-pointer transition-colors hover:bg-[#faf8f2] dark:hover:bg-obsidian-850"
      >
        <span className="w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300"><Palette className="w-[18px] h-[18px]" aria-hidden="true" /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold">ثيم المحادثة</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">يظهر لك وحدك، على هذا الجهاز.</span>
        </span>
        <span className="shrink-0 flex items-center gap-1.5 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">
          <span aria-hidden="true" className={`w-3.5 h-3.5 rounded-full ${CHAT_THEMES[theme].bubble}`} />
          {CHAT_THEMES[theme].name}
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      <div id="chat-themes" role="group" aria-label="ثيم المحادثة" hidden={!open}>
        {open && (
          <div className="p-3 grid grid-cols-2 gap-2.5">
            {(Object.keys(CHAT_THEMES) as ChatTheme[]).map((id) => {
              const on = id === theme;
              const look = CHAT_THEMES[id];
              return (
                <button
                  key={id} type="button" data-chat-theme={id} aria-pressed={on} onClick={() => onTheme(id)}
                  className={`min-w-0 p-1.5 rounded-[14px] border-2 text-right cursor-pointer transition-colors ${on ? 'border-[#065f46] dark:border-holyEmerald-400' : 'border-[#e7e0cc] dark:border-regalGold-500/20'}`}
                >
                  <span aria-hidden="true" className={`p-2 flex flex-col gap-1.5 rounded-[9px] ${look.page || 'bg-[#fdfbf7] dark:bg-obsidian-950'}`}>
                    <span className="self-start w-[55%] h-3.5 rounded-[6px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25" />
                    <span className={`self-end w-[50%] h-3.5 rounded-[6px] ${look.bubble}`} />
                    <span className={`self-end w-[80%] h-7 rounded-[6px] border-[0.5px] flex items-center px-1.5 ${look.verseMine}`}>
                      {id === 'sand' && <span className="w-[2px] h-4 bg-[#c9a24a] dark:bg-regalGold-400" />}
                    </span>
                  </span>
                  <span className="mt-1.5 min-h-6 px-1 flex items-center justify-between gap-1 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
                    {look.name}
                    {on && <Check className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const CHOICES = {
  images: { icon: ImageOff, title: 'لا أستقبل صوراً من هذا الصديق', hint: 'الرسائل والآيات تصلك كالمعتاد، والصور السابقة تبقى. وإن أراد إرسال صورة ظهر له أنك لا تستقبل الصور.' },
  voice: { icon: MicOff, title: 'لا أستقبل رسائل صوتية من هذا الصديق', hint: 'الرسائل المكتوبة تصلك كالمعتاد، والرسائل الصوتية السابقة تبقى. وإن أراد التسجيل ظهر له أنك لا تستقبلها.' },
} as const;
/** On: this player receives none of them from the friend. */
const ReceiveChoice: React.FC<{ of: keyof typeof CHOICES; off: boolean; onChange: (off: boolean) => Promise<void> }> = ({ of, off, onChange }) => {
  const { icon: Icon, title, hint } = CHOICES[of];
  const [saving, setSaving] = useState(false);
  const change = async () => { setSaving(true); try { await onChange(!off); } finally { setSaving(false); } };
  return (
    <div className={CARD}>
      <button
        type="button" role="switch" aria-checked={off} disabled={saving} onClick={() => void change()} {...{ [`data-chat-${of}-off`]: '' }}
        className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 cursor-pointer transition-colors hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 disabled:opacity-60 disabled:cursor-default"
      >
        <span className="w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300"><Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold">{title}</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</span>
        </span>
        <span aria-hidden="true" className={`w-11 h-6 shrink-0 p-0.5 flex rounded-full transition-colors ${off ? 'bg-[#064e3b] dark:bg-holyEmerald-600 justify-end' : 'bg-[#d6d3d1] dark:bg-obsidian-700 justify-start'}`}><span className="w-5 h-5 rounded-full bg-white shadow-xs" /></span>
      </button>
    </div>
  );
};

export interface ChatProfileProps {
  player: ChatPlayer;
  muted: boolean;
  mutedUntil?: string | null;
  pinned: boolean;
  /** Muting and pinning: a conversation that exists, on a server that has them. */
  canSetPrefs: boolean;
  theme: ChatTheme;
  onTheme: (theme: ChatTheme) => void;
  /** undefined: the images are hidden. */
  onImagesOff?: (off: boolean) => Promise<void>;
  imagesOff?: boolean;
  /** undefined: the voice messages are hidden. */
  onVoiceOff?: (off: boolean) => Promise<void>;
  voiceOff?: boolean;
  hasMessages: boolean;
  blocked: boolean;
  onClose: () => void;
  onMute: () => void;
  onPin: () => void;
  onSearch: () => void;
  /** The player's own profile in the game, over the chat. */
  onGameProfile: () => void;
  /** undefined: challenges are closed, or the two cannot write to each other. */
  onChallenge?: () => void;
  onBlock: () => void;
  onReport: () => void;
  onDelete: () => void;
}

/** The friend inside the chat, opened from the name or the picture: what can be done with this conversation. */
export const ChatProfile: React.FC<ChatProfileProps> = (p) => {
  const { player } = p;
  const copyId = async () => {
    if (await copyTextToClipboard(String(player.uniquePlayerId))) toast.success('نُسخ رقم اللاعب');
    else toast.error('تعذر النسخ');
  };
  return (
    <div role="dialog" aria-label={`معلومات المحادثة مع ${player.name}`} data-chat-profile className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <header className="shrink-0 h-[60px] px-3 flex items-center">
        <button type="button" onClick={p.onClose} aria-label="رجوع إلى المحادثة" className="w-10 h-10 rounded-full flex items-center justify-center text-[#1c1917] dark:text-regalGold-100 hover:bg-white dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
      </header>
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="pt-1 px-4 flex flex-col items-center text-center">
          <span className="w-28 h-28 p-1 rounded-full bg-gradient-to-br from-regalGold-300 via-regalGold-500 to-regalGold-300 shadow-lg">
            <span className="w-full h-full rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-4xl flex items-center justify-center border-[3px] border-[#fdfbf7] dark:border-obsidian-950">
              <PlayerAvatar avatarId={player.avatarId} name={player.name} />
            </span>
          </span>
          <h3 className="mt-3 max-w-full text-xl font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{player.name}</h3>
          {player.username && <p dir="ltr" className="mt-0.5 max-w-full truncate text-xs text-[#78716c] dark:text-regalGold-300/75">@{player.username}</p>}
          {(p.muted || p.blocked) && (
            <p className="mt-2 px-3 py-1 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-[#92400e] dark:text-amber-300">{p.blocked ? 'محظور من مراسلتك' : muteLabel(p.mutedUntil)}</p>
          )}
        </div>

        <div className="mt-5 px-4 max-w-lg mx-auto space-y-4">
          <div className="flex gap-2">
            <Quick icon={<CircleUserRound className="w-5 h-5" aria-hidden="true" />} label="بروفايل اللعبة" onClick={p.onGameProfile} />
            {p.onChallenge && <Quick icon={<Swords className="w-5 h-5" aria-hidden="true" />} label="تحدٍّ" onClick={p.onChallenge} />}
            {p.hasMessages && <Quick icon={<Search className="w-5 h-5" aria-hidden="true" />} label="بحث" onClick={p.onSearch} />}
            {p.canSetPrefs && (
              <>
                <Quick on={p.muted} icon={p.muted ? <BellOff className="w-5 h-5" aria-hidden="true" /> : <Bell className="w-5 h-5" aria-hidden="true" />} label={p.muted ? 'إلغاء الكتم' : 'كتم'} onClick={p.onMute} />
                <Quick on={p.pinned} icon={p.pinned ? <PinOff className="w-5 h-5" aria-hidden="true" /> : <Pin className="w-5 h-5" aria-hidden="true" />} label={p.pinned ? 'إلغاء التثبيت' : 'تثبيت'} onClick={p.onPin} />
              </>
            )}
          </div>

          <ThemeChoice theme={p.theme} onTheme={p.onTheme} />
          {p.onImagesOff && <ReceiveChoice of="images" off={Boolean(p.imagesOff)} onChange={p.onImagesOff} />}
          {p.onVoiceOff && <ReceiveChoice of="voice" off={Boolean(p.voiceOff)} onChange={p.onVoiceOff} />}

          <div className={CARD}>
            {player.uniquePlayerId && <Line icon={<Copy className="w-[18px] h-[18px]" aria-hidden="true" />} title="نسخ رقم اللاعب" hint={player.uniquePlayerId} onClick={() => void copyId()} />}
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
