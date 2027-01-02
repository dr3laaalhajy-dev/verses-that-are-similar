/** "تقدّمي" on the home screen: the questions of this week and its days as columns. One button, to the window of the two pages. */
import React from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { arabicDigits, QUESTIONS, wordFor } from '../../lib/learning';
import { learningWindow } from '../../lib/learningWindow';
import { useWeek } from './WeekPage';

const HEIGHT = 50;

export const ProgressCard: React.FC = () => {
  const { days, answered, best } = useWeek(0);
  const most = Math.max(1, ...days.map((d) => d.answered));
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
      <span aria-hidden="true" className="w-full mt-auto flex items-end justify-between" style={{ height: HEIGHT }}>
        {days.map((d, i) => (
          <span key={d.day} style={{ height: d.answered ? Math.max(5, Math.round((d.answered / most) * HEIGHT)) : 3 }}
            className={`w-[13px] rounded-t-[3px] ${!d.answered ? 'bg-[#e7e0cc] dark:bg-obsidian-800' : i === best ? 'bg-[#065f46] dark:bg-holyEmerald-400' : 'bg-[#8fb8a6] dark:bg-[#2f7d62]'}`} />
        ))}
      </span>
    </button>
  );
};
