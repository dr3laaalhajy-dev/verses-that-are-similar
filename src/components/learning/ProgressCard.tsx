/** "تقدّمي" on the home screen: the questions of this week over a drawing of columns. One button, to the window of the two pages. */
import React from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { arabicDigits, QUESTIONS, wordFor } from '../../lib/learning';
import { learningWindow } from '../../lib/learningWindow';
import { useWeek } from './WeekPage';

/** A drawing, always the same, so that the card is never empty: the real columns of the days are in the window. */
const COLUMNS = [32, 21, 14, 39, 26, 18, 50];

export const ProgressCard: React.FC = () => {
  const { answered } = useWeek(0);
  return (
    <button type="button" data-progress-card aria-haspopup="dialog" onClick={() => learningWindow.open('week')}
      className="bg-white dark:bg-obsidian-900 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 p-3 rounded-[18px] flex flex-col border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 transition-colors text-right cursor-pointer h-full focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2">
      <span className="w-full flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#78716c] dark:text-regalGold-300/75">تقدّمي</span>
        <span className="w-7 h-7 rounded-[8px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0"><ChartNoAxesColumn className="w-3.5 h-3.5" aria-hidden="true" /></span>
      </span>
      <span className="block mt-0.5 mb-2 text-[11px] text-[#78716c] dark:text-regalGold-300/75">
        {answered > 0
          ? <><b className="text-xl sm:text-2xl leading-tight text-[#1c1917] dark:text-regalGold-100 tabular-nums">{arabicDigits(answered)}</b> {wordFor(answered, QUESTIONS)} هذا الأسبوع</>
          : <b className="block text-[13px] leading-snug text-[#1c1917] dark:text-regalGold-100">أجب عن أول سؤال هذا الأسبوع</b>}
      </span>
      <span aria-hidden="true" className="w-full mt-auto flex items-end justify-between">
        {COLUMNS.map((height) => (
          <span key={height} style={{ height }} className={`w-[13px] rounded-t-[3px] ${height === 50 ? 'bg-[#065f46] dark:bg-holyEmerald-400' : 'bg-[#8fb8a6] dark:bg-[#2f7d62]'}`} />
        ))}
      </span>
    </button>
  );
};
