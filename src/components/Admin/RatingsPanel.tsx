/**
 * Admin dashboard, "التقييم والملاحظات": player app ratings (1-5 stars) and feedback notes.
 * Server: api/admin.ts action 'ratings' (GET list + stats + new count, POST {ratingId, status}).
 * Loads once when the tab opens and on "تحديث".
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, MessageSquare, RefreshCw, Star, User } from 'lucide-react';
import { RATING_LABELS } from '../../lib/userPreferences';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';

export interface AdminRatingPlayer {
  id: number;
  name: string;
  username: string;
}

export interface AdminAppRating {
  id: string;
  rating: number;
  note: string | null;
  status: 'new' | 'reviewed';
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  player: AdminRatingPlayer | null;
}

export interface RatingsSummary {
  totalCount: number;
  newCount: number;
  notesCount: number;
  averageRating: number;
  distribution: Record<number, number>;
}

export type RatingFilter = 'all' | 'new' | 'with_notes';

export const RATING_STATUS_LABELS: Record<string, string> = {
  new: 'جديد',
  reviewed: 'تمت المراجعة',
};

const STATUS_CLASS: Record<string, string> = {
  new: 'bg-[#fef3c7] text-[#92400e] dark:bg-regalGold-500/15 dark:text-regalGold-300',
  reviewed: 'bg-[#d1fae5] text-[#065f46] dark:bg-holyEmerald-500/15 dark:text-holyEmerald-400',
};

const at = (u?: string | null) => {
  const s = String(u || '').trim().replace(/^@+/, '');
  return s ? `@${s}` : '';
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function filterRatings(
  ratings: ReadonlyArray<AdminAppRating>,
  filter: RatingFilter,
  starFilter: number | null
): AdminAppRating[] {
  return ratings.filter((r) => {
    if (filter === 'new' && r.status !== 'new') return false;
    if (filter === 'with_notes' && !(typeof r.note === 'string' && r.note.trim())) return false;
    if (starFilter !== null && Math.round(r.rating) !== starFilter) return false;
    return true;
  });
}

export function RatingsSummaryCard({
  summary,
  starFilter,
  onSelectStar,
}: {
  summary: RatingsSummary;
  starFilter: number | null;
  onSelectStar: (star: number | null) => void;
}) {
  const total = Math.max(0, summary.totalCount);
  const roundedAvg = Math.round(summary.averageRating);

  return (
    <div
      data-ratings-summary
      className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 grid grid-cols-1 md:grid-cols-12 gap-4 items-center"
    >
      <div className="md:col-span-5 flex flex-col items-center md:items-start text-center md:text-right gap-2 md:border-l-[0.5px] md:border-[#efeae0] md:dark:border-regalGold-500/15 md:pl-4">
        <div className="flex items-baseline gap-2">
          <span data-ratings-average className="text-3xl font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums">
            {total > 0 ? summary.averageRating.toFixed(1) : '0.0'}
          </span>
          <span className="text-xs font-medium text-[#78716c] dark:text-regalGold-300/75">من 5</span>
        </div>
        <div className="flex items-center gap-1" dir="ltr" aria-label={`متوسط التقييم ${summary.averageRating} من 5`}>
          {[1, 2, 3, 4, 5].map((star) => (
            <Star
              key={star}
              aria-hidden="true"
              className={`w-4 h-4 ${
                star <= roundedAvg
                  ? 'text-[#d97706] fill-[#f59e0b]'
                  : 'text-[#d6d3d1] dark:text-obsidian-700'
              }`}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-[11px] text-[#78716c] dark:text-regalGold-300/75">
          <span>
            إجمالي التقييمات: <strong className="text-[#1c1917] dark:text-regalGold-100 tabular-nums">{total}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            بملاحظات: <strong className="text-[#1c1917] dark:text-regalGold-100 tabular-nums">{summary.notesCount}</strong>
          </span>
        </div>
      </div>

      <div className="md:col-span-7 space-y-1.5">
        {[5, 4, 3, 2, 1].map((star) => {
          const count = summary.distribution[star] || 0;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          const isSelected = starFilter === star;
          return (
            <button
              key={star}
              type="button"
              onClick={() => onSelectStar(isSelected ? null : star)}
              aria-pressed={isSelected}
              data-rating-star-bar={star}
              className={`w-full flex items-center gap-2.5 px-2 py-1 rounded-lg text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#fef3c7]/80 dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-200 font-bold'
                  : 'hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#57534e] dark:text-regalGold-200'
              }`}
            >
              <span className="w-12 flex items-center gap-1 shrink-0 tabular-nums">
                <Star className="w-3 h-3 text-[#d97706] fill-[#f59e0b]" aria-hidden="true" />
                <span>{star}</span>
              </span>
              <div className="flex-1 h-2 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 overflow-hidden border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <div
                  className="h-full rounded-full bg-[#f59e0b] transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-8 text-left tabular-nums text-[11px] font-bold">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function RatingCard({
  item,
  busy,
  canHandle = true,
  onMarkReviewed,
}: {
  item: AdminAppRating;
  busy: boolean;
  /** false: the founder lets this admin only read them. */
  canHandle?: boolean;
  onMarkReviewed: (r: AdminAppRating) => void;
}) {
  const playerName = item.player?.name?.trim() || 'حساب محذوف';
  const playerUsername = item.player?.username ? at(item.player.username) : '';

  return (
    <div
      data-rating-card={item.id}
      className="bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5" dir="ltr" aria-label={`تقييم ${item.rating} من 5`}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                aria-hidden="true"
                className={`w-4 h-4 ${
                  star <= item.rating
                    ? 'text-[#d97706] fill-[#f59e0b]'
                    : 'text-[#d6d3d1] dark:text-obsidian-700'
                }`}
              />
            ))}
          </div>
          <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums">
            ({item.rating}/5)
          </span>
          <span className="text-xs font-medium text-[#78716c] dark:text-regalGold-300/80">
            {RATING_LABELS[item.rating] || ''}
          </span>
        </div>
        <span
          data-rating-status={item.status}
          className={`text-[10px] px-2 py-0.5 rounded-lg font-bold ${STATUS_CLASS[item.status] || STATUS_CLASS.reviewed}`}
        >
          {RATING_STATUS_LABELS[item.status] || item.status}
        </span>
      </div>

      {item.note && (
        <div className="bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 rounded-xl p-2.5 flex items-start gap-2">
          <MessageSquare className="w-3.5 h-3.5 text-[#92400e] dark:text-regalGold-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs text-[#1c1917] dark:text-regalGold-100 leading-relaxed break-words whitespace-pre-line">
            {item.note}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#78716c] dark:text-regalGold-300/75">
        <div className="flex items-center gap-1.5 min-w-0">
          <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="text-[#1c1917] dark:text-regalGold-100 font-medium truncate">{playerName}</span>
          {playerUsername && (
            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75" dir="ltr">
              {playerUsername}
            </span>
          )}
        </div>
        <span className="text-[11px] text-[#a8a29e]">{formatTime(item.updatedAt || item.createdAt)}</span>
      </div>

      {canHandle && item.status === 'new' && (
        <div className="flex items-center gap-2 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
          <button
            type="button"
            disabled={busy}
            onClick={() => onMarkReviewed(item)}
            data-rating-action="reviewed"
            className="px-3 py-1.5 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>تمت المراجعة</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function RatingsPanel({
  token,
  canHandle = true,
  onNewCount,
}: {
  token: string;
  canHandle?: boolean;
  onNewCount?: (n: number) => void;
}) {
  const [ratings, setRatings] = useState<AdminAppRating[]>([]);
  const [summary, setSummary] = useState<RatingsSummary>({
    totalCount: 0,
    newCount: 0,
    notesCount: 0,
    averageRating: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<RatingFilter>('all');
  const [starFilter, setStarFilter] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=ratings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحميل التقييمات');

      const list: AdminAppRating[] = Array.isArray(data.ratings) ? data.ratings : [];
      const newCount = Number(data.newCount) || 0;
      setRatings(list);
      setSummary({
        totalCount: Number(data.totalCount) || list.length,
        newCount,
        notesCount: Number(data.notesCount) || 0,
        averageRating: Number(data.averageRating) || 0,
        distribution: data.distribution || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      });
      onNewCount?.(newCount);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل التقييمات');
    } finally {
      setLoading(false);
    }
    // token only: onNewCount is a setter from the dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onFocus = (e: Event) => {
      const detail = (e as CustomEvent<ActivityNavigationTarget>)?.detail;
      if (detail?.tab === 'ratings') {
        setFilter('all');
        setStarFilter(null);
      }
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, []);

  const markReviewed = async (r: AdminAppRating) => {
    setBusyId(r.id);
    setError(null);
    try {
      const res = await fetch('/api/admin?action=ratings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ratingId: r.id, status: 'reviewed' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'تعذر تحديث التقييم');

      setRatings((prev) => {
        const next = prev.map((x) =>
          x.id === r.id
            ? { ...x, status: 'reviewed' as const, reviewedAt: data.reviewedAt ?? new Date().toISOString() }
            : x
        );
        const nextNewCount = next.filter((x) => x.status === 'new').length;
        setSummary((s) => ({ ...s, newCount: nextNewCount }));
        onNewCount?.(nextNewCount);
        return next;
      });
    } catch (e: any) {
      setError(e?.message || 'تعذر تحديث التقييم');
    } finally {
      setBusyId(null);
    }
  };

  const visibleRatings = useMemo(
    () => filterRatings(ratings, filter, starFilter),
    [ratings, filter, starFilter]
  );

  return (
    <div className="space-y-3.5" data-ratings-panel>
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-[36px] h-[36px] rounded-[10px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#b45309] dark:text-regalGold-400 flex items-center justify-center shrink-0">
            <Star className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate">
              التقييم والملاحظات
            </h3>
            <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 truncate">
              تقييمات اللاعبين وملاحظاتهم حول التطبيق
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-label="تحديث"
          className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div
          role="alert"
          data-ratings-error
          className="p-3 rounded-xl bg-[#fee2e2]/70 border-[0.5px] border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && ratings.length === 0 ? (
        <div
          data-ratings-loading
          className="py-12 flex items-center justify-center text-[#78716c] bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20"
        >
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : error && ratings.length === 0 ? (
        <div
          data-ratings-error-empty
          className="py-10 px-4 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3"
        >
          <AlertCircle className="w-8 h-8 text-[#b91c1c] mx-auto" aria-hidden="true" />
          <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">تعذر عرض التقييمات</p>
          <button
            type="button"
            onClick={() => void load()}
            className="px-4 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>إعادة المحاولة</span>
          </button>
        </div>
      ) : ratings.length === 0 ? (
        <div
          data-ratings-empty
          className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20"
        >
          <Star className="w-8 h-8 text-[#d6d3d1] dark:text-obsidian-700 mx-auto mb-2" />
          <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا توجد تقييمات حتى الآن</p>
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-1">
            ستظهر هنا تقييمات وملاحظات اللاعبين بمجرد إرسالها
          </p>
        </div>
      ) : (
        <>
          <RatingsSummaryCard summary={summary} starFilter={starFilter} onSelectStar={setStarFilter} />

          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: `الكل (${ratings.length})` },
              { id: 'new', label: `جديد (${summary.newCount})` },
              { id: 'with_notes', label: `بملاحظات فقط (${summary.notesCount})` },
            ] as const).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  data-ratings-filter={tab.id}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border-[0.5px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white border-[#064e3b] dark:border-holyEmerald-600'
                      : 'bg-white dark:bg-obsidian-900 text-[#57534e] dark:text-regalGold-200 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#faf8f2]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
            {starFilter !== null && (
              <button
                type="button"
                onClick={() => setStarFilter(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#fef3c7] text-[#92400e] border-[0.5px] border-[#fde68a] cursor-pointer"
              >
                {starFilter} نجوم ×
              </button>
            )}
          </div>

          {visibleRatings.length === 0 ? (
            <div
              data-ratings-empty-filtered
              className="py-10 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20"
            >
              <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا توجد تقييمات مطابقة للفلتر</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleRatings.map((r) => (
                <RatingCard key={r.id} item={r} busy={busyId === r.id} canHandle={canHandle} onMarkReviewed={markReviewed} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
