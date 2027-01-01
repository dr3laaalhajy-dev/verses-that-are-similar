import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, Gift } from 'lucide-react';
import { Lottie } from 'lottie-react';
import dollarCoinsChestAnimation from '../assets/lottie/dollar-coins-chest.json';
import { useApp } from '../contexts/AppContext';
import { calculateDecayingPoints, MAX_POINTS } from '../utils/dailyChestChallenge';
import { useBackLayer } from '../lib/backLayers';
import { GiftTicket } from './home/GiftTicket';

// Helper: Convert to Arabic-Indic digits
const toArabicIndic = (num: number | string): string => {
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num)
    .split('')
    .map((ch) => {
      const parsed = parseInt(ch, 10);
      return !isNaN(parsed) && arabicDigits[parsed] !== undefined ? arabicDigits[parsed] : ch;
    })
    .join('');
};

// Helper: Format seconds into MM:SS
const formatMinutesSeconds = (totalSeconds: number): string => {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${toArabicIndic(String(m).padStart(2, '0'))}:${toArabicIndic(String(s).padStart(2, '0'))}`;
};

export interface DailyMysteryBoxProps {
  className?: string;
}

export const DailyMysteryBox: React.FC<DailyMysteryBoxProps> = ({ className = '' }) => {
  const app = useApp();
  const dailyGift = app?.dailyGift;
  const titleId = useId();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [timeLeftStr, setTimeLeftStr] = useState<string>('');

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
      const diffMs = tomorrow.getTime() - now.getTime();
      if (diffMs <= 0) {
        setTimeLeftStr('٠٠:٠٠:٠٠');
        return;
      }
      const hrs = Math.floor(diffMs / (1000 * 60 * 60));
      const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((diffMs % (1000 * 60)) / 1000);
      setTimeLeftStr(
        `${toArabicIndic(String(hrs).padStart(2, '0'))}:${toArabicIndic(String(mins).padStart(2, '0'))}:${toArabicIndic(String(secs).padStart(2, '0'))}`
      );
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  // Body scroll lock when modal is open
  useEffect(() => {
    if (isModalOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isModalOpen]);

  const isRevealed = dailyGift?.isRevealed ?? false;
  const isCompleted = dailyGift?.isCompleted ?? false;
  const isClaimed = dailyGift?.isClaimed ?? false;
  const type = dailyGift?.type ?? 'daily_chest_challenge';
  const title = dailyGift?.title ?? 'تحدي اليوم';
  const target = dailyGift?.target ?? 5;
  const currentProgress = dailyGift?.currentProgress ?? 0;
  const attemptsCount = dailyGift?.attemptsCount ?? 1;
  const finalEarnedPoints = calculateDecayingPoints(attemptsCount);
  const rewardPoints = dailyGift?.isClaimed && dailyGift?.rewardPoints
    ? dailyGift.rewardPoints
    : finalEarnedPoints;
  const progressPercent = Math.min(100, Math.round((currentProgress / target) * 100));

  // Refs for Lottie instances
  const cardLottieRef = useRef<any>(null);
  const modalLottieRef = useRef<any>(null);
  const hasPlayedRef = useRef(false);

  const enhanceLottieInstance = (instance: any) => {
    if (!instance) return;
    if (typeof instance.goToAndStop !== 'function') {
      instance.goToAndStop = (frame: number, isFrame = true) => {
        if (instance.animationItem?.goToAndStop) {
          instance.animationItem.goToAndStop(frame, isFrame);
        } else if (typeof instance.seek === 'function') {
          instance.seek(frame);
        }
      };
    }
    if (typeof instance.getDuration !== 'function') {
      instance.getDuration = (inFrames = true) => {
        if (instance.animationItem?.getDuration) {
          return instance.animationItem.getDuration(inFrames);
        }
        return inFrames ? (instance.animationItem?.totalFrames || 88) : 88 / 30;
      };
    }
  };

  const setCardLottieRef = useCallback(
    (instance: any) => {
      if (!instance) return;
      enhanceLottieInstance(instance);
      cardLottieRef.current = instance;
      if (isClaimed) {
        setTimeout(() => {
          if (typeof instance.goToAndStop === 'function') {
            const duration = typeof instance.getDuration === 'function' ? instance.getDuration(true) : 88;
            instance.goToAndStop(duration, true);
          }
        }, 0);
      }
    },
    [isClaimed]
  );

  const setModalLottieRef = useCallback(
    (instance: any) => {
      if (!instance) return;
      enhanceLottieInstance(instance);
      modalLottieRef.current = instance;
      if (isClaimed && !hasPlayedRef.current) {
        setTimeout(() => {
          if (typeof instance.goToAndStop === 'function') {
            const duration = typeof instance.getDuration === 'function' ? instance.getDuration(true) : 88;
            instance.goToAndStop(duration, true);
          }
        }, 0);
      }
    },
    [isClaimed]
  );

  useEffect(() => {
    if (isClaimed && !hasPlayedRef.current) {
      const applyStop = (ref: any) => {
        if (!ref) return;
        if (typeof ref.goToAndStop === 'function') {
          const duration = typeof ref.getDuration === 'function' ? ref.getDuration(true) : 88;
          ref.goToAndStop(duration, true);
        } else if (ref.animationItem?.goToAndStop) {
          ref.animationItem.goToAndStop(88, true);
        } else if (typeof ref.seek === 'function') {
          ref.seek(88);
        }
      };
      applyStop(cardLottieRef.current);
      applyStop(modalLottieRef.current);
    }
  }, [isClaimed]);

  const handleCloseModal = useCallback(() => {
    setIsModalOpen(false);
    if (app?.refreshUserProfile) {
      app.refreshUserProfile();
    }
  }, [app]);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCloseModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, handleCloseModal]);
  useBackLayer(isModalOpen, handleCloseModal);

  const prevModalOpenRef = useRef(isModalOpen);
  useEffect(() => {
    if (prevModalOpenRef.current && !isModalOpen) {
      if (app?.refreshUserProfile) {
        app.refreshUserProfile();
      }
    }
    prevModalOpenRef.current = isModalOpen;
  }, [isModalOpen, app]);

  const handleClaimReward = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    hasPlayedRef.current = true;
    if (modalLottieRef.current) {
      if (typeof modalLottieRef.current.play === 'function') {
        modalLottieRef.current.play();
      } else if (modalLottieRef.current.animationItem?.play) {
        modalLottieRef.current.animationItem.play();
      }
    }
    if (cardLottieRef.current) {
      if (typeof cardLottieRef.current.play === 'function') {
        cardLottieRef.current.play();
      } else if (cardLottieRef.current.animationItem?.play) {
        cardLottieRef.current.animationItem.play();
      }
    }
    if (app?.claimDailyGiftReward) {
      await app.claimDailyGiftReward();
    }
    if (app?.refreshUserProfile) {
      await app.refreshUserProfile();
    }
  };

  const handleGoToChallenge = () => {
    handleCloseModal();
    if (type === 'daily_chest_challenge' || !type || type === 'room_challenge') {
      if (app?.setView) app.setView('daily_chest_challenge');
    } else if (type === 'reading_time') {
      if (app?.setView) app.setView('mushaf');
    } else {
      if (app?.setView) app.setView('daily_chest_challenge');
    }
  };

  const handleRevealAndStart = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    app?.revealDailyGift?.();
  };

  return (
    <>
      {/* ======================================================== */}
      {/* 1. MINIMAL CARD IN MAIN DASHBOARD (البطاقة المبسطة)       */}
      {/* ======================================================== */}
      <button
        type="button"
        onClick={() => setIsModalOpen(true)}
        className={`w-full bg-white dark:bg-[#181D21] p-2.5 sm:p-3 rounded-[18px] flex flex-col justify-between border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 hover:border-[#d6cbb0] dark:hover:border-zinc-700 transition-colors text-center relative overflow-hidden group select-none cursor-pointer h-full ${className}`}
        title="انقر لفتح نافذة الهدية اليومية"
      >
        <div className="flex items-center justify-between w-full gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-6 h-6 rounded-[8px] flex items-center justify-center shrink-0"
              style={{ background: '#fef3c7', color: '#b45309' }}
            >
              <Gift className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-[11px] sm:text-xs font-bold text-[#1c1917] dark:text-zinc-100 truncate">
              الهدية اليومية
            </span>
          </div>
          <span
            className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
              isClaimed
                ? 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[#fef3c7] text-[#92400e] dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {isClaimed ? 'تم الاستلام' : isCompleted ? 'جاهز للاستلام' : 'تحدي اليوم'}
          </span>
        </div>

        <div className="my-auto py-1 flex items-center justify-center">
          <div className="w-13 h-13 sm:w-14 sm:h-14 flex items-center justify-center shrink-0 mx-auto pointer-events-none">
            <Lottie
              lottieRef={setCardLottieRef}
              src={dollarCoinsChestAnimation}
              loop={false}
              autoplay={false}
              className="w-full h-full object-contain"
            />
          </div>
        </div>

        <div className="w-full py-1.5 px-2.5 rounded-xl bg-[#faf8f2] group-hover:bg-[#f5f1e6] dark:bg-zinc-900 dark:group-hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#1c1917] dark:text-zinc-100 font-bold text-[10px] sm:text-[11px] flex items-center justify-center gap-1 transition-colors mt-auto">
          <span>
            {isClaimed
              ? 'تفاصيل المكافأة'
              : isCompleted
              ? 'استلم هديتك الآن'
              : !isRevealed
              ? 'كشف التحدي'
              : (dailyGift?.actionButtonText || 'متابعة التحدي')}
          </span>
          <ChevronLeft className="w-3 h-3 text-[#78716c] dark:text-zinc-400" aria-hidden="true" />
        </div>
      </button>

      {/* ======================================================== */}
      {/* 2. GIFT WINDOW (شكل القسيمة: home/GiftTicket.tsx)        */}
      {/* ======================================================== */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isModalOpen && (
            <div
              dir="rtl"
              data-daily-gift-modal
              className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              onClick={handleCloseModal}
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
                className="relative w-full max-w-[360px] my-auto"
              >
                <GiftTicket
                  stage={isClaimed ? 'claimed' : isCompleted ? 'ready' : isRevealed ? 'doing' : 'unopened'}
                  titleId={titleId}
                  chest={(
                    <Lottie
                      lottieRef={setModalLottieRef}
                      src={dollarCoinsChestAnimation}
                      loop={false}
                      autoplay={false}
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  )}
                  challenge={title}
                  category={dailyGift?.categoryTitle}
                  attempt={attemptsCount}
                  points={rewardPoints}
                  maxPoints={MAX_POINTS}
                  progressText={type === 'reading_time'
                    ? `${formatMinutesSeconds(currentProgress)} من ${formatMinutesSeconds(target)}`
                    : `${toArabicIndic(currentProgress)} من ${toArabicIndic(target)}`}
                  progressPercent={progressPercent}
                  timeLeft={timeLeftStr || '٠٠:٠٠:٠٠'}
                  playLabel={dailyGift?.actionButtonText || (type === 'reading_time' ? 'متابعة القراءة في المصحف' : 'ابدأ التحدي اليومي')}
                  onReveal={handleRevealAndStart}
                  onPlay={handleGoToChallenge}
                  onClaim={handleClaimReward}
                  onClose={handleCloseModal}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

export default DailyMysteryBox;
