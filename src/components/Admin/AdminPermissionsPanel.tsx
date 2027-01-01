/**
 * "الصلاحيات" in the admin dashboard (founder only; the server checks it again on every call).
 * Grants admin rights to a player account, and manages the admins linked to players:
 * edit role, pause, revoke, re-activate. Activation codes are shown once, in an in-app window.
 * Server: api/admin.ts (grant-admin, set-admin-permissions, pause-admin, revoke-admin, reactivate-admin, linked-admins).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle, Check, Clock, Copy, Crown, KeyRound, Loader2, Pause, Pencil, Play, RefreshCw, Shield,
  ShieldCheck, ShieldOff, Trash2, UserPlus, Users, X
} from 'lucide-react';

import PermissionEditor from './PermissionEditor';
import { BAD_CODE_HOURS, can, canAddCoFounder, isCodeHours, withAddCoFounder, type AdminPermissions, type PermissionHolder } from '../../../api/_lib/adminPermissions';
import { useBackLayer } from '../../lib/backLayers';

export type GrantRole = 'ADMIN' | 'CO_FOUNDER';

export interface LinkedAdmin {
  adminId: number;
  role: string;
  canManageUsers: boolean;
  canAddAdmins?: boolean;
  /** What the founder chose for them; missing: all of every section. */
  permissions?: AdminPermissions;
  playerUsername: string | null;
  playerName: string | null;
  activated: boolean;
  revoked: boolean;
  /** Closed for now (`revoked` is true too), with their PIN kept. */
  paused?: boolean;
  activationExpiresAt?: string;
}

export interface ActivationCodeInfo {
  title: string;
  playerLabel: string;
  code: string;
  expiresAt: string;
}

export const CODE_ONCE_WARNING = 'يظهر هذا الرمز مرة واحدة فقط. أرسله لصاحب الحساب بطريقة خاصة.';

/** The typed name as the server expects it: no spaces around, no leading @. */
export function cleanGrantUsername(value: string): string {
  return value.trim().replace(/^@+/, '').trim();
}

export function roleLabel(role: string): string {
  if (role === 'FOUNDER') return 'المؤسس';
  if (role === 'CO_FOUNDER') return 'مساعد مؤسس';
  return 'مشرف';
}

export type AdminStatus = 'revoked' | 'paused' | 'active' | 'pending';

export function adminStatus(admin: Pick<LinkedAdmin, 'activated' | 'revoked' | 'paused'>): AdminStatus {
  if (admin.paused) return 'paused';
  if (admin.revoked) return 'revoked';
  return admin.activated ? 'active' : 'pending';
}

/** "ينتهي خلال 23 ساعة و5 دقائق" style text for a code's expiry, or null if it is over. */
export function formatRemaining(expiresAt: string | undefined, now = Date.now()): string | null {
  const ms = expiresAt ? Date.parse(expiresAt) - now : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0 && minutes === 0) return 'ينتهي خلال أقل من دقيقة';
  const parts: string[] = [];
  const days = hours >= 48 ? Math.floor(hours / 24) : 0;
  if (days > 0) parts.push(days === 2 ? 'يومين' : `${days} ${days <= 10 ? 'أيام' : 'يوماً'}`);
  if (hours - days * 24 > 0) parts.push(`${hours - days * 24} ساعة`);
  if (minutes > 0 && !days) parts.push(`${minutes} دقيقة`);
  return `ينتهي خلال ${parts.join(' و')}`;
}

const NETWORK_ERROR = 'تعذر الاتصال بالخادم. حاول مرة أخرى.';

