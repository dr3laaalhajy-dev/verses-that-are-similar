/**
 * Admin dashboard, "الإحصائيات": totals only, no player's data, except the founder's list of group
 * challenges (StatsRooms.tsx) and, for who may edit players, the lost streaks (StatsLostStreaks.tsx).
 * Server: api/admin.ts actions 'stats' (first numbers) and 'stats-details' (the rest, which takes longer).
 * A section that is null could not be read; one still undefined is loading.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, BarChart3, CalendarCheck, Clock, Coins, FileWarning, Flag, Flame, KeyRound, Layers, Loader2, RefreshCw, ShieldCheck, Star, Swords, Tags, TrendingUp, Undo2, UserPlus, Users } from 'lucide-react';
import { isQuranQuestion, quranDisplay, roomCategoryName, staticPlace } from '../../lib/questionReports';
import { questionKind } from './QuestionReportsPanel';
import { BLUE, BarRows, CARD, DaysChart, FILL_GOLD, GOLD, GREEN, Headline, INK, MUTED, Note, Numbers, RED, Section, number, percent, type Value } from './StatsCharts';
import StatsLostStreaks from './StatsLostStreaks';
import StatsRooms, { MODE_NAMES, type OpenFromRoom } from './StatsRooms';

/** May this admin see this part of the statistics? (the 'stats' items of api/_lib/adminPermissions.ts) */
type Sees = (item: 'players' | 'streaks' | 'rooms' | 'reports' | 'ratings' | 'balances' | 'admins') => boolean;
const seesAll: Sees = () => true;

export interface AdminStats {
  players: { total: number; new7: number; new30: number } | null;
  daily: { today: number; yesterday: number } | null;
  streaks: { from3: number; from7: number; best: number } | null;
  rooms: { created7: number; played7: number } | null;
  openReports: { players: number | null; questions: number | null };
  topQuestions: Array<{
    source: 'challenges' | 'who_am_i_questions' | 'static';
    questionId: string;
    count: number;
    text: string;
    type: string | null;
    place: string;
    deleted: boolean;
  }> | null;
}

type TokenCounts = Record<'no_token' | 'invalid_token' | 'identity_mismatch' | 'unlisted_action', number>;
type Replies = { available: false } | { available: true; total: number; replied: number; averageMinutes: number | null };
export interface AdminStatsDetails {
  active: { day: number; week: number; month: number; tokenRequired: boolean } | null;
  returning: { registered: number; returned: number } | null;
  series: { days: string[]; newPlayers: number[]; roomsCreated: number[]; roomsStarted: number[] } | null;
  streakGroups: { zero: number; d1: number; d3: number; d7: number; d30: number } | null;
  rooms: { started: number; started30: number; finished30: number } | null;
  modes: Array<{ mode: string; count: number }> | null;
  categories: Array<{ name: string; count: number }> | null;
  balances: number | null;
  ratings: { count: number; average: number | null; stars: number[] } | null;
  admins: number | null;
  /** Sent to the founder only. */
  activity7?: number | null;
  /** Sent to the founder only. */
  tokens?: {
    mode: 'off' | 'warn' | 'enforce' | null;
    warnings: { available: false } | { available: true; today: TokenCounts; week: TokenCounts; app: TokenCounts; unknown: boolean };
  } | null;
  replies: { players: Replies | null; questions: Replies | null };
}

export const STATS_TABS = [['overview', 'نظرة عامة'], ['players', 'اللاعبون'], ['rooms', 'التحديات'], ['reports', 'البلاغات']] as const;
export type StatsTab = (typeof STATS_TABS)[number][0];

/** A number of a section that may be loading (undefined) or have failed (null). */
const of = <T,>(section: T | null | undefined, pick: (section: T) => Value): Value => (section ? pick(section) : (section as null | undefined));

/** 95 minutes: "ساعة و35 دقيقة" is too long for a tile, so the nearest whole or half unit. */
export function howLong(minutes: number | null): string {
  if (minutes === null) return 'لا يوجد';
  if (minutes < 60) return `${number(minutes)} دقيقة`;
  const [n, unit] = minutes < 48 * 60 ? [minutes / 60, 'ساعة'] : [minutes / 1440, 'يوم'];
  return `${number(Math.round(n * 2) / 2)} ${unit}`;
}

