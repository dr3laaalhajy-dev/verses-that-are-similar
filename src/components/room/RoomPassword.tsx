/**
 * The password of a private room, covered until its eye is pressed: the screen may be on a live
 * stream. Covered again each time it opens (the state lives here), and the dots do not tell its length.
 */
import React, { useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound } from 'lucide-react';

function EyeButton({ shown, onToggle, className }: { shown: boolean; onToggle: () => void; className: string }) {
  const label = shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور';
  return (
    <button type="button" data-room-password-eye onClick={onToggle} aria-label={label} aria-pressed={shown} title={label} className={`flex items-center justify-center shrink-0 cursor-pointer ${className}`}>
      {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );
}

/** Where the password is typed to join. */
export function RoomPasswordInput({ className = '', ...input }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input {...input} type={shown ? 'text' : 'password'} autoComplete="off" className={`${className} px-12`} />
      <EyeButton shown={shown} onToggle={() => setShown(!shown)} className="absolute inset-y-0 left-1 w-11 text-[#78716c] dark:text-zinc-400" />
    </div>
  );
}

/** The password of the room one is in: the eye shows it, the other button copies it without showing it. */
export function RoomPasswordChip({ password, onCopy }: { password: string; onCopy: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div data-room-password className="flex items-center rounded-lg bg-[#fef3c7] text-[#92400e] text-xs shrink min-w-0">
      <KeyRound className="w-3.5 h-3.5 shrink-0 ms-2" aria-hidden="true" />
      <span className="font-mono font-medium truncate max-w-[7rem] px-1.5" dir="ltr">{shown ? password : '••••'}</span>
      <EyeButton shown={shown} onToggle={() => setShown(!shown)} className="w-9 h-9" />
      <button type="button" onClick={onCopy} aria-label="نسخ كلمة المرور" title="نسخ كلمة المرور" className="w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer active:scale-95">
        <Copy className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
