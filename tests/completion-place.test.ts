/**
 * The surah and verse numbers saved with a "complete the verse" question, a start that is taken,
 * and wrong options that are right in another verse.
 *   node --experimental-test-module-mocks --import tsx --test tests/completion-place.test.ts
 */
import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { availableCompletion, completionInScope, continuesInMushaf, locateCompletion, verseToSave } from '../src/services/completionBank';
import { completionPlaceToSave, generateTieredCompletionDistractors, splitAyahAtWordIndex } from '../src/services/completionHelpers';
import { completionStats } from '../src/services/completionStats';
import { questionWithStart, takenStartMessage, verseRows } from '../src/services/completionVerses';
import { quranData } from '../src/services/QuranRepository';
import { ALL_QURAN_SURAHS } from '../src/services/JuzRepository';
import CompletionVersePicker from '../src/components/Admin/CompletionVersePicker';
import { readVersePlace, VERSES_IN_SURAH } from '../api/_lib/versePlace';

const nameOf = (id: number) => ALL_QURAN_SURAHS[id - 1].name;
const q = (surah: string, keyword: string, correctText: string, extra: any = {}) =>
  ({ type: 'COMPLETION', surah, keyword, correctText, options: [{ text: correctText, isCorrect: true }, { text: 'غيره' }, { text: 'آخر' }, { text: 'ثالث' }], ...extra });
const ofVerse = (surahId: number, verse: number, cut = 1, extra: any = {}) => {
  const { keyword, correctText } = splitAyahAtWordIndex(quranData[surahId - 1].verses[verse - 1].text, cut);
  return q(nameOf(surahId), keyword, correctText, extra);
};
const at = (c: any) => { const p = locateCompletion(c); return p && `${p.surahId}:${p.verse}`; };

/** Real questions whose start is in one verse and whose answer is in the next. */
const SPANNING: [string, string, string, number, number][] = [
  ['الواقعة', '۞فَلَآ أُقۡسِمُ بِمَوَٰقِعِ ٱلنُّجُومِ ...', ' وَإِنَّهُ لَقَسَمٌ لَّوْ تَعْلَمُونَ عَظِيمٌ', 56, 76],
  ['العصر', 'وَالْعَصْرِ * إِنَّ الْإِنْسَانَ لَفِي ...', 'خُسْرٍ', 103, 2],
  ['التين', 'وَالتِّينِ وَالزَّيْتُونِ * وَطُورِ ...', 'سِينِينَ', 95, 2],
  ['التكاثر', 'أَلْهَاكُمُ التَّكَاثُرُ * حَتَّى زُرْتُمُ ...', 'الْمَقَابِرَ', 102, 2],
  ['قريش', 'لِإِيلَافِ قُرَيْشٍ * إِيلَافِهِمْ رِحْلَةَ الشِّتَاءِ ...', 'وَالصَّيْفِ', 106, 2],
  ['المزمل', 'يَا أَيُّهَا الْمُزَّمِّلُ * قُمِ اللَّيْلَ إِلَّا ...', 'قَلِيلًا', 73, 2],
  ['المدثر', 'يَا أَيُّهَا الْمُدَّثِّرُ * قُمْ ...', 'فَأَنْذِرْ', 74, 2],
  ['الرحمن', 'الرَّحْمَنُ * عَلَّمَ ...', 'الْقُرْآنَ', 55, 2],
  ['الضحى', 'وَالضُّحَى * وَاللَّيْلِ إِذَا ...', 'سَجَى', 93, 2],
  ['الزلزلة', 'فَمَنْ يَعْمَلْ مِثْقَالَ ذَرَّةٍ خَيْرًا يَرَهُ * وَمَنْ يَعْمَلْ ...', 'مِثْقَالَ ذَرَّةٍ شَرًّا يَرَهُ', 99, 8],
  ['النجم', 'وَأَنْ لَيْسَ لِلْإِنْسَانِ إِلَّا مَا سَعَى * وَأَنَّ سَعْيَهُ ...', 'سَوْفَ يُرَى', 53, 40],
  ['الضحى', 'فَأَمَّا الْيَتِيمَ فَلَا تَقْهَرْ * وَأَمَّا السَّائِلَ ...', 'فَلَا تَنْهَرْ', 93, 10],
  ['الكهف', 'قُلْ هَلْ نُنَبِّئُكُمْ بِالْأَخْسَرِينَ أَعْمَالًا * الَّذِينَ ضَلَّ سَعْيُهُمْ فِي الْحَيَاةِ الدُّنْيَا ...', 'وَهُمْ يَحْسَبُونَ أَنَّهُمْ يُحْسِنُونَ صُنْعًا', 18, 104],
  ['الشعراء', 'يَوْمَ لَا يَنْفَعُ مَالٌ وَلَا بَنُونَ * إِلَّا مَنْ أَتَى اللَّهَ ...', 'بِقَلْبٍ سَلِيمٍ', 26, 89],
];

