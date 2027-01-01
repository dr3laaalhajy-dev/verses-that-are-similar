/**
 * Admin dashboard, "بلاغات المجموعات": reports about a message, a member or a whole group.
 * Server: api/_lib/groupAdmin.ts (/api/admin?action=groups). Only for who has the 'groups' permission; the server checks again.
 * The list holds no message. Opening a report asks for its evidence, and that opening goes to the activity log.
 * Stopping a player's account is the existing users action (toggle-block), for admins who may do it.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Ban, ChevronDown, Flag, Hash, ImageOff, Loader2, MessageCircle, PauseCircle, PlayCircle, RefreshCw, Trash2, User, UserX, Users, RotateCcw } from 'lucide-react';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';
import { GroupIcon } from '../chat/GroupIcon';
import { ROLE_LABEL } from '../chat/groupFormat';
import type { GroupRole } from '../../lib/groupStore';
import { AGE_CONFIRM, AGE_LOCK_LABEL, ageButtonLabel, IMAGE_DELETE_CONFIRM, DO_NOT_COPY, REPORT_REASON_LABELS, REPORT_STATUS_LABELS, ReportHide, DeletionNotice, STOP_LABELS, isUrgent, stopButtonLabel, childVerdict, urgency, type AdminReportPlayer, type ReportDeletion } from './ReportsPanel';
import ReportedImage from './ReportedImage';
import ReportedVoice from './ReportedVoice';
import type { VoiceShape } from '../../../api/_lib/chatContent';
import { HandledBy, ReviewBox, SavedReply, type HandledByNames, type ReplyPayload } from './ReportReplyBox';

type Player = AdminReportPlayer | null;
export interface GroupReport extends HandledByNames {
  id: string; reportNumber: number; kind: 'message' | 'member' | 'group'; reason: string; note: string | null; status: 'new' | 'reviewed' | 'dismissed';
  createdAt: string; reviewedAt: string | null; adminReply: string | null; adminRepliedAt: string | null;
  reporter: Player; reported: Player; leader: Player;
  deletion?: ReportDeletion;
  evidenceUntil?: string;
  /** Sent to the founder only: nobody else sees this report. */
  hidden?: boolean;
  group: { groupId: number; name: string; description: string; icon: number; color: number; state: 'active' | 'suspended' | 'deleted' | 'erased' };
}
export interface GroupReportDetails {
  report: GroupReport;
  /** Its account was deleted: the founder has the evidence, and answers it there. */
  keptForFounder?: boolean;
  /** body null: the server's key does not open it. */
  messages: { seq: number; sentAt: string; sender: Player; reported: boolean; wasDeleted: boolean; body: string | null; /** Of the reported one only. */ image?: { width: number; height: number; removed?: boolean }; voice?: VoiceShape & { removed?: boolean } }[];
  reports: { open: number; total: number };
  /** The group as it is now. null: erased. */
  now: null | {
    name: string; description: string; icon: number; color: number; createdAt: string; suspendedAt: string | null;
    members: { player: AdminReportPlayer; role: GroupRole; warnings: number }[];
    events: { kind: string; at: string; actor: Player; target: Player }[];
  };
}

