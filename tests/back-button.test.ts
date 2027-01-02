/**
 * The back button: one press takes off one layer, a section goes to the home screen, and the bare
 * home screen leaves the app (lib/backLayers.ts, lib/viewLayers.ts).
 *   node --import tsx --experimental-test-module-mocks --test tests/back-button.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createBackLayers, type OnBack } from '../src/lib/backLayers.ts';
import { asksBeforeLeaving, viewDepth, viewParent, type ViewContext } from '../src/lib/viewLayers.ts';
import { VALID_VIEWS, type View } from '../src/types/challenges.ts';

/** A browser tab: its history (an entry before the app first), and timers run by hand. */
function tab(state: any = null, below: any[] = []) {
  let entries: Array<{ state: any; url: string }> = [{ state: 'another site', url: '' }, ...below, { state, url: '/' }];
  let at = entries.length - 1;
  let clock = 0;
  let nextId = 1;
  let timers: Array<{ id: number; due: number; run: () => void }> = [];
  let onPop = () => {};
  const setTimeout = (run: () => void, ms: number) => { timers.push({ id: nextId, due: clock + ms, run }); return nextId++; };
  const move = (n: number) => { if (entries[at + n]) { at += n; if (at > 0) onPop(); } };
  return {
    win: {
      history: {
        get state() { return entries[at].state; },
        pushState: (s: any, _t: string, url: any) => { entries = [...entries.slice(0, at + 1), { state: s, url: String(url) }]; at += 1; },
        replaceState: (s: any, _t: string, url: any) => { entries[at] = { state: s, url: String(url) }; },
        go: (n = 0) => { setTimeout(() => move(n), 5); },
      },
      location: {
        get pathname() { return entries[at].url.split('?')[0]; },
        get search() { const q = entries[at].url.split('?')[1]; return q ? `?${q}` : ''; },
        hash: '',
      },
      addEventListener: (_type: 'popstate', listener: () => void) => { onPop = listener; },
      setTimeout,
      clearTimeout: (id: number) => { timers = timers.filter((t) => t.id !== id); },
    },
    press: () => move(-1),
    wait(ms = 1500) {
      const end = clock + ms;
      for (;;) {
        const next = timers.filter((t) => t.due <= end).sort((a, b) => a.due - b.due)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        clock = next.due;
        next.run();
      }
      clock = end;
    },
    get left() { return at === 0; },
    get url() { return entries[at].url; },
    get length() { return at; },
  };
}

/** The app, as AppContext and useBackLayer drive the layers. */
function app(browser = tab(), ctx: ViewContext = { isDaily: false, room: null }) {
  const layers = createBackLayers(browser.win);
  const open = new Map<string, () => void>();
  let view: View = 'home';
  let asked = 0;
  const back: OnBack = () => {
    if (asksBeforeLeaving(view, ctx)) { asked += 1; api.open('question'); return false; }
    api.go(viewParent(view, ctx));
  };
  const api = {
    browser,
    get view() { return view; },
    get asked() { return asked; },
    get windows() { return [...open.keys()]; },
    go(next: View) {
      view = next;
      layers.setAddress(next === 'home' ? '/' : `/${next}`, next);
      layers.setView(viewDepth(next, ctx), back);
    },
    open(name: string) { open.set(name, layers.open(1, () => api.close(name))); },
    close(name: string) { open.get(name)?.(); open.delete(name); },
    press() { browser.press(); browser.wait(); },
    ctx,
  };
  api.go('home');
  browser.wait();
  return api;
}

test('home: one press leaves the app, whatever was visited before', () => {
  const a = app();
  for (const v of ['challenges', 'library', 'scores', 'settings', 'challenges', 'home'] as View[]) { a.go(v); a.browser.wait(); }
  a.press();
  assert.equal(a.browser.left, true);
});

test('a section goes to the home screen, not to the section before it', () => {
  const a = app();
  for (const v of ['challenges', 'library', 'scores'] as View[]) { a.go(v); a.browser.wait(); }
  a.press();
  assert.deepEqual([a.view, a.browser.url], ['home', '/']);
  a.press();
  assert.equal(a.browser.left, true);
});

test('library, Mushaf: back to the library, then home, then out', () => {
  const a = app();
  a.go('library'); a.browser.wait();
  a.go('mushaf'); a.browser.wait();
  a.press(); assert.equal(a.view, 'library'); assert.equal(a.browser.url, '/library');
  a.press(); assert.equal(a.view, 'home');
  a.press(); assert.equal(a.browser.left, true);
});

test('the fourth layer: the morning adhkar go back to the adhkar', () => {
  const a = app();
  a.go('library'); a.browser.wait();
  a.go('adhkar'); a.open('morning'); a.browser.wait();
  a.press(); assert.deepEqual([a.view, a.windows], ['adhkar', []]);
  a.press(); assert.equal(a.view, 'library');
});

test('a page opened straight from the home screen still has its section under it', () => {
  const a = app();
  a.go('adhkar'); a.open('morning'); a.browser.wait();
  a.press(); a.press();
  assert.equal(a.view, 'library');
});

