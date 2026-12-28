/**
 * "أكمل الآية" for players comes from the questions stored in the database, never from the generator:
 * with enough, with too few and with none, in the six ways a player gets there (solo by surahs, solo by
 * juzs, the daily challenge, creating a room, changing a room's settings, the halaqah).
 *   node --import tsx --experimental-test-module-mocks --test tests/completion-bank.test.ts
 */
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  availableCompletion, countChoices, countWithin, dailyQuestionPool, locateCompletion, mergeCompletionBanks,
  NO_COMPLETION_QUESTIONS, NO_DAILY_QUESTION, oneQuestionPerVerse, pickCompletion, questionsWord,
} from '../src/services/completionBank';
import { drawHalaqahQuestions } from '../src/services/halaqahQuestions';
import { quranData } from '../src/services/QuranRepository';
import { getJuzForVerse } from '../src/services/JuzRepository';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

let nextId = 1;
/** A question as the admin saves it: no verses, the surah and the juz in their own columns. */
const stored = (surahId: number, verse: number, cut = 2, extra: any = {}) => {
  const surah = quranData[surahId - 1];
  const words = surah.verses[verse - 1].text.split(' ');
  const answer = words.slice(cut).join(' ');
  return {
    id: nextId++, type: 'COMPLETION', keyword: `${words.slice(0, cut).join(' ')} *`, verses: [],
    options: [{ text: answer, isCorrect: true }, { text: 'خيار آخر', isCorrect: false }], correctText: answer,
    surah: surah.name, juz: getJuzForVerse(surah.name, verse), category: `سورة ${surah.name}`, ...extra,
  };
};
const range = (surahId: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => stored(surahId, from + i));

// يوسف 5-34 (juz 12), النبأ 36-40 (juz 30). Nothing from الكهف (juzs 15 and 16).
const yusuf = range(12, 5, 34);
const naba = range(78, 36, 40);
const bank = [...yusuf, ...naba];
const bankIds = new Set(bank.map((c) => c.id));

const surahs = (...selectedSurahs: string[]) => ({ scopeMode: 'surah' as const, selectedJuzs: [], selectedSurahs });
const juzs = (...selectedJuzs: number[]) => ({ scopeMode: 'juz' as const, selectedJuzs, selectedSurahs: [] });
const verseOf = (c: any) => { const p = locateCompletion(c)!; return `${p.surahId}:${p.verse}`; };
const allStoredOnce = (picked: any[]) => {
  assert.ok(picked.every((c) => bankIds.has(c.id)), 'only questions of the database');
  assert.ok(picked.every((c) => !c.sourceKey), 'nothing generated');
  assert.equal(new Set(picked.map(verseOf)).size, picked.length, 'no verse twice');
};

// The three modes that take a scope and a count share one rule; the halaqah has its own list.
const modes: Record<string, (scope: any, count: number) => any[]> = {
  'solo (surahs or juzs)': (scope, count) => availableCompletion(mergeCompletionBanks([], bank), scope).slice(0, count),
  'creating a room': (scope, count) => pickCompletion(bank, scope, count, []),
  'changing a room': (scope, count) => pickCompletion(bank, scope, count, yusuf.map((c) => `db:${c.id}`)),
  halaqah: (scope, count) => drawHalaqahQuestions(false, bank, scope).slice(0, count),
};
for (const [mode, ask] of Object.entries(modes)) {
  describe(mode, () => {
    test('enough questions: exactly the number asked for, all from the choice', () => {
      for (const scope of [surahs('يوسف'), juzs(12)]) {
        const picked = ask(scope, 20);
        assert.equal(picked.length, 20);
        assert.ok(picked.every((c) => c.surah === 'يوسف'));
        allStoredOnce(picked);
      }
    });
    test('too few: what there is, not filled from the generator or from outside the choice', () => {
      for (const scope of [surahs('النبأ'), juzs(30)]) {
        const picked = ask(scope, 20);
        assert.equal(picked.length, 5);
        assert.ok(picked.every((c) => verseOf(c).startsWith('78:')));
        allStoredOnce(picked);
      }
    });
    test('none: an empty list, no error', () => {
      assert.deepEqual(ask(surahs('الكهف'), 5), []);
      assert.deepEqual(ask(juzs(15, 16), 5), []);
    });
  });
}

