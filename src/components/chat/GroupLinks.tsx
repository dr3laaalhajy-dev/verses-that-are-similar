/** The invitation link of a group, the requests that come from it, and joining by one. Only while the links are on (groupStore.ts). */
import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Check, Copy, Link2, Link2Off, Loader2, LogIn, RefreshCw } from 'lucide-react';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { NATIVE_API_ORIGIN } from '../../lib/playerSession';
import { copyTextToClipboard } from '../../lib/userPreferences';
import { groupLinkUrl, groupStore, readGroupLink, useGroups, type GroupInfo, type GroupLink, type GroupSettings, type JoinRequest, type LinkLook } from '../../lib/groupStore';
import { EmptyChat, RetryButton } from './ChatList';
import { untilLabel } from './chatFormat';
import { GroupIcon } from './GroupIcon';
import { GroupPanel, NOTE, PRIMARY, PanelWait, Pick, SECOND, useLoaded } from './GroupManage';
import { membersLabel } from './groupFormat';
import { PlayerRow, ROWS, ScreenHeader } from './NewChat';

/** In the Android app the page is at localhost: the link names the site. */
const urlOf = (token: string) => groupLinkUrl(token, Capacitor.isNativePlatform() ? NATIVE_API_ORIGIN : window.location.origin);
const DAYS: ReadonlyArray<{ days: number | null; label: string }> = [{ days: 1, label: 'يوم' }, { days: 7, label: 'أسبوع' }, { days: 30, label: '30 يوماً' }, { days: null, label: 'بلا انتهاء' }];

export const LinkCard: React.FC<{ link: GroupLink; url: string; busy: boolean; onCopy: () => void; onStop: () => void }> = ({ link, url, busy, onCopy, onStop }) => (
  <div className="p-4 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
    <p dir="ltr" data-group-link className="px-3 py-2.5 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 text-left text-xs leading-relaxed font-mono break-all select-all text-[#1c1917] dark:text-regalGold-100">{url}</p>
    <p className={`mt-2 ${NOTE}`}>{link.expiresAt ? `يعمل حتى ${untilLabel(link.expiresAt)}` : 'يعمل حتى توقفه'}</p>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <button type="button" disabled={busy} onClick={onCopy} className={PRIMARY}><Copy className="w-4 h-4" aria-hidden="true" /><span>نسخ</span></button>
      <button type="button" disabled={busy} onClick={onStop} className={`${SECOND} !text-[#b91c1c] dark:!text-rose-300`}><Link2Off className="w-4 h-4" aria-hidden="true" /><span>إيقاف</span></button>
    </div>
  </div>
);

/** How the link lets in. */
export const JoinMode: React.FC<{ value: GroupSettings['join']; busy: GroupSettings['join'] | null; onPick: (join: GroupSettings['join']) => void }> = ({ value, busy, onPick }) => (
  <div role="radiogroup" aria-label="الدخول عن طريق الرابط" data-group-join-mode={value}>
    <h3 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">الدخول عن طريق الرابط</h3>
    <p className={`mt-0.5 mb-2 ${NOTE}`}>{value === 'direct' ? 'كل من يصله الرابط يدخل فوراً. أوقفه أو جدّده إن انتشر.' : 'يرسل طلباً، ولا يدخل حتى يقبله أحد المشرفين.'}</p>
    <div className="grid grid-cols-2 gap-2">
      <Pick on={value === 'direct'} busy={busy === 'direct'} label="فوراً" onClick={() => onPick('direct')} />
      <Pick on={value === 'approve'} busy={busy === 'approve'} label="بعد الموافقة" onClick={() => onPick('approve')} />
    </div>
  </div>
);