test("a player's profile closes and the page stays; windows close from the top", () => {
  const a = app();
  a.go('scores'); a.browser.wait();
  a.open('profile'); a.browser.wait();
  a.open('report'); a.browser.wait();
  a.press(); assert.deepEqual([a.view, a.windows], ['scores', ['profile']]);
  a.press(); assert.deepEqual([a.view, a.windows], ['scores', []]);
  a.press(); assert.equal(a.view, 'home');
});

test('closed by its own button: no dead press is left behind', () => {
  const a = app();
  a.open('profile'); a.browser.wait();
  a.close('profile'); a.browser.wait();
  a.press();
  assert.equal(a.browser.left, true);
});

test('two quick presses close two layers', () => {
  const a = app();
  a.go('library'); a.browser.wait();
  a.go('mushaf'); a.open('surahs'); a.browser.wait();
  a.browser.press(); a.browser.press(); a.browser.wait();
  assert.deepEqual([a.view, a.windows], ['library', []]);
});

test('in a game back asks, back again closes the question, and the game goes on', () => {
  const a = app();
  a.go('challenge'); a.browser.wait();
  a.press(); assert.deepEqual([a.view, a.windows, a.asked], ['challenge', ['question'], 1]);
  a.press(); assert.deepEqual([a.view, a.windows], ['challenge', []]);
  a.press(); assert.equal(a.asked, 2);
  a.close('question'); a.go(viewParent('challenge', a.ctx)); a.browser.wait();
  assert.equal(a.view, 'skills_count_selection');
});

test('after a reload the history is made as long as the screen again', () => {
  const browser = tab({ layer: 2, view: 'library' }, [{ state: { layer: 0 }, url: '/' }, { state: { layer: 1 }, url: '/library' }]);
  const a = app(browser);
  a.go('library'); a.browser.wait();
  assert.equal(browser.win.history.state.layer, 1);
  a.press(); assert.equal(a.view, 'home');
  a.press(); assert.equal(a.browser.left, true);
});

test('every screen has its way home', () => {
  const none: ViewContext = { isDaily: false, room: null };
  for (const v of VALID_VIEWS) assert.ok(viewDepth(v, none) <= 4 && (v === 'home') === (viewDepth(v, none) === 0), v);
  for (const v of ['challenges', 'scores', 'library', 'settings'] as View[]) assert.equal(viewParent(v, none), 'home');
  assert.equal(viewParent('challenge', { isDaily: true, room: null }), 'home');
  assert.equal(viewParent('challenge', { isDaily: false, room: { id: 1 } }), 'challenges');
});

test('the question comes in a game and a room only', () => {
  const room = { id: 1, status: 'PLAYING' };
  const asks = (v: View, c: Partial<ViewContext> = {}) => asksBeforeLeaving(v, { isDaily: false, room: null, ...c });
  assert.ok(asks('challenge') && asks('speed_challenge') && asks('group_waiting', { room }) && asks('group_game', { room }));
  assert.ok(!asks('group_game', { room: { id: 1, status: 'FINISHED' } }));
  assert.ok(!asks('challenge', { isDaily: true, isDailyDone: true }));
  for (const v of ['challenges', 'mushaf', 'settings', 'group_create', 'skills_results'] as View[]) assert.ok(!asks(v), v);
  assert.match(readFileSync('src/lib/viewLayers.ts', 'utf8'), /هل أنت متأكد من الخروج؟/);
});

test('only backLayers.ts writes the history: no screen can bring the old trail back', () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('backLayers.ts'));
  const bad = files.filter((f) => /history\??\.(pushState|replaceState|back|forward|go)\b|addEventListener\('popstate'/.test(readFileSync(`src/${f}`, 'utf8')));
  assert.deepEqual(bad, []);
});

test('a window with its own address: shown while open, and the one under it comes back, by its button and by back', () => {
  for (const byBack of [false, true]) {
    const browser = tab();
    const layers = createBackLayers(browser.win);
    layers.setView(1, () => {});
    layers.setAddress('/library', 'library');
    browser.wait();
    let give = () => {};
    let takeOff = () => {};
    const close = () => { takeOff(); give(); };
    takeOff = layers.open(1, close);
    give = layers.lendAddress('/help');
    browser.wait();
    assert.equal(browser.url, '/help');
    assert.equal(browser.length, 3);
    give();
    give = layers.lendAddress('/help/videos');
    assert.equal(browser.url, '/help/videos');
    if (byBack) browser.press(); else close();
    browser.wait();
    assert.equal(browser.url, '/library');
    assert.equal(browser.length, 2);
  }
});

test('a window with its own address does not undo the address of a screen opened meanwhile', () => {
  const browser = tab();
  const layers = createBackLayers(browser.win);
  layers.setView(0, () => {});
  browser.wait();
  const give = layers.lendAddress('/help');
  layers.setAddress('/mushaf?page=5', 'mushaf');
  give();
  assert.equal(browser.url, '/mushaf?page=5');
});