describe('daily challenge', () => {
  test('stored verse questions when there are any, few or many', () => {
    assert.equal(dailyQuestionPool(yusuf, bank), yusuf);
    assert.deepEqual(dailyQuestionPool([naba[0]], bank), [naba[0]]);
  });
  test('none: another stored question with options; a question without options never reaches the screen', () => {
    const withOptions = { id: 900, type: 'SURAH', keyword: 'سؤال', options: ['أ', 'ب'], correctText: 'ب' };
    const audio = { id: 901, type: 'STANDARD', keyword: 'آية', verses: [{ surah: 'البقرة' }] };
    assert.deepEqual(dailyQuestionPool([], [audio, withOptions]), [withOptions]);
    assert.deepEqual(dailyQuestionPool([], [audio]), []);
    assert.deepEqual(dailyQuestionPool([], []), []);
  });
});

describe('the count shown is the real one', () => {
  test('the same verse cut at another word counts once, whichever comes first', () => {
    const twice = [stored(12, 5, 2), stored(12, 5, 4), stored(12, 6)];
    for (let i = 0; i < 30; i++) assert.equal(oneQuestionPerVerse(twice).length, 2);
    assert.equal(drawHalaqahQuestions(false, twice, surahs('يوسف')).length, 2);
  });
  test('broken questions and other types are not counted', () => {
    const broken = [
      stored(12, 7, 2, { options: [] }),
      stored(12, 8, 2, { options: ['وحيد'], correctText: 'وحيد' }),
      stored(12, 9, 2, { options: ['أ', 'ب'], correctText: 'ج' }),
      stored(12, 10, 2, { type: 'SURAH' }),
    ];
    assert.deepEqual(availableCompletion([...broken, stored(12, 11)]).map((c) => c.surah), ['يوسف']);
  });
  test('one-letter surahs match themselves only', () => {
    const sad = stored(38, 5);
    assert.deepEqual(availableCompletion([sad, ...yusuf, ...range(28, 5, 7)], surahs('ص')).map((c) => c.id), [sad.id]);
  });
  test('older rows: the surah and the juz are read from the first verse or the category', () => {
    const old = [
      stored(12, 5, 2, { surah: null, juz: null, category: '', verses: [{ surah: 'سورة يوسف', juz: 12 }] }),
      stored(12, 6, 2, { surah: null, juz: null, category: 'سورة يوسف - الجزء 12' }),
      stored(12, 7, 2, { surah: null, juz: null, category: 'الجزء الثاني عشر', keyword: 'نص بلا سورة' }),
    ];
    assert.equal(availableCompletion(old, surahs('يوسف')).length, 2);
    assert.equal(availableCompletion(old, juzs(12)).length, 3);
    assert.equal(availableCompletion(old, juzs(2)).length, 0);
  });
  test('nothing chosen, or all 30 juzs, is the whole Quran', () => {
    for (const scope of [{}, juzs(), surahs(), juzs(...Array.from({ length: 30 }, (_, i) => i + 1))]) {
      assert.equal(availableCompletion(bank, scope).length, bank.length);
    }
  });
  test('a missing bank is an empty one', () => {
    assert.deepEqual(availableCompletion(null), []);
    assert.deepEqual(mergeCompletionBanks(null, undefined, [{ id: 1, type: 'STANDARD' }]), []);
  });
});

describe('the counts offered', () => {
  test('never more than there is; all of it when it is not one of the four', () => {
    assert.deepEqual(countChoices(), [5, 10, 15, 20]);
    assert.deepEqual(countChoices(117), [5, 10, 15, 20]);
    assert.deepEqual(countChoices(15), [5, 10, 15]);
    assert.deepEqual(countChoices(7), [5, 7]);
    assert.deepEqual(countChoices(3), [3]);
    assert.deepEqual(countChoices(0), []);
  });
  test('the count in force is always one of those offered', () => {
    for (let available = 1; available <= 30; available++) {
      for (const wanted of [5, 10, 15, 20]) {
        assert.ok(countChoices(available).includes(countWithin(wanted, available)), `${wanted} of ${available}`);
      }
    }
  });
  test('wording', () => {
    assert.deepEqual([1, 2, 5, 11].map(questionsWord), ['سؤال واحد', 'سؤالان', '5 أسئلة', '11 سؤالاً']);
  });
});

