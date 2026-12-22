/**
 * The page each of the 114 surahs opens in the Mushaf (Madinah, 604 pages, counted from 1).
 *   node --import tsx --test tests/surah-start-pages.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { surahStartPages } from '../src/services/PageRepository.ts';

// Ayahs found in the page pictures themselves (see tests/mushaf-ayah-bounds.test.ts)
const bounds: Record<string, { b: { s: number; a: number }[] }> = JSON.parse(
  readFileSync(fileURLToPath(new URL('../src/data/quran/ayahBounds.json', import.meta.url)), 'utf8'),
);
const SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);

describe('surah start pages', () => {
  it('all 114 have a page between 1 and 604', () => {
    assert.deepEqual(Object.keys(surahStartPages).map(Number), SURAHS);
    for (const n of SURAHS) {
      const page = surahStartPages[n];
      assert.ok(Number.isInteger(page) && page >= 1 && page <= 604, `surah ${n}: ${page}`);
    }
  });

  it('the first ayah of the surah is in the picture of that page', () => {
    for (const n of SURAHS) {
      const found = bounds[String(surahStartPages[n])].b.some((x) => x.s === n && x.a === 1);
      assert.ok(found, `surah ${n} on page ${surahStartPages[n]}`);
    }
  });

  it('they follow the order of the surahs (some share a page)', () => {
    for (const n of SURAHS.slice(1)) assert.ok(surahStartPages[n] >= surahStartPages[n - 1], `surah ${n}`);
  });

  it('known pages of the Madinah Mushaf', () => {
    const known = { 1: 1, 2: 2, 3: 50, 4: 77, 5: 106, 6: 128, 7: 151, 18: 293, 36: 440, 55: 531, 67: 562, 114: 604 };
    for (const [n, page] of Object.entries(known)) assert.equal(surahStartPages[Number(n)], page, `surah ${n}`);
  });
});
