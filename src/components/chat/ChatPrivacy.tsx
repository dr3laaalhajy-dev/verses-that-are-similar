import React, { useEffect, useState } from 'react';
import { CheckCheck, EyeOff, Loader2, Pencil, Radio } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { chatStore } from '../../lib/chatStore';
import { presenceStore, useOwnPrivacy, useOwnPrivacyStatus, usePresenceMode, type PrivacySetting } from '../../lib/presenceStore';
import { RetryButton } from './ChatList';
import { SettingGroup, SettingRow, SettingSheet, type SettingChoice } from './SettingRows';

export const PRIVACY_ROWS: ReadonlyArray<SettingChoice & { setting: PrivacySetting }> = [
  { setting: 'presence', Icon: Radio, title: 'متصل الآن وآخر ظهور', options: [{ value: 'shown', label: 'ظاهر', hint: 'يراها أصدقاؤك، وترى حالتهم.' }, { value: 'hidden', label: 'مخفي', hint: 'لا يراها أحد، ولا ترى حالة أصدقائك.' }] },
  { setting: 'typing', Icon: Pencil, title: 'يكتب الآن', options: [{ value: 'shown', label: 'ظاهر', hint: 'يرى صديقك أنك تكتب، وترى ذلك عنده.' }, { value: 'hidden', label: 'مخفي', hint: 'لا يظهر أنك تكتب، ولا ترى ذلك عند أصدقائك.' }] },
  { setting: 'read', Icon: CheckCheck, title: 'إشعار القراءة', options: [{ value: 'shown', label: 'ظاهر', hint: 'يعرف صديقك أنك قرأت رسالته، وتعرف ذلك عنه.' }, { value: 'hidden', label: 'مخفي', hint: 'لا يعرف أحد أنك قرأت، ولا تعرف ذلك عن غيرك.' }] },
];

/** The lines of the privacy, while the switch of SQL 60 is on. */
export const ChatPrivacy: React.FC<{ onOpen: (setting: PrivacySetting) => void }> = ({ onOpen }) => {
  const own = useOwnPrivacy();
  const status = useOwnPrivacyStatus();
  useEffect(() => { void presenceStore.loadOwn(); }, []);
  return (
    <SettingGroup title="الخصوصية" note="لا يظهر أي من هذه في المجموعات. ومن يلعب معك في غرفة يرى أنك فيها.">
      {own ? PRIVACY_ROWS.map(({ setting, Icon, title }) => (
        <SettingRow key={setting} data-privacy-setting={setting} Icon={Icon} title={title} value={own[setting] ? 'ظاهر' : 'مخفي'} onClick={() => onOpen(setting)} />
      )) : status === 'loading' ? (
        <div className="py-6 flex justify-center" role="status" aria-label="جاري تحميل إعدادات الخصوصية"><Loader2 className="w-6 h-6 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
      ) : (
        <div className="py-4 flex flex-col items-center gap-2 text-center">
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">تعذر تحميل إعدادات الخصوصية</p>
          <RetryButton onClick={() => void presenceStore.loadOwn()} />
        </div>
      )}
    </SettingGroup>
  );
};

/** The choices of one line. What is marked changes only after the server has saved it. */
export const PrivacySheet: React.FC<{ setting: PrivacySetting; onClose: () => void }> = ({ setting, onClose }) => {
  const own = useOwnPrivacy();
  const [busy, setBusy] = useState<string | number | null>(null);
  const choice = PRIVACY_ROWS.find((r) => r.setting === setting);
  if (!own || !choice) return null;
  const used = own[setting] ? 'shown' : 'hidden';
  const pick = async (value: string | number) => {
    if (busy !== null) return;
    if (value === used) { onClose(); return; }
    const shown = value === 'shown';
    if (setting === 'presence' && !shown && !(await appConfirm('لن يرى أصدقاؤك أنك متصل ولا آخر ظهورك، ولن ترى ذلك عندهم.', { title: 'إخفاء حالتك', confirmLabel: 'إخفاء', cancelLabel: 'إلغاء' }))) return;
    setBusy(value);
    const error = await presenceStore.set(setting, shown);
    setBusy(null);
    if (error) { toast.error(error); return; }
    // The conversation that is open, and the signs of its messages
    void chatStore.poll();
    onClose();
  };
  return <SettingSheet choice={choice} value={used} busy={busy} onPick={(value) => void pick(value)} onClose={() => { if (busy === null) onClose(); }} />;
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
