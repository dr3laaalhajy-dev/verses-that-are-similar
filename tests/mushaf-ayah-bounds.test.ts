/**
 * Ayah tap regions of the Mushaf, generated from the page images by
 * scripts/mushaf-regions/build_ayah_bounds.py (coordinates = pixels of public/quran-pages/NNN.webp).
 *   node --import tsx --test tests/mushaf-ayah-bounds.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pageBoundaries } from '../src/services/PageRepository.ts';

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const BOUNDS_FILE = path('../src/data/quran/ayahBounds.json');
const bounds: Record<string, { v: string; b: { s: number; a: number; d: string }[] }> = JSON.parse(
  readFileSync(BOUNDS_FILE, 'utf8'),
);
const report: { page: number; expected: number; found: number; markers: [number, number][] }[] = JSON.parse(
  readFileSync(path('../scripts/mushaf-regions/report.json'), 'utf8'),
);
const quran: { id: number; verses: unknown[] }[] = JSON.parse(
  readFileSync(path('../node_modules/quran-json/dist/quran.json'), 'utf8'),
);

type Rect = [number, number, number, number];
const rectsOf = (d: string): Rect[] =>
  [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)V(-?[\d.]+)H-?[\d.]+Z/g)].map(
    (m) => [Math.min(+m[1], +m[3]), Math.min(+m[2], +m[4]), Math.max(+m[1], +m[3]), Math.max(+m[2], +m[4])] as Rect,
  );

/** which ayah a tap at (x, y) in image pixels lands on (what the SVG overlay does) */
const ayahAt = (page: number, x: number, y: number): string | null => {
  for (const it of bounds[String(page)].b) {
    if (rectsOf(it.d).some(([x1, y1, x2, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2)) return `${it.s}:${it.a}`;
  }
  return null;
};

// expected ayahs per page from the page table + surah lengths
const order: string[] = quran.flatMap((s) => s.verses.map((_, i) => `${s.id}:${i + 1}`));
const index = new Map(order.map((k, i) => [k, i]));
const expectedFor = (page: number): string[] => {
  const start = pageBoundaries.find((p) => p.page === page)!;
  const next = pageBoundaries.find((p) => p.page === page + 1)!;
  const from = index.get(`${start.startSurah}:${start.startVerse}`)!;
  const to = next.startSurah > 114 ? order.length : index.get(`${next.startSurah}:${next.startVerse}`)!;
  return order.slice(from, to);
};
const PAGES = Array.from({ length: 604 }, (_, i) => i + 1);

describe('ayah regions: data', () => {
  it('has all 604 pages and all 6236 ayahs', () => {
    assert.equal(Object.keys(bounds).length, 604);
    assert.equal(PAGES.reduce((n, p) => n + bounds[String(p)].b.length, 0), 6236);
  });

  it('end-of-ayah markers found in each page image = ayahs on that page', () => {
    assert.equal(report.length, 604);
    for (const r of report) {
      assert.equal(r.found, r.expected, `page ${r.page}`);
      assert.equal(r.expected, expectedFor(r.page).length, `page ${r.page}`);
    }
  });

  it('ayahs of each page are the right ones, in reading order', () => {
    for (const p of PAGES) {
      assert.deepEqual(bounds[String(p)].b.map((it) => `${it.s}:${it.a}`), expectedFor(p), `page ${p}`);
    }
  });

  it('every ayah has a region inside its page image', () => {
    for (const p of PAGES) {
      const [, , w, h] = bounds[String(p)].v.split(' ').map(Number);
      for (const it of bounds[String(p)].b) {
        const rs = rectsOf(it.d);
        assert.ok(rs.length > 0, `page ${p} ${it.s}:${it.a} has no region`);
        for (const [x1, y1, x2, y2] of rs) {
          assert.ok(x1 >= 0 && y1 >= 0 && x2 <= w && y2 <= h && x2 > x1 && y2 > y1, `page ${p} ${it.s}:${it.a}`);
        }
      }
    }
  });

  it('regions of two different ayahs never overlap', () => {
    for (const p of PAGES) {
      const all = bounds[String(p)].b.flatMap((it) => rectsOf(it.d).map((r) => ({ k: `${it.s}:${it.a}`, r })));
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          if (all[i].k === all[j].k) continue;
          const [a, b] = [all[i].r, all[j].r];
          const ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
          const iy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
          assert.ok(ix <= 0 || iy <= 0, `page ${p}: ${all[i].k} overlaps ${all[j].k}`);
        }
      }
    }
  });

  it('is smaller than the old Quranpedia file (2,003,360 bytes)', () => {
    assert.ok(statSync(BOUNDS_FILE).size < 2_003_360, `${statSync(BOUNDS_FILE).size} bytes`);
  });
});

describe('ayah regions: taps', () => {
  it('tapping an end-of-ayah marker opens that ayah (all 6236 markers)', () => {
    for (const r of report) {
      const ayahs = expectedFor(r.page);
      r.markers.forEach(([x, y], i) => assert.equal(ayahAt(r.page, x, y), ayahs[i], `page ${r.page} marker ${i + 1}`));
    }
  });

  // points read off the page images (800 px wide), with the ayah printed there
  const taps: [number, number, number, string | null, string][] = [
    [1, 440, 285, '1:2', 'Fatiha, line 2'],
    [1, 500, 480, '1:5', 'Fatiha, start of line 4'],
    [1, 140, 480, '1:6', 'Fatiha, "ihdina" after marker 5'],
    [2, 640, 230, '2:1', 'Baqarah, alif lam mim'],
    [2, 585, 230, '2:1', 'Baqarah, marker 1 itself'],
    [2, 300, 230, '2:2', 'Baqarah, after marker 1 on the same line'],
    [2, 300, 660, '2:5', 'Baqarah, marker 5 (last line)'],
    [48, 400, 600, '2:282', 'longest ayah, middle line'],
    [48, 400, 1100, '2:282', 'longest ayah, line 13'],
    [50, 700, 210, '3:1', 'Al Imran first line, right'],
    [50, 400, 210, '3:2', 'Al Imran first line, middle'],
    [50, 100, 210, '3:3', 'Al Imran first line, left'],
    [50, 400, 40, null, 'surah title is not an ayah'],
    [187, 400, 470, '9:3', 'At-Tawbah, middle of a 3-line ayah'],
    [187, 400, 40, null, 'At-Tawbah title'],
    [208, 488, 300, '10:2', 'Yunus (title on page 207), line 3'],
    [208, 700, 130, '10:1', 'Yunus, first line after basmala'],
    [208, 100, 130, '10:2', 'Yunus, after marker 1'],
    [208, 400, 45, null, 'basmala is not an ayah'],
    [585, 678, 212, '80:4', 'Abasa, dense page'],
    [585, 88, 212, '80:6', 'Abasa, end of line 2'],
    [604, 600, 210, '112:1', 'last page, Al-Ikhlas'],
    [604, 400, 1235, '114:6', 'last ayah of the Quran'],
  ];
  for (const [page, x, y, want, label] of taps) {
    it(`page ${page} (${x},${y}) -> ${want ?? 'nothing'}: ${label}`, () => {
      assert.equal(ayahAt(page, x, y), want);
    });
  }
});

describe('overlay component', () => {
  const src = readFileSync(path('../src/components/QuranAyahOverlay.tsx'), 'utf8');
  it('highlights the selected ayah see-through, invisible hit areas otherwise', () => {
    assert.match(src, /isSelected/);
    assert.match(src, /rgba\(0, 0, 0, 0\.001\)/);
    assert.match(src, /preserveAspectRatio="none"/);
  });
});
