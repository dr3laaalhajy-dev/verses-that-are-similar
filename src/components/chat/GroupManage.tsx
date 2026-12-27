/** Looking after a group, for its leader and its admins: over the group, opened from its information. The server decides again. */
import React, { useEffect, useState } from 'react';
import { ArrowRight, Ban, Check, ChevronLeft, Clock, Crown, Flag, Image as ImageIcon, Link2, Loader2, MessageSquareOff, MessageSquare, Pencil, Save, Settings, ShieldCheck, ShieldOff, UserMinus, UserPlus } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { chatStore, type ChatPlayer } from '../../lib/chatStore';
import { groupStore, type GroupInfo, type GroupMember, type GroupRole, type GroupSettings } from '../../lib/groupStore';
import { Sheet } from '../profile/PlayerSafetySheets';
import { EmptyChat, RetryButton } from './ChatList';
import { CARD } from './ChatProfile';
import { untilLabel } from './chatFormat';
import type { ReportTarget } from './GroupReports';
import { PlayerRow, ROWS } from './NewChat';
import { GroupFields, nameProblem, type GroupDraft } from './NewGroup';

export const PRIMARY = 'min-h-12 px-4 rounded-[14px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-default';
export const SECOND = 'min-h-12 px-4 rounded-[14px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-[#1c1917] dark:text-regalGold-100 text-sm font-bold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-default';
export const NOTE = 'text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75';

/** A screen over the information of the group. Its left side has room for the closing button of the window. */
export const GroupPanel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div role="dialog" aria-label={title} data-group-panel className="absolute inset-0 z-20 flex flex-col bg-[#fdfbf7] dark:bg-obsidian-950">
    <header className="shrink-0 h-[60px] pr-2 pl-14 flex items-center gap-1.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
      <button type="button" onClick={() => chatStore.openPanel('group-info')} aria-label="رجوع إلى معلومات المجموعة" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-[#57534e] dark:text-regalGold-200 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
      <h2 className="flex-1 min-w-0 text-base font-bold truncate text-[#1c1917] dark:text-regalGold-100">{title}</h2>
    </header>
    {children}
  </div>
);
export const PanelWait: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex-1 flex items-center justify-center" role="status" aria-label={label}><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>
);

/** What the server has of a list or a link, for one screen. undefined: not known yet. */
export function useLoaded<T>(load: () => Promise<{ found: T } | { error: string }>, again: unknown): { found?: T; error?: string; reload: () => void; put: (value: T) => void } {
  const [state, setState] = useState<{ found?: T; error?: string }>({});
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let here = true;
    // What is shown stays when asking again fails
    void load().then((r) => { if (here) setState((old) => ('error' in r && old.found !== undefined ? old : r)); });
    return () => { here = false; };
  }, [again, turn]);
  return { ...state, reload: () => { setState({}); setTurn((n) => n + 1); }, put: (found) => setState({ found }) };
}

export const GroupEdit: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const [draft, setDraft] = useState<GroupDraft>({ name: info.name, description: info.description, icon: info.icon, color: info.color });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed: Partial<GroupDraft> = {
    ...(draft.name.trim() !== info.name ? { name: draft.name.trim() } : {}), ...(draft.description.trim() !== info.description ? { description: draft.description.trim() } : {}),
    ...(draft.icon !== info.icon ? { icon: draft.icon } : {}), ...(draft.color !== info.color ? { color: draft.color } : {}),
  };
  const submit = async () => {
    if (busy || !Object.keys(changed).length) return;
    const problem = nameProblem(draft.name);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    const failed = await groupStore.update(info.groupId, changed);
    setBusy(false);
    if (failed) { setError(failed); return; }
    toast.success('حُفظت بيانات المجموعة');
    chatStore.openPanel('group-info');
  };
  return (
    <GroupPanel title="تعديل المجموعة">
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex-1 min-h-0 flex flex-col">
        <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4"><div className="max-w-lg mx-auto space-y-5"><GroupFields draft={draft} onChange={(d) => { setDraft(d); setError(null); }} /></div></div>
        <div className="shrink-0 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          {error && <p role="alert" className="mb-2 px-3 py-2 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
          <button type="submit" disabled={busy || !Object.keys(changed).length} className={`w-full ${PRIMARY}`}>
            {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Save className="w-5 h-5" aria-hidden="true" />}<span>حفظ</span>
          </button>
        </div>
      </form>
    </GroupPanel>
  );
};

type Choice = { name: keyof GroupSettings; Icon: typeof Ban; title: string; hint: string; options: ReadonlyArray<{ value: string | number; label: string }>; leader?: boolean; links?: boolean;
  /** Only while the server tells of it: the images are shown. */
  images?: boolean };
