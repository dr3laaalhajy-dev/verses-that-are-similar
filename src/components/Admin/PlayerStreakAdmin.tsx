/**
 * The streak of a player, in the edit window of "إدارة المستخدمين": current, best, last day, and a
 * free restore given by the admin. Server: api/_lib/adminStreak.ts (it decides; read when opened).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Loader2, RotateCcw } from 'lucide-react';
import ConfirmModal from '../ConfirmModal';

interface StreakView {
  streak: number;
  bestStreak: number;
  lastStreakDay: string | null;
  doneToday: boolean;
  canRestore: boolean;
  suggested: number;
}

const showDay = (day: string | null) =>
  day ? new Date(`${day}T00:00:00Z`).toLocaleDateString('ar-EG', { timeZone: 'UTC', dateStyle: 'medium' }) : 'لا يوجد';

export default function PlayerStreakAdmin({ token, player, allowed = true }: { token: string; player: { id: number; name: string }; allowed?: boolean }) {
  const [view, setView] = useState<StreakView | null>(null);
  const [wanted, setWanted] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  /** Two quick presses send one request. */
  const sending = useRef(false);

  const show = (v: StreakView) => {
    setView(v);
    setWanted(String(v.suggested));
  };

  const load = useCallback(async () => {
    setMessage(null);
    try {
      const res = await fetch(`/api/admin?action=users&streakOf=${player.id}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMessage({ ok: false, text: data.message || 'تعذر تحميل الستريك' });
      show(data);
    } catch {
      setMessage({ ok: false, text: 'تعذر الاتصال بالخادم' });
    }
  }, [token, player.id]);
  useEffect(() => { void load(); }, [load]);

  const value = Number(wanted);
  const valid = Boolean(view && wanted.trim() && Number.isInteger(value) && value > view.streak && value <= view.bestStreak);

  const restore = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin?action=users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ subAction: 'restore-streak', id: player.id, streak: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) show(data.streak);
      setMessage({ ok: res.ok, text: data.message || (res.ok ? 'تمت استعادة الستريك' : 'تعذرت استعادة الستريك') });
    } catch {
      setMessage({ ok: false, text: 'تعذر الاتصال بالخادم' });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <section data-player-streak className="mt-5 pt-4 border-t border-[#efeae0] dark:border-regalGold-500/15 space-y-3">
      <h5 className="flex items-center gap-1.5 text-xs font-bold text-[#1c1917] dark:text-regalGold-100">
        <Flame className="w-4 h-4 text-[#b91c1c] dark:text-rose-400" />
        <span>الستريك</span>
      </h5>

      {view ? (
        <dl className="grid grid-cols-3 gap-2 text-center">
          {([['الحالي', view.streak], ['الأفضل', view.bestStreak], ['آخر يوم حل', showDay(view.lastStreakDay)]] as const).map(([label, v]) => (
            <div key={label} className="bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 px-1.5 py-2">
              <dt className="text-[11px] text-[#78716c] dark:text-regalGold-200/70">{label}</dt>
              <dd className={`font-black tabular-nums leading-7 text-[#1c1917] dark:text-regalGold-100 ${typeof v === 'number' ? 'text-base' : 'text-xs'}`}>{v}</dd>
            </div>
          ))}
        </dl>
      ) : !message && <Loader2 className="w-4 h-4 animate-spin text-[#78716c] mx-auto" />}

      {view?.canRestore && !allowed && (
        <p className="text-[11px] font-bold text-[#92400e] dark:text-regalGold-300">استعادة الستريك غير متاحة في صلاحياتك</p>
      )}
      {view?.canRestore && allowed && (
        <div className="space-y-1.5">
          <label htmlFor="restore-streak-value" className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-200/70 mr-1">
            الرقم بعد الاستعادة (من {view.streak + 1} إلى {view.bestStreak})
          </label>
          <div className="flex gap-2">
            <input
              id="restore-streak-value"
              type="number"
              inputMode="numeric"
              min={view.streak + 1}
              max={view.bestStreak}
              value={wanted}
              onChange={(e) => setWanted(e.target.value)}
              className="w-24 px-3 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[12px] font-black text-sm tabular-nums text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#065f46]"
            />
            <button
              type="button"
              data-restore-streak
              disabled={!valid || busy}
              onClick={() => setAsking(true)}
              className="flex-1 py-2.5 rounded-[12px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
              <span>استعادة الستريك</span>
            </button>
          </div>
          <p className="text-[11px] text-[#78716c] dark:text-regalGold-200/70 mr-1">هدية مجانية، لا تُخصم نقاط من اللاعب</p>
        </div>
      )}

      {message && (
        <p role="status" className={`text-xs font-bold ${message.ok ? 'text-[#065f46] dark:text-holyEmerald-400' : 'text-[#b91c1c] dark:text-rose-400'}`}>{message.text}</p>
      )}

      <ConfirmModal
        isOpen={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => void restore()}
        title="استعادة الستريك"
        message={`سيصبح ستريك اللاعب ${player.name} ${value} بدلاً من ${view?.streak ?? 0}، بلا خصم نقاط.`}
        confirmText="استعادة"
      />
    </section>
  );
}
