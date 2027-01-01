import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { ACTIVITY_SECTIONS } from '../../../api/_lib/adminActivitySections';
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

/** GET ?action=activity-log&view=people */
export interface ActivityPerson { key: string; name: string; username: string; role: string; former?: boolean }

export type ActivityPeriod = 'all' | 'today' | '7' | '30' | 'day';
const PERIODS: ReadonlyArray<{ id: ActivityPeriod; label: string }> = [
  { id: 'all', label: 'كل الأوقات' },
  { id: 'today', label: 'اليوم' },
  { id: '7', label: 'آخر 7 أيام' },
  { id: '30', label: 'آخر 30 يوماً' },
  { id: 'day', label: 'يوم محدد' },
];

/** The days of the device, as times for the server. to is the first moment after the last day. */
export function periodRange(period: ActivityPeriod, day: string, now: Date = new Date()): { from?: string; to?: string } {
  const midnight = (y: number, m: number, d: number) => new Date(y, m, d).toISOString();
  if (period === 'day') {
    const [y, m, d] = day.split('-').map(Number);
    return y && m && d ? { from: midnight(y, m - 1, d), to: midnight(y, m - 1, d + 1) } : {};
  }
  if (period === 'all') return {};
  const back = period === 'today' ? 0 : Number(period) - 1;
  return { from: midnight(now.getFullYear(), now.getMonth(), now.getDate() - back) };
}

const personLabel = (p: ActivityPerson): string => `${p.name}${p.username ? ` (@${p.username})` : ''} - ${p.former ? 'سابق' : roleBadgeText(p.role)}`;

const SELECT = 'w-full px-3 py-2 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs sm:text-sm font-medium text-[#1c1917] dark:text-regalGold-100 outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400';

export default function AdminActivityPanel({
  token,
  onNavigateEntry,
}: {
  token: string;
  onNavigateEntry?: (entry: AdminActivityLogItem) => void;
}) {
  const [logs, setLogs] = useState<AdminActivityLogItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<ActivityPerson[]>([]);
  const [peopleFailed, setPeopleFailed] = useState<boolean>(false);
  const [person, setPerson] = useState<string>('');
  const [section, setSection] = useState<string>('');
  const [period, setPeriod] = useState<ActivityPeriod>('all');
  const [day, setDay] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  /** What was typed, once the typing stops. */
  const [wanted, setWanted] = useState<string>('');

  useEffect(() => {
    const timer = window.setTimeout(() => setWanted(search.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [search]);

  const get = useCallback(async (query: Record<string, string>) => {
    const res = await fetch(`/api/admin?${new URLSearchParams({ action: 'activity-log', ...query })}`, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || 'تعذر تحميل سجل النشاط');
    return data;
  }, [token]);

  /** The last request: an answer to earlier filters that comes late is dropped. */
  const turn = useRef(0);
  const load = useCallback(async (before?: string) => {
    const mine = ++turn.current;
    if (before) setLoadingMore(true);
    else { setLoading(true); setLoadingMore(false); }
    setError(null);
    try {
      const data = await get({
        paged: '1',
        ...(person ? { person } : {}),
        ...(section ? { section } : {}),
        ...(roleFilter !== 'ALL' ? { role: roleFilter } : {}),
        ...(wanted ? { search: wanted } : {}),
        ...periodRange(period, day),
        ...(before ? { before } : {}),
      });
      if (mine !== turn.current) return;
      const page: AdminActivityLogItem[] = Array.isArray(data.logs) ? data.logs : [];
      setLogs((prev) => (before ? [...prev, ...page] : page));
      setNext(data.next ?? null);
    } catch (e: any) {
      if (mine !== turn.current) return;
      // The entries of the filters before these are not an answer to these
      if (!before) { setLogs([]); setNext(null); }
      setError(e?.message || 'تعذر تحميل سجل النشاط');
    } finally {
      if (mine === turn.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [get, person, section, roleFilter, wanted, period, day]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadPeople = useCallback(async () => {
    try {
      const data = await get({ view: 'people' });
      setPeople(Array.isArray(data.people) ? data.people : []);
      setPeopleFailed(false);
    } catch { setPeopleFailed(true); }
  }, [get]);
  useEffect(() => {
    void loadPeople();
  }, [loadPeople]);

  const filtering = Boolean(person || section || wanted || period !== 'all' || roleFilter !== 'ALL');
  const clear = () => { setPerson(''); setSection(''); setPeriod('all'); setDay(''); setRoleFilter('ALL'); setSearch(''); setWanted(''); };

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
            onClick={() => { void load(); void loadPeople(); }}
            disabled={loading}
            aria-label="تحديث السجل"
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* One person, one section, a time: all of it over the whole log, by the server */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select data-activity-person aria-label="الشخص" value={person} onChange={(e) => setPerson(e.target.value)} className={SELECT}>
            <option value="">كل الأشخاص</option>
            {people.map((p) => <option key={p.key} value={p.key}>{personLabel(p)}</option>)}
          </select>
          <select data-activity-section aria-label="القسم" value={section} onChange={(e) => setSection(e.target.value)} className={SELECT}>
            <option value="">كل الأقسام</option>
            {ACTIVITY_SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select data-activity-period aria-label="الوقت" value={period} onChange={(e) => setPeriod(e.target.value as ActivityPeriod)} className={SELECT}>
            {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        {period === 'day' && (
          <input type="date" data-activity-day aria-label="اختر اليوم" value={day} onChange={(e) => setDay(e.target.value)} className={SELECT} />
        )}
        {peopleFailed && <p role="alert" className="text-[11px] font-medium text-[#b91c1c] dark:text-rose-300">تعذر تحميل قائمة الأشخاص. اضغط زر التحديث.</p>}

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

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-[#78716c] bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>جاري تحميل سجل النشاط...</span>
        </div>
      ) : logs.length === 0 ? (error ? null : (
        <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
          <Activity className="w-8 h-8 text-[#a8a29e] mx-auto mb-2" />
          <p className="text-[#57534e] dark:text-regalGold-200 font-bold text-sm">
            {filtering ? 'لا توجد نشاطات بهذا الاختيار' : 'لا توجد نشاطات مسجلة حتى الآن'}
          </p>
          {filtering && <button type="button" onClick={clear} className="mt-3 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#064e3b] dark:bg-holyEmerald-600 text-white cursor-pointer">مسح التصفية</button>}
        </div>
      )) : (
        <div className="space-y-2.5">
          {logs.map((entry) => (
            <ActivityLogCard key={entry.id} entry={entry} onNavigate={onNavigateEntry} />
          ))}
          {next && (
            <button
              type="button"
              data-activity-more
              disabled={loadingMore}
              onClick={() => void load(next)}
              className="w-full py-2.5 rounded-xl text-xs font-bold bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#064e3b] dark:text-holyEmerald-300 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>تحميل المزيد</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
