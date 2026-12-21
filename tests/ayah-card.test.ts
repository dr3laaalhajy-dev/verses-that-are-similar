/** "آية اليوم" as a picture: the verse always fits and is never changed. */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  BACKGROUNDS, BOX_EXTRA, FORMATS, LINE_HEIGHT, MAX_FONT, QURAN_FONT, SHORT_MIN_FONT, SKY, TEXT_WIDTH,
  ayahReference, backgroundSrc, layoutAyah as layout, shareOrDownload, type Background, type Format,
} from '../src/lib/ayahCard';
import { quranData } from '../src/services/QuranRepository';

/** About Amiri's: marks have no width. */
const measure = (t: string) => t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '').length * 0.45;
const layoutAyah = (text: string, m: typeof measure, background: Background = 'clouds') => layout(text, m, background);
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const verse = (surah: number, id: number): string => quranData.find((s: any) => s.id === surah)!.verses.find((v: any) => v.id === id)!.text;

describe('fitting the verse', () => {
  test('a short verse: the short background and the largest font', () => {
    const l = layoutAyah(verse(112, 1), measure);
    assert.deepEqual([l.format, l.fontSize], ['short', MAX_FONT]);
  });

  test('a longer verse: a smaller font first, on the short background', () => {
    const l = layoutAyah(verse(2, 6) + ' ' + verse(2, 7), measure);
    assert.equal(l.format, 'short');
    assert.ok(l.fontSize < MAX_FONT && l.fontSize >= SHORT_MIN_FONT, String(l.fontSize));
  });

  test('a long verse: the tall background; the longest one (2:282) still readable', () => {
    assert.equal(layoutAyah(verse(2, 255), measure).format, 'long');
    for (const id of BACKGROUNDS) {
      const l = layoutAyah(verse(2, 282), measure, id);
      assert.equal(l.format, 'long');
      // The real font is narrower than `measure`: 42 and 36 in the browser.
      assert.ok(l.fontSize >= 32, `${id} ${l.fontSize}`);
    }
  });

  test('every verse of the Quran: same words in the same order, inside the box, clear of the logo and the minarets', () => {
    for (const id of BACKGROUNDS) for (const s of quranData as any[]) for (const v of s.verses) {
      const l = layoutAyah(v.text, measure, id);
      assert.equal(l.lines.join(' '), v.text.split(/\s+/).filter(Boolean).join(' '), `${s.id}:${v.id}`);
      assert.ok(l.lines.every((x) => measure(x) * l.fontSize <= TEXT_WIDTH + 0.001), `${s.id}:${v.id} width`);
      const { top, bottom } = SKY[id][l.format];
      assert.ok(l.lines.length * l.fontSize * LINE_HEIGHT + BOX_EXTRA <= bottom - top, `${s.id}:${v.id} height`);
    }
  });

  test('the choice is between pictures of the same shape, and all of them are in the app', () => {
    for (const [surah, id] of [[112, 1], [2, 7], [2, 255], [2, 282], [4, 12]]) {
      assert.equal(new Set(BACKGROUNDS.map((b) => layoutAyah(verse(surah, id), measure, b).format)).size, 1, `${surah}:${id}`);
    }
    for (const b of BACKGROUNDS) for (const f of Object.keys(FORMATS) as Format[]) {
      assert.ok(existsSync(new URL(`../public${backgroundSrc(b, f)}`, import.meta.url)), backgroundSrc(b, f));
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
    assert.match(src, /<AyahImagePicker\s+ayah=\{\{\s+text: currentAyah\.text,\s+surahTitle: cleanSurahTitle\(currentAyah\.surah, currentAyah\.surahNumber\),\s+number: currentAyah\.number,\s+\}\}/);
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
    assert.deepEqual(shared, { files: [file] }, 'one thing only, so that a copy pastes once');
    device({ canShare: () => true, share: refuse('AbortError') });
    assert.equal(await shareOrDownload(file), 'cancelled');
    assert.deepEqual(clicked, []);
  });

  test('the picture is the only way to share the verse', () => {
    assert.doesNotMatch(read('src/components/DailyAyah.tsx'), /navigator\.share/);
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
