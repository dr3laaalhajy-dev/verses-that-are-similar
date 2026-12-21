import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Flame, RotateCcw, X } from 'lucide-react';
import { StreakInfo, timeToNextStreakDay } from '../utils/streakManager';
import { STREAK_RESTORE_COST, restoreDaysLeft } from '../utils/streakDay';
import { streakLabel } from '../lib/streakWeek';
import { StreakRing, StreakWeek } from './StreakWeek';
import { GuideButton } from './guide/GuideModal';

interface StreakModalProps {
  isOpen: boolean;
  onClose: () => void;
  streakInfo: StreakInfo;
  onStartChallenge: () => void;
  totalPoints: number;
  /** Buys the missed day back; shows its own messages. */
  onRestore: () => Promise<void>;
}

const PRIMARY =
  'w-full py-3 px-4 rounded-2xl bg-[#064e3b] hover:bg-[#065f46] text-white font-medium text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const SECONDARY =
  'w-full py-3 px-4 rounded-2xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-zinc-300 font-medium text-sm transition-colors active:scale-[0.99] cursor-pointer';

export const StreakModal: React.FC<StreakModalProps> = ({
  isOpen,
  onClose,
  streakInfo,
  onStartChallenge,
  totalPoints,
  onRestore,
}) => {
  const [restoring, setRestoring] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const { streak, status, lostStreak, lastPlayedDate } = streakInfo;

  const headerIconStyle =
    status === 'active'
      ? { background: '#ffedd5', color: '#9a3412' }
      : status === 'warning'
        ? { background: '#fef3c7', color: '#92400e' }
        : { background: '#f5f5f4', color: '#57534e' };

  const daysLeft = restoreDaysLeft(lastPlayedDate);
  const missingPoints = Math.max(0, STREAK_RESTORE_COST - totalPoints);
  const handleRestore = async () => {
    setRestoring(true);
    await onRestore();
    setRestoring(false);
  };

  return createPortal(
    <AnimatePresence>
      <div
        dir="rtl"
        data-streak-modal
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          initial={{ scale: 0.94, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.94, opacity: 0, y: 12 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-md my-auto max-h-[90dvh] bg-[#faf8f2] dark:bg-[#151518] rounded-3xl shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 flex flex-col overflow-hidden text-right"
        >
          {/* Flat Settings-style Header Bar */}
          <div className="bg-white dark:bg-[#181D21] border-b-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0 dark:!bg-obsidian-800"
                style={headerIconStyle}
              >
                <Flame className="w-[18px] h-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-zinc-100 truncate"
                >
                  شعلة الاستمرار اليومي
                </h2>
                <p className="text-xs text-[#78716c] dark:text-zinc-400 truncate">
                  {status === 'active'
                    ? 'سلسلتك مشتعلة اليوم'
                    : status === 'warning'
                      ? 'بانتظار إكمال تحدي اليوم'
                      : lostStreak > 0 ? 'انكسرت سلسلتك، ويمكنك استعادتها' : 'ابدأ سلسلتك اليومية'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-full bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-zinc-800 dark:hover:bg-zinc-700 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-3 [@media(max-height:700px)]:py-3 [@media(max-height:700px)]:space-y-2 overflow-y-auto overscroll-contain flex-1">
            <StreakRing small label={status === 'active' ? 'التحدي القادم بعد' : 'باقي لتحدي اليوم'} timeLeft={timeToNextStreakDay()} streak={streak} />
            <StreakWeek streak={lostStreak || streak} lastDay={lastPlayedDate} />

            {lostStreak > 0 && (
              <div data-streak-restore className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-4 py-3 text-center">
                <p className="text-sm font-bold text-[#1c1917] dark:text-zinc-100">{daysLeft > 1 ? 'فاتك تحدي الأمس' : 'فاتك يومان'} وضاعت {streakLabel(lostStreak)}</p>
                <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1 mb-3">{daysLeft > 1 ? 'استعدها اليوم أو غداً' : 'اليوم آخر فرصة'}، قبل أن تحل التحدي اليومي</p>
                <button
                  type="button"
                  disabled={restoring || missingPoints > 0}
                  onClick={handleRestore}
                  className={PRIMARY}
                >
                  <RotateCcw className={`w-4 h-4 ${restoring ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>استعادة السلسلة مقابل {STREAK_RESTORE_COST} نقطة</span>
                </button>
                <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-2">
                  {missingPoints > 0 ? `رصيدك ${totalPoints} نقطة، ينقصك ${missingPoints}` : `رصيدك ${totalPoints} نقطة`}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                if (status !== 'active') onStartChallenge();
              }}
              className={lostStreak > 0 ? SECONDARY : PRIMARY}
            >
              {status === 'active' ? 'حسناً' : status === 'warning' ? 'أكمل تحدي اليوم وحافظ على سلسلتك' : lostStreak > 0 ? 'ابدأ سلسلة جديدة' : 'الانتقال إلى التحدي اليومي'}
            </button>
            <div className="flex justify-center">
              <GuideButton topicId="daily" text="اعرف المزيد" />
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