describe('the solo screen', () => {
  let app: any = {};
  const page = async (completionBank: any[], selectedSkillSurahs: string[], skillsType = 'complete') => {
    app = { completionBank, allChallenges: [] };
    const { SkillsCountSelectionPage } = await import('../src/pages/SkillsCountSelectionPage');
    return renderToStaticMarkup(React.createElement(SkillsCountSelectionPage, {
      skillsType, selectedSkillCount: 10, setSelectedSkillCount() {}, skillsScopeMode: 'surah', setSkillsScopeMode() {},
      selectedSkillJuzs: [], setSelectedSkillJuzs() {}, skillSurahSearch: '', setSkillSurahSearch() {}, selectedSkillSurahs,
      setSelectedSkillSurahs() {}, filteredSurahsList: [], handleStartSkillsSession() {}, setView() {},
    } as any));
  };
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app } });
  const offered = (html: string) => [...html.matchAll(/role="radio"[^>]*>\s*<span[^>]*>(\d+)</g)].map((m) => Number(m[1]));
  const startIsDisabled = (html: string) => /<button[^>]*data-skills-start[^>]*disabled=""/.test(html);

  test('enough, too few, none', async () => {
    const enough = await page(bank, ['يوسف']);
    assert.deepEqual(offered(enough), [5, 10, 15, 20]);
    assert.match(enough, /المتاح في اختيارك: 30 سؤالاً/);
    assert.ok(!startIsDisabled(enough));

    const few = await page(naba.slice(0, 3), ['النبأ']);
    assert.deepEqual(offered(few), [3]);
    assert.match(few, /ابدأ التحدي \(3 أسئلة\)/);
    assert.ok(!startIsDisabled(few));

    const none = await page(bank, ['الكهف']);
    assert.deepEqual(offered(none), []);
    assert.ok(none.includes(NO_COMPLETION_QUESTIONS));
    assert.ok(startIsDisabled(none));
  });
  test('the surah-name challenge keeps its four counts', async () => {
    assert.deepEqual(offered(await page([], [], 'surah')), [5, 10, 15, 20]);
  });
});

describe('wiring', () => {
  const ctx = read('src/contexts/AppContext.tsx');
  const between = (from: string, to: string) => {
    const i = ctx.indexOf(from);
    assert.ok(i >= 0, from);
    return ctx.slice(i, ctx.indexOf(to, i));
  };

  test('no file a player runs calls the completion generator', () => {
    const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[];
    const callers = files.filter((f) => /\.tsx?$/.test(f) && read(`src/${f}`).includes('generateCompletionChallenges'));
    assert.deepEqual(callers, ['services/challengeGenerator.ts']);
  });
  test('solo: stored questions of the choice, and a message instead of an empty screen', () => {
    const solo = between('const handleStartSkillsSession = ', "setView('challenge');");
    assert.match(solo, /pool = availableCompletion\(mergeCompletionBanks\(pool, completionBank\), \{/);
    assert.match(solo, /if \(pool\.length === 0\) \{\s+toast\.error\(NO_COMPLETION_QUESTIONS\);\s+return;/);
  });
  test('rooms: creating and changing pick from the bank and stop with the message when it is empty', () => {
    for (const [from, to, stop] of [
      ['const handleCreateV1 = ', 'const requestBody = {\n        action: \'create\',\n        player1Id: playerUsername || playerName,\n        player1Name: playerName,\n        name: v1RoomName.trim() || \'غرفة', 'return;'],
      ['const handleUpdateRoomSettings = ', '// Execute update directly', 'return false;'],
    ]) {
      const part = between(from, to);
      assert.match(part, /const picked = pickCompletion\(\s+completionBank,/, from);
      const none = part.slice(part.indexOf('if (picked.length === 0) {'));
      assert.ok(none.slice(0, 200).includes('toast.error(NO_COMPLETION_QUESTIONS);') && none.slice(0, 200).includes(stop), from);
      assert.match(part, /if \(picked\.length < completeCount\) \{\s+toast\.info\(/, from);
    }
  });
  test('the create screen shows the real number, with no floor of 50', () => {
    const page = read('src/pages/GroupCreatePage.tsx');
    assert.match(page, /availableCompletion\(completionBank, \{/);
    assert.doesNotMatch(page, /Math\.max\(pool\.length, 50\)/);
  });
  test('daily: told when there is nothing, when starting it and when resuming it', () => {
    assert.match(between('const handleStartDaily = ', "setChallengeMode('daily')"), /completionChallenges\.length === 0[\s\S]*toast\.error\(NO_DAILY_QUESTION\);[\s\S]*return;/);
    assert.match(read('src/pages/ChallengeGamePage.tsx'), /!currentChallenge && challengeMode === 'daily'[\s\S]{0,300}\{NO_DAILY_QUESTION\}/);
    assert.ok(NO_DAILY_QUESTION.startsWith('لا توجد أسئلة'));
  });
});
