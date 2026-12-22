/**
 * The page behind a window (modal, sheet, dialog) does not scroll while one is open.
 *
 * Windows are found in the document, not registered: whatever covers the screen (`fixed inset-0`),
 * or carries `data-page-lock` (a sheet or a panel without a backdrop). So a new window needs nothing,
 * and the page stays locked until the last one is gone, exit animation included.
 *
 * The lock is on <html> (see `data-page-locked` in index.css): <html> has `overflow-x: clip`, so
 * hiding the overflow of <body> does not stop the page, it only breaks the sticky bar.
 */
export const WINDOW_SELECTOR = '.fixed.inset-0:not(.pointer-events-none), [data-page-lock]';

export interface LockedPage {
  getY: () => number;
  setY: (y: number) => void;
  freeze: () => void;
  release: () => void;
}

export function createPageLock(page: LockedPage) {
  let open = 0;
  let y = 0;
  return {
    /** How many windows are open now. */
    update(count: number) {
      if (count > 0 && open === 0) {
        y = page.getY();
        page.freeze();
      } else if (count === 0 && open > 0) {
        page.release();
        if (page.getY() !== y) page.setY(y); // an older iOS can still move it
      }
      open = count;
    },
    isLocked: () => open > 0,
    /** A new page: its top is also where a window still open gives it back. */
    toTop() {
      y = 0;
      page.setY(0);
    },
  };
}

const pageLock = createPageLock({
  getY: () => window.scrollY,
  setY: (top) => window.scrollTo({ top, behavior: 'instant' }),
  freeze: () => {
    const html = document.documentElement;
    // Keeps the room of a classic scrollbar, so that nothing moves sideways.
    html.dataset.pageLocked = window.innerWidth > html.clientWidth ? 'gutter' : '';
  },
  release: () => { delete document.documentElement.dataset.pageLocked; },
});

export const isPageLocked = pageLock.isLocked;
export const scrollPageToTop = pageLock.toTop;

/** Follows the windows of the document. Runs before the screen is painted. Returns the stop. */
export function watchWindows(): () => void {
  const check = () => {
    // Not one hidden at this screen size (for example `lg:hidden`).
    const shown = Array.from(document.querySelectorAll(WINDOW_SELECTOR)).filter((el) => el.getClientRects().length > 0);
    pageLock.update(shown.length);
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  check();
  return () => {
    observer.disconnect();
    pageLock.update(0);
  };
}