export const GroupLinkScreen: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const id = info.groupId;
  const { found: link, error, reload, put } = useLoaded<GroupLink | null>(() => groupStore.loadLink(id), id);
  const [days, setDays] = useState<number | null>(7);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<GroupSettings['join'] | null>(null);
  const setJoin = async (join: GroupSettings['join']) => {
    if (mode || info.settings?.join === join) return;
    setMode(join);
    const failed = await groupStore.saveSettings(id, { join });
    setMode(null);
    if (failed) toast.error(failed);
  };
  const copy = async (token: string) => { if (await copyTextToClipboard(urlOf(token))) toast.success('نُسخ الرابط'); else toast.error('تعذر النسخ. اضغط على الرابط مطولاً لنسخه.'); };
  const make = async () => {
    if (link && !(await appConfirm('يتوقف الرابط الحالي فوراً، ولا يعمل عند من أرسلته إليهم. الطلبات التي وصلت تبقى.', { title: 'تجديد الرابط', confirmLabel: 'تجديد', cancelLabel: 'إلغاء' }))) return;
    setBusy(true);
    const made = await groupStore.newLink(id, days);
    setBusy(false);
    if ('error' in made) { toast.error(made.error); return; }
    put(made.link);
  };
  const stop = async () => {
    if (!(await appConfirm('لا يستطيع أحد طلب الانضمام به بعد الآن. الطلبات التي وصلت تبقى.', { title: 'إيقاف الرابط', tone: 'danger', confirmLabel: 'إيقاف', cancelLabel: 'إلغاء' }))) return;
    setBusy(true);
    const failed = await groupStore.stopLink(id);
    setBusy(false);
    if (failed) { toast.error(failed); return; }
    put(null);
  };
  return (
    <GroupPanel title="رابط الدعوة">
      {error ? <EmptyChat title="تعذر تحميل الرابط" hint={error}><RetryButton onClick={reload} /></EmptyChat> : link === undefined ? <PanelWait label="جاري تحميل الرابط" /> : (
        <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="max-w-lg mx-auto space-y-5">
            <p className="text-xs leading-relaxed text-[#57534e] dark:text-regalGold-200">من يفتح الرابط يرى اسم المجموعة وشكلها ووصفها وعدد أعضائها، ثم ينضم. من أزلته يحتاج موافقة في كل الأحوال خلال 90 يوماً من إزالته.</p>
            {info.settings && <JoinMode value={info.settings.join} busy={mode} onPick={(join) => void setJoin(join)} />}
            {link && <LinkCard link={link} url={urlOf(link.token)} busy={busy} onCopy={() => void copy(link.token)} onStop={() => void stop()} />}
            <div role="radiogroup" aria-label="مدة الرابط الجديد">
              <h3 className="mb-2 text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{link ? 'مدة الرابط الجديد' : 'مدة الرابط'}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{DAYS.map((d) => <Pick key={String(d.days)} on={days === d.days} label={d.label} onClick={() => setDays(d.days)} />)}</div>
            </div>
            <button type="button" disabled={busy} onClick={() => void make()} className={`w-full ${link ? SECOND : PRIMARY}`}>
              {busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : link ? <RefreshCw className="w-4 h-4" aria-hidden="true" /> : <Link2 className="w-5 h-5" aria-hidden="true" />}<span>{link ? 'تجديد الرابط' : 'إنشاء رابط'}</span>
            </button>
          </div>
        </div>
      )}
    </GroupPanel>
  );
};