test('the 14 questions over two verses are of the verse of their answer, with the numbers and without', () => {
  assert.equal(SPANNING.length, 14);
  for (const [surah, keyword, answer, surahId, verse] of SPANNING) {
    const label = `${surah} ${verse}`;
    assert.deepEqual(verseToSave({ surah, keyword, correctText: answer }), { surahId, verseNumber: verse }, label);
    assert.equal(at(q(surah, keyword, answer)), `${surahId}:${verse}`, label);
    assert.equal(at(q(surah, keyword, answer, { surah_id: surahId, verse_number: verse })), `${surahId}:${verse}`, label);
    assert.deepEqual(readVersePlace({ surah_id: surahId, verse_number: verse }, surah), { columns: { surah_id: surahId, verse_number: verse } }, label);
  }
});

test('the saved number decides between verses of the same words', () => {
  const easy = (n?: number) => ofVerse(54, 17, 5, n ? { surah_id: 54, verse_number: n } : {});
  assert.equal(at(easy()), '54:17');
  assert.equal(at(easy(32)), '54:32');
  assert.equal(verseToSave(ofVerse(54, 17, 5)), null, 'four verses: not guessed');
  assert.deepEqual(verseToSave(ofVerse(54, 17, 5), { surahId: 54, verseNumber: 22 }), { surahId: 54, verseNumber: 22 });
});

test('a number that is not of these words, or of another surah, is not believed', () => {
  assert.equal(at(ofVerse(2, 255, 7, { surah_id: 2, verse_number: 3 })), '2:255');
  assert.equal(at(ofVerse(2, 255, 7, { surah_id: 3, verse_number: 2 })), '2:255');
  for (const verse_number of [0, 999, null, 'x']) assert.equal(at(ofVerse(2, 255, 7, { surah_id: 2, verse_number })), '2:255');
});

test('old questions without numbers: the same place, scope and count', () => {
  const old = [ofVerse(2, 255, 7), ofVerse(36, 20, 4), ofVerse(112, 1, 2)];
  const numbered = [[2, 255], [36, 20], [112, 1]].map(([surah_id, verse_number], i) => ({ ...old[i], surah_id, verse_number }));
  assert.deepEqual(old.map(at), numbered.map(at));
  assert.equal(availableCompletion(old).length, availableCompletion(numbered).length);
  for (const list of [old, numbered]) {
    assert.ok(completionInScope(list[0], { scopeMode: 'juz', selectedJuzs: [3] }));
    assert.equal(completionStats(list).juzs.find((j) => j.id === 30)!.count, 1);
  }
  // Cut in the middle of the first words only, and the words of no verse
  assert.equal(at(q('البقرة', 'كلام ليس من المصحف', 'أبداً')), null);
});

test('what is saved: the picked verse, the one saved before, and nothing for changed words', () => {
  const base = { category: '', surah: 'لقمان', juz: null, picked: null };
  const v = ofVerse(31, 5, 4);
  const luqman = completionPlaceToSave({ ...base, ...v, picked: { surah: 'لقمان', surahId: 31, verseNumber: 5, juz: 21 } });
  assert.deepEqual([luqman.surah_id, luqman.verse_number, luqman.surah, luqman.juz], [31, 5, 'لقمان', 21]);
  const again = completionPlaceToSave({ ...base, ...ofVerse(54, 40, 5), surah: 'القمر', saved: { surahId: 54, verseNumber: 40 } });
  assert.deepEqual([again.surah_id, again.verse_number, again.juz], [54, 40, 27]);
  const changed = completionPlaceToSave({ ...base, surah: 'القمر', keyword: 'كلام آخر ...', correctText: 'تماماً', saved: { surahId: 54, verseNumber: 40 } });
  assert.deepEqual([changed.surah_id, changed.verse_number], [null, null]);
});