async function adminCall(token: string, method: 'GET' | 'POST', action: string, body?: object) {
  const res = await fetch(`/api/admin?action=${action}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.message === 'string' && data.message ? data.message : 'حدث خطأ غير متوقع');
  return data;
}

// ---------------------------------------------------------------------------
// Small pieces (exported for tests)
// ---------------------------------------------------------------------------

const ROLE_STYLES: Record<string, string> = {
  FOUNDER: 'bg-[#fef3c7] text-[#92400e] border-[#e7e0cc] dark:bg-regalGold-500/15 dark:text-regalGold-300 dark:border-regalGold-500/30',
  CO_FOUNDER: 'bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  ADMIN: 'bg-[#d1fae5] text-[#065f46] border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400 dark:border-holyEmerald-500/30'
};

export function RoleBadge({ role }: { role: string }) {
  return (
    <span data-role-badge className={`text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] ${ROLE_STYLES[role] || ROLE_STYLES.ADMIN}`}>
      {roleLabel(role)}
    </span>
  );
}

export function StatusBadge({ admin, now }: { admin: LinkedAdmin; now?: number }) {
  const status = adminStatus(admin);
  if (status === 'revoked') {
    return (
      <span data-status="revoked" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#fee2e2] text-[#b91c1c] border-[#fecaca] dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
        <ShieldOff className="w-3 h-3" /> مسحوب
      </span>
    );
  }
  if (status === 'paused') {
    return (
      <span data-status="paused" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#fef3c7] text-[#92400e] border-[#fde68a] dark:bg-regalGold-500/15 dark:text-regalGold-300 dark:border-regalGold-500/30">
        <Pause className="w-3 h-3" /> موقوف مؤقتاً
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span data-status="active" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#d1fae5] text-[#065f46] border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400 dark:border-holyEmerald-500/30">
        <ShieldCheck className="w-3 h-3" /> مفعّل
      </span>
    );
  }
  const remaining = formatRemaining(admin.activationExpiresAt, now);
  return (
    <span data-status="pending" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#fef3c7] text-[#92400e] border-[#fde68a] dark:bg-regalGold-500/15 dark:text-regalGold-300 dark:border-regalGold-500/30">
      <Clock className="w-3 h-3" />
      {remaining ? `بانتظار التفعيل · ${remaining}` : 'بانتظار التفعيل · انتهى الرمز'}
    </span>
  );
}

interface CardProps {
  admin: LinkedAdmin;
  busy?: boolean;
  now?: number;
  readOnly?: boolean;
  onEdit?: (admin: LinkedAdmin) => void;
  onPause?: (admin: LinkedAdmin) => void;
  onResume?: (admin: LinkedAdmin) => void;
  onRevoke?: (admin: LinkedAdmin) => void;
  onReactivate?: (admin: LinkedAdmin) => void;
  onDelete?: (admin: LinkedAdmin) => void;
}

export function LinkedAdminCard({ admin, busy, now, readOnly = false, onEdit, onPause, onResume, onRevoke, onReactivate, onDelete }: CardProps) {
  const isFounder = admin.role === 'FOUNDER';
  const revoked = admin.revoked;
  const status = adminStatus(admin);
  const Icon = isFounder ? Crown : admin.role === 'CO_FOUNDER' ? Shield : Users;
  const iconStyle = isFounder
    ? 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-400'
    : admin.role === 'CO_FOUNDER'
    ? 'bg-[#dbeafe] text-[#1e3a8a] dark:bg-sky-500/15 dark:text-sky-300'
    : 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400';
  const btn = 'flex-1 min-w-[5.5rem] flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl text-[11px] font-bold transition-colors active:scale-[0.98] disabled:opacity-40 cursor-pointer';

  return (
    <div
      data-linked-admin={admin.adminId}
      className={`bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] flex flex-col gap-2.5 ${
        revoked
          ? 'border-[#e7e0cc] dark:border-regalGold-500/15 opacity-75'
          : isFounder
          ? 'border-[#d4af37]/60 dark:border-regalGold-500/35'
          : 'border-[#e7e0cc] dark:border-regalGold-500/20'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${iconStyle}`}>
          <Icon className="w-[18px] h-[18px]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[14px] truncate">
            {admin.playerName || admin.playerUsername || '—'}
          </div>
          {admin.playerUsername && (
            <div className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 font-mono truncate text-right" dir="ltr">
              @{admin.playerUsername}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1 mt-1.5">
            <RoleBadge role={admin.role} />
            {!isFounder && <StatusBadge admin={admin} now={now} />}
            {admin.role === 'CO_FOUNDER' && admin.canManageUsers && !revoked && (
              <span className="text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#faf8f2] dark:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200 border-[#e7e0cc] dark:border-regalGold-500/20">
                إدارة المستخدمين
              </span>
            )}
            {admin.role === 'CO_FOUNDER' && admin.canAddAdmins && !revoked && (
              <span data-add-admins-badge className="text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 border-[#a7f3d0] dark:border-holyEmerald-500/30">
                {admin.permissions?.admins ? 'إضافة مشرفين ومساعدي مؤسس' : 'إدارة المشرفين (مشرفين فقط)'}
              </span>
            )}
            {admin.permissions && Object.keys(admin.permissions).some((id) => id !== 'admins') && !revoked && (
              <span data-custom-permissions-badge className="text-[10px] px-2 py-0.5 rounded-lg font-bold border-[0.5px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 border-[#e7e0cc] dark:border-regalGold-500/30">
                صلاحيات مخصصة
              </span>
            )}
          </div>
        </div>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-[#78716c] shrink-0" />}
        {!isFounder && !readOnly && (
          <button
            type="button"
            data-action="delete"
            disabled={busy}
            onClick={() => onDelete?.(admin)}
            title="حذف من قائمة المشرفين"
            aria-label="حذف المشرف"
            className="w-8 h-8 rounded-[10px] bg-[#fee2e2]/70 hover:bg-[#fee2e2] dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-[#b91c1c] dark:text-rose-300 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 flex items-center justify-center shrink-0 transition-colors active:scale-95 disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {!isFounder && !readOnly && (
        <div className="flex flex-wrap gap-1.5 pt-2.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          {!revoked && (
            <button
              type="button"
              data-action="edit"
              disabled={busy}
              onClick={() => onEdit?.(admin)}
              className={`${btn} bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20`}
            >
              <Pencil className="w-3.5 h-3.5 text-[#57534e] dark:text-regalGold-300" /> تعديل الصلاحيات
            </button>
          )}
          {status === 'active' && (
            <button
              type="button"
              data-action="pause"
              disabled={busy}
              onClick={() => onPause?.(admin)}
              className={`${btn} bg-[#fef3c7]/70 dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 hover:bg-[#fef3c7] border-[0.5px] border-[#fde68a] dark:border-regalGold-500/30`}
            >
              <Pause className="w-3.5 h-3.5" /> إيقاف مؤقت
            </button>
          )}
          {status === 'paused' && (
            <button
              type="button"
              data-action="resume"
              disabled={busy}
              onClick={() => onResume?.(admin)}
              className={`${btn} bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#d1fae5] border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30`}
            >
              <Play className="w-3.5 h-3.5" /> إلغاء الإيقاف
            </button>
          )}
          {status !== 'revoked' && (
            <button
              type="button"
              data-action="revoke"
              disabled={busy}
              onClick={() => onRevoke?.(admin)}
              className={`${btn} bg-[#fee2e2]/70 dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 hover:bg-[#fee2e2] border-[0.5px] border-[#fecaca] dark:border-rose-500/30`}
            >
              <ShieldOff className="w-3.5 h-3.5" /> سحب الصلاحية
            </button>
          )}
          {/* Not for a working admin; one who has not activated yet may need a new code. */}
          {(status === 'revoked' || status === 'pending') && <button
            type="button"
            data-action="reactivate"
            disabled={busy}
            onClick={() => onReactivate?.(admin)}
            className={`${btn} bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 hover:bg-[#d1fae5] border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30`}
          >
            <RefreshCw className="w-3.5 h-3.5" /> {revoked ? 'إعادة التفعيل' : 'رمز جديد'}
          </button>}
        </div>
      )}
    </div>
  );
}

