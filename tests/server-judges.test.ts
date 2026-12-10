/**
 * Phase A of "the server judges group answers" (api/_lib/answerJudge.ts, api/1v1.ts):
 *   - the new format (answer) is judged by the server, same points scale as the app
 *   - the legacy format (isCorrect, the current app / old APKs) is accepted with limits
 *   - the copies in api/_lib give the same results as the app's own functions
 *   node --import tsx --experimental-test-module-mocks --test tests/server-judges.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  questionKind,
  judgeChoice,
  judgeSurah,
  legacyAnswerScore,
  scoreAnswer,
  audioVerseCap,
  roomAudioCap,
  surahAnswerLists,
  recordAnswerFormat,
  answerFormatCounts,
  AUDIO_VERSES_FALLBACK,
} from '../api/_lib/answerJudge.ts';
import * as serverScope from '../api/_lib/quranScope.ts';
import * as serverText from '../api/_lib/arabicText.ts';
import * as appScope from '../src/services/JuzRepository.ts';
import * as appArabic from '../src/utils/arabic.ts';
import { superNormalizeArabic as appSuperNormalize } from '../src/utils/challengeHelpers.ts';

// ── Questions shaped like the ones rooms store in challengeIds ──
/** complete the verse from the challenges table: string options, correctText with diacritics */
export const DB_COMPLETION = {
  id: 501, type: 'COMPLETION', keyword: 'وأقيموا', correctText: 'الصَّلَاةَ',
  options: ['الصلاة', 'الزكاة', 'الصيام', 'الحج'],
};
/** generated "complete the verse" (id 98000+): option objects flagged isCorrect */
export const GEN_COMPLETION = {
  id: 98000, type: 'COMPLETION', keyword: 'إن الله', correctText: 'غَفُورٌ رَحِيمٌ',
  options: [
    { text: 'غَفُورٌ رَحِيمٌ', isCorrect: true },
    { text: 'سميع عليم', isCorrect: false },
    { text: 'عزيز حكيم', isCorrect: false },
    { text: 'لطيف خبير', isCorrect: false },
  ],
};
/** Islamic question (id 990000+): type COMPLETION, options flagged, correctText */
export const ISLAMIC = {
  id: 990000, type: 'COMPLETION', keyword: 'أول من أسلم من الرجال؟', correctText: 'أبو بكر الصديق',
  options: [
    { text: 'أبو بكر الصديق', isCorrect: true },
    { text: 'عمر بن الخطاب', isCorrect: false },
    { text: 'عثمان بن عفان', isCorrect: false },
    { text: 'علي بن أبي طالب', isCorrect: false },
  ],
};
/** surah name: two surahs, Al-Baqarah verse 5 (juz 1) and Aal-Imran verse 5 (juz 3) */
export const SURAH_Q = {
  id: 85000, type: 'SURAH', keyword: 'نص', correctText: JSON.stringify(['البقرة', 'آل عمران']),
  verses: [{ id: 'a', number: 5, surah: 'البقرة', juz: 1 }, { id: 'b', number: 5, surah: 'آل عمران', juz: 3 }],
};
export const AUDIO_Q = { id: 7, type: 'STANDARD', keyword: 'كلمة', verses: [{ id: 1 }, { id: 2 }, { id: 3 }] };

const JUZ1_ROOM = { gameMode: 'SURAH', selected_juz: [1] };
const OPEN_ROOM = { gameMode: 'SURAH' };

describe('question kinds (same rule as the app roomGameMode)', () => {
  test('type first, then the room game mode', () => {
    assert.equal(questionKind(DB_COMPLETION), 'choice');
    assert.equal(questionKind(ISLAMIC), 'choice');
    assert.equal(questionKind(SURAH_Q), 'surah');
    assert.equal(questionKind(AUDIO_Q), 'audio');
    assert.equal(questionKind({ type: 'AUDIO' }), 'audio');
    assert.equal(questionKind({}, { gameMode: 'ISLAMIC' }), 'choice');
    assert.equal(questionKind({}, { gameMode: 'COMPLETION' }), 'choice');
    assert.equal(questionKind({}, { gameMode: 'SURAH' }), 'surah');
    assert.equal(questionKind({}, { gameMode: 'STANDARD' }), 'audio');
    assert.equal(questionKind({}), 'audio');
  });
});

