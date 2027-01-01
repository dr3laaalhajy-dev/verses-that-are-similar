/**
 * The difficulty of the questions: chosen before a solo challenge or a room, counted together with the surahs or
 * juzs, seen by the players in the waiting room, and kept by "play again".
 *   node --import tsx --experimental-test-module-mocks --test tests/question-level.test.ts
 */
import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ALL_LEVELS, chosenLevels, inLevels, levelLabel, levelOf, levelsText, roomLevelLines, roomLevels, toggleLevel, type Level } from '../api/_lib/questionLevel';
import { availableCompletion, countChoices, NO_QUESTIONS, pickCompletion } from '../src/services/completionBank';
import { availableAudio, availableSurah, countByLevel, pickSurah } from '../src/services/storedQuestions';
import { validateSurahChallengeScope } from '../src/services/JuzRepository';
import { quranData } from '../src/services/QuranRepository';
import { getSpeedQuestionDuration } from '../src/utils/challengeHelpers';

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
let nextId = 1;
const NONE = undefined;
/** One question for each of the first verses of a surah, with these difficulties in turn. */
const stored = (type: 'SURAH' | 'COMPLETION', surah: string, levels: (string | null | undefined)[], juz: number): any[] => {
  const s: any = quranData.find((x: any) => x.name === surah)!;
  const verses = s.verses.filter((v: any) => v.text.split(' ').length >= 6);
  return levels.map((level, i) => {
    const words = verses[i].text.split(' ');
    const right = words.slice(-2).join(' ');
    return {
      id: nextId++, type, level, surah, juz, keyword: type === 'SURAH' ? verses[i].text : words.slice(0, -2).join(' '),
      ...(type === 'SURAH' ? { correctText: JSON.stringify([surah]) } : { correctText: right, options: [right, 'خطأ أول', 'خطأ ثان', 'خطأ ثالث'] }),
      verses: [{ surah, number: verses[i].id, verse_number: verses[i].id, surah_number: s.id, juz, text: verses[i].text }],
    };
  });
};
const times = (n: number, level: string) => Array<string>(n).fill(level);

describe('the rule', () => {
  test('without a difficulty, or with one that is not known: medium', () => {
    for (const level of [undefined, null, '', ' ', 'medium', 'متوسط', '2', 'MEDIUM']) assert.equal(levelOf({ level }), 'medium', String(level));
    assert.deepEqual([levelOf({ level: 'easy' }), levelOf({ level: 'سهل' }), levelOf({ level: 'Hard' }), levelOf({ level: 'صعب' }), levelOf(null)], ['easy', 'easy', 'hard', 'hard', 'medium']);
    assert.equal(levelLabel({}), 'متوسط');
    // As the time of the speed challenge has it already
    for (const level of ['', undefined]) assert.equal(getSpeedQuestionDuration({ level }), getSpeedQuestionDuration({ level: 'medium' }));
  });
  test('one, two or three; the last one chosen stays', () => {
    let chosen: Level[] = [...ALL_LEVELS];
    chosen = toggleLevel(chosen, 'medium'); assert.deepEqual(chosen, ['easy', 'hard']);
    chosen = toggleLevel(chosen, 'easy'); assert.deepEqual(chosen, ['hard']);
    chosen = toggleLevel(chosen, 'hard'); assert.deepEqual(chosen, ['hard']);
    chosen = toggleLevel(chosen, 'easy'); assert.deepEqual(chosen, ['easy', 'hard'], 'in order');
  });
  test('nothing valid is all three: a room from before asks as it did', () => {
    for (const value of [undefined, null, [], ['x'], 'easy', [1, 2, 3]]) assert.deepEqual(chosenLevels(value), ALL_LEVELS);
    assert.ok(inLevels({ level: 'hard' }, undefined));
  });
});

