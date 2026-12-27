import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, KeyRound, Loader2, ShieldCheck, X } from 'lucide-react';
import { useBackLayer } from '../lib/backLayers';

export interface AdminInviteMessageModalProps {
  isOpen: boolean;
  title: string;
  body: string;
  activationCode: string;
  roleTitle?: string | null;
  copied: boolean;
  goingToAdmin?: boolean;
  onCopyCode: () => void;
  onGoToAdminPanel: () => void;
  onClose: () => void;
}

export const AdminInviteMessageModal: React.FC<AdminInviteMessageModalProps> = ({
  isOpen,
  title,
  body,
  activationCode,
  roleTitle,
  copied,
  goingToAdmin = false,
  onCopyCode,
  onGoToAdminPanel,
  onClose,
}) => {
  useBackLayer(isOpen, onClose);
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    document.documentElement.classList.add('overflow-hidden');
    document.body.classList.add('overflow-hidden');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.documentElement.classList.remove('overflow-hidden');
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      dir="rtl"
      data-admin-invite-modal
      onClick={onClose}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-invite-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 rounded-[22px] p-5 sm:p-6 shadow-2xl relative text-right"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#1c1917] flex items-center justify-center cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 pl-9 mb-4">
          <div className="w-11 h-11 rounded-[14px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 mb-1">
              رسالة من الإدارة
            </span>
            <h3 id="admin-invite-modal-title" className="font-bold text-[15px] text-[#1c1917] dark:text-regalGold-100 leading-snug">
              {title}
            </h3>
          </div>
        </div>

        <div className="space-y-3.5">
          {roleTitle && (
            <div className="flex items-center gap-2 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/45 dark:bg-holyEmerald-500/10 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/25 rounded-xl px-3 py-2">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>الصلاحية الممنوحة: {roleTitle}</span>
            </div>
          )}

          <div className="text-[13px] leading-relaxed text-[#44403c] dark:text-regalGold-200 whitespace-pre-line bg-[#faf8f2]/70 dark:bg-obsidian-850/70 rounded-xl p-3.5 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            {body}
          </div>

          <div className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-2xl p-4 text-center">
            <span className="block text-[11px] font-bold text-[#78716c] dark:text-regalGold-300/75 mb-1.5">
              رمز التفعيل الخاص بك
            </span>
            <div
              data-admin-invite-code
              dir="ltr"
              className="font-mono font-black text-2xl sm:text-3xl tracking-[0.2em] text-[#1c1917] dark:text-regalGold-100 select-all"
            >
              {activationCode}
            </div>
            <button
              type="button"
              data-admin-invite-copy
              onClick={onCopyCode}
              className="mt-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] active:scale-95 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#065f46]" /> : <Copy className="w-3.5 h-3.5 text-[#78716c]" />}
              <span>{copied ? 'تم النسخ' : 'نسخ الرمز'}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              data-admin-invite-goto
              disabled={goingToAdmin}
              onClick={onGoToAdminPanel}
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white font-bold text-xs sm:text-[13px] active:scale-[0.98] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {goingToAdmin ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>التوجه إلى لوحة الإدارة</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="sm:w-24 py-3 px-4 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 font-bold text-xs sm:text-[13px] hover:bg-[#f5f5f4] cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

export default AdminInviteMessageModal;
