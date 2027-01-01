/** Reporting in a group, the groups the player is out of since less than three days, and who the player blocked. */
import React, { useEffect, useState } from 'react';
import { ChevronLeft, Flag, Loader2, MessageCircle } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { chatStore, useChat, type ChatPlayer } from '../../lib/chatStore';
import { groupStore, type PastGroup, type PastGroupPage, type ReportAbout } from '../../lib/groupStore';
import { REPORT_REASON_OPTIONS, unblockPlayer, type BlockedPlayer, type ReportReason } from '../../lib/playerBlocks';
import { MESSAGE_REASONS, MESSAGE_REPORT_REASONS, ReportPlayerForm, Sheet, aboutOf, type MessageAbout } from '../profile/PlayerSafetySheets';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { EmptyChat, RetryButton } from './ChatList';
import { timeLabel, untilLabel } from './chatFormat';
import { GroupIcon } from './GroupIcon';
import { NOTE, PanelWait, useLoaded } from './GroupManage';
import { GroupTitle, ROWS, ScreenHeader } from './NewChat';
import { nameOf } from './groupFormat';

export type ReportTarget = { about: ReportAbout; name: string; text?: string; /** A message that is an image or a voice message, or deleted and may have been one. */ of?: MessageAbout };
const GROUP_REASONS: ReadonlyArray<{ value: ReportReason; label: string }> = [
  { value: 'offensive_name', label: 'اسم أو وصف مسيء' }, { value: 'offensive_behavior', label: 'محتوى مسيء' }, { value: 'other', label: 'أخرى' },
];
/** What reaches the administration, said before it is sent. */
export const REPORT_WORDS: Record<ReportAbout['kind'], { title: string; note: string; reasons: ReadonlyArray<{ value: ReportReason; label: string }> }> = {
  message: { title: 'إبلاغ عن رسالة', reasons: MESSAGE_REASONS, note: 'تصل إلى الإدارة هذه الرسالة وحتى ثلاث رسائل قبلها وثلاث بعدها، ولا ترى بقية المحادثة. لا يعرف أحد في المجموعة أنك أبلغت.' },
  member: { title: 'إبلاغ عن عضو', reasons: REPORT_REASON_OPTIONS, note: 'لا تصل رسائله مع هذا البلاغ. إن كانت المشكلة في كلامه فأبلغ عن الرسالة نفسها من خياراتها. لا يعرف أحد في المجموعة أنك أبلغت.' },
  group: { title: 'إبلاغ عن المجموعة', reasons: GROUP_REASONS, note: 'يصل إلى الإدارة اسم المجموعة ووصفها وشكلها وأسماء أعضائها، بلا رسائلها. لا يعرف أحد في المجموعة أنك أبلغت.' },
};
const IMAGE_WORDS = { title: 'إبلاغ عن صورة', note: 'تصل إلى الإدارة نسخة من هذه الصورة وحتى ثلاث رسائل قبلها وثلاث بعدها، ولا ترى بقية المحادثة ولا الصور الأخرى. لا يعرف أحد في المجموعة أنك أبلغت.' };

const VOICE_WORDS = { title: 'إبلاغ عن رسالة صوتية', note: 'تصل إلى الإدارة نسخة من هذه الرسالة الصوتية وحتى ثلاث رسائل قبلها وثلاث بعدها، ولا تسمع الإدارة الرسائل الصوتية الأخرى ولا ترى بقية المحادثة. لا يعرف أحد في المجموعة أنك أبلغت.' };

export const GroupReportSheet: React.FC<{ groupId: number; target: ReportTarget; onClose: () => void }> = ({ groupId, target: { about, name, text, of }, onClose }) => {
  const { title, note, reasons } = { ...REPORT_WORDS[about.kind], ...(of ? { reasons: MESSAGE_REPORT_REASONS[of] } : {}), ...(of === 'image' ? IMAGE_WORDS : of === 'voice' ? VOICE_WORDS : {}) };
  return (
    <Sheet title={title} icon={<Flag className="w-4 h-4 text-[#b91c1c] dark:text-rose-300" aria-hidden="true" />} onClose={onClose}>
      <p className="mb-2 text-sm font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{name}</p>
      {text !== undefined && <blockquote dir="auto" className="mb-2 max-h-24 overflow-y-auto px-3 py-2 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs leading-relaxed text-[#1c1917] dark:text-regalGold-100 whitespace-pre-wrap break-words">{text}</blockquote>}
      <p className={`mb-3 ${NOTE}`}>{note}</p>
      <ReportPlayerForm target={{ id: 0, name }} reasons={reasons} submit={(reason, words) => groupStore.report(groupId, about, reason, words)} onClose={onClose} />
    </Sheet>
  );
};
/** In place of the words of a deleted message. */
export const DELETED_TEXT = 'رسالة محذوفة. إن بقيت نسختها لدى الخادم تصل إلى الإدارة مع بلاغك.';