function ReplyNumbers({ title, replies }: { title: string; replies: Replies | null | undefined }) {
  const value = (pick: (r: Extract<Replies, { available: true }>) => Value) => of(replies, (r) => (r.available === true ? pick(r) : 'غير متاح'));
  return (
    <div className="space-y-2">
      <p className={`text-xs font-bold ${INK}`}>{title}</p>
      <Numbers items={[
        ['البلاغات', value((r) => r.total)],
        ['رُدّ عليها', value((r) => (r.total ? percent(r.replied, r.total) : 'لا يوجد'))],
        ['متوسط وقت الرد', value((r) => howLong(r.averageMinutes))],
      ]} />
    </div>
  );
}

function TopQuestions({ topQuestions }: Pick<AdminStats, 'topQuestions'>) {
  return (
    <>
        {topQuestions === null ? (
          <p className="text-xs font-bold text-[#b91c1c] dark:text-rose-400">تعذر التحميل</p>
        ) : topQuestions.length === 0 ? (
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">لا توجد بلاغات في هذه المدة</p>
        ) : (
          <ol className="divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
            {topQuestions.map((q) => {
              const isQuran = isQuranQuestion(q.source, q.questionId) && Boolean(q.text);
              const place = q.deleted ? 'هذا السؤال محذوف' : q.source === 'static' ? staticPlace(q.questionId) : q.place;
              const kind = q.deleted && q.source === 'challenges' ? '' : questionKind({ ...q, question: { type: q.type } });
              return (
                <li key={`${q.source}|${q.questionId}`} data-stats-question className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p dir="rtl" className={`${isQuran ? 'quran-text text-lg leading-loose' : 'text-sm leading-relaxed'} font-bold text-[#1c1917] dark:text-regalGold-100 break-words`}>
                      {isQuran ? quranDisplay(q.text) : q.text || `سؤال رقم ${q.questionId}`}
                    </p>
                    <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5">{[kind, place].filter(Boolean).join(' - ')}</p>
                  </div>
                  <span className={`text-[11px] px-2 py-1 rounded-lg font-bold tabular-nums whitespace-nowrap shrink-0 ${GOLD}`}>البلاغات: {number(q.count)}</span>
                </li>
              );
            })}
          </ol>
        )}
    </>
  );
}

const TOKEN_MODES = { off: 'مغلق (off)', warn: 'مراقبة فقط (warn)', enforce: 'رفض (enforce)' };
const TOKEN_RESULTS: Array<[keyof TokenCounts, string]> = [
  ['no_token', 'بلا توكن'], ['invalid_token', 'توكن غير صالح'], ['identity_mismatch', 'هوية مخالفة'], ['unlisted_action', 'إجراء غير مدرج'],
];

/** Founder only: the playerTokenMode switch, and the different players its `warn` mode would refuse. */
function PlayerTokens({ tokens }: { tokens: AdminStatsDetails['tokens'] }) {
  const counted = (pick: (w: Extract<NonNullable<typeof tokens>['warnings'], { available: true }>) => number) =>
    of(tokens, (t) => (t.warnings.available === true ? pick(t.warnings) : 'غير متاح'));
  const warnings = tokens?.warnings.available === true ? tokens.warnings : null;
  return (
    <Section icon={KeyRound} tone={RED} title="لاعبون بلا توكن صالح" note="لاعبون مختلفون كان وضع الرفض سيمنعهم. يُحسبون في وضع المراقبة فقط" wide>
      <Numbers items={[['وضع المفتاح الآن', of(tokens, (t) => (t.mode ? TOKEN_MODES[t.mode] : 'غير متاح'))]]} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {(['today', 'week'] as const).map((when) => (
          <div key={when} className="space-y-2">
            <p className={`text-xs font-bold ${INK}`}>{when === 'today' ? 'اليوم' : 'آخر 7 أيام'}</p>
            <Numbers items={TOKEN_RESULTS.map(([key, label]) => [label, counted((w) => w[when][key])] as [string, Value])} />
          </div>
        ))}
      </div>
      {warnings && <Note>منهم من التطبيق المثبّت بلا توكن آخر 7 أيام: {number(warnings.app.no_token)}.</Note>}
      {warnings?.unknown && <Note>وصلت أيضاً طلبات لا تحمل اسم لاعب معروف، وهي غير محسوبة هنا.</Note>}
    </Section>
  );
}

