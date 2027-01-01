/**
 * "Surah name" questions suggested from the mushaf: the phrases and all their places, the card,
 * the server that saves them, and the juz a saved question is offered in.
 *   node --experimental-test-module-mocks --import tsx --test tests/surah-suggestions.test.ts
 */
import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { quranData } from '../src/services/QuranRepository';
import { availableSurah } from '../src/services/storedQuestions';
import { getChallengeSurahsList, getJuzForVerse, splitSurahAnswersByScope } from '../src/services/JuzRepository';
import {
  findPhrase, isSaved, letters, moved, phraseProblem, phraseText, placesOfText, savedLast, savedTexts, searchPhrases, suggest, toSaveSurah, versesForSurahs, type Phrase,
} from '../src/services/surahSuggestions';
import SurahSuggestions, { PhraseCard } from '../src/components/Admin/SurahSuggestions';

const nothing = savedTexts([]);
const first = (query: string): Phrase => searchPhrases(query)[0];
const at = (p: Phrase) => findPhrase(p).places.map((x) => `${x.surahId}:${x.verse}`);
const all = suggest({});

describe('the phrases', () => {
  test('every suggestion is in the mushaf as it is written, in 2 to 5 surahs, and can be saved', () => {
    assert.ok(all.length > 900, String(all.length));
    for (const { phrase } of all) {
      const text = phraseText(phrase);
      const { places, surahs, otherVowels } = findPhrase(phrase);
      assert.ok(surahs.length >= 2 && surahs.length <= 5, text);
      assert.deepEqual(otherVowels, [], text);
      assert.equal(phraseProblem(phrase, nothing), null, text);
      const keys = text.split(' ').map(letters).join(' ');
      for (const p of places) {
        const verse = ` ${quranData[p.surahId - 1].verses[p.verse - 1].text.split(/\s+/).map(letters).filter(Boolean).join(' ')} `;
        assert.ok([' ', ' و', ' ف'].some((before) => verse.includes(`${before}${keys} `)), `${text} ${p.surah} ${p.verse}`);
      }
    }
  });
  test('no place is missing: the answers are those of a search verse by verse', () => {
    const verses = quranData.flatMap((s: any) => s.verses.map((v: any) => [s.id, ` ${v.text.split(/\s+/).map(letters).filter(Boolean).join(' ')} `] as const));
    for (const { phrase } of all.filter((_, i) => i % 7 === 0)) {
      const keys = phraseText(phrase).split(' ').map(letters).join(' ');
      const ids = [...new Set(verses.filter(([, v]) => [' ', ' و', ' ف'].some((b) => v.includes(`${b}${keys} `))).map(([id]) => id))];
      assert.deepEqual([...new Set(findPhrase(phrase).places.map((p) => p.surahId))], ids, phraseText(phrase));
    }
  });
  test('known ones', () => {
    assert.deepEqual(findPhrase(first('وفي ذلكم بلاء من ربكم عظيم')).surahs, ['البقرة', 'الأعراف', 'إبراهيم']);
    const praise = findPhrase(first('الحمد لله رب العالمين'));
    assert.deepEqual(praise.surahs, ['الفاتحة', 'الأنعام', 'يونس', 'الصافات', 'الزمر', 'غافر']);
    assert.deepEqual(praise.joined, ['الأنعام', 'الصافات']);
    assert.equal(at(first('فبأي آلاء ربكما تكذبان')).length, 31);
    assert.deepEqual(at(first('قل هو الله أحد')), ['112:1']);
    assert.deepEqual(findPhrase(first('إن الله على كل شيء قدير')).otherVowels, ['البقرة', 'الطلاق']);
    assert.notEqual(letters('قَالَ'), letters('قُلۡ'));
    assert.equal(letters('عَلَىٰ'), letters('عَلَى'));
  });
  test('of a juz or a surah: something of it is there, whole verses come first, none is inside another', () => {
    for (let juz = 1; juz <= 30; juz++) {
      const list = suggest({ juz });
      assert.ok(list.length > 30, `juz ${juz}: ${list.length}`);
      assert.ok(list.every(({ phrase }) => getJuzForVerse(phrase.surahId, phrase.verse) === juz));
      const whole = list.map((s) => s.whole);
      assert.deepEqual(whole, [...whole].sort((a, b) => Number(b) - Number(a)));
      const texts = list.map(({ phrase }) => ` ${phraseText(phrase).split(' ').map(letters).join(' ')} `);
      assert.ok(texts.every((t, i) => !texts.some((o, j) => i !== j && o.includes(t))));
    }
    assert.ok(suggest({ surahId: 20 }).every(({ phrase }) => phrase.surahId === 20));
  });
  test('a word more or less finds the surahs again', () => {
    const p = first('وفي ذلكم بلاء من ربكم عظيم');
    assert.deepEqual(moved(moved(p, 'notFirst'), 'before'), p);
    assert.equal(phraseText(p).split(' ').length - phraseText(moved(p, 'notFirst')).split(' ').length, 1);
    const long = first('الحمد لله رب العالمين');
    assert.equal(moved(long, 'before'), long);
    assert.equal(moved(long, 'after'), long);
    assert.ok(findPhrase(moved(moved(long, 'notLast'), 'notLast')).surahs.length > 6);
    assert.match(phraseProblem(long, nothing)!, /وردت في 6 سور، والحد 5/);
    assert.match(phraseProblem(moved(moved(long, 'notLast'), 'notLast'), nothing)!, /قصيرة/);
  });
  test('what is saved is marked, whatever its spelling; a text of another section is refused', () => {
    const p = first('وفي ذلكم بلاء من ربكم عظيم');
    assert.ok(isSaved(p, savedTexts([{ type: 'SURAH', keyword: 'وفي ذلكم بلاء من ربكم عظيم' }])));
    const other = savedTexts([{ type: 'STANDARD', keyword: phraseText(p) }]);
    assert.ok(!isSaved(p, other));
    assert.match(phraseProblem(p, other)!, /قسم آخر/);
  });
  test('the saved ones go to the end, and the rest keep their order', () => {
    const list = suggest({ juz: 1 }).map((s) => s.phrase);
    const done = [list[0], list[2]];
    const saved = savedTexts(done.map((p) => ({ type: 'SURAH', keyword: phraseText(p) })));
    const sorted = savedLast(list, saved);
    assert.deepEqual(sorted, [...list.filter((p) => !done.includes(p)), ...done]);
    assert.deepEqual(savedLast(list, nothing), list);
    // Saved after its words were changed in the card
    const edited = list.map((p) => [p, moved(p, 'notLast')] as const).find(([p, next]) => next !== p)!;
    const after = savedLast(list, savedTexts([{ type: 'SURAH', keyword: phraseText(edited[1]) }]), { [edited[0].id]: edited[1] });
    assert.equal(after.at(-1), edited[0]);
  });
  test('search: nothing for too little or for what is not there', () => {
    assert.deepEqual(searchPhrases('قل'), []);
    assert.deepEqual(searchPhrases('هذا ليس في المصحف'), []);
    assert.ok(phraseText(first('هل أتاك حديث')).startsWith('هَلۡ'));
  });
  test('by hand: the places are kept only when the surahs are those of the text', () => {
    const text = phraseText(first('وفي ذلكم بلاء من ربكم عظيم'));
    assert.equal(versesForSurahs(text, ['إبراهيم', 'البقرة', 'الأعراف']).length, 3);
    assert.deepEqual(versesForSurahs(text, ['البقرة']), []);
    assert.deepEqual(placesOfText('كلام ليس فيه'), []);
  });
});

