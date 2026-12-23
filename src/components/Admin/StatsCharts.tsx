/** The pieces of the "الإحصائيات" tab: cards, numbers, bars and the chart of days (no library). */
import React, { useState } from 'react';
import type { LucideIcon } from 'lucide-react';

export const CARD = 'bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
export const GREEN = 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400';
export const GOLD = 'bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300';
export const RED = 'bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-400';
export const BLUE = 'bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300';
export const INK = 'text-[#1c1917] dark:text-regalGold-100';
export const MUTED = 'text-[#78716c] dark:text-regalGold-300/75';
const FAILED = 'text-[#b91c1c] dark:text-rose-400';
const TILE = 'bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15';
const LINE = 'border-[#efeae0] dark:border-regalGold-500/15';
/** The two colours of the charts; checked together for contrast and colour blindness, light and dark. */
export const FILL_GREEN = 'bg-[#047857] dark:bg-[#10b981]';
export const FILL_GOLD = 'bg-[#d97706]';

export const number = (n: number) => n.toLocaleString('ar-EG');
export const percent = (part: number, all: number) => `${number(all > 0 ? Math.round((part / all) * 100) : 0)}٪`;
/** "2027-05-20" as "الخميس، ٢٠ مايو" */
export const dayName = (day: string, weekday = true) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('ar-EG', { timeZone: 'UTC', day: 'numeric', month: 'long', ...(weekday ? { weekday: 'long' } : {}) });

/** undefined: still loading; null: could not be read; a text is shown as it is. */
export type Value = number | string | null | undefined;

function Shown({ value, className }: { value: Value; className: string }) {
  if (value === undefined) return <span className="inline-block w-8 h-3 rounded bg-[#e7e0cc] dark:bg-regalGold-500/20 animate-pulse" role="status" aria-label="جاري التحميل" />;
  if (value === null) return <span className={`text-xs font-bold ${FAILED}`}>تعذر التحميل</span>;
  return <span className={`${className} font-bold tabular-nums ${INK}`}>{typeof value === 'number' ? number(value) : value}</span>;
}