describe('choice questions judged by the server', () => {
  test('complete the verse (table): right / wrong, diacritics in correctText do not matter', () => {
    assert.equal(judgeChoice(DB_COMPLETION, 'الصلاة'), true);
    assert.equal(judgeChoice(DB_COMPLETION, 'الزكاة'), false);
    assert.equal(judgeChoice(DB_COMPLETION, 'الصيام'), false);
  });

  test('generated question: option objects (isCorrect) decide; diacritics / hamza in the sent text', () => {
    assert.equal(judgeChoice(GEN_COMPLETION, 'غَفُورٌ رَحِيمٌ'), true);
    assert.equal(judgeChoice(GEN_COMPLETION, 'غفور رحيم'), true); // same option without diacritics
    assert.equal(judgeChoice(GEN_COMPLETION, 'عزيز حكيم'), false);
  });

  test('Islamic question: hamza forms (أ / ا) of the chosen option', () => {
    assert.equal(judgeChoice(ISLAMIC, 'أبو بكر الصديق'), true);
    assert.equal(judgeChoice(ISLAMIC, 'ابو بكر الصديق'), true);
    assert.equal(judgeChoice(ISLAMIC, 'عمر بن الخطاب'), false);
    assert.equal(judgeChoice(ISLAMIC, 'علي بن ابي طالب'), false);
  });

  test('a text that is not one of the options is wrong (no "all options in one text")', () => {
    assert.equal(judgeChoice(ISLAMIC, ISLAMIC.options.map((o) => o.text).join(' ')), false);
    assert.equal(judgeChoice(DB_COMPLETION, 'الصلاة الزكاة الصيام الحج'), false);
    assert.equal(judgeChoice(DB_COMPLETION, ''), false);
    assert.equal(judgeChoice(DB_COMPLETION, 42 as any), false);
    assert.equal(judgeChoice(DB_COMPLETION, null), false);
  });

  test('no options stored: only the right answer itself; no right answer stored: cannot judge', () => {
    const noOptions = { type: 'COMPLETION', correctText: 'يعلمون' };
    assert.equal(judgeChoice(noOptions, 'يَعْلَمُونَ'), true);
    assert.equal(judgeChoice(noOptions, 'لا يعلمون شيئا يعلمون'), false);
    assert.equal(judgeChoice({ type: 'COMPLETION', options: ['أ', 'ب'] }, 'أ'), null);
  });

  test('an option containing the right answer counts, like the app (text "includes" rule)', () => {
    const q = { type: 'COMPLETION', correctText: 'يعلمون', options: ['يعلمون', 'لا يعلمون', 'يفقهون'] };
    assert.equal(judgeChoice(q, 'لا يعلمون'), true); // same as handleConfirmAnswer today
  });
});

