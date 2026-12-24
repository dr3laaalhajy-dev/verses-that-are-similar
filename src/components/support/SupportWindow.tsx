import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Headset, Hourglass, Info, Loader2, PhoneOff, Star, UserRoundSearch } from 'lucide-react';
import { SUPPORT_NOTE_MAX, SUPPORT_TEXT_MAX, SUPPORT_TEXT_MIN } from '../../../api/_lib/supportText';
import { toast, useApp } from '../../contexts/AppContext';
import { appConfirm } from '../../lib/appDialog';
import { supportStore, useSupport } from '../../lib/supportStore';
import { useAboveKeyboard } from '../chat/ChatWindow';
import { timeLabel } from '../chat/chatFormat';
import { SupportComposer, SupportMessages, useClientId } from './SupportThread';

export const SUPPORT_PRIVACY = 'هذه المحادثة مع إدارة متين، وقد يطّلع عليها المؤسس';
/** Nothing opens over a challenge that is being played. */
const BUSY_VIEWS = new Set(['challenge', 'speed_challenge', 'group_waiting', 'group_game', 'islamic_quiz', 'daily_chest_challenge']);

const PRIMARY = 'w-full min-h-12 px-4 rounded-[14px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-default';
const SECOND = 'w-full min-h-12 px-4 rounded-[14px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-sm font-bold text-[#57534e] dark:text-regalGold-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40';
const SOFT = 'text-[13px] leading-relaxed text-[#57534e] dark:text-regalGold-300/80';
const FIELD = 'w-full px-3.5 py-3 resize-none rounded-[14px] bg-white dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-base sm:text-sm leading-relaxed text-right placeholder:text-[#a8a29e] focus:outline-none focus:border-[#065f46]';

/** Back (browser or Android) closes the window and does not leave the page. */
function useBackCloses(isOpen: boolean, view: string) {
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    if (!isOpen || window.history.state?.view !== viewRef.current) return;
    window.history.pushState({ ...window.history.state, support: true }, '', window.location.href);
    const onPop = () => supportStore.close();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (window.history.state?.support) window.history.back();
    };
  }, [isOpen]);
}

export const SupportWindow: React.FC = () => {
  const app = useApp();
  const state = useSupport();
  const box = useRef<HTMLDivElement>(null);
  const isOpen = state.isOpen;

  useEffect(() => { supportStore.start(app.playerId); }, [app.playerId]);
  useEffect(() => { supportStore.setBusy(BUSY_VIEWS.has(app.view)); }, [app.view]);
  useEffect(() => { if (state.opensLater) toast.info('قبل مشرف طلبك. تُفتح المحادثة عند خروجك من التحدي.'); }, [state.opensLater]);
  useAboveKeyboard(box, isOpen);
  useBackCloses(isOpen, app.view);

  if (!isOpen || !app.playerId) return null;
  const { ticket } = state;
  return (
    <div className="fixed inset-0 z-50 md:flex md:items-center md:justify-center md:p-4 bg-[#fdfbf7] dark:bg-obsidian-950 md:bg-black/50 md:dark:bg-black/60" dir="rtl">
      <div
        ref={box} role="dialog" aria-modal="true" aria-label="التواصل مع الإدارة"
        className="absolute md:relative inset-x-0 top-[var(--chat-top,0px)] md:top-0 h-[var(--chat-height,100dvh)] md:h-[min(86dvh,760px)] w-full md:max-w-xl flex flex-col overflow-hidden bg-[#fdfbf7] dark:bg-obsidian-950 text-[#1c1917] dark:text-regalGold-100 md:rounded-[20px] md:shadow-xl pt-[env(safe-area-inset-top,0px)] md:pt-0"
      >
        <header className="shrink-0 h-[60px] px-3 flex items-center gap-2.5 bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <button type="button" onClick={() => supportStore.close()} aria-label="إغلاق النافذة" className="w-10 h-10 -mr-1 shrink-0 rounded-full flex items-center justify-center hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer">
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
          <span className="w-10 h-10 shrink-0 rounded-full bg-[#064e3b] dark:bg-holyEmerald-600 text-white flex items-center justify-center"><Headset className="w-5 h-5" aria-hidden="true" /></span>
          <span className="flex-1 min-w-0 text-sm sm:text-base font-bold truncate">{ticket?.status === 'active' && ticket.adminName ? ticket.adminName : 'إدارة متين'}</span>
          {ticket?.status === 'active' && <EndButton label="إنهاء" />}
        </header>
        {!state.loaded ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            {state.error
              ? <><p className={SOFT}>{state.error}</p><button type="button" onClick={() => void supportStore.poll()} className={`${SECOND} max-w-xs`}>إعادة المحاولة</button></>
              : <Loader2 role="status" aria-label="جاري التحميل" className="w-7 h-7 animate-spin text-[#064e3b] dark:text-holyEmerald-400" />}
          </div>
        ) : !ticket ? <NewRequest blocked={state.blocked} retryAt={state.retryAt} />
          : ticket.status === 'waiting' ? <Waiting requeued={ticket.requeued} />
            : (
              <>
                <p data-support-privacy className="shrink-0 px-3 py-2 flex items-center justify-center gap-1.5 bg-[#fef3c7] dark:bg-amber-500/15 text-[11px] font-bold text-center text-[#92400e] dark:text-amber-300">
                  <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /><span>{SUPPORT_PRIVACY}</span>
                </p>
                <SupportMessages messages={state.messages} mine="player" bottom={ticket.status === 'closed' ? <Closed key={ticket.id} canRate={ticket.canRate} byMe={ticket.closedBy === 'player'} /> : undefined} />
                {ticket.status === 'active' && ticket.canSwitch && <SwitchButton />}
                {ticket.status === 'active' && <SupportComposer key={ticket.id} send={supportStore.send} />}
              </>
            )}
      </div>
    </div>
  );
};

