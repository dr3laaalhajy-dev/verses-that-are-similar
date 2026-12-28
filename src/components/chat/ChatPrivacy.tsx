import React, { useEffect, useState } from 'react';
import { CheckCheck, EyeOff, Loader2, Pencil, Radio } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { chatStore } from '../../lib/chatStore';
import { presenceStore, useOwnPrivacy, useOwnPrivacyStatus, usePresenceMode, type PrivacySetting } from '../../lib/presenceStore';
import { RetryButton } from './ChatList';

export const PRIVACY_ROWS: ReadonlyArray<{ setting: PrivacySetting; Icon: typeof Radio; title: string; shown: string; hidden: string }> = [
  { setting: 'presence', Icon: Radio, title: 'متصل الآن وآخر ظهور', shown: 'يراها أصدقاؤك، وترى حالتهم.', hidden: 'لا يراها أحد، ولا ترى حالة أصدقائك.' },
  { setting: 'typing', Icon: Pencil, title: 'يكتب الآن', shown: 'يرى صديقك أنك تكتب، وترى ذلك عنده.', hidden: 'لا يظهر أنك تكتب، ولا ترى ذلك عند أصدقائك.' },
  { setting: 'read', Icon: CheckCheck, title: 'إشعار القراءة', shown: 'يعرف صديقك أنك قرأت رسالته، وتعرف ذلك عنه.', hidden: 'لا يعرف أحد أنك قرأت، ولا تعرف ذلك عن غيرك.' },
];

/** The first part of the settings of the chat, while the switch of SQL 60 is on. A button moves only after the server has saved it. */
export const ChatPrivacy: React.FC = () => {
  const own = useOwnPrivacy();
  const status = useOwnPrivacyStatus();
  const [busy, setBusy] = useState<PrivacySetting | null>(null);
  useEffect(() => { void presenceStore.loadOwn(); }, []);
  const toggle = async (setting: PrivacySetting) => {
    if (!own || busy) return;
    const shown = !own[setting];
    if (setting === 'presence' && !shown && !(await appConfirm('لن يرى أصدقاؤك أنك متصل ولا آخر ظهورك، ولن ترى ذلك عندهم.', { title: 'إخفاء حالتك', confirmLabel: 'إخفاء', cancelLabel: 'إلغاء' }))) return;
    setBusy(setting);
    const error = await presenceStore.set(setting, shown);
    setBusy(null);
    if (error) { toast.error(error); return; }
    // The conversation that is open, and the signs of its messages
    void chatStore.poll();
  };
  return (
    <section data-chat-privacy aria-labelledby="chat-privacy" className="mb-5">
      <h3 id="chat-privacy" className="mb-2.5 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">الخصوصية</h3>
      {own ? (
        <div className="rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
          {PRIVACY_ROWS.map(({ setting, Icon, title, shown, hidden }) => (
            <button key={setting} type="button" role="switch" aria-checked={own[setting]} aria-busy={busy === setting} disabled={busy !== null} data-privacy-setting={setting} onClick={() => void toggle(setting)}
              className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right cursor-pointer disabled:cursor-default"
            >
              <Icon className="w-[18px] h-[18px] shrink-0 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{title}</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{own[setting] ? shown : hidden}</span>
              </span>
              {busy === setting && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />}
              <span aria-hidden="true" className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${own[setting] ? 'bg-[#064e3b] dark:bg-holyEmerald-600' : 'bg-[#d6d3d1] dark:bg-obsidian-700'}`}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all" style={own[setting] ? { left: 2 } : { right: 2 }} />
              </span>
            </button>
          ))}
        </div>
      ) : status === 'loading' ? (
        <div className="py-6 flex justify-center" role="status" aria-label="جاري تحميل إعدادات الخصوصية"><Loader2 className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
      ) : (
        <div className="py-4 flex flex-col items-center gap-2 text-center">
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">تعذر تحميل إعدادات الخصوصية</p>
          <RetryButton onClick={() => void presenceStore.loadOwn()} />
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">لا يظهر أي من هذه في المجموعات. ومن يلعب معك في غرفة يرى أنك فيها.</p>
    </section>
  );
};

/** Where the friends are listed, for a player who hides their own state: why no states are there, and the way to the setting. */
export const HiddenStateNote: React.FC = () => {
  const mode = usePresenceMode();
  const own = useOwnPrivacy();
  if (mode !== 'server' || own?.presence !== false) return null;
  return (
    <div data-hidden-state className="shrink-0 mx-3 my-2 px-3 py-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center gap-2 text-[11px] text-[#57534e] dark:text-regalGold-300/85">
      <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="flex-1">أخفيت حالتك، فلا تظهر لك حالة أصدقائك.</span>
      <button type="button" onClick={() => chatStore.openPanel('settings')} className="min-h-8 px-2 shrink-0 font-bold text-[#065f46] dark:text-holyEmerald-400 cursor-pointer">الإعداد</button>
    </div>
  );
};
