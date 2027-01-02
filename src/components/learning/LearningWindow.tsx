/**
 * "مستواي في الحفظ" and "ملخص أسبوعي": the two halves of one window, "تقدّمي", opened with learningWindow. The numbers are those of
 * src/lib/learning.ts. Also here: LearningKeeper, which gives every answered question of a challenge to that store.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { khatmaIdentity } from '../../hooks/useKhatma';
import { useBackLayer } from '../../lib/backLayers';
import { learningStore, resultOf } from '../../lib/learning';
import { learningWindow, useLearningPage, type LearningPage } from '../../lib/learningWindow';
import { LevelPage } from './LevelPage';
import { WeekPage } from './WeekPage';

export const CARD = 'rounded-[18px] bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';
export const SOFT = 'text-[#6b645c] dark:text-regalGold-300/80';
export const LABEL = `mx-1.5 mb-1.5 text-[13px] ${SOFT}`;
export const LINES = 'divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15';
export const MAIN_BUTTON = 'w-full min-h-12 px-4 rounded-xl text-[15px] font-bold text-white bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60';

const TITLES: Record<LearningPage, string> = { level: 'مستواي في الحفظ', week: 'ملخص أسبوعي' };

export const LearningWindow: React.FC = () => {
  const page = useLearningPage();
  return page ? <OpenWindow page={page} /> : null;
};

const OpenWindow: React.FC<{ page: LearningPage }> = ({ page }) => {
  // The list of all surahs is a page inside the first one
  const [allOpen, setAll] = useState(false);
  const all = allOpen && page === 'level';
  const scroller = useRef<HTMLDivElement>(null);
  const back = () => (all ? setAll(false) : learningWindow.close());
  useBackLayer(true, learningWindow.close);
  useBackLayer(all, () => setAll(false));
  useEffect(() => void learningStore.send(), []);
  useEffect(() => { scroller.current?.scrollTo(0, 0); }, [all, page]);
  useEffect(() => setAll(false), [page]);
  const title = all ? 'كل السور' : 'تقدّمي';
  return (
    <div className="fixed inset-0 z-50 md:flex md:items-center md:justify-center md:p-4 md:bg-black/50 md:dark:bg-black/60" dir="rtl">
      <div role="dialog" aria-modal="true" aria-label={title} data-learning={page}
        className="relative w-full h-[100dvh] md:h-[min(88dvh,820px)] md:max-w-md flex flex-col overflow-hidden bg-[#faf8f2] dark:bg-[#151518] text-[#1c1917] dark:text-regalGold-100 text-right md:rounded-[24px] md:shadow-xl">
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none bg-islamic-pattern mix-blend-multiply dark:mix-blend-normal opacity-5" />
        <header className="relative shrink-0 min-h-14 px-2 pt-[env(safe-area-inset-top,0px)] md:pt-0 flex items-center bg-[#064e3b] dark:bg-obsidian-950 text-white dark:text-regalGold-100 border-b-[0.5px] border-white/15 dark:border-regalGold-500/20">
          <button type="button" onClick={back} aria-label="رجوع" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center hover:bg-white/10 cursor-pointer"><ArrowRight className="w-[22px] h-[22px]" aria-hidden="true" /></button>
          <h2 className="flex-1 pl-11 text-center text-[17px] font-bold">{title}</h2>
        </header>
        <div ref={scroller} className="custom-scrollbar relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-4">
          {!all && (
            <div role="group" aria-label="تقدّمي" className="shrink-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#efeae0] dark:bg-obsidian-900">
              {(Object.keys(TITLES) as LearningPage[]).map((p) => (
                <button key={p} type="button" data-learning-tab={p} aria-pressed={p === page} onClick={() => learningWindow.open(p)}
                  className={`min-h-11 px-1 rounded-[9px] text-sm cursor-pointer transition-colors ${p === page ? 'font-bold bg-white dark:bg-obsidian-800 text-[#064e3b] dark:text-holyEmerald-300' : SOFT}`}>{TITLES[p]}</button>
              ))}
            </div>
          )}
          {page === 'level' ? <LevelPage all={all} onAll={() => setAll(true)} /> : <WeekPage />}
        </div>
      </div>
    </div>
  );
};

/** Whose results they are, and each question as it is answered: the challenge keeps them all in sessionMistakes. */
export const LearningKeeper: React.FC = () => {
  const app = useApp();
  const { key, playerId } = khatmaIdentity(app);
  const items: any[] = app.sessionMistakes ?? [];
  const counted = useRef(items.length);
  useEffect(() => learningStore.setPlayer(key, playerId), [key, playerId]);
  useEffect(() => {
    const from = items.length < counted.current ? 0 : counted.current;
    counted.current = items.length;
    items.slice(from).forEach((item) => learningStore.answered(resultOf(item)));
  }, [items]);
  return null;
};
