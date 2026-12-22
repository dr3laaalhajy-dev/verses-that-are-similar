/**
 * Admin dashboard, "الإحصائيات": totals only, no player's data.
 * Server: api/admin.ts action 'stats' (api/_lib/adminStats.ts). A section that is null could not be read.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, BarChart3, CalendarCheck, FileWarning, Flag, Flame, Loader2, RefreshCw, Swords, Users, type LucideIcon } from 'lucide-react';
import { isQuranQuestion, quranDisplay, staticPlace } from '../../lib/questionReports';
import { questionKind } from './QuestionReportsPanel';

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

const CARD = 'bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
const GREEN = 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400';
const GOLD = 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300';
const RED = 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400';
const BLUE = 'bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300';
const number = (n: number) => n.toLocaleString('ar-EG');

function Section({ icon: Icon, tone, title, children }: { icon: LucideIcon; tone: string; title: string; children: React.ReactNode }) {
  return (
    <section className={`${CARD} p-3.5 sm:p-4 space-y-3`}>
      <div className="flex items-center gap-2.5">
        <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${tone}`}>
          <Icon className="w-4 h-4" />
        </span>
        <h4 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">{title}</h4>
      </div>
      {children}
    </section>
  );
}

/** The numbers of a section; null: this one could not be read. */
function Numbers({ items }: { items: Array<[label: string, value: number | null | undefined]> }) {
  return (
    <dl className={`grid gap-2 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col-reverse justify-end bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 px-2 py-2.5 text-center">
          <dt className="text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">{label}</dt>
          <dd className={value == null ? 'text-xs font-bold leading-7 text-[#b91c1c] dark:text-rose-400' : 'text-xl font-bold leading-7 tabular-nums text-[#1c1917] dark:text-regalGold-100'}>
            {value == null ? 'تعذر التحميل' : number(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function StatsView({ stats }: { stats: AdminStats }) {
  const { players, daily, streaks, rooms, openReports, topQuestions } = stats;
  return (
    <div className="space-y-3.5" data-admin-stats>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <Section icon={Users} tone={GREEN} title="اللاعبون">
          <Numbers items={[['الإجمالي', players?.total], ['جدد آخر 7 أيام', players?.new7], ['جدد آخر 30 يوماً', players?.new30]]} />
        </Section>
        <Section icon={CalendarCheck} tone={BLUE} title="من حلّوا التحدي اليومي">
          <Numbers items={[['اليوم', daily?.today], ['أمس', daily?.yesterday]]} />
        </Section>
        <Section icon={Flame} tone={RED} title="الستريك">
          <Numbers items={[['3 أيام فأكثر', streaks?.from3], ['7 أيام فأكثر', streaks?.from7], ['أطول ستريك', streaks?.best]]} />
        </Section>
        <Section icon={Swords} tone={GOLD} title="الغرف والتحديات الجماعية، آخر 7 أيام">
          <Numbers items={[['غرف أُنشئت', rooms?.created7], ['تحديات بدأت فعلاً', rooms?.played7]]} />
        </Section>
        <div className="lg:col-span-2">
          <Section icon={Flag} tone={RED} title="البلاغات غير المراجَعة">
            <Numbers items={[['عن اللاعبين', openReports.players], ['عن الأسئلة', openReports.questions]]} />
          </Section>
        </div>
      </div>

      <Section icon={FileWarning} tone={GOLD} title="أكثر الأسئلة بلاغات، آخر 30 يوماً">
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
      </Section>
    </div>
  );
}

export default function StatsPanel({ token }: { token: string }) {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=stats', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.openReports) throw new Error(data?.message || '');
      setStats(data);
    } catch (e: any) {
      setStats(null);
      setError(/[\u0600-\u06FF]/.test(e?.message) ? e.message : 'تعذر تحميل الإحصائيات');
    } finally {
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

      {stats ? <StatsView stats={stats} /> : loading && (
        <div className={`${CARD} py-12 flex items-center justify-center text-[#78716c]`}>
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      )}
    </div>
  );
}