export const SETTING_CHOICES: readonly Choice[] = [
  { name: 'write', Icon: Pencil, title: 'من يكتب في المجموعة', hint: 'عند اختيار المشرفين يقرأ الأعضاء ولا يكتبون.', options: [{ value: 'all', label: 'الجميع' }, { value: 'admins', label: 'المشرفون فقط' }] },
  { name: 'add', Icon: UserPlus, title: 'من يدعو أصدقاءه', hint: 'كل لاعب يدعو من أصدقائه هو.', options: [{ value: 'admins', label: 'المشرفون فقط' }, { value: 'all', label: 'الجميع' }] },
  { name: 'slow', Icon: Clock, title: 'الوضع البطيء', hint: 'أقل وقت بين رسالتين للعضو. لا يشمل المشرفين.', options: [{ value: 0, label: 'بدون' }, { value: 10, label: '10 ثوانٍ' }, { value: 30, label: '30 ثانية' }, { value: 60, label: 'دقيقة' }] },
  { name: 'edit', Icon: Settings, title: 'من يعدّل البيانات والإعدادات', hint: 'يغيّره القائد فقط.', leader: true, options: [{ value: 'admins', label: 'القائد والمشرفون' }, { value: 'leader', label: 'القائد فقط' }] },
  { name: 'link', Icon: Link2, title: 'من يدير الرابط والطلبات', hint: 'يغيّره القائد فقط.', leader: true, links: true, options: [{ value: 'admins', label: 'القائد والمشرفون' }, { value: 'leader', label: 'القائد فقط' }] },
  { name: 'images', Icon: ImageIcon, title: 'الصور', hint: 'من يرسل الصور في المجموعة. يراها كل الأعضاء، وتبقى الصور السابقة عند الإغلاق. يغيّره القائد فقط.', leader: true, images: true, options: [{ value: 'none', label: 'لا أحد' }, { value: 'admins', label: 'المشرفون فقط' }, { value: 'all', label: 'الجميع' }] },
];

