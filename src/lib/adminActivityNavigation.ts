export type AdminNavTab =
  | 'STANDARD'
  | 'COMPLETION'
  | 'SURAH'
  | 'videos'
  | 'who_am_i'
  | 'admins'
  | 'users'
  | 'testers'
  | 'app_update'
  | 'whats_new'
  | 'notifications'
  | 'reports'
  | 'question_reports'
  | 'ratings'
  | 'activity'
  | 'groups';

export interface ActivityNavInput {
  action?: string | null;
  summary?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  targetName?: string | null;
  details?: Record<string, any> | null;
}

export interface ActivityNavigationTarget {
  tab: AdminNavTab;
  targetId: string | null;
  subMode?: 'categories' | 'questions';
  fallbackSearch?: string;
  highlightSelector: string | null;
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function inferChallengeTab(entry: ActivityNavInput): AdminNavTab {
  const detailsType = String(entry.details?.type || '').toUpperCase();
  if (detailsType === 'COMPLETION') return 'COMPLETION';
  if (detailsType === 'SURAH') return 'SURAH';
  if (detailsType === 'VIDEO') return 'videos';
  if (detailsType === 'STANDARD') return 'STANDARD';

  const summary = String(entry.summary || '');
  if (summary.includes('تكملة الآية')) return 'COMPLETION';
  if (summary.includes('اسم السورة')) return 'SURAH';
  if (summary.includes('المكتبة المرئية')) return 'videos';
  return 'STANDARD';
}

/**
 * Resolves an activity log card click into the corresponding AdminDashboard tab
 * and the DOM selector to scroll to & glow for ~3 seconds.
 */
export const ADMIN_FOCUS_EVENT = 'matin:admin-focus-target';

export function dispatchAdminFocusTarget(target: ActivityNavigationTarget): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ActivityNavigationTarget>(ADMIN_FOCUS_EVENT, { detail: target }));
}

export function resolveActivityNavigationTarget(
  entry: ActivityNavInput | null | undefined
): ActivityNavigationTarget | null {
  if (!entry) return null;
  const targetType = String(entry.targetType || '').trim();
  const targetId = entry.targetId != null && String(entry.targetId).trim() ? String(entry.targetId).trim() : null;
  const targetName = entry.targetName != null && String(entry.targetName).trim() ? String(entry.targetName).trim() : undefined;
  const escapedId = targetId ? escapeAttrValue(targetId) : null;

  switch (targetType) {
    case 'report':
      return {
        tab: 'reports',
        targetId,
        highlightSelector: escapedId ? `[data-report-card="${escapedId}"]` : null,
      };
    // What a deleted account left of a report about a child: a list of its own in the same tab
    case 'kept_evidence':
      return { tab: 'reports', targetId, highlightSelector: escapedId ? `[data-kept="${escapedId}"]` : null };
    case 'group_report':
      return {
        tab: 'groups',
        targetId,
        highlightSelector: escapedId ? `[data-group-report-card="${escapedId}"]` : null,
      };
    // Its own page is not there: the list of the reports
    case 'group':
      return { tab: 'groups', targetId: null, highlightSelector: null };
    case 'question_report':
      return {
        tab: 'question_reports',
        targetId,
        highlightSelector: escapedId ? `[data-question-report-card="${escapedId}"]` : null,
      };
    case 'player':
      return {
        tab: 'users',
        targetId,
        fallbackSearch: targetName,
        highlightSelector: escapedId ? `[data-user-item="${escapedId}"]` : null,
      };
    case 'admin':
      return {
        tab: 'admins',
        targetId,
        highlightSelector: escapedId ? `[data-linked-admin="${escapedId}"]` : null,
      };
    case 'rating':
      return {
        tab: 'ratings',
        targetId,
        highlightSelector: escapedId ? `[data-rating-card="${escapedId}"]` : null,
      };
    case 'challenge': {
      const tab = inferChallengeTab(entry);
      return {
        tab,
        targetId,
        highlightSelector: escapedId ? `[data-challenge-card="${escapedId}"]` : null,
      };
    }
    case 'who_am_i_category':
      return {
        tab: 'who_am_i',
        targetId,
        subMode: 'categories',
        highlightSelector: escapedId ? `[data-who-am-i-category="${escapedId}"]` : null,
      };
    case 'who_am_i_question':
      return {
        tab: 'who_am_i',
        targetId,
        subMode: 'questions',
        highlightSelector: escapedId ? `[data-who-am-i-question="${escapedId}"]` : null,
      };
    case 'notification':
      return {
        tab: 'notifications',
        targetId,
        highlightSelector: escapedId ? `[data-notification-history-id="${escapedId}"]` : null,
      };
    case 'whats_new':
      return {
        tab: 'whats_new',
        targetId,
        highlightSelector: escapedId ? `[data-whats-new-album="${escapedId}"]` : null,
      };
    case 'tester':
      return {
        tab: 'testers',
        targetId,
        highlightSelector: null,
      };
    case 'app_update':
      return { tab: 'app_update', targetId: null, highlightSelector: null };
    default:
      return null;
  }
}

/**
 * Finds the first visible element matching `selector` (skipping responsive hidden variants),
 * scrolls smoothly to center it in view, and applies `.admin-target-glow` for ~2.8 seconds.
 * Returns a cleanup function that cancels any pending poll or glow timer.
 */
export function scrollAndGlowAdminTarget(
  selector: string | null | undefined,
  options?: { durationMs?: number; maxWaitMs?: number }
): () => void {
  if (!selector || typeof document === 'undefined') return () => {};
  const durationMs = options?.durationMs ?? 2800;
  const maxWaitMs = options?.maxWaitMs ?? 3000;
  const startedAt = Date.now();

  let cancelled = false;
  let pollTimer: number | null = null;
  let clearTimer: number | null = null;
  let glowingEl: Element | null = null;

  const findVisibleMatch = (): Element | null => {
    const matches = document.querySelectorAll(selector);
    for (let i = 0; i < matches.length; i++) {
      const candidate = matches[i];
      const rect = candidate.getBoundingClientRect();
      if (rect.height > 0 && rect.width > 0) return candidate;
    }
    return matches[0] ?? null;
  };

  const triggerGlow = (el: Element) => {
    glowingEl = el;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      // Fallback if environment lacks smooth options
      el.scrollIntoView();
    }
    el.classList.remove('admin-target-glow');
    // Force reflow so rapid consecutive clicks restart the animation cleanly
    void (el as HTMLElement).offsetWidth;
    el.classList.add('admin-target-glow');
    el.setAttribute('data-highlighted', 'true');

    clearTimer = window.setTimeout(() => {
      el.classList.remove('admin-target-glow');
      el.removeAttribute('data-highlighted');
    }, durationMs);
  };

  const tryLocate = () => {
    if (cancelled) return;
    const targetEl = findVisibleMatch();
    if (targetEl) {
      triggerGlow(targetEl);
      return;
    }
    if (Date.now() - startedAt < maxWaitMs) {
      pollTimer = window.setTimeout(tryLocate, 100);
    }
  };

  // Defer one frame so React has switched tabs/mounted the panel
  pollTimer = window.setTimeout(tryLocate, 40);

  return () => {
    cancelled = true;
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    if (clearTimer !== null) window.clearTimeout(clearTimer);
    if (glowingEl) {
      glowingEl.classList.remove('admin-target-glow');
      glowingEl.removeAttribute('data-highlighted');
    }
  };
}
