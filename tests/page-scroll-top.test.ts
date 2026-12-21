/** Changing the page starts the new one at its top, from one place. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = read('src/App.tsx');

/** The body of the effect, run with a fake window for a list of pages shown one after the other. */
function run(pages: string[]) {
  const body = app.match(/useLayoutEffect\(\(\) => \{([\s\S]*?)\n  \}, \[page\]\);/)?.[1];
  assert.ok(body, 'the effect depends on the page only');
  const calls: string[] = [];
  const effect = new Function('page', 'shownPage', 'scrollPageToTop', body);
  const shownPage = { current: pages[0] };
  for (const page of pages) effect(page, shownPage, () => calls.push(page));
  return calls;
}

test('each page change goes to the top at once, without an animation', () => {
  assert.deepEqual(run(['home', 'settings', 'challenges']), ['settings', 'challenges']);
  assert.match(read('src/lib/pageLock.ts'), /setY: \(top\) => window\.scrollTo\(\{ top, behavior: 'instant' \}\)/);
});

test('the first page and the same page again do not move', () => {
  assert.deepEqual(run(['home', 'home', 'home']), []);
});

test('the leaderboard counts as a page', () => {
  assert.match(app, /const page = app\.showScores \? 'scores' : app\.view;/);
});

test('it runs for the admin screen too (before the early returns)', () => {
  assert.ok(app.indexOf('useLayoutEffect(() => {') < app.indexOf("if (app.view === 'admin') {"));
});
