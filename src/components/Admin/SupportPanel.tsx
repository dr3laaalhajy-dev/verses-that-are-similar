/**
 * "محادثات الدعم" of the dashboard (server: api/_lib/supportAdmin.ts): the requests that wait, my open and
 * closed conversations (the founder: everyone's), the name players see, and for the founder the numbers of
 * each admin. The server decides who sees and does what; here only what it would refuse is left out.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Ban, Check, Headset, Loader2, PhoneOff, RefreshCw, Star, Trash2 } from 'lucide-react';
import { DISPLAY_NAME_MAX, REQUEUE_AFTER_MS } from '../../../api/_lib/supportText';
import { toast } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import type { SupportMessage } from '../../lib/supportStore';
import { listTimeLabel, timeLabel } from '../chat/chatFormat';
import { SupportComposer, SupportMessages } from '../support/SupportThread';

const LIST_MS = 10_000;
const THREAD_MS = 4_000;
/** They fill the field: the admin reads and sends. */
export const QUICK_REPLIES = [
  'سأتحقق من الأمر وأعود إليك بعد قليل.',
  'هل يمكنك أن تشرح لي ما حدث خطوة بخطوة؟',
  'ما نوع جهازك؟ وهل تستعمل التطبيق أم الموقع؟',
  'أغلق التطبيق وافتحه من جديد، ثم أخبرني بالنتيجة.',
  'هل بقي شيء آخر أساعدك فيه؟',
  'سعدت بخدمتك، بارك الله فيك.',
] as const;

interface Player { id: number; name: string; username: string; uniquePlayerId: string | null }
interface Ticket {
  id: number; status: 'waiting' | 'active' | 'closed'; player: Player | null; adminName: string | null; mine: boolean; createdAt: string; acceptedAt: string | null;
  lastMessageAt: string; silent: boolean; closedAt?: string; closedBy?: 'player' | 'admin'; unread?: boolean;
  text?: string; requeued?: boolean; refused?: string; rating?: { solved: boolean | null; stars: number | null; note: string | null };
}
interface Lists { visible: boolean; displayName: string | null; waiting: Ticket[]; open: Ticket[]; closed: Ticket[]; moreClosed: boolean }
interface TeamAdmin {
  id: number; name: string; displayName: string | null; conversations: number; ratings: number; stars: number | null; solvedPercent: number | null;
  notes: { ticketId: number; note: string | null; solved: boolean | null; stars: number | null; at: string }[];
}
type Answer = { ok: boolean; status: number; body: any; error: string };

async function call(token: string, input: Record<string, unknown>, method: 'GET' | 'POST' = 'POST'): Promise<Answer> {
  const query = method === 'GET' ? `&${new URLSearchParams(input as Record<string, string>)}` : '';
  try {
    const res = await fetch(`/api/admin?action=support${query}`, {
      method, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(input) } : {}),
    });
    const body = await res.json().catch(() => null);
    return { ok: res.ok && Boolean(body), status: res.status, body, error: body?.message || 'تعذر تنفيذ الطلب، حاول مرة أخرى' };
  } catch {
    return { ok: false, status: 0, body: null, error: 'تعذر الاتصال بالخادم' };
  }
}

const CARD = 'bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
const SMALL = 'text-[11px] text-[#78716c] dark:text-regalGold-300/75';
const MAIN = 'min-h-10 px-4 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-default';
const PLAIN = 'min-h-10 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#57534e] dark:text-regalGold-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40';
const RED = 'min-h-10 px-3 rounded-xl bg-[#fee2e2]/50 dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 text-xs font-bold text-[#b91c1c] dark:text-rose-300 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40';

const playerLabel = (p: Player | null) => (p ? p.name || p.username || 'لاعب' : 'حساب محذوف');

