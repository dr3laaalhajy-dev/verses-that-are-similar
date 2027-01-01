/**
 * The quick tasbih of the home page (src/components/home/TasbihCard.tsx, src/lib/tasbih.ts).
 * Run: node --import tsx --test tests/tasbih-card.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TasbihCard } from '../src/components/home/TasbihCard';
import { countOne, openDhikr, readGesture, resetCount, turnDhikr } from '../src/lib/tasbih';
import { swipePageTurn } from '../src/lib/mushafSwipe';

describe('the quick tasbih', () => {
  test('a press counts, and after a hundred the next dhikr begins', () => {
    assert.deepEqual(countOne({ index: 0, count: 0 }, 6), { index: 0, count: 1 });
    assert.deepEqual(countOne({ index: 0, count: 99 }, 6), { index: 0, count: 100 });
    assert.deepEqual(countOne({ index: 5, count: 100 }, 6), { index: 0, count: 1 });
  });
  test('left to right is the next dhikr, right to left the previous, as in the Mushaf', () => {
    assert.equal(readGesture(80, 5), 'next');
    assert.equal(readGesture(-80, 5), 'prev');
    assert.equal(readGesture(80, 5), swipePageTurn(80, 5, 40));
  });
  test('a trembling finger is a press; a scroll or a short pull is nothing', () => {
    assert.equal(readGesture(0, 0), 'press');
    assert.equal(readGesture(5, -6), 'press');
    assert.equal(readGesture(25, 0), 'nothing');
    assert.equal(readGesture(50, 120), 'nothing');
  });
  test('the list goes round both ways, and the new dhikr starts from zero', () => {
    assert.deepEqual(turnDhikr({ index: 5, count: 40 }, 'next', 6), { index: 0, count: 0 });
    assert.deepEqual(turnDhikr({ index: 0, count: 40 }, 'prev', 6), { index: 5, count: 0 });
  });
  test('the reset keeps the dhikr', () => {
    assert.deepEqual(resetCount({ index: 3, count: 57 }), { index: 3, count: 0 });
  });
  test('a dot opens its dhikr from zero; the dot of the shown one loses nothing', () => {
    assert.deepEqual(openDhikr({ index: 1, count: 57 }, 4), { index: 4, count: 0 });
    assert.deepEqual(openDhikr({ index: 1, count: 57 }, 1), { index: 1, count: 57 });
    const html = renderToStaticMarkup(React.createElement(TasbihCard));
    assert.equal(html.match(/data-tasbih-dot/g)?.length, 6);
    assert.equal(html.match(/aria-current/g)?.length, 1);
  });
  test('the card is shown on the home page, and the page still scrolls under the finger', () => {
    const html = renderToStaticMarkup(React.createElement(TasbihCard));
    for (const t of ['data-tasbih-card', 'touch-action:pan-y', 'الذكر التالي', 'تصفير العداد', '١ / ٦', '/ ١٠٠']) assert.ok(html.includes(t), t);
    assert.match(readFileSync('src/pages/HomePage.tsx', 'utf8'), /<TasbihCard \/>/);
  });
});
