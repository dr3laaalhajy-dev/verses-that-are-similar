/**
 * The leaderboard is a page like the others ('scores'), not a flag over one: opening anything else
 * (an accepted room invite, a notification) leaves it.
 *   node --import tsx --test tests/leaderboard-page.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { VALID_VIEWS } from '../src/types/challenges.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('one page is open at a time: the leaderboard has its own view and no separate flag', () => {
  assert.ok(VALID_VIEWS.includes('scores'));
  for (const file of readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[]) {
    if (/\.tsx?$/.test(file)) assert.doesNotMatch(read(`src/${file}`), /showScores|setShowScores/, file);
  }
  assert.match(read('src/routes/AppRouter.tsx'), /\{app\.view === 'scores' \? \(\s*<LeaderboardPage/);
});

test('its two addresses, the bar and the bell open it', () => {
  assert.match(read('src/contexts/AppContext.tsx'), /rootSegment === 'leaderboard' \|\| rootSegment === 'scores'\) \{\s*setIsMushafFullscreen\(false\);\s*setView\('scores', false\);/);
  assert.equal(read('src/components/layout/MainLayout.tsx').match(/app\.setView\('scores'\);/g)?.length, 2);
  assert.match(read('src/components/NotificationBell.tsx'), /cleanPath === 'scores'\) \{\s*if \(app\.setView\) app\.setView\('scores'\);/);
});