export default function SupportPanel({ token, isFounder, canHandle, onCount }: { token: string; isFounder: boolean; canHandle: boolean; onCount: (n: number) => void }) {
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'waiting' | 'open' | 'closed' | 'team'>('waiting');
  const [openId, setOpenId] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  /** Closed ones read after the first page. */
  const [older, setOlder] = useState<Ticket[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    const answer = await call(token, { view: 'list' }, 'GET');
    if (mine !== asked.current) return;
    if (!answer.ok) { setError(answer.error); return; }
    setError(null);
    setLists(answer.body);
    onCount(answer.body.waiting.length + answer.body.open.filter((t: Ticket) => t.unread).length);
  }, [token, onCount]);
  useEffect(() => {
    if (openId !== null) return;
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, LIST_MS);
    return () => { clearInterval(timer); asked.current += 1; };
  }, [load, openId]);

  const accept = async (ticket: Ticket) => {
    setBusy(ticket.id);
    const answer = await call(token, { op: 'accept', ticketId: ticket.id });
    setBusy(null);
    if (answer.ok) { setTab('open'); setOpenId(ticket.id); return; }
    toast.error(answer.error);
    void load();
  };
  const loadOlder = async () => {
    const last = [...(lists?.closed ?? []), ...older].at(-1);
    if (!last) return;
    const answer = await call(token, { view: 'list', before: String(last.id) }, 'GET');
    if (!answer.ok) { toast.error(answer.error); return; }
    setOlder((now) => [...now, ...answer.body.closed]);
    setOlderMore(answer.body.moreClosed);
  };

  if (openId !== null) return <Conversation key={openId} token={token} id={openId} isFounder={isFounder} canHandle={canHandle} onBack={() => setOpenId(null)} />;
  if (!lists) {
    return (
      <div className={`${CARD} py-14 flex flex-col items-center gap-3 text-center`}>
        {error ? <><p className="text-sm font-bold">{error}</p><button type="button" onClick={() => void load()} className={PLAIN}><RefreshCw className="w-4 h-4" aria-hidden="true" />إعادة المحاولة</button></>
          : <Loader2 role="status" aria-label="جاري التحميل" className="w-6 h-6 animate-spin text-[#065f46]" />}
      </div>
    );
  }
  const closed = [...lists.closed, ...older.filter((t) => !lists.closed.some((c) => c.id === t.id))];
  const tabs = [['waiting', `الطلبات (${lists.waiting.length})`], ['open', `المفتوحة (${lists.open.length})`], ['closed', 'المغلقة'], ...(isFounder ? [['team', 'المشرفون'] as const] : [])] as const;
  return (
    <section data-support-panel className="space-y-3 text-[#1c1917] dark:text-regalGold-100" dir="rtl">
      <div className={`${CARD} space-y-3`}>
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0"><Headset className="w-[18px] h-[18px]" aria-hidden="true" /></span>
          <h2 className="flex-1 text-[15px] font-bold">محادثات الدعم</h2>
          <button type="button" onClick={() => void load()} aria-label="تحديث" className={PLAIN}><RefreshCw className="w-4 h-4" aria-hidden="true" /></button>
        </div>
        {!lists.visible && <p role="status" className="text-xs font-bold text-[#92400e] dark:text-amber-300">الخدمة مخفية عن اللاعبين الآن: لا تصل طلبات جديدة، ولا يرى اللاعب محادثته.</p>}
        {error && <p role="alert" className="text-xs font-bold text-[#b91c1c] dark:text-rose-300">{error}</p>}
        {canHandle && <NameForm key={lists.displayName ?? ''} token={token} role={isFounder ? 'المؤسس' : 'المشرف'} saved={lists.displayName} onSaved={() => void load()} />}
        <div role="tablist" className={`grid gap-1 p-1 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 ${isFounder ? 'grid-cols-4' : 'grid-cols-3'}`}>
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`min-h-10 px-1 rounded-lg text-[11px] sm:text-xs font-bold cursor-pointer ${tab === id ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{label}</button>
          ))}
        </div>
      </div>

      {tab === 'waiting' && (lists.waiting.length ? lists.waiting.map((t) => (
        <article key={t.id} data-support-request={t.id} className={`${CARD} space-y-2.5`}>
          <div className="flex items-center justify-between gap-2">
            <b className="text-[13px] truncate">{playerLabel(t.player)}</b>
            <span className={SMALL}>{listTimeLabel(t.createdAt)}</span>
          </div>
          {t.requeued && <p className="text-[11px] font-bold text-[#92400e] dark:text-amber-300">كان مع مشرف آخر وعاد إلى القائمة</p>}
          <p dir="auto" className="text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{t.text}</p>
          {t.refused && <p className={SMALL}>{t.refused}</p>}
          <div className="flex gap-2">
            {canHandle && !t.refused && <button type="button" disabled={busy !== null || !lists.displayName} onClick={() => void accept(t)} className={`${MAIN} flex-1`}>{busy === t.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}قبول</button>}
            {(t.requeued || isFounder) && <button type="button" onClick={() => setOpenId(t.id)} className={PLAIN}>عرض المحادثة</button>}
          </div>
          {canHandle && !lists.displayName && !t.refused && <p className="text-[11px] font-bold text-[#92400e] dark:text-amber-300">اكتب اسمك الظاهر للاعبين في الأعلى أولاً</p>}
        </article>
      )) : <Empty text="لا طلبات تنتظر الآن" />)}
      {tab === 'open' && (lists.open.length ? lists.open.map((t) => <Row key={t.id} ticket={t} onOpen={() => setOpenId(t.id)} />) : <Empty text="لا محادثات مفتوحة" />)}
      {tab === 'closed' && (closed.length ? (
        <>
          {closed.map((t) => <Row key={t.id} ticket={t} onOpen={() => setOpenId(t.id)} />)}
          {(olderMore ?? lists.moreClosed) && <button type="button" onClick={() => void loadOlder()} className={`${PLAIN} w-full`}>عرض الأقدم</button>}
        </>
      ) : <Empty text="لا محادثات مغلقة" />)}
      {tab === 'team' && isFounder && <Team token={token} onOpen={setOpenId} />}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => <p className={`${CARD} py-12 text-center text-sm text-[#78716c] dark:text-regalGold-300/75`}>{text}</p>;

const Row = ({ ticket: t, onOpen }: { ticket: Ticket; onOpen: () => void }) => (
  <button type="button" data-support-row={t.id} onClick={onOpen} className={`${CARD} w-full flex items-center gap-3 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850`}>
    <span className="flex-1 min-w-0">
      <b className="block text-[13px] truncate">{playerLabel(t.player)}</b>
      <span className={SMALL}>{t.adminName ?? 'لم يقبله مشرف'}{t.closedBy && ` · أنهاها ${t.closedBy === 'player' ? 'اللاعب' : 'المشرف'}`}</span>
    </span>
    {t.unread && <span role="img" aria-label="رسالة جديدة" className="w-2.5 h-2.5 rounded-full bg-[#dc2626] shrink-0" />}
    <span className={SMALL}>{listTimeLabel(t.closedAt ?? t.lastMessageAt)}</span>
  </button>
);

function NameForm({ token, role, saved, onSaved }: { token: string; role: string; saved: string | null; onSaved: () => void }) {
  const [name, setName] = useState(saved ?? '');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const answer = await call(token, { op: 'name', name });
    setBusy(false);
    if (!answer.ok) { toast.error(answer.error); return; }
    toast.success('حُفظ اسمك الظاهر للاعبين');
    onSaved();
  };
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-1.5">
      <label htmlFor="support-name" className={SMALL}>اسمك الظاهر للاعبين</label>
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-bold shrink-0">{role}</span>
        <input id="support-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={DISPLAY_NAME_MAX} className="flex-1 min-w-0 min-h-10 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-base sm:text-sm text-right focus:outline-none focus:border-[#065f46]" />
        <button type="submit" disabled={busy || !name.trim() || name.trim() === saved} className={MAIN}>حفظ</button>
      </div>
    </form>
  );
}

function Conversation({ token, id, isFounder, canHandle, onBack }: { token: string; id: number; isFounder: boolean; canHandle: boolean; onBack: () => void }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastSeq = useRef(0);
  const loading = useRef<Promise<void> | null>(null);
  const alive = useRef(true);

  const load = useCallback((): Promise<void> => {
    loading.current ??= (async () => {
      for (let more = true; more && alive.current;) {
        const answer = await call(token, { view: 'messages', ticketId: String(id), after: String(lastSeq.current), ...(document.hidden ? {} : { open: '1' }) }, 'GET');
        if (!alive.current) return;
        if (!answer.ok) { setError(answer.error); if (answer.status === 404) setTicket(null); return; }
        setError(null);
        setTicket(answer.body.ticket);
        const found: SupportMessage[] = answer.body.messages;
        if (found.length) { lastSeq.current = found.at(-1)!.seq; setMessages((now) => [...now, ...found]); }
        more = answer.body.more;
      }
    })().finally(() => { loading.current = null; });
    return loading.current;
  }, [token, id]);
  useEffect(() => {
    alive.current = true;
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, THREAD_MS);
    return () => { alive.current = false; clearInterval(timer); };
  }, [load]);
  const again = async () => { await loading.current; await load(); };

  const send = async (clientId: string, body: string) => {
    const answer = await call(token, { op: 'send', ticketId: id, clientId, body });
    await again();
    return answer.ok ? null : answer.error;
  };
  const act = async (input: Record<string, unknown>, title: string, message: string, confirmLabel: string): Promise<boolean> => {
    if (!(await appConfirm(message, { title, tone: 'danger', confirmLabel, cancelLabel: 'رجوع' }))) return false;
    setBusy(true);
    const answer = await call(token, input);
    setBusy(false);
    if (!answer.ok) toast.error(answer.error);
    return answer.ok;
  };
  const close = async () => { if (await act({ op: 'close', ticketId: id }, 'إنهاء المحادثة', 'تنتهي المحادثة عند الطرفين، ولا يمكن الكتابة فيها بعد ذلك.', 'إنهاء')) await again(); };
  const remove = async () => { if (await act({ op: 'delete', ticketId: id }, 'حذف المحادثة', 'تُحذف المحادثة ورسائلها وملاحظة التقييم نهائياً، ولا يمكن التراجع.', 'حذف نهائي')) onBack(); };
  const block = async () => {
    if (await act({ op: 'block', playerId: ticket?.player?.id, blocked: true }, 'منع اللاعب من الدعم', 'لن يستطيع هذا اللاعب فتح طلبات دعم جديدة، ويُغلق طلبه المفتوح. يمكنك التراجع من قائمة المشرفين.', 'منع')) { toast.success('مُنع اللاعب من خدمة الدعم'); await again(); }
  };

  const writes = canHandle && ticket?.status === 'active' && ticket.mine;
  return (
    <section data-support-conversation={id} dir="rtl" className="h-[calc(100dvh-6.5rem)] min-h-[420px] flex flex-col overflow-hidden rounded-[18px] bg-[#fdfbf7] dark:bg-obsidian-950 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100">
      <header className="shrink-0 p-2.5 flex flex-wrap items-center gap-2 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
        <button type="button" onClick={onBack} aria-label="رجوع إلى القائمة" className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850"><ArrowRight className="w-5 h-5" aria-hidden="true" /></button>
        <span className="flex-1 min-w-[120px]">
          <b className="block text-sm truncate">{ticket ? playerLabel(ticket.player) : ''}</b>
          <span className={SMALL}>{ticket?.player?.uniquePlayerId}{ticket?.adminName && ` · ${ticket.adminName}`}</span>
        </span>
        {ticket && ticket.status !== 'closed' && (isFounder || writes) && <button type="button" disabled={busy} onClick={() => void close()} className={RED}><PhoneOff className="w-4 h-4" aria-hidden="true" />إنهاء</button>}
        {isFounder && ticket && (
          <>
            {ticket.player && <button type="button" disabled={busy} onClick={() => void block()} className={PLAIN}><Ban className="w-4 h-4" aria-hidden="true" />منع من الدعم</button>}
            <button type="button" disabled={busy} onClick={() => void remove()} aria-label="حذف المحادثة" className={RED}><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
          </>
        )}
      </header>
      {error && <p role="alert" className="shrink-0 p-3 text-center text-xs font-bold text-[#b91c1c] dark:text-rose-300">{error}</p>}
      {writes && ticket.silent && ticket.acceptedAt && (
        <p role="status" className="shrink-0 px-3 py-2 text-center bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-[#92400e] dark:text-amber-300">
          أُرسل الترحيب تلقائياً. اكتب رسالتك قبل {timeLabel(new Date(Date.parse(ticket.acceptedAt) + REQUEUE_AFTER_MS).toISOString())} وإلا عاد الطلب إلى القائمة.
        </p>
      )}
      <SupportMessages messages={messages} mine="admin" playerName={playerLabel(ticket?.player ?? null)} bottom={ticket?.status === 'closed' ? (
        <div className={`${CARD} mt-4 text-center text-xs space-y-1`}>
          <p className="font-bold">انتهت المحادثة</p>
          {ticket.rating && <Rating {...ticket.rating} />}
        </div>
      ) : undefined} />
      {writes && <SupportComposer send={send} quick={QUICK_REPLIES} />}
    </section>
  );
}

