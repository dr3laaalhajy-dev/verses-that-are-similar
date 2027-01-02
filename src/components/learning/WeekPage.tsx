/** "ملخص أسبوعي": the three numbers of the week, its days as columns, the best day, and a picture to share. */
import React, { useState } from 'react';
import { BookOpen, CircleCheck, Share2 } from 'lucide-react';
import { toast } from '../../contexts/AppContext';
import { StreakFlame } from '../StreakFlame';
import { shareOrDownload } from '../../lib/ayahCard';
import { arabicDigits, DAYS, PAGES, QUESTIONS, useLearning, weekSummary, wordFor, type WeekSummary } from '../../lib/learning';
import { weekCardFile } from '../../lib/weekCard';
import { getTodayStreakDay, readLocalStreak } from '../../utils/streakManager';
import { CARD, LABEL, MAIN_BUTTON, SOFT } from './LearningWindow';

const HEIGHT = 180;

/** This week, or the one before. */
export function useWeek(weeksAgo: 0 | 1): WeekSummary {
  const learning = useLearning();
  const { streak, lastStreakDay } = readLocalStreak();
  return weekSummary(learning, getTodayStreakDay(), weeksAgo, streak, lastStreakDay || '');
}

export const WeekPage: React.FC = () => {
  const [weeksAgo, setWeeksAgo] = useState<0 | 1>(0);
  const [busy, setBusy] = useState(false);
  const week = useWeek(weeksAgo);
  const most = Math.max(1, ...week.days.map((d) => d.answered));
  const best = week.best === null ? null : week.days[week.best];
  const tiles = [
    { icon: <CircleCheck className="w-[18px] h-[18px]" aria-hidden="true" />, look: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400', n: week.answered, label: `${wordFor(week.answered, QUESTIONS)} أجبتها` },
    { icon: <BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />, look: 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-500/15 dark:text-sky-300', n: week.pages, label: `${wordFor(week.pages, PAGES)} قرأتها` },
    { icon: <StreakFlame className="w-[18px] h-[18px]" aria-hidden="true" />, look: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-400', n: week.streakDays, label: `${wordFor(week.streakDays, DAYS)} في السلسلة` },
  ];
  const share = async () => {
    setBusy(true);
    try { await shareOrDownload(await weekCardFile(week)); } catch { toast.error('تعذّر تجهيز الصورة، حاول مرة أخرى'); } finally { setBusy(false); }
  };

  return (
    <>
      <section>
        <div className={`${LABEL} flex items-center justify-between`}>
          <h3>{weeksAgo ? 'الأسبوع الماضي' : 'هذا الأسبوع'}، من السبت إلى الجمعة</h3>
          <button type="button" data-week-other onClick={() => setWeeksAgo(weeksAgo ? 0 : 1)} className="min-h-11 -my-3 px-1 font-bold text-[#065f46] dark:text-holyEmerald-300 cursor-pointer">{weeksAgo ? 'هذا الأسبوع' : 'الأسبوع الماضي'}</button>
        </div>
        <div className={`${CARD} py-4 grid grid-cols-3 divide-x-[0.5px] divide-x-reverse divide-[#efeae0] dark:divide-regalGold-500/15 text-center`}>
          {tiles.map((t) => (
            <div key={t.look} className="px-1 flex flex-col items-center gap-1">
              <span className={`w-9 h-9 rounded-[11px] flex items-center justify-center ${t.look}`}>{t.icon}</span>
              <b className="text-2xl leading-snug tabular-nums">{arabicDigits(t.n)}</b>
              <span className={`text-[12.5px] ${SOFT}`}>{t.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={`${CARD} px-3 py-4`}>
        <h3 className="px-1 text-[15px] font-bold">الأسئلة التي أجبتها كل يوم</h3>
        <ol className="mt-2 flex text-center">
          {week.days.map((d, i) => (
            <li key={d.day} data-week-day={d.answered} className="flex-1 min-w-0">
              <div className="flex flex-col items-center justify-end" style={{ height: HEIGHT + 24 }}>
                <b className="text-sm tabular-nums">{arabicDigits(d.answered)}</b>
                <span aria-hidden="true" style={{ height: d.answered ? Math.max(5, Math.round((d.answered / most) * HEIGHT)) : 2 }}
                  className={`w-[22px] rounded-t ${!d.answered ? 'bg-[#e7e0cc] dark:bg-obsidian-800' : i === week.best ? 'bg-[#065f46] dark:bg-holyEmerald-400' : 'bg-[#8fb8a6] dark:bg-[#2f7d62]'}`} />
              </div>
              <span className={`block pt-1.5 border-t border-[#e7e0cc] dark:border-regalGold-500/20 text-[11px] ${SOFT}`}>{d.name}</span>
            </li>
          ))}
        </ol>
      </section>

      {best ? (
        <div data-week-best className="rounded-[18px] px-4 py-3.5 border-[0.5px] border-[#bfe0cf] dark:border-[#235b45] bg-[linear-gradient(100deg,#fff_25%,#d5eee1)] dark:bg-[linear-gradient(100deg,#181D21_25%,#14402f)]">
          <b className="text-[15px]">أفضل يوم: {best.name}</b>
          <p className={`text-[13px] leading-relaxed ${SOFT}`}>{arabicDigits(best.answered)} {wordFor(best.answered, QUESTIONS)}، منها {arabicDigits(best.right)} صحيحة</p>
        </div>
      ) : (
        <p className={`${CARD} px-4 py-3.5 text-[15px] leading-relaxed`}>{weeksAgo ? 'لا توجد إجابات محفوظة لهذا الأسبوع.' : 'لم تجب عن أسئلة هذا الأسبوع بعد. سيظهر نشاطك هنا مع أول سؤال.'}</p>
      )}

      <button type="button" data-week-share disabled={busy || week.answered + week.pages === 0} onClick={() => void share()} className={`${MAIN_BUTTON} mt-auto shrink-0`}>
        <Share2 className="w-[18px] h-[18px]" aria-hidden="true" />{busy ? 'نجهّز الصورة…' : 'مشاركة'}
      </button>
    </>
  );
};
