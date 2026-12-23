/**
 * The group challenges of the "الإحصائيات" tab: a list, and one opened with its players in order.
 * For the founder only: players are named here (the server refuses anyone else; api/_lib/adminStatsRooms.ts).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Crown, Lock, Loader2, Swords, Trophy, Users } from 'lucide-react';
import { CARD, GOLD, GREEN, INK, MUTED, RED, BLUE, number } from './StatsCharts';

type RoomState = 'finished' | 'playing' | 'unfinished' | 'waiting' | 'cancelled';
export interface StatsRoom {
  id: string;
  name: string;
  createdAt: string;
  state: RoomState;
  mode: string;
  category: string;
  questions: number;
  together: boolean;
  isPrivate: boolean;
  players: number;
  winner: string | null;
}
export interface StatsRoomPlayer {
  id: number;
  name: string;
  username: string | null;
  host: boolean;
  rank: number | null;
  points: number;
  correct: number;
  cup: boolean;
  left: boolean;
}
export interface StatsRoomDetails extends StatsRoom { ranking: StatsRoomPlayer[] }

export const MODE_NAMES: Record<string, string> = {
  COMPLETION: 'تكملة الآية', SURAH: 'اسم السورة', STANDARD: 'المتشابهات الصوتية', AUDIO: 'المتشابهات الصوتية',
  ISLAMIC: 'أسئلة إسلامية', WHO_AM_I: 'من أنا؟', MIXED: 'مختلط', OTHER: 'أخرى',
};
const STATES: Record<RoomState, [string, string]> = {
  finished: ['انتهى', GREEN], playing: ['يُلعب الآن', BLUE], unfinished: ['لم يكتمل', RED], waiting: ['بانتظار البدء', GOLD], cancelled: ['أُلغي قبل البدء', RED],
};
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' });
const chip = 'text-[11px] px-2 py-0.5 rounded-lg font-bold whitespace-nowrap shrink-0';

export function RoomDetails({ room }: { room: StatsRoomDetails }) {
  const [state, tone] = STATES[room.state];
  const facts: Array<[string, string]> = [
    ['النوع', MODE_NAMES[room.mode] || room.mode],
    ...(room.category ? [['التصنيف', room.category] as [string, string]] : []),
    ['الأسئلة', number(room.questions)],
    ['اللاعبون', number(room.players)],
    ['طريقة اللعب', room.together ? 'معاً في الوقت نفسه' : 'كلٌّ في وقته'],
    ['الغرفة', room.isPrivate ? 'خاصة' : 'عامة'],
  ];
  return (
    <div className="space-y-3.5" data-stats-room>
      <div className={`${CARD} p-3.5 sm:p-4`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className={`text-[15px] font-bold break-words ${INK}`}>{room.name || 'غرفة بلا اسم'}</h4>
            <p className={`text-[11px] mt-0.5 ${MUTED}`}>{when(room.createdAt)} (بتوقيت مكة)</p>
          </div>
          <span className={`${chip} ${tone}`}>{state}</span>
        </div>
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0"><dt className={`text-[11px] ${MUTED}`}>{label}</dt><dd className={`text-[13px] font-bold break-words ${INK}`}>{value}</dd></div>
          ))}
        </dl>
      </div>
      <div className={`${CARD} p-3.5 sm:p-4`}>
        <h4 className={`text-sm font-bold mb-1 ${INK}`}>ترتيب اللاعبين</h4>
        {room.ranking.length === 0 ? <p className={`text-xs ${MUTED}`}>لا يوجد لاعبون في هذه الغرفة</p> : (
          <ol className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            {room.ranking.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5 last:pb-0" data-stats-room-player>
                <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-sm font-bold tabular-nums ${p.rank === 1 ? 'bg-[#d97706] text-white' : p.rank && p.rank <= 3 ? GOLD : 'bg-[#f3efe4] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200'}`}>
                  {p.rank ? number(p.rank) : '-'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[13px] font-bold flex items-center gap-1.5 ${INK}`}>
                    <span className="truncate">{p.name}</span>
                    {p.host && <span className={`${chip} ${BLUE} flex items-center gap-1`}><Crown className="w-3 h-3" />المضيف</span>}
                    {p.cup && <span className={`${chip} ${GOLD} flex items-center gap-1`}><Trophy className="w-3 h-3" />كأس</span>}
                  </p>
                  <p className={`text-[11px] mt-0.5 ${MUTED}`}>
                    {p.username && <bdi dir="ltr" className="ml-2">@{p.username}</bdi>}
                    {p.left ? 'انسحب' : p.rank === null && room.state !== 'waiting' ? 'لم يكمل' : ''}
                  </p>
                </div>
                <div className="text-left shrink-0">
                  <p className={`text-base font-bold leading-tight tabular-nums ${INK}`}>{number(p.points)} <span className={`text-[11px] font-medium ${MUTED}`}>نقطة</span></p>
                  <p className={`text-[11px] tabular-nums ${MUTED}`}>{number(p.correct)} صحيحة من {number(room.questions)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

export function RoomRow({ room, onOpen }: { room: StatsRoom; onOpen: () => void }) {
  const [state, tone] = STATES[room.state];
  return (
    <li>
      <button type="button" onClick={onOpen} data-stats-room-row className="w-full text-right flex items-center gap-3 py-3 px-3.5 sm:px-4 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer">
        <div className="min-w-0 flex-1">
          <p className={`text-[13px] font-bold flex items-center gap-1.5 ${INK}`}>
            {room.isPrivate && <Lock className="w-3 h-3 shrink-0" aria-label="خاصة" />}
            <span className="truncate">{room.name || 'غرفة بلا اسم'}</span>
          </p>
          <p className={`text-[11px] mt-0.5 ${MUTED}`}>{[MODE_NAMES[room.mode] || room.mode, `${number(room.questions)} أسئلة`, when(room.createdAt)].join(' - ')}</p>
          {room.winner && <p className="text-[11px] mt-0.5 font-bold flex items-center gap-1 text-[#92400e] dark:text-regalGold-300"><Trophy className="w-3 h-3 shrink-0" /><span className="truncate">الأول: {room.winner}</span></p>}
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span className={`${chip} ${tone}`}>{state}</span>
          <span className={`text-[11px] flex items-center gap-1 tabular-nums ${MUTED}`}><Users className="w-3 h-3" aria-label="اللاعبون" />{number(room.players)}</span>
        </div>
        <ChevronLeft className={`w-4 h-4 shrink-0 ${MUTED}`} />
      </button>
    </li>
  );
}

const pageButton = 'w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-default';

export default function StatsRooms({ token }: { token: string }) {
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const [list, setList] = useState<{ total: number; page: number; pages: number; rooms: StatsRoom[] } | null>(null);
  const [open, setOpen] = useState<StatsRoomDetails | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const topRef = useRef<HTMLDivElement>(null);
  /** Opening or closing one changes the height a lot: back to where the list begins. */
  const show = (room: StatsRoomDetails | null) => {
    setOpen(room);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: 'start' }));
  };

  /** Only the last request asked for may change the screen. */
  const read = useCallback(async (query: string, done: (data: any) => void) => {
    const mine = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin?${query}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || '');
      if (mine === latest.current) done(data);
    } catch (e: any) {
      if (mine === latest.current) setError(/[\u0600-\u06FF]/.test(e?.message) ? e.message : 'تعذر تحميل التحديات');
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    void read(`action=stats-rooms&page=${page}${all ? '&all=1' : ''}`, setList);
    return () => { latest.current++; };
  }, [read, page, all]);

  const alert = error && <p role="alert" className="p-3 rounded-xl bg-[#fee2e2]/70 dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 text-xs font-bold">{error}</p>;

  if (open) {
    return (
      <div ref={topRef} className="space-y-3.5 scroll-mt-24">
        <button type="button" onClick={() => show(null)} className={`flex items-center gap-1.5 text-[13px] font-bold min-h-9 cursor-pointer ${INK}`}>
          <ArrowRight className="w-4 h-4" />كل التحديات
        </button>
        <RoomDetails room={open} />
      </div>
    );
  }
  return (
    <section ref={topRef} className={`${CARD} overflow-hidden scroll-mt-24`} data-stats-rooms>
      <div className="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${GOLD}`}><Swords className="w-4 h-4" /></span>
          <div>
            <h4 className={`text-sm font-bold ${INK}`}>التحديات الجماعية{list ? ` (${number(list.total)})` : ''}</h4>
            <p className={`text-[11px] ${MUTED}`}>اضغط على تحدٍّ لترى لاعبيه وترتيبهم ونقاطهم. للمؤسس فقط</p>
          </div>
        </div>
        <div className="flex rounded-xl p-0.5 bg-[#f3efe4] dark:bg-obsidian-850 text-xs font-bold" role="group" aria-label="أي الغرف تظهر">
          {([[false, 'التي بدأت'], [true, 'كل الغرف']] as const).map(([value, label]) => (
            <button key={label} type="button" aria-pressed={all === value} onClick={() => { setAll(value); setPage(0); }} className={`px-3 min-h-8 rounded-[10px] cursor-pointer ${all === value ? 'bg-white dark:bg-obsidian-900 text-[#065f46] dark:text-holyEmerald-400' : MUTED}`}>{label}</button>
          ))}
        </div>
      </div>
      {alert && <div className="px-3.5 pb-3">{alert}</div>}
      {!list ? busy && <div className={`py-10 flex justify-center ${MUTED}`}><Loader2 className="w-5 h-5 animate-spin" /></div> : (
        <>
          {list.rooms.length === 0 && <p className={`px-4 pb-4 text-xs ${MUTED}`}>لا توجد تحديات بعد</p>}
          <ul className={`border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15 transition-opacity ${busy ? 'opacity-50' : ''}`}>
            {list.rooms.map((room) => <RoomRow key={room.id} room={room} onOpen={() => void read(`action=stats-room&id=${room.id}`, show)} />)}
          </ul>
          {list.pages > 1 && (
            <div className="p-3 flex items-center justify-center gap-4 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
              <button type="button" aria-label="الأحدث" disabled={busy || page === 0} onClick={() => setPage(page - 1)} className={pageButton}><ChevronRight className="w-4 h-4" /></button>
              <span className={`text-xs tabular-nums ${MUTED}`}>صفحة {number(list.page + 1)} من {number(list.pages)}</span>
              <button type="button" aria-label="الأقدم" disabled={busy || page >= list.pages - 1} onClick={() => setPage(page + 1)} className={pageButton}><ChevronLeft className="w-4 h-4" /></button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
