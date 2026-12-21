/** "آية اليوم" as a picture: the verse always fits and is never changed. */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CARD_HEIGHT, LINE_HEIGHT, MAX_FONT, MIN_FONT, QURAN_FONT, ayahReference, layoutAyah, shareOrDownload,
} from '../src/lib/ayahCard';
import { quranData } from '../src/services/QuranRepository';

/** About Amiri's: marks have no width. */
const measure = (t: string) => t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').length * 0.45;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const verse = (surah: number, id: number): string => quranData.find((s: any) => s.id === surah)!.verses.find((v: any) => v.id === id)!.text;

describe('fitting the verse', () => {
  test('a short verse: the largest font and the normal size', () => {
    const l = layoutAyah(verse(112, 1), measure);
    assert.equal(l.fontSize, MAX_FONT);
    assert.equal(l.height, CARD_HEIGHT);
  });

  test('a longer verse: a smaller font first, in the normal size', () => {
    const l = layoutAyah(verse(2, 255), measure);
    assert.ok(l.fontSize < MAX_FONT && l.fontSize >= MIN_FONT, String(l.fontSize));
  });

  test('the longest verse (2:282): the smallest font, then a taller picture', () => {
    const l = layoutAyah(verse(2, 282), measure);
    assert.equal(l.fontSize, MIN_FONT);
    assert.ok(l.height > CARD_HEIGHT);
    assert.ok(l.height >= l.lines.length * MIN_FONT * LINE_HEIGHT + 400, 'room for every line and the footer');
  });

  test('every verse of the Quran: same words in the same order, no line too wide, nothing below the footer', () => {
    for (const s of quranData as any[]) for (const v of s.verses) {
      const l = layoutAyah(v.text, measure);
      assert.equal(l.lines.join(' '), v.text.split(/\s+/).filter(Boolean).join(' '), `${s.id}:${v.id}`);
      assert.ok(l.lines.every((x) => measure(x) * l.fontSize <= 840.001), `${s.id}:${v.id} width`);
      assert.ok(l.height - 490 >= l.lines.length * l.fontSize * LINE_HEIGHT, `${s.id}:${v.id} height`);
    }
  });

  test('no lone word on the last line when the lines can be even', () => {
    const l = layoutAyah(Array(9).fill('كلمتان').join(' '), measure);
    assert.ok(l.lines.at(-1)!.split(' ').length > 1, JSON.stringify(l.lines));
  });
});

describe('what is written', () => {
  test('the surah and the verse number as they are shown', () => {
    assert.equal(ayahReference({ surahTitle: 'سورة البقرة', number: 282 }), 'سورة البقرة • آية 282');
  });

  test('the component gives the text it shows, unchanged, and nothing about the player', () => {
    const src = read('src/components/DailyAyah.tsx');
    assert.match(src, /ayahCardFile\(\{\s+text: currentAyah\.text,\s+surahTitle: cleanSurahTitle\(currentAyah\.surah, currentAyah\.surahNumber\),\s+number: currentAyah\.number,\s+\}\)/);
    assert.doesNotMatch(read('src/lib/ayahCard.ts'), /playerName|username|points|localStorage/);
  });

  test("the app's Quran font", () => {
    assert.ok(read('src/index.css').includes(`--font-quran: ${QURAN_FONT};`));
  });
});

describe('sharing', () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', nav);
    if (doc) Object.defineProperty(globalThis, 'document', doc);
    else delete (globalThis as any).document;
  });
  const file = new File(['x'], 'matin-ayah.png', { type: 'image/png' });
  function device(navigator: any) {
    const clicked: string[] = [];
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: () => { const a: any = { click: () => clicked.push(a.download) }; return a; } },
    });
    return clicked;
  }
  const refuse = (name: string) => async () => { throw Object.assign(new Error(name), { name }); };

  test('the share sheet when it takes files; closing it does not download', async () => {
    let shared: any;
    const clicked = device({ canShare: () => true, share: async (d: any) => { shared = d; } });
    assert.equal(await shareOrDownload(file), 'shared');
    assert.deepEqual(shared.files, [file]);
    device({ canShare: () => true, share: refuse('AbortError') });
    assert.equal(await shareOrDownload(file), 'cancelled');
    assert.deepEqual(clicked, []);
  });

  test('a download when files cannot be shared, or the share is refused', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const navigator of [{}, { share: async () => {}, canShare: () => false }, { canShare: () => true, share: refuse('NotAllowedError') }]) {
      const clicked = device(navigator);
      assert.equal(await shareOrDownload(file), 'downloaded');
      assert.deepEqual(clicked, ['matin-ayah.png']);
    }
  });
});
