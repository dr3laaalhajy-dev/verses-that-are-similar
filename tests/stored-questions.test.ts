/**
 * "Surah name" and audio: players are asked the questions stored in the database, never a made-up
 * one, and each screen shows how many of them its choice really holds.
 *   node --import tsx --experimental-test-module-mocks --test tests/stored-questions.test.ts
 */
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { quranData } from '../src/services/QuranRepository';
import { countChoices, countWithin, NO_QUESTIONS } from '../src/services/completionBank';
import { availableAudio, availableSurah, pickSurah } from '../src/services/storedQuestions';
import { drawHalaqahQuestions } from '../src/services/halaqahQuestions';
import { validateSurahChallengeScope } from '../src/services/JuzRepository';

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
let nextId = 1;
/** Stored questions of a surah, one for each of its first `n` verses from `from`. */
const stored = (surah: string, n: number, juz: number, from = 0) => {
  const s = quranData.find((x: any) => x.name === surah)!;
  return s.verses.slice(from, from + n).map((v: any) => ({
    id: nextId++, type: 'SURAH', keyword: v.text, verseText: v.text, correctText: JSON.stringify([surah]), surah, juz,
    verses: [{ surah, number: v.id, verse_number: v.id, surah_number: s.id, juz, text: v.text }],
  }));
};
const scope = { scopeMode: 'surah' as const, selectedJuzs: [], selectedSurahs: ['يوسف', 'الكهف', 'مريم'] };
const outside = stored('البقرة', 25, 1, 10);
/** `n` questions inside the choice, and 25 outside it. */
const bankOf = (n: number) => [...stored('يوسف', Math.min(n, 12), 12, 3), ...stored('الكهف', Math.max(0, n - 12), 15), ...outside];
const CASES: [number, number[]][] = [
  [0, []], [4, [5]], [5, [5]], [8, [5, 10]], [10, [5, 10]], [11, [5, 10, 15]], [20, [5, 10, 15, 20]],
];

for (const [n, open] of CASES) {
  test(`${n} stored: the counts, what is played, no repeat, nothing made up, nothing from outside`, () => {
    const bank = bankOf(n);
    const ids = new Set(bank.map((c) => c.id));
    assert.equal(availableSurah(bank, scope).length, n);
    assert.deepEqual(countChoices(n), open);
    for (const wanted of [5, 10, 15, 20]) {
      for (const picked of [pickSurah(bank, scope, wanted), drawHalaqahQuestions(true, bank, scope).slice(0, wanted)]) {
        assert.equal(picked.length, countWithin(wanted, n));
        assert.equal(picked.length, Math.min(wanted, n));
        assert.equal(new Set(picked.map((c) => c.keyword)).size, picked.length);
        assert.ok(picked.every((c) => ids.has(c.id) && !c.sourceKey && scope.selectedSurahs.includes(c.surah)));
      }
    }
    assert.equal(validateSurahChallengeScope(bank, scope).isValid, n > 0);
  });
}

test('by juz: only the questions of the chosen juzs are counted', () => {
  const bank = bankOf(20);
  assert.equal(availableSurah(bank, { scopeMode: 'juz', selectedJuzs: [15] }).length, 8);
  assert.equal(availableSurah(bank, { scopeMode: 'juz', selectedJuzs: [1] }).length, 25);
  assert.equal(availableSurah(bank, {}).length, 45);
  assert.equal(availableSurah(bank, { scopeMode: 'juz', selectedJuzs: [30] }).length, 0);
});

test('none in the whole Quran either: it does not start, and the player is told', () => {
  const check = validateSurahChallengeScope([], { scopeMode: 'juz', selectedJuzs: [] });
  assert.deepEqual([check.isValid, check.errorMessage], [false, NO_QUESTIONS]);
});

test('surah name and audio never share a question', () => {
  const surah = stored('يوسف', 7, 12, 3);
  const audio = ['STANDARD', 'AUDIO', ''].flatMap((type, i) => stored('الكهف', 6, 15, i * 6).map((c) => ({ ...c, type })));
  const bank = [...surah, ...audio];
  assert.deepEqual(availableSurah(bank, {}).map((c) => c.id), surah.map((c) => c.id));
  assert.deepEqual(availableAudio(bank).map((c) => c.id), audio.map((c) => c.id));
  assert.equal(drawHalaqahQuestions(true, bank, scope).length, 7);
  assert.equal(availableSurah(audio, {}).length, 0);
  assert.equal(validateSurahChallengeScope(audio, { scopeMode: 'juz', selectedJuzs: [] }).isValid, false);
});

