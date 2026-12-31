/** Above the "complete the verse" questions of the admins: how many each surah and juz has, fewest first. */
import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Loader2, Plus } from 'lucide-react';
import { completionStats, ENOUGH_QUESTIONS, type CoverageRow, type CoverageState } from '../../services/completionStats';
import { questionsWord } from '../../services/completionBank';
import { CARD, GOLD, GREEN, INK, MUTED, RED } from './StatsCharts';

export type CoverageTab = 'surahs' | 'juzs';

const FIRST_ROWS = 12;
const TONES: Record<CoverageState, string> = { empty: RED, low: GOLD, enough: GREEN };
const ROW_EDGE: Record<CoverageState, string> = {
  empty: 'border-[#fecaca] dark:border-rose-500/30',
  low: 'border-[#fde68a] dark:border-regalGold-500/30',
  enough: 'border-[#efeae0] dark:border-regalGold-500/15',
};
const PRESSED = 'bg-[#064e3b] text-white dark:bg-holyEmerald-600';
const UNPRESSED = `bg-[#faf8f2] dark:bg-obsidian-850 hover:text-[#1c1917] dark:hover:text-regalGold-100 ${MUTED}`;

const countText = ({ count, target, state }: CoverageRow) =>
  state === 'empty' ? 'لا أسئلة' : state === 'low' || target < ENOUGH_QUESTIONS ? `${count} من ${target}` : questionsWord(count);

export function CoverageList({ rows, tab, lowOnly, all, onAdd }: {
  rows: CoverageRow[]; tab: CoverageTab; lowOnly: boolean; all: boolean; onAdd?: (surah: string) => void;
}) {
  const wanted = lowOnly ? rows.filter((r) => r.state !== 'enough') : rows;
  if (!wanted.length) return <p className={`py-6 text-center text-xs font-bold ${MUTED}`}>لا شيء قليل هنا، كلها مكتملة</p>;
  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {(all ? wanted : wanted.slice(0, FIRST_ROWS)).map((row) => (
        <li key={row.id} data-coverage={row.state} className={`flex flex-wrap items-center gap-2 p-2.5 rounded-xl border-[0.5px] min-w-0 ${ROW_EDGE[row.state]}`}>
          <span className={`flex-1 min-w-[90px] text-xs font-bold ${INK}`}>{tab === 'surahs' ? `سورة ${row.name}` : `الجزء ${row.name}`}</span>
          <span className={`px-2 py-1 rounded-lg text-[11px] font-bold tabular-nums whitespace-nowrap ${TONES[row.state]}`}>{countText(row)}</span>
          {tab === 'surahs' && onAdd && (
            <button
              type="button"
              onClick={() => onAdd(row.name)}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>أضف سؤالاً من هذه السورة</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Closed, it is one row with the total; a press opens the rest under it.
 * challenges: undefined while loading, null when they could not be read. onAdd: only for who may add.
 */
export default function CompletionStatsPanel({ challenges, onAdd, startOpen = false }: {
  challenges: any[] | null | undefined; onAdd?: (surah: string) => void; startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [tab, setTab] = useState<CoverageTab>('surahs');
  const [lowOnly, setLowOnly] = useState(false);
  const [all, setAll] = useState(false);
  const stats = useMemo(() => (challenges ? completionStats(challenges) : null), [challenges]);

  if (!stats) {
    return (
      <section className={`${CARD} p-4 mb-3.5 text-center text-xs font-bold ${MUTED}`} role="status">
        {challenges === undefined
          ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />جاري حساب الأسئلة</span>
          : 'تعذر تحميل الأسئلة، فلا يمكن عرض أعدادها الآن'}
      </section>
    );
  }

  const rows = stats[tab];
  const empty = rows.filter((r) => r.state === 'empty').length;
  const low = rows.filter((r) => r.state === 'low').length;
  const shown = lowOnly ? empty + low : rows.length;
  const notShown = stats.saved - stats.total;

  return (
    <section dir="rtl" className={`${CARD} p-3.5 sm:p-4 mb-3.5 space-y-3 min-w-0`} data-completion-stats>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2.5 text-right cursor-pointer">
        <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${GREEN}`}><BarChart3 className="w-4 h-4" /></span>
        <span className={`flex-1 min-w-0 text-sm font-bold ${INK}`}>الإجمالي: {stats.total ? questionsWord(stats.total) : 'لا أسئلة'}</span>
        <span className={`text-[11px] font-bold whitespace-nowrap ${MUTED}`}>{open ? 'إخفاء' : 'السور والأجزاء'}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${MUTED} ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && <div className="space-y-3">
        <p className={`text-[11px] leading-relaxed ${MUTED}`}>
          هذه الأعداد كما تظهر للاعب، وكل آية تُحسب مرة واحدة.
          {notShown > 0 && ` المحفوظ ${stats.saved}، منها ${notShown} لا تُحسب لأنها مكررة أو ناقصة.`}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {([['surahs', 'السور'], ['juzs', 'الأجزاء']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setAll(false); }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${tab === id ? PRESSED : UNPRESSED}`}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={lowOnly} onClick={() => { setLowOnly(!lowOnly); setAll(false); }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ms-auto ${lowOnly ? PRESSED : UNPRESSED}`}>
            القليلة فقط
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] font-bold">
          <span className={`px-2 py-1 rounded-lg ${RED}`}>فارغة: {empty}</span>
          <span className={`px-2 py-1 rounded-lg ${GOLD}`}>قليلة: {low}</span>
          <span className={`px-2 py-1 rounded-lg ${GREEN}`}>مكتملة: {rows.length - empty - low}</span>
        </div>

        <CoverageList rows={rows} tab={tab} lowOnly={lowOnly} all={all} onAdd={onAdd} />

        {shown > FIRST_ROWS && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)}
            className={`w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${UNPRESSED}`}>
            {all ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>{all ? 'عرض أقل' : `عرض الكل (${shown})`}</span>
          </button>
        )}
      </div>}
    </section>
  );
}
