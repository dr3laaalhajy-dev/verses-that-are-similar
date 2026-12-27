/**
 * The halaqah's window, in the look of the settings screen: a white bar over a cream page. On a phone held
 * sideways it is the whole screen; on a computer it floats over the mosque.
 */
import React from 'react';
import { X } from 'lucide-react';
import { BackLayer } from '../../lib/backLayers';

export const CARD = 'rounded-[18px] border border-[#e7e0cc] dark:border-obsidian-600 bg-white dark:bg-obsidian-900';
export const PRIMARY =
  'w-full min-h-12 px-5 py-2 rounded-[14px] bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-[15px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:bg-[#e7e5e4] disabled:text-[#78716c] dark:disabled:bg-obsidian-800 dark:disabled:text-zinc-400';
export const ICON_BUTTON =
  'w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-[#57534e] dark:text-zinc-300 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 transition-colors cursor-pointer';
export const SOFT = 'text-[#78716c] dark:text-zinc-400';

const TONES = {
  green: 'bg-[#d1fae5] text-[#065f46]',
  amber: 'bg-[#fef3c7] text-[#92400e]',
  red: 'bg-[#fee2e2] text-[#b91c1c]',
};

export const Tile: React.FC<{ tone?: keyof typeof TONES; children: React.ReactNode }> = ({ tone = 'green', children }) => (
  <span aria-hidden="true" className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${TONES[tone]}`}>
    {children}
  </span>
);

export interface HalaqahFrameProps {
  testId: string;
  title: string;
  icon: React.ReactNode;
  /** Shown in the bar before the closing button. */
  actions?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

export const HalaqahFrame: React.FC<HalaqahFrameProps> = ({ testId, title, icon, actions, onClose, children }) => (
  <div
    data-testid={testId}
    dir="rtl"
    role="dialog"
    aria-modal="true"
    aria-label={title}
    className="fixed inset-0 z-[70] flex items-center justify-center bg-stone-950/50 [@media(min-height:600px)]:p-6"
  >
    <BackLayer onBack={onClose} />
    <div className="w-full h-full [@media(min-height:600px)]:h-auto [@media(min-height:600px)]:max-h-full [@media(min-height:600px)]:max-w-4xl flex flex-col overflow-hidden [@media(min-height:600px)]:rounded-[22px] [@media(min-height:600px)]:border border-[#e7e0cc] dark:border-obsidian-600 bg-[#faf8f2] dark:bg-obsidian-950 text-[#1c1917] dark:text-zinc-100 text-right shadow-2xl">
      <header className="shrink-0 flex items-center gap-3 py-1.5 ps-[max(1rem,var(--edge-right,env(safe-area-inset-right)))] pe-[max(0.5rem,var(--edge-left,env(safe-area-inset-left)))] border-b border-[#e7e0cc] dark:border-obsidian-600 bg-white dark:bg-obsidian-900">
        <Tile>{icon}</Tile>
        <h3 className="flex-1 min-w-0 truncate text-base font-bold">{title}</h3>
        {actions}
        <button type="button" onClick={onClose} aria-label="إغلاق والعودة للحلقة" className={ICON_BUTTON}>
          <X className="w-5 h-5" />
        </button>
      </header>
      {children}
    </div>
  </div>
);

/** Two columns side by side (one under the other on a narrow screen), each scrolling by itself on a phone. */
export const TWO_COLUMNS =
  'flex-1 min-h-0 overflow-y-auto grid gap-3 sm:grid-cols-2 sm:[@media(max-height:599px)]:overflow-hidden p-3 [@media(min-height:600px)]:p-5 [@media(min-height:600px)]:gap-5 ps-[max(0.75rem,var(--edge-right,env(safe-area-inset-right)))] pe-[max(0.75rem,var(--edge-left,env(safe-area-inset-left)))] pb-[max(0.75rem,var(--edge-bottom,env(safe-area-inset-bottom)))]';
export const COLUMN = 'min-h-0 min-w-0 flex flex-col gap-2.5 p-px sm:[@media(max-height:599px)]:overflow-y-auto';
