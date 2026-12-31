/**
 * Adding "complete the verse" questions surah by surah: the list of verses, and the way back to it.
 *   node --import tsx --test tests/completion-verses.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { askedVerses, surahIdOf, verseAfter, verseRows, versesMatching, verseToCut } from '../src/services/completionVerses';
import { completionPlaceToSave, splitAyahAtWordIndex } from '../src/services/completionHelpers';
import { searchGroupedAyahs, quranData } from '../src/services/QuranRepository';
import { ALL_QURAN_SURAHS, getJuzForVerse, JUZ_NAMES_AR } from '../src/services/JuzRepository';
import CompletionVersePicker from '../src/components/Admin/CompletionVersePicker';

const stored = (surahId: number, verse: number, cut = 1, extra: any = {}) => {
  const { keyword, correctText } = splitAyahAtWordIndex(quranData[surahId - 1].verses[verse - 1].text, cut);
  return { type: 'COMPLETION', surah: ALL_QURAN_SURAHS[surahId - 1].name, keyword, correctText, options: [{ text: correctText, isCorrect: true }, { text: 'غيره' }], ...extra };
};
const asked = (surahId: number, ...questions: any[]) => [...askedVerses(surahId, questions)].sort((a, b) => a - b);

test('every surah by its name, and nothing for another word', () => {
  for (const s of ALL_QURAN_SURAHS) assert.equal(surahIdOf(s.name), s.id);
  assert.equal(surahIdOf('سورة البقرة'), 2);
  assert.equal(surahIdOf(''), null);
  assert.equal(surahIdOf('كلام'), null);
});

test('which verses have a question: only of this surah, wherever it was cut', () => {
  assert.deepEqual(asked(2), []);
  assert.deepEqual(asked(2, stored(2, 5, 2), stored(2, 5, 4), stored(2, 255, 3), stored(3, 7, 2)), [5, 255]);
  assert.deepEqual(asked(2, stored(2, 6, 2, { type: 'STANDARD' }), stored(2, 7, 2, { surah: 'آل عمران' })), []);
  // Modern spelling, and only the beginning of the verse, as the old questions are
  const old = { type: 'COMPLETION', surah: 'البقرة', keyword: 'اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ ...', correctText: 'الْقَيُّومُ' };
  assert.deepEqual(asked(2, old), [255]);
});

test('a verse whose words are inside another, and a verse repeated in the surah', () => {
  assert.deepEqual(asked(94, stored(94, 6)), [6]);
  assert.deepEqual(asked(94, stored(94, 5)), [5]);
  const repeated = asked(55, stored(55, 16));
  assert.equal(repeated.length, 31);
  assert.ok(repeated.includes(13) && repeated.includes(16) && repeated.includes(77));
});

test('every verse that can be cut is marked by its own question, in short and long surahs', () => {
  for (const surahId of [2, 26, 37, 94, 103, 108, 112, 114]) {
    for (const { verse, cuttable } of verseRows(surahId, [])) {
      if (cuttable) assert.ok(askedVerses(surahId, [stored(surahId, verse)]).has(verse), `${surahId}:${verse}`);
    }
  }
});

test('the rows: all verses in order; one word cannot be cut', () => {
  const baqara = verseRows(2, [stored(2, 286, 3)]);
  assert.deepEqual(baqara.map((r) => r.verse), Array.from({ length: 286 }, (_, i) => i + 1));
  assert.deepEqual([baqara[0].cuttable, baqara[1].cuttable, baqara[284].asked, baqara[285].asked], [false, true, false, true]);
  assert.deepEqual(verseRows(108, [stored(108, 2)]).map((r) => r.asked), [false, true, false]);
  assert.deepEqual(verseRows(103, []).map((r) => r.cuttable), [false, true, true]);
});

test('after a verse, the next one; the last stays', () => {
  assert.equal(verseAfter(2, 1), 2);
  assert.equal(verseAfter(2, 285), 286);
  assert.equal(verseAfter(2, 286), 286);
  assert.equal(verseAfter(108, 3), 3);
});

test('the search stays in the surah', () => {
  const inside = searchGroupedAyahs('إن الله', Infinity, 2).flatMap((g) => g.occurrences);
  assert.ok(inside.length > 10 && inside.every((o) => o.surahId === 2));
  assert.ok(searchGroupedAyahs('إن الله').flatMap((g) => g.occurrences).some((o) => o.surahId !== 2), 'the whole Quran without a surah');
  assert.deepEqual(searchGroupedAyahs('قل هو الله أحد', 40, 2), []);

  assert.equal(versesMatching(2, '  '), null);
  assert.ok(versesMatching(2, 'الحي القيوم')!.has(255));
  assert.deepEqual([...versesMatching(108, 'فصل')!], [2]);
  assert.equal(versesMatching(108, 'موسى')!.size, 0);
  assert.equal(versesMatching(55, 'فبأي آلاء')!.size, 31, 'every place of a repeated verse');
});

test('a chosen verse is saved with its own surah and juz, whatever the admin wrote', () => {
  for (const [surahId, verse] of [[2, 141], [2, 142], [2, 286], [12, 53], [78, 2], [108, 1]]) {
    const { text, occurrences: [picked] } = verseToCut(surahId, verse);
    assert.equal(text, quranData[surahId - 1].verses[verse - 1].text);
    const { keyword, correctText } = splitAyahAtWordIndex(text, 2);
    const juz = getJuzForVerse(surahId, verse)!;
    const surah = ALL_QURAN_SURAHS[surahId - 1].name;
    for (const category of ['', `سورة ${surah}`, 'سورة الكهف - الجزء الخامس عشر']) {
      assert.deepEqual(
        completionPlaceToSave({ category, surah: 'الكهف', juz: 15, picked, keyword, correctText }),
        { surah, juz, category: `سورة ${surah} - الجزء ${JUZ_NAMES_AR[juz]}`, surah_id: surahId, verse_number: verse },
      );
    }
  }
});

test('the list: a mark on the verses that have a question, and where it opens', () => {
  const list = (surahId: number, at: number, challenges: any[]) =>
    renderToStaticMarkup(React.createElement(CompletionVersePicker, { surahId, challenges, at, onPick: () => {} }));
  const long = list(2, 6, [stored(2, 5, 3)]);
  assert.equal(long.split('data-verse="').length - 1, 286);
  assert.equal(long.split('لها سؤال</span>').length - 1, 1);
  assert.match(long, /data-verse="5".*?<svg.*?لها سؤال.*?data-verse="6"/s);
  assert.match(long, /data-verse="6"><button type="button" aria-current="true"/);
  assert.equal(long.split('aria-current').length - 1, 1);
  assert.match(long, /لها سؤال 1 من 286/);
  assert.match(list(103, 1, []), /disabled=""[^>]*>.*?كلمة واحدة، لا يمكن قصها/s);
});

test('a long surah is quick', () => {
  const many = Array.from({ length: 280 }, (_, i) => stored(2, i + 2, 1));
  askedVerses(2, many.slice(0, 1)); // the words of the surah are prepared once
  const start = performance.now();
  assert.equal(verseRows(2, many).filter((r) => r.asked).length, 280);
  assert.ok(performance.now() - start < 1500);
});

test('the dashboard: opens the list, comes back to the next verse, and searches inside the surah', () => {
  const page = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
  const part = (from: string, to: string) => page.slice(page.indexOf(from), page.indexOf(to));
  assert.match(part('const addCompletionFrom =', 'const openVersesOf ='), /openVersesOf\(surah\);/);
  const saved = part('fetchChallenges();\n      if (verseList', "console.error('Save error detail:'");
  assert.match(saved, /backToVerses\(verseAfter\(verseList\.surahId, selectedAyahMeta\.verseNumber\)\);/);
  assert.match(part('const backToVerses =', 'const pickVerse ='), /resetForNextCompletion\(\);\s+setVerseList\(\(list\) => list && \{ \.\.\.list, at \}\);/);
  assert.equal(page.match(/searchGroupedAyahs\(\w+, 40, verseList\?\.surahId\)/g)?.length, 2);
  assert.doesNotMatch(page, /searchGroupedAyahs\(\w+\)/);
  for (const [from, to] of [['const resetForm =', 'const addCompletionFrom ='], ['const startEdit =', 'const openReportedQuestion =']]) {
    assert.match(part(from, to), /setVerseList\(null\);/);
  }
});