/** The choices of one setting, with the one in use marked. */
export const SettingSheet: React.FC<{ choice: Choice; value: string | number; busy: string | number | null; onPick: (value: string | number) => void; onClose: () => void }> = ({ choice, value: used, busy, onPick, onClose }) => (
  <Sheet title={choice.title} icon={<choice.Icon className="w-4 h-4" aria-hidden="true" />} onClose={onClose}>
    <p className={`mb-3 ${NOTE}`}>{choice.hint}</p>
    <div role="radiogroup" aria-label={choice.title} className="space-y-2">
      {choice.options.map(({ value, label }) => {
        const on = used === value;
        return (
          <button
            key={value} type="button" role="radio" aria-checked={on} disabled={busy !== null} onClick={() => onPick(value)}
            className={`w-full min-h-12 px-4 flex items-center justify-between rounded-[12px] border-[1.5px] text-sm font-bold text-right cursor-pointer transition-colors disabled:cursor-default ${
              on ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400 text-[#065f46] dark:text-holyEmerald-200' : 'bg-white dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
            }`}
          >
            <span>{label}</span>{busy === value ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : on && <Check className="w-4 h-4" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  </Sheet>
);

/** A line for each setting with what it is now; its choices open over it. */
export const GroupSettingsScreen: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const [open, setOpen] = useState<keyof GroupSettings | null>(null);
  const [busy, setBusy] = useState<string | number | null>(null);
  const settings = info.settings;
  if (!settings) return null;
  // The one of the links only while they are shown: the leader then has canLink
  const mine = SETTING_CHOICES.filter((c) => (!c.leader || info.role === 'leader') && (!c.links || info.canLink) && (!c.images || settings.images !== undefined));
  const opened = mine.find((c) => c.name === open);
  const choose = async (name: keyof GroupSettings, value: string | number) => {
    if (busy !== null) return;
    if (settings[name] === value) { setOpen(null); return; }
    setBusy(value);
    const error = await groupStore.saveSettings(info.groupId, { [name]: value });
    setBusy(null);
    if (error) toast.error(error); else setOpen(null);
  };
  return (
    <GroupPanel title="إعدادات المجموعة">
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-lg mx-auto space-y-5">
          {[{ title: 'الأعضاء', list: mine.filter((c) => !c.leader) }, { title: 'للقائد فقط', list: mine.filter((c) => c.leader) }].map(({ title, list }) => list.length > 0 && (
            <section key={title} aria-label={title}>
              <h3 className="mb-1.5 px-1 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">{title}</h3>
              <div className={CARD}>
                {list.map((c) => (
                  <button key={c.name} type="button" data-group-setting={c.name} aria-haspopup="dialog" onClick={() => setOpen(c.name)} className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer transition-colors">
                    <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${c.leader ? 'bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300'}`}><c.Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
                    <span className="flex-1 min-w-0 text-sm font-bold">{c.title}</span>
                    <span className="shrink-0 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">{c.options.find((o) => o.value === settings[c.name])?.label}</span>
                    <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      {opened && <SettingSheet choice={opened} value={settings[opened.name]!} busy={busy} onPick={(value) => void choose(opened.name, value)} onClose={() => { if (busy === null) setOpen(null); }} />}
    </GroupPanel>
  );
};

export const Pick: React.FC<{ on: boolean; busy?: boolean; label: string; onClick: () => void }> = ({ on, busy, label, onClick }) => (
  <button
    type="button" role="radio" aria-checked={on} onClick={onClick}
    className={`min-h-11 px-2 rounded-[12px] border-[1.5px] inline-flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
      on ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400 text-[#065f46] dark:text-holyEmerald-200' : 'bg-white dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200'
    }`}
  >
    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : on && <Check className="w-3.5 h-3.5" aria-hidden="true" />}<span>{label}</span>
  </button>
);

export const BannedPlayers: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const app = useApp();
  const { found, error, reload, put } = useLoaded<ChatPlayer[]>(() => groupStore.loadBanned(info.groupId), info.groupId);
  const [busyId, setBusyId] = useState<number | null>(null);
  const forgive = async (player: ChatPlayer) => {
    if (!(await appConfirm(`لن يعود ${player.name} إلى المجموعة وحده، بل يمكن دعوته من جديد.`, { title: 'فك الحظر', confirmLabel: 'فك الحظر', cancelLabel: 'إلغاء' }))) return;
    setBusyId(player.id);
    const failed = await groupStore.unban(info.groupId, player.id);
    setBusyId(null);
    if (failed) toast.error(failed); else put((found ?? []).filter((p) => p.id !== player.id));
  };
  return (
    <GroupPanel title="المحظورون من المجموعة">
      {error ? <EmptyChat title="تعذر تحميل القائمة" hint={error}><RetryButton onClick={reload} /></EmptyChat> : !found ? <PanelWait label="جاري تحميل المحظورين" />
        : found.length === 0 ? <EmptyChat title="لا يوجد محظورون" hint="من تحظره لا يعود بدعوة ولا برابط." /> : (
          <ul className={`custom-scrollbar flex-1 min-h-0 overflow-y-auto ${ROWS}`}>
            {found.map((p) => (
              <PlayerRow key={p.id} player={p} onClick={() => app.handleOpenPlayerProfile(p)}>
                <button type="button" disabled={busyId !== null} onClick={() => void forgive(p)} aria-label={`فك حظر ${p.name}`} className="shrink-0 h-10 px-3 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer disabled:opacity-50">{busyId === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : 'فك الحظر'}</button>
              </PlayerRow>
            ))}
          </ul>
        )}
    </GroupPanel>
  );
};

export type MemberAction = 'admin-on' | 'admin-off' | 'mute' | 'unmute' | 'lead' | 'remove' | 'ban';
/** What this player may do to that member. The leader: anybody. An admin: the members only. Nobody to themselves. */
export function memberActions(mine: GroupRole, member: GroupMember, me: number, suspended = false): MemberAction[] {
  if (member.player.id === me || member.role === 'leader' || mine === 'member') return [];
  if (mine === 'admin' && member.role !== 'member') return [];
  const lead = mine === 'leader';
  // Stopped by the app: nothing changes in it but who is there
  return [
    ...(lead && !suspended ? [member.role === 'admin' ? 'admin-off' as const : 'admin-on' as const] : []),
    ...(suspended ? [] : [member.mutedUntil ? 'unmute' as const : 'mute' as const]),
    ...(lead && !suspended ? ['lead' as const] : []), 'remove', 'ban',
  ];
}
const ACTION: Record<MemberAction, { label: string; Icon: typeof Ban; danger?: boolean }> = {
  'admin-on': { label: 'تعيين مشرفاً', Icon: ShieldCheck }, 'admin-off': { label: 'إنزال إلى عضو', Icon: ShieldOff },
  mute: { label: 'منعه من الكتابة مؤقتاً', Icon: MessageSquareOff }, unmute: { label: 'السماح له بالكتابة', Icon: MessageSquare },
  lead: { label: 'نقل القيادة إليه', Icon: Crown }, remove: { label: 'إزالة من المجموعة', Icon: UserMinus, danger: true }, ban: { label: 'إزالة وحظر من العودة', Icon: Ban, danger: true },
};
const HOURS = [{ hours: 1, label: 'ساعة' }, { hours: 8, label: '8 ساعات' }, { hours: 24, label: 'يوم' }, { hours: 168, label: 'أسبوع' }];

/** What may be done to a member, and for everyone: a report and a block, which are the player's own. */
export const MemberSheet: React.FC<{
  info: GroupInfo; member: GroupMember; me: number; blocked: boolean; onReport: (target: ReportTarget) => void; onBlock: (playerId: number) => void; onClose: () => void;
}> = ({ info, member, me, blocked, onReport, onBlock, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [muting, setMuting] = useState(false);
  const { id: target, name } = member.player;
  const id = info.groupId;
  const run = async (work: () => Promise<string | null>, said: string, sure?: { text: string; title: string; label: string; danger?: boolean }) => {
    if (busy) return;
    if (sure && !(await appConfirm(sure.text, { title: sure.title, confirmLabel: sure.label, cancelLabel: 'إلغاء', ...(sure.danger ? { tone: 'danger' as const } : {}) }))) return;
    setBusy(true);
    const error = await work();
    if (error) toast.error(error); else toast.success(said);
    onClose();
  };
  const act: Record<MemberAction, () => void> = {
    'admin-on': () => void run(() => groupStore.setRole(id, target, 'admin'), `أصبح ${name} مشرفاً`, { title: 'تعيين مشرف', label: 'تعيين', text: `يستطيع ${name} إزالة الأعضاء ومنعهم من الكتابة، وتعديل المجموعة ما لم تجعل ذلك لك وحدك.` }),
    'admin-off': () => void run(() => groupStore.setRole(id, target, 'member'), `أصبح ${name} عضواً`, { title: 'إنزال المشرف', label: 'إنزال', text: `يبقى ${name} في المجموعة عضواً عادياً.` }),
    mute: () => setMuting(true),
    unmute: () => void run(() => groupStore.muteMember(id, target, 0), `يستطيع ${name} الكتابة الآن`),
    lead: () => void run(() => groupStore.transfer(id, target), `أصبح ${name} قائد المجموعة`, { title: 'نقل القيادة', label: 'نقل القيادة', danger: true, text: `يصبح ${name} قائد المجموعة، وتصبح أنت مشرفاً. لا تستطيع استعادتها إلا إذا أعادها إليك.` }),
    remove: () => void run(() => groupStore.remove(id, target), `أُزيل ${name}`, { title: 'إزالة عضو', label: 'إزالة', danger: true, text: `لن يرى ${name} رسائل المجموعة بعد الآن. يمكن دعوته من جديد لاحقاً.` }),
    ban: () => void run(() => groupStore.remove(id, target, true), `أُزيل ${name} وحُظر`, { title: 'إزالة وحظر', label: 'إزالة وحظر', danger: true, text: `يُزال ${name}، ولا يعود بدعوة ولا برابط حتى تفك حظره.` }),
  };
  const BUTTON = 'w-full min-h-12 px-4 flex items-center gap-3 rounded-[12px] border-[0.5px] text-right text-sm font-bold cursor-pointer disabled:opacity-50';
  const CALM = 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100';
  return (
    <Sheet title={muting ? 'مدة المنع من الكتابة' : name} icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />} onClose={() => { if (!busy) onClose(); }}>
      {member.mutedUntil && !muting && <p className={`mb-3 ${NOTE}`}>ممنوع من الكتابة حتى {untilLabel(member.mutedUntil)}</p>}
      {muting && <p className={`mb-3 ${NOTE}`}>يقرأ {name} الرسائل ولا يكتب حتى تنتهي المدة. لا تُخبَر المجموعة بذلك.</p>}
      <div className="space-y-2">
        {muting ? HOURS.map(({ hours, label }) => (
          <button key={hours} type="button" disabled={busy} onClick={() => void run(() => groupStore.muteMember(id, target, hours), `مُنع ${name} من الكتابة`)} className={`${BUTTON} ${CALM}`}><span className="flex-1">{label}</span><ChevronLeft className="w-4 h-4 text-[#a8a29e]" aria-hidden="true" /></button>
        )) : memberActions(info.role, member, me, info.suspended).map((a) => {
          const { label, Icon, danger } = ACTION[a];
          return <button key={a} type="button" data-member-action={a} disabled={busy} onClick={act[a]} className={`${BUTTON} ${danger ? 'border-[#fca5a5] dark:border-rose-500/40 text-[#b91c1c] dark:text-rose-300' : CALM}`}><Icon className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{label}</span></button>;
        })}
        {!muting && (
          <>
            <button type="button" data-member-action="report" disabled={busy} onClick={() => { onClose(); onReport({ about: { kind: 'member', playerId: target }, name }); }} className={`${BUTTON} ${CALM}`}><Flag className="w-4 h-4 shrink-0" aria-hidden="true" /><span>إبلاغ عن العضو</span></button>
            <button type="button" data-member-action="block" disabled={busy} onClick={() => { onClose(); onBlock(target); }} className={`${BUTTON} ${CALM}`}><Ban className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{blocked ? 'إلغاء حظره عندي' : 'حظره عندي'}</span></button>
          </>
        )}
      </div>
    </Sheet>
  );
};
