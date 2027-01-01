import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { DELETION_DELAY_NOTE, deletionTimeLeft } from '../../lib/deletionTimeLeft';
import { useBackLayer } from '../../lib/backLayers';

interface RestoreAccountDialogProps {
  /** The server's words, shown when the date is missing. */
  message: string;
  scheduledDeleteAt?: string;
  isSending: boolean;
  onRestore: () => void;
  onCancel: () => void;
}

const RADIUS = 52;
const ROUND = 2 * Math.PI * RADIUS;

/** Login to an account scheduled for deletion: the time left, and restore it or let the deletion go on. */
export const RestoreAccountDialog: React.FC<RestoreAccountDialogProps> = ({ message, scheduledDeleteAt, isSending, onRestore, onCancel }) => {
  useBackLayer(true, onCancel);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const left = deletionTimeLeft(scheduledDeleteAt, now);

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-account-dialog-title"
      aria-describedby="restore-account-dialog-text"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto"
    >
      <div className="bg-white rounded-3xl px-6 pt-7 pb-4 max-w-sm w-full my-auto shadow-2xl border-[0.5px] border-[#e7e0cc] text-center animate-in zoom-in-95 duration-200">
        {left && (
          <div className="relative w-[120px] h-[120px] mx-auto mb-4">
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="#f1ece0" strokeWidth="8" />
              {left.part > 0 && (
                <circle
                  cx="60" cy="60" r={RADIUS} fill="none" stroke="#b45309" strokeWidth="8" strokeLinecap="round"
                  strokeDasharray={`${left.part * ROUND} ${ROUND}`}
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
              <span className="text-xs font-medium text-[#78716c]">باقي</span>
              <span className="text-lg font-bold text-[#92400e]">{left.main}</span>
              {left.more && <span className="text-xs font-medium text-[#92400e] mt-0.5">{left.more}</span>}
            </div>
          </div>
        )}
        <h3 id="restore-account-dialog-title" className="text-lg sm:text-xl font-bold text-[#064e3b] leading-snug mb-2">
          حسابك مجدول للحذف
        </h3>
        <p id="restore-account-dialog-text" className="text-sm text-[#78716c] leading-relaxed mb-5">
          {left ? 'استعده قبل انتهاء المهلة، ويعود كما كان بنقاطك وكؤوسك وأصدقائك.' : message} {DELETION_DELAY_NOTE}
        </p>
        <button
          type="button"
          disabled={isSending}
          onClick={onRestore}
          className="w-full min-h-12 px-4 rounded-2xl bg-[#065f46] hover:bg-[#064e3b] text-white font-bold text-[15px] transition-all active:scale-[0.98] disabled:opacity-70 flex items-center justify-center gap-2 cursor-pointer"
        >
          {isSending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>استعادة حسابي</span>
        </button>
        <button
          type="button"
          disabled={isSending}
          onClick={onCancel}
          className="w-full min-h-11 mt-1 px-4 rounded-2xl text-[#78716c] hover:text-[#44403c] font-medium text-sm transition-colors disabled:opacity-70 cursor-pointer"
        >
          متابعة الحذف
        </button>
      </div>
    </div>
  );
};

export default RestoreAccountDialog;
