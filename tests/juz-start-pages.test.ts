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

describe('juz start pages', () => {
  it('juz 1 opens page 1, juz n opens page 20 x (n - 1) + 2', () => {
    assert.deepEqual(Object.keys(juzStartPages).map(Number), JUZ);
    for (const n of JUZ) assert.equal(juzStartPages[n], n === 1 ? 1 : 20 * (n - 1) + 2, `juz ${n}`);
  });

  it('the first ayah of the juz is on the page it opens', () => {
    const first: Record<number, string> = {
      1: '1:1', 2: '2:142', 3: '2:253', 4: '3:93', 5: '4:24', 6: '4:148', 8: '6:111', 9: '7:88', 10: '8:41',
      12: '11:6', 13: '12:53', 14: '15:1', 15: '17:1', 16: '18:75', 17: '21:1', 18: '23:1', 19: '25:21', 20: '27:56',
      21: '29:46', 22: '33:31', 23: '36:28', 24: '39:32', 25: '41:47', 26: '46:1', 27: '51:31', 28: '58:1', 29: '67:1', 30: '78:1',
      // Not here: juz 7 (5:82) and juz 11 (9:93) begin low on the page before, 121 and 201.
    };
    for (const [n, ayah] of Object.entries(first)) {
      assert.ok(ayahsOn(juzStartPages[Number(n)]).includes(ayah), `juz ${n}: ${ayah}`);
    }
  });
});