const KIND = { message: { label: 'رسالة', Icon: MessageCircle }, member: { label: 'عضو', Icon: User }, group: { label: 'المجموعة', Icon: Users } } as const;
const STATE = {
  active: null, suspended: { label: 'موقوفة', cls: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300' },
  deleted: { label: 'محذوفة', cls: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300' }, erased: { label: 'مُحيت', cls: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300/75' },
} as const;
const STATUS_CLASS = {
  new: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300', reviewed: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
  dismissed: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-300/75',
} as const;
/** The log of the group (group_events), as a sentence. null: not worth a line here. */
export function eventText({ kind, actor, target }: { kind: string; actor: Player; target: Player }): string | null {
  const [by, whom] = [nameOf(actor), nameOf(target)];
  switch (kind) {
    case 'create': return `أنشأ ${by} المجموعة`;
    case 'invited': return `دعا ${by} ${whom}`;
    case 'add': return `أضاف ${by} ${whom}`;
    case 'invite': return `انضم ${whom} بدعوة من ${by}`;
    case 'link': return `انضم ${whom} بالرابط`;
    case 'request': return `قبل ${by} طلب ${whom}`;
    case 'left': return `غادر ${whom}`;
    case 'removed': return `أزال ${by} ${whom}`;
    case 'banned': return `أزال ${by} ${whom} وحظره`;
    case 'unban': return `فك ${by} حظر ${whom}`;
    case 'leader': return `انتقلت القيادة إلى ${whom}`;
    case 'co_leader_on': return `عيّن ${by} ${whom} قائداً`;
    case 'co_leader_off': return `سحب ${by} القيادة من ${whom}`;
    case 'role': return `غيّر ${by} دور ${whom}`;
    case 'mute': return `غيّر ${by} منع ${whom} من الكتابة`;
    case 'update': return `عدّل ${by} بيانات المجموعة`;
    case 'settings': return `غيّر ${by} إعدادات المجموعة`;
    case 'message_delete': return `حذف ${by} رسالة من ${whom}`;
    case 'close': return actor ? `حذف ${by} المجموعة` : 'حُذفت المجموعة';
    case 'suspend': return 'أوقفت الإدارة المجموعة';
    case 'resume': return 'رفعت الإدارة الإيقاف';
    default: return null;
  }
}
const PAGE = 'bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
const SOFT = 'bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 rounded-xl';
const FAINT = 'text-[#78716c] dark:text-regalGold-300/75';
const STRONG = 'text-[#1c1917] dark:text-regalGold-100';
const BUTTON = 'min-h-9 px-3 py-1.5 rounded-xl border-[0.5px] text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer';
const RED = 'border-[#fecaca] bg-[#fee2e2]/50 text-[#b91c1c] hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
const CALM = 'border-[#e7e0cc] bg-[#faf8f2] text-[#57534e] dark:bg-obsidian-850 dark:text-regalGold-200 dark:border-regalGold-500/20';

const nameOf = (p: Player) => (p ? p.name || (p.username ? `@${p.username}` : 'لاعب') : 'حساب محذوف');
function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}
const Who: React.FC<{ player: Player }> = ({ player }) => (
  <span className={`font-medium break-words ${STRONG}`}><bdi>{nameOf(player)}</bdi>{player?.username && <span dir="ltr" className={`mr-1 text-[10px] ${FAINT}`}>@{player.username}</span>}{player?.isBlocked && <span className="mr-1 text-[10px] px-1.5 py-0.5 rounded-lg bg-[#fee2e2] text-[#b91c1c] font-bold">محظور</span>}</span>
);

