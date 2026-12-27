import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Coins, Trophy, CheckCircle2, ChevronLeft, Gift, X, Clock
} from 'lucide-react';
import { Lottie } from 'lottie-react';
import dollarCoinsChestAnimation from '../assets/lottie/dollar-coins-chest.json';
import { useApp } from '../contexts/AppContext';
import { calculateDecayingPoints } from '../utils/dailyChestChallenge';
import { useBackLayer } from '../lib/backLayers';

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

  const statusLabel = isClaimed
    ? 'تم الاستلام'
    : isCompleted
      ? 'جاهز للاستلام'
      : isRevealed
        ? 'جاري التنفيذ'
        : 'مكافأة اليوم';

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
      {/* 2. GIFT MODAL (مطابق لتصميم الإعدادات)                   */}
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
                className="relative w-full max-w-md my-auto max-h-[90dvh] bg-[#faf8f2] dark:bg-[#151518] rounded-3xl shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 flex flex-col overflow-hidden text-right"
              >
                {/* Flat Settings-style Header Bar */}
                <div className="bg-white dark:bg-[#181D21] border-b-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0"
                      style={{ background: '#fef3c7', color: '#b45309' }}
                    >
                      <Gift className="w-[18px] h-[18px]" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3
                          id={titleId}
                          className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-zinc-100 truncate"
                        >
                          صندوق الهدية اليومية
                        </h3>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-lg font-bold shrink-0 ${
                            isClaimed
                              ? 'bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300'
                              : 'bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <p className="text-xs text-[#78716c] dark:text-zinc-400 truncate">
                        تحدٍّ يومي ومكافأة نقاط إضافية
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCloseModal}
                    aria-label="إغلاق"
                    className="w-8 h-8 rounded-full bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-zinc-800 dark:hover:bg-zinc-700 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Body */}
                <div className="p-4 space-y-3 overflow-y-auto overscroll-contain flex-1">
                  {/* Chest Showcase Card */}
                  <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 text-center space-y-2.5">
                    <div className="w-24 h-24 mx-auto rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#efeae0] dark:border-zinc-800 flex items-center justify-center p-2">
                      <Lottie
                        lottieRef={setModalLottieRef}
                        src={dollarCoinsChestAnimation}
                        loop={false}
                        autoplay={false}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    </div>

                    {!isRevealed ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-950/50 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 px-2.5 py-1 rounded-xl">
                          <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>مكافأة يومية مفاجئة</span>
                        </span>
                        <div>
                          <h4 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                            صندوق اليوم: اضغط لكشف التحدي
                          </h4>
                          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1 leading-relaxed">
                            أكمل التحدي اليومي واكسب نقاطاً إضافية في رصيدك
                          </p>
                        </div>
                      </>
                    ) : isClaimed ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#065f46] dark:text-emerald-300 bg-[#d1fae5] dark:bg-emerald-950/60 border-[0.5px] border-[#a7f3d0] dark:border-emerald-800/40 px-2.5 py-1 rounded-xl">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>+{toArabicIndic(rewardPoints)} نقطة مكتسبة</span>
                        </span>
                        <div>
                          <h4 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                            تم إنجاز تحدي اليوم بنجاح
                          </h4>
                          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1">
                            بارك الله فيك وتقبل طاعتك
                          </p>
                        </div>
                      </>
                    ) : isCompleted ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-950/60 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 px-2.5 py-1 rounded-xl">
                          <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اكتمل التحدي! ما شاء الله</span>
                        </span>
                        <div>
                          <h4 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                            أنجزت مهمة اليوم بنجاح!
                          </h4>
                          <p className="text-xs text-[#78716c] dark:text-zinc-400 mt-1">
                            انقر بالأسفل لفتح الصندوق واستلام مكافأتك
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#92400e] dark:text-amber-300 bg-[#fef3c7] dark:bg-amber-950/50 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 px-2.5 py-1 rounded-xl">
                          <Coins className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            المكافأة: +{toArabicIndic(finalEarnedPoints)} نقطة
                            {attemptsCount > 1 ? ` (المحاولة ${toArabicIndic(attemptsCount)})` : ''}
                          </span>
                        </span>
                        <h4 className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-zinc-100">
                          {title}
                        </h4>
                      </>
                    )}
                  </div>

                  {/* Secondary Details Card (Countdown or Progress) */}
                  {isRevealed && isClaimed && (
                    <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-3.5 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0"
                          style={{ background: '#f5f5f4', color: '#57534e' }}
                        >
                          <Clock className="w-[18px] h-[18px]" aria-hidden="true" />
                        </span>
                        <span className="text-xs font-medium text-[#57534e] dark:text-zinc-400 truncate">
                          الصندوق القادم متاح خلال:
                        </span>
                      </div>
                      <span className="font-mono font-bold text-sm text-[#1c1917] dark:text-zinc-100 tabular-nums shrink-0" dir="ltr">
                        {timeLeftStr || '٠٠:٠٠:٠٠'}
                      </span>
                    </div>
                  )}

                  {isRevealed && !isClaimed && !isCompleted && (
                    <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-[#78716c] dark:text-zinc-400">التقدم:</span>
                        <span className="font-mono text-[#065f46] dark:text-emerald-400">
                          {type === 'reading_time'
                            ? `${formatMinutesSeconds(currentProgress)} / ${formatMinutesSeconds(target)}`
                            : `${toArabicIndic(currentProgress)} / ${toArabicIndic(target)}`}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#efeae0] dark:border-zinc-800 overflow-hidden">
                        <motion.div
                          className="h-full rounded-full bg-[#064e3b] dark:bg-emerald-600"
                          initial={{ width: 0 }}
                          animate={{ width: `${progressPercent}%` }}
                          transition={{ duration: 0.4 }}
                        />
                      </div>
                      <div className="text-left">
                        <span className="text-[11px] font-mono font-bold text-[#78716c] dark:text-zinc-400">
                          {toArabicIndic(progressPercent)}٪
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="space-y-2 pt-0.5">
                    {!isRevealed ? (
                      <button
                        type="button"
                        onClick={handleRevealAndStart}
                        className="w-full py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-bold text-xs sm:text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Gift className="w-4 h-4 text-[#fde68a]" aria-hidden="true" />
                        <span>افتح واكشف التحدي</span>
                      </button>
                    ) : isClaimed ? (
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-[#181D21] hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-[#1c1917] dark:text-zinc-200 font-bold text-xs transition-colors cursor-pointer"
                      >
                        إغلاق
                      </button>
                    ) : isCompleted ? (
                      <button
                        type="button"
                        onClick={handleClaimReward}
                        className="w-full py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-bold text-xs sm:text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Trophy className="w-4 h-4 text-[#fde68a]" aria-hidden="true" />
                        <span>الحصول على الجائزة (+{toArabicIndic(finalEarnedPoints)} نقطة)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGoToChallenge}
                        className="w-full py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99] cursor-pointer"
                      >
                        <span>
                          {dailyGift?.actionButtonText || (type === 'reading_time' ? 'متابعة القراءة في المصحف' : 'ابدأ التحدي اليومي')}
                        </span>
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}

                    {!isClaimed && (
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-[#181D21] hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-[#57534e] dark:text-zinc-300 font-bold text-xs transition-colors cursor-pointer"
                      >
                        إغلاق
                      </button>
                    )}
                  </div>
                </div>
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