const Rating = ({ solved, stars, note }: { solved: boolean | null; stars: number | null; note: string | null }) => (
  <span className="block text-xs leading-relaxed">
    {solved !== null && <span className="ml-2 font-bold">{solved ? 'حُلّت المشكلة' : 'لم تُحل المشكلة'}</span>}
    {stars !== null && <span className="inline-flex items-center gap-1 font-bold tabular-nums"><Star className="w-3.5 h-3.5 fill-regalGold-400 text-regalGold-400" aria-hidden="true" />{stars} من 5</span>}
    {note && <span dir="auto" className="block mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{note}</span>}
  </span>
);

function Team({ token, onOpen }: { token: string; onOpen: (id: number) => void }) {
  const [data, setData] = useState<{ admins: TeamAdmin[]; blocked: Player[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const answer = await call(token, { view: 'team' }, 'GET');
    if (answer.ok) { setData(answer.body); setError(null); } else setError(answer.error);
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  const unblock = async (playerId: number) => {
    const answer = await call(token, { op: 'block', playerId, blocked: false });
    if (!answer.ok) toast.error(answer.error);
    void load();
  };
  if (error) return <Empty text={error} />;
  if (!data) return <div className={`${CARD} py-12 flex justify-center`}><Loader2 role="status" aria-label="جاري التحميل" className="w-6 h-6 animate-spin text-[#065f46]" /></div>;
  return (
    <>
      {data.admins.length === 0 && <Empty text="لا أرقام بعد" />}
      {data.admins.map((a) => (
        <article key={a.id} data-support-admin={a.id} className={`${CARD} space-y-3`}>
          <p className="text-[13px] font-bold">{a.displayName ?? a.name} {a.displayName && a.name && <span className={SMALL}>({a.name})</span>}</p>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {([['المحادثات', a.conversations], ['متوسط النجوم', a.stars ?? 'لا يوجد'], ['حُلّت المشكلة', a.solvedPercent === null ? 'لا يوجد' : `${a.solvedPercent}%`]] as const).map(([label, value]) => (
              <div key={label} className="p-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850"><dt className={SMALL}>{label}</dt><dd className="text-sm font-bold tabular-nums">{value}</dd></div>
            ))}
          </dl>
          {a.notes.map((n) => (
            <button key={n.ticketId} type="button" onClick={() => onOpen(n.ticketId)} className="w-full p-2.5 rounded-xl border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-right cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850"><Rating {...n} /></button>
          ))}
        </article>
      ))}
      {data.blocked.length > 0 && (
        <div className={`${CARD} space-y-2`}>
          <p className="text-[13px] font-bold">ممنوعون من خدمة الدعم</p>
          {data.blocked.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2"><span className="text-[13px] truncate">{playerLabel(p)}</span><button type="button" onClick={() => void unblock(p.id)} className={PLAIN}>إلغاء المنع</button></div>
          ))}
        </div>
      )}
    </>
  );
}