/** The evidence and the group, once a report is open. */
export const GroupReportBody: React.FC<{
  details: GroupReportDetails; canHandle: boolean; canBlock: boolean; isFounder: boolean; busy: boolean;
  onSuspend: (suspended: boolean) => void; onDelete: () => void; onBlock: (player: AdminReportPlayer) => void; onReply: (reply: ReplyPayload) => void;
  onImagesStop?: (player: AdminReportPlayer, stopped: boolean) => void; onImageDelete?: () => void; onVoiceDelete?: () => void; onAutoLift?: (player: AdminReportPlayer) => void; onAge?: (player: AdminReportPlayer, withdrawn: boolean) => void; token?: string;
}> = ({ details: { report, messages, reports, now, keptForFounder }, canHandle, canBlock, isFounder, busy, onSuspend, onDelete, onBlock, onReply, onImagesStop, onImageDelete, onVoiceDelete, onAutoLift, onAge, token = '' }) => {
  const { state } = report.group;
  const leader = now?.members.find((m) => m.role === 'leader')?.player ?? report.leader;
  const ofImage = messages.some((m) => m.reported && m.image);
  const imageGone = messages.some((m) => m.reported && m.image?.removed);
  const ofVoice = messages.some((m) => m.reported && m.voice);
  const voiceGone = messages.some((m) => m.reported && m.voice?.removed);
  const stopped = report.reported?.imagesStopped;
  const canStopImages = canHandle && Boolean(onImagesStop && report.reported && (ofImage || ofVoice || stopped));
  /** The reported player and the leader, once each. */
  const stoppable = [report.reported, leader].filter((p, i, all): p is AdminReportPlayer => Boolean(p) && !p!.isBlocked && all.findIndex((x) => x?.id === p!.id) === i);
  return (
    <div data-group-report-open className="space-y-3 pt-3 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs">
      {report.kind === 'message' && (
        <section aria-label="الدليل">
          <h5 className={`mb-1.5 text-[11px] font-bold ${FAINT}`}>الدليل: الرسالة وما حولها</h5>
          {messages.length === 0 ? <p className={`p-2.5 ${SOFT} ${FAINT}`}>لم تعد نسخة الرسائل محفوظة.</p> : (
            <ul className="space-y-1.5">
              {messages.map((m) => (
                <li key={m.seq} data-evidence={m.reported ? 'reported' : 'near'} className={m.reported ? 'rounded-xl p-2.5 border-r-2 border-[#b91c1c] bg-[#fee2e2]/40 dark:bg-rose-500/10' : `p-2.5 ${SOFT}`}>
                  <div className={`mb-1 flex flex-wrap justify-between gap-1 text-[10px] ${FAINT}`}><span><b>{nameOf(m.sender)}</b>{m.reported && ' · المبلَّغ عنها'}{m.wasDeleted && ' · حُذفت قبل البلاغ'}</span><span>{when(m.sentAt)}</span></div>
                  {m.reported && m.image ? <ReportedImage reportId={report.id} size={m.image} token={token} section="groups" /> : m.reported && m.voice ? <ReportedVoice reportId={report.id} voice={m.voice} token={token} section="groups" /> : m.body === null ? <p className={FAINT}>تعذر فك تشفير الرسالة: تحقق من مفتاح تشفير المحادثات على الخادم</p> : <p dir="auto" className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${STRONG}`}>{m.body}</p>}
                </li>
              ))}
            </ul>
          )}
          {keptForFounder && <p data-kept-for-founder className={`mt-1.5 text-[11px] leading-relaxed font-bold ${STRONG}`}>حُذف حساب صاحبه، ودليله محفوظ. يفتحه المؤسس وحده من "أدلة محفوظة بعد حذف الحساب" في قسم البلاغات.</p>}
          {isUrgent(report) && <p className="mt-1.5 text-[11px] leading-relaxed font-bold text-[#b91c1c] dark:text-rose-300">{DO_NOT_COPY}</p>}
          {stopped && <p data-images-stopped={stopped} className="mt-1.5 w-fit text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] font-bold">صور اللاعب وصوته {STOP_LABELS[stopped]}</p>}
          {imageGone && <p data-image-gone className={`mt-1.5 text-[11px] font-bold ${FAINT}`}>لم تعد الصورة في المجموعة، وهذه نسخة الدليل.</p>}
          {voiceGone && <p data-voice-gone className={`mt-1.5 text-[11px] font-bold ${FAINT}`}>لم تعد الرسالة الصوتية في المجموعة، وهذه نسخة الدليل.</p>}
        </section>
      )}
      <section aria-label="المجموعة" className={`p-2.5 space-y-1 ${SOFT}`}>
        <p className={FAINT}>وقت البلاغ: <b className={STRONG}>{report.group.name}</b></p>
        {report.group.description && <p className={`whitespace-pre-line [overflow-wrap:anywhere] ${STRONG}`}>{report.group.description}</p>}
        {now && now.name !== report.group.name && <p className={FAINT}>اسمها الآن: <b className={STRONG}>{now.name}</b></p>}
        <p className={FAINT}>القائد: <Who player={leader} /></p>
        <p className={FAINT}>بلاغات المجموعة: {reports.total}، المفتوح منها {reports.open}</p>
        {!now && <p className={FAINT}>مُحيت المجموعة، ولم يبق منها إلا هذا البلاغ.</p>}
      </section>
      {now && (
        <details className={SOFT}>
          <summary className={`p-2.5 font-bold cursor-pointer ${STRONG}`}>الأعضاء ({now.members.length})</summary>
          <ul className="px-2.5 pb-2.5 space-y-1.5">
            {now.members.map((m) => <li key={m.player.id} className="flex flex-wrap items-center gap-1.5"><Who player={m.player} /><span className={FAINT}>{ROLE_LABEL[m.role]}</span>{m.warnings > 0 && <span className="px-1.5 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] text-[10px] font-bold">تنبيهات الكلمات: {m.warnings}</span>}</li>)}
          </ul>
        </details>
      )}
      {now && now.events.some((e) => eventText(e)) && (
        <details className={SOFT}>
          <summary className={`p-2.5 font-bold cursor-pointer ${STRONG}`}>آخر ما حدث في المجموعة</summary>
          <ul className="px-2.5 pb-2.5 space-y-1.5">
            {now.events.filter((e) => eventText(e)).map((e, i) => <li key={i} className={STRONG}>{eventText(e)}<span className={`mr-1.5 text-[10px] ${FAINT}`}>{when(e.at)}</span></li>)}
          </ul>
        </details>
      )}
      {report.reported?.ageWithdrawn && <p data-age-withdrawn={report.reported.ageWithdrawn} className="w-fit text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] font-bold">{AGE_LOCK_LABEL[report.reported.ageWithdrawn]}</p>}
      {(canHandle || canBlock) && (
        <div className="flex flex-wrap gap-1.5">
          {canHandle && state === 'active' && <button type="button" data-group-action="suspend" disabled={busy} onClick={() => onSuspend(true)} className={`${BUTTON} ${RED}`}><PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />إيقاف المجموعة</button>}
          {canHandle && state === 'suspended' && <button type="button" data-group-action="resume" disabled={busy} onClick={() => onSuspend(false)} className={`${BUTTON} ${CALM}`}><PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />رفع الإيقاف</button>}
          {canHandle && isFounder && (state === 'active' || state === 'suspended') && <button type="button" data-group-action="delete" disabled={busy} onClick={onDelete} className={`${BUTTON} ${RED}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />حذف المجموعة</button>}
          {canHandle && onImageDelete && ofImage && !imageGone && <button type="button" data-group-action="image-delete" disabled={busy} onClick={onImageDelete} className={`${BUTTON} ${RED}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />حذف الصورة</button>}
          {canHandle && onVoiceDelete && ofVoice && !voiceGone && <button type="button" data-group-action="voice-delete" disabled={busy} onClick={onVoiceDelete} className={`${BUTTON} ${RED}`}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" />حذف الصوت</button>}
          {canHandle && onAge && report.reported && <button type="button" data-group-action="age-withdraw" disabled={busy} onClick={() => onAge(report.reported!, !report.reported!.ageWithdrawn)} className={`${BUTTON} ${CALM}`}><UserX className="w-3.5 h-3.5" aria-hidden="true" />{ageButtonLabel(report.reported.ageWithdrawn)}</button>}
          {canStopImages && <button type="button" data-group-action="images-stop" disabled={busy} onClick={() => onImagesStop!(report.reported!, stopped !== 'admin')} className={`${BUTTON} ${CALM}`}><ImageOff className="w-3.5 h-3.5" aria-hidden="true" />{stopButtonLabel(stopped)}</button>}
          {canHandle && onAutoLift && report.reported && (stopped === 'auto' || stopped === 'kept') && <button type="button" data-group-action="auto-stop-lift" disabled={busy} onClick={() => onAutoLift(report.reported!)} className={`${BUTTON} ${CALM}`}><RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />رفع الإيقاف التلقائي</button>}
          {canBlock && stoppable.map((p) => <button key={p.id} type="button" data-group-action="block" disabled={busy} onClick={() => onBlock(p)} className={`${BUTTON} ${RED}`}><Ban className="w-3.5 h-3.5" aria-hidden="true" /><span>حظر {p.id === report.reported?.id ? 'اللاعب' : 'القائد'} <bdi>{nameOf(p)}</bdi></span></button>)}
        </div>
      )}
      {canHandle && report.status === 'new' && !keptForFounder && <div className="pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15"><ReviewBox key={report.id} busy={busy} verdict={report.reason === 'child_danger' ? childVerdict(report) : undefined} onSend={onReply} /></div>}
    </div>
  );
};

export default function GroupReportsPanel({ token, isFounder, canHandle, canBlock, askConfirm, onCount }: {
  token: string; isFounder: boolean; canHandle: boolean; canBlock: boolean;
  askConfirm: (title: string, message: string, onYes: () => void) => void; onCount: (open: number) => void;
}) {
  const [reports, setReports] = useState<GroupReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [details, setDetails] = useState<GroupReportDetails | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = useCallback(async (query: string, body?: object, action = 'groups') => {
    const res = await fetch(`/api/admin?action=${action}${query}`, {
      cache: 'no-store', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.message || 'تعذر تنفيذ الطلب، حاول مرة أخرى');
    return data;
  }, [token]);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ask('&view=list');
      setReports(data.reports);
      onCount(data.openCount);
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
    // onCount is a setter from the dashboard
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  useEffect(() => { void load(); }, [load]);
  // From the activity log: the list it is in, without opening the evidence by itself
  useEffect(() => {
    const onFocus = (e: Event) => {
      const target = (e as CustomEvent<ActivityNavigationTarget>).detail;
      const found = target?.tab === 'groups' && reports.find((r) => r.id === target.targetId);
      if (found) setClosed(found.status !== 'new');
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, [reports]);

  // The last one opened, when an earlier answer comes late
  const wanted = React.useRef<string | null>(null);
  const open = async (id: string | null) => {
    wanted.current = id;
    setOpenId(id);
    setDetails(null);
    if (!id) return;
    setError(null);
    try {
      const data = await ask(`&view=report&reportId=${encodeURIComponent(id)}`);
      if (wanted.current === id) setDetails(data);
    } catch (e: any) { if (wanted.current === id) { setError(e.message); setOpenId(null); } }
  };
  /** Changes what is shown after the server agreed: opening the report again would be logged as another opening. */
  const run = async (work: () => Promise<(d: GroupReportDetails) => GroupReportDetails>) => {
    setBusy(true);
    setError(null);
    try {
      const change = await work();
      const next = details && change(details);
      if (next && wanted.current === next.report.id) setDetails(next);
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const withState = (state: GroupReport['group']['state']) => (d: GroupReportDetails) => ({ ...d, report: { ...d.report, group: { ...d.report.group, state } } });
  const suspend = (r: GroupReport, suspended: boolean) => {
    const act = () => void run(async () => { await ask('', { op: 'suspend', groupId: r.group.groupId, suspended }); return withState(suspended ? 'suspended' : 'active'); });
    askConfirm(suspended ? 'إيقاف المجموعة' : 'رفع الإيقاف', suspended ? `إيقاف مجموعة "${r.group.name}"؟ يقرؤها أعضاؤها ويغادرونها، ولا يكتب فيها أحد ولا تتغير حتى ترفع الإيقاف.` : `تعود مجموعة "${r.group.name}" كما كانت.`, act);
  };
  const remove = (r: GroupReport) => askConfirm('حذف المجموعة', `حذف مجموعة "${r.group.name}"؟ تختفي فوراً عند كل أعضائها، وتُمحى رسائلها بعد ثلاثة أيام. لا يمكن التراجع. يبقى البلاغ ودليله.`,
    () => void run(async () => { await ask('', { op: 'delete', groupId: r.group.groupId }); return withState('deleted'); }));
  const block = (p: AdminReportPlayer) => askConfirm('حظر اللاعب', `حظر ${nameOf(p)} ومنعه من تسجيل الدخول؟`, () => void run(async () => {
    await ask('', { subAction: 'toggle-block', id: p.id, isBlocked: true }, 'users');
    const mark = <T extends Player>(x: T): T => (x?.id === p.id ? { ...x, isBlocked: true } : x);
    return (d) => ({ ...d, report: { ...d.report, reported: mark(d.report.reported), leader: mark(d.report.leader) }, now: d.now && { ...d.now, members: d.now.members.map((m) => ({ ...m, player: mark(m.player) })) } });
  }));
  const stopImages = (p: AdminReportPlayer, stopped: boolean) => askConfirm(
    stopped ? 'إيقاف الصور والصوت' : 'السماح بالصور والصوت',
    stopped ? `لن يستطيع ${nameOf(p)} إرسال صور ولا رسائل صوتية في المحادثات ولا في المجموعات حتى ترفع الإيقاف. رسائله النصية تستمر.` : `رفع الإيقاف عن ${nameOf(p)}، فيستطيع إرسال الصور والرسائل الصوتية من جديد؟`,
    () => void run(async () => {
      const done = await ask('', { op: 'images-stop', playerId: p.id, stopped });
      return (d) => ({ ...d, report: { ...d.report, reported: d.report.reported?.id === p.id ? { ...d.report.reported, imagesStopped: done.imagesStopped } : d.report.reported } });
    })
  );
  const liftAuto = (p: AdminReportPlayer) => void run(async () => {
    const done = await ask('', { op: 'auto-stop-lift', playerId: p.id });
    return (d) => ({ ...d, report: { ...d.report, reported: d.report.reported?.id === p.id ? { ...d.report.reported, imagesStopped: done.imagesStopped } : d.report.reported } });
  });
  const deleteImage = (r: GroupReport) => askConfirm('حذف الصورة', IMAGE_DELETE_CONFIRM, () => void run(async () => {
    await ask('', { op: 'image-delete', reportId: r.id });
    return (d) => ({ ...d, messages: d.messages.map((m) => (m.image ? { ...m, image: { ...m.image, removed: true } } : m)) });
  }));
  const deleteVoice = (r: GroupReport) => askConfirm('حذف الصوت', 'تُحذف الرسالة الصوتية فوراً عند كل أعضاء المجموعة، وتظهر مكانها عبارة "تم حذف الرسالة الصوتية". لا يمكن التراجع. تبقى نسخة الدليل في البلاغ.', () => void run(async () => {
    await ask('', { op: 'voice-delete', reportId: r.id });
    return (d) => ({ ...d, messages: d.messages.map((m) => (m.voice ? { ...m, voice: { ...m.voice, removed: true } } : m)) });
  }));
  const changeAge = (p: AdminReportPlayer, withdrawn: boolean) => askConfirm(...AGE_CONFIRM(nameOf(p), withdrawn), () => void run(async () => {
    await ask('', { op: 'age-withdraw', playerId: p.id, withdrawn });
    return (d) => ({ ...d, report: { ...d.report, reported: d.report.reported?.id === p.id ? { ...d.report.reported, ageWithdrawn: withdrawn ? 'admin' as const : undefined } : d.report.reported } });
  }));
  /** Without opening it: an opening is logged. */
  const hide = (r: GroupReport, hidden: boolean) => void run(async () => { await ask('', { op: 'report-hide', reportId: r.id, hidden }); return (d) => d; });
  const reply = (r: GroupReport, payload: ReplyPayload) => void run(async () => {
    const done = await ask('', { op: 'close', reportId: r.id, ...payload });
    return (d) => ({ ...d, report: { ...d.report, status: done.status, adminReply: done.adminReply, adminRepliedAt: done.adminRepliedAt, deletion: undefined, reported: d.report.reported && { ...d.report.reported, imagesStopped: done.imagesStopped } } });
  });

  const openCount = reports.filter((r) => r.status === 'new').length;
  const shown = reports.filter((r) => (r.status !== 'new') === closed || r.id === openId).sort((a, b) => urgency(b) - urgency(a));
  return (
    <div className="space-y-3.5" data-group-reports-panel>
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 flex items-center justify-center shrink-0"><Users className="w-[18px] h-[18px]" aria-hidden="true" /></div>
            <div className="min-w-0">
              <h3 className={`text-[15px] sm:text-base font-bold truncate ${STRONG}`}>بلاغات المجموعات</h3>
              <p className={`text-xs ${FAINT}`}>عن رسالة أو عضو أو مجموعة. يُسجَّل كل فتح لبلاغ في سجل النشاط.</p>
            </div>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="تحديث" className={`w-9 h-9 rounded-xl border-[0.5px] flex items-center justify-center shrink-0 disabled:opacity-50 cursor-pointer ${CALM}`}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /></button>
        </div>
        <div role="group" aria-label="حالة البلاغات" className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          {([[false, 'المفتوحة'], [true, 'المغلقة']] as const).map(([value, label]) => (
            <button key={label} type="button" aria-pressed={closed === value} onClick={() => { setClosed(value); void open(null); }} className={`px-2 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${closed === value ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#57534e] dark:text-regalGold-200'}`}>
              {label}{!value && openCount > 0 && <span className="min-w-5 px-1.5 py-0.5 rounded-lg bg-[#fef3c7] text-[#92400e] text-[10px] leading-none tabular-nums">{openCount}</span>}
            </button>
          ))}
        </div>
      </div>

      {error && <div role="alert" className="p-3 rounded-xl bg-[#fee2e2]/70 dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 text-[#b91c1c] dark:text-rose-300 text-xs font-medium flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" /><span>{error}</span></div>}

      {loading && reports.length === 0 ? <div className={`py-12 flex items-center justify-center ${PAGE} ${FAINT}`}><Loader2 className="w-5 h-5 animate-spin" aria-label="جاري التحميل" /></div>
        : shown.length === 0 ? (error ? null : <div className={`py-12 text-center ${PAGE}`}><Flag className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" aria-hidden="true" /><p className={`font-bold text-sm ${STRONG}`}>{closed ? 'لا توجد بلاغات مغلقة' : 'لا توجد بلاغات مفتوحة'}</p></div>) : (
          <ul className="space-y-2.5">
            {shown.map((r) => {
              const { label, Icon } = KIND[r.kind];
              const state = STATE[r.group.state];
              const isOpen = openId === r.id;
              return (
                <li key={r.id} data-group-report-card={r.id} data-report-urgent={isUrgent(r) || undefined} className={`p-3.5 space-y-2.5 ${PAGE} ${isUrgent(r) ? 'ring-2 ring-[#b91c1c]' : ''}`}>
                  <button type="button" aria-expanded={isOpen} onClick={() => void open(isOpen ? null : r.id)} className="w-full text-right space-y-2 cursor-pointer">
                    <span className="flex items-center gap-2.5">
                      <GroupIcon icon={r.group.icon} color={r.group.color} className="w-9 h-9" />
                      <span className="flex-1 min-w-0">
                        <span className={`block truncate text-[13px] font-bold ${STRONG}`}>{r.group.name}</span>
                        <span className={`flex flex-wrap items-center gap-x-2 text-[11px] ${FAINT}`}><span className="inline-flex items-center gap-1"><Icon className="w-3 h-3" aria-hidden="true" />{label}</span><span>{REPORT_REASON_LABELS[r.reason] || r.reason}</span><span dir="ltr" className="inline-flex items-center font-mono"><Hash className="w-3 h-3" aria-hidden="true" />{r.reportNumber}</span></span>
                      </span>
                      <span className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold ${STATUS_CLASS[r.status]}`}>{REPORT_STATUS_LABELS[r.status]}</span>
                        {state && <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold ${state.cls}`}>{state.label}</span>}
                      </span>
                      <ChevronDown className={`w-4 h-4 shrink-0 text-[#a8a29e] transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </span>
                    <span className={`block text-xs ${FAINT}`}><Who player={r.reporter} /> أبلغ عن {r.kind === 'group' ? 'المجموعة' : <Who player={r.reported} />}<span className="block mt-0.5 text-[11px]">{when(r.createdAt)}</span></span>
                  </button>
                  <DeletionNotice deletion={r.deletion} evidenceUntil={r.evidenceUntil} />
                  {r.note && <p className={`p-2.5 text-xs [overflow-wrap:anywhere] ${SOFT} ${STRONG}`}>{r.note}</p>}
                  {r.adminReply && <SavedReply text={r.adminReply} repliedAt={r.adminRepliedAt ? when(r.adminRepliedAt) : ''} />}
                  <HandledBy of={r} />
                  {isOpen && (details ? (
                    <GroupReportBody details={details} canHandle={canHandle} canBlock={canBlock} isFounder={isFounder} busy={busy} onSuspend={(on) => suspend(r, on)} onDelete={() => remove(r)} onBlock={block} onReply={(p) => reply(r, p)} onImagesStop={stopImages} onAutoLift={liftAuto} onImageDelete={() => deleteImage(details.report)} onVoiceDelete={() => deleteVoice(details.report)} onAge={changeAge} token={token} />
                  ) : <div className={`py-4 flex justify-center ${FAINT}`}><Loader2 className="w-5 h-5 animate-spin" aria-label="جاري فتح البلاغ" /></div>)}
                  {isFounder && <ReportHide hidden={r.hidden} busy={busy} onHide={(hidden) => hide(r, hidden)} />}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
