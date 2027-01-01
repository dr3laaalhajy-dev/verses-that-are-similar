/**
 * "الإحصائيات", page "اللاعبون": who lost a streak, with a button that gives it back, and who was given
 * one before. Only for the admins who may edit players. Server: api/_lib/lostStreaks.ts, adminStreak.ts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAskedPart } from '../../lib/askedPart';
import { CheckCircle2, Flame, Gift, Loader2, RotateCcw } from 'lucide-react';
import ConfirmModal from '../ConfirmModal';
import { daysLabel } from '../../lib/streakWeek';
import { GOLD, GREEN, INK, MUTED, Note, RED, Section, dayName, number } from './StatsCharts';

export interface LostStreak { id: number; name: string; username: string; days: number; lostOn: string; givenAt: string | null }
export interface GivenStreak { id: number; name: string; days: number | null; by: string; at: string }
export interface LostStreaks { players: LostStreak[]; given: GivenStreak[] | null }

const FIRST = 10;
const chip = 'text-[11px] px-2 py-0.5 rounded-lg font-bold';
const more = `w-full min-h-10 rounded-xl text-xs font-bold cursor-pointer bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 ${INK}`;
const dateOf = (at: string) => new Date(at).toLocaleDateString('ar-EG', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'long' });

export function LostStreaksView({ lost, restored = {}, busyId = null, failed, onRestore }: {
  lost: LostStreaks;
  /** Given back just now, from this list. */
  restored?: Record<number, boolean>;
  busyId?: number | null;
  failed?: { id: number; text: string } | null;
  onRestore: (player: LostStreak) => void;
}) {
  const [short, setShort] = useState(false);
  const [all, setAll] = useState(false);
  const [allGiven, setAllGiven] = useState(false);
  const listed = lost.players.filter((p) => short || p.days >= 3);
  const hidden = lost.players.length - listed.length;
  const given = lost.given || [];
  return (
    <>
      <Section icon={Flame} tone={RED} title={`فقدوا الستريك (${number(listed.length)})`} note="آخر 30 يوماً، ولم يبدأوا من جديد بعد" wide>
        {listed.length === 0 ? <Note>لا يوجد أحد الآن</Note> : (
          <ul className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            {(all ? listed : listed.slice(0, FIRST)).map((p) => (
              <li key={p.id} data-lost-streak={p.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className={`text-sm font-bold break-words ${INK}`}>{p.name}</p>
                  <p className={`text-[11px] leading-relaxed ${MUTED}`}>كانت {daysLabel(p.days)}، وانقطعت {dayName(p.lostOn)}</p>
                  {p.givenAt && !restored[p.id] && <span className={`${chip} ${GOLD} inline-block mt-1`}>أُعيدت له من قبل: {dateOf(p.givenAt)}</span>}
                  {failed?.id === p.id && <p role="alert" className="text-xs font-bold text-[#b91c1c] dark:text-rose-400 mt-1">{failed.text}</p>}
                </div>
                {restored[p.id] ? (
                  <span role="status" className={`${chip} ${GREEN} flex items-center gap-1 shrink-0 py-1.5`}><CheckCircle2 className="w-3.5 h-3.5" />أُعيدت</span>
                ) : (
                  <button
                    type="button"
                    data-give-streak
                    disabled={busyId !== null}
                    onClick={() => onRestore(p)}
                    aria-label={`استعادة ستريك ${p.name}`}
                    className={`min-h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 ${GREEN}`}
                  >
                    {busyId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    <span>استعادة</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!all && listed.length > FIRST && <button type="button" onClick={() => setAll(true)} className={more}>عرض الكل ({number(listed.length)})</button>}
        {hidden > 0 && <button type="button" data-short-streaks onClick={() => setShort(true)} className={more}>أظهر أيضاً من كان لديهم يوم أو يومان ({number(hidden)})</button>}
      </Section>

      <Section icon={Gift} tone={GOLD} title="أُعيد لهم الستريك" note="الأحدث أولاً" wide>
        {!lost.given ? <Note>تعذر التحميل</Note> : given.length === 0 ? <Note>لم تُعد الستريك لأحد بعد</Note> : (
          <ul className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            {(allGiven ? given : given.slice(0, 5)).map((g, i) => (
              <li key={i} data-given-streak className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className={`text-sm font-bold break-words ${INK}`}>{g.name}</p>
                  <p className={`text-[11px] ${MUTED}`}>{[dateOf(g.at), g.by && `بواسطة ${g.by}`].filter(Boolean).join('، ')}</p>
                </div>
                {g.days && <span className={`${chip} ${GOLD} shrink-0`}>{daysLabel(g.days)}</span>}
              </li>
            ))}
          </ul>
        )}
        {!allGiven && given.length > 5 && <button type="button" onClick={() => setAllGiven(true)} className={more}>عرض الكل ({number(given.length)})</button>}
      </Section>
    </>
  );
}

export default function StatsLostStreaks({ token }: { token: string }) {
  const [lost, setLost] = useState<LostStreaks | null | undefined>(undefined);
  const [asking, setAsking] = useState<LostStreak | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [restored, setRestored] = useState<Record<number, boolean>>({});
  const [failed, setFailed] = useState<{ id: number; text: string } | null>(null);
  /** Two quick presses send one request. */
  const sending = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin?action=users&lostStreaks=1', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      setLost(res.ok && Array.isArray(data?.players) ? data : null);
    } catch {
      setLost(null);
    }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  const restore = async (player: LostStreak) => {
    if (sending.current) return;
    sending.current = true;
    setBusyId(player.id);
    setFailed(null);
    try {
      const res = await fetch('/api/admin?action=users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ subAction: 'restore-streak', id: player.id, streak: player.days }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setRestored((r) => ({ ...r, [player.id]: true }));
      else setFailed({ id: player.id, text: data.message || 'تعذرت استعادة الستريك' });
    } catch {
      setFailed({ id: player.id, text: 'تعذر الاتصال بالخادم' });
    } finally {
      sending.current = false;
      setBusyId(null);
    }
  };

  /** Opened by the daily notice: this part is below the others of the page. */
  const [isAskedFor, setIsAskedFor] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useAskedPart('lost-streaks', () => setIsAskedFor(true));
  useEffect(() => {
    if (!isAskedFor || lost === undefined) return;
    setIsAskedFor(false);
    top.current?.scrollIntoView({ block: 'start' });
  }, [isAskedFor, lost]);

  if (!lost) {
    return (
      <Section icon={Flame} tone={RED} title="فقدوا الستريك" wide>
        {lost === undefined ? <Loader2 className={`w-4 h-4 animate-spin mx-auto ${MUTED}`} /> : <Note>تعذر التحميل</Note>}
      </Section>
    );
  }
  return (
    <>
      <div ref={top} className="scroll-mt-20" />
      <LostStreaksView lost={lost} restored={restored} busyId={busyId} failed={failed} onRestore={setAsking} />
      <ConfirmModal
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        onConfirm={() => { if (asking) void restore(asking); }}
        title="استعادة الستريك"
        message={asking ? `ستعود سلسلة ${asking.name} إلى ${daysLabel(asking.days)} بلا خصم نقاط، ويصله تنبيه بالهدية داخل التطبيق.` : ''}
        confirmText="استعادة"
      />
    </>
  );
}
