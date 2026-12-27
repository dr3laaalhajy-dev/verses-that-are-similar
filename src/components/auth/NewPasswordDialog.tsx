import React, { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { useBackLayer } from '../../lib/backLayers';

export const NEW_PASSWORD_MIN_LENGTH = 6;

/** The message to show before sending, or null when the two fields are fine. */
export function newPasswordError(password: string, confirm: string): string | null {
  if (password.trim().length < NEW_PASSWORD_MIN_LENGTH) {
    return `كلمة المرور يجب أن لا تقل عن ${NEW_PASSWORD_MIN_LENGTH} خانات`;
  }
  if (password.trim() !== confirm.trim()) return 'كلمتا المرور غير متطابقتين';
  return null;
}

const FIELD =
  'w-full px-5 py-3.5 rounded-2xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald transition-all font-bold text-sm text-slate-800';

/** Shown at login when the account still has the known default password (1234). */
export function NewPasswordDialog({
  error,
  isSending,
  onSubmit,
  onCancel,
}: {
  error?: string;
  isSending: boolean;
  onSubmit: (newPassword: string) => void;
  onCancel: () => void;
}) {
  useBackLayer(true, onCancel);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const shownError = localError || error;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    const problem = newPasswordError(password, confirm);
    setLocalError(problem);
    if (!problem) onSubmit(password.trim());
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-password-dialog-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
    >
      <form
        onSubmit={submit}
        aria-busy={isSending}
        className="bg-white rounded-3xl p-6 sm:p-7 max-w-sm w-full max-h-full overflow-y-auto shadow-2xl text-center animate-in zoom-in-95 duration-200"
      >
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-brand-emerald flex items-center justify-center mx-auto mb-4">
          <KeyRound className="w-6 h-6" aria-hidden="true" />
        </div>
        <h3 id="new-password-dialog-title" className="text-base sm:text-lg font-black text-slate-900 mb-2">
          اختر كلمة مرور جديدة
        </h3>
        <p className="text-xs sm:text-sm font-semibold text-slate-600 leading-relaxed mb-5">
          كلمة مرورك الحالية معروفة ويسهل تخمينها. اختر كلمة جديدة لحماية حسابك، ثم تتابع مباشرة.
        </p>

        {shownError && (
          <p role="alert" className="mb-4 p-3 bg-red-50 text-red-600 rounded-2xl text-xs sm:text-sm font-bold border border-red-100">
            {shownError}
          </p>
        )}

        <div className="space-y-3 text-right mb-5">
          <label className="block space-y-1.5">
            <span className="text-xs font-black text-slate-500 mr-1">كلمة المرور الجديدة</span>
            <input type="password" required autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-black text-slate-500 mr-1">تأكيد كلمة المرور</span>
            <input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={FIELD} />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="submit"
            disabled={isSending}
            className="flex-1 py-3 px-4 rounded-2xl bg-brand-emerald text-white font-black text-sm shadow-lg shadow-brand-emerald/20 hover:bg-brand-emerald/90 transition-all active:scale-95 disabled:opacity-70 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>حفظ ومتابعة</span>
          </button>
          <button
            type="button"
            disabled={isSending}
            onClick={onCancel}
            className="flex-1 py-3 px-4 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm hover:bg-slate-200 transition-all active:scale-95 disabled:opacity-70 cursor-pointer"
          >
            رجوع
          </button>
        </div>
      </form>
    </div>
  );
}