test('the same text saved on another surah: another mark, and not in the numbers of this one', () => {
  const saved = [ofVerse(31, 5, 4, { surah_id: 31, verse_number: 5 })];
  const row = (id: number, verse: number) => verseRows(id, saved)[verse - 1];
  assert.deepEqual([row(2, 5).asked, row(2, 5).askedIn], [false, ['لقمان']]);
  assert.deepEqual([row(31, 5).asked, row(31, 5).askedIn], [true, []]);
  assert.deepEqual(row(2, 6).askedIn, []);
  assert.equal(completionStats(saved).surahs.find((s) => s.id === 2)!.count, 0);
  assert.equal(completionStats(saved).surahs.find((s) => s.id === 31)!.count, 1);
  // Both have one: this surah's own mark
  assert.deepEqual(verseRows(2, [...saved, ofVerse(2, 5, 3)])[4].askedIn, []);
  const html = renderToStaticMarkup(React.createElement(CompletionVersePicker, { surahId: 2, challenges: saved, at: 1, onPick: () => {} }));
  assert.match(html, /لها سؤال في سورة لقمان/);
  assert.match(html, /لها سؤال 0 من 286/);
});

test('a start that is taken: found, and named by its surah and verse', () => {
  const saved = { id: 5, ...ofVerse(31, 5, 4) };
  const { keyword } = ofVerse(2, 5, 4);
  assert.equal(questionWithStart(` ${keyword} `, [saved]), saved);
  assert.equal(questionWithStart(keyword, [saved], 5), undefined, 'the one being edited');
  assert.match(takenStartMessage(saved), /سورة لقمان، الآية 5/);
  assert.match(takenStartMessage(q('البقرة', 'ضغط زر الحفظ', 'آخر')), /سورة البقرة\./);
  assert.match(takenStartMessage({ type: 'STANDARD', keyword }), /قسم آخر/);
});

test('a wrong option is never right in another verse, in either spelling', () => {
  const start = 'وَلَا تَقْرَبُوا مَالَ الْيَتِيمِ إِلَّا بِالَّتِي هِيَ أَحْسَنُ حَتَّى يَبْلُغَ أَشُدَّهُ ...';
  assert.ok(continuesInMushaf(start, 'وَأَوْفُوا الْكَيْلَ وَالْمِيزَانَ بِالْقِسْطِ'));
  assert.ok(continuesInMushaf(start, 'وَأَوْفُوا بِالْعَهْدِ'));
  assert.ok(!continuesInMushaf(start, 'وَأَقِيمُوا الْوَزْنَ بِالْقِسْطِ'));
  // Inside a verse, and across two
  assert.ok(continuesInMushaf('وَمَنْ يَتَّقِ اللَّهَ يَجْعَلْ لَهُ ...', 'مِنْ أَمْرِهِ يُسْرًا'));
  assert.ok(continuesInMushaf('وَالْعَصْرِ ...', 'إِنَّ الْإِنْسَانَ لَفِي خُسْرٍ'));
  for (const [keyword, correctText] of [
    [start, 'وَأَوْفُوا بِالْعَهْدِ إِنَّ الْعَهْدَ كَانَ مَسْئُولًا'],
    ['وَمَنْ يَتَّقِ اللَّهَ يَجْعَلْ لَهُ ...', 'مَخْرَجًا'],
    ['وَالسَّمَاءِ ذَاتِ ...', 'الْبُرُوجِ'],
    ['قَدْ أَفْلَحَ ...', 'الْمُؤْمِنُونَ'],
  ]) {
    for (let i = 0; i < 4; i++) {
      for (const d of generateTieredCompletionDistractors({ keyword, correctText })) assert.ok(!continuesInMushaf(keyword, d.text), `${keyword} ${d.text}`);
    }
  }
});

test('the server knows how many verses each surah has, and refuses numbers that are not of a verse', () => {
  assert.deepEqual(VERSES_IN_SURAH, quranData.map((s: any) => s.verses.length));
  assert.deepEqual(readVersePlace({}, 'البقرة'), { columns: {} });
  assert.deepEqual(readVersePlace({ surah_id: null, verse_number: null }, 'البقرة'), { columns: { surah_id: null, verse_number: null } });
  assert.deepEqual(readVersePlace({ surah_id: 3, verse_number: 2 }, 'سورة ال عمران'), { columns: { surah_id: 3, verse_number: 2 } });
  for (const [surah_id, verse_number, surah] of [[2, 287, 'البقرة'], [2, 0, 'البقرة'], [115, 1, null], [2, null, 'البقرة'], [null, 5, 'البقرة'], ['2', 5, 'البقرة'], [2, 1.5, 'البقرة'], [2, 5, 'لقمان']] as any[]) {
    assert.ok('refused' in readVersePlace({ surah_id, verse_number }, surah), `${surah_id}:${verse_number}`);
  }
});

