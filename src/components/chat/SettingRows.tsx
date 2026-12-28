/** The look of the settings, one for those of a group and those of the chat: titled cards of lines, and the choices of a line over them. */
import React from 'react';
import { Check, ChevronLeft, Loader2, type LucideIcon } from 'lucide-react';
import { Sheet } from '../profile/PlayerSafetySheets';
import { CARD } from './ChatProfile';

export const NOTE = 'text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75';
export const SETTINGS_BODY = 'custom-scrollbar flex-1 min-h-0 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]';

export type SettingChoice = { Icon: LucideIcon; title: string; hint?: string; options: ReadonlyArray<{ value: string | number; label: string; hint?: string }> };

export const SettingGroup: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section aria-label={title}>
    <h3 className="mb-1.5 px-1 text-xs font-bold text-[#78716c] dark:text-regalGold-300/75">{title}</h3>
    <div className={CARD}>{children}</div>
    {note && <p className={`mt-2 px-1 ${NOTE}`}>{note}</p>}
  </section>
);

/** A setting with what it is now. `gold`: of the leader only. */
export const SettingRow: React.FC<{ Icon: LucideIcon; title: string; value?: string; gold?: boolean; onClick: () => void; [data: `data-${string}`]: string }> = ({ Icon, title, value, gold, onClick, ...data }) => (
  <button {...data} type="button" aria-haspopup="dialog" onClick={onClick} className="w-full min-h-14 px-3.5 py-2.5 flex items-center gap-3 text-right text-[#1c1917] dark:text-regalGold-100 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer transition-colors">
    <span className={`w-9 h-9 shrink-0 rounded-[12px] flex items-center justify-center ${gold ? 'bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300' : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300'}`}><Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
    <span className="flex-1 min-w-0 text-sm font-bold">{title}</span>
    <span className="shrink-0 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">{value}</span>
    <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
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
