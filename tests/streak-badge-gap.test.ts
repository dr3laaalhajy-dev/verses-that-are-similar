/**
 * The streak button is as far from the side of the screen as from the bottom bar, at every size.
 *   node --import tsx --test tests/streak-badge-gap.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('one gap for both, above the bar and the phone\'s own bottom edge', () => {
  const badge = readFileSync(new URL('../src/components/StreakBadge.tsx', import.meta.url), 'utf8');
  assert.ok(badge.includes('right-[var(--gap)] bottom-[calc(57px+max(6px,env(safe-area-inset-bottom,0px))+var(--gap))]'));
  assert.doesNotMatch(badge, /(sm|md|lg):(right|bottom)-/);
});