const HOW: Record<PastGroup['how'], string> = { left: 'غادرتها', removed: 'أُزلت منها', deleted: 'حُذفت' };
const LINE = 'w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850';

const Past: React.FC<{ group: PastGroup; onBack: () => void }> = ({ group, onBack }) => {
  const { found, error, reload } = useLoaded<PastGroupPage>(() => groupStore.loadPastGroup(group.groupId), group.groupId);
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const { images, voice } = useChat();
  const members = found ? Object.values(found.players) : [];
  return (
    <>
      <ScreenHeader title={group.name} onBack={onBack} />
      {error ? <EmptyChat title="تعذر فتح المجموعة" hint={error}><RetryButton onClick={reload} /></EmptyChat> : !found ? <PanelWait label="جاري تحميل الرسائل" /> : (
        <div data-group-past-open className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <p className={`px-3.5 py-3 ${NOTE}`}>{HOW[group.how]}. يمكنك الإبلاغ حتى {untilLabel(group.until)}. اختر ما تريد الإبلاغ عنه.</p>
          <button type="button" onClick={() => setTarget({ about: { kind: 'group' }, name: group.name })} className={`${LINE} text-sm font-bold text-[#b91c1c] dark:text-rose-300`}><Flag className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="flex-1">إبلاغ عن المجموعة نفسها</span></button>
          <GroupTitle>آخر الرسائل التي رأيتها</GroupTitle>
          {found.messages.length === 0 ? <p className={`px-3.5 py-3 ${NOTE}`}>لا توجد رسائل من غيرك.</p> : (
            <ul className={ROWS}>
              {found.messages.map((m) => (
                <li key={m.seq}>
                  <button type="button" data-past-message={m.seq} onClick={() => setTarget({ about: { kind: 'message', seq: m.seq }, name: nameOf(found.players, m.senderId), text: m.deleted ? DELETED_TEXT : m.body, of: aboutOf(m, Boolean(images), Boolean(voice)) })} className={LINE}>
                    <MessageCircle className="w-4 h-4 shrink-0 text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline justify-between gap-2 text-[11px] text-[#78716c] dark:text-regalGold-300/75"><span className="truncate font-bold">{nameOf(found.players, m.senderId)}</span><span className="shrink-0 tabular-nums">{timeLabel(m.createdAt)}</span></span>
                      <span dir="auto" className="mt-0.5 block text-xs leading-relaxed line-clamp-2 [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{m.deleted ? 'حُذفت هذه الرسالة' : m.body}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {members.length > 0 && (
            <>
              <GroupTitle>الأعضاء</GroupTitle>
              <ul className={ROWS}>
                {members.map((p) => (
                  <li key={p.id}>
                    <button type="button" data-past-member={p.id} onClick={() => setTarget({ about: { kind: 'member', playerId: p.id }, name: p.name })} className={LINE}>
                      <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden bg-[#064e3b] dark:bg-holyEmerald-600 text-white font-bold text-sm flex items-center justify-center"><PlayerAvatar avatarId={p.avatarId} name={p.name} /></span>
                      <span className="flex-1 min-w-0 truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {target && <GroupReportSheet groupId={group.groupId} target={target} onClose={() => setTarget(null)} />}
    </>
  );
};

/** In place of the list, from the settings of the chat. */
export const PastGroups: React.FC = () => {
  const { found, error, reload } = useLoaded<PastGroup[]>(() => groupStore.loadPast(), 0);
  const [open, setOpen] = useState<PastGroup | null>(null);
  if (open) return <Past group={open} onBack={() => setOpen(null)} />;
  return (
    <>
      <ScreenHeader title="إبلاغ عن مجموعة سابقة" onBack={() => chatStore.openPanel('settings')} />
      {error ? <EmptyChat title="تعذر تحميل القائمة" hint={error}><RetryButton onClick={reload} /></EmptyChat> : !found ? <PanelWait label="جاري تحميل المجموعات" />
        : found.length === 0 ? <EmptyChat title="لا توجد مجموعات" hint="تظهر هنا المجموعة ثلاثة أيام بعد مغادرتها أو إزالتك منها أو حذفها." /> : (
          <ul data-group-past className={`custom-scrollbar flex-1 min-h-0 overflow-y-auto ${ROWS}`}>
            {found.map((g) => (
              <li key={g.groupId}>
                <button type="button" onClick={() => setOpen(g)} className={LINE}>
                  <GroupIcon icon={g.icon} color={g.color} />
                  <span className="flex-1 min-w-0"><span className="block truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{g.name}</span><span className={`block ${NOTE}`}>{HOW[g.how]}، حتى {untilLabel(g.until)}</span></span>
                  <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
    </>
  );
};

/** In place of the list, from the settings of the chat: both blocks there are, each taken back with its own route. */
export const BlockedInChat: React.FC = () => {
  const app = useApp();
  const { blockedIds, conversations } = useChat();
  const [ready, setReady] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  useEffect(() => {
    let here = true;
    void Promise.resolve(app.refreshBlockedPlayers?.()).finally(() => { if (here) setReady(true); });
    return () => { here = false; };
  }, []);
  const everywhere: BlockedPlayer[] = app.blockedPlayers || [];
  const inChat = blockedIds.filter((id) => !everywhere.some((p) => p.id === id)).map((id) => {
    const known: ChatPlayer | undefined = conversations.find((c) => c.player.id === id)?.player ?? (app.friends || []).find((f: any) => Number(f.id) === id);
    return { id, name: known?.name || 'صديق', username: known?.username || '' };
  });
  const forgive = async (p: { id: number; name: string }, chatOnly: boolean) => {
    const text = chatOnly ? `تصلك رسائل ${p.name} في الشات من جديد.` : `يستطيع ${p.name} أن يرسل لك طلبات الصداقة والدعوات، وترى رسائله في المجموعات. الصداقة لا تعود وحدها.`;
    if (!(await appConfirm(text, { title: 'إلغاء الحظر', confirmLabel: 'إلغاء الحظر', cancelLabel: 'رجوع' }))) return;
    setBusyId(p.id);
    const r = chatOnly ? await chatStore.setBlocked(p.id, false) : await unblockPlayer(p.id);
    setBusyId(null);
    const error = typeof r === 'string' ? r : r === null || r.ok ? null : r.message;
    if (error) { toast.error(error); return; }
    if (!chatOnly) app.setBlockedPlayers((list: BlockedPlayer[]) => list.filter((b) => b.id !== p.id));
  };
  const rows = (list: { id: number; name: string; username: string }[], chatOnly: boolean) => (
    <ul className={ROWS}>
      {list.map((p) => (
        <li key={p.id} data-chat-blocked-row={p.id} className="px-3.5 py-2.5 flex items-center gap-3">
          <span className="flex-1 min-w-0">
            <span className="block truncate text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{p.name || 'لاعب'}</span>
            {p.username && <span dir="ltr" className="block truncate text-right text-[11px] text-[#78716c] dark:text-regalGold-300/75">@{p.username}</span>}
          </span>
          <button type="button" disabled={busyId !== null} onClick={() => void forgive(p, chatOnly)} aria-label={`إلغاء حظر ${p.name}`} className="shrink-0 h-10 px-3 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer disabled:opacity-50">{busyId === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-label="جاري إلغاء الحظر" /> : 'إلغاء الحظر'}</button>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <ScreenHeader title="اللاعبون المحظورون" onBack={() => chatStore.openPanel('settings')} />
      {!everywhere.length && !inChat.length ? ready ? <EmptyChat title="لا يوجد محظورون" hint="تحظر لاعباً من خيارات رسالته أو من قائمة الأعضاء أو من ملفه." /> : <PanelWait label="جاري تحميل المحظورين" /> : (
        <div data-chat-blocked className="custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {everywhere.length > 0 && <><GroupTitle>محظورون تماماً</GroupTitle><p className={`px-3.5 py-2 ${NOTE}`}>لا ترى رسائلهم في المجموعات، ولا يضيفونك إلى مجموعة، ولا يرسلون لك شيئاً.</p>{rows(everywhere, false)}</>}
          {inChat.length > 0 && <><GroupTitle>محظورون من الشات الخاص فقط</GroupTitle><p className={`px-3.5 py-2 ${NOTE}`}>ما زالوا أصدقاءك، وترى رسائلهم في المجموعات المشتركة.</p>{rows(inChat, true)}</>}
        </div>
      )}
    </>
  );
};
