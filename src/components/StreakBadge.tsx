import React from 'react';
import { Flame } from 'lucide-react';
import { StreakFlame } from './StreakFlame';
import { streakLabel } from '../lib/streakWeek';
import type { StreakInfo } from '../utils/streakManager';

const TEXT = {
  active: 'أيام متتالية',
  warning: 'أكمل تحدي اليوم',
  lost: 'استعد سلسلتك',
  zero: 'ابدأ اليوم',
} as const;

/** The streak button of the home screen: a white card that floats over the page (a close shadow and a far, soft one).
 * On phones only the flame and the number: the words made it wide enough to hide the cards. */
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
      className="fixed bottom-20 right-4 sm:bottom-24 sm:right-6 md:bottom-28 md:right-8 z-40 flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-[13px] sm:gap-2.5 sm:pl-4 sm:pr-2.5 sm:py-2 sm:rounded-2xl bg-white dark:bg-obsidian-900 shadow-[0_2px_6px_rgba(0,0,0,0.12),0_14px_32px_-4px_rgba(0,0,0,0.38)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_16px_36px_-2px_rgba(0,0,0,0.9)] text-right cursor-pointer active:scale-[0.98] transition-transform"
    >
      <span className="w-7 h-7 rounded-[9px] sm:w-10 sm:h-10 sm:rounded-xl flex items-center justify-center shrink-0 bg-[#fee2e2] dark:bg-red-500/15">
        <StreakFlame className="w-4 h-4 sm:w-6 sm:h-6" aria-hidden="true" />
      </span>
      <span>
        <b className="block text-[15px] sm:text-lg leading-none font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{number}</b>
        <span className="hidden sm:block text-[11px] leading-none mt-1 text-[#78716c] dark:text-regalGold-300/75">{text}</span>
      </span>
    </button>
  );
}
