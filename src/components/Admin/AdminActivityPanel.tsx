import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpLeft,
  Clock,
  Crown,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Users,
  X
} from 'lucide-react';
import { resolveActivityNavigationTarget } from '../../lib/adminActivityNavigation';

export interface AdminActivityDiff {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface AdminActivityLogItem {
  id: string | number;
  actorAdminId: number | null;
  actorPlayerId: number | null;
  actorName: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  summary: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  details: {
    changes?: AdminActivityDiff[];
    [key: string]: unknown;
  } | null;
  createdAt: string;
}

const ROLE_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  { id: 'CO_FOUNDER', label: 'مساعد مؤسس' },
  { id: 'ADMIN', label: 'مشرف' },
  { id: 'FOUNDER', label: 'المؤسس' },
];

function roleBadgeText(role: string): string {
  if (role === 'FOUNDER') return 'المؤسس';
  if (role === 'CO_FOUNDER') return 'مساعد مؤسس';
  if (role === 'SYSTEM') return 'تلقائي';
  return 'مشرف';
}

function roleBadgeStyle(role: string): string {
  if (role === 'FOUNDER') {
    return 'bg-[#fef3c7] text-[#92400e] border-[#fde68a] dark:bg-regalGold-500/15 dark:text-regalGold-300 dark:border-regalGold-500/30';
  }
  if (role === 'CO_FOUNDER') {
    return 'bg-[#dbeafe] text-[#1e3a8a] border-[#bfdbfe] dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30';
  }
  return 'bg-[#d1fae5] text-[#065f46] border-[#a7f3d0] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-300 dark:border-holyEmerald-500/30';
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function ActivityLogCard({
  entry,
  onNavigate,
}: {
  entry: AdminActivityLogItem;
  onNavigate?: (entry: AdminActivityLogItem) => void;
}) {
  const Icon = entry.actorRole === 'FOUNDER' ? Crown : entry.actorRole === 'CO_FOUNDER' ? Shield : Users;
  const changes = Array.isArray(entry.details?.changes) ? entry.details!.changes! : [];
  const navTarget = resolveActivityNavigationTarget(entry);
  const clickable = Boolean(navTarget && onNavigate);

  const handleActivate = () => {
    if (clickable) onNavigate!(entry);
  };

  return (
    <div
      data-activity-item={entry.id}
      data-activity-clickable={clickable ? 'true' : undefined}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? handleActivate : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleActivate();
              }
            }
          : undefined
      }
      className={`bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5 transition-all ${
        clickable
          ? 'cursor-pointer hover:border-[#064e3b] dark:hover:border-holyEmerald-400 hover:shadow-sm active:scale-[0.995]'
          : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border-[0.5px] ${roleBadgeStyle(entry.actorRole)}`}>
            <Icon className="w-3 h-3" />
            <span>{roleBadgeText(entry.actorRole)}</span>
          </span>
          <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
            {entry.actorName || 'غير معروف'}
          </span>
          {entry.actorUsername && (
            <span className="text-[11px] font-mono text-[#78716c] dark:text-regalGold-300/75" dir="ltr">
              @{entry.actorUsername}
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-[11px] text-[#78716c] dark:text-regalGold-300/75 shrink-0">
          <Clock className="w-3 h-3" />
          <span>{formatTime(entry.createdAt)}</span>
        </span>
      </div>

      <p className="text-xs sm:text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100 leading-relaxed">
        {entry.summary}
      </p>

      {changes.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {changes.map((c, idx) => (
            <span
              key={`${c.field}-${idx}`}
              className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200"
            >
              <span className="font-bold text-[#1c1917] dark:text-regalGold-100">{c.label}:</span>
              <span className="line-through text-[#b91c1c] dark:text-rose-400 tabular-nums">{c.from}</span>
              <span>←</span>
              <span className="font-bold text-[#065f46] dark:text-emerald-400 tabular-nums">{c.to}</span>
            </span>
          ))}
        </div>
      )}

      {clickable && (
        <div className="flex justify-end pt-0.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#064e3b] dark:text-holyEmerald-300">
            <span>الانتقال إلى العنصر</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </span>
        </div>
      )}
    </div>
  );
}

export default function AdminActivityPanel({
  token,
  onNavigateEntry,
}: {
  token: string;
  onNavigateEntry?: (entry: AdminActivityLogItem) => void;
}) {
  const [logs, setLogs] = useState<AdminActivityLogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=activity-log', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحميل سجل النشاط');
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل سجل النشاط');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (roleFilter !== 'ALL' && item.actorRole !== roleFilter) return false;
      if (!q) return true;
      const hay = [
        item.actorName,
        item.actorUsername,
        roleBadgeText(item.actorRole),
        item.summary,
        item.targetName || '',
        item.targetId || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [logs, roleFilter, search]);

  return (
    <div className="space-y-3.5" data-activity-panel>
      {/* Header */}
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
              <Activity className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
                سجل نشاط الإدارة والمشرفين
              </h3>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">
                متابعة كافة الإضافات والتعديلات والحظر وتغييرات النقاط لحظة بلحظة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث السجل"
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Search & Role Filters */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#78716c]" />
            <input
              type="text"
              data-activity-search
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم المساعد أو المشرف أو اللاعب أو التعديل..."
              className="w-full pr-9 pl-8 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs sm:text-sm font-medium text-[#1c1917] dark:text-regalGold-100 placeholder:text-[#a8a29e] outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78716c] hover:text-[#1c1917] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {ROLE_FILTERS.map((f) => {
              const active = roleFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoleFilter(f.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
                      : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && logs.length === 0 ? (
        <div className="py-12 flex items-center justify-center gap-2 text-[#78716c] bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>جاري تحميل سجل النشاط...</span>
        </div>
      ) : filteredLogs.length === 0 && !error ? (
        <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
          <Activity className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">
            {logs.length === 0 ? 'لا توجد نشاطات مسجلة حتى الآن' : 'لا توجد نتائج مطابقة للبحث'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredLogs.map((entry) => (
            <ActivityLogCard key={entry.id} entry={entry} onNavigate={onNavigateEntry} />
          ))}
        </div>
      )}
    </div>
  );
}
