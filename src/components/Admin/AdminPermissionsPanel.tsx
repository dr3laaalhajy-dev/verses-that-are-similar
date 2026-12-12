/**
 * "الصلاحيات" in the admin dashboard (founder only; the server checks it again on every call).
 * Grants admin rights to a player account, and manages the admins linked to players:
 * edit role, revoke, re-activate. Activation codes are shown once, in an in-app window.
 * Server: api/admin.ts (grant-admin, set-admin-permissions, revoke-admin, reactivate-admin, linked-admins).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle, Check, Clock, Copy, Crown, KeyRound, Loader2, Pencil, RefreshCw, Shield,
  ShieldCheck, ShieldOff, UserPlus, Users, X
} from 'lucide-react';

export type GrantRole = 'ADMIN' | 'CO_FOUNDER';

export interface LinkedAdmin {
  adminId: number;
  role: string;
  canManageUsers: boolean;
  playerUsername: string | null;
  playerName: string | null;
  activated: boolean;
  revoked: boolean;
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

export type AdminStatus = 'revoked' | 'active' | 'pending';

export function adminStatus(admin: Pick<LinkedAdmin, 'activated' | 'revoked'>): AdminStatus {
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
  if (hours > 0) parts.push(`${hours} ساعة`);
  if (minutes > 0) parts.push(`${minutes} دقيقة`);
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
  FOUNDER: 'bg-amber-50 text-amber-700 border-amber-200',
  CO_FOUNDER: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ADMIN: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};

export function RoleBadge({ role }: { role: string }) {
  return (
    <span data-role-badge className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${ROLE_STYLES[role] || ROLE_STYLES.ADMIN}`}>
      {roleLabel(role)}
    </span>
  );
}

export function StatusBadge({ admin, now }: { admin: LinkedAdmin; now?: number }) {
  const status = adminStatus(admin);
  if (status === 'revoked') {
    return (
      <span data-status="revoked" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black border bg-red-50 text-red-600 border-red-200">
        <ShieldOff className="w-3 h-3" /> مسحوب
      </span>
    );
  }
  if (status === 'active') {
    return (
      <span data-status="active" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black border bg-emerald-50 text-emerald-700 border-emerald-200">
        <ShieldCheck className="w-3 h-3" /> مفعّل
      </span>
    );
  }
  const remaining = formatRemaining(admin.activationExpiresAt, now);
  return (
    <span data-status="pending" className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black border bg-amber-50 text-amber-700 border-amber-200">
      <Clock className="w-3 h-3" />
      {remaining ? `بانتظار التفعيل · ${remaining}` : 'بانتظار التفعيل · انتهى الرمز'}
    </span>
  );
}

interface CardProps {
  admin: LinkedAdmin;
  busy?: boolean;
  now?: number;
  onEdit?: (admin: LinkedAdmin) => void;
  onRevoke?: (admin: LinkedAdmin) => void;
  onReactivate?: (admin: LinkedAdmin) => void;
}

export function LinkedAdminCard({ admin, busy, now, onEdit, onRevoke, onReactivate }: CardProps) {
  const isFounder = admin.role === 'FOUNDER';
  const revoked = admin.revoked;
  const Icon = isFounder ? Crown : admin.role === 'CO_FOUNDER' ? Shield : Users;
  const iconStyle = isFounder ? 'bg-amber-100 text-amber-600' : admin.role === 'CO_FOUNDER' ? 'bg-indigo-100 text-indigo-600' : 'bg-brand-emerald/10 text-brand-emerald';
  const btn = 'flex-1 min-w-[6.5rem] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-black transition-all active:scale-95 disabled:opacity-40';

  return (
    <div data-linked-admin={admin.adminId} className={`bg-white p-4 rounded-[1.5rem] border shadow-sm flex flex-col gap-3 ${revoked ? 'border-slate-200 opacity-80' : isFounder ? 'border-amber-200' : 'border-slate-200'}`}>
      <div className="flex items-start gap-3 min-w-0">
        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${iconStyle}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-black text-slate-800 text-sm truncate">{admin.playerName || admin.playerUsername || '—'}</div>
          {admin.playerUsername && (
            <div className="text-[11px] text-slate-400 font-mono font-bold truncate text-right" dir="ltr">@{admin.playerUsername}</div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            <RoleBadge role={admin.role} />
            {!isFounder && <StatusBadge admin={admin} now={now} />}
            {admin.role === 'CO_FOUNDER' && admin.canManageUsers && !revoked && (
              <span className="text-[10px] px-2 py-0.5 rounded-full font-black border bg-slate-50 text-slate-600 border-slate-200">إدارة المستخدمين</span>
            )}
          </div>
        </div>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400 shrink-0" />}
      </div>

      {!isFounder && (
        <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
          {!revoked && (
            <button type="button" data-action="edit" disabled={busy} onClick={() => onEdit?.(admin)}
              className={`${btn} bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200`}>
              <Pencil className="w-3.5 h-3.5" /> تعديل الصلاحيات
            </button>
          )}
          {!revoked && (
            <button type="button" data-action="revoke" disabled={busy} onClick={() => onRevoke?.(admin)}
              className={`${btn} bg-red-50 text-red-600 hover:bg-red-100 border border-red-100`}>
              <ShieldOff className="w-3.5 h-3.5" /> سحب الصلاحية
            </button>
          )}
          <button type="button" data-action="reactivate" disabled={busy} onClick={() => onReactivate?.(admin)}
            className={`${btn} bg-brand-emerald/10 text-brand-emerald hover:bg-brand-emerald/20 border border-brand-emerald/20`}>
            <RefreshCw className="w-3.5 h-3.5" /> إعادة التفعيل
          </button>
        </div>
      )}
    </div>
  );
}

function ModalShell({ children, onClose, label }: { children: React.ReactNode; onClose?: () => void; label: string }) {
  return (
    <div className="fixed inset-0 z-[1000] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-label={label}>
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="relative bg-white rounded-[2rem] p-5 sm:p-6 w-full max-w-md shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto"
      >
        {onClose && (
          <button type="button" onClick={onClose} aria-label="إغلاق" className="absolute top-4 left-4 p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100">
            <X className="w-5 h-5" />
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
    <div className="space-y-4" data-activation-code-view>
      <div className="flex items-center gap-3 pl-8">
        <div className="w-11 h-11 rounded-2xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
          <KeyRound className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h4 className="font-black text-slate-800 text-base">{info.title}</h4>
          <p className="text-[11px] text-slate-400 font-bold truncate">{info.playerLabel}</p>
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-center">
        <div data-code dir="ltr" className="font-mono font-black text-3xl sm:text-4xl tracking-[0.2em] text-slate-900 select-all">{info.code}</div>
        <button type="button" onClick={onCopy}
          className="mt-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 active:scale-95 transition-all">
          {copied ? <Check className="w-3.5 h-3.5 text-brand-emerald" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'تم النسخ' : 'نسخ الرمز'}
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
        <Clock className="w-4 h-4 shrink-0" />
        <span>{formatRemaining(info.expiresAt) || 'صالح لمدة 24 ساعة'}</span>
      </div>

      <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-3 text-xs font-black leading-6">
        <AlertCircle className="w-4 h-4 shrink-0 mt-1" />
        <span>{CODE_ONCE_WARNING}</span>
      </div>

      <button type="button" onClick={onClose}
        className="w-full py-3 rounded-2xl bg-slate-900 text-white font-black text-sm hover:bg-slate-800 active:scale-95 transition-all">
        تم، أغلق
      </button>
    </div>
  );
}

function RolePicker({ role, onChange }: { role: GrantRole; onChange: (r: GrantRole) => void }) {
  const option = (value: GrantRole, label: string, Icon: typeof Users) => (
    <button type="button" aria-pressed={role === value} onClick={() => onChange(value)}
      className={`py-2.5 px-3 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2 ${
        role === value ? (value === 'CO_FOUNDER' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' : 'bg-white shadow text-slate-800') : 'text-slate-400 hover:text-slate-600'
      }`}>
      <Icon className="w-4 h-4" /> {label}
    </button>
  );
  return (
    <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-50 rounded-2xl border border-slate-200">
      {option('ADMIN', 'مشرف', Users)}
      {option('CO_FOUNDER', 'مساعد مؤسس', Shield)}
    </div>
  );
}

function ManageUsersSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-200 cursor-pointer">
      <span className="flex flex-col text-right">
        <span className="text-xs font-black text-slate-700">إدارة المستخدمين</span>
        <span className="text-[10px] text-slate-400 font-bold">تعديل اللاعبين وحظرهم وحذفهم</span>
      </span>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${checked ? 'bg-brand-emerald' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${checked ? 'left-0.5' : 'left-[1.375rem]'}`} />
      </button>
    </label>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

type Confirming = { kind: 'revoke' | 'reactivate'; admin: LinkedAdmin } | null;

export default function AdminPermissionsPanel({ token }: { token: string }) {
  const [admins, setAdmins] = useState<LinkedAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [role, setRole] = useState<GrantRole>('ADMIN');
  const [manageUsers, setManageUsers] = useState(false);
  const [granting, setGranting] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);

  const [codeInfo, setCodeInfo] = useState<ActivationCodeInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<LinkedAdmin | null>(null);
  const [editRole, setEditRole] = useState<GrantRole>('ADMIN');
  const [editManage, setEditManage] = useState(false);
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
      const data = await adminCall(token, 'POST', 'grant-admin', {
        username: clean,
        role,
        canManageUsers: role === 'CO_FOUNDER' && manageUsers
      });
      setUsername('');
      setRole('ADMIN');
      setManageUsers(false);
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
        canManageUsers: editRole === 'CO_FOUNDER' && editManage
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
      if (kind === 'revoke') {
        await adminCall(token, 'POST', 'revoke-admin', { adminId: admin.adminId });
        setNotice(`تم سحب صلاحية ${labelOf(admin)}`);
        setConfirming(null);
      } else {
        const data = await adminCall(token, 'POST', 'reactivate-admin', { adminId: admin.adminId });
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

  const input = 'w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-brand-emerald focus:bg-white transition-all font-bold text-sm';

  return (
    <section className="space-y-5" data-admin-permissions>
      {/* Grant form */}
      <form onSubmit={submitGrant} className="bg-white p-5 sm:p-6 rounded-[2rem] border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-brand-emerald/10 text-brand-emerald flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-black text-slate-800 text-base">منح صلاحية إدارة للاعب</h3>
            <p className="text-[11px] text-slate-400 font-bold">يدخل صاحب الحساب لوحة الإدارة من حسابه في اللعبة بعد التفعيل</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="grant-username" className="block text-[11px] font-black text-slate-500 mr-1">اسم المستخدم</label>
          <input id="grant-username" type="text" value={username} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false}
            onChange={(e) => { setUsername(e.target.value); setGrantError(null); }}
            placeholder="@username" className={`${input} font-mono text-left`} />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] font-black text-slate-500 mr-1">الدور</span>
          <RolePicker role={role} onChange={(r) => { setRole(r); if (r !== 'CO_FOUNDER') setManageUsers(false); }} />
        </div>

        {role === 'CO_FOUNDER' && <ManageUsersSwitch checked={manageUsers} onChange={setManageUsers} />}

        {grantError && (
          <div role="alert" className="flex items-start gap-2 bg-red-50 border border-red-100 text-red-600 rounded-2xl p-3 text-xs font-black">
            <AlertCircle className="w-4 h-4 shrink-0" /> <span>{grantError}</span>
          </div>
        )}

        <button type="submit" disabled={granting || !cleanGrantUsername(username)}
          className="w-full flex items-center justify-center gap-2 py-3.5 bg-brand-emerald text-white rounded-2xl font-black text-sm shadow-lg shadow-brand-emerald/20 hover:bg-brand-emerald/90 active:scale-95 transition-all disabled:opacity-50">
          {granting ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
          منح
        </button>
      </form>

      {/* Linked admins */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 px-1">
          <h3 className="font-black text-slate-800 text-base flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-emerald" /> المشرفون المرتبطون بحسابات اللعب
          </h3>
          <button type="button" onClick={load} disabled={loading} aria-label="تحديث القائمة"
            className="p-2.5 text-slate-400 hover:text-brand-emerald hover:bg-brand-emerald/10 rounded-xl transition-colors disabled:opacity-40">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {notice && (
          <div role="status" className="flex items-center gap-2 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-2xl p-3 text-xs font-black">
            <Check className="w-4 h-4 shrink-0" /> <span className="flex-1">{notice}</span>
            <button type="button" aria-label="إخفاء" onClick={() => setNotice(null)} className="p-1 rounded-lg hover:bg-emerald-100"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {loading && admins.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-slate-400 font-bold text-sm bg-white rounded-[1.5rem] border border-slate-200">
            <Loader2 className="w-4 h-4 animate-spin" /> جاري تحميل المشرفين...
          </div>
        ) : listError ? (
          <div role="alert" className="py-8 px-4 text-center bg-white rounded-[1.5rem] border border-red-100 space-y-3">
            <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
            <p className="text-sm font-black text-red-600">{listError}</p>
            <button type="button" onClick={load} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-black">إعادة المحاولة</button>
          </div>
        ) : admins.length === 0 ? (
          <div className="py-10 px-4 text-center bg-white rounded-[1.5rem] border border-dashed border-slate-200">
            <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-black text-slate-600">لا يوجد مشرفون مرتبطون بعد</p>
            <p className="text-[11px] font-bold text-slate-400 mt-1">امنح الصلاحية لحساب لاعب من النموذج أعلاه</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {admins.map((a) => (
              <LinkedAdminCard key={a.adminId} admin={a} busy={busyId === a.adminId}
                onEdit={openEdit}
                onRevoke={(admin) => { setDialogError(null); setConfirming({ kind: 'revoke', admin }); }}
                onReactivate={(admin) => { setDialogError(null); setConfirming({ kind: 'reactivate', admin }); }} />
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
                <h4 className="font-black text-slate-800 text-base">تعديل الصلاحيات</h4>
                <p className="text-[11px] text-slate-400 font-bold truncate">{labelOf(editing)}</p>
              </div>
              <RolePicker role={editRole} onChange={(r) => { setEditRole(r); if (r !== 'CO_FOUNDER') setEditManage(false); }} />
              {editRole === 'CO_FOUNDER' && <ManageUsersSwitch checked={editManage} onChange={setEditManage} />}
              {dialogError && <p role="alert" className="text-xs font-black text-red-600">{dialogError}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEditing(null)} disabled={busyId !== null}
                  className="py-3 rounded-2xl bg-slate-100 text-slate-600 font-black text-sm hover:bg-slate-200 disabled:opacity-50">إلغاء</button>
                <button type="button" onClick={saveEdit} disabled={busyId !== null}
                  className="py-3 rounded-2xl bg-brand-emerald text-white font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50">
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
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${confirming.kind === 'revoke' ? 'bg-red-50 text-red-500' : 'bg-brand-emerald/10 text-brand-emerald'}`}>
                  {confirming.kind === 'revoke' ? <ShieldOff className="w-5 h-5" /> : <RefreshCw className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h4 className="font-black text-slate-800 text-base">{confirming.kind === 'revoke' ? 'سحب الصلاحية' : 'إعادة التفعيل'}</h4>
                  <p className="text-[11px] text-slate-400 font-bold truncate">{labelOf(confirming.admin)}</p>
                </div>
              </div>
              <p className="text-sm font-bold text-slate-600 leading-7">
                {confirming.kind === 'revoke'
                  ? 'سيفقد هذا الحساب الدخول إلى لوحة الإدارة فوراً، ويُلغى رمزه السري وأي رمز تفعيل لم يُستعمل.'
                  : 'سيُلغى الرمز السري الحالي ويخرج من لوحة الإدارة، ويظهر لك رمز تفعيل جديد صالح لمدة 24 ساعة.'}
              </p>
              {dialogError && <p role="alert" className="text-xs font-black text-red-600">{dialogError}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setConfirming(null)} disabled={busyId !== null}
                  className="py-3 rounded-2xl bg-slate-100 text-slate-600 font-black text-sm hover:bg-slate-200 disabled:opacity-50">إلغاء</button>
                <button type="button" onClick={runConfirmed} disabled={busyId !== null}
                  className={`py-3 rounded-2xl text-white font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50 ${confirming.kind === 'revoke' ? 'bg-red-500 hover:bg-red-600' : 'bg-brand-emerald hover:bg-brand-emerald/90'}`}>
                  {busyId !== null && <Loader2 className="w-4 h-4 animate-spin" />}
                  {confirming.kind === 'revoke' ? 'سحب' : 'إعادة التفعيل'}
                </button>
              </div>
            </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </section>
  );
}