describe('surah name judged by the server', () => {
  test('the room range splits required and bonus surahs (juz 1: Al-Baqarah required)', () => {
    assert.deepEqual(surahAnswerLists(SURAH_Q, JUZ1_ROOM).required, ['البقرة']);
    assert.deepEqual(surahAnswerLists(SURAH_Q, JUZ1_ROOM).bonus, ['آل عمران']);
    assert.deepEqual(surahAnswerLists(SURAH_Q, OPEN_ROOM).required, ['البقرة', 'آل عمران']);
  });

  test('full answer: 1 point per required surah, right', () => {
    assert.deepEqual(judgeSurah(SURAH_Q, OPEN_ROOM, ['البقرة', 'آل عمران']), {
      isCorrect: true, basePoints: 2, bonusPoints: 0, pointsEarned: 2, discoveredBonusSurahs: [],
    });
  });

  test('"سورة", diacritics, taa marbuta and hamza forms are accepted', () => {
    const r = judgeSurah(SURAH_Q, OPEN_ROOM, ['سورة البقره', 'ال عمران']);
    assert.equal(r.isCorrect, true);
    assert.equal(r.basePoints, 2);
    assert.equal(judgeSurah(SURAH_Q, OPEN_ROOM, ['البَقَرَة', 'آلِ عِمْرَانَ']).basePoints, 2);
  });

  test('partial answer: points for what is right, not right overall', () => {
    const r = judgeSurah(SURAH_Q, OPEN_ROOM, ['البقرة', 'النساء']);
    assert.deepEqual([r.isCorrect, r.basePoints, r.bonusPoints], [false, 1, 0]);
  });

  test('new bonus surah outside the range: +2; also from the bonus box', () => {
    const typed = judgeSurah(SURAH_Q, JUZ1_ROOM, ['البقرة', 'آل عمران']);
    // juz 1 room: one box (Al-Baqarah); the second typed name is beyond the boxes and not read
    assert.deepEqual([typed.isCorrect, typed.basePoints, typed.bonusPoints], [true, 1, 0]);
    const box = judgeSurah(SURAH_Q, JUZ1_ROOM, ['البقرة'], 'أل عمران');
    assert.deepEqual([box.isCorrect, box.basePoints, box.bonusPoints, box.pointsEarned], [true, 1, 2, 3]);
    assert.deepEqual(box.discoveredBonusSurahs, ['آل عمران']);
    const bonusOnly = judgeSurah(SURAH_Q, JUZ1_ROOM, ['آل عمران']);
    assert.deepEqual([bonusOnly.isCorrect, bonusOnly.basePoints, bonusOnly.bonusPoints], [false, 0, 2]);
  });

  test('the same bonus surah twice counts once; the same required surah twice counts once', () => {
    const r = judgeSurah(SURAH_Q, JUZ1_ROOM, ['آل عمران'], 'آل عمران');
    assert.equal(r.bonusPoints, 2);
    const twice = judgeSurah(SURAH_Q, OPEN_ROOM, ['البقرة', 'البقرة']);
    assert.deepEqual([twice.isCorrect, twice.basePoints], [false, 1]);
  });

  test('range by surah (room_settings): the chosen surah is required, the other is bonus', () => {
    const room = { gameMode: 'SURAH', room_settings: { surahName: { isSelected: true, scopeMode: 'surah', selectedSurahs: ['آل عمران'] } } };
    assert.deepEqual(surahAnswerLists(SURAH_Q, room).required, ['آل عمران']);
    const r = judgeSurah(SURAH_Q, room, ['آل عمران'], 'البقرة');
    assert.deepEqual([r.isCorrect, r.basePoints, r.bonusPoints], [true, 1, 2]);
  });

  test('sending every surah name reads only the boxes the app shows', () => {
    const all = serverScope.ALL_QURAN_SURAHS.map((s) => s.name);
    const r = judgeSurah(SURAH_Q, JUZ1_ROOM, all, 'آل عمران');
    assert.ok(r.pointsEarned <= 3); // 1 box (+1 if it is Al-Baqarah) + the bonus box (+2)
    assert.deepEqual(pick(judgeSurah(SURAH_Q, OPEN_ROOM, all)), [false, 1, 0, 1]); // 2 boxes read: "الفاتحة", "البقرة"
  });
});

describe('audio: at most the question verses', () => {
  test('cap = stored verses, else the fallback', () => {
    assert.equal(audioVerseCap(AUDIO_Q), 3);
    assert.equal(audioVerseCap({ type: 'STANDARD' }), AUDIO_VERSES_FALLBACK);
    assert.equal(roomAudioCap([AUDIO_Q, DB_COMPLETION, { type: 'AUDIO' }, SURAH_Q]), 3 + AUDIO_VERSES_FALLBACK);
    assert.equal(roomAudioCap([DB_COMPLETION, SURAH_Q]), 0);
  });

  test('new format: matched verses capped; all verses = right', () => {
    assert.deepEqual(pick(scoreAnswer(AUDIO_Q, {}, { answer: { matchedVerses: 99 } })), [true, 3, 0, 3]);
    assert.deepEqual(pick(scoreAnswer(AUDIO_Q, {}, { answer: { matchedVerses: 2 } })), [false, 2, 0, 2]);
    assert.deepEqual(pick(scoreAnswer(AUDIO_Q, {}, { answer: { matchedVerses: -4 } })), [false, 0, 0, 0]);
  });
});

const pick = (s: { isCorrect: boolean; basePoints: number; bonusPoints: number; pointsEarned: number }) =>
  [s.isCorrect, s.basePoints, s.bonusPoints, s.pointsEarned];

