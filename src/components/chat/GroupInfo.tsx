import React, { useState } from 'react';
import { ArrowRight, Ban, Bell, BellOff, BookOpen, ChevronDown, ChevronLeft, Crown, Eye, EyeOff, Flag, Link2, Loader2, Lock, LogOut, MessageSquareOff, Mic, MicOff, MoreVertical, Pencil, Pin, PinOff, Settings, Trash2, UserPlus } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appAlert, appConfirm } from '../../lib/appDialog';
import { chatStore, isMuted } from '../../lib/chatStore';
import { groupStore, type GroupInfo as Info, type GroupMember, type GroupSummary } from '../../lib/groupStore';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { Sheet } from '../profile/PlayerSafetySheets';
import { CARD, Line, Quick } from './ChatProfile';
import { muteLabel } from './chatFormat';
import { GroupGuide } from './GroupGuide';
import { GroupIcon } from './GroupIcon';
import { changeGroupPrefs } from './GroupRow';
import { MemberSheet } from './GroupManage';
import type { ReportTarget } from './GroupReports';
import { ROLE_LABEL, VOICE_FOR, membersLabel, requestsLabel } from './groupFormat';

/** The server holds the key: never called end-to-end. The name and the description are not encrypted. */
export const GROUP_PRIVACY = [
  'يُحفظ نص رسائل المجموعة مشفّراً بمفتاح لدى خادم متين، فلا يُقرأ من قاعدة البيانات مباشرة. اسم المجموعة ووصفها غير مشفّرين.',
  'يقرأ رسائلك كل الأعضاء، ومنهم من ليس صديقك. من ينضم لاحقاً لا يرى ما قبل انضمامه.',
  'لا تظهر الرسالة بعد شهرين من إرسالها، ثم تُحذف.',
  'إذا أبلغ عضو عن رسالة تصل إلى إدارة متين نسخة منها وحتى ثلاث رسائل قبلها وثلاث بعدها، وتُحذف النسخة بعد ستة أشهر من إغلاق البلاغ.',
].join(' ');
export const showGroupPrivacy = () => void appAlert(GROUP_PRIVACY, { title: 'خصوصية المجموعة', tone: 'info', confirmLabel: 'حسناً' });

