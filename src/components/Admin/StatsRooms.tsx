/**
 * The group challenges of the "الإحصائيات" tab: a list, and one opened with its players in order, its
 * questions, its reactions and its reports.
 * For the founder and whom they allow: players are named here (the server refuses anyone else; api/_lib/adminStatsRooms.ts).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Crown, Flag, ListChecks, Lock, Loader2, MessageCircle, Swords, Trophy, Users } from 'lucide-react';
import { QUESTION_REPORT_REASON_LABELS, quranDisplay, roomCategoryName, staticPlace } from '../../lib/questionReports';
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS } from './ReportsPanel';
import { CARD, GOLD, GREEN, INK, MUTED, Note, RED, BLUE, Section, number } from './StatsCharts';
import { useBackLayer } from '../../lib/backLayers';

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
  creator: string | null;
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
/** One player's answer to a question. text: null when nothing was chosen, missing when it was not kept. */
export interface StatsGivenAnswer { name: string; text?: string | null; correct: boolean; away?: boolean; late?: boolean; accepted?: boolean }
/** Leaves the statistics for one report or one question, in its own section. */
export type OpenFromRoom = (kind: 'report' | 'question_report' | 'challenge' | 'who_am_i_question', id: string) => void;
interface RoomReport { id?: string; reason: string; note: string | null; status: string; at: string; by: string; exact: boolean }
export interface StatsRoomDetails extends StatsRoom {
  ranking: StatsRoomPlayer[];
  /** These three are null when they could not be read. */
  /** The questions the players were shown. */
  shown: Array<{ source: string | null; questionId: string | null; quran: boolean; text: string; answer: string; place: string; answered: number; correct: number; given?: StatsGivenAnswer[] }> | null;
  reports: { players: Array<RoomReport & { about: string }>; questions: Array<{ here: RoomReport[]; others: number }> } | null;
  reactions: Array<{ type: string; emoji: string; name: string; at: string }> | null;
}
/** The words of the reactions (LiveReactionsOverlay.tsx). */
const REACTION_NAMES: Record<string, string> = {
  hurry: 'أسرع بارك الله فيك', forgive: 'سامحك الله', knowledge: 'زادك الله علماً', royal: 'ما شاء الله تبارك الله', crescent: 'أحسن الله إليك', spirit: 'جزاك الله خيراً',
};

export const MODE_NAMES: Record<string, string> = {
  COMPLETION: 'تكملة الآية', SURAH: 'اسم السورة', STANDARD: 'المتشابهات الصوتية', AUDIO: 'المتشابهات الصوتية',
  ISLAMIC: 'أسئلة إسلامية', WHO_AM_I: 'من أنا؟', MIXED: 'مختلط', OTHER: 'أخرى',
};
const STATES: Record<RoomState, [string, string]> = {
  finished: ['انتهى', GREEN], playing: ['يُلعب الآن', BLUE], unfinished: ['لم يكتمل', RED], waiting: ['بانتظار البدء', GOLD], cancelled: ['أُلغي قبل البدء', RED],
};
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' });
const chip = 'text-[11px] px-2 py-0.5 rounded-lg font-bold whitespace-nowrap shrink-0';

const Failed = () => <p className="text-xs font-bold text-[#b91c1c] dark:text-rose-400">تعذر التحميل</p>;

function ReportLine({ report, reasons, about, onOpen }: { report: RoomReport; reasons: Record<string, string>; about?: string; onOpen?: () => void }) {
  const box = 'rounded-xl bg-[#fee2e2]/60 dark:bg-rose-500/10 px-3 py-2';
  const inside = (
    <>
      <p className={`text-xs leading-relaxed ${INK}`}>
        <b>{report.by}</b> {about ? <>أبلغ عن <b>{about}</b></> : 'أبلغ عن السؤال'}: {reasons[report.reason] || report.reason}
        <span className={MUTED}> ({REPORT_STATUS_LABELS[report.status] || report.status}{report.exact ? '' : '، تقريبي'})</span>
      </p>
      {report.note && <p className={`text-xs mt-0.5 break-words ${MUTED}`}>{report.note}</p>}
    </>
  );
  if (!onOpen) return <div className={box} data-stats-room-report>{inside}</div>;
  return (
    <button type="button" onClick={onOpen} title="فتح البلاغ" className={`${box} w-full min-h-11 text-right flex items-center gap-2 cursor-pointer hover:bg-[#fee2e2]`} data-stats-room-report>
      <span className="min-w-0 flex-1">{inside}</span>
      <ChevronLeft className="w-4 h-4 shrink-0 text-[#b91c1c] dark:text-rose-400" aria-hidden="true" />
    </button>
  );
}