function ModalShell({ children, onClose, label }: { children: React.ReactNode; onClose?: () => void; label: string }) {
  useBackLayer(true, () => (onClose ? onClose() : false));
  return (
    <div className="fixed inset-0 z-[1000] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-label={label}>
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        className="relative bg-white dark:bg-obsidian-900 rounded-[20px] p-5 w-full max-w-md border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 max-h-[90vh] overflow-y-auto"
      >
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="absolute top-3.5 left-3.5 w-8 h-8 flex items-center justify-center text-[#78716c] hover:text-[#1c1917] rounded-full hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {children}
      </motion.div>
    </div>
  );
}

/** The one-time code window body. Once closed, the code is gone from the page. */
export function ActivationCodeView({ info, copied, onCopy, onClose }: { info: ActivationCodeInfo; copied: boolean; onCopy: () => void; onClose: () => void }) {
  return (
    <div className="space-y-3.5" data-activation-code-view>
      <div className="flex items-center gap-3 pl-8">
        <div className="w-[38px] h-[38px] rounded-[11px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
          <KeyRound className="w-[18px] h-[18px]" />
        </div>
        <div className="min-w-0">
          <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[15px]">{info.title}</h4>
          <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">{info.playerLabel}</p>
        </div>
      </div>

      <div className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-2xl p-4 text-center">
        <div data-code dir="ltr" className="font-mono font-black text-3xl sm:text-4xl tracking-[0.2em] text-[#1c1917] dark:text-regalGold-100 select-all">
          {info.code}
        </div>
        <button
          type="button"
          onClick={onCopy}
          className="mt-3 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100 hover:bg-[#f5f5f4] active:scale-95 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#065f46]" /> : <Copy className="w-3.5 h-3.5 text-[#78716c]" />}
          {copied ? 'تم النسخ' : 'نسخ الرمز'}
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs text-[#78716c] dark:text-regalGold-300/75">
        <Clock className="w-4 h-4 shrink-0" />
        <span>{formatRemaining(info.expiresAt) || 'انتهت مدة الرمز'}</span>
      </div>

      <div className="flex items-start gap-2 bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 text-[#065f46] dark:text-holyEmerald-300 rounded-xl p-3 text-xs font-medium leading-relaxed">
        <Check className="w-4 h-4 shrink-0 mt-0.5" />
        <span>تم إرسال رسالة بالصلاحية ورمز التفعيل إلى صندوق رسائل اللاعب.</span>
      </div>

      <div className="flex items-start gap-2 bg-[#fef3c7]/70 dark:bg-regalGold-500/15 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/30 text-[#92400e] dark:text-regalGold-300 rounded-xl p-3 text-xs font-medium leading-relaxed">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{CODE_ONCE_WARNING}</span>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="w-full py-2.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white font-bold text-sm active:scale-[0.98] transition-colors cursor-pointer"
      >
        تم، أغلق
      </button>
    </div>
  );
}

