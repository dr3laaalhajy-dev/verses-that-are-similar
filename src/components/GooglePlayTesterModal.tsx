import React, { useState, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ExternalLink,
  Mail,
  Send,
  Loader2,
  CheckCircle2,
  Clock,
  AlertCircle,
  Share2,
  Check,
  RefreshCw,
  AlertTriangle,
  Copy,
  ChevronLeft,
  Info,
} from 'lucide-react';
import { useBackLayer } from '../lib/backLayers';

// Official-style multi-color Google Play triangle SVG icon
export const GooglePlayLogo: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M3.609 1.814L13.793 12 3.61 22.186A2.372 2.372 0 0 1 3 20.508V3.492c0-.648.219-1.246.609-1.678z"
      fill="#00D3FF"
    />
    <path
      d="M17.332 8.461l-3.539 3.539 3.539 3.539 4.103-2.345a1.808 1.808 0 0 0 0-3.149l-4.103-2.584z"
      fill="#FFCE00"
    />
    <path
      d="M3.609 1.814C3.992 1.39 4.57 1.134 5.223 1.503l12.109 6.958-3.539 3.539L3.609 1.814z"
      fill="#00F076"
    />
    <path
      d="M13.793 12l3.539 3.539-12.109 6.958c-.653.369-1.231.113-1.614-.311L13.793 12z"
      fill="#FF3A44"
    />
  </svg>
);

// Settings-styled Google Play Button for page bottoms / footers
interface GooglePlayButtonProps {
  status: 'idle' | 'loading' | 'pending' | 'approved' | 'rejected' | 'error';
  onClick: () => void;
  className?: string;
}