describe('the juz of a saved question', () => {
  test('ق is not البقرة, and a phrase twice in a surah is of both its juzs', () => {
    const v = (surah: string, verse: number, juz: number) => ({ surah, verse_number: verse, number: verse, juz });
    const split = (surahs: string[], juz: number, verses: any[]) => splitSurahAnswersByScope(surahs, { scopeMode: 'juz', selectedJuzs: [juz] }, verses).inRangeAnswers.map((a) => a.surah);
    const verses = [v('البقرة', 5, 1), v('البقرة', 260, 3), v('ق', 10, 26)];
    assert.deepEqual(split(['البقرة', 'ق'], 26, verses), ['ق']);
    assert.deepEqual(split(['البقرة', 'ق'], 1, verses), ['البقرة']);
    assert.deepEqual(split(['البقرة', 'ق'], 3, verses), ['البقرة']);
    assert.deepEqual(split(['البقرة', 'ق'], 2, verses), []);
  });
});

describe('the server', () => {
  let rows: any[] = [];
  let nextId = 1;
  let allowed = true;
  let handler: any;
  const logged: any[] = [];
  const db = {
    from: () => {
      let filter = (_: any) => true;
      const q: any = {
        select: () => q, eq: (c: string, v: any) => { filter = (r) => r[c] === v; return q; },
        insert: (row: any) => ({ select: () => ({ single: async () => {
          if (rows.some((r) => r.keyword === row.keyword)) return { data: null, error: { code: '23505', message: 'duplicate key keyword' } };
          const made = { id: nextId++, ...JSON.parse(JSON.stringify(row)) };
          rows.push(made);
          return { data: made, error: null };
        } }) }),
        then: (ok: any, no: any) => Promise.resolve({ data: rows.filter(filter), error: null }).then(ok, no),
      };
      return q;
    },
  };
  before(async () => {
    const url = (f: string) => new URL(`../api/_lib/${f}.ts`, import.meta.url).href;
    mock.module(url('supabaseAdmin'), { namedExports: { supabaseAdmin: db } });
    mock.module(url('adminAuth'), { namedExports: { authenticateAdminRequest: async () => ({ ok: true, admin: { id: 1, permissions: {} } }) } });
    mock.module(url('adminPermissions'), { namedExports: { NOT_ALLOWED: 'no', can: () => allowed, questionSection: (t: any) => t } });
    mock.module(url('adminActivity'), { namedExports: { logAdminActivity: async (_: any, a: any) => { logged.push(a); }, formatActorPhrase: () => 'المشرف', challengeTypeArabic: (t: string) => t } });
    handler = (await import('../api/challenges')).default;
  });
  beforeEach(() => { rows = []; nextId = 1; allowed = true; logged.length = 0; });
  const send = async (questions: any) => {
    const res: any = { code: 0, body: null, status(c: number) { this.code = c; return this; }, json(b: any) { this.body = b; return this; } };
    await handler({ method: 'POST', query: {}, headers: {}, body: { type: 'SURAH', import: questions } }, res);
    return res;
  };

  test('what the card sends is saved whole, and a player is offered it in its juzs alone', async () => {
    const p = { ...first('وفي ذلكم بلاء من ربكم عظيم'), level: 'hard' as const };
    const res = await send([toSaveSurah(p)]);
    assert.deepEqual(res.body.results, [{ saved: true, id: 1 }]);
    const [row] = rows;
    assert.deepEqual([row.type, row.level, row.keyword, row.surah, row.juz], ['SURAH', 'hard', phraseText(p), 'البقرة', 1]);
    assert.deepEqual(getChallengeSurahsList(row), ['البقرة', 'الأعراف', 'إبراهيم']);
    const inJuz = (juz: number) => availableSurah(rows, { scopeMode: 'juz', selectedJuzs: [juz] });
    assert.deepEqual(Array.from({ length: 30 }, (_, i) => i + 1).filter((j) => inJuz(j).length), [1, 9, 13]);
    assert.equal(inJuz(9)[0].correctText, JSON.stringify(['الأعراف']));
    assert.equal(logged.length, 1);
  });
  test('its places are not shown to a room as if they were the answer, nor taken as verses to recite', async () => {
    const { extractCorrectSummary } = await import('../api/_lib/roundReveal');
    await send([toSaveSurah(first('وفي ذلكم بلاء من ربكم عظيم'))]);
    const summary = extractCorrectSummary(rows[0], { gameMode: 'surah', scopeMode: 'juz', selectedJuzs: [9] });
    assert.equal(summary.kind, 'surah');
    assert.equal(summary.metaText, undefined);
    assert.match(readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8'), /currentChallenge\.type !== 'SURAH' && Array\.isArray\(currentChallenge\.verses\)/);
  });
  test('fifty suggestions of the mushaf are all saved, and refused the second time', async () => {
    const fifty = suggest({ juz: 21 }).slice(0, 50).map((s) => toSaveSurah(s.phrase));
    assert.ok((await send(fifty)).body.results.every((r: any) => r.saved));
    assert.ok((await send(fifty)).body.results.every((r: any) => r.reason === 'محفوظ من قبل'));
    assert.equal(rows.length, 50);
    assert.equal((await send([...fifty, fifty[0]])).code, 400);
  });
  test('a wrong one is refused with its reason and does not stop the others', async () => {
    const good = toSaveSurah(first('قل هو الله أحد'));
    rows.push({ id: 90, type: 'STANDARD', keyword: 'نص في قسم آخر' });
    const place = (surah_id: any, verse_number: any) => ({ surah_id, verse_number });
    const { body } = await send([
      good, { ...good, keyword: '' }, { ...good, keyword: 'نص آخر هنا', places: [] }, { ...good, keyword: 'نص آخر هنا', places: [place(2, 287)] },
      { ...good, keyword: 'نص آخر هنا', places: [1, 2, 3, 4, 5, 6].map((s) => place(s, 1)) }, { ...good, keyword: 'نص في قسم آخر' }, { keyword: 'كلمتان فقط', places: [place(2, 1)] }, good, null,
    ]);
    assert.deepEqual(body.results.map((r: any) => r.saved), [true, false, false, false, false, false, false, false, false]);
    for (const [i, reason] of [[1, /ناقص/], [2, /أماكن/], [4, /6 سور/], [5, /قسم آخر/], [6, /قصيرة/], [7, /محفوظ من قبل/]] as const) assert.match(body.results[i].reason, reason);
    assert.equal(rows.length, 2);
  });
  test('not without the permission', async () => {
    allowed = false;
    assert.equal((await send([toSaveSurah(first('قل هو الله أحد'))])).code, 403);
    assert.equal(rows.length, 0);
  });
});

describe('the screen', () => {
  const card = (p: Phrase, saved = nothing, chosen = true) => renderToStaticMarkup(React.createElement(PhraseCard, { phrase: p, saved, chosen, saving: false, onChoose() {}, onChange() {} }));
  test('a card: the text, the answer, and what stops it', () => {
    const p = first('وفي ذلكم بلاء من ربكم عظيم');
    assert.ok(card(p).includes('البقرة، الأعراف، إبراهيم') && card(p).includes('data-chosen'));
    const done = card(p, savedTexts([{ type: 'SURAH', keyword: phraseText(p) }]));
    assert.ok(done.includes('محفوظ من قبل') && !done.includes('data-chosen'));
    assert.match(card(first('الحمد لله رب العالمين')), /data-problem[\s\S]*وردت في 6 سور/);
    assert.match(card(first('إن الله على كل شيء قدير')), /التشكيل مختلف في البقرة والطلاق/);
  });
  test('it opens with the juzs and how many each has, and nothing chosen', () => {
    const html = renderToStaticMarkup(React.createElement(SurahSuggestions, { challenges: [], token: null, onSaved() {}, onClose() {} }));
    assert.equal((html.match(/المحفوظ 0"/g) || []).length, 30);
    assert.ok(!html.includes('data-phrase'));
  });
  test('only admins reach it: no file of the players uses the suggestions', () => {
    const app = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
    assert.ok(!app.includes('surahSuggestions'));
    const dashboard = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    assert.match(dashboard, /activeTab === 'SURAH' && allows\('questions', 'add'\) && challengesRead/);
    assert.doesNotMatch(dashboard + readFileSync(new URL('../src/components/Admin/SurahSuggestions.tsx', import.meta.url), 'utf8').replace(/./, ''), /مقترحات من المصحف[^<]*\p{Extended_Pictographic}/u);
  });
});
