/** The page behind a window is frozen until the last window is closed, and stays where it was. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WINDOW_SELECTOR, createPageLock } from '../src/lib/pageLock';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function fakePage(y: number) {
  const page = { y, frozen: false, log: [] as string[] };
  const lock = createPageLock({
    getY: () => page.y,
    setY: (v) => { page.y = v; page.log.push(`y${v}`); },
    freeze: () => { page.frozen = true; page.log.push('freeze'); },
    release: () => { page.frozen = false; page.log.push('release'); },
  });
  return { page, lock };
}

describe('counting the windows', () => {
  test('open then close: frozen, then free, without a jump', () => {
    const { page, lock } = fakePage(500);
    lock.update(1);
    assert.equal(page.frozen && lock.isLocked(), true);
    lock.update(0);
    assert.deepEqual([page.frozen, lock.isLocked(), page.y], [false, false, 500]);
    assert.deepEqual(page.log, ['freeze', 'release'], 'nothing is scrolled when nothing moved');
  });

  test('a window over a window: free only after the last one', () => {
    const { page, lock } = fakePage(320);
    for (const n of [1, 2, 3, 2, 1]) {
      lock.update(n);
      assert.equal(page.frozen, true, `${n} open`);
    }
    lock.update(0);
    assert.deepEqual(page.log, ['freeze', 'release']);
  });

  test('one window replaced by another at once stays frozen; no windows changes nothing', () => {
    const { page, lock } = fakePage(10);
    lock.update(0);
    lock.update(1);
    lock.update(1);
    lock.update(0);
    lock.update(0);
    assert.deepEqual(page.log, ['freeze', 'release']);
  });

  test('a page that moved anyway goes back to its place', () => {
    const { page, lock } = fakePage(700);
    lock.update(2);
    page.y = 640;
    lock.update(1);
    lock.update(0);
    assert.equal(page.y, 700);
  });

  test('a window that opens another page gives it back at its top', () => {
    const { page, lock } = fakePage(900);
    lock.update(1);
    lock.toTop();
    lock.update(0);
    assert.equal(page.y, 0);
    page.y = 50;
    lock.update(1);
    lock.update(0);
    assert.equal(page.y, 50, 'the next window starts afresh');
  });
});

describe('where it is wired', () => {
  test('watched once, from the app', () => {
    assert.match(read('src/App.tsx'), /useEffect\(\(\) => watchWindows\(\), \[\]\);/);
  });

  test('the lock is on html, and body never hides its overflow', () => {
    const css = read('src/index.css');
    assert.match(css, /html\[data-page-locked\] \{\s*overflow: hidden !important;/);
    assert.match(css, /body \{\s*overflow-x: clip !important;\s*overflow-y: visible !important;/);
  });

  test('sheets without a backdrop are windows too; overlays that take no touch are not', () => {
    for (const f of ['AyahActionSheet', 'NotificationBell']) assert.match(read(`src/components/${f}.tsx`), /data-page-lock\n/);
    assert.ok(WINDOW_SELECTOR.includes(':not(.pointer-events-none)'));
  });

  test('pulling inside a window does not refresh the page', () => {
    assert.match(read('src/components/PullToRefresh.tsx'), /const allowed = latest\.current\.enabled && !isPageLocked\(\) && !insideScroller\(e\.target\);/);
  });
});
