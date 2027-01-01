/**
 * Stopping the images and the voice of a player, or the whole chat, without a report: a parent who wrote to us, for example. In the edit
 * window of "إدارة المستخدمين", for the founder and who handles the reports; the server refuses everybody else. The stops are those of the
 * reports (ops images-stop and age-withdraw); here a short reason is asked for, and kept in the activity log.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImageOff, Loader2, MessageSquareOff, RotateCcw } from 'lucide-react';
import { STOP_REASON_MAX, STOP_REASON_MSG, cleanStopReason } from '../../../api/_lib/chatStopReason';
import type { PlayerStops } from '../../../api/_lib/chatPlayerStops';

export type StopKind = 'images' | 'chat';
/** What the button of this kind does now, and the words before it is done. */
export function stopStep(kind: StopKind, view: PlayerStops): { stop: boolean; label: string; state: string; before: string; done: string } {
  if (kind === 'images') {
    const stop = view.images !== 'admin';
    return {
      stop,
      label: stop ? 'إيقاف الصور والصوت' : 'إعادة الصور والصوت',
      state: view.images === null ? 'الصور والصوت: مسموحان' : view.images === 'admin' ? 'الصور والصوت: أوقفتهما الإدارة' : 'الصور والصوت: موقوفان تلقائياً بسبب بلاغ، ورفع ذلك من قسم البلاغات',
      before: stop
        ? 'لا يستطيع اللاعب إرسال صور ولا رسائل صوتية، لا إلى صديق ولا في مجموعة. ويبقى ما يستقبله، وما أرسله من قبل، ورسائله المكتوبة.'
        : 'يستطيع اللاعب إرسال الصور والرسائل الصوتية من جديد، إن كانت متاحة.',
      done: stop ? 'توقف إرسال الصور والصوت' : 'عاد إرسال الصور والصوت',
    };
  }
  const stop = view.chat === null;
  return {
    stop,
    label: stop ? 'إيقاف الشات كله' : 'إعادة الشات',
    state: stop ? 'الشات: غير موقوف' : view.chat === 'player' ? 'الشات: مقفل، أجاب اللاعب "لا" عن العمر' : 'الشات: أوقفته الإدارة',
    before: stop
      ? 'يتوقف الشات والمجموعات والصور والصوت في حسابه فوراً، ويخرج من كل مجموعاته. ولا تحذف رسائله السابقة، ويبقى اللعب والأصدقاء.'
      : 'يُسأل اللاعب عن عمره من جديد، ويُفتح له الشات إن أجاب "نعم". ولا يعود إلى مجموعاته السابقة من نفسه.',
    done: stop ? 'توقف الشات في حساب اللاعب' : 'رُفع إيقاف الشات، ويُسأل اللاعب عن عمره عند دخوله',
  };
}

const QUICK = 'طلب ولي الأمر';
const BUTTON = 'min-h-11 px-3 rounded-[12px] font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer';

export function StopForm({ kind, view, reason, busy, onReason, onConfirm, onCancel }: {
  kind: StopKind; view: PlayerStops; reason: string; busy: boolean; onReason: (text: string) => void; onConfirm: () => void; onCancel: () => void;
}) {
  const step = stopStep(kind, view);
  return (
    <div data-stop-form={kind} className="space-y-2.5 p-3 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
      <p className="text-xs leading-relaxed text-[#1c1917] dark:text-regalGold-100">{step.before}</p>
      <label htmlFor="chat-stop-reason" className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70">السبب، ويُحفظ في سجل النشاط. لا تكتب فيه معلومات شخصية</label>
      <input
        id="chat-stop-reason"
        value={reason}
        maxLength={STOP_REASON_MAX}
        autoComplete="off"
        placeholder={`مثال: ${QUICK}`}
        onChange={(e) => onReason(e.target.value)}
        className="w-full min-h-11 px-3 bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] text-base sm:text-sm text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46]"
      />
      <button type="button" data-quick-reason disabled={busy} onClick={() => onReason(QUICK)} className="min-h-9 px-3 rounded-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] font-bold text-[#57534e] dark:text-regalGold-200 cursor-pointer disabled:opacity-50">{QUICK}</button>
      <div className="flex gap-2">
        <button
          type="button"
          data-confirm-stop
          disabled={busy || !cleanStopReason(reason)}
          onClick={onConfirm}
          className={`${BUTTON} flex-1 text-white ${step.stop ? 'bg-[#b91c1c] dark:bg-rose-600' : 'bg-[#064e3b] dark:bg-holyEmerald-600'}`}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{step.label}</span>
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={`${BUTTON} border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200`}>إلغاء</button>
      </div>
    </div>
  );
}

