import React from 'react';
import { RotateCcw } from 'lucide-react';
import { StateFlame } from './StreakFlame';
import { daysLabel, flameState, streakLabel, type FlameState } from '../lib/streakWeek';
import type { StreakInfo } from '../utils/streakManager';

/** The words under the flame (phones; lit: the days) and beside it (wider screens). */
const WORDS: Record<FlameState, { short: string; long: string }> = {
  lit: { short: '', long: 'أيام متتالية' },
  fading: { short: 'حلّ اليوم', long: 'أكمل تحدي اليوم' },
  broken: { short: 'استعدها', long: 'استعد سلسلتك' },
  out: { short: 'ابدأ', long: 'ابدأ اليوم' },
};
const WORD_COLOR: Partial<Record<FlameState, string>> = {
  out: 'text-[#78716c] dark:text-regalGold-300/75',
};
/** Big with a yellow heart, then small, then grey, then crossed out. */
const SIZE: Record<FlameState, string> = { lit: 'w-[33px] h-[33px]', fading: 'w-5 h-5', broken: 'w-[30px] h-[30px]', out: 'w-[30px] h-[30px]' };

/** The white card of a floating button: this one, and the chats button over it (chat/ChatButton.tsx). */
export const FLOATING_CARD = 'z-40 flex flex-col items-center justify-center gap-1 min-w-[70px] h-[64px] px-2 rounded-2xl sm:flex-row sm:h-auto sm:gap-2.5 sm:pl-4 sm:pr-3 sm:py-2.5 bg-white dark:bg-obsidian-900 shadow-[0_2px_6px_rgba(0,0,0,0.12),0_14px_32px_-4px_rgba(0,0,0,0.38)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_16px_36px_-2px_rgba(0,0,0,0.9)] sm:text-right cursor-pointer active:scale-[0.96] transition-transform';

/**
 * The streak button of the home screen: a white card that floats over the page (a close shadow and
 * a far, soft one). On phones it is as big as a button of the bottom bar.
 * The same gap (--gap) to the side of the screen and to the bottom bar, whose height is 57px and its
 * own bottom padding (MainLayout.tsx).
 */
export function StreakBadge({ info, onClick }: { info: StreakInfo; onClick: () => void }) {
  const state = flameState(info.status, info.lostStreak);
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
      className={`fixed [--gap:8px] sm:[--gap:12px] lg:[--gap:20px] right-[var(--gap)] bottom-[calc(57px+max(6px,env(safe-area-inset-bottom,0px))+var(--gap))] ${FLOATING_CARD}`}
    >
      <span className="h-[33px] sm:w-[33px] flex items-end sm:items-center justify-center shrink-0">
        <StateFlame state={state} className={SIZE[state]} />
      </span>
      <b className={`sm:hidden text-[13px] leading-none font-bold tabular-nums whitespace-nowrap ${color}`}>{short || daysLabel(number)}</b>
      <span className="hidden sm:block">
        <b className="block text-lg leading-none font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{number}</b>
        <span className="block text-[11px] leading-none mt-1 text-[#78716c] dark:text-regalGold-300/75">{long}</span>
      </span>
      {state === 'broken' && (
        <span className="absolute -top-1.5 -left-1.5 w-6 h-6 rounded-full bg-[#065f46] text-white flex items-center justify-center ring-2 ring-white dark:ring-obsidian-900">
          <RotateCcw className="w-3 h-3" strokeWidth={3} aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
