import React from 'react';

export interface TurnPhoneProps {
  onSkip: () => void;
}

/**
 * Asks an iPhone player to turn the phone: held sideways, the phone hides the bar of the clock and the city
 * fills the screen. It goes by itself once the phone is turned. A page cannot open the rotation lock, so
 * there is always a way to go on without turning.
 */
export const TurnPhone: React.FC<TurnPhoneProps> = ({ onSkip }) => (
  <div
    className="fixed inset-0 z-[55] flex flex-col items-center justify-center gap-8 bg-[#0f151c] px-8 text-center text-white select-none"
    role="dialog"
    aria-modal="true"
    aria-labelledby="turn-phone-title"
    dir="rtl"
  >
    <svg viewBox="0 0 120 120" className="turn-phone h-32 w-32" fill="none" aria-hidden="true">
      <rect x="36" y="14" width="48" height="92" rx="10" stroke="#f5e6b8" strokeWidth="4" />
      <path d="M53 23h14" stroke="#f5e6b8" strokeWidth="4" strokeLinecap="round" />
    </svg>
    <div className="max-w-xs space-y-3">
      <h2 id="turn-phone-title" className="text-2xl font-bold">لُفّ هاتفك بالعرض</h2>
      <p className="leading-relaxed text-white/80">لتملأ الجولة الشاشة كلها.</p>
      <p className="text-sm leading-relaxed text-white/60">
        لم تلتفّ الشاشة؟ افتح مركز التحكم وأوقف قفل التدوير، وهو رمز القفل المحاط بسهم.
      </p>
    </div>
    <button type="button" onClick={onSkip} className="min-h-11 rounded-full px-5 text-sm text-white/70 underline underline-offset-4">
      المتابعة بدون لفّ
    </button>
  </div>
);
