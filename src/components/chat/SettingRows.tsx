/** The look of the settings, one for those of a group and those of the chat: titled cards of lines, and the choices of a line over them. */
import React from 'react';
import { Check, ChevronLeft, Loader2, type LucideIcon } from 'lucide-react';
import { Sheet } from '../profile/PlayerSafetySheets';
import { CARD } from './ChatProfile';

export const NOTE = 'text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75';
export const SETTINGS_BODY = 'custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]';

/** The box of an icon: its own colour for each setting of the chat. */
export const TONES = {
  green: 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300',
  gold: 'bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300',
  violet: 'bg-[#ede9fe] dark:bg-violet-500/15 text-[#6d28d9] dark:text-violet-300',
  blue: 'bg-[#dbeafe] dark:bg-blue-500/15 text-[#1d4ed8] dark:text-blue-300',
  pink: 'bg-[#fce7f3] dark:bg-pink-500/15 text-[#be185d] dark:text-pink-300',
  cyan: 'bg-[#cffafe] dark:bg-cyan-500/15 text-[#0e7490] dark:text-cyan-300',
  orange: 'bg-[#ffedd5] dark:bg-orange-500/15 text-[#c2410c] dark:text-orange-300',
  red: 'bg-[#fee2e2] dark:bg-red-500/15 text-[#b91c1c] dark:text-red-300',
  slate: 'bg-[#e2e8f0] dark:bg-slate-500/20 text-[#475569] dark:text-slate-300',
} as const;
export type Tone = keyof typeof TONES;

export type SettingChoice = { Icon: LucideIcon; title: string; hint?: string; options: ReadonlyArray<{ value: string | number; label: string; hint?: string }> };

export const SettingGroup: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section aria-label={title}>
    <h3 className="mb-1.5 px-1 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">{title}</h3>
    <div className={CARD}>{children}</div>
    {note && <p className={`mt-2 px-1 ${NOTE}`}>{note}</p>}
  </section>
);

/** A setting with what it is now. */
export const SettingRow: React.FC<{ Icon: LucideIcon; title: string; value?: string; tone?: Tone; onClick: () => void; [data: `data-${string}`]: string }> = ({ Icon, title, value, tone = 'green', onClick, ...data }) => (
  <button {...data} type="button" aria-haspopup="dialog" onClick={onClick} className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer transition-colors">
    <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${TONES[tone]}`}><Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
    <span className="flex-1 min-w-0 text-sm font-bold">{title}</span>
    <span className="shrink-0 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">{value}</span>
    <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
  </button>
);

/** A setting that is on or off, changed on its line. */
export const SettingSwitch: React.FC<{ Icon: LucideIcon; title: string; hint: string; on: boolean; busy: boolean; disabled?: boolean; tone?: Tone; onClick: () => void; [data: `data-${string}`]: string }> = ({ Icon, title, hint, on, busy, disabled, tone = 'green', onClick, ...data }) => (
  <button {...data} type="button" role="switch" aria-checked={on} aria-busy={busy} disabled={busy || disabled} onClick={onClick} className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer disabled:cursor-default transition-colors">
    <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${TONES[tone]}`}><Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
    <span className="flex-1 min-w-0">
      <span className="block text-sm font-bold">{title}</span>
      <span className={`mt-0.5 block ${NOTE}`}>{hint}</span>
    </span>
    {busy && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#78716c] dark:text-regalGold-300/75" aria-hidden="true" />}
    <span aria-hidden="true" className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${on ? 'bg-[#064e3b] dark:bg-holyEmerald-600' : 'bg-[#d6d3d1] dark:bg-obsidian-700'}`}>
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all" style={on ? { left: 2 } : { right: 2 }} />
    </span>
  </button>
);

/** The choices of one setting, with the one in use marked. */
export const SettingSheet: React.FC<{ choice: SettingChoice; value: string | number; busy: string | number | null; onPick: (value: string | number) => void; onClose: () => void }> = ({ choice, value: used, busy, onPick, onClose }) => (
  <Sheet title={choice.title} icon={<choice.Icon className="w-4 h-4" aria-hidden="true" />} onClose={onClose}>
    {choice.hint && <p className={`mb-3 ${NOTE}`}>{choice.hint}</p>}
    <div role="radiogroup" aria-label={choice.title} className="space-y-2">
      {choice.options.map(({ value, label, hint }) => {
        const on = used === value;
        return (
          <button
            key={value} type="button" role="radio" aria-checked={on} disabled={busy !== null} onClick={() => onPick(value)}
            className={`w-full min-h-12 px-4 ${hint ? 'py-2.5 gap-3 ' : ''}flex items-center justify-between rounded-[12px] border-[1.5px] text-sm font-bold text-right cursor-pointer transition-colors disabled:cursor-default ${
              on ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400 text-[#065f46] dark:text-holyEmerald-200' : 'bg-white dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
            }`}
          >
            <span>{label}{hint && <span className={`mt-0.5 block font-normal ${NOTE}`}>{hint}</span>}</span>{busy === value ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" /> : on && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  </Sheet>
);