test('audio: the stored audio questions alone', () => {
  assert.deepEqual(availableAudio([{ id: 1, type: 'STANDARD' }, { id: 2, type: 'AUDIO' }, { id: 3 }, { id: 4, type: 'SURAH' }, { id: 5, type: 'KEYWORD' }]).map((c) => c.id), [1, 2, 3]);
  assert.deepEqual(availableAudio(null), []);
});

describe('the solo screen', () => {
  let app: any = {};
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app } });
  const page = async (allChallenges: any[], skillsType: string, wanted = 10) => {
    app = { completionBank: [], allChallenges };
    const { SkillsCountSelectionPage } = await import('../src/pages/SkillsCountSelectionPage');
    return renderToStaticMarkup(React.createElement(SkillsCountSelectionPage, {
      skillsType, selectedSkillCount: wanted, setSelectedSkillCount() {}, skillsScopeMode: 'surah', setSkillsScopeMode() {},
      selectedSkillJuzs: [], setSelectedSkillJuzs() {}, skillSurahSearch: '', setSkillSurahSearch() {}, selectedSkillSurahs: scope.selectedSurahs,
      setSelectedSkillSurahs() {}, filteredSurahsList: [], handleStartSkillsSession() {}, setView() {},
    } as any));
  };
  const open = (html: string, row: RegExp) => (html.match(row) || []).filter((b) => !/ disabled=""/.test(b)).length;

  for (const [n, choices] of CASES) {
    test(`surah name, ${n} stored`, async () => {
      const html = await page(bankOf(n), 'surah');
      assert.equal(open(html, /<button[^>]*role="radio"[^>]*aria-label="[^"]*"[^>]*>|<button[^>]*role="radio"[^>]*>/g), choices.length);
      assert.equal(html.includes('data-available-notice'), n === 4 || n === 8, '5 of 5 needs no notice');
      assert.equal(/data-skills-start[^>]*disabled=""/.test(html), n === 0);
      if (n === 0) assert.ok(html.includes(NO_QUESTIONS));
      if (n === 8) assert.ok(html.includes('المتوفر 8 أسئلة') && html.includes('ابدأ التحدي (8 أسئلة)'));
    });
    test(`audio, ${n} stored`, async () => {
      const html = await page(Array.from({ length: n }, (_, i) => ({ id: i + 1, type: 'STANDARD' })), 'audio');
      assert.equal(open(html, /<button[^>]*data-hub-row="skills-count-\d+"[^>]*>/g), choices.length);
      assert.equal(html.includes(NO_QUESTIONS), n === 0);
      if (n === 8) assert.ok(html.includes('المتوفر 8 أسئلة'));
    });
  }
});

describe('wiring', () => {
  const ctx = read('src/contexts/AppContext.tsx');
  const body = (name: string) => ctx.slice(ctx.indexOf(`const ${name} = `), ctx.indexOf('\n  };\n', ctx.indexOf(`const ${name} = `)));

  test('solo: the session holds the questions played, and no wrong option is made up', () => {
    const solo = body('handleStartSkillsSession');
    assert.match(solo, /availableSurah\(stored, chosenScope\) : availableAudio\(stored, chosenLevels\)/);
    assert.match(solo, /if \(pool\.length === 0\) \{\s+toast\.error\(NO_QUESTIONS\);\s+return;/);
    assert.match(solo, /slice\(0, count\);\s+setQuestionsCount\(finalSelection\.length\);\s+setChallenges\(finalSelection\);/);
    assert.doesNotMatch(ctx, /"يؤمنون", "يتقون"/);
  });
  test('rooms: made and changed with the stored questions, and with their real number', () => {
    for (const name of ['handleCreateV1', 'handleUpdateRoomSettings']) {
      const src = body(name);
      assert.match(src, /pickSurah\(allChallenges, /, name);
      assert.match(src, /pickUnseen\(availableAudio\(allChallenges, roomSettings\.audio\?\.levels\), audioCount/, name);
      assert.equal((src.match(/if \(picked\.length === 0\) \{/g) || []).length, 3, name);
      assert.match(src, /questionCount: finalCustomChallenges\.length,/, name);
    }
  });
  test('no screen of the players makes surah name questions', () => {
    for (const f of ['src/contexts/AppContext.tsx', 'src/pages/GroupCreatePage.tsx', 'src/services/halaqahQuestions.ts', 'src/services/JuzRepository.ts', 'src/components/challenge/HalaqahSetup.tsx', 'src/components/challenge/HalaqahChallengeModal.tsx']) {
      assert.doesNotMatch(read(f), /generateSurahChallenges|challengeGenerator/, f);
    }
  });
  test('the numbers of the server have no floor', () => {
    assert.doesNotMatch(read('api/1v1.ts'), /Math\.max\((100|24),/);
  });
});