function RoomReports({ room, onGo }: { room: StatsRoomDetails; onGo?: OpenFromRoom }) {
  const open = (kind: 'report' | 'question_report', id?: string) => (onGo && id ? () => onGo(kind, id) : undefined);
  const { reports, shown: questions } = room;
  const onQuestions = reports ? reports.questions.flatMap((q, i) => q.here.map((report) => ({ report, i }))) : [];
  const guessed = reports !== null && [...reports.players, ...onQuestions.map((q) => q.report)].some((r) => !r.exact);
  const count = reports ? reports.players.length + onQuestions.length : 0;
  return (
    <Section icon={Flag} tone={RED} title={`البلاغات من هذه الغرفة${reports ? ` (${number(count)})` : ''}`}>
      {!reports ? <Failed /> : count === 0 ? <Note>لا توجد بلاغات من لاعبي هذه الغرفة</Note> : (
        <div className="space-y-2">
          {reports.players.map((r, i) => <ReportLine key={`p${i}`} report={r} reasons={REPORT_REASON_LABELS} about={r.about} onOpen={open('report', r.id)} />)}
          {onQuestions.map(({ report, i }, n) => <ReportLine key={`q${n}`} report={report} reasons={QUESTION_REPORT_REASON_LABELS} about={`السؤال ${number(i + 1)}${questions?.[i]?.place ? ` (${placeOf(questions[i])})` : ''}`} onOpen={open('question_report', report.id)} />)}
        </div>
      )}
      {guessed && <Note>«تقريبي»: بلاغ بلا رقم غرفة، من لاعب في هذه الغرفة أثناء اللعب أو خلال 3 ساعات بعده.</Note>}
    </Section>
  );
}

const placeOf = (q: NonNullable<StatsRoomDetails['shown']>[number]) => (q.source === 'static' && q.questionId && staticPlace(q.questionId)) || q.place;

/** What each player answered, and why a right answer may have given nothing. */
export function GivenAnswers({ answers, quran }: { answers: StatsGivenAnswer[]; quran: boolean }) {
  return (
    <ul className="mt-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 px-3 divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
      {answers.map((a, i) => (
        <li key={i} className="py-2.5" data-stats-room-answer>
          <p className="flex items-center justify-between gap-2">
            <b className={`text-xs truncate ${INK}`}>{a.name}</b>
            {a.text !== null && <span className={`${chip} ${a.correct ? GREEN : RED}`}>{a.correct ? 'إجابة صحيحة' : 'إجابة خاطئة'}</span>}
          </p>
          <p dir="rtl" className={`text-xs mt-0.5 leading-loose break-words ${a.text ? `font-bold select-text ${INK} ${quran ? 'quran-text text-base' : ''}` : MUTED}`}>
            {a.text ? (quran ? quranDisplay(a.text) : a.text) : a.text === null ? 'لم يختر إجابة' : 'نص الإجابة غير محفوظ'}
          </p>
          {a.late && <p className="text-[11px] font-bold text-[#b45309] dark:text-amber-300">وصلت بعد انتهاء السؤال، فلم تُحسب</p>}
          {a.away && !a.late && <p className="text-[11px] font-bold text-[#b45309] dark:text-amber-300">كان خارج الشاشة أثناء السؤال، فلم تُحسب</p>}
          {a.accepted && <p className={`text-[11px] ${MUTED}`}>قبلها المضيف يدوياً</p>}
        </li>
      ))}
    </ul>
  );
}

/** Where a question has a card; null for one from the app's own code. */
const cardOf = (source: string | null) => (source === 'challenges' ? 'challenge' : source === 'who_am_i_questions' ? 'who_am_i_question' : null);

