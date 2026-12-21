import React from 'react';
import { Check, Flame } from 'lucide-react';
import { dayPassed, streakLabel, streakWeek } from '../lib/streakWeek';
import { getTodayStreakDay } from '../utils/streakManager';
import { SOLO_CARD, SOLO_MUTED, SOLO_PRIMARY_BUTTON, SOLO_TEXT } from './challenge/soloUi';

const RADIUS = 104;
const CIRCLE = 2 * Math.PI * RADIUS;

/** The daily challenge is done: a ring that fills until the next one, and the days of this week. */
export function DailyDone({ timeLeft, streak, lastDay, onContinue }: {
  timeLeft: string;
  streak: number;
  /** The last day that counted in the streak, '' when unknown. */
  lastDay: string;
  onContinue: () => void;
}) {
  return (
    <div className="text-center">
      <div className="relative w-[216px] h-[216px] mx-auto">
        <svg viewBox="0 0 236 236" aria-hidden="true" className="w-full h-full -rotate-90">
          <circle cx="118" cy="118" r={RADIUS} strokeWidth="12" className="fill-white stroke-[#e7e0cc] dark:fill-obsidian-900 dark:stroke-obsidian-800" />
          <circle
            cx="118" cy="118" r={RADIUS} fill="none" strokeWidth="12" strokeLinecap="round"
            strokeDasharray={CIRCLE} strokeDashoffset={CIRCLE * (1 - dayPassed(timeLeft))}
            className="stroke-[#064e3b] dark:stroke-emerald-400"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-xs ${SOLO_MUTED}`}>التحدي القادم بعد</span>
          <b className={`text-[34px] leading-tight font-bold tabular-nums ${SOLO_TEXT}`} dir="ltr">{timeLeft}</b>
          {streak > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-bold text-[#b45309] dark:text-amber-300">
              <Flame className="w-4 h-4" aria-hidden="true" />
              {streakLabel(streak)}
            </span>
          )}
        </div>
      </div>

      <h2 className="text-2xl font-bold mt-4 text-[#064e3b] dark:text-regalGold-100">أتممت تحديك اليومي</h2>
      <p className={`text-sm mt-1 ${SOLO_MUTED}`}>بارك الله فيك وزادك علماً</p>

      <ol className={`${SOLO_CARD} mt-5 px-2 py-4 flex`} aria-label="أيام هذا الأسبوع">
        {streakWeek(streak, lastDay, getTodayStreakDay()).map((day) => (
          <li key={day.name} className={`flex-1 text-[11px] ${day.today ? `font-bold ${SOLO_TEXT}` : SOLO_MUTED}`}>
            <span
              className={`w-8 h-8 mx-auto mb-1.5 rounded-full flex items-center justify-center ${
                day.done
                  ? 'bg-[#064e3b] text-white dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'border-2 border-dashed border-[#d6d3d1] dark:border-regalGold-500/25'
              } ${day.today ? 'ring-2 ring-offset-2 ring-[#d4af37] dark:ring-offset-obsidian-900' : ''}`}
            >
              {day.done && <Check className="w-4 h-4" strokeWidth={3} aria-label="تم" />}
            </span>
            {day.name}
          </li>
        ))}
      </ol>

      <button type="button" onClick={onContinue} className={`${SOLO_PRIMARY_BUTTON} mt-4`}>استمر بالتحديات الحرة</button>
    </div>
  );
}