describe('api/challenges.ts', () => {
  let rows: any[] = [];
  let columns = true; // the database has the two columns
  let writes = 0;
  class Query {
    f: [string, any][] = []; op = 'select'; row: any = null;
    select() { return this; } limit() { return this; } order() { return this; }
    eq(k: string, v: any) { this.f.push([k, v]); return this; }
    insert(r: any) { this.op = 'insert'; this.row = r; return this; }
    update(r: any) { this.op = 'update'; this.row = r; return this; }
    run() {
      const hit = rows.filter((r) => this.f.every(([k, v]) => String(r[k]) === String(v)));
      if (this.op === 'select') return { data: hit, error: null };
      writes++;
      if (!columns && 'surah_id' in this.row) return { data: [], error: { code: 'PGRST204', message: "Could not find the 'surah_id' column of 'challenges' in the schema cache" } };
      if (rows.some((r) => r.keyword === this.row.keyword && !(this.op === 'update' && hit.includes(r)))) {
        return { data: [], error: { code: '23505', message: 'duplicate key value violates unique constraint "challenges_keyword_key"' } };
      }
      if (this.op === 'insert') { const r = { id: rows.length + 1, ...this.row }; rows.push(r); return { data: [r], error: null }; }
      hit.forEach((r) => Object.assign(r, this.row));
      return { data: hit, error: null };
    }
    async single() { const r = this.run(); return { data: r.data[0] ?? null, error: r.error }; }
    maybeSingle() { return this.single(); }
  }
  let handler: any;
  before(async () => {
    mock.module('../api/_lib/supabaseAdmin.js', { namedExports: { supabaseAdmin: { from: () => new Query() } } });
    mock.module('../api/_lib/adminAuth.js', { namedExports: { authenticateAdminRequest: async () => ({ ok: true, admin: { id: 1, username: 'f', role: 'FOUNDER' } }) } });
    mock.module('../api/_lib/adminActivity.js', { namedExports: { logAdminActivity: async () => {}, formatActorPhrase: () => '', challengeTypeArabic: () => '' } });
    handler = (await import('../api/challenges.ts')).default;
  });
  beforeEach(() => { rows = []; columns = true; writes = 0; });
  const send = async (method: string, body: any, id?: number) => {
    const out: any = {};
    const res: any = { status(c: number) { out.code = c; return res; }, json(b: any) { out.body = b; return res; } };
    await handler({ method, query: id ? { id: String(id) } : {}, body }, res);
    return out;
  };
  const body = (surahId: number, verse: number) => ({ ...ofVerse(surahId, verse, 3), surah_id: surahId, verse_number: verse });

  test('the numbers are saved and changed', async () => {
    const made = await send('POST', body(2, 5));
    assert.deepEqual([made.code, made.body.surah_id, made.body.verse_number], [201, 2, 5]);
    const put = await send('PUT', body(2, 6), 1);
    assert.deepEqual([put.code, put.body.verse_number], [200, 6]);
    assert.equal((await send('PUT', { surah_id: 2, verse_number: 7 }, 1)).code, 200, 'the surah is read from the saved row');
    assert.equal((await send('PUT', { surah_id: 3, verse_number: 7 }, 1)).code, 400);
    assert.equal((await send('POST', { ...body(2, 8), verse_number: 300 })).code, 400);
  });

  test('all 14 questions over two verses are accepted', async () => {
    for (const [surah, keyword, answer, surah_id, verse_number] of SPANNING) {
      assert.equal((await send('POST', { ...q(surah, keyword, answer), surah_id, verse_number })).code, 201, keyword);
    }
  });

  test('a database without the two columns: the question is saved without them', async () => {
    columns = false;
    const made = await send('POST', body(2, 5));
    assert.deepEqual([made.code, 'surah_id' in made.body, writes], [201, false, 2]);
    assert.equal((await send('PUT', body(2, 6), 1)).code, 200);
    assert.equal((await send('POST', body(2, 6))).code, 409, 'the taken start is still told');
  });

  test('a taken start is refused with its surah and verse', async () => {
    await send('POST', body(31, 5));
    const no = await send('POST', { ...body(2, 5), keyword: rows[0].keyword });
    assert.equal(no.code, 409);
    assert.match(no.body.message, /سورة لقمان، الآية 5/);
    assert.match(takenStartMessage(no.body.taken), /سورة لقمان، الآية 5/);
    assert.equal(rows.length, 1);
  });

  test('another kind of question does not carry the numbers', async () => {
    const made = await send('POST', { ...body(2, 5), type: 'STANDARD' });
    assert.deepEqual([made.code, 'surah_id' in made.body], [201, false]);
  });
});
