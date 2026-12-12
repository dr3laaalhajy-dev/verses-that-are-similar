/**
 * The look of the challenges and library screens, taken from the settings screen: a plain
 * header, small group labels, white cards with thin borders, and rows with a colored icon
 * square, a title, a short second line, and the arrow. Presentational only.
 */
import React from 'react';
import { ArrowRight, ChevronLeft } from 'lucide-react';

/** Screen frame: same width and side margins as the settings screen. */
export function HubScreen({ children }: { children: React.ReactNode }) {
  return <div className="w-full max-w-2xl mx-auto pt-3 pb-36 sm:pb-48 text-right">{children}</div>;
}

/** Group label above a card (like «الحساب» in settings). */
export function HubGroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-5 mb-1.5 mx-1.5">{children}</div>
  );
}

/** A white card that holds rows; rows are split by thin lines. */
export function HubGroup({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden [&>*:last-child]:border-b-0">
      {children}
    </div>
  );
}

const ROW_CLASS =
  'group w-full flex items-center gap-3 px-3.5 py-3.5 bg-transparent text-right border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 transition-colors';

/** Small status pill at the end of a row. */
export function HubBadge({ tone = 'emerald', children }: { tone?: 'emerald' | 'amber' | 'stone'; children: React.ReactNode }) {
  const tones = {
    emerald: 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-500/15 dark:text-emerald-300',
    amber: 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300',
    stone: 'bg-[#f5f5f4] text-[#57534e] dark:bg-obsidian-800 dark:text-regalGold-300/80',
  } as const;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

export interface HubRowProps {
  id: string;
  icon: React.ReactNode;
  /** Icon square colors (light mode), as in the settings rows. */
  bg: string;
  color: string;
  title: string;
  sub?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  /** Locked / not available yet: faded, no arrow. */
  dim?: boolean;
  /** Shown at the end of the row instead of the arrow (e.g. small action buttons). */
  trailing?: React.ReactNode;
  /** A row that opens a link (library) instead of a button. */
  as?: React.ElementType;
  onClick?: (e: React.MouseEvent) => void;
  [key: string]: any;
}

/** One row: icon square, title and second line, an optional badge, and the arrow. */
export function HubRow({ id, icon, bg, color, title, sub, badge, disabled = false, dim = false, trailing, as, onClick, ...rest }: HubRowProps) {
  const Tag: React.ElementType = as || 'button';
  const buttonProps = Tag === 'button' ? { type: 'button', disabled } : {};
  return (
    <Tag
      data-hub-row={id}
      onClick={onClick}
      {...buttonProps}
      {...rest}
      className={`${ROW_CLASS} ${
        disabled || dim ? 'cursor-default' : 'cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 active:bg-[#f5f5f4]'
      } ${dim ? 'opacity-55' : ''}`}
    >
      <span
        aria-hidden="true"
        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 dark:!bg-obsidian-800"
        style={{ background: bg, color }}
      >
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 flex-wrap">
          <span className="text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100">{title}</span>
          {badge}
        </span>
        {sub && (
          <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed">{sub}</span>
        )}
      </span>
      {trailing}
      {!disabled && !dim && !trailing && (
        <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] shrink-0 transition-transform group-hover:-translate-x-0.5" />
      )}
    </Tag>
  );
}

/** Screen title with a short line under it and the guide button (the button is passed in). */
export function HubHeader({ title, sub, children }: { title: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-1.5">
      <div className="min-w-0">
        <h2 className="text-xl font-bold text-[#1c1917] dark:text-regalGold-100">{title}</h2>
        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-1 leading-relaxed">{sub}</p>
      </div>
      {children}
    </div>
  );
}

/** Back button at the top of an inner screen: arrow and where it goes («العودة للمكتبة»). */
export function HubBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-hub-back
      onClick={onClick}
      className="inline-flex items-center gap-1.5 pl-3.5 pr-2.5 py-2 rounded-full bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 text-xs font-medium hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 active:scale-95 transition-all cursor-pointer shrink-0"
    >
      <ArrowRight className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" />
      <span>{label}</span>
    </button>
  );
}

/** Small action button inside a row (e.g. «عرض الأسئلة»). */
export function HubRowAction({ onClick, title, children, primary = false, disabled = false }: { onClick: () => void; title?: string; children: React.ReactNode; primary?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={title}
      aria-label={title}
      disabled={disabled}
      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium shrink-0 cursor-pointer active:scale-95 transition-all disabled:opacity-50 disabled:cursor-wait ${
        primary
          ? 'bg-[#064e3b] text-white hover:bg-[#065f46]'
          : 'bg-[#f5f5f4] dark:bg-obsidian-800 text-[#44403c] dark:text-regalGold-200 hover:bg-[#e7e5e4] dark:hover:bg-obsidian-850'
      }`}
    >
      {children}
    </button>
  );
}
