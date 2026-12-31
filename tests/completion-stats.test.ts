/**
 * The numbers above the "complete the verse" questions of the admins: each is what a player is offered.
 *   node --import tsx --test tests/completion-stats.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { completionStats, type CoverageRow } from '../src/services/completionStats';
import { availableCompletion } from '../src/services/completionBank';
import { parseCompletionSurahAndJuz } from '../src/services/completionHelpers';
import { ALL_QURAN_SURAHS } from '../src/services/JuzRepository';
import { quranData } from '../src/services/QuranRepository';
import CompletionStatsPanel, { CoverageList } from '../src/components/Admin/CompletionStatsPanel';

let nextId = 1;
const stored = (surahId: number, verse: number, cut = 1, extra: any = {}) => {
  const surah = quranData[surahId - 1];
  const words = surah.verses[verse - 1].text.split(' ');
  const answer = words.slice(cut).join(' ');
  return {
    id: nextId++, type: 'COMPLETION', keyword: `${words.slice(0, cut).join(' ')} ...`, verses: [], correctText: answer,
    options: [{ text: answer, isCorrect: true }, { text: 'خيار آخر', isCorrect: false }], surah: surah.name, juz: null, ...extra,
  };
};
const range = (surahId: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => stored(surahId, from + i));
const row = (rows: CoverageRow[], id: number) => rows.find((r) => r.id === id)!;
const short = ({ count, target, state }: CoverageRow) => [count, target, state];

// يوسف 40-65 crosses from juz 12 to juz 13 (verse 53); الكوثر has 3 verses, الإخلاص 4
const yusuf = range(12, 40, 65);
const bank = [...yusuf, stored(108, 1), stored(108, 2), ...range(112, 1, 4), ...range(2, 2, 6)];

test('every surah and juz, with nothing saved: all empty', () => {
  const none = completionStats([]);
  assert.deepEqual([none.saved, none.total, none.surahs.length, none.juzs.length], [0, 0, 114, 30]);
  assert.ok([...none.surahs, ...none.juzs].every((r) => r.count === 0 && r.state === 'empty'));
});

test('a surah counts its own questions: 20 are enough, fewer are low', () => {
  const { surahs, total, saved } = completionStats(bank);
  assert.deepEqual([saved, total], [bank.length, bank.length]);
  assert.deepEqual(short(row(surahs, 12)), [26, 20, 'enough']);
  assert.deepEqual(short(row(surahs, 2)), [5, 20, 'low']);
  assert.deepEqual(short(row(surahs, 18)), [0, 20, 'empty']);
  assert.deepEqual(short(row(completionStats(yusuf.slice(0, 19)).surahs, 12)), [19, 20, 'low']);
  assert.deepEqual(short(row(completionStats(yusuf.slice(0, 20)).surahs, 12)), [20, 20, 'enough']);
});

test('a juz counts by the place of the verse, not by what was saved with it', () => {
  const { juzs } = completionStats(bank.map((c) => ({ ...c, juz: 1 })));
  assert.deepEqual(short(row(juzs, 12)), [13, 20, 'low']);
  assert.deepEqual(short(row(juzs, 13)), [13, 20, 'low']);
  assert.deepEqual(short(row(juzs, 30)), [6, 20, 'low']);
  assert.deepEqual(short(row(juzs, 1)), [5, 20, 'low']);
});

test('a short surah is compared with its verses', () => {
  const { surahs } = completionStats(bank);
  assert.deepEqual(short(row(surahs, 108)), [2, 3, 'low']);
  assert.deepEqual(short(row(surahs, 112)), [4, 4, 'enough']);
  // Every verse that can be a question has one: nothing more to add, so it is not called low
  assert.deepEqual(short(row(completionStats([stored(103, 2), stored(103, 3)]).surahs, 103)), [2, 3, 'enough']);
  assert.deepEqual(short(row(completionStats(range(109, 1, 6)).surahs, 109)), [5, 6, 'enough']);
  for (const s of quranData as any[]) {
    if (s.verses.length > 20) continue;
    const all = s.verses.filter((v: any) => v.text.split(' ').length > 1).map((v: any) => stored(s.id, v.id));
    assert.equal(row(completionStats(all).surahs, s.id).state, 'enough', s.name);
  }
});

test('the same numbers as the player, also with repeated, broken, foreign and unfiled questions', () => {
  const mixed = [
    ...bank,
    stored(12, 45, 2), // a verse that is there already, cut elsewhere
    stored(18, 10, 2, { options: [] }),
    stored(18, 11, 2, { type: 'STANDARD' }),
    stored(36, 12, 2, { surah: null, category: 'سورة يس - الجزء الثاني والعشرون' }),
    stored(67, 2, 2, { surah: null, category: '', juz: 29 }),
    stored(55, 5, 1, { surah: 'سورة الرحمن' }),
    { id: 9001, type: 'COMPLETION', keyword: 'كلام ليس من السورة', correctText: 'ب', options: ['ب', 'ج'], surah: 'مريم', juz: 16 },
  ];
  const stats = completionStats(mixed);
  assert.equal(stats.saved, mixed.length - 1);
  assert.equal(stats.total, availableCompletion(mixed).length);
  assert.equal(stats.total, bank.length + 4);
  for (const s of stats.surahs) {
    assert.equal(s.count, availableCompletion(mixed, { scopeMode: 'surah', selectedSurahs: [s.name] }).length, s.name);
  }
  for (const j of stats.juzs) {
    assert.equal(j.count, availableCompletion(mixed, { scopeMode: 'juz', selectedJuzs: [j.id] }).length, `juz ${j.id}`);
  }
});

test('fewest first, and the order of the mushaf within the same number', () => {
  const { surahs, juzs } = completionStats(bank);
  for (const rows of [surahs, juzs]) {
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = [rows[i - 1], rows[i]];
      assert.ok(a.count < b.count || (a.count === b.count && a.id < b.id));
    }
  }
  assert.equal(surahs.at(-1)!.name, 'يوسف');
});

const list = (props: any) => renderToStaticMarkup(React.createElement(CoverageList, { rows: completionStats(bank).surahs, tab: 'surahs', lowOnly: false, all: true, ...props }));

test('the list: empty, "2 من 3", the filter, and the button only for surahs and who may add', () => {
  const full = list({ onAdd: () => {} });
  assert.match(full, /data-coverage="empty"[^>]*>.*?bg-\[#fee2e2\][^>]*>لا أسئلة/);
  assert.match(full, /سورة الكوثر<\/span><span class="[^"]*bg-\[#fef3c7\][^"]*">2 من 3</);
  assert.equal(full.split('أضف سؤالاً من هذه السورة').length - 1, 114);
  assert.doesNotMatch(list({}), /أضف سؤالاً/);
  assert.doesNotMatch(list({ tab: 'juzs', rows: completionStats(bank).juzs, onAdd: () => {} }), /أضف سؤالاً/);

  const low = list({ lowOnly: true });
  assert.doesNotMatch(low, /data-coverage="enough"|سورة يوسف|سورة الإخلاص/);
  assert.match(low, /سورة الكوثر/);
  assert.match(list({ lowOnly: true, rows: [] }), /كلها مكتملة/);
});

test('the panel: the total, and never zeros when the questions were not read', () => {
  const panel = (challenges: any) => renderToStaticMarkup(React.createElement(CompletionStatsPanel, { challenges, startOpen: true }));
  assert.match(panel(bank), /الإجمالي: 37 سؤالاً/);
  assert.match(panel(bank), /dir="rtl"/);
  assert.match(panel([...bank, stored(12, 45, 2)]), /المحفوظ 38، منها 1 لا تُحسب/);
  // Closed at first: one row with the total, and nothing else takes room
  const closed = renderToStaticMarkup(React.createElement(CompletionStatsPanel, { challenges: bank }));
  assert.match(closed, /aria-expanded="false"/);
  assert.match(closed, /الإجمالي: 37 سؤالاً/);
  assert.doesNotMatch(closed, /data-coverage|القليلة فقط|فارغة/);
  assert.match(panel(bank), /aria-expanded="true".*data-coverage/s);
  assert.match(panel(undefined), /جاري حساب الأسئلة/);
  assert.match(panel(null), /تعذر تحميل الأسئلة/);
  assert.doesNotMatch(panel(null), /فارغة/);
});

test('the button opens the form that is there, with the surah chosen and no juz guessed', () => {
  for (const { name } of ALL_QURAN_SURAHS) {
    const chosen = parseCompletionSurahAndJuz(`سورة ${name}`, name, null);
    assert.deepEqual([chosen.surah, chosen.juz], [name, null]);
  }
  const page = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
  const add = page.slice(page.indexOf('const addCompletionFrom ='), page.indexOf('const resetForNextCompletion ='));
  assert.match(add, /resetForm\(\);\s+setType\('COMPLETION'\);\s+setCategory\(`سورة \$\{surah\}`\);\s+setCompletionSurah\(surah\);\s+setIsAdding\(true\);/);
  assert.match(page, /onAdd=\{allows\('questions', 'add'\) \? addCompletionFrom : undefined\}/);
});