const NewRequest: React.FC<{ blocked: boolean; retryAt: string | null }> = ({ blocked, retryAt }) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clientId = useClientId();
  const clean = text.trim();
  const length = [...clean].length;
  const waits = retryAt !== null && Date.parse(retryAt) > Date.now();
  if (blocked) return <p className={`flex-1 flex items-center justify-center p-6 text-center ${SOFT}`}>خدمة الدعم غير متاحة لحسابك.</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const failed = await supportStore.submit(clientId(clean), clean);
    setSending(false);
    setError(failed);
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      <h2 className="text-base font-bold">ما المشكلة التي تواجهك؟</h2>
      <p className={SOFT}>اكتبها أولاً، ثم يقبل طلبك أحد المشرفين وتبدأ المحادثة. لا تكتب كلمة مرورك، فالإدارة لا تطلبها أبداً.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} aria-label="نص المشكلة" placeholder="مثال: لم تُحسب نقاطي بعد التحدي الجماعي" className={FIELD} />
      <p className={`text-[11px] font-bold ${length > SUPPORT_TEXT_MAX ? 'text-[#b91c1c] dark:text-rose-300' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{length < SUPPORT_TEXT_MIN ? `${SUPPORT_TEXT_MIN} أحرف على الأقل` : `${length} من ${SUPPORT_TEXT_MAX}`}</p>
      <p className="flex items-center gap-1.5 text-[11px] text-[#78716c] dark:text-regalGold-300/75"><Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />{SUPPORT_PRIVACY}</p>
      {waits && <p role="status" className="text-xs font-bold text-[#92400e] dark:text-amber-300">يمكنك فتح طلب جديد بعد الساعة {timeLabel(retryAt!)}</p>}
      {error && <p role="alert" className="text-xs font-bold text-[#b91c1c] dark:text-rose-300">{error}</p>}
      <button type="submit" disabled={sending || length < SUPPORT_TEXT_MIN || length > SUPPORT_TEXT_MAX} className={PRIMARY}>{sending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}إرسال الطلب</button>
    </form>
  );
};

const Waiting: React.FC<{ requeued: boolean }> = ({ requeued }) => (
  <div data-support-waiting className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-3 p-6 text-center">
    <span className="w-16 h-16 rounded-full bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center">
      {requeued ? <UserRoundSearch className="w-8 h-8" aria-hidden="true" /> : <Hourglass className="w-8 h-8" aria-hidden="true" />}
    </span>
    <h2 role="status" className="text-base font-bold">{requeued ? 'نبحث لك عن مشرف آخر' : 'وصل طلبك إلى الإدارة'}</h2>
    <p className={`max-w-xs ${SOFT}`}>يمكنك إغلاق المحادثة إلى أن يقبلك مشرف، وسيصلك تنبيه.</p>
    <div className="w-full max-w-xs space-y-2 pt-2">
      <button type="button" onClick={() => supportStore.close()} className={PRIMARY}>إغلاق والانتظار</button>
      <EndButton label="إلغاء الطلب" wide />
    </div>
  </div>
);

const EndButton: React.FC<{ label: string; wide?: boolean }> = ({ label, wide }) => {
  const [busy, setBusy] = useState(false);
  const end = async () => {
    const sure = await appConfirm(wide ? 'يُلغى طلبك قبل أن يقبله مشرف.' : 'تنتهي المحادثة، ولا يمكن الكتابة فيها بعد ذلك.', {
      title: wide ? 'إلغاء الطلب' : 'إنهاء المحادثة', tone: 'danger', confirmLabel: label, cancelLabel: 'رجوع',
    });
    if (!sure) return;
    setBusy(true);
    const failed = await supportStore.end();
    setBusy(false);
    if (failed) toast.error(failed);
  };
  return (
    <button type="button" disabled={busy} onClick={() => void end()} className={wide ? SECOND : 'min-h-10 px-3 shrink-0 rounded-[12px] bg-[#fee2e2]/60 dark:bg-rose-500/15 text-xs font-bold text-[#b91c1c] dark:text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-40'}>
      {!wide && <PhoneOff className="w-4 h-4" aria-hidden="true" />}{label}
    </button>
  );
};

const SwitchButton: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const change = async () => {
    const sure = await appConfirm('يعود طلبك إلى القائمة ليقبله مشرف غيره، وتبقى رسائلك محفوظة.', { title: 'طلب مشرف آخر', confirmLabel: 'طلب مشرف آخر', cancelLabel: 'رجوع' });
    if (!sure) return;
    setBusy(true);
    const failed = await supportStore.switchAdmin();
    setBusy(false);
    if (failed) toast.error(failed);
  };
  return (
    <div data-support-switch className="shrink-0 px-3 py-2 bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
      <button type="button" disabled={busy} onClick={() => void change()} className={SECOND}><UserRoundSearch className="w-4 h-4" aria-hidden="true" />طلب مشرف آخر</button>
    </div>
  );
};

/** The end of a conversation: the rating is optional, in any part of it, and can be passed over. */
const Closed: React.FC<{ canRate: boolean; byMe: boolean }> = ({ canRate, byMe }) => {
  const [solved, setSolved] = useState<boolean>();
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState('');
  const [skipped, setSkipped] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nothing = solved === undefined && !stars && !note.trim();
  const submit = async () => {
    setSending(true);
    setError(null);
    const failed = await supportStore.rate({ ...(solved !== undefined ? { solved } : {}), ...(stars ? { stars } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    setSending(false);
    setError(failed);
    if (!failed) toast.success('شكراً لك، وصل تقييمك');
  };
  return (
    <div data-support-closed className="mt-5 p-4 rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
      <p role="status" className="text-center text-sm font-bold">{byMe ? 'أنهيت هذه المحادثة' : 'أنهت الإدارة هذه المحادثة'}</p>
      {canRate && !skipped ? (
        <>
          <p className="text-sm font-bold">هل حُلّت مشكلتك؟</p>
          <div role="radiogroup" aria-label="هل حُلّت مشكلتك؟" className="grid grid-cols-2 gap-2">
            {([['نعم', true], ['لا', false]] as const).map(([label, value]) => (
              <button key={label} type="button" role="radio" aria-checked={solved === value} onClick={() => setSolved(solved === value ? undefined : value)}
                className={`min-h-11 rounded-[12px] border-[0.5px] text-sm font-bold cursor-pointer ${solved === value ? 'bg-[#064e3b] dark:bg-holyEmerald-600 border-transparent text-white' : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20'}`}>{label}</button>
            ))}
          </div>
          <div role="radiogroup" aria-label="تقييم المحادثة" className="flex justify-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} من 5`} onClick={() => setStars(stars === n ? 0 : n)} className="w-11 h-11 flex items-center justify-center cursor-pointer">
                <Star className={`w-7 h-7 ${n <= stars ? 'fill-regalGold-400 text-regalGold-400' : 'text-[#d6d3d1] dark:text-regalGold-300/40'}`} aria-hidden="true" />
              </button>
            ))}
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={SUPPORT_NOTE_MAX} rows={2} aria-label="ملاحظة" placeholder="ملاحظة (اختياري)" className={FIELD} />
          {error && <p role="alert" className="text-xs font-bold text-[#b91c1c] dark:text-rose-300">{error}</p>}
          <button type="button" disabled={nothing || sending} onClick={() => void submit()} className={PRIMARY}>إرسال التقييم</button>
          <button type="button" onClick={() => { setSkipped(true); supportStore.close(); }} className={SECOND}>تجاوز</button>
        </>
      ) : <button type="button" onClick={() => supportStore.startOver()} className={SECOND}>فتح طلب جديد</button>}
    </div>
  );
};
