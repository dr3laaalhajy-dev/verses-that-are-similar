/**
 * "لوحة الإدارة" inner page of the settings, for a player the server reports as an admin.
 *  - activated: enter with the admin PIN (player-login), or change the PIN (change-pin);
 *  - not activated yet: the one-time activation code from the founder plus a new PIN (activate).
 * Requests go through the /api fetch wrapper, which adds the player's session (no admin token).
 * On success the caller saves the admin token and opens the dashboard.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Clock } from 'lucide-react';
import { loginDeviceField } from '../../lib/loginDevice';
import { loginLockedText, loginRetryUntil, useLoginCountdown } from '../../lib/loginCountdown';
import {
  ADMIN_FORGOT_PIN,
  ADMIN_PIN_NOTE,
  PIN_CHANGED_MESSAGE,
  activationFormError,
  changePinFormError,
  formatActivationCodeInput,
} from '../../lib/adminAccess';

export interface AdminSignIn {
  token: string;
  role: string;
  canManageUsers: boolean;
  canAddAdmins?: boolean;
}

type Mode = 'login' | 'change' | 'activate';
type Message = { kind: 'error' | 'success'; text: string } | null;

const CARD = 'bg-white rounded-2xl border-[0.5px] border-[#e7e0cc] p-4';
const LABEL = 'block text-xs text-[#57534e] mb-1.5';
const INPUT = 'w-full px-3.5 py-3 bg-[#faf8f2] border border-[#e7e0cc] rounded-xl text-[15px] text-[#1c1917] outline-none focus:border-[#065f46] focus:bg-white transition-colors';
const PRIMARY = 'w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-[#064e3b] text-white text-[15px] font-medium active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed';

async function post(action: string, body: object) {
  const res = await fetch(`/api/admin?action=${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, ...loginDeviceField() }),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

/** A password field with a show/hide eye. */
export function SecretField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          value={value}
          dir="ltr"
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          className={`${INPUT} pl-11 text-left`}
        />
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? 'إخفاء الرمز' : 'إظهار الرمز'}
          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#78716c] hover:bg-[#f5f5f4] cursor-pointer"
        >
          {shown ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
        </button>
      </div>
    </div>
  );
}

