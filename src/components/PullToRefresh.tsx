import React, { useEffect, useRef, useState } from 'react';
import { isPageLocked } from '../lib/pageLock';
import { THRESHOLD, createPull } from '../lib/pullToRefresh';
import { toast } from '../contexts/AppContext';

interface PullToRefreshProps {
  children: React.ReactNode;
  /** Only on the main pages (REFRESH_PAGES). */
  enabled: boolean;
  /** Fetches the data again; rejects when it could not. The page itself stays as it is. */
  onRefresh: () => Promise<unknown>;
}

/** Where the indicator stays while refreshing. */
const RESTING = 64;
const TIMEOUT_MS = 15_000;
const RADIUS = 9;
const CIRCLE = 2 * Math.PI * RADIUS;

/** The finger is on something that scrolls up and down by itself. */
function insideScroller(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
  }
  return false;
}

export const PullToRefresh: React.FC<PullToRefreshProps> = ({ children, enabled, onRefresh }) => {
  const [distance, setDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const latest = useRef({ enabled, onRefresh });
  latest.current = { enabled, onRefresh };

  useEffect(() => {
    const pull = createPull();

    const onScroll = () => pull.scrolled(performance.now());
    const onStart = (e: TouchEvent) => {
      const { clientX: x, clientY: y } = e.touches[0];
      const allowed = latest.current.enabled && !isPageLocked() && !insideScroller(e.target);
      pull.start({ x, y, fingers: e.touches.length, scrollY: window.scrollY, allowed, now: performance.now() });
    };
    const onMove = (e: TouchEvent) => {
      // The page moved, changed, or a window opened under the finger.
      if (window.scrollY > 0 || !latest.current.enabled || isPageLocked()) pull.cancel();
      setDistance(pull.move(e.touches[0].clientX, e.touches[0].clientY, e.touches.length));
    };
    const onCancel = () => {
      pull.cancel();
      setDistance(0);
    };
    const onEnd = async () => {
      const refresh = pull.end();
      setDistance(0);
      if (!refresh) return;
      setIsRefreshing(true);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          // Long enough to be seen.
          Promise.all([latest.current.onRefresh(), new Promise((r) => setTimeout(r, 500))]),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS); }),
        ]);
      } catch (err) {
        console.warn('Pull to refresh failed:', err);
        toast.error('تعذر التحديث، تحقق من الاتصال');
      } finally {
        clearTimeout(timer);
        pull.finished(performance.now());
        setIsRefreshing(false);
      }
    };

    const passive = { passive: true };
    window.addEventListener('scroll', onScroll, passive);
    window.addEventListener('touchstart', onStart, passive);
    window.addEventListener('touchmove', onMove, passive);
    window.addEventListener('touchend', onEnd, passive);
    window.addEventListener('touchcancel', onCancel, passive);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  const shift = isRefreshing ? RESTING : distance;
  const filled = isRefreshing ? 0.7 : Math.min(1, distance / THRESHOLD);

  return (
    <div className="relative w-full">
      <div
        data-pull-indicator
        role="status"
        className={`fixed left-1/2 z-40 w-10 h-10 -ml-5 rounded-full flex items-center justify-center pointer-events-none bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-md ${distance > 0 ? '' : 'transition-all duration-300 ease-out'}`}
        style={{
          top: 'env(safe-area-inset-top, 0px)',
          transform: `translateY(${shift}px)`,
          opacity: Math.min(1, shift / 40),
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`w-6 h-6 text-[#065f46] dark:text-emerald-300 ${isRefreshing ? 'animate-spin' : ''}`}>
          <circle cx="12" cy="12" r={RADIUS} fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.15" />
          <circle
            cx="12"
            cy="12"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={CIRCLE}
            strokeDashoffset={CIRCLE * (1 - filled)}
            opacity={filled > 0 ? 1 : 0}
            transform="rotate(-90 12 12)"
          />
        </svg>
        {isRefreshing && <span className="sr-only">جاري التحديث</span>}
      </div>
      <div className="content-container animate-fade-in">{children}</div>
    </div>
  );
};