describe('the count follows the surahs or juzs and the difficulty together', () => {
  const yusuf = ['easy', 'easy', 'easy', 'hard', NONE, 'medium'];
  const kahf = ['easy', '', null, 'hard', 'hard', 'hard', 'hard'];
  for (const [name, type, available, pick] of [
    ['complete the verse', 'COMPLETION', availableCompletion, pickCompletion], ['surah name', 'SURAH', availableSurah, pickSurah],
  ] as const) {
    const bank = [...stored(type, 'يوسف', yusuf, 12), ...stored(type, 'الكهف', kahf, 15)];
    const counts = (scope: any) => countByLevel((levels) => available(bank, { ...scope, levels }));
    test(name, () => {
      assert.deepEqual(counts({}), { easy: 4, medium: 4, hard: 5 });
      assert.deepEqual(counts({ scopeMode: 'surah', selectedSurahs: ['يوسف'] }), { easy: 3, medium: 2, hard: 1 });
      assert.deepEqual(counts({ scopeMode: 'juz', selectedJuzs: [15] }), { easy: 1, medium: 2, hard: 4 });
      assert.equal(available(bank, {}).length, 13);
      assert.equal(available(bank, { levels: ['easy', 'hard'] }).length, 9);
      assert.equal(available(bank, { scopeMode: 'surah', selectedSurahs: ['يوسف'], levels: ['hard'] }).length, 1);
    });
    test(`${name}: only the chosen difficulties are drawn, each question once, at random`, () => {
      const orders = new Set<string>();
      for (let i = 0; i < 20; i += 1) {
        const picked = pick(bank, { levels: ['easy', 'medium'] }, 20);
        assert.equal(picked.length, 8);
        assert.equal(new Set(picked.map((c) => c.id)).size, 8);
        assert.ok(picked.every((c) => levelOf(c) !== 'hard'));
        orders.add(picked.map((c) => c.id).join());
      }
      assert.ok(orders.size > 1);
    });
  }
  test('a verse asked in two difficulties is in both, and once when both are chosen', () => {
    const [q] = stored('COMPLETION', 'يوسف', ['easy'], 12);
    const bank = [q, { ...q, id: nextId++, level: 'hard' }];
    assert.deepEqual(countByLevel((levels) => availableCompletion(bank, { levels })), { easy: 1, medium: 0, hard: 1 });
    assert.equal(availableCompletion(bank, {}).length, 1);
  });
  test('audio, as production has it: 1 medium and 16 without a difficulty', () => {
    const bank = [...times(1, 'medium'), ...times(16, '')].map((level, i) => ({ id: i + 1, type: 'STANDARD', level }));
    assert.deepEqual(countByLevel((levels) => availableAudio(bank, levels)), { easy: 0, medium: 17, hard: 0 });
  });
  test('surah name: none of this difficulty does not start', () => {
    const bank = stored('SURAH', 'يوسف', times(7, 'hard'), 12);
    assert.equal(validateSurahChallengeScope(bank, { levels: ['hard'] }).isValid, true);
    const none = validateSurahChallengeScope(bank, { levels: ['easy'] });
    assert.deepEqual([none.isValid, none.errorMessage], [false, NO_QUESTIONS]);
  });
});

describe('the buttons', () => {
  const draw = async (value: Level[], counts: Record<Level, number>, onChange: (levels: Level[]) => void = () => {}) => {
    const { DifficultyPicker } = await import('../src/components/challenge/DifficultyPicker');
    return { html: renderToStaticMarkup(React.createElement(DifficultyPicker, { value, onChange, counts })), tree: (DifficultyPicker as any)({ value, onChange, counts }) };
  };
  /** Presses a button of the picker as the page would. */
  const press = (node: any, level: Level): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((n) => press(n, level)); return; }
    if (node.props?.['data-level'] === level) node.props.onClick();
    else press(node.props?.children, level);
  };
  test('three, each with how many it holds; an empty one says so', async () => {
    const list = (await draw([...ALL_LEVELS], { easy: 67, medium: 79, hard: 0 })).html.match(/<button[\s\S]*?<\/button>/g)!;
    assert.equal(list.length, 3);
    assert.ok(list.every((b) => b.includes('aria-pressed="true"')));
    assert.ok(list[0].includes('سهل') && list[0].includes('67 سؤالاً') && list[1].includes('79 سؤالاً'));
    assert.ok(list[2].includes('صعب') && list[2].includes('لا توجد أسئلة') && list[2].includes('border-dashed'));
  });
  test('pressed: on and off, and the last one does nothing', async () => {
    const got: Level[][] = [];
    press((await draw([...ALL_LEVELS], { easy: 1, medium: 1, hard: 1 }, (l) => got.push(l))).tree, 'easy');
    const last = await draw(['hard'], { easy: 1, medium: 1, hard: 1 }, (l) => got.push(l));
    press(last.tree, 'hard');
    press(last.tree, 'medium');
    assert.deepEqual(got, [['medium', 'hard'], ['medium', 'hard']]);
    assert.ok(last.html.includes('aria-disabled="true"') && last.html.includes('تبقى صعوبة واحدة مختارة على الأقل'));
  });
});

