import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Bell, BookOpen, CircleHelp, Flag, Loader2, UserPlus } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { groupStore, useGroups, type WhoCanAdd } from '../../lib/groupStore';
import { chatStore } from '../../lib/chatStore';
import { MATIN_CHAT_GUIDE, MATIN_CHAT_GUIDE_BUTTON } from '../../content/guide/matinChat';
import { usePresenceMode } from '../../lib/presenceStore';
import { GuideModal } from '../guide/GuideModal';
import { EmptyChat, RetryButton } from './ChatList';
import { ChatPrivacy } from './ChatPrivacy';
import { Line } from './ChatProfile';
import { GroupGuide } from './GroupGuide';
import { ScreenHeader } from './NewChat';
import { SETTINGS_BODY, SettingGroup, SettingRow, SettingSheet, SettingSwitch, TONES, type SettingChoice } from './SettingRows';

export const WHO_CAN_ADD: ReadonlyArray<{ value: WhoCanAdd; label: string; hint: string }> = [
  { value: 'ask', label: 'اطلب إذني', hint: 'تصلك دعوة، ولا تنضم إلا إذا قبلتها.' },
  { value: 'friends', label: 'أصدقائي مباشرة', hint: 'يضيفك صديقك فوراً. وإن خرجت من مجموعة تصلك دعوة إليها بدل الإضافة خلال 90 يوماً.' },
  { value: 'anyone', label: 'أي أحد مباشرة', hint: 'يضيفك أي لاعب فوراً ولو لم يكن صديقك. من تحظره لا يستطيع.' },
  { value: 'nobody', label: 'لا أحد', hint: 'لا تصلك دعوات جديدة.' },
];

export const ADD_CHOICE: SettingChoice = { Icon: UserPlus, title: 'من يستطيع إضافتي إلى مجموعة', options: WHO_CAN_ADD };

/** In place of the list of the chats, with the look of the settings of a group: the privacy of the private chats, then what is of the groups. Each only while it is shown. The whole guide of the chat is last. */
export const ChatSettings: React.FC = () => {
  const { on } = useGroups();
  const hasPrivacy = usePresenceMode() === 'server';
  const [adding, setAdding] = useState(false);
  const [guide, setGuide] = useState(false);
  const [chatGuide, setChatGuide] = useState(false);
  const closeChatGuide = useCallback(() => setChatGuide(false), []);
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <div className="shrink-0 bg-white dark:bg-obsidian-900"><ScreenHeader title="إعدادات الشات" /></div>
      <div className={SETTINGS_BODY}>
        <div className="max-w-lg mx-auto space-y-5">
          {hasPrivacy && <ChatPrivacy />}
          {on && <GroupChoices onAdd={() => setAdding(true)} onGuide={() => setGuide(true)} />}
          <SettingGroup title="الدليل">
            <Line tone={TONES.green} icon={<CircleHelp className="w-[18px] h-[18px]" aria-hidden="true" />} title={MATIN_CHAT_GUIDE_BUTTON} hint="المحادثات والمجموعات والخصوصية، خطوة بخطوة." onClick={() => setChatGuide(true)} />
          </SettingGroup>
        </div>
      </div>
      {on && adding && <WhoCanAddSheet onClose={() => setAdding(false)} />}
      {on && guide && <GroupGuide onClose={() => setGuide(false)} />}
      <GuideModal isOpen={chatGuide} onClose={closeChatGuide} topic={MATIN_CHAT_GUIDE} />
    </div>
  );
};

const GroupChoices: React.FC<{ onAdd: () => void; onGuide: () => void }> = ({ onAdd, onGuide }) => {
  const { whoCanAdd, notify, invitesStatus } = useGroups();
  const [busy, setBusy] = useState(false);
  useEffect(() => { void groupStore.loadInvites(); }, []);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    const error = await groupStore.setNotify(!notify);
    setBusy(false);
    if (error) toast.error(error);
  };
  if (!whoCanAdd) return invitesStatus === 'error'
    ? <EmptyChat title="تعذر تحميل الإعدادات"><RetryButton onClick={() => void groupStore.loadInvites()} /></EmptyChat>
    : <div className="py-6 flex justify-center" role="status" aria-label="جاري تحميل الإعدادات"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>;
  return (
    <>
      <SettingGroup title="المجموعات">
        {notify !== null && <SettingSwitch data-chat-setting="notify" Icon={Bell} tone="pink" title="إشعارات المجموعات" hint="الرسائل الجديدة والدعوات وطلبات الانضمام. لا يظهر نص الرسالة ولا اسم مرسلها." on={notify} busy={busy} onClick={() => void toggle()} />}
        <SettingRow data-chat-setting="add" Icon={ADD_CHOICE.Icon} tone="cyan" title={ADD_CHOICE.title} value={WHO_CAN_ADD.find((o) => o.value === whoCanAdd)?.label} onClick={onAdd} />
      </SettingGroup>
      <SettingGroup title="المساعدة والأمان">
        <Line tone={TONES.orange} icon={<BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />} title="دليل المجموعات" hint="الأدوار، ومن يضيفك، والإبلاغ والمغادرة." onClick={onGuide} />
        <Line tone={TONES.red} icon={<Ban className="w-[18px] h-[18px]" aria-hidden="true" />} title="اللاعبون المحظورون" hint="من حظرته من ملفه أو من الشات." onClick={() => chatStore.openPanel('blocked')} />
        <Line tone={TONES.slate} icon={<Flag className="w-[18px] h-[18px]" aria-hidden="true" />} title="إبلاغ عن مجموعة سابقة" hint="خلال ثلاثة أيام من خروجك منها." onClick={() => chatStore.openPanel('group-past')} />
      </SettingGroup>
    </>
  );
};

const WhoCanAddSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { whoCanAdd } = useGroups();
  const [busy, setBusy] = useState<string | number | null>(null);
  if (!whoCanAdd) return null;
  const pick = async (value: string | number) => {
    if (busy !== null) return;
    if (value === whoCanAdd) { onClose(); return; }
    setBusy(value);
    const error = await groupStore.setWhoCanAdd(value as WhoCanAdd);
    setBusy(null);
    if (error) toast.error(error); else onClose();
  };
  return <SettingSheet choice={ADD_CHOICE} value={whoCanAdd} busy={busy} onPick={(value) => void pick(value)} onClose={() => { if (busy === null) onClose(); }} />;
};