export function StatsView({ stats, details, tab = 'overview', isFounder = false, canEditPlayers = false, seesRoomDetails = false, sees = seesAll, token = '', onGo }: {
  stats: AdminStats;
  /** undefined: loading; null: could not be read. */
  details?: AdminStatsDetails | null;
  tab?: StatsTab;
  isFounder?: boolean;
  canEditPlayers?: boolean;
  /** The list of the challenges with their players. */
  seesRoomDetails?: boolean;
  sees?: Sees;
  token?: string;
  onGo?: OpenFromRoom;
}) {
  const { players, daily, streaks, rooms, openReports, topQuestions } = stats;
  /** One challenge is open: only it is on the page. */
  const [roomOpen, setRoomOpen] = useState(false);
  /** A section of the second answer; when that answer failed, all of them did. */
  const part = <K extends keyof AdminStatsDetails>(key: K) => (details ? details[key] : (details as null | undefined));
  const active = part('active');
  const series = part('series');
  const roomTotals = part('rooms');
  const ratings = part('ratings');
  const streakGroups = part('streakGroups');
  const modes = part('modes');
  const categories = part('categories');
  const replies = part('replies');
  const ofPlayers = (n: number | undefined) => (n !== undefined && players ? `${percent(n, players.total)} من اللاعبين` : undefined);
  const chart = (draw: (s: NonNullable<AdminStatsDetails['series']>) => React.ReactNode) =>
    series ? draw(series) : <BarRows rows={series as null | undefined} empty="" />;
  const grid = 'grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start';

  const newPlayersChart = (
    <Section icon={UserPlus} tone={GREEN} title="اللاعبون الجدد كل يوم" note="آخر 30 يوماً" wide={tab === 'players'}>
      {chart((s) => <DaysChart days={s.days} total={s.newPlayers} names={{ total: 'لاعبون جدد' }} />)}
    </Section>
  );
  const roomsChart = (
    <Section icon={Swords} tone={GOLD} title="الغرف والتحديات كل يوم" note="آخر 30 يوماً" wide={tab === 'rooms'}>
      {chart((s) => <DaysChart days={s.days} total={s.roomsCreated} part={s.roomsStarted} names={{ total: 'غرف أُنشئت', part: 'تحديات بدأت', rest: 'غرف لم تبدأ' }} />)}
    </Section>
  );

  if (tab === 'players') {
    return (
      <div className={grid} data-admin-stats>
        {isFounder && <PlayerTokens tokens={part('tokens')} />}
        {canEditPlayers && token && <StatsLostStreaks token={token} />}
        {sees('players') && <>
        <Section icon={Users} tone={GREEN} title="اللاعبون">
          <Numbers items={[['الإجمالي', players?.total ?? null], ['جدد آخر 7 أيام', players?.new7 ?? null], ['جدد آخر 30 يوماً', players?.new30 ?? null]]} />
        </Section>
        <Section icon={Activity} tone={BLUE} title="اللاعبون النشطون">
          <Numbers items={[['آخر يوم', of(active, (a) => a.day)], ['آخر 7 أيام', of(active, (a) => a.week)], ['آخر 30 يوماً', of(active, (a) => a.month)]]} />
          {active && !active.tokenRequired && <Note>الرقم أقل من الحقيقي حالياً: يُحسب من جلسات الدخول، وتكتمل دقته بعد تفعيل رفض الطلبات بلا توكن.</Note>}
        </Section>
        {newPlayersChart}
        <Section icon={Undo2} tone={BLUE} title="العودة بعد أسبوع (تقريبية)">
          <Numbers items={[
            ['نسبة من عادوا', of(part('returning'), (r) => (r.registered ? percent(r.returned, r.registered) : 'لا يوجد'))],
            ['سجّلوا في هذه المدة', of(part('returning'), (r) => r.registered)],
          ]} />
          <Note>من سجّلوا قبل 8 إلى 37 يوماً، وكان آخر نشاط لهم بعد أسبوع أو أكثر من تسجيلهم.</Note>
        </Section>
        </>}
        {sees('streaks') && <>
        <Section icon={CalendarCheck} tone={BLUE} title="من حلّوا التحدي اليومي">
          <Numbers items={[['اليوم', daily?.today ?? null, ofPlayers(daily?.today)], ['أمس (تقريبي)', daily?.yesterday ?? null, ofPlayers(daily?.yesterday)]]} />
        </Section>
        <Section icon={Flame} tone={RED} title="الستريك">
          <Numbers items={[['3 أيام فأكثر', streaks?.from3 ?? null], ['7 أيام فأكثر', streaks?.from7 ?? null], ['أطول ستريك', streaks?.best ?? null]]} />
        </Section>
        <Section icon={BarChart3} tone={GREEN} title="توزيع الستريك" note="كم لاعباً في كل مدة الآن">
          <BarRows empty="لا يوجد لاعبون بعد" rows={streakGroups && [
            { label: 'بلا ستريك', count: streakGroups.zero }, { label: 'يوم أو يومان', count: streakGroups.d1 }, { label: '3 إلى 6 أيام', count: streakGroups.d3 },
            { label: '7 إلى 29 يوماً', count: streakGroups.d7 }, { label: '30 يوماً فأكثر', count: streakGroups.d30 },
          ]} />
        </Section>
        </>}
      </div>
    );
  }

  if (tab === 'rooms') {
    return (
      <div className="space-y-3.5" data-admin-stats>
        {!roomOpen && <div className={grid}>
          <Section icon={Swords} tone={GOLD} title="الغرف والتحديات الجماعية، آخر 7 أيام">
            <Numbers items={[['غرف أُنشئت', rooms?.created7 ?? null], ['تحديات بدأت فعلاً', rooms?.played7 ?? null]]} />
          </Section>
          <Section icon={TrendingUp} tone={GREEN} title="تحديات بدأت">
            <Numbers items={[
              ['منذ البداية', of(roomTotals, (r) => r.started)],
              ['آخر 30 يوماً', of(roomTotals, (r) => r.started30)],
              ['اكتملت منها', of(roomTotals, (r) => (r.started30 ? percent(r.finished30, r.started30) : 'لا يوجد'))],
            ]} />
          </Section>
        </div>}
        {seesRoomDetails && token && <StatsRooms token={token} onOpenChange={setRoomOpen} onGo={onGo} />}
        {!roomOpen && <div className={grid}>
          {roomsChart}
          <Section icon={Layers} tone={BLUE} title="الأكثر لعباً" note="أنواع التحديات التي بدأت، آخر 30 يوماً">
            <BarRows empty="لا توجد تحديات في هذه المدة" rows={modes && modes.map((m) => ({ label: MODE_NAMES[m.mode] || m.mode, count: m.count }))} />
          </Section>
          <Section icon={Tags} tone={GOLD} title="التصنيفات الأكثر اختياراً" note="للغرف التي فيها تصنيف فقط، آخر 30 يوماً">
            <BarRows fill={FILL_GOLD} empty="لا توجد غرف بتصنيف في هذه المدة" rows={categories && categories.map((c) => ({ label: roomCategoryName(c.name), count: c.count }))} />
          </Section>
        </div>}
      </div>
    );
  }

  if (tab === 'reports') {
    return (
      <div className="space-y-3.5" data-admin-stats>
        <Section icon={Flag} tone={RED} title="البلاغات غير المراجَعة">
          <Numbers items={[['عن اللاعبين', openReports.players], ['عن الأسئلة', openReports.questions]]} />
        </Section>
        <Section icon={Clock} tone={BLUE} title="سرعة الرد على البلاغات" note="بلاغات آخر 30 يوماً">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <ReplyNumbers title="بلاغات اللاعبين" replies={replies && replies.players} />
            <ReplyNumbers title="بلاغات الأسئلة" replies={replies && replies.questions} />
          </div>
        </Section>
        <Section icon={FileWarning} tone={GOLD} title="أكثر الأسئلة بلاغات، آخر 30 يوماً">
          <TopQuestions topQuestions={topQuestions} />
        </Section>
      </div>
    );
  }

  return (
    <div className="space-y-3.5" data-admin-stats>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        {sees('players') && <Headline icon={Users} tone={GREEN} label="كل اللاعبين" value={players?.total ?? null} below={players ? `${number(players.new7)} جدد آخر أسبوع` : ''} />}
        {sees('players') && <Headline icon={Activity} tone={BLUE} label="نشطون آخر يوم" value={of(active, (a) => a.day)} below={active ? `${number(active.week)} آخر أسبوع` : ''} />}
        {sees('streaks') && <Headline icon={CalendarCheck} tone={RED} label="حلّوا التحدي اليومي اليوم" value={daily?.today ?? null} below={ofPlayers(daily?.today)} />}
        {sees('rooms') && <Headline icon={Swords} tone={GOLD} label="تحديات جماعية بدأت" value={of(roomTotals, (r) => r.started)} below={roomTotals ? `${number(roomTotals.started30)} آخر شهر` : ''} />}
      </div>
      <div className={grid}>
        {sees('players') && newPlayersChart}
        {sees('rooms') && roomsChart}
        {sees('ratings') && <Section icon={Star} tone={GOLD} title="تقييم التطبيق">
          <Numbers items={[['المتوسط من 5', of(ratings, (r) => r.average ?? 'لا يوجد')], ['عدد التقييمات', of(ratings, (r) => r.count)]]} />
          {ratings && ratings.count > 0 && <BarRows fill={FILL_GOLD} empty="" rows={[5, 4, 3, 2, 1].map((n) => ({ label: n === 1 ? 'نجمة واحدة' : n === 2 ? 'نجمتان' : `${number(n)} نجوم`, count: ratings.stars[n - 1] }))} />}
        </Section>}
        <div className="space-y-3.5">
          {sees('balances') && <Section icon={Coins} tone={GREEN} title="أرصدة حالية" note="مجموع النقاط التي يملكها اللاعبون الآن، وليس ما كسبوه أو صرفوه">
            <p className={`text-2xl font-bold tabular-nums ${INK}`}>{typeof part('balances') === 'number' ? number(part('balances') as number) : <BarRows rows={part('balances') as null | undefined} empty="" />}</p>
          </Section>}
          {sees('admins') && <Section icon={ShieldCheck} tone={BLUE} title="الإدارة">
            <Numbers items={[['المشرفون', part('admins')], ...(isFounder ? [['عمليات السجل آخر 7 أيام', part('activity7') as Value] as [string, Value]] : [])]} />
          </Section>}
        </div>
      </div>
    </div>
  );
}