export const GroupRequests: React.FC<{ info: GroupInfo }> = ({ info }) => {
  const app = useApp();
  const id = info.groupId;
  // Asked for again when their number changes
  const { found, error, reload, put } = useLoaded<JoinRequest[]>(() => groupStore.loadRequests(id), `${id}:${info.requests}`);
  const [busyId, setBusyId] = useState<number | null>(null);
  const answer = async (r: JoinRequest, accept: boolean) => {
    setBusyId(r.requestId);
    const failed = await groupStore.answerRequest(id, r.requestId, accept);
    setBusyId(null);
    if (failed) { toast.error(failed); reload(); return; }
    toast.success(accept ? `انضم ${r.player.name}` : 'رُفض الطلب');
    put((found ?? []).filter((x) => x.requestId !== r.requestId));
  };
  return (
    <GroupPanel title="طلبات الانضمام">
      {info.members.length >= info.maxMembers && <p role="status" className="shrink-0 px-3 py-2 text-center text-xs font-bold bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300">المجموعة ممتلئة. يمكن القبول حين يغادر أحد.</p>}
      {error ? <EmptyChat title="تعذر تحميل الطلبات" hint={error}><RetryButton onClick={reload} /></EmptyChat> : !found ? <PanelWait label="جاري تحميل الطلبات" />
        : found.length === 0 ? <EmptyChat title="لا توجد طلبات انضمام" hint="من يطلب الانضمام برابط الدعوة تجده هنا." /> : (
          <ul className={`custom-scrollbar flex-1 min-h-0 overflow-y-auto pb-[env(safe-area-inset-bottom,0px)] ${ROWS}`}>
            {found.map((r) => <RequestRow key={r.requestId} request={r} busy={busyId !== null} onOpen={() => app.handleOpenPlayerProfile(r.player)} onAnswer={(accept) => void answer(r, accept)} />)}
          </ul>
        )}
    </GroupPanel>
  );
};
export const RequestRow: React.FC<{ request: JoinRequest; busy: boolean; onOpen: () => void; onAnswer: (accept: boolean) => void }> = ({ request: { player, wasRemoved }, busy, onOpen, onAnswer }) => (
  <>
    <PlayerRow player={player} onClick={onOpen}>
      <div className="shrink-0 flex items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => onAnswer(true)} aria-label={`قبول طلب ${player.name}`} className="h-10 px-3 rounded-[10px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"><Check className="w-3.5 h-3.5" aria-hidden="true" /><span>قبول</span></button>
        <button type="button" disabled={busy} onClick={() => onAnswer(false)} aria-label={`رفض طلب ${player.name}`} className="h-10 px-3 rounded-[10px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-xs font-bold cursor-pointer disabled:opacity-50">رفض</button>
      </div>
    </PlayerRow>
    {wasRemoved && <li className="!border-t-0 px-3.5 pb-2 text-[11px] font-bold text-[#92400e] dark:text-amber-300">سبق أن أُزيل {player.name} من المجموعة</li>}
  </>
);

/** In place of the list of the chats: a link that was pasted, or the one that opened the app. */
export const JoinByLink: React.FC = () => {
  const { linkAsked } = useGroups();
  const [text, setText] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [look, setLook] = useState<LinkLook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The link that opened the app: nothing is to be pasted then. */
  const [opened, setOpened] = useState<string | null>(linkAsked);
  const follow = async (t: string, join: boolean) => {
    setBusy(true);
    setError(null);
    const answer = await groupStore.followLink(t, join);
    setBusy(false);
    if ('error' in answer) { setError(answer.error); if (!join) setLook(null); return; }
    if (join && answer.status === 'member' && answer.groupId) { toast.success('انضممت إلى المجموعة'); groupStore.open(answer.groupId); return; }
    setToken(t);
    setLook(answer);
  };
  const show = (written: string) => {
    const t = readGroupLink(written);
    if (!t) { setError('هذا ليس رابط مجموعة. الصق الرابط كاملاً كما وصلك.'); return; }
    void follow(t, false);
  };
  // Looking only: joining is always a button
  useEffect(() => {
    const asked = groupStore.linkTaken();
    if (asked) { setOpened(asked); setLook(null); void follow(asked, false); }
  }, [linkAsked]);
  return (
    <>
      <ScreenHeader title="الانضمام برابط" />
      <div className="custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {look && token ? <LinkPreview look={look} busy={busy} onJoin={() => void follow(token, true)} onOpen={(id) => groupStore.open(id)} />
          : opened ? <OpenedLink error={error} onRetry={() => void follow(opened, false)} onPaste={() => { setOpened(null); setError(null); }} /> : (
          <form onSubmit={(e) => { e.preventDefault(); if (!busy) show(text); }} className="space-y-3">
            <label htmlFor="group-link-field" className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100">الصق رابط الدعوة</label>
            <input id="group-link-field" dir="ltr" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} className="w-full px-3.5 py-3 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm text-left text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400" />
            <button type="submit" disabled={busy || !text.trim()} className={`w-full ${PRIMARY}`}>{busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Link2 className="w-5 h-5" aria-hidden="true" />}<span>عرض المجموعة</span></button>
            <p className={NOTE}>ترى المجموعة أولاً، ثم تختار أن تنضم أو لا.</p>
          </form>
        )}
        {error && (look || !opened) && <p role="alert" className="px-3 py-2 rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-xs font-bold leading-relaxed text-[#b91c1c] dark:text-rose-300">{error}</p>}
      </div>
    </>
  );
};
/** While the group of the link that opened the app is asked for, and when that fails. */
export const OpenedLink: React.FC<{ error: string | null; onRetry: () => void; onPaste: () => void }> = ({ error, onRetry, onPaste }) => (error ? (
  <EmptyChat title="تعذر فتح رابط الدعوة" hint={error}>
    <RetryButton onClick={onRetry} />
    <button type="button" onClick={onPaste} className="mt-2 min-h-11 px-4 text-xs font-bold underline underline-offset-4 text-[#57534e] dark:text-regalGold-200 cursor-pointer">لصق رابط آخر</button>
  </EmptyChat>
) : <div className="py-16 flex justify-center" role="status" aria-label="جاري فتح رابط الدعوة"><Loader2 className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" /></div>);
export const LinkPreview: React.FC<{ look: LinkLook; busy: boolean; onJoin: () => void; onOpen: (groupId: number) => void }> = ({ look: { status, group, groupId, direct }, busy, onJoin, onOpen }) => (
  <div data-link-look={status} className="p-4 rounded-[18px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 flex flex-col items-center text-center">
    {group && (
      <>
        <GroupIcon icon={group.icon} color={group.color} className="w-20 h-20" iconClass="w-10 h-10" />
        <h3 className="mt-3 max-w-full text-lg font-bold [overflow-wrap:anywhere] text-[#1c1917] dark:text-regalGold-100">{group.name}</h3>
        <p className="mt-0.5 text-xs text-[#78716c] dark:text-regalGold-300/75">{membersLabel(group.members)}</p>
        {group.description && <p dir="auto" className="mt-3 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere] text-[#57534e] dark:text-regalGold-200">{group.description}</p>}
      </>
    )}
    {status === 'member' ? (
      <><p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">أنت عضو في هذه المجموعة</p><button type="button" onClick={() => groupId && onOpen(groupId)} className={`mt-4 w-full ${PRIMARY}`}>فتح المجموعة</button></>
    ) : status === 'requested' ? (
      <p role="status" className="mt-4 w-full px-3 py-3 rounded-[12px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-xs font-bold leading-relaxed text-[#065f46] dark:text-holyEmerald-200">وصل طلبك. حين يقبله أحد المشرفين تظهر المجموعة في قائمة الشات.</p>
    ) : (
      <>
        <p className={`mt-4 ${NOTE}`}>يقرأ الأعضاء رسائل بعضهم ولو لم يكونوا أصدقاء.{direct ? '' : ' ينتظر طلبك موافقة أحد المشرفين.'}</p>
        <button type="button" disabled={busy} onClick={onJoin} className={`mt-3 w-full ${PRIMARY}`}>{busy ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <LogIn className="w-5 h-5" aria-hidden="true" />}<span>{direct ? 'انضمام' : 'طلب الانضمام'}</span></button>
      </>
    )}
  </div>
);
