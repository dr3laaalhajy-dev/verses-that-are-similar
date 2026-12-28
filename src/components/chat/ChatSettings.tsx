import React, { useEffect, useState } from 'react';
import { Ban, Bell, BookOpen, Flag, Loader2, UserPlus } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { groupStore, useGroups, type WhoCanAdd } from '../../lib/groupStore';
import { chatStore } from '../../lib/chatStore';
import { usePresenceMode, type PrivacySetting } from '../../lib/presenceStore';
import { EmptyChat, RetryButton } from './ChatList';
import { ChatPrivacy, PrivacySheet } from './ChatPrivacy';
import { Line } from './ChatProfile';
import { GroupGuide } from './GroupGuide';
import { ScreenHeader } from './NewChat';
import { SETTINGS_BODY, SettingGroup, SettingRow, SettingSheet, type SettingChoice } from './SettingRows';

export const WHO_CAN_ADD: ReadonlyArray<{ value: WhoCanAdd; label: string; hint: string }> = [
  { value: 'ask', label: 'اطلب إذني', hint: 'تصلك دعوة، ولا تنضم إلا إذا قبلتها.' },
  { value: 'friends', label: 'أصدقائي مباشرة', hint: 'يضيفك صديقك فوراً. وإن خرجت من مجموعة تصلك دعوة إليها بدل الإضافة خلال 90 يوماً.' },
  { value: 'anyone', label: 'أي أحد مباشرة', hint: 'يضيفك أي لاعب فوراً ولو لم يكن صديقك. من تحظره لا يستطيع.' },
  { value: 'nobody', label: 'لا أحد', hint: 'لا تصلك دعوات جديدة.' },
];

type GroupChoice = 'notify' | 'add';
export const GROUP_CHOICES: Readonly<Record<GroupChoice, SettingChoice>> = {
  notify: { Icon: Bell, title: 'إشعارات المجموعات', hint: 'الرسائل الجديدة والدعوات وطلبات الانضمام. لا يظهر نص الرسالة ولا اسم مرسلها.', options: [{ value: 'on', label: 'مفعّلة' }, { value: 'off', label: 'متوقفة' }] },
  add: { Icon: UserPlus, title: 'من يستطيع إضافتي إلى مجموعة', options: WHO_CAN_ADD },
};

/** In place of the list of the chats, with the look of the settings of a group: the privacy of the private chats, then what is of the groups. Each only while it is shown. */
export const ChatSettings: React.FC = () => {
  const { on } = useGroups();
  const hasPrivacy = usePresenceMode() === 'server';
  const [privacy, setPrivacy] = useState<PrivacySetting | null>(null);
  const [choice, setChoice] = useState<GroupChoice | null>(null);
  const [guide, setGuide] = useState(false);
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <div className="shrink-0 bg-white dark:bg-obsidian-900"><ScreenHeader title="إعدادات الشات" /></div>
      <div className={SETTINGS_BODY}>
        <div className="max-w-lg mx-auto space-y-5">
          {hasPrivacy && <ChatPrivacy onOpen={setPrivacy} />}
          {on && <GroupChoices onOpen={setChoice} onGuide={() => setGuide(true)} />}
        </div>
      </div>
      {hasPrivacy && privacy && <PrivacySheet setting={privacy} onClose={() => setPrivacy(null)} />}
      {on && choice && <GroupChoiceSheet name={choice} onClose={() => setChoice(null)} />}
      {on && guide && <GroupGuide onClose={() => setGuide(false)} />}
    </div>
  );
};

const GroupChoices: React.FC<{ onOpen: (name: GroupChoice) => void; onGuide: () => void }> = ({ onOpen, onGuide }) => {
  const { whoCanAdd, notify, invitesStatus } = useGroups();
  useEffect(() => { void groupStore.loadInvites(); }, []);
  if (!whoCanAdd) return invitesStatus === 'error'
    ? <EmptyChat title="تعذر تحميل الإعدادات"><RetryButton onClick={() => void groupStore.loadInvites()} /></EmptyChat>
    : <div className="py-6 flex justify-center" role="status" aria-label="جاري تحميل الإعدادات"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>;
  const now: Record<GroupChoice, string | undefined> = { notify: notify ? 'مفعّلة' : 'متوقفة', add: WHO_CAN_ADD.find((o) => o.value === whoCanAdd)?.label };
  const row = (name: GroupChoice) => <SettingRow data-chat-setting={name} Icon={GROUP_CHOICES[name].Icon} title={GROUP_CHOICES[name].title} value={now[name]} onClick={() => onOpen(name)} />;
  return (
    <>
      <SettingGroup title="المجموعات">
        {notify !== null && row('notify')}
        {row('add')}
      </SettingGroup>
      <SettingGroup title="المساعدة والأمان">
        <Line icon={<BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />} title="دليل المجموعات" hint="الأدوار، ومن يضيفك، والإبلاغ والمغادرة." onClick={onGuide} />
        <Line icon={<Ban className="w-[18px] h-[18px]" aria-hidden="true" />} title="اللاعبون المحظورون" hint="من حظرته من ملفه أو من الشات." onClick={() => chatStore.openPanel('blocked')} />
        <Line icon={<Flag className="w-[18px] h-[18px]" aria-hidden="true" />} title="إبلاغ عن مجموعة سابقة" hint="خلال ثلاثة أيام من خروجك منها." onClick={() => chatStore.openPanel('group-past')} />
      </SettingGroup>
    </>
  );
};

const GroupChoiceSheet: React.FC<{ name: GroupChoice; onClose: () => void }> = ({ name, onClose }) => {
  const { whoCanAdd, notify } = useGroups();
  const [busy, setBusy] = useState<string | number | null>(null);
  const used = name === 'add' ? whoCanAdd : notify === null ? null : notify ? 'on' : 'off';
  if (!used) return null;
  const pick = async (value: string | number) => {
    if (busy !== null) return;
    if (value === used) { onClose(); return; }
    setBusy(value);
    const error = name === 'add' ? await groupStore.setWhoCanAdd(value as WhoCanAdd) : await groupStore.setNotify(value === 'on');
    setBusy(null);
    if (error) toast.error(error); else onClose();
  };
  return <SettingSheet choice={GROUP_CHOICES[name]} value={used} busy={busy} onPick={(value) => void pick(value)} onClose={() => { if (busy === null) onClose(); }} />;
};