describe('scoreAnswer: new format vs legacy', () => {
  test('new format ignores isCorrect / points sent by the app', () => {
    const s = scoreAnswer(DB_COMPLETION, {}, { answer: { optionText: 'الزكاة' }, isCorrect: true, pointsEarned: 50, basePoints: 50, bonusPoints: 50, score: 999 });
    assert.equal(s.format, 'server');
    assert.deepEqual(pick(s), [false, 0, 0, 0]);
    const right = scoreAnswer(DB_COMPLETION, {}, { answer: { optionText: 'الصلاة' }, isCorrect: false });
    assert.deepEqual(pick(right), [true, 1, 0, 1]);
  });

  test('new format: answer null (skip / time over) is wrong', () => {
    const s = scoreAnswer(ISLAMIC, {}, { answer: null, isCorrect: true });
    assert.equal(s.format, 'server');
    assert.deepEqual(pick(s), [false, 0, 0, 0]);
  });

  test('new format the server cannot judge falls back to the legacy limits', () => {
    const s = scoreAnswer({ type: 'COMPLETION', options: ['أ', 'ب'] }, {}, { answer: { optionText: 'أ' }, isCorrect: true, pointsEarned: 9 });
    assert.equal(s.format, 'legacy');
    assert.deepEqual(pick(s), [true, 1, 0, 1]);
    const noQuestion = scoreAnswer(null, {}, { answer: { optionText: 'x' }, isCorrect: true });
    assert.equal(noQuestion.format, 'legacy');
    assert.equal(noQuestion.pointsEarned, 1);
  });

  test('legacy choice: isCorrect trusted, at most 1 point, pointsEarned / basePoints ignored', () => {
    assert.deepEqual(pick(legacyAnswerScore(DB_COMPLETION, {}, { isCorrect: true, pointsEarned: 50, basePoints: 40, bonusPoints: 10 })), [true, 1, 0, 1]);
    assert.deepEqual(pick(legacyAnswerScore(DB_COMPLETION, {}, { isCorrect: false, pointsEarned: 50 })), [false, 0, 0, 0]);
    assert.deepEqual(pick(legacyAnswerScore(DB_COMPLETION, {}, { isCorrect: 'true' })), [false, 0, 0, 0]);
    assert.deepEqual(pick(legacyAnswerScore(AUDIO_Q, {}, { isCorrect: true, pointsEarned: 3 })), [true, 1, 0, 1]);
  });

  test('legacy surah: basePoints at most the surahs, bonus at most 2 per surah left', () => {
    // 2 surahs in the question
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, JUZ1_ROOM, { isCorrect: true, basePoints: 1, bonusPoints: 2, pointsEarned: 3 })), [true, 1, 2, 3]); // real app answer kept
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, OPEN_ROOM, { isCorrect: true, basePoints: 2, bonusPoints: 0 })), [true, 2, 0, 2]);
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, OPEN_ROOM, { isCorrect: true, basePoints: 9, bonusPoints: 10, pointsEarned: 99 })), [true, 2, 0, 2]);
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, OPEN_ROOM, { isCorrect: false, basePoints: 0, bonusPoints: 9 })), [false, 0, 4, 4]);
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, OPEN_ROOM, { isCorrect: false, basePoints: 1, bonusPoints: 3 })), [false, 1, 2, 3]);
    assert.deepEqual(pick(legacyAnswerScore(SURAH_Q, OPEN_ROOM, { isCorrect: true, basePoints: -5, bonusPoints: 'x' })), [true, 0, 0, 0]);
  });

  test('away: 0 points and not right in both formats; wasCorrect kept', () => {
    const n = scoreAnswer(DB_COMPLETION, {}, { answer: { optionText: 'الصلاة' }, awayFlag: true });
    assert.deepEqual(pick(n), [false, 0, 0, 0]);
    assert.equal(n.wasCorrect, true);
    const l = scoreAnswer(DB_COMPLETION, {}, { isCorrect: true, awayFlag: true });
    assert.deepEqual(pick(l), [false, 0, 0, 0]);
    assert.equal(l.wasCorrect, true);
  });

  test('the format share is counted for the server log', () => {
    const before = answerFormatCounts();
    const line = recordAnswerFormat('legacy', 'choice');
    recordAnswerFormat('server', 'surah');
    const after = answerFormatCounts();
    assert.equal(after.legacy, before.legacy + 1);
    assert.equal(after.server, before.server + 1);
    assert.match(line, /^\[submit-answer\] format=legacy kind=choice \| this instance: server=\d+ legacy=\d+ \(\d+% legacy\)$/);
  });
});