export default function PlayerChatStop({ token, player }: { token: string; player: { id: number } }) {
  const [view, setView] = useState<PlayerStops | null>(null);
  const [asking, setAsking] = useState<StopKind | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Two quick presses send one request. */
  const sending = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin?action=reports&view=player-stops&playerId=${player.id}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return setView(data);
      setView(null);
      setMessage({ ok: false, text: data.message || 'تعذر تحميل حالة الشات' });
    } catch {
      setView(null);
      setMessage({ ok: false, text: 'تعذر الاتصال بالخادم' });
    }
  }, [token, player.id]);
  useEffect(() => { void load(); }, [load]);

  const apply = async () => {
    if (!view || !asking || sending.current) return;
    const why = cleanStopReason(reason);
    if (!why) return setMessage({ ok: false, text: STOP_REASON_MSG });
    const step = stopStep(asking, view);
    const body = asking === 'images' ? { op: 'images-stop', stopped: step.stop } : { op: 'age-withdraw', withdrawn: step.stop };
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin?action=reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...body, playerId: player.id, reason: why }),
      });
      const data = await res.json().catch(() => ({}));
      setMessage({ ok: res.ok, text: res.ok ? step.done : data.message || 'تعذر تنفيذ الطلب' });
      if (res.ok) {
        setAsking(null);
        setReason('');
        await load();
      }
    } catch {
      setMessage({ ok: false, text: 'تعذر الاتصال بالخادم' });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <section data-player-chat-stop className="mt-5 pt-4 border-t border-[#efeae0] dark:border-regalGold-500/15 space-y-3">
      <h5 className="flex items-center gap-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
        <MessageSquareOff className="w-4 h-4 text-[#92400e] dark:text-regalGold-300" />
        <span>الشات والصور والصوت</span>
      </h5>

      {!view && !message && <Loader2 className="w-4 h-4 animate-spin text-[#78716c] mx-auto" />}
      {view && (['images', 'chat'] as const).map((kind) => {
        const step = stopStep(kind, view);
        const Icon = !step.stop ? RotateCcw : kind === 'images' ? ImageOff : MessageSquareOff;
        return (
          <div key={kind} className="space-y-2">
            <p data-stop-state={kind} className="text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-200/70">{step.state}</p>
            {asking === kind ? (
              <StopForm kind={kind} view={view} reason={reason} busy={busy} onReason={setReason} onConfirm={() => void apply()} onCancel={() => { setAsking(null); setReason(''); setMessage(null); }} />
            ) : (
              <button
                type="button"
                data-player-stop={kind}
                disabled={busy}
                onClick={() => { setAsking(kind); setReason(''); setMessage(null); }}
                className={`${BUTTON} w-full ${step.stop ? 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300'}`}
              >
                <Icon className="w-4 h-4" />
                <span>{step.label}</span>
              </button>
            )}
          </div>
        );
      })}

      {message && <p role="status" className={`text-xs font-bold ${message.ok ? 'text-[#065f46] dark:text-holyEmerald-400' : 'text-[#b91c1c] dark:text-rose-400'}`}>{message.text}</p>}
    </section>
  );
}