export default function StatsPanel({ token, isFounder = false, canEditPlayers = false, seesRoomDetails = false, sees = seesAll, onGo }: { token: string; isFounder?: boolean; canEditPlayers?: boolean; seesRoomDetails?: boolean; sees?: Sees; onGo?: OpenFromRoom }) {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [details, setDetails] = useState<AdminStatsDetails | null | undefined>(undefined);
  const [chosenTab, setTab] = useState<StatsTab>('overview');
  const tabSeen: Record<StatsTab, boolean> = {
    overview: (['players', 'streaks', 'rooms', 'ratings', 'balances', 'admins'] as const).some(sees),
    players: sees('players') || sees('streaks') || canEditPlayers,
    rooms: sees('rooms'),
    reports: sees('reports'),
  };
  const tabs = STATS_TABS.filter(([id]) => tabSeen[id]);
  const tab = tabSeen[chosenTab] ? chosenTab : tabs[0]?.[0] ?? 'overview';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const headers = { Authorization: `Bearer ${token}` };
    // The slower numbers come on their own; the old ones stay on the screen until then.
    const rest = fetch('/api/admin?action=stats-details', { headers })
      .then(async (res) => setDetails(res.ok ? await res.json() : null))
      .catch(() => setDetails(null));
    try {
      const res = await fetch('/api/admin?action=stats', { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.openReports) throw new Error(data?.message || '');
      setStats(data);
    } catch (e: any) {
      setStats(null);
      setError(/[\u0600-\u06FF]/.test(e?.message) ? e.message : 'تعذر تحميل الإحصائيات');
    } finally {
      await rest;
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-3.5" data-stats-panel>
      <div className={`${CARD} p-3.5 sm:p-4 flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-[36px] h-[36px] rounded-[10px] flex items-center justify-center shrink-0 ${GREEN}`}>
            <BarChart3 className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">الإحصائيات</h3>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75">أرقام مجمّعة، واليوم بتوقيت مكة</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-label="تحديث"
          className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {stats && (
        <div role="tablist" aria-label="أقسام الإحصائيات" className={`${CARD} p-1 grid gap-1`} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`min-h-10 rounded-[14px] text-xs sm:text-[13px] font-bold transition-colors cursor-pointer ${tab === id ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : `${MUTED} hover:bg-[#faf8f2] dark:hover:bg-obsidian-850`}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {stats ? <StatsView stats={stats} details={details} tab={tab} isFounder={isFounder} canEditPlayers={canEditPlayers} seesRoomDetails={seesRoomDetails} sees={sees} token={token} onGo={onGo} /> : loading && (
        <div className={`${CARD} py-12 flex items-center justify-center text-[#78716c]`}>
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      )}
    </div>
  );
}
