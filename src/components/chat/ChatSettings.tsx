import React, { useEffect, useState } from 'react';
import { Ban, BookOpen, Check, Flag, Loader2 } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { groupStore, useGroups, type WhoCanAdd } from '../../lib/groupStore';
import { chatStore } from '../../lib/chatStore';
import { usePresenceMode } from '../../lib/presenceStore';
import { EmptyChat, RetryButton } from './ChatList';
import { ChatPrivacy } from './ChatPrivacy';
import { CARD, Line } from './ChatProfile';
import { GroupGuide } from './GroupGuide';
import { ScreenHeader } from './NewChat';

export const WHO_CAN_ADD: ReadonlyArray<{ value: WhoCanAdd; label: string; hint: string }> = [
  { value: 'ask', label: 'اطلب إذني', hint: 'تصلك دعوة، ولا تنضم إلا إذا قبلتها.' },
  { value: 'friends', label: 'أصدقائي مباشرة', hint: 'يضيفك صديقك فوراً. وإن خرجت من مجموعة تصلك دعوة إليها بدل الإضافة خلال 90 يوماً.' },
  { value: 'anyone', label: 'أي أحد مباشرة', hint: 'يضيفك أي لاعب فوراً ولو لم يكن صديقك. من تحظره لا يستطيع.' },
  { value: 'nobody', label: 'لا أحد', hint: 'لا تصلك دعوات جديدة.' },
];

/** In place of the list of the chats: the privacy of the private chats, then what is of the groups. Each only while it is shown. */
export const ChatSettings: React.FC = () => {
  const { on } = useGroups();
  const hasPrivacy = usePresenceMode() === 'server';
  return (
    <>
      <ScreenHeader title="إعدادات الشات" />
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 flex flex-col">
        {hasPrivacy && <ChatPrivacy />}
        {on && <GroupChoices />}
      </div>
    </>
  );
};

const GroupChoices: React.FC = () => {
  const { whoCanAdd, notify, invitesStatus } = useGroups();
  const [guide, setGuide] = useState(false);
  useEffect(() => { void groupStore.loadInvites(); }, []);
  const choose = async (value: WhoCanAdd) => {
    if (value === whoCanAdd) return;
    const error = await groupStore.setWhoCanAdd(value);
    if (error) toast.error(error);
  };
  const toggle = async () => {
    const error = await groupStore.setNotify(!notify);
    if (error) toast.error(error);
  };
  return (
    <>
      {!whoCanAdd ? invitesStatus === 'error'
        ? <EmptyChat title="تعذر تحميل الإعدادات"><RetryButton onClick={() => void groupStore.loadInvites()} /></EmptyChat>
        : <div className="flex-1 flex items-center justify-center" role="status" aria-label="جاري تحميل الإعدادات"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div> : (
        <div>
          {notify !== null && (
            <button type="button" role="switch" aria-checked={notify} data-group-notify onClick={() => void toggle()}
              className="mb-5 w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right cursor-pointer"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-[#1c1917] dark:text-regalGold-100">إشعارات المجموعات</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">الرسائل الجديدة والدعوات وطلبات الانضمام. لا يظهر نص الرسالة ولا اسم مرسلها.</span>
              </span>
              <span aria-hidden="true" className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${notify ? 'bg-[#064e3b] dark:bg-holyEmerald-600' : 'bg-[#d6d3d1] dark:bg-obsidian-700'}`}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all" style={notify ? { left: 2 } : { right: 2 }} />
              </span>
            </button>
          )}
          <h3 id="who-can-add" className="mb-2.5 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">من يستطيع إضافتي إلى مجموعة</h3>
          <div role="radiogroup" aria-labelledby="who-can-add" className="space-y-2">
            {WHO_CAN_ADD.map(({ value, label, hint }) => {
              const on = value === whoCanAdd;
              return (
                <button
                  key={value} type="button" role="radio" aria-checked={on} onClick={() => void choose(value)}
                  className={`w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 rounded-[14px] border-[1.5px] text-right cursor-pointer transition-colors ${
                    on ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400' : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20'
                  }`}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{label}</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{hint}</span>
                  </span>
                  <span aria-hidden="true" className={`w-5 h-5 shrink-0 rounded-full border-[1.5px] flex items-center justify-center ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'border-[#a8a29e] dark:border-regalGold-300/50'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
                </button>
              );
            })}
          </div>
          <div className={`mt-5 ${CARD}`}>
            <Line icon={<BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />} title="دليل المجموعات" hint="الأدوار، ومن يضيفك، والإبلاغ والمغادرة." onClick={() => setGuide(true)} />
            <Line icon={<Ban className="w-[18px] h-[18px]" aria-hidden="true" />} title="اللاعبون المحظورون" hint="من حظرته من ملفه أو من الشات." onClick={() => chatStore.openPanel('blocked')} />
            <Line icon={<Flag className="w-[18px] h-[18px]" aria-hidden="true" />} title="إبلاغ عن مجموعة سابقة" hint="خلال ثلاثة أيام من خروجك منها." onClick={() => chatStore.openPanel('group-past')} />
          </div>
        </div>
      )}
      {guide && <GroupGuide onClose={() => setGuide(false)} />}
    </>
  );
};