// ---------------------------------------------------------------------------
// The api/_lib copies give the same results as the app's functions
// ---------------------------------------------------------------------------
describe('api/_lib copies = the app functions', () => {
  const names = serverScope.ALL_QURAN_SURAHS.map((s) => s.name);
  const texts = [
    ...names, ...names.map((n) => 'سورة ' + n), 'البقره', 'ال عمران', 'أل عمران', 'الإسراء', 'الاسراء',
    'يَٰبَنِيٓ إِسْرَٰٓءِيلَ', 'الصَّلَوٰةَ', 'هَٰٓؤُلَآءِ', 'غَفُورٌ رَّحِيمٌ', 'لَٰكِنَّ', '  ', '', 'abc ١٢٣',
  ];

  test('data tables are identical', () => {
    assert.deepEqual(serverScope.ALL_QURAN_SURAHS, appScope.ALL_QURAN_SURAHS);
    assert.deepEqual(serverScope.juzBoundaries, appScope.juzBoundaries);
    assert.deepEqual(serverScope.JUZ_NAMES_AR, appScope.JUZ_NAMES_AR);
  });

  test('text normalization: same output for every surah name and sample texts', () => {
    for (const t of texts) {
      assert.equal(serverText.normalizeArabicText(t), appArabic.normalizeArabicText(t), t);
      assert.equal(serverText.normalizeSurahName(t), appArabic.normalizeSurahName(t), t);
      assert.equal(serverText.superNormalizeArabic(t), appSuperNormalize(t), t);
    }
  });

  test('juz of every surah and of sample verses', () => {
    for (const s of serverScope.ALL_QURAN_SURAHS) {
      assert.deepEqual(serverScope.getJuzsForSurah(s.name), appScope.getJuzsForSurah(s.name));
      for (const v of [1, 7, 50, 141, 142, 200, 286]) {
        assert.deepEqual(serverScope.getJuzForVerse(s.name, v), appScope.getJuzForVerse(s.name, v));
        assert.deepEqual(serverScope.getTrueJuzForPosition(s.name, v, 3), appScope.getTrueJuzForPosition(s.name, v, 3));
      }
    }
  });

  test('room range and the required / bonus split', () => {
    const rooms = [
      {}, JUZ1_ROOM, OPEN_ROOM, { selected_juz: [3, 4] }, { selected_surahs: ['البقرة'] },
      { surahFilters: { scopeMode: 'surah', surahs: ['آل عمران'] } }, { categoryFilter: 'الجزء الأول' },
      { room_settings: { surahName: { isSelected: true, scopeMode: 'juz', selectedJuzRange: [2] } } },
      { room_settings: { ayahCompletion: { isSelected: true, scopeMode: 'surah', selectedSurahs: ['يس'] } } },
    ];
    const questions = [
      SURAH_Q,
      { type: 'SURAH', correctText: 'الفاتحة' },
      { type: 'SURAH', correctText: JSON.stringify(['يس', 'الملك', 'البقرة']), surah: 'الكهف', verses: [{ surah: 'الكهف', number: 10 }] },
    ];
    for (const room of rooms) {
      for (const type of ['SURAH', 'COMPLETION']) {
        assert.deepEqual(serverScope.getActiveScope(room, null, null, null, type), appScope.getActiveScope(room, null, null, null, type));
      }
      for (const q of questions) {
        assert.deepEqual(serverScope.getChallengeSurahsList(q), appScope.getChallengeSurahsList(q));
        const scope = appScope.getActiveScope(room, null, null, null, 'SURAH');
        assert.deepEqual(
          serverScope.splitSurahAnswersByScope(serverScope.getChallengeSurahsList(q), scope, (q as any).verses || []),
          appScope.splitSurahAnswersByScope(appScope.getChallengeSurahsList(q), scope, (q as any).verses || [])
        );
      }
    }
  });

  test('the copied function sources are the same text as in src', () => {
    const app = readFileSync(new URL('../src/services/JuzRepository.ts', import.meta.url), 'utf8');
    const server = readFileSync(new URL('../api/_lib/quranScope.ts', import.meta.url), 'utf8');
    const block = (src: string, name: string) => {
      const start = src.indexOf(`export const ${name}`);
      assert.ok(start >= 0, name);
      const end = src.indexOf('\n};\n', start);
      const endArr = src.indexOf('\n];\n', start);
      const stop = [end, endArr].filter((i) => i > 0).sort((a, b) => a - b)[0];
      return src.slice(start, stop);
    };
    for (const n of ['juzBoundaries', 'JUZ_NAMES_AR', 'ALL_QURAN_SURAHS', 'getJuzsForSurah', 'getJuzForVerse', 'getTrueJuzForPosition', 'getActiveScope', 'splitSurahAnswersByScope', 'getChallengeSurahsList']) {
      assert.equal(block(server, n), block(app, n), n);
    }
  });
});
