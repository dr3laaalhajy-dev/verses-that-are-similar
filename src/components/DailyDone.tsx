import React from 'react';
import { StreakRing, StreakWeek } from './StreakWeek';
import { SOLO_MUTED, SOLO_PRIMARY_BUTTON } from './challenge/soloUi';

/** The daily challenge is done: a ring that fills until the next one, and the days of this week. */
export function DailyDone({ timeLeft, streak, lastDay, onContinue }: {
  timeLeft: string;
  streak: number;
  /** The last day that counted in the streak, '' when unknown. */
  lastDay: string;
  onContinue: () => void;
}) {
  return (
    <div className="text-center">
      <StreakRing label="التحدي القادم بعد" timeLeft={timeLeft} streak={streak} />
      <h2 className="text-2xl font-bold mt-4 text-[#064e3b] dark:text-regalGold-100">أتممت تحديك اليومي</h2>
      <p className={`text-sm mt-1 mb-5 ${SOLO_MUTED}`}>بارك الله فيك وزادك علماً</p>
      <StreakWeek streak={streak} lastDay={lastDay} />
      <button type="button" onClick={onContinue} className={`${SOLO_PRIMARY_BUTTON} mt-4`}>استمر بالتحديات الحرة</button>
    </div>
  );
}