export function AdminMessage({ message }: { message: Message }) {
  if (!message) return null;
  const ok = message.kind === 'success';
  return (
    <div
      role={ok ? 'status' : 'alert'}
      data-admin-message={message.kind}
      className={`flex items-start gap-2 rounded-xl p-3 text-[13px] leading-relaxed ${ok ? 'bg-[#ecfdf5] text-[#065f46]' : 'bg-[#fef2f2] text-[#b91c1c]'}`}
    >
      {ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
      <span>{message.text}</span>
    </div>
  );
}

/** The lock line under a form after 429: "محاولات كثيرة..." with mm:ss. */
export function LockedNotice({ seconds }: { seconds: number }) {
  if (seconds <= 0) return null;
  return (
    <div role="alert" data-admin-locked className="flex items-center gap-2 rounded-xl p-3 text-[13px] bg-[#fffbeb] text-[#92400e]">
      <Clock className="w-4 h-4 shrink-0" />
      <span dir="rtl">{loginLockedText(seconds)}</span>
    </div>
  );
}

export function AdminAccessScreen({
  activated,
  onSignedIn,
  initialLockedUntil = null,
}: {
  activated: boolean;
  onSignedIn: (result: AdminSignIn) => void;
  /** For tests: start locked until this time (ms). */
  initialLockedUntil?: number | null;
}) {
  const [mode, setMode] = useState<Mode>(activated ? 'login' : 'activate');
  useEffect(() => {
    if (!activated) setMode('activate');
  }, [activated]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(initialLockedUntil);
  const lockSeconds = useLoginCountdown(lockedUntil, () => setLockedUntil(null));
  const locked = lockSeconds > 0;

  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');

  const switchMode = (next: Mode) => {
    setMode(next);
    setMessage(null);
    setPin('');
    setNewPin('');
    setConfirmPin('');
    setCurrentPin('');
  };

  /** Common answer handling: 429 starts the countdown, other failures show the server's text. */
  const failed = (status: number, data: any) => {
    const until = loginRetryUntil(status, data);
    if (until) {
      setLockedUntil(until);
      setMessage(null);
      return;
    }
    setMessage({ kind: 'error', text: typeof data?.message === 'string' && data.message ? data.message : 'تعذر إكمال الطلب. حاول مرة أخرى.' });
  };

  const run = async (fn: () => Promise<void>) => {
    if (busy || locked) return;
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch {
      setMessage({ kind: 'error', text: 'تعذر الاتصال بالخادم. حاول مرة أخرى.' });
    } finally {
      setBusy(false);
    }
  };

  const signIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin) {
      setMessage({ kind: 'error', text: 'اكتب الرمز السري' });
      return;
    }
    run(async () => {
      const r = await post('player-login', { pin });
      if (r.ok && r.data?.token) {
        setPin('');
        onSignedIn({ token: r.data.token, role: r.data.role, canManageUsers: !!r.data.canManageUsers });
      } else failed(r.status, r.data);
    });
  };

  const activate = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = activationFormError(code, newPin, confirmPin);
    if (problem) {
      setMessage({ kind: 'error', text: problem });
      return;
    }
    run(async () => {
      const r = await post('activate', { code, pin: newPin });
      if (r.ok && r.data?.token) {
        setCode('');
        setNewPin('');
        setConfirmPin('');
        onSignedIn({ token: r.data.token, role: r.data.role, canManageUsers: !!r.data.canManageUsers });
      } else failed(r.status, r.data);
    });
  };

  const changePin = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = changePinFormError(currentPin, newPin, confirmPin);
    if (problem) {
      setMessage({ kind: 'error', text: problem });
      return;
    }
    run(async () => {
      const r = await post('change-pin', { currentPin, newPin });
      if (r.ok) {
        switchMode('login');
        setMessage({ kind: 'success', text: PIN_CHANGED_MESSAGE });
      } else failed(r.status, r.data);
    });
  };

  return (
    <div data-admin-access={mode} className="space-y-3">
      <div className={`${CARD} flex items-center gap-3`}>
        <span className="w-[42px] h-[42px] rounded-xl bg-[#d1fae5] text-[#065f46] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <b className="block text-[15px] font-medium text-[#1c1917]">
            {mode === 'activate' ? 'تفعيل حساب الإدارة' : mode === 'change' ? 'تغيير الرمز السري' : 'الدخول إلى لوحة الإدارة'}
          </b>
          <span className="block text-xs text-[#78716c] mt-0.5">
            {mode === 'activate' ? 'اكتب رمز التفعيل الذي وصلك من المؤسس، ثم اختر رمزاً سرياً' : 'بالرمز السري الخاص بلوحة الإدارة'}
          </span>
        </div>
      </div>

      {mode === 'login' && (
        <form onSubmit={signIn} className={`${CARD} space-y-3`} noValidate>
          <SecretField id="admin-pin" label="الرمز السري" value={pin} onChange={setPin} autoComplete="current-password" />
          <AdminMessage message={message} />
          <LockedNotice seconds={lockSeconds} />
          <button type="submit" disabled={busy || locked} className={PRIMARY}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            دخول
          </button>
          <div className="flex flex-col items-center gap-1.5 pt-1">
            <button type="button" data-admin-change-pin onClick={() => switchMode('change')} className="text-[13px] text-[#065f46] underline-offset-2 hover:underline cursor-pointer py-1">
              تغيير الرمز السري
            </button>
            <p className="text-xs text-[#78716c] text-center">{ADMIN_FORGOT_PIN}</p>
          </div>
        </form>
      )}

      {mode === 'change' && (
        <form onSubmit={changePin} className={`${CARD} space-y-3`} noValidate>
          <SecretField id="admin-current-pin" label="الرمز السري الحالي" value={currentPin} onChange={setCurrentPin} autoComplete="current-password" />
          <SecretField id="admin-new-pin" label="الرمز السري الجديد (6 خانات على الأقل)" value={newPin} onChange={setNewPin} autoComplete="new-password" />
          <SecretField id="admin-confirm-pin" label="تأكيد الرمز السري الجديد" value={confirmPin} onChange={setConfirmPin} autoComplete="new-password" />
          <AdminMessage message={message} />
          <LockedNotice seconds={lockSeconds} />
          <button type="submit" disabled={busy || locked} className={PRIMARY}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            تغيير الرمز
          </button>
          <button type="button" onClick={() => switchMode('login')} className="w-full text-[13px] text-[#57534e] py-2 cursor-pointer">
            إلغاء
          </button>
        </form>
      )}

      {mode === 'activate' && (
        <form onSubmit={activate} className={`${CARD} space-y-3`} noValidate>
          <div>
            <label htmlFor="admin-code" className={LABEL}>رمز التفعيل</label>
            <input
              id="admin-code"
              type="text"
              value={code}
              dir="ltr"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="one-time-code"
              spellCheck={false}
              placeholder="XXXX-XXXX"
              maxLength={9}
              onChange={(e) => setCode(formatActivationCodeInput(e.target.value))}
              className={`${INPUT} font-mono tracking-[0.2em] text-center text-lg`}
            />
          </div>
          <SecretField id="admin-new-pin" label="رمز سري جديد (6 خانات على الأقل)" value={newPin} onChange={setNewPin} autoComplete="new-password" />
          <SecretField id="admin-confirm-pin" label="تأكيد الرمز السري" value={confirmPin} onChange={setConfirmPin} autoComplete="new-password" />
          <div data-admin-pin-note className="flex items-start gap-2 rounded-xl p-3 text-[13px] leading-relaxed bg-[#fffbeb] text-[#92400e]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{ADMIN_PIN_NOTE}</span>
          </div>
          <AdminMessage message={message} />
          <LockedNotice seconds={lockSeconds} />
          <button type="submit" disabled={busy || locked} className={PRIMARY}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            تفعيل
          </button>
        </form>
      )}
    </div>
  );
}

export default AdminAccessScreen;
