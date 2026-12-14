import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Flame, X, Clock, AlertTriangle, ShieldCheck, Zap, ArrowLeft, Sparkles } from 'lucide-react';
import { StreakInfo, STREAK_DEADLINE_TEXT } from '../utils/streakManager';
import { GuideButton } from './guide/GuideModal';

interface StreakModalProps {
  isOpen: boolean;
  onClose: () => void;
  streakInfo: StreakInfo;
  onStartChallenge: () => void;
}

export const StreakModal: React.FC<StreakModalProps> = ({
  isOpen,
  onClose,
  streakInfo,
  onStartChallenge,
}) => {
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

  const { streak, status, isGracePeriod, timeLeftFormatted } = streakInfo;

  const headerIconStyle =
    status === 'active'
      ? { background: '#ffedd5', color: '#9a3412' }
      : status === 'warning'
        ? { background: '#fef3c7', color: '#92400e' }
        : { background: '#f5f5f4', color: '#57534e' };

  const streakUnit =
    streak === 1 ? 'يوم' : streak === 2 ? 'يومان' : streak > 10 ? 'يوماً' : 'أيام';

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
                className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0"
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
                      : 'ابدأ سلسلتك اليومية'}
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

          {/* Scrollable Grouped Body */}
          <div className="p-4 space-y-3 overflow-y-auto overscroll-contain flex-1">
            {/* Hero Summary Card */}
            <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 text-center">
              <div className="relative mx-auto mb-3 w-20 h-20 flex items-center justify-center">
                {status === 'active' ? (
                  <>
                    <div className="absolute inset-0 bg-orange-400/20 dark:bg-orange-500/15 rounded-full blur-lg animate-pulse" />
                    <motion.div
                      animate={{ scale: [1, 1.05, 1] }}
                      transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                      className="relative z-10 w-16 h-16 rounded-2xl bg-[#ffedd5] dark:bg-orange-950/60 border border-[#fed7aa] dark:border-orange-700/50 text-[#ea580c] dark:text-orange-400 flex items-center justify-center"
                    >
                      <Flame className="w-9 h-9 fill-current" aria-hidden="true" />
                    </motion.div>
                  </>
                ) : status === 'warning' ? (
                  <>
                    <div className="absolute inset-0 bg-amber-400/20 dark:bg-amber-500/15 rounded-full blur-lg animate-pulse" />
                    <motion.div
                      animate={{ scale: [1, 1.04, 1] }}
                      transition={{ duration: 1.6, repeat: Infinity }}
                      className="relative z-10 w-16 h-16 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/60 border border-[#fde68a] dark:border-amber-700/50 text-[#b45309] dark:text-amber-300 flex items-center justify-center"
                    >
                      <Flame className="w-9 h-9 fill-amber-500/25" aria-hidden="true" />
                      <span className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#d97706] text-white flex items-center justify-center border-2 border-white dark:border-[#181D21]">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                      </span>
                    </motion.div>
                  </>
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-dashed border-[#d6d3d1] dark:border-zinc-700 text-[#a8a29e] dark:text-zinc-500 flex items-center justify-center">
                    <Flame className="w-8 h-8 stroke-[1.5]" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="flex items-baseline justify-center gap-2 mb-2">
                <span className="text-4xl font-bold text-[#1c1917] dark:text-zinc-100 tabular-nums">
                  {streak}
                </span>
                <span className="text-base font-bold text-[#57534e] dark:text-zinc-300">
                  {streakUnit} متتالية
                </span>
              </div>

              {status === 'active' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#ffedd5] dark:bg-orange-950/50 text-[#9a3412] dark:text-orange-300 border-[0.5px] border-[#fed7aa] dark:border-orange-800/40 text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>الشعلة مشتعلة ومتقدة بنجاح</span>
                </span>
              )}

              {status === 'warning' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#fef3c7] dark:bg-amber-950/50 text-[#92400e] dark:text-amber-300 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 text-xs font-bold">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>لم تُكمل تحدي اليوم بعد • الشعلة في خطر</span>
                </span>
              )}

              {status === 'zero' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#f5f5f4] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 text-xs font-bold">
                  <span>سلسلة غير نشطة • ابدأ الآن</span>
                </span>
              )}

              {status === 'active' && timeLeftFormatted && (
                <div className="mt-3 p-2.5 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 flex items-center justify-between gap-3 text-right">
                  <span className="text-[11px] font-medium text-[#57534e] dark:text-zinc-400 leading-relaxed">
                    أنجزت تحدي اليوم • تبقى الشعلة حتى منتصف ليل الغد (UTC) خلال:
                  </span>
                  <span className="text-sm font-bold text-[#9a3412] dark:text-orange-300 tabular-nums shrink-0" dir="ltr">
                    {timeLeftFormatted}
                  </span>
                </div>
              )}

              {status === 'warning' && timeLeftFormatted && (
                <div className="mt-3 p-2.5 rounded-xl bg-[#fef3c7]/60 dark:bg-amber-950/30 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 flex items-center justify-between gap-3 text-right">
                  <span className="text-[11px] font-bold text-[#92400e] dark:text-amber-200 flex items-center gap-1.5 leading-relaxed">
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>الوقت المتبقي حتى منتصف الليل بالتوقيت العالمي (UTC):</span>
                  </span>
                  <span className="text-sm font-bold text-[#92400e] dark:text-amber-200 tabular-nums shrink-0" dir="ltr">
                    {timeLeftFormatted}
                  </span>
                </div>
              )}
            </div>

            {/* Grouped Rules Card (Settings List Language) */}
            <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800 overflow-hidden">
              <div className="flex items-start gap-3 px-3.5 py-3">
                <span
                  className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 mt-0.5"
                  style={{ background: '#d1fae5', color: '#065f46' }}
                >
                  <ShieldCheck className="w-[18px] h-[18px]" aria-hidden="true" />
                </span>
                <p className="text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                  <strong className="text-[#1c1917] dark:text-zinc-100">نظام الاستمرار اليومي:</strong>{' '}
                  كل يوم تُكمل فيه <strong className="text-[#1c1917] dark:text-zinc-100">التحدي اليومي</strong> تزيد سلسلتك يوماً واحداً (مرة واحدة في اليوم).
                </p>
              </div>

              <div className="flex items-start gap-3 px-3.5 py-3">
                <span
                  className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 mt-0.5"
                  style={{ background: '#fef3c7', color: '#92400e' }}
                >
                  <Clock className="w-[18px] h-[18px]" aria-hidden="true" />
                </span>
                <p className="text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                  <strong className="text-[#1c1917] dark:text-zinc-100">لا تفوّت يوماً:</strong>{' '}
                  {STREAK_DEADLINE_TEXT}. إذا مرّ يوم كامل بلا تحدٍّ تنكسر السلسلة وتبدأ من جديد. اليوم يُحسب بالتوقيت العالمي (UTC) للجميع.
                </p>
              </div>

              <div className="px-3.5 py-2.5 flex justify-center bg-[#faf8f2]/60 dark:bg-zinc-900/40">
                <GuideButton topicId="daily" text="اعرف المزيد" />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartChallenge();
                }}
                className="w-full py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white font-bold text-xs sm:text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4 text-[#fde68a]" aria-hidden="true" />
                <span>
                  {isGracePeriod
                    ? 'أكمل تحدي اليوم الآن وحافظ على سلسلتك'
                    : 'الانتقال إلى التحدي اليومي'}
                </span>
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-[#181D21] hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-[#57534e] dark:text-zinc-300 font-bold text-xs transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
