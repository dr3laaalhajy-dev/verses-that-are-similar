/**
 * Mushaf page turning (Arabic, right-to-left book): pull the left edge to the right = next page,
 * right to left = previous page. Touch and mouse alike; the flip animation follows the finger.
 *   node --import tsx --test tests/mushaf-swipe.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { swipePageTurn, leafAngles } from '../src/lib/mushafSwipe.ts';
import { PAGE_TURN_SECONDS, PAGE_TURN_SNAP } from '../src/lib/pageTurnSound.ts';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('swipe direction', () => {
  it('left -> right (dx > 0) = next page', () => {
    assert.equal(swipePageTurn(120, 5, 40), 'next');
  });
  it('right -> left (dx < 0) = previous page', () => {
    assert.equal(swipePageTurn(-120, 5, 40), 'prev');
  });
  it('short movement or tap: nothing', () => {
    assert.equal(swipePageTurn(30, 0, 40), null);
    assert.equal(swipePageTurn(-40, 0, 40), null);
  });
  it('mostly vertical (scrolling): nothing', () => {
    assert.equal(swipePageTurn(60, 80, 40), null);
    assert.equal(swipePageTurn(-60, -80, 40), null);
  });
  it('mouse threshold (50) works the same way', () => {
    assert.equal(swipePageTurn(51, 0, 50), 'next');
    assert.equal(swipePageTurn(-51, 0, 50), 'prev');
    assert.equal(swipePageTurn(50, 0, 50), null);
  });
});

describe('the turning leaf', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ~ ${b}`);
  it('starts flat on the page and ends turned over to the right', () => {
    leafAngles(0, 14).forEach((a) => near(a, 0));
    leafAngles(1, 14).forEach((a) => near(a, 180));
  });
  it('the free edge goes before the spine, never through the page', () => {
    for (let p = 0; p <= 1; p += 0.05) {
      const angles = leafAngles(p, 14);
      angles.forEach((a, i) => {
        assert.ok(a >= 0 && a <= 180 + 1e-6);
        if (i) assert.ok(a >= angles[i - 1] - 1e-6);
      });
    }
    const mid = leafAngles(0.4, 14);
    assert.ok(mid[13] - mid[0] > 60, 'bent in the middle of the turn');
  });
});

describe('the leaf and its sound go together', () => {
  it('the paper stands up at the snap of the recording', () => {
    const angles = leafAngles(PAGE_TURN_SNAP, 14);
    assert.ok(Math.abs(angles[0] - 90) < 15, `spine at ${angles[0]}`);
  });
  it('one length for both', () => {
    assert.ok(PAGE_TURN_SECONDS > 0.5 && PAGE_TURN_SECONDS < 1);
    assert.match(read('../src/components/mushaf/PageLeaf.tsx'), /duration: PAGE_TURN_SECONDS,/);
    assert.match(read('../src/lib/pageTurnSound.ts'), /source\.start\(0, SOUND_START, PAGE_TURN_SECONDS\)/);
    assert.ok(existsSync(fileURLToPath(new URL('../public/sounds/page-turn.mp3', import.meta.url))));
  });
});

describe('wiring', () => {
  const viewer = read('../src/components/QuranZoomViewer.tsx');
  it('touch and mouse both use the shared rule (no own dx < 0 logic)', () => {
    assert.equal((viewer.match(/swipePageTurn\(dx, dy, (40|50)\)/g) || []).length, 2);
    assert.doesNotMatch(viewer, /if \(dx < 0\)/);
  });
  it('arrow buttons and keys are unchanged: left key = next, right key = previous', () => {
    const ctx = read('../src/contexts/AppContext.tsx');
    assert.match(ctx, /e\.key === 'ArrowLeft'\) \{\n\s+if \(currentPage < 604\) \{\n\s+setPageTurnDirection\('next'\);/);
    assert.match(ctx, /e\.key === 'ArrowRight'\) \{\n\s+if \(currentPage > 1\) \{\n\s+setPageTurnDirection\('prev'\);/);
  });
});
