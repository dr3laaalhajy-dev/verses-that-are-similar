import React from 'react';
import { StreakFlame } from './StreakFlame';
import { daysLabel, streakLabel } from '../lib/streakWeek';
import type { StreakInfo } from '../utils/streakManager';

const TEXT = {
  active: 'أيام متتالية',
  warning: 'أكمل تحدي اليوم',
  lost: 'استعد سلسلتك',
  zero: 'ابدأ اليوم',
} as const;

/**
 * The streak button of the home screen: a white card that floats over the page (a close shadow and
 * a far, soft one). On phones it is as big as a button of the bottom bar, the flame over one or two
 * words; on wider screens the number and what to do today are beside the flame.
 */
export function StreakBadge({ info, onClick }: { info: StreakInfo; onClick: () => void }) {
  const state = info.lostStreak > 0 ? 'lost' : info.status;
  const text = TEXT[state];
  const number = info.lostStreak || info.streak;
  const short = state === 'lost' ? 'استعدها' : number > 0 ? daysLabel(number) : 'ابدأ';

  return (
    <button
      type="button"
      data-refresh-hides
      data-streak-badge={state}
      onClick={onClick}
      aria-label={`${number > 0 ? `${streakLabel(number)}، ` : ''}${state === 'active' ? 'أنجزت تحدي اليوم' : text}`}
      className="fixed bottom-20 right-4 sm:bottom-24 sm:right-6 md:bottom-28 md:right-8 z-40 flex flex-col items-center justify-center gap-[3px] min-w-[66px] h-[62px] px-2 rounded-2xl sm:flex-row sm:h-auto sm:gap-2.5 sm:pl-4 sm:pr-2.5 sm:py-2 bg-white dark:bg-obsidian-900 shadow-[0_2px_6px_rgba(0,0,0,0.12),0_14px_32px_-4px_rgba(0,0,0,0.38)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_16px_36px_-2px_rgba(0,0,0,0.9)] sm:text-right cursor-pointer active:scale-[0.96] transition-transform"
    >
      <span className="flex items-center justify-center shrink-0 sm:w-10 sm:h-10 sm:rounded-xl sm:bg-[#fee2e2] sm:dark:bg-red-500/15">
        <StreakFlame className="w-[27px] h-[27px] sm:w-6 sm:h-6" aria-hidden="true" />
      </span>
      <b className="sm:hidden text-[13px] leading-none font-bold tabular-nums whitespace-nowrap text-[#1c1917] dark:text-regalGold-100">{short}</b>
      <span className="hidden sm:block">
        <b className="block text-lg leading-none font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{number}</b>
        <span className="block text-[11px] leading-none mt-1 text-[#78716c] dark:text-regalGold-300/75">{text}</span>
      </span>
    </button>
  );
}
