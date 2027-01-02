/** "تقدّمي" on the home screen: the way to "مستواي في الحفظ" and "ملخص أسبوعي", each with its news in a few words. */
import React from 'react';
import { ChevronLeft, Gauge } from 'lucide-react';
import { arabicDigits, QUESTIONS, surahLevels, useLearning, wordFor } from '../../lib/learning';
import { learningWindow, type LearningPage } from '../../lib/learningWindow';
import { useWeek } from './WeekPage';

export const ProgressCard: React.FC = () => {
  const { weak, strong } = surahLevels(useLearning());
  const { answered } = useWeek(0);
  const rows: Array<{ page: LearningPage; title: string; news: string }> = [
    { page: 'level', title: 'مستواي في الحفظ', news: weak[0] ? `ابدأ بسورة ${weak[0].name}` : strong[0] ? 'كل سورك قوية' : 'أضعف سورك وأقواها' },
    { page: 'week', title: 'ملخص أسبوعي', news: answered ? `${arabicDigits(answered)} ${wordFor(answered, QUESTIONS)} هذا الأسبوع` : 'نشاطك كل يوم' },
  ];
  return (
    <div data-progress-card className="bg-white dark:bg-obsidian-900 p-3 pb-1 rounded-[18px] flex flex-col border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right h-full">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100">تقدّمي</span>
        <span className="w-7 h-7 rounded-[8px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0"><Gauge className="w-3.5 h-3.5" aria-hidden="true" /></span>
      </div>
      <div className="flex-1 flex flex-col divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
        {rows.map(({ page, title, news }) => (
          <button key={page} type="button" data-progress={page} aria-haspopup="dialog" onClick={() => learningWindow.open(page)} className="flex-1 min-h-[50px] py-1.5 flex items-center gap-1 text-right cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b]">
            <span className="flex-1 min-w-0">
              <b className="block text-[13px] leading-snug text-[#1c1917] dark:text-regalGold-100">{title}</b>
              <span className="block text-[11px] leading-snug truncate text-[#78716c] dark:text-regalGold-300/75">{news}</span>
            </span>
            <ChevronLeft className="w-4 h-4 shrink-0 text-[#a8a29e]" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
};