describe('the solo screen', () => {
  let app: any = {};
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app } });
  const page = async (skillsType: string, bank: any[]) => {
    app = { completionBank: bank, allChallenges: bank };
    const { SkillsCountSelectionPage } = await import('../src/pages/SkillsCountSelectionPage');
    return renderToStaticMarkup(React.createElement(SkillsCountSelectionPage, {
      skillsType, selectedSkillCount: 10, setSelectedSkillCount() {}, skillsScopeMode: 'juz', setSkillsScopeMode() {}, selectedSkillJuzs: [],
      setSelectedSkillJuzs() {}, skillSurahSearch: '', setSkillSurahSearch() {}, selectedSkillSurahs: [], setSelectedSkillSurahs() {},
      filteredSurahsList: [], handleStartSkillsSession() {}, setView() {},
    } as any));
  };
  test('every stored challenge has the three buttons, all chosen', async () => {
    const levels = ['easy', 'hard', NONE];
    const banks: [string, any[]][] = [
      ['complete', stored('COMPLETION', 'يوسف', levels, 12)], ['surah', stored('SURAH', 'يوسف', levels, 12)],
      ['audio', levels.map((level, i) => ({ id: i + 1, type: 'STANDARD', level }))],
    ];
    for (const [type, bank] of banks) {
      const html = await page(type, bank);
      assert.equal((html.match(/data-level="[^"]+" aria-pressed="true"/g) || []).length, 3, type);
      assert.equal((html.match(/سؤال واحد/g) || []).length, 3, type);
      assert.ok(html.includes('المتاح في اختيارك: 3 أسئلة'), type);
    }
    assert.deepEqual(countChoices(3), [5]);
  });
});

describe('a room', () => {
  const settings = (complete: any, surah: any, audio: any = { isSelected: false }) => ({
    gameMode: 'MIXED',
    surahFilters: { roomSettings: { ayahCompletion: complete, surahName: surah, audio }, ayahCompletion: complete, surahName: surah },
  });
  test('the players read the difficulty: one line, or one for each type when they differ', () => {
    assert.deepEqual(roomLevelLines(settings({ isSelected: true, levels: ['easy', 'hard'] }, { isSelected: false, levels: ['hard'] })), ['سهل، صعب']);
    assert.deepEqual(roomLevelLines(settings({ isSelected: true, levels: ['easy'] }, { isSelected: true, levels: ['easy'] })), ['سهل']);
    assert.deepEqual(
      roomLevelLines(settings({ isSelected: true, levels: ['easy'] }, { isSelected: true, levels: ['hard'] }, { isSelected: true, levels: [...ALL_LEVELS] })),
      ['إكمال الآية: سهل', 'اسم السورة: صعب', 'التحدي الصوتي: سهل، متوسط، صعب'],
    );
  });
  test('nothing for "who am I?", Islamic information, or a room from before', () => {
    for (const room of [
      null, {}, { surahFilters: [] },
      { gameMode: 'WHO_AM_I', surahFilters: [{ category: 'أنبياء', count: 5 }] },
      { gameMode: 'ISLAMIC', surahFilters: { islamicQuestions: { isSelected: true, levels: [1] } } },
      settings({ isSelected: true }, { isSelected: false }),
    ]) assert.deepEqual(roomLevelLines(room), []);
    assert.equal(levelsText(undefined), 'سهل، متوسط، صعب');
    assert.deepEqual(roomLevels(settings({ isSelected: true, levels: ['hard'] }, {}), 'ayahCompletion'), ['hard']);
  });
  test('made and changed with the chosen difficulty of each type', () => {
    const src = read('src/contexts/AppContext.tsx');
    for (const part of [
      /selectedSurahs: cSurahs, levels: roomSettings\.ayahCompletion\.levels/g,
      /selectedSurahs: sSurahs, levels: roomSettings\.surahName\.levels/g,
      /availableAudio\(allChallenges, roomSettings\.audio\?\.levels\)/g,
    ]) assert.equal(src.match(part)?.length, 2, String(part));
    assert.match(read('src/pages/GroupWaitingPage.tsx'), /data-waiting-levels/);
  });
  test('"play again": fresh questions of the same difficulty alone', async () => {
    process.env.SUPABASE_URL ||= 'http://localhost:1';
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
    const question = (id: number, level?: string) => ({ id, type: 'COMPLETION', level, options: ['أ', 'ب'] });
    const table = ['easy', 'easy', 'hard', 'hard', NONE, 'medium'].map((level, i) => question(i + 1, level));
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: table, error: null }) }) }) };
    mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
    const { buildRematchQuestions } = await import('../api/1v1');
    const before = [question(1, 'easy'), question(90, ''), question(91, '')];
    for (let i = 0; i < 10; i += 1) {
      const next = await buildRematchQuestions({ challengeIds: before, ...settings({ isSelected: true, levels: ['easy', 'medium'] }, { isSelected: false }) });
      assert.deepEqual(next.map((q) => q.id).sort(), [2, 5, 6]);
    }
  });
});
