import React from 'react';
import { Flame, RotateCcw } from 'lucide-react';
import { StreakFlame } from './StreakFlame';
import { daysLabel, flameState, streakLabel, type FlameState } from '../lib/streakWeek';
import { restoreDaysLeft } from '../utils/streakDay';
import { serverNow } from '../lib/serverClock';
import { getTodayStreakDay, type StreakInfo } from '../utils/streakManager';

/** The words under the flame (phones; lit: the days) and beside it (wider screens). */
const WORDS: Record<FlameState, { short: string; long: string }> = {
  lit: { short: '', long: 'أيام متتالية' },
  fading: { short: 'حلّ اليوم', long: 'أكمل تحدي اليوم' },
  broken: { short: 'استعدها', long: 'استعد سلسلتك' },
  lastChance: { short: 'آخر فرصة', long: 'آخر فرصة لاستعادتها' },
  out: { short: 'ابدأ', long: 'ابدأ اليوم' },
};
const WORD_COLOR: Partial<Record<FlameState, string>> = {
  lastChance: 'text-[#dc2626] dark:text-red-400',
  out: 'text-[#78716c] dark:text-regalGold-300/75',
};
const UNLIT = 'w-[30px] h-[30px] fill-current text-[#d6d3d1] dark:text-[#57534e]';

/** Big with a yellow heart, then small, then grey, then crossed out. */
function BadgeFlame({ state }: { state: FlameState }) {
  if (state === 'lit') {
    return (
      <StreakFlame className="w-[33px] h-[33px]" aria-hidden="true">
        <path d="M12 21.2a3.6 3.6 0 0 1-3.6-3.6c0-1.9 1.6-2.7 2.6-4.6 1.9 1 4.6 2.4 4.6 4.7a3.6 3.6 0 0 1-3.6 3.5z" fill="#fbbf24" stroke="none" />
      </StreakFlame>
    );
  }
  if (state === 'fading') return <StreakFlame className="w-5 h-5" aria-hidden="true" />;
  return (
    <Flame className={UNLIT} aria-hidden="true">
      {state === 'out' && (
        <>
          <path d="M3 3l18 18" strokeWidth="5" className="stroke-white dark:stroke-obsidian-900" />
          <path d="M3 3l18 18" className="stroke-[#a8a29e]" />
        </>
      )}
    </Flame>
  );
}

/**
 * The streak button of the home screen: a white card that floats over the page (a close shadow and
 * a far, soft one). On phones it is as big as a button of the bottom bar.
 */
export function StreakBadge({ info, onClick }: { info: StreakInfo; onClick: () => void }) {
  const state = flameState(info.status, info.lostStreak, restoreDaysLeft(info.lastPlayedDate, getTodayStreakDay(), serverNow()));
  const number = info.lostStreak || info.streak;
  const { short, long } = WORDS[state];
  const color = WORD_COLOR[state] ?? 'text-[#1c1917] dark:text-regalGold-100';

  return (
    <button
      type="button"
      data-refresh-hides
      data-streak-badge={state}
      onClick={onClick}
      aria-label={`${number > 0 ? `${streakLabel(number)}، ` : ''}${state === 'lit' ? 'أنجزت تحدي اليوم' : long}`}
      className="fixed bottom-20 right-4 sm:bottom-24 sm:right-6 md:bottom-28 md:right-8 z-40 flex flex-col items-center justify-center gap-1 min-w-[70px] h-[64px] px-2 rounded-2xl sm:flex-row sm:h-auto sm:gap-2.5 sm:pl-4 sm:pr-3 sm:py-2.5 bg-white dark:bg-obsidian-900 shadow-[0_2px_6px_rgba(0,0,0,0.12),0_14px_32px_-4px_rgba(0,0,0,0.38)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_16px_36px_-2px_rgba(0,0,0,0.9)] sm:text-right cursor-pointer active:scale-[0.96] transition-transform"
    >
      <span className="h-[33px] sm:w-[33px] flex items-end sm:items-center justify-center shrink-0">
        <BadgeFlame state={state} />
      </span>
      <b className={`sm:hidden text-[13px] leading-none font-bold tabular-nums whitespace-nowrap ${color}`}>{short || daysLabel(number)}</b>
      <span className="hidden sm:block">
        <b className="block text-lg leading-none font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{number}</b>
        <span className={`block text-[11px] leading-none mt-1 ${state === 'lastChance' ? color : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{long}</span>
      </span>
      {(state === 'broken' || state === 'lastChance') && (
        <span className={`absolute -top-1.5 -left-1.5 w-6 h-6 rounded-full text-white flex items-center justify-center ring-2 ring-white dark:ring-obsidian-900 ${state === 'broken' ? 'bg-[#065f46]' : 'bg-[#dc2626]'}`}>
          <RotateCcw className="w-3 h-3" strokeWidth={3} aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
