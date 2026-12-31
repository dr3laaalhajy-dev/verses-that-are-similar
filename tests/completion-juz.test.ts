/**
 * The juz saved with a "complete the verse" question is the juz of its verse, in all thirty.
 *   node --import tsx --test tests/completion-juz.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { completionPlaceToSave, juzNamedIn, parseCompletionSurahAndJuz, splitAyahAtWordIndex } from '../src/services/completionHelpers';
import { juzOfCompletion } from '../src/services/completionBank';
import { getJuzForVerse, juzBoundaries, JUZ_NAMES_AR } from '../src/services/JuzRepository';
import { quranData } from '../src/services/QuranRepository';

const verse = (surahId: number, verseNumber: number) => {
  const surah = quranData[surahId - 1];
  const { keyword, correctText } = splitAyahAtWordIndex(surah.verses[verseNumber - 1].text, 3);
  return { surah: surah.name, surahId, verseNumber, keyword, correctText };
};
const save = (v: ReturnType<typeof verse>, more: any = {}) =>
  completionPlaceToSave({ category: '', surah: v.surah, juz: null, picked: null, keyword: v.keyword, correctText: v.correctText, ...more });

test('the name of each of the thirty juzs is read as itself, by name and by number', () => {
  for (let juz = 1; juz <= 30; juz++) {
    assert.equal(juzNamedIn(`سورة البقرة - الجزء ${JUZ_NAMES_AR[juz]}`), juz);
    assert.equal(juzNamedIn(`الجزء ${juz}`), juz);
    assert.equal(parseCompletionSurahAndJuz(`سورة البقرة - الجزء ${JUZ_NAMES_AR[juz]}`).juz, juz);
  }
  assert.equal(juzNamedIn('سورة يوسف'), null);
});

test('in each juz, its first and last verses are saved with it, whatever the category says', () => {
  assert.equal(juzBoundaries.length, 30);
  for (const b of juzBoundaries) {
    for (const [surahId, edge, step] of [[b.startSurah, b.startVerse, 1], [b.endSurah, b.endVerse, -1]]) {
      // From the edge inwards, the first verse that is long enough to be cut
      let n = edge;
      while (quranData[surahId - 1].verses[n - 1].text.split(' ').length < 4) n += step;
      const v = verse(surahId, n);
      const right = { surah: v.surah, juz: b.juz, category: `سورة ${v.surah} - الجزء ${JUZ_NAMES_AR[b.juz]}`, surah_id: surahId, verse_number: n };
      const picked = { surah: v.surah, surahId, verseNumber: n, juz: getJuzForVerse(surahId, n) };
      const wrong = (b.juz % 30) + 1;
      for (const category of ['', `سورة ${v.surah}`, right.category, `سورة ${v.surah} - الجزء ${JUZ_NAMES_AR[wrong]}`]) {
        assert.deepEqual(save(v, { category, picked }), right, `juz ${b.juz}: ${category}`);
        // Not picked: البقرة 134 and 141 are the same words, so its number is not guessed
        const typed = save(v, { category, juz: wrong });
        const numbers = typed.verse_number === null ? { surah_id: null, verse_number: null } : {};
        assert.deepEqual(typed, { ...right, ...numbers }, `juz ${b.juz}, verse not picked: ${category}`);
      }
    }
  }
});

test('the verse that was picked decides when its words are twice in the surah, until the text is changed', () => {
  // المائدة 10 and 86 are the same words, in juz 6 and juz 7
  const v = verse(5, 86);
  assert.equal(juzOfCompletion(v, { surahId: 5, verseNumber: 86 }), 7);
  assert.equal(juzOfCompletion(v, { surahId: 5, verseNumber: 10 }), 6);
  assert.equal(juzOfCompletion(verse(12, 60), { surahId: 12, verseNumber: 5 }), 13);
});

test('a verse that is not found: the juz of the surah, or the chosen one when the surah is in it', () => {
  const unknown = (surah: string, juz: number | null) => juzOfCompletion({ surah, keyword: 'كلام آخر', correctText: 'غيره' }, null, juz);
  assert.equal(unknown('الكوثر', null), 30);
  assert.equal(unknown('الكوثر', 3), 30);
  assert.equal(unknown('يوسف', 13), 13);
  assert.equal(unknown('يوسف', 2), null);
  assert.equal(unknown('', 12), 12);
});

test('words of the admin in the category stay; the dashboard saves and reads by these rules', () => {
  assert.equal(save(verse(12, 60), { category: 'مراجعة سورة يوسف' }).category, 'مراجعة سورة يوسف');
  const page = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
  const saving = page.slice(page.indexOf('const handleSave ='), page.indexOf('const denied ='));
  assert.match(saving, /const place = completionPlaceToSave\(/);
  assert.match(saving, /payloadJuz = place\.juz;/);
  assert.doesNotMatch(page, /Object\.entries\(JUZ_NAMES_AR\)/);
});
