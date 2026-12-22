/** The ring and the week of the streak: the daily "done" screen and the streak window. */
import React from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { StreakFlame } from './StreakFlame';
import { dayPassed, streakLabel, streakWeek, type WeekDay } from '../lib/streakWeek';
import { getTodayStreakDay, readRestoredDays } from '../utils/streakManager';
import { SOLO_CARD, SOLO_MUTED, SOLO_TEXT } from './challenge/soloUi';

const RADIUS = 104;
const CIRCLE = 2 * Math.PI * RADIUS;

/** Fills until the next daily challenge; the time and the streak are inside it. */
export function StreakRing({ label, timeLeft, streak, small = false }: { label: string; timeLeft: string; streak: number; small?: boolean }) {
  return (
    <div className={`relative mx-auto ${small ? 'w-[176px] h-[176px] [@media(max-height:700px)]:w-[124px] [@media(max-height:700px)]:h-[124px]' : 'w-[216px] h-[216px]'}`}>
      <svg viewBox="0 0 236 236" aria-hidden="true" className="w-full h-full -rotate-90">
        <circle cx="118" cy="118" r={RADIUS} strokeWidth="12" className="fill-white stroke-[#e7e0cc] dark:fill-obsidian-900 dark:stroke-obsidian-800" />
        <circle
          cx="118" cy="118" r={RADIUS} fill="none" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={CIRCLE} strokeDashoffset={CIRCLE * (1 - dayPassed(timeLeft))}
          className="stroke-[#064e3b] dark:stroke-emerald-400"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-xs ${SOLO_MUTED}`}>{label}</span>
        <b className={`${small ? 'text-[28px] [@media(max-height:700px)]:text-[20px]' : 'text-[34px]'} leading-tight font-bold tabular-nums ${SOLO_TEXT}`} dir="ltr">{timeLeft}</b>
        {streak > 0 && (
          <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-bold text-[#b45309] dark:text-amber-300">
            <StreakFlame className="w-4 h-4" aria-hidden="true" />
            {streakLabel(streak)}
          </span>
        )}
      </div>
    </div>
  );
}

const DAY_LOOK: Record<WeekDay['state'], string> = {
  done: 'bg-[#064e3b] text-white dark:bg-emerald-500/20 dark:text-emerald-300',
  restored: 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-500/15 dark:text-amber-300',
  missed: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300',
  none: 'border-2 border-dashed border-[#d6d3d1] dark:border-regalGold-500/25',
};
const DAY_ICON = { done: [Check, 'تم'], restored: [RotateCcw, 'يوم مستعاد'], missed: [X, 'يوم فائت'] } as const;

/** Saturday to Friday: done, restored, missed, and a gold ring on today. */
export function StreakWeek({ streak, lastDay }: { streak: number; lastDay: string }) {
  return (
    <ol className={`${SOLO_CARD} px-2 py-4 flex text-center`} aria-label="أيام هذا الأسبوع">
      {streakWeek(streak, lastDay, getTodayStreakDay(), readRestoredDays()).map((day) => {
        const [Icon, label] = day.state === 'none' ? [null, ''] : DAY_ICON[day.state];
        return (
          <li key={day.name} data-day={day.state} className={`flex-1 text-[11px] ${day.today ? `font-bold ${SOLO_TEXT}` : SOLO_MUTED}`}>
            <span className={`w-8 h-8 mx-auto mb-1.5 rounded-full flex items-center justify-center ${DAY_LOOK[day.state]} ${day.today ? 'ring-2 ring-offset-2 ring-[#d4af37] dark:ring-offset-obsidian-900' : ''}`}>
              {Icon && <Icon className="w-4 h-4" strokeWidth={3} aria-label={label} />}
            </span>
            {day.name}
          </li>
        );
      })}
    </ol>
  );
}