export function Section({ icon: Icon, tone, title, note, children, wide }: { icon: LucideIcon; tone: string; title: string; note?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={`${CARD} p-3.5 sm:p-4 space-y-3 min-w-0 ${wide ? 'lg:col-span-2' : ''}`}>
      <div className="flex items-center gap-2.5">
        <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${tone}`}>
          <Icon className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <h4 className={`text-sm font-bold ${INK}`}>{title}</h4>
          {note && <p className={`text-[11px] leading-relaxed ${MUTED}`}>{note}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** A headline number of the first page. */
export function Headline({ icon: Icon, tone, label, value, below }: { icon: LucideIcon; tone: string; label: string; value: Value; below?: string }) {
  return (
    <div className={`${CARD} p-3.5 min-w-0`} data-stats-headline>
      <div className="flex items-center gap-2">
        <span className={`w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0 ${tone}`}><Icon className="w-3.5 h-3.5" /></span>
        <span className={`text-xs font-medium leading-tight ${MUTED}`}>{label}</span>
      </div>
      <p className="mt-2 min-h-9 flex items-center"><Shown value={value} className="text-[28px] leading-9" /></p>
      <p className={`text-[11px] leading-relaxed min-h-[18px] ${MUTED}`}>{value == null ? '' : below}</p>
    </div>
  );
}

export function Numbers({ items }: { items: Array<[label: string, value: Value, below?: string]> }) {
  return (
    <dl className={`grid gap-2 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {items.map(([label, value, below]) => (
        <div key={label} className={`flex flex-col-reverse justify-end px-2 py-2.5 text-center ${TILE}`}>
          <dt className={`text-[11px] leading-relaxed ${MUTED}`}>
            {label}
            {below && value != null && <span className={`block font-bold ${INK}`}>{below}</span>}
          </dt>
          <dd className="min-h-7 flex items-center justify-center"><Shown value={value} className={typeof value === 'string' ? 'text-sm leading-7' : 'text-xl leading-7'} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** A small note under the numbers of a card. */
export const Note = ({ children }: { children: React.ReactNode }) => <p className={`text-[11px] leading-relaxed ${MUTED}`}>{children}</p>;

/** Rows with a bar each, against the largest of them; the part of the whole is written beside the number. */
export function BarRows({ rows, empty, fill = FILL_GREEN }: { rows: Array<{ label: string; count: number }> | null | undefined; empty: string; fill?: string }) {
  if (!rows) return <Shown value={rows as null | undefined} className="" />;
  const all = rows.reduce((sum, r) => sum + r.count, 0);
  if (all === 0) return <Note>{empty}</Note>;
  const most = Math.max(...rows.map((r) => r.count));
  return (
    <ul className="space-y-2.5">
      {rows.map(({ label, count }) => (
        <li key={label}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className={`min-w-0 truncate ${INK}`}>{label}</span>
            <span className="shrink-0 tabular-nums"><b className={INK}>{number(count)}</b> <span className={MUTED}>({percent(count, all)})</span></span>
          </div>
          <div className="mt-1 h-2 rounded-l-[4px] bg-[#f3efe4] dark:bg-obsidian-850 overflow-hidden">
            <div className={`h-full rounded-l-[4px] ${fill}`} style={{ width: count ? `max(3px, ${(count / most) * 100}%)` : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The next "round" number above the largest day, so the line at the top has a readable label. */
export function chartTop(most: number): number {
  if (most <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 5, 10].map((n) => n * size).find((n) => n >= most) || most;
}

/**
 * A bar for each day, the oldest on the right. With `part` the bar has two pieces: `part` of `total`
 * (never more than it). The day under the finger, the mouse or the keyboard is written above; the table
 * below has every number.
 */
export function DaysChart({ days, total, part, names }: { days: string[]; total: number[]; part?: number[]; names: { total: string; part?: string; rest?: string } }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const top = chartTop(Math.max(0, ...total));
  const say = (i: number) => (part ? `${names.total}: ${number(total[i])}، ${names.part}: ${number(part[i])}` : `${names.total}: ${number(total[i])}`);
  const step = (by: number) => setChosen((c) => Math.min(days.length - 1, Math.max(0, (c ?? (by > 0 ? -1 : days.length)) + by)));
  return (
    <div data-stats-days>
      <div className="flex items-baseline justify-between gap-2 min-h-5 text-xs" aria-live="polite">
        {chosen === null ? (
          <span className={MUTED}>المجموع في {number(days.length)} يوماً: <b className={INK}>{number(total.reduce((a, b) => a + b, 0))}</b>{part && <>، {names.part}: <b className={INK}>{number(part.reduce((a, b) => a + b, 0))}</b></>}</span>
        ) : (
          <><b className={INK}>{say(chosen)}</b><span className={MUTED}>{dayName(days[chosen])}</span></>
        )}
      </div>
      <div
        className="relative mt-2 h-32 rounded outline-none focus-visible:ring-2 focus-visible:ring-[#047857]"
        tabIndex={0}
        role="img"
        aria-label={`${names.total} لكل يوم. الأرقام كلها في الجدول أسفل الرسم`}
        onPointerLeave={() => setChosen(null)}
        onBlur={() => setChosen(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          step(e.key === 'ArrowLeft' ? 1 : -1); // later days are on the left
        }}
      >
        {[top, top / 2].map((n) => (
          <div key={n} className={`absolute inset-x-0 border-t-[0.5px] ${LINE}`} style={{ bottom: `${(n / top) * 100}%` }}>
            <span className={`absolute left-0 top-0.5 text-[10px] leading-none tabular-nums ${MUTED}`}>{number(n)}</span>
          </div>
        ))}
        <div className={`absolute inset-y-0 right-0 left-6 flex items-stretch border-b ${LINE}`}>
          {days.map((day, i) => {
            const rest = part ? total[i] - part[i] : 0;
            const main = part ? part[i] : total[i];
            return (
              <div key={day} onPointerEnter={() => setChosen(i)} onPointerDown={() => setChosen(i)} className={`flex-1 min-w-0 flex flex-col justify-end items-center px-px ${chosen === i ? 'bg-[#f3efe4] dark:bg-obsidian-850' : ''}`}>
                {rest > 0 && <div className={`w-full max-w-4 rounded-t-[3px] ${FILL_GOLD} ${main > 0 ? 'mb-0.5' : ''}`} style={{ height: `${(rest / top) * 100}%` }} />}
                {main > 0 && <div className={`w-full max-w-4 ${rest > 0 ? '' : 'rounded-t-[3px]'} ${FILL_GREEN}`} style={{ height: `${(main / top) * 100}%` }} />}
              </div>
            );
          })}
        </div>
      </div>
      <div className={`flex justify-between pl-6 mt-1 text-[10px] ${MUTED}`}>
        <span>{dayName(days[0], false)}</span>
        <span>اليوم</span>
      </div>
      {part && (
        <div className={`flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] ${MUTED}`}>
          <span className="flex items-center gap-1.5"><i className={`w-2.5 h-2.5 rounded-[3px] ${FILL_GREEN}`} />{names.part}</span>
          <span className="flex items-center gap-1.5"><i className={`w-2.5 h-2.5 rounded-[3px] ${FILL_GOLD}`} />{names.rest}</span>
        </div>
      )}
      <details className="mt-2">
        <summary className={`text-[11px] cursor-pointer ${MUTED}`}>عرض الأرقام في جدول</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className={`w-full text-xs text-right ${INK}`}>
            <thead><tr className={MUTED}><th className="py-1 font-medium">اليوم</th><th className="font-medium">{names.total}</th>{part && <th className="font-medium">{names.part}</th>}</tr></thead>
            <tbody>
              {days.map((day, i) => (
                <tr key={day} className={`border-t-[0.5px] ${LINE}`}><td className="py-1">{dayName(day)}</td><td className="tabular-nums">{number(total[i])}</td>{part && <td className="tabular-nums">{number(part[i])}</td>}</tr>
              )).reverse()}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
