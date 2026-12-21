/** Pull to refresh: only a clear, straight pull from the very top of a main page. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COOLDOWN_MS, MAX_PULL, REFRESH_PAGES, SETTLE_MS, THRESHOLD, createPull, type PullStart } from '../src/lib/pullToRefresh';
import { REFRESH_DHIKR, dhikrFor } from '../src/lib/refreshDhikr';
import { VALID_VIEWS } from '../src/types/challenges';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 10_000;
const touch = (over: Partial<PullStart> = {}): PullStart => ({ x: 100, y: 100, fingers: 1, scrollY: 0, allowed: true, now: NOW, ...over });

/** A straight pull of `by` px of the finger; true when it refreshes. */
function pullBy(by: number, start: Partial<PullStart> = {}, pull = createPull()) {
  pull.start(touch(start));
  for (let y = 0; y <= by; y += 5) pull.move(100, 100 + y);
  return pull.end();
}

describe('starting', () => {
  test('from the very top only', () => {
    assert.equal(pullBy(250), true);
    assert.equal(pullBy(250, { scrollY: 1 }), false);
  });

  test('not when a fling has just brought the page to the top', () => {
    const pull = createPull();
    pull.scrolled(NOW - SETTLE_MS + 1);
    assert.equal(pullBy(250, {}, pull), false);
    assert.equal(pullBy(250, { now: NOW + SETTLE_MS }, pull), true);
  });

  test('not with two fingers, from the start or on the way', () => {
    assert.equal(pullBy(250, { fingers: 2 }), false);
    const pull = createPull();
    pull.start(touch());
    pull.move(100, 320);
    assert.equal(pull.move(100, 330, 2), 0);
    assert.equal(pull.end(), false);
  });

  test('not where it is off (window open, inner scroll, a screen of play)', () => {
    assert.equal(pullBy(250, { allowed: false }), false);
  });
});

describe('the direction', () => {
  for (const [name, dx, dy] of [['sideways', 40, 3], ['slanted', 30, 40], ['up', 0, -30]] as const) {
    test(`${name}: ignored, even if it turns down later`, () => {
      const pull = createPull();
      pull.start(touch());
      assert.equal(pull.move(100 + dx, 100 + dy), 0);
      assert.equal(pull.move(100 + dx, 500), 0);
      assert.equal(pull.end(), false);
    });
  }
});

describe('the distance', () => {
  test('half of the finger, up to a limit; a tremble shows nothing', () => {
    const pull = createPull();
    pull.start(touch());
    assert.equal(pull.move(102, 106), 0);
    assert.equal(pull.move(100, 160), 30);
    assert.equal(pull.move(100, 900), MAX_PULL);
  });

  test('a light pull does nothing; at the limit it refreshes on letting go', () => {
    assert.ok(THRESHOLD >= 90 && THRESHOLD <= 110);
    for (const by of [20, 80, 150, 195]) assert.equal(pullBy(by), false, `${by}px`);
    assert.equal(pullBy(200), true);
  });

  test('going back before letting go cancels', () => {
    const pull = createPull();
    pull.start(touch());
    pull.move(100, 340);
    assert.equal(pull.move(100, 150), 25);
    assert.equal(pull.end(), false);
  });

  test('a cancelled touch does not refresh', () => {
    const pull = createPull();
    pull.start(touch());
    pull.move(100, 340);
    pull.cancel();
    assert.equal(pull.end(), false);
  });
});

test('one refresh at a time, then three seconds of rest', () => {
  assert.equal(COOLDOWN_MS, 3000);
  const pull = createPull();
  assert.equal(pullBy(250, {}, pull), true);
  assert.equal(pullBy(250, { now: NOW + 9000 }, pull), false, 'still refreshing');
  pull.finished(NOW + 9000);
  assert.equal(pullBy(250, { now: NOW + 9000 + COOLDOWN_MS - 1 }, pull), false);
  assert.equal(pullBy(250, { now: NOW + 9000 + COOLDOWN_MS }, pull), true);
});

test('another remembrance each time, all of them in turn; it is not taken for a window', () => {
  const shown = REFRESH_DHIKR.map((_, i) => dhikrFor(i + 7));
  assert.equal(new Set(shown).size, REFRESH_DHIKR.length);
  assert.match(read('src/components/PullToRefresh.tsx'), /data-refresh-dhikr className="fixed inset-0 z-30 pointer-events-none/);
});

describe('where', () => {
  test('the main pages, and no challenge, room, mushaf or admin screen', () => {
    assert.deepEqual([...REFRESH_PAGES].sort(), ['challenges', 'home', 'library', 'scores', 'settings']);
    for (const v of REFRESH_PAGES) assert.ok(v === 'scores' || (VALID_VIEWS as string[]).includes(v), v);
    assert.match(read('src/components/layout/MainLayout.tsx'), /enabled=\{REFRESH_PAGES\.has\(app\.showScores \? 'scores' : app\.view\)\}/);
  });

  test('the page is hidden while refreshing, then built again; settings keep what is typed', () => {
    const src = read('src/components/PullToRefresh.tsx');
    assert.match(src, /if \(!latest\.current\.keepState\) setVersion/);
    assert.match(src, /<div key=\{version\} className="content-container animate-fade-in">\{children\}<\/div>/);
    assert.match(read('src/index.css'), /html\[data-refreshing\] :is\(main, \[data-refresh-hides\]\) \{\s*opacity: 0;/);
    assert.match(read('src/components/layout/MainLayout.tsx'), /keepState=\{app\.view === 'settings' && !app\.showScores\}/);
    assert.doesNotMatch(src, /location\.reload/);
  });

  test("the browser's own pull is off", () => {
    assert.match(read('src/index.css'), /html, body \{\s*overscroll-behavior-y: none;/);
  });
});