function RolePicker({ role, onChange }: { role: GrantRole; onChange: (r: GrantRole) => void }) {
  const option = (value: GrantRole, label: string, Icon: typeof Users) => (
    <button
      type="button"
      aria-pressed={role === value}
      onClick={() => onChange(value)}
      className={`py-2 px-3 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
        role === value
          ? value === 'CO_FOUNDER'
            ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
            : 'bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#1c1917] dark:text-regalGold-100'
          : 'text-[#78716c] dark:text-regalGold-300/75 hover:text-[#1c1917]'
      }`}
    >
      <Icon className="w-3.5 h-3.5" /> {label}
    </button>
  );
  return (
    <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
      {option('ADMIN', 'مشرف', Users)}
      {option('CO_FOUNDER', 'مساعد مؤسس', Shield)}
    </div>
  );
}

function PermissionSwitch({
  title,
  subtitle,
  checked,
  onChange,
  dataAttr,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  dataAttr?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-3 p-3 bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 cursor-pointer">
      <span className="flex flex-col text-right">
        <span className="text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100">{title}</span>
        <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">{subtitle}</span>
      </span>
      <button
        type="button"
        role="switch"
        data-permission-switch={dataAttr}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-[42px] h-6 rounded-xl transition-colors shrink-0 cursor-pointer ${checked ? 'bg-[#064e3b] dark:bg-holyEmerald-600' : 'bg-[#d6d3d1] dark:bg-obsidian-700'}`}
      >
        <span
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-xs transition-all"
          style={checked ? { left: 2 } : { right: 2 }}
        />
      </button>
    </label>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

/** What the founder typed for a code's life. */
export interface CodeLife { amount: string; unit: 'hour' | 'day' }
const A_DAY: CodeLife = { amount: '24', unit: 'hour' };
const codeHoursOf = (life: CodeLife): number => Number(life.amount || NaN) * (life.unit === 'day' ? 24 : 1);

export function CodeLifePicker({ value, onChange }: { value: CodeLife; onChange: (value: CodeLife) => void }) {
  const wrong = !isCodeHours(codeHoursOf(value));
  return (
    <div data-code-life className="p-3 bg-[#faf8f2] dark:bg-obsidian-850 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100">مدة رمز التفعيل</span>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            inputMode="numeric"
            aria-label="مدة رمز التفعيل"
            aria-invalid={wrong}
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, 3) })}
            className={`w-14 h-10 text-center rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] outline-none text-sm font-bold text-[#1c1917] dark:text-regalGold-100 ${wrong ? 'border-[#b91c1c]' : 'border-[#e7e0cc] dark:border-regalGold-500/20 focus:border-[#065f46]'}`}
          />
          <div role="radiogroup" aria-label="وحدة المدة" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
            {([['hour', 'ساعة'], ['day', 'يوم']] as const).map(([unit, label]) => (
              <button
                key={unit}
                type="button"
                role="radio"
                aria-checked={value.unit === unit}
                onClick={() => onChange({ ...value, unit })}
                className={`min-h-8 px-3 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${value.unit === unit ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white' : 'text-[#78716c] dark:text-regalGold-300/75'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {wrong && <p className="mt-1.5 text-[11px] font-medium text-[#b91c1c] dark:text-rose-300">{BAD_CODE_HOURS}</p>}
    </div>
  );
}

/** The founder's alone: a co-founder who has it adds co-founders, and cannot give it. */
function AddCoFounderSwitch({ value, onChange, dataAttr }: { value: AdminPermissions; onChange: (v: AdminPermissions) => void; dataAttr: string }) {
  return (
    <PermissionSwitch
      title="السماح بإضافة مساعد مؤسس"
      subtitle="يضيف مساعد مؤسس آخر ويعطيه من الصلاحيات التي عنده. من يضيفه لا يستطيع إضافة مساعد مؤسس"
      checked={Boolean(value.admins)}
      onChange={(on) => onChange(withAddCoFounder(value, on))}
      dataAttr={dataAttr}
    />
  );
}

type ConfirmKind = 'pause' | 'resume' | 'revoke' | 'reactivate' | 'delete';
type Confirming = { kind: ConfirmKind; admin: LinkedAdmin } | null;

const CONFIRM: Record<ConfirmKind, { icon: React.ElementType; title: string; text: string; button: string; good?: boolean }> = {
  pause: { icon: Pause, title: 'إيقاف مؤقت', text: 'سيتوقف دخوله إلى لوحة الإدارة فوراً، ويبقى رمزه السري وصلاحياته محفوظة. حين تلغي الإيقاف يدخل بالرمز نفسه.', button: 'إيقاف' },
  resume: { icon: Play, title: 'إلغاء الإيقاف', text: 'سيعود دخوله إلى لوحة الإدارة فوراً برمزه السري نفسه وصلاحياته نفسها.', button: 'إلغاء الإيقاف', good: true },
  revoke: { icon: ShieldOff, title: 'سحب الصلاحية', text: 'سيفقد هذا الحساب الدخول إلى لوحة الإدارة فوراً، ويُلغى رمزه السري وأي رمز تفعيل لم يُستعمل، وتبقى بطاقته في القائمة بحالة مسحوب.', button: 'سحب' },
  reactivate: { icon: RefreshCw, title: 'رمز تفعيل جديد', text: 'سيُلغى أي رمز سابق، ويظهر لك رمز تفعيل جديد بالمدة التي تحددها.', button: 'إنشاء الرمز', good: true },
  delete: { icon: Trash2, title: 'حذف المشرف', text: 'ستُسحب صلاحية هذا الحساب من لوحة الإدارة فوراً وتُحذف بطاقته نهائياً من قائمة المشرفين والصلاحيات.', button: 'حذف نهائياً' },
};

export default function AdminPermissionsPanel({ token, isFounder = true, granter }: {
  token: string; isFounder?: boolean;
  /** The co-founder looking at it, with what they have themselves. */
  granter?: PermissionHolder;
}) {
  const addsCoFounders = isFounder || Boolean(granter && canAddCoFounder(granter));
  const canGiveUsers = isFounder || Boolean(granter?.canManageUsers);
  const [admins, setAdmins] = useState<LinkedAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [role, setRole] = useState<GrantRole>('ADMIN');
  const [manageUsers, setManageUsers] = useState(false);
  const [addAdmins, setAddAdmins] = useState(false);
  const [permissions, setPermissions] = useState<AdminPermissions>({});
  /** SQL 28 has run on the server. */
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [granting, setGranting] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);

  const [codeInfo, setCodeInfo] = useState<ActivationCodeInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<LinkedAdmin | null>(null);
  const [editRole, setEditRole] = useState<GrantRole>('ADMIN');
  const [editManage, setEditManage] = useState(false);
  const [editAddAdmins, setEditAddAdmins] = useState(false);
  const [editPermissions, setEditPermissions] = useState<AdminPermissions>({});
  const [codeLife, setCodeLife] = useState<CodeLife>(A_DAY);
  const [newCodeLife, setNewCodeLife] = useState<CodeLife>(A_DAY);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const data = await adminCall(token, 'GET', 'linked-admins');
      setAdmins(Array.isArray(data?.admins) ? data.admins : []);
      setPermissionsReady(data?.permissionsReady === true);
    } catch (err: any) {
      setListError(err instanceof TypeError ? NETWORK_ERROR : err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const labelOf = (a: { playerName?: string | null; playerUsername?: string | null }) =>
    [a.playerName, a.playerUsername ? `@${a.playerUsername}` : null].filter(Boolean).join(' · ');

  const showCode = (info: ActivationCodeInfo) => {
    setNotice(null);
    setCopied(false);
    setCodeInfo(info);
  };

  const closeCode = () => {
    setCodeInfo(null);
    setCopied(false);
  };

  const copyCode = async () => {
    if (!codeInfo) return;
    try {
      await navigator.clipboard.writeText(codeInfo.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const submitGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cleanGrantUsername(username);
    if (!clean) {
      setGrantError('اكتب اسم المستخدم');
      return;
    }
    setGranting(true);
    setGrantError(null);
    setNotice(null);
    try {
      const effectiveRole: GrantRole = addsCoFounders ? role : 'ADMIN';
      const toCoFounder = effectiveRole === 'CO_FOUNDER';
      const data = await adminCall(token, 'POST', 'grant-admin', {
        username: clean,
        role: effectiveRole,
        canManageUsers: toCoFounder && manageUsers,
        ...(toCoFounder ? { canAddAdmins: addAdmins } : {}),
        ...((isFounder || toCoFounder) && permissionsReady ? { permissions } : {}),
        ...(isFounder ? { codeHours: codeHoursOf(codeLife) } : {}),
      });
      setUsername('');
      setRole('ADMIN');
      setManageUsers(false);
      setAddAdmins(false);
      setPermissions({});
      setCodeLife(A_DAY);
      showCode({
        title: 'تم منح الصلاحية',
        playerLabel: `@${data.playerUsername || clean} · ${roleLabel(data.role)}`,
        code: data.activationCode,
        expiresAt: data.activationExpiresAt
      });
      load();
    } catch (err: any) {
      setGrantError(err instanceof TypeError ? NETWORK_ERROR : err.message);
    } finally {
      setGranting(false);
    }
  };

  const openEdit = (admin: LinkedAdmin) => {
    setDialogError(null);
    setEditRole(admin.role === 'CO_FOUNDER' ? 'CO_FOUNDER' : 'ADMIN');
    setEditManage(admin.role === 'CO_FOUNDER' && !!admin.canManageUsers);
    setEditAddAdmins(admin.role === 'CO_FOUNDER' && !!admin.canAddAdmins);
    setEditPermissions(admin.permissions ?? {});
    setEditing(admin);
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusyId(editing.adminId);
    setDialogError(null);
    try {
      await adminCall(token, 'POST', 'set-admin-permissions', {
        adminId: editing.adminId,
        role: editRole,
        canManageUsers: editRole === 'CO_FOUNDER' && editManage,
        canAddAdmins: editRole === 'CO_FOUNDER' && editAddAdmins,
        ...(permissionsReady ? { permissions: editPermissions } : {}),
      });
      setNotice(`تم تعديل صلاحيات ${labelOf(editing)}`);
      setEditing(null);
      load();
    } catch (err: any) {
      setDialogError(err instanceof TypeError ? NETWORK_ERROR : err.message);
    } finally {
      setBusyId(null);
    }
  };

  const runConfirmed = async () => {
    if (!confirming) return;
    const { kind, admin } = confirming;
    setBusyId(admin.adminId);
    setDialogError(null);
    try {
      if (kind === 'pause' || kind === 'resume') {
        await adminCall(token, 'POST', 'pause-admin', { adminId: admin.adminId, paused: kind === 'pause' });
        setNotice(kind === 'pause' ? `تم إيقاف ${labelOf(admin)} مؤقتاً` : `عاد دخول ${labelOf(admin)} بالرمز نفسه`);
        setConfirming(null);
      } else if (kind === 'revoke') {
        await adminCall(token, 'POST', 'revoke-admin', { adminId: admin.adminId });
        setNotice(`تم سحب صلاحية ${labelOf(admin)}`);
        setConfirming(null);
      } else if (kind === 'delete') {
        await adminCall(token, 'POST', 'revoke-admin', { adminId: admin.adminId, remove: true });
        setNotice(`تم سحب صلاحية ${labelOf(admin)} وحذف بطاقته`);
        setAdmins((prev) => prev.filter((item) => item.adminId !== admin.adminId));
        setConfirming(null);
      } else {
        const data = await adminCall(token, 'POST', 'reactivate-admin', { adminId: admin.adminId, codeHours: codeHoursOf(newCodeLife) });
        setConfirming(null);
        showCode({
          title: 'رمز تفعيل جديد',
          playerLabel: `${labelOf(admin)} · ${roleLabel(admin.role)}`,
          code: data.activationCode,
          expiresAt: data.activationExpiresAt
        });
      }
      load();
    } catch (err: any) {
      setDialogError(err instanceof TypeError ? NETWORK_ERROR : err.message);
    } finally {
      setBusyId(null);
    }
  };

  const input = 'w-full px-3.5 py-2.5 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 focus:bg-white dark:focus:bg-obsidian-900 transition-colors font-medium text-sm text-[#1c1917] dark:text-regalGold-100';

  return (
    <section className="space-y-3.5" data-admin-permissions>
      {/* Grant form */}
      <form onSubmit={submitGrant} className="bg-white dark:bg-obsidian-900 p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-[36px] h-[36px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
            <UserPlus className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[15px]">
              {isFounder ? 'منح صلاحية إدارة للاعب' : addsCoFounders ? 'إضافة مشرف أو مساعد مؤسس' : 'إضافة مشرف جديد'}
            </h3>
            <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
              {isFounder
                ? 'يدخل صاحب الحساب لوحة الإدارة من حسابه في اللعبة بعد التفعيل'
                : addsCoFounders ? 'تعطيه من الصلاحيات التي عندك فقط. يدخل بعد تفعيل حسابه'
                : 'بصلاحيتك يمكنك إضافة مشرفين جدد فقط؛ يدخل المشرف بعد تفعيل حسابه'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="grant-username" className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mr-0.5">اسم المستخدم</label>
            <input
              id="grant-username"
              type="text"
              value={username}
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => { setUsername(e.target.value); setGrantError(null); }}
              placeholder="@username"
              className={`${input} font-mono text-left`}
            />
          </div>

          <div className="space-y-1">
            <span className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mr-0.5">الدور</span>
            {addsCoFounders ? (
              <RolePicker
                role={role}
                onChange={(r) => {
                  setRole(r);
                  if (r !== 'CO_FOUNDER') {
                    setManageUsers(false);
                    setAddAdmins(false);
                    setPermissions((p) => withAddCoFounder(p, false));
                  }
                }}
              />
            ) : (
              <div
                data-locked-role-admin
                className="py-2.5 px-3 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center gap-1.5"
              >
                <Users className="w-3.5 h-3.5" /> مشرف فقط
              </div>
            )}
          </div>
        </div>

        {addsCoFounders && role === 'CO_FOUNDER' && (
          <div className="space-y-2">
            {canGiveUsers && <PermissionSwitch
              title="إدارة المستخدمين"
              subtitle="تعديل اللاعبين وحظرهم وحذفهم"
              checked={manageUsers}
              onChange={setManageUsers}
              dataAttr="manage-users"
            />}
            <PermissionSwitch
              title="منح صلاحية المشرفين (إدارة المشرفين والصلاحيات)"
              subtitle="تظهر له واجهة إدارة المشرفين والصلاحيات لإضافة مشرفين"
              checked={addAdmins}
              onChange={(on) => { setAddAdmins(on); if (!on) setPermissions((p) => withAddCoFounder(p, false)); }}
              dataAttr="add-admins"
            />
            {isFounder && permissionsReady && addAdmins && <AddCoFounderSwitch value={permissions} onChange={setPermissions} dataAttr="add-co-founders" />}
          </div>
        )}
        {isFounder && permissionsReady && <PermissionEditor role={role} manageUsers={manageUsers} value={permissions} onChange={setPermissions} />}
        {!isFounder && granter && addsCoFounders && role === 'CO_FOUNDER' && permissionsReady && (
          <PermissionEditor role={role} manageUsers={manageUsers} value={permissions} onChange={setPermissions} allowed={(section, item) => can(granter, section, item)} />
        )}
        {isFounder && <CodeLifePicker value={codeLife} onChange={setCodeLife} />}

        {grantError && (
          <div role="alert" className="flex items-start gap-2 bg-[#fee2e2]/70 dark:bg-rose-500/15 border-[0.5px] border-[#fecaca] dark:border-rose-500/30 text-[#b91c1c] dark:text-rose-300 rounded-xl p-3 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{grantError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={granting || !cleanGrantUsername(username) || !isCodeHours(codeHoursOf(codeLife))}
          className="w-full sm:w-auto sm:min-w-[140px] flex items-center justify-center gap-2 py-2.5 px-6 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white rounded-xl font-bold text-[13px] active:scale-[0.98] transition-colors disabled:opacity-50 cursor-pointer"
        >
          {granting ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
          منح
        </button>
      </form>

      {/* Linked admins */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 px-1.5">
          <h3 className="text-xs text-[#78716c] dark:text-regalGold-300/75 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" /> المشرفون المرتبطون بحسابات اللعب
          </h3>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            aria-label="تحديث القائمة"
            className="w-8 h-8 flex items-center justify-center text-[#78716c] hover:text-[#064e3b] hover:bg-white dark:hover:bg-obsidian-900 rounded-xl border-[0.5px] border-transparent hover:border-[#e7e0cc] transition-colors disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {notice && (
          <div role="status" className="flex items-center gap-2 bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 text-[#065f46] dark:text-holyEmerald-300 rounded-xl p-3 text-xs font-medium">
            <Check className="w-4 h-4 shrink-0" /> <span className="flex-1">{notice}</span>
            <button type="button" aria-label="إخفاء" onClick={() => setNotice(null)} className="p-1 rounded-lg hover:bg-white/40 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {loading && admins.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-[#78716c] text-xs bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
            <Loader2 className="w-4 h-4 animate-spin" /> جاري تحميل المشرفين...
          </div>
        ) : listError ? (
          <div role="alert" className="py-8 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#fecaca] space-y-3">
            <AlertCircle className="w-7 h-7 text-[#b91c1c] mx-auto" />
            <p className="text-sm font-bold text-[#b91c1c]">{listError}</p>
            <button type="button" onClick={load} className="px-4 py-2 rounded-xl bg-[#064e3b] text-white text-xs font-bold cursor-pointer">إعادة المحاولة</button>
          </div>
        ) : admins.length === 0 ? (
          <div className="py-10 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
            <Users className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
            <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا يوجد مشرفون مرتبطون بعد</p>
            <p className="text-[11px] text-[#78716c] mt-1">امنح الصلاحية لحساب لاعب من النموذج أعلاه</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {admins.map((a) => (
              <LinkedAdminCard
                key={a.adminId}
                admin={a}
                busy={busyId === a.adminId}
                readOnly={!isFounder}
                onEdit={openEdit}
                onPause={(admin) => { setDialogError(null); setConfirming({ kind: 'pause', admin }); }}
                onResume={(admin) => { setDialogError(null); setConfirming({ kind: 'resume', admin }); }}
                onRevoke={(admin) => { setDialogError(null); setConfirming({ kind: 'revoke', admin }); }}
                onReactivate={(admin) => { setDialogError(null); setNewCodeLife(A_DAY); setConfirming({ kind: 'reactivate', admin }); }}
                onDelete={(admin) => { setDialogError(null); setConfirming({ kind: 'delete', admin }); }}
              />
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {codeInfo && (
          <ModalShell label="رمز التفعيل" onClose={closeCode}>
            <ActivationCodeView info={codeInfo} copied={copied} onCopy={copyCode} onClose={closeCode} />
          </ModalShell>
        )}

        {editing && (
          <ModalShell label="تعديل الصلاحيات" onClose={busyId ? undefined : () => setEditing(null)}>
            <div className="space-y-4">
              <div className="pl-8">
                <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[15px]">تعديل الصلاحيات</h4>
                <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">{labelOf(editing)}</p>
              </div>
              <RolePicker
                role={editRole}
                onChange={(r) => {
                  setEditRole(r);
                  if (r !== 'CO_FOUNDER') {
                    setEditManage(false);
                    setEditAddAdmins(false);
                    setEditPermissions((p) => withAddCoFounder(p, false));
                  }
                }}
              />
              {editRole === 'CO_FOUNDER' && (
                <div className="space-y-2">
                  <PermissionSwitch
                    title="إدارة المستخدمين"
                    subtitle="تعديل اللاعبين وحظرهم وحذفهم"
                    checked={editManage}
                    onChange={setEditManage}
                    dataAttr="edit-manage-users"
                  />
                  <PermissionSwitch
                    title="منح صلاحية المشرفين (إدارة المشرفين والصلاحيات)"
                    subtitle="تظهر له واجهة إدارة المشرفين والصلاحيات لإضافة مشرفين"
                    checked={editAddAdmins}
                    onChange={(on) => { setEditAddAdmins(on); if (!on) setEditPermissions((p) => withAddCoFounder(p, false)); }}
                    dataAttr="edit-add-admins"
                  />
                  {permissionsReady && editAddAdmins && <AddCoFounderSwitch value={editPermissions} onChange={setEditPermissions} dataAttr="edit-add-co-founders" />}
                </div>
              )}
              {permissionsReady
                ? <PermissionEditor role={editRole} manageUsers={editManage} value={editPermissions} onChange={setEditPermissions} />
                : <p className="text-[11px] text-[#92400e] dark:text-regalGold-300">تخصيص كل قسم يظهر هنا بعد تشغيل ملف 28-admin-permissions.sql</p>}
              {dialogError && <p role="alert" className="text-xs font-medium text-[#b91c1c]">{dialogError}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  disabled={busyId !== null}
                  className="py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 font-bold text-xs hover:bg-[#f5f5f4] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={saveEdit}
                  disabled={busyId !== null}
                  className="py-2.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {busyId !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} حفظ
                </button>
              </div>
            </div>
          </ModalShell>
        )}

        {confirming && (
          <ModalShell label="تأكيد" onClose={busyId ? undefined : () => setConfirming(null)}>
            <div className="space-y-4">
              <div className="flex items-center gap-3 pl-8">
                <div className={`w-[38px] h-[38px] rounded-[11px] flex items-center justify-center shrink-0 ${CONFIRM[confirming.kind].good ? 'bg-[#d1fae5] text-[#065f46]' : 'bg-[#fee2e2] text-[#b91c1c]'}`}>
                  {React.createElement(CONFIRM[confirming.kind].icon, { className: 'w-[18px] h-[18px]' })}
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-[#1c1917] dark:text-regalGold-100 text-[15px]">
                    {CONFIRM[confirming.kind].title}
                  </h4>
                  <p className="text-[11px] text-[#78716c] truncate">{labelOf(confirming.admin)}</p>
                </div>
              </div>
              <p className="text-xs sm:text-[13px] text-[#57534e] dark:text-regalGold-200 leading-relaxed">
                {CONFIRM[confirming.kind].text}
              </p>
              {confirming.kind === 'reactivate' && <CodeLifePicker value={newCodeLife} onChange={setNewCodeLife} />}
              {dialogError && <p role="alert" className="text-xs font-medium text-[#b91c1c]">{dialogError}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  disabled={busyId !== null}
                  className="py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 font-bold text-xs hover:bg-[#f5f5f4] disabled:opacity-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={runConfirmed}
                  disabled={busyId !== null || (confirming.kind === 'reactivate' && !isCodeHours(codeHoursOf(newCodeLife)))}
                  className={`py-2.5 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                    CONFIRM[confirming.kind].good ? 'bg-[#064e3b] hover:bg-[#053e2f]' : 'bg-[#b91c1c] hover:bg-[#991b1b]'
                  }`}
                >
                  {busyId !== null && <Loader2 className="w-4 h-4 animate-spin" />}
                  {CONFIRM[confirming.kind].button}
                </button>
              </div>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </section>
  );
}