const Avatar: React.FC<{ member: GroupMember }> = ({ member: { player } }) => (
  <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center border-[0.5px] border-[#e7e0cc]"><PlayerAvatar avatarId={player.avatarId} name={player.name} /></span>
);

/** The leader before leaving: gives the lead to somebody, or lets it pass by itself. */
export const LeaderLeaves: React.FC<{ others: GroupMember[]; busy: boolean; onLeave: () => void; onGive: (member: GroupMember) => void; onClose: () => void }> = ({ others, busy, onLeave, onGive, onClose }) => {
  const [choosing, setChoosing] = useState(false);
  return (
    <Sheet title={choosing ? 'اختر القائد الجديد' : 'مغادرة المجموعة'} icon={choosing ? <Crown className="w-4 h-4" aria-hidden="true" /> : <LogOut className="w-4 h-4" aria-hidden="true" />} onClose={onClose}>
      {choosing ? (
        <ul className="space-y-1.5">
          {others.map((m) => (
            <li key={m.player.id}>
              <button type="button" disabled={busy} onClick={() => onGive(m)} className="w-full min-h-14 px-3 py-2 flex items-center gap-3 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 text-right cursor-pointer disabled:opacity-50">
                <Avatar member={m} />
                <span className="flex-1 min-w-0 truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{m.player.name}</span>
                <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">{ROLE_LABEL[m.role]}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="mb-3 text-xs leading-relaxed text-[#57534e] dark:text-regalGold-300/80">أنت قائد المجموعة. اختر القائد الجديد قبل أن تغادر، أو غادر الآن فتنتقل القيادة تلقائياً إلى {others.some((m) => m.role === 'leader') ? 'القائد الذي عيّنته' : 'أقدم مشرف، وإن لم يوجد فإلى أقدم عضو'}.</p>
          <div className="space-y-2">
            <button type="button" disabled={busy} onClick={() => setChoosing(true)} className="w-full min-h-12 px-4 flex items-center justify-between rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50"><span>اختيار القائد ثم المغادرة</span><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy} onClick={onLeave} className="w-full min-h-12 px-4 flex items-center justify-between rounded-[12px] border-[0.5px] border-[#fca5a5] dark:border-rose-500/40 text-[#b91c1c] dark:text-rose-300 text-sm font-bold cursor-pointer disabled:opacity-50"><span>المغادرة الآن</span>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}</button>
          </div>
        </>
      )}
    </Sheet>
  );
};

/** The members the information of a group shows before "more" is pressed. */
export const MEMBERS_FIRST = 6;

/** Over the group, opened from its name. */
export const GroupInfo: React.FC<{ info: Info; group?: GroupSummary; me: number; onMute: () => void; onReport: (target: ReportTarget) => void; onBlock: (playerId: number) => void; onMember: (playerId: number) => void }> = ({ info, group, me, onMute, onReport, onBlock, onMember }) => {
  const app = useApp();
  const [leaving, setLeaving] = useState(false);
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [managing, setManaging] = useState<number | null>(null);
  const [allMembers, setAllMembers] = useState(false);
  const more = info.members.length - MEMBERS_FIRST;
  const managed = info.members.find((m) => m.player.id === managing);
  const id = info.groupId;
  const muted = isMuted(group);
  const others = info.members.filter((m) => m.player.id !== me);

  const leave = async () => {
    setBusy(true);
    const error = await groupStore.leave(id);
    // Left: this screen went with the group
    if (!error) return;
    setBusy(false);
    toast.error(error);
  };
  const askToLeave = async () => {
    if (info.role === 'leader' && info.owner !== false && others.length) { setLeaving(true); return; }
    const sure = await appConfirm(others.length ? 'لن ترى رسائل المجموعة بعد مغادرتك. إن عدت إليها ترى الجديد فقط.' : 'أنت العضو الوحيد. بمغادرتك تُحذف المجموعة ورسائلها.', {
      title: 'مغادرة المجموعة', tone: 'danger', confirmLabel: 'مغادرة', cancelLabel: 'إلغاء',
    });
    if (sure) await leave();
  };
  const give = async (member: GroupMember) => {
    const sure = await appConfirm(`تنتقل قيادة المجموعة إلى ${member.player.name}، ثم تغادرها أنت.`, { title: 'نقل القيادة والمغادرة', tone: 'danger', confirmLabel: 'نقل ومغادرة', cancelLabel: 'إلغاء' });
    if (!sure) return;
    setBusy(true);
    const error = await groupStore.transfer(id, member.player.id);
    if (error) { setBusy(false); toast.error(error); return; }
    await leave();
  };

  const destroy = async () => {
    const sure = await appConfirm(`تُحذف مجموعة "${info.name}" ورسائلها عند كل الأعضاء (${membersLabel(info.members.length)}). لا يمكن التراجع. إن أردت الخروج وحدك فاختر المغادرة.`, {
      title: 'حذف المجموعة نهائياً', tone: 'danger', confirmLabel: 'حذف المجموعة', cancelLabel: 'إلغاء',
    });
    if (!sure) return;
    setBusy(true);
    const error = await groupStore.destroy(id);
    if (!error) { toast.success('حُذفت المجموعة'); return; }
    setBusy(false);
    toast.error(error);
  };

  return (
    <div role="dialog" aria-label={`معلومات مجموعة ${info.name}`} data-group-info className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
      <header className="shrink-0 h-[60px] px-3 flex items-center">
        <button type="button" onClick={() => chatStore.openPanel(null)} aria-label="رجوع إلى المجموعة" className="w-10 h-10 rounded-full flex items-center justify-center text-[#1c1917] dark:text-regalGold-100 hover:bg-white dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
      </header>
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="pt-1 px-4 flex flex-col items-center text-center">
          <GroupIcon icon={info.icon} color={info.color} className="w-24 h-24 shadow-lg" />
          <h3 className="mt-3 max-w-full text-xl font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{info.name}</h3>
          <p className="mt-0.5 text-xs text-[#78716c] dark:text-regalGold-300/75">{membersLabel(info.members.length)}</p>
          {info.description && <p dir="auto" className="mt-3 max-w-lg text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere] text-[#57534e] dark:text-regalGold-200">{info.description}</p>}
          {info.suspended && <p data-group-suspended className="mt-3 px-4 py-2 max-w-lg rounded-[12px] bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] leading-relaxed text-[#92400e] dark:text-amber-300"><b className="block text-xs">موقوفة من الإدارة</b>لا يكتب فيها أحد ولا تتغير حتى تنتهي المراجعة. تستطيع قراءتها أو مغادرتها.</p>}
          {muted && <p className="mt-2 px-3 py-1 rounded-full bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-[#92400e] dark:text-amber-300">{muteLabel(group?.mutedUntil).replace('المحادثة', 'المجموعة')}</p>}
        </div>
        <div className="mt-5 px-4 max-w-lg mx-auto space-y-4">
          <div className="flex gap-2">
            {info.canAdd && <Quick icon={<UserPlus className="w-5 h-5" aria-hidden="true" />} label="إضافة" onClick={() => chatStore.openPanel('group-invite')} />}
            <Quick on={muted} icon={muted ? <BellOff className="w-5 h-5" aria-hidden="true" /> : <Bell className="w-5 h-5" aria-hidden="true" />} label={muted ? 'إلغاء الكتم' : 'كتم'} onClick={() => (muted ? void changeGroupPrefs(id, { mute: 'off' }) : onMute())} />
            <Quick on={Boolean(group?.pinned)} icon={group?.pinned ? <PinOff className="w-5 h-5" aria-hidden="true" /> : <Pin className="w-5 h-5" aria-hidden="true" />} label={group?.pinned ? 'إلغاء التثبيت' : 'تثبيت'} onClick={() => void changeGroupPrefs(id, { pinned: !group?.pinned })} />
            <Quick on={Boolean(group?.hidden)} icon={group?.hidden ? <Eye className="w-5 h-5" aria-hidden="true" /> : <EyeOff className="w-5 h-5" aria-hidden="true" />} label={group?.hidden ? 'إظهار' : 'إخفاء'} onClick={() => void changeGroupPrefs(id, { hidden: !group?.hidden })} />
          </div>
          {info.role !== 'member' && (
            <div className={CARD}>
              {info.canEdit && <Line icon={<Pencil className="w-[18px] h-[18px]" aria-hidden="true" />} title="تعديل المجموعة" hint="الاسم والوصف والشكل واللون." onClick={() => chatStore.openPanel('group-edit')} />}
              {info.canEdit && info.settings && <Line icon={<Settings className="w-[18px] h-[18px]" aria-hidden="true" />} title="إعدادات المجموعة" hint="من يكتب، ومن يدعو، والوضع البطيء." onClick={() => chatStore.openPanel('group-settings')} />}
              {info.canLink && <Line icon={<Link2 className="w-[18px] h-[18px]" aria-hidden="true" />} title="رابط الدعوة" hint="نسخه أو إيقافه أو تجديده." onClick={() => chatStore.openPanel('group-link')} />}
              {info.canLink && <Line icon={<UserPlus className="w-[18px] h-[18px]" aria-hidden="true" />} title="طلبات الانضمام" hint={info.requests ? `${requestsLabel(info.requests)} بانتظار الرد` : 'لا توجد طلبات الآن.'} onClick={() => chatStore.openPanel('group-requests')} />}
              <Line icon={<Ban className="w-[18px] h-[18px]" aria-hidden="true" />} title="المحظورون" onClick={() => chatStore.openPanel('group-banned')} />
            </div>
          )}
          {info.voice && (
            <div data-group-voice={info.voice} className={`${CARD} min-h-12 px-3.5 py-2.5 flex items-center gap-3 text-sm`}>
              {info.voice === 'none' ? <MicOff className="w-[18px] h-[18px] shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" /> : <Mic className="w-[18px] h-[18px] shrink-0 text-[#065f46] dark:text-holyEmerald-300" aria-hidden="true" />}
              <span className="flex-1 min-w-0 font-bold text-[#1c1917] dark:text-regalGold-100">الرسائل الصوتية</span>
              <span className="text-xs text-[#78716c] dark:text-regalGold-300/75">{VOICE_FOR[info.voice]}</span>
            </div>
          )}
          <section aria-label="الأعضاء">
            <h4 className="mb-1.5 px-1 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">الأعضاء</h4>
            <ul className={CARD}>
              {(allMembers ? info.members : info.members.slice(0, MEMBERS_FIRST)).map((m) => (
                <li key={m.player.id} className="flex items-center">
                  <button type="button" disabled={m.player.id === me} aria-haspopup="dialog" onClick={() => onMember(m.player.id)} className="flex-1 min-w-0 min-h-14 px-3.5 py-2 flex items-center gap-3 text-right cursor-pointer disabled:cursor-default hover:enabled:bg-[#faf8f2] dark:hover:enabled:bg-obsidian-850">
                    <Avatar member={m} />
                    <span className="flex-1 min-w-0 truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{m.player.name}{m.player.id === me && <span className="font-normal text-[#78716c] dark:text-regalGold-300/75"> (أنت)</span>}</span>
                    {m.mutedUntil && <MessageSquareOff role="img" aria-label="ممنوع من الكتابة" className="w-4 h-4 shrink-0 text-[#92400e] dark:text-amber-300" />}
                    <span data-group-role={m.role} className={`shrink-0 px-2 py-0.5 rounded-full inline-flex items-center gap-1 text-[10px] font-bold ${
                      m.role === 'leader' ? 'bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300' : m.role === 'admin' ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300' : 'text-[#78716c] dark:text-regalGold-300/75'
                    }`}>{m.role === 'leader' && <Crown className="w-3 h-3" aria-hidden="true" />}{ROLE_LABEL[m.role]}</span>
                  </button>
                  {m.player.id !== me && (
                    <button type="button" onClick={() => setManaging(m.player.id)} aria-haspopup="dialog" aria-label={`خيارات ${m.player.name}`} className="w-11 h-11 ml-1 shrink-0 rounded-full flex items-center justify-center text-[#78716c] dark:text-regalGold-300/75 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"><MoreVertical className="w-4 h-4" aria-hidden="true" /></button>
                  )}
                </li>
              ))}
              {more > 0 && (
                <li>
                  <button type="button" data-more-members onClick={() => setAllMembers(!allMembers)} aria-expanded={allMembers} className="w-full min-h-12 px-3.5 flex items-center justify-center gap-2 text-sm font-bold text-[#065f46] dark:text-holyEmerald-300 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
                    <span>{allMembers ? 'إظهار أقل' : `إظهار المزيد (${more})`}</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${allMembers ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                </li>
              )}
            </ul>
          </section>
          <div className={CARD}>
            <Line icon={<BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />} title="دليل المجموعات" hint="الأدوار، ومن يضيفك، والإبلاغ والمغادرة." onClick={() => setGuide(true)} />
            <Line icon={<Lock className="w-[18px] h-[18px]" aria-hidden="true" />} title="خصوصية المجموعة" hint="كيف تُحفظ الرسائل، ومن يقرؤها." onClick={showGroupPrivacy} />
            <Line icon={<Flag className="w-[18px] h-[18px]" aria-hidden="true" />} title="إبلاغ عن المجموعة" hint="عن اسمها أو وصفها أو شكلها أو ما يدور فيها." onClick={() => onReport({ about: { kind: 'group' }, name: info.name })} />
            <Line danger icon={<LogOut className="w-[18px] h-[18px]" aria-hidden="true" />} title="مغادرة المجموعة" onClick={() => { if (!busy) void askToLeave(); }} />
            {info.role === 'leader' && info.owner !== false && !info.suspended && <Line danger icon={<Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />} title="حذف المجموعة" hint="تُحذف مع رسائلها عند كل الأعضاء." onClick={() => { if (!busy) void destroy(); }} />}
          </div>
        </div>
      </div>
      {managed && <MemberSheet info={info} member={managed} me={me} blocked={(app.blockedPlayers || []).some((b: { id: number }) => b.id === managed.player.id)} onReport={onReport} onBlock={onBlock} onClose={() => setManaging(null)} />}
      {guide && <GroupGuide onClose={() => setGuide(false)} />}
      {leaving && <LeaderLeaves others={others} busy={busy} onLeave={() => void leave()} onGive={(m) => void give(m)} onClose={() => { if (!busy) setLeaving(false); }} />}
    </div>
  );
};