export const GooglePlayButton: React.FC<GooglePlayButtonProps> = ({
  status,
  onClick,
  className = ''
}) => {
  const isApproved = status === 'approved';
  const isPending = status === 'pending';

  return (
    <button
      type="button"
      onClick={onClick}
      data-google-play-button
      className={`group w-full max-w-md flex items-center gap-3 px-4 py-3 rounded-[18px] bg-white dark:bg-[#181D21] hover:bg-[#faf8f2] dark:hover:bg-zinc-800/70 border-[0.5px] transition-colors cursor-pointer text-right active:scale-[0.99] ${
        isApproved
          ? 'border-[#86efac] dark:border-emerald-700/60'
          : isPending
            ? 'border-[#fde68a] dark:border-amber-700/60'
            : 'border-[#e7e0cc] dark:border-zinc-800'
      } ${className}`}
    >
      <div className="relative shrink-0 flex items-center justify-center w-10 h-10 rounded-[12px] bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700">
        <GooglePlayLogo className="w-5 h-5" />
      </div>

      <div className="flex flex-col flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`text-[11px] font-bold ${
              isApproved
                ? 'text-[#065f46] dark:text-emerald-400'
                : isPending
                  ? 'text-[#92400e] dark:text-amber-300'
                  : 'text-[#78716c] dark:text-zinc-400'
            }`}
          >
            {isApproved
              ? 'تم القبول بنجاح'
              : isPending
                ? 'طلبك قيد المراجعة'
                : 'احصل عليه من'}
          </span>
          {isPending && (
            <span className="text-[10px] font-bold bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 px-1.5 py-0.5 rounded-md">
              تحديث تلقائي
            </span>
          )}
        </div>
        <span className="text-sm sm:text-[15px] font-bold text-[#1c1917] dark:text-zinc-100 leading-tight truncate mt-0.5">
          {isApproved ? 'تثبيت من Google Play' : isPending ? 'متابعة حالة الطلب' : 'Google Play'}
        </span>
      </div>

      <div className="shrink-0 flex items-center gap-1.5">
        {isApproved ? (
          <span className="w-7 h-7 rounded-full bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-300 flex items-center justify-center">
            <Check className="w-4 h-4" aria-hidden="true" />
          </span>
        ) : isPending ? (
          <span className="w-7 h-7 rounded-full bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 flex items-center justify-center">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          </span>
        ) : (
          <>
            <span className="text-[11px] font-bold bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg whitespace-nowrap">
              تجريبي
            </span>
            <ChevronLeft className="w-4 h-4 text-[#a8a29e]" aria-hidden="true" />
          </>
        )}
      </div>
    </button>
  );
};

// Modal Component
interface GooglePlayTesterModalProps {
  isOpen: boolean;
  onClose: () => void;
  testerEmail: string;
  setTesterEmail: (email: string) => void;
  testerStatus: 'idle' | 'loading' | 'pending' | 'approved' | 'rejected' | 'error';
  testerMessage: string;
  internalTestLink: string;
  onRegister: (e: React.FormEvent) => Promise<void>;
  onReset: () => void;
  onOpenDirectApk?: () => void;
  onShareApp: () => void;
  shareCopied: boolean;
  isCheckingSavedStatus?: boolean;
}

export const GooglePlayTesterModal: React.FC<GooglePlayTesterModalProps> = ({
  isOpen,
  onClose,
  testerEmail,
  setTesterEmail,
  testerStatus,
  testerMessage,
  internalTestLink,
  onRegister,
  onReset,
  onShareApp,
  shareCopied,
  isCheckingSavedStatus = false
}) => {
  useBackLayer(isOpen, onClose);
  const titleId = useId();
  const emailInputId = useId();
  const isApproved = testerStatus === 'approved';
  const isPending = testerStatus === 'pending';
  const isLoading = testerStatus === 'loading';
  const [copiedLinkSuccess, setCopiedLinkSuccess] = useState(false);

  const handleCopyTestLink = () => {
    try {
      navigator.clipboard.writeText(internalTestLink);
      setCopiedLinkSuccess(true);
      setTimeout(() => setCopiedLinkSuccess(false), 3000);
    } catch {}
  };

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

  return createPortal(
    <AnimatePresence>
      <div
        dir="rtl"
        data-google-play-modal
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 12 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-lg my-auto max-h-[90dvh] bg-[#faf8f2] dark:bg-[#151518] rounded-3xl shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 flex flex-col overflow-hidden text-right"
        >
          {/* Flat Settings-style Header Bar */}
          <div className="bg-white dark:bg-[#181D21] border-b-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-[38px] h-[38px] rounded-[11px] bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 flex items-center justify-center shrink-0">
                <GooglePlayLogo className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3
                    id={titleId}
                    className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-zinc-100 truncate"
                  >
                    تطبيق «متين» على Google Play
                  </h3>
                  <span className="text-[10px] px-2 py-0.5 rounded-lg bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold shrink-0">
                    نسخة تجريبية 1.0.1
                  </span>
                </div>
                <p className="text-xs text-[#78716c] dark:text-zinc-400 truncate mt-0.5">
                  المسار التجريبي المغلق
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

          {/* Scrollable Body */}
          <div className="p-4 space-y-3 overflow-y-auto overscroll-contain flex-1">
            {/* STATE 1: APPROVED */}
            {isApproved && (
              <div className="space-y-3">
                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 flex items-start gap-3">
                  <span
                    className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0"
                    style={{ background: '#d1fae5', color: '#065f46' }}
                  >
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-bold text-sm sm:text-[15px] text-[#065f46] dark:text-emerald-300">
                      تهانينا! بريدك الإلكتروني معتمد كمختبر رسمي
                    </h4>
                    <p className="text-xs text-[#57534e] dark:text-zinc-300 mt-1 leading-relaxed">
                      تم تسجيل بريدك{' '}
                      <span className="font-bold text-[#1c1917] dark:text-zinc-100 font-mono" dir="ltr">
                        {testerEmail}
                      </span>{' '}
                      بنجاح في نظام Google Play. يرجى اتباع التعليمات التالية لقبول الاختبار وتثبيت التطبيق.
                    </p>
                  </div>
                </div>

                {/* Instructions Group */}
                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800">
                  <div className="px-3.5 py-2.5 bg-[#fef3c7]/50 dark:bg-amber-950/30 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#92400e] dark:text-amber-300 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#92400e] dark:text-amber-200">
                      تنبيه وإرشادات هامة للتحميل (Google Play)
                    </span>
                  </div>

                  <div className="p-3.5 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div className="text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                      <strong className="text-[#1c1917] dark:text-zinc-100 block mb-0.5">
                        تسجيل الدخول بنفس الإيميل:
                      </strong>
                      عند فتح رابط Google Play، <strong>يجب</strong> تسجيل الدخول في المتصفح بنفس الإيميل المسجل (
                      <span className="font-mono font-bold text-[#065f46] dark:text-emerald-400" dir="ltr">
                        {testerEmail}
                      </span>
                      ). إذا فتحت بحساب آخر سيظهر لك أن التطبيق غير متاح.
                    </div>
                  </div>

                  <div className="p-3.5 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div className="text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                      <strong className="text-[#1c1917] dark:text-zinc-100 block mb-0.5">
                        الضغط على زر قبول الدعوة (Become a tester):
                      </strong>
                      داخل صفحة الرابط، اضغط على زر <strong>«القبول كـ مختبر / Become a tester»</strong> لتفعيل حسابك في متجر Play.
                    </div>
                  </div>

                  <div className="p-3.5 flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <div className="text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                      <strong className="text-[#1c1917] dark:text-zinc-100 block mb-0.5">
                        تنزيل التطبيق من متجر Google Play:
                      </strong>
                      بعد قبول الدعوة سيظهر رابط <strong>(Download it on Google Play)</strong> أو{' '}
                      <strong>(تنزيله من Google Play)</strong> ليأخذك مباشرة إلى المتجر لتثبيت التطبيق.
                    </div>
                  </div>
                </div>

                {/* Primary CTA */}
                <a
                  href={internalTestLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3 px-4 bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-xl font-bold text-xs sm:text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <GooglePlayLogo className="w-4 h-4 shrink-0" />
                  <span>قبول الاختبار وتثبيت التطبيق من Google Play</span>
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={handleCopyTestLink}
                  className="w-full py-2.5 px-4 bg-white dark:bg-[#181D21] hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-[#1c1917] dark:text-zinc-200 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copiedLinkSuccess ? (
                    <>
                      <Check className="w-4 h-4 text-[#065f46] dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      <span className="text-[#065f46] dark:text-emerald-400">تم نسخ رابط قبول الاختبار بنجاح</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#78716c] shrink-0" aria-hidden="true" />
                      <span>نسخ رابط الاختبار المباشر (لفتحه في متصفح حسابك)</span>
                    </>
                  )}
                </button>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={onReset}
                    className="text-xs font-medium text-[#78716c] hover:text-[#064e3b] dark:text-zinc-400 dark:hover:text-emerald-400 underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    تسجيل بريد إلكتروني آخر
                  </button>
                </div>
              </div>
            )}

            {/* STATE 2: PENDING */}
            {isPending && (
              <div className="space-y-3">
                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 flex items-start gap-3">
                  <span
                    className="w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0"
                    style={{ background: '#fef3c7', color: '#92400e' }}
                  >
                    <Clock className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="font-bold text-sm sm:text-[15px] text-[#1c1917] dark:text-zinc-100">
                        طلبك قيد المراجعة حالياً
                      </h4>
                      <span className="text-[10px] font-bold bg-[#fef3c7] dark:bg-amber-950/60 text-[#92400e] dark:text-amber-300 px-2 py-0.5 rounded-lg">
                        تحديث تلقائي
                      </span>
                    </div>
                    <p className="text-xs text-[#57534e] dark:text-zinc-300 mt-1 leading-relaxed">
                      تم تسجيل بريدك{' '}
                      <span className="font-bold text-[#1c1917] dark:text-zinc-100 font-mono" dir="ltr">
                        {testerEmail}
                      </span>{' '}
                      بنجاح وهو الآن بانتظار اعتماد الإدارة في وحدة تحكم Google Play.
                    </p>
                  </div>
                </div>

                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 px-3.5 py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-[#57534e] dark:text-zinc-300">
                    <RefreshCw
                      className={`w-4 h-4 text-[#065f46] dark:text-emerald-400 shrink-0 ${
                        isCheckingSavedStatus ? 'animate-spin' : 'animate-spin'
                      }`}
                      style={{ animationDuration: '3s' }}
                      aria-hidden="true"
                    />
                    <span>يتم التحقق تلقائياً من حالة القبول في الخلفية...</span>
                  </div>
                  <span className="text-[10px] text-[#065f46] dark:text-emerald-300 font-bold bg-[#d1fae5] dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg shrink-0">
                    مباشر
                  </span>
                </div>

                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3 flex items-start gap-2.5 text-xs text-[#78716c] dark:text-zinc-400 leading-relaxed">
                  <Info className="w-4 h-4 text-[#b45309] dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    لا حاجة للضغط على أي زر؛ بمجرد أن تعتمد الإدارة طلبك، ستتحول هذه الشاشة تلقائياً لتمكين التثبيت المباشر.
                  </span>
                </div>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={onReset}
                    className="text-xs font-medium text-[#78716c] hover:text-[#1c1917] dark:text-zinc-400 dark:hover:text-zinc-200 underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    تغيير البريد الإلكتروني
                  </button>
                </div>
              </div>
            )}

            {/* STATE 3: IDLE / FORM / ERROR */}
            {!isApproved && !isPending && (
              <div className="space-y-3">
                <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 space-y-3">
                  <p className="text-xs sm:text-[13px] text-[#44403c] dark:text-zinc-300 leading-relaxed">
                    يسعدنا انضمامك لقائمة مختبري تطبيق «متين» على متجر Google Play! نظراً لسياسات المتجر للمسار التجريبي، يتطلب التنزيل إضافة بريدك الإلكتروني (Gmail) أولاً في قائمة المختبرين.
                  </p>
                  <div className="p-3 rounded-xl bg-[#fef3c7]/70 dark:bg-amber-950/30 border-[0.5px] border-[#fde68a] dark:border-amber-800/40 text-xs text-[#92400e] dark:text-amber-200 flex items-start gap-2 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>تنبيه هام:</strong> يرجى التأكد من كتابة نفس بريد Gmail الذي تستخدمه في متجر Google Play على هاتفك، لتتمكن من قبول الاختبار وتنزيل التطبيق دون مشاكل.
                    </span>
                  </div>
                </div>

                <form
                  onSubmit={onRegister}
                  className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-4 space-y-3"
                >
                  <div>
                    <label
                      htmlFor={emailInputId}
                      className="block text-xs font-bold text-[#57534e] dark:text-zinc-300 mb-1.5"
                    >
                      البريد الإلكتروني (Gmail)
                    </label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-[#065f46] dark:text-emerald-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id={emailInputId}
                        type="email"
                        value={testerEmail}
                        onChange={(e) => setTesterEmail(e.target.value)}
                        placeholder="example@gmail.com"
                        className="w-full bg-[#faf8f2] dark:bg-zinc-900 border border-[#e7e0cc] dark:border-zinc-700 focus:border-[#064e3b] dark:focus:border-emerald-500 rounded-2xl py-2.5 pr-10 pl-4 text-xs sm:text-sm text-[#1c1917] dark:text-zinc-100 placeholder:text-[#a8a29e] focus:outline-none focus:ring-2 focus:ring-[#064e3b]/20 transition-all"
                        dir="ltr"
                        autoFocus
                        required
                      />
                    </div>
                  </div>

                  {testerMessage && testerStatus === 'error' && (
                    <div
                      role="alert"
                      data-google-play-error
                      className="flex items-center gap-2 text-xs font-bold text-[#b91c1c] dark:text-red-300 bg-[#fee2e2]/80 dark:bg-red-950/40 p-2.5 rounded-xl border border-[#fecaca] dark:border-red-800/40"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{testerMessage}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3 px-4 bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl font-bold text-xs sm:text-sm transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>جاري إرسال الطلب...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>إرسال طلب الانضمام للتجربة</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* Footer Share Row */}
            <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden">
              <button
                type="button"
                onClick={onShareApp}
                className="w-full py-2.5 px-4 hover:bg-[#faf8f2] dark:hover:bg-zinc-800/60 text-xs font-bold text-[#57534e] dark:text-zinc-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                title="مشاركة رابط التطبيق"
              >
                {shareCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#065f46] dark:text-emerald-400" aria-hidden="true" />
                    <span className="text-[#065f46] dark:text-emerald-400">تم نسخ رابط التطبيق</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>مشاركة رابط تطبيق متين</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
};
