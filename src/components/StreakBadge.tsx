import React from 'react';
import { Flame } from 'lucide-react';
import { streakLabel } from '../lib/streakWeek';
import type { StreakInfo } from '../utils/streakManager';

const TEXT = {
  active: 'أيام متتالية',
  warning: 'أكمل تحدي اليوم',
  lost: 'استعد سلسلتك',
  zero: 'ابدأ اليوم',
} as const;

/** The streak button of the home screen: a plain card like the settings, with the flame and the days. */
export function StreakBadge({ info, onClick }: { info: StreakInfo; onClick: () => void }) {
  const state = info.lostStreak > 0 ? 'lost' : info.status;
  const text = TEXT[state];
  const number = info.lostStreak || info.streak;

  return (
    <button
      type="button"
      data-refresh-hides
      data-streak-badge={state}
      onClick={onClick}
      aria-label={`${number > 0 ? `${streakLabel(number)}، ` : ''}${state === 'active' ? 'أنجزت تحدي اليوم' : text}`}
      className="fixed bottom-20 right-4 sm:bottom-24 sm:right-6 md:bottom-28 md:right-8 z-40 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-md text-right cursor-pointer active:scale-[0.98] transition-transform"
    >
      <Flame className="w-7 h-7 shrink-0 fill-current text-[#dc2626] dark:text-red-500" aria-hidden="true" />
      <span>
        <b className="block text-lg leading-none font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{number}</b>
        <span className="block text-[11px] leading-none mt-1 text-[#78716c] dark:text-regalGold-300/75">{text}</span>
      </span>
    </button>
  );
}
