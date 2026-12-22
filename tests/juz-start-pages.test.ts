/**
 * The page each juz opens in the Mushaf (Madinah, 604 pages, counted from 1 as in
 * public/quran-pages/001.webp).
 *   node --import tsx --test tests/juz-start-pages.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { juzStartPages } from '../src/services/PageRepository.ts';

// Ayahs found in the page pictures themselves (see tests/mushaf-ayah-bounds.test.ts)
const bounds: Record<string, { b: { s: number; a: number }[] }> = JSON.parse(
  readFileSync(fileURLToPath(new URL('../src/data/quran/ayahBounds.json', import.meta.url)), 'utf8'),
);
const ayahsOn = (page: number) => bounds[String(page)].b.map((x) => `${x.s}:${x.a}`);
const JUZ = Array.from({ length: 30 }, (_, i) => i + 1);

// The rule 20 x (n - 1) + 2 does not hold for these two: in the page pictures the juz begins
// one page earlier, on the last ayahs of the page (5:82 on page 121, 9:93 on page 201).
const EXCEPTIONS: Record<number, number> = { 7: 121, 11: 201 };

describe('juz start pages', () => {
  it('juz 1 opens page 1, juz n opens page 20 x (n - 1) + 2, except juz 7 and 11', () => {
    assert.deepEqual(Object.keys(juzStartPages).map(Number), JUZ);
    for (const n of JUZ) {
      assert.equal(juzStartPages[n], EXCEPTIONS[n] ?? (n === 1 ? 1 : 20 * (n - 1) + 2), `juz ${n}`);
    }
  });

  it('the first ayah of the juz is on the page it opens, and not on an earlier one', () => {
    const first = [
      '1:1', '2:142', '2:253', '3:93', '4:24', '4:148', '5:82', '6:111', '7:88', '8:41',
      '9:93', '11:6', '12:53', '15:1', '17:1', '18:75', '21:1', '23:1', '25:21', '27:56',
      '29:46', '33:31', '36:28', '39:32', '41:47', '46:1', '51:31', '58:1', '67:1', '78:1',
    ];
    for (const n of JUZ) {
      const page = juzStartPages[n];
      assert.ok(ayahsOn(page).includes(first[n - 1]), `juz ${n}: ${first[n - 1]}`);
      if (page > 1) assert.ok(!ayahsOn(page - 1).includes(first[n - 1]), `juz ${n}: not on page ${page - 1}`);
    }
  });

  it('page 62 (juz 4) opens with 3:92; the mark of the juz is on the ayah after it, 3:93', () => {
    assert.deepEqual(ayahsOn(juzStartPages[4]).slice(0, 2), ['3:92', '3:93']);
  });
});