function RoomQuestions({ room, onGo }: { room: StatsRoomDetails; onGo?: OpenFromRoom }) {
  const [openAnswers, setOpenAnswers] = useState<number | null>(null);
  const { shown: questions, reports } = room;
  const missed = questions ? Math.max(0, room.questions - questions.length) : 0;
  return (
    <Section icon={ListChecks} tone={GREEN} title={`الأسئلة التي ظهرت${questions ? ` (${number(questions.length)})` : ''}`}>
      {!questions ? <Failed /> : questions.length === 0 ? <Note>لا توجد أسئلة محفوظة لهذه الغرفة</Note> : (
        <ol className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
          {questions.map((q, i) => {
            const found = reports?.questions[i];
            const card = cardOf(q.source);
            const id = q.questionId;
            const text = q.text ? (q.quran ? quranDisplay(q.text) : q.text) : 'نص السؤال غير محفوظ';
            const textClass = `${q.quran ? 'quran-text text-lg leading-loose' : 'text-sm leading-relaxed'} font-bold break-words`;
            return (
              <li key={i} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" data-stats-room-question>
                <span className="w-6 h-6 mt-0.5 rounded-lg flex items-center justify-center shrink-0 text-[11px] font-bold tabular-nums bg-[#f3efe4] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200">{number(i + 1)}</span>
                <div className="min-w-0 flex-1">
                  {onGo && card && id ? (
                    <button type="button" onClick={() => onGo(card, id)} title="فتح بطاقة السؤال" className="w-full min-h-9 text-right flex items-center gap-2 cursor-pointer text-[#065f46] dark:text-holyEmerald-400 hover:underline" data-stats-room-question-open>
                      <span dir="rtl" className={`min-w-0 flex-1 ${textClass}`}>{text}</span>
                      <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  ) : <p dir="rtl" className={`${textClass} ${INK}`}>{text}</p>}
                  {q.answer && <p className={`text-xs mt-0.5 leading-loose break-words ${MUTED}`}>الجواب: <span dir="rtl" className={`font-bold ${INK} ${q.quran ? 'quran-text text-base' : ''}`}>{q.quran ? quranDisplay(q.answer) : q.answer}</span></p>}
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {placeOf(q) && <span className={`text-[11px] ${MUTED}`}>{placeOf(q)}</span>}
                    {q.source === 'static' && <span className={`text-[11px] ${MUTED}`}>(من كود التطبيق، بلا بطاقة)</span>}
                    {q.given && q.given.length > 0 ? (
                      <button type="button" aria-expanded={openAnswers === i} onClick={() => setOpenAnswers(openAnswers === i ? null : i)} className={`${chip} ${GREEN} min-h-8 flex items-center gap-1 cursor-pointer`} data-stats-room-answers>
                        {q.answered > 0 ? `أصاب ${number(q.correct)} من ${number(q.answered)}` : 'الإجابات'}
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${openAnswers === i ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                    ) : q.answered > 0 && <span className={`${chip} ${GREEN}`}>أصاب {number(q.correct)} من {number(q.answered)}</span>}
                    {found && found.here.length > 0 && <span className={`${chip} ${RED} flex items-center gap-1`}><Flag className="w-3 h-3" />بلاغ من الغرفة: {number(found.here.length)}</span>}
                    {found && found.others > 0 && <span className={`${chip} ${GOLD} flex items-center gap-1`}><Flag className="w-3 h-3" />بلاغات في أوقات أخرى: {number(found.others)}</span>}
                  </div>
                  {openAnswers === i && q.given && <GivenAnswers answers={q.given} quran={q.quran} />}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {questions && questions.length > 0 && missed > 0 && <Note>أسئلة لم يصل إليها اللاعبون: {number(missed)}</Note>}
    </Section>
  );
}

function RoomReactions({ reactions }: Pick<StatsRoomDetails, 'reactions'>) {
  return (
    <Section icon={MessageCircle} tone={BLUE} title={`التفاعلات${reactions ? ` (${number(reactions.length)})` : ''}`}>
      {!reactions ? <Failed /> : reactions.length === 0 ? <Note>لم يرسل اللاعبون أي تفاعل</Note> : (
        <ul className="space-y-1.5">
          {reactions.map((r, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 text-xs" data-stats-room-reaction>
              <span className={`min-w-0 break-words ${INK}`}><b>{r.name}</b>: {REACTION_NAMES[r.type] || r.emoji || r.type}</span>
              <span className={`shrink-0 text-[11px] tabular-nums ${MUTED}`}>{new Date(r.at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' })}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function RoomDetails({ room, onGo }: { room: StatsRoomDetails; onGo?: OpenFromRoom }) {
  const [state, tone] = STATES[room.state];
  const facts: Array<[string, string]> = [
    ...(room.creator ? [['أنشأها', room.creator] as [string, string]] : []),
    ['النوع', MODE_NAMES[room.mode] || room.mode],
    ...(room.category ? [['التصنيف', roomCategoryName(room.category)] as [string, string]] : []),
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
      <RoomReports room={room} onGo={onGo} />
      <RoomQuestions room={room} onGo={onGo} />
      <RoomReactions reactions={room.reactions} />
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
          {room.creator && <p className={`text-[11px] mt-0.5 truncate ${MUTED}`}>أنشأها: <b className={INK}>{room.creator}</b></p>}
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

export default function StatsRooms({ token, onOpenChange, onGo }: { token: string; onOpenChange: (open: boolean) => void; onGo?: OpenFromRoom }) {
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const [list, setList] = useState<{ total: number; page: number; pages: number; rooms: StatsRoom[] } | null>(null);
  const [open, setOpen] = useState<StatsRoomDetails | null>(null);
  useBackLayer(open !== null, () => setOpen(null));
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const topRef = useRef<HTMLDivElement>(null);
  /** Opening or closing one changes the height a lot: back to where the list begins. */
  const show = (room: StatsRoomDetails | null) => {
    setOpen(room);
    onOpenChange(room !== null);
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

  // Leaving the page with a challenge open: the page must not stay hidden.
  useEffect(() => () => onOpenChange(false), [onOpenChange]);

  const alert = error && <p role="alert" className="p-3 rounded-xl bg-[#fee2e2]/70 dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400 text-xs font-bold">{error}</p>;

  if (open) {
    return (
      <div ref={topRef} className="space-y-3.5 scroll-mt-24">
        <button type="button" onClick={() => show(null)} className={`flex items-center gap-1.5 text-[13px] font-bold min-h-9 cursor-pointer ${INK}`}>
          <ArrowRight className="w-4 h-4" />كل التحديات
        </button>
        <RoomDetails room={open} onGo={onGo} />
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
            <p className={`text-[11px] ${MUTED}`}>اضغط على تحدٍّ لترى لاعبيه وأسئلته وتفاعلاته وبلاغاته</p>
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
