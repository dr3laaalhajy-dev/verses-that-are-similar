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
  answerFormatLogLine,
  ANSWER_FORMAT_LOG_EVERY,
  AUDIO_VERSES_FALLBACK,
} from '../api/_lib/answerJudge.ts';
import * as serverScope from '../api/_lib/quranScope.ts';
import * as serverText from '../api/_lib/arabicText.ts';
import * as appScope from '../src/services/JuzRepository.ts';
import { isChosenOptionCorrect } from '../api/_lib/optionMatch.ts';
import { islamicCategoriesData } from '../src/data/islamicCategories/index.ts';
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

  test('an option containing the right answer is wrong (no "includes" rule, same as the app optionMatch)', () => {
    const q = { type: 'COMPLETION', correctText: 'يعلمون', options: ['يعلمون', 'لا يعلمون', 'يفقهون'] };
    assert.equal(judgeChoice(q, 'لا يعلمون'), false);
    assert.equal(judgeChoice(q, 'يعلمون'), true);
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

  test('the format line is logged once every 50 answers, not per answer (every answer is still counted)', () => {
    assert.equal(ANSWER_FORMAT_LOG_EVERY, 50);
    const start = answerFormatCounts();
    const lines: string[] = [];
    for (let i = 0; i < 100; i++) {
      const l = answerFormatLogLine(i % 2 ? 'server' : 'legacy', 'choice');
      if (l) lines.push(l);
    }
    assert.equal(lines.length, 2);
    const end = answerFormatCounts();
    assert.equal(end.server + end.legacy, start.server + start.legacy + 100);
    assert.match(lines[0], /^\[submit-answer\] format=\w+ kind=choice \| this instance: /);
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

// ---------------------------------------------------------------------------
// Server: api/1v1.ts submit-answer with a fake database
// ---------------------------------------------------------------------------
import { mock, before, beforeEach } from 'node:test';

type Row = Record<string, any>;
const clone = (x: any) => JSON.parse(JSON.stringify(x));
class Db {
  tables: Record<string, Row[]> = {};
  /** Random delay before every query (to interleave concurrent requests). */
  delayMs = 0;
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Qy(this, t); }
}
class Qy {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any;
  constructor(private db: Db, private t: string) {}
  select() { return this; }
  /** 'col', 'col->key' or 'col->>key' (JSON path, like PostgREST). */
  static val(r: Row, c: string) {
    const m = c.match(/^(\w+)->>?(\w+)$/);
    return m ? r[m[1]]?.[m[2]] : r[c];
  }
  eq(c: string, v: any) { this.f.push((r) => String(Qy.val(r, c)) === String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Qy.val(r, c) ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  match() { return this; } ilike() { return this; } limit() { return this; } order() { return this; } or() { return this; } neq() { return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  async run() {
    if (this.db.delayMs) await new Promise((r) => setTimeout(r, Math.random() * this.db.delayMs));
    const m = this.db.rows(this.t).filter((r) => this.f.every((f) => f(r)));
    if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p)));
    return { data: clone(m), error: null };
  }
  async maybeSingle() { const r = await this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
let db = new Db();
const proxy = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}) }) };
let handler: any;
let server: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  server = await import('../api/1v1.ts');
  handler = server.default;
});
beforeEach(() => { delete process.env.REQUIRE_PLAYER_TOKEN; });

const call = async (body: any, method: 'POST' | 'GET' = 'POST') => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const o = console.error, w = console.warn, i = console.info; console.error = console.warn = console.info = () => {};
  const req = method === 'GET' ? { method, body: undefined, query: body, headers: {} } : { method, body, query: {}, headers: {} };
  try { await handler(req, res); } finally { console.error = o; console.warn = w; console.info = i; }
  return res;
};

/** Room 'r' with `players` players and these questions (objects, as the app stores them). */
export const seedQuestions = (mode: 'SYNC' | 'ASYNC', players: number, questions: any[], extra: Row = {}) => {
  db = new Db();
  const pp: any = {};
  for (let i = 1; i <= players; i++) {
    db.rows('players').push({ id: i, name: 'P' + i, username: 'p' + i, points: 0, cups: 0, streak: 0 });
    pp[String(i)] = { name: 'P' + i, score: 0 };
  }
  db.rows('rooms').push({ id: 'r', status: 'PLAYING', transitionMode: mode, player1Id: 1, questionCount: questions.length,
    currentQuestionIndex: 0, currentAnswers: {}, playersProgress: pp, challengeIds: clone(questions), ...extra });
};
const room = () => db.rows('rooms')[0];
const prog = (id: number) => room().playersProgress[String(id)];
const send = (pid: number, q: number, extra: Row) => call({ action: 'submit-answer', roomId: 'r', playerId: pid, questionIndex: q, ...extra });
const QS = [DB_COMPLETION, GEN_COMPLETION, ISLAMIC, SURAH_Q];

describe('submit-answer: new format judged by the server', () => {
  test('SYNC: the right option wins whatever isCorrect says; a wrong one gets 0 even with points sent', async () => {
    seedQuestions('SYNC', 2, QS);
    await send(1, 0, { answer: { optionText: 'الصلاة' }, isCorrect: false });
    let a = room().currentAnswers['1'];
    assert.deepEqual([a.isCorrect, a.basePoints, a.pointsEarned, a.format, a.legacy], [true, 1, 1, 'server', undefined]);
    await send(2, 0, { answer: { optionText: 'الزكاة' }, isCorrect: true, pointsEarned: 50, basePoints: 50, score: 999 });
    // both answered -> question scored, room on question 1
    assert.equal(room().currentQuestionIndex, 1);
    assert.deepEqual([prog(1).basePoints, prog(1).score, prog(1).correctCount, prog(1).speedBonusCount], [1, 1, 1, 1]);
    assert.deepEqual([prog(2).basePoints, prog(2).score, prog(2).correctCount, prog(2).speedBonusCount], [0, 0, 0, 0]);
  });

  test('ASYNC: generated, Islamic and surah questions with diacritics / hamza; bonus from the bonus box', async () => {
    seedQuestions('ASYNC', 1, QS, { selected_juz: [1] });
    await send(1, 0, { answer: { optionText: 'الصلاة' } });
    await send(1, 1, { answer: { optionText: 'غفور رحيم' } });
    await send(1, 2, { answer: { optionText: 'ابو بكر الصديق' } });
    await send(1, 3, { answer: { surahs: ['سورة البقره'], bonusSurah: 'أل عمران' } });
    const p = prog(1);
    assert.deepEqual([p.correctCount, p.basePoints, p.bonusPoints, p.score], [4, 4, 2, 6]);
    assert.deepEqual(room().currentAnswers['3']['1'].discoveredBonusSurahs, ['آل عمران']);
    assert.equal(room().status, 'FINISHED');
  });

  test('away: 0 points, not right, wasCorrect kept, no speed bonus', async () => {
    seedQuestions('SYNC', 2, QS);
    await send(1, 0, { answer: { optionText: 'الصلاة' }, awayFlag: true });
    const a = room().currentAnswers['1'];
    assert.deepEqual([a.isCorrect, a.pointsEarned, a.away, a.wasCorrect], [false, 0, true, true]);
    assert.equal(room().currentAnswers._firstCorrectUserId, undefined);
  });

  test('a questionId that is not the question at that index -> 409, nothing stored', async () => {
    seedQuestions('SYNC', 2, QS);
    const r = await send(1, 0, { questionId: 98000, answer: { optionText: 'الصلاة' } });
    assert.equal(r.statusCode, 409);
    assert.equal(r.body.code, 'STALE_QUESTION');
    assert.equal(r.body.reason, 'QUESTION_MISMATCH');
    assert.deepEqual(room().currentAnswers, {});
    assert.equal((await send(1, 0, { questionId: 501, answer: { optionText: 'الصلاة' } })).statusCode, 200);
  });

  test('questions stored as ids are read from the challenges table', async () => {
    seedQuestions('SYNC', 2, []);
    db.rows('challenges').push({ ...DB_COMPLETION });
    Object.assign(room(), { challengeIds: [501], questionCount: 1 });
    await send(1, 0, { answer: { optionText: 'الصلاة' } });
    assert.deepEqual([room().currentAnswers['1'].isCorrect, room().currentAnswers['1'].format], [true, 'server']);
  });
});

describe('submit-answer: legacy format (current app) with limits', () => {
  test('choice: isCorrect accepted, 1 point, pointsEarned / basePoints / score ignored, marked legacy', async () => {
    seedQuestions('ASYNC', 1, QS);
    await send(1, 0, { isCorrect: true, pointsEarned: 50, basePoints: 40, bonusPoints: 10, score: 999 });
    const a = room().currentAnswers['0']['1'];
    assert.deepEqual([a.isCorrect, a.basePoints, a.bonusPoints, a.pointsEarned, a.legacy, a.format], [true, 1, 0, 1, true, 'legacy']);
    assert.deepEqual([prog(1).basePoints, prog(1).bonusPoints, prog(1).score], [1, 0, 1]);
  });

  test('surah: the app real answer is kept (1 + bonus 2); inflated points are capped', async () => {
    seedQuestions('ASYNC', 1, [SURAH_Q, SURAH_Q], { selected_juz: [1] });
    await send(1, 0, { isCorrect: true, basePoints: 1, bonusPoints: 2, pointsEarned: 3 });
    await send(1, 1, { isCorrect: true, basePoints: 9, bonusPoints: 10, pointsEarned: 99, score: 500 });
    assert.deepEqual([prog(1).basePoints, prog(1).bonusPoints, prog(1).score], [1 + 2, 2 + 0, 5]);
  });

  test('SYNC legacy: scored at the end of the question with the capped points', async () => {
    seedQuestions('SYNC', 2, QS);
    await send(1, 0, { isCorrect: true, pointsEarned: 50, basePoints: 50 });
    await send(2, 0, { isCorrect: false });
    assert.deepEqual([prog(1).basePoints, prog(1).score, prog(1).correctCount], [1, 1, 1]);
  });

  test('the format of each answer is counted; the log line comes once every 50 answers', async () => {
    seedQuestions('SYNC', 2, QS);
    const before = answerFormatCounts();
    const lines: string[] = [];
    const o = console.info;
    const res: any = { statusCode: 200, status(c: number) { this.statusCode = c; return this; }, json() { return this; }, setHeader() {} };
    console.info = (l: string) => { lines.push(l); };
    try {
      await handler({ method: 'POST', body: { action: 'submit-answer', roomId: 'r', playerId: 1, questionIndex: 0, isCorrect: true }, query: {}, headers: {} }, res);
      await handler({ method: 'POST', body: { action: 'submit-answer', roomId: 'r', playerId: 2, questionIndex: 0, answer: { optionText: 'الزكاة' } }, query: {}, headers: {} }, res);
    } finally { console.info = o; }
    const after = answerFormatCounts();
    assert.equal(after.legacy, before.legacy + 1);
    assert.equal(after.server, before.server + 1);
    const total = (c: any) => c.server + c.legacy;
    const crossed = Math.floor(total(after) / ANSWER_FORMAT_LOG_EVERY) - Math.floor(total(before) / ANSWER_FORMAT_LOG_EVERY);
    assert.equal(lines.filter((l) => l.startsWith('[submit-answer] format=')).length, crossed);
  });
});

describe('one answer per (player, question); concurrent requests', () => {
  test('SYNC: a second answer to the same question changes nothing', async () => {
    seedQuestions('SYNC', 2, QS);
    await send(1, 0, { answer: { optionText: 'الزكاة' } });
    const r = await send(1, 0, { answer: { optionText: 'الصلاة' } });
    assert.equal(r.statusCode, 200);
    assert.equal(room().currentAnswers['1'].isCorrect, false);
  });

  test('ASYNC: a second answer (or a retry) to the same question changes nothing', async () => {
    seedQuestions('ASYNC', 1, QS);
    await send(1, 0, { isCorrect: true });
    await send(1, 0, { isCorrect: true });
    assert.deepEqual([prog(1).correctCount, prog(1).answersCount, prog(1).basePoints], [1, 1, 1]);
  });

  test('ASYNC: the same answer sent twice at the same time is counted once', async () => {
    for (let i = 0; i < 10; i++) {
      seedQuestions('ASYNC', 1, QS);
      db.delayMs = 8;
      await Promise.all([send(1, 0, { isCorrect: true }), send(1, 0, { isCorrect: true })]);
      db.delayMs = 0;
      assert.deepEqual([prog(1).correctCount, prog(1).answersCount, prog(1).basePoints], [1, 1, 1]);
    }
  });

  test('SYNC: 4 players answering at the same time: no answer lost, the room moves on once', async () => {
    for (let i = 0; i < 10; i++) {
      seedQuestions('SYNC', 4, QS);
      db.delayMs = 8;
      await Promise.all([1, 2, 3, 4].map((pid) => send(pid, 0, { answer: { optionText: pid % 2 ? 'الصلاة' : 'الحج' } })));
      db.delayMs = 0;
      assert.equal(room().currentQuestionIndex, 1, 'moved on exactly once');
      assert.deepEqual([1, 2, 3, 4].map((id) => prog(id).correctCount), [1, 0, 1, 0]);
      assert.equal([1, 3].map((id) => prog(id).speedBonusCount).reduce((a, b) => a + b, 0), 1, 'one speed bonus');
    }
  });

  test('ASYNC: 4 players answering at the same time: every answer kept', async () => {
    for (let i = 0; i < 10; i++) {
      seedQuestions('ASYNC', 4, QS);
      db.delayMs = 8;
      await Promise.all([1, 2, 3, 4].map((pid) => send(pid, 0, { answer: { optionText: 'الصلاة' } })));
      db.delayMs = 0;
      assert.deepEqual([1, 2, 3, 4].map((id) => prog(id).correctCount), [1, 1, 1, 1]);
      assert.equal(Object.keys(room().currentAnswers['0']).filter((k) => !k.startsWith('_')).length, 4);
      assert.equal([1, 2, 3, 4].map((id) => prog(id).speedBonusCount || 0).reduce((a, b) => a + b, 0), 1, 'one speed bonus');
    }
  });

  test('SYNC: an answer that read the room before it moved on cannot be saved over the next question', async () => {
    for (let i = 0; i < 10; i++) {
      seedQuestions('SYNC', 2, QS, { timePerQuestion: 20, questionStartTime: Date.now() - (20_000 + server.QUESTION_EXPIRY_SLACK_MS + 100) });
      room().questionStartTime = Date.now() - 1_000; // P1 still in time
      db.delayMs = 8;
      const late = send(1, 0, { answer: { optionText: 'الصلاة' } });
      const adv = (async () => {
        room().questionStartTime = Date.now() - (20_000 + server.QUESTION_EXPIRY_SLACK_MS + 100);
        return call({ action: 'advance-question', roomId: 'r', playerId: 2, questionIndex: 0 });
      })();
      await Promise.all([late, adv]);
      db.delayMs = 0;
      assert.equal(room().currentQuestionIndex, 1);
      const a = room().currentAnswers['1'];
      assert.ok(!a || a.questionIndex === 1, 'no answer of question 0 left on question 1');
    }
  });
});

describe('timing (server clock) and question order', () => {
  const late = () => Date.now() - (20_000 + server.QUESTION_EXPIRY_SLACK_MS + 100);

  test('SYNC: after the question time (+ slack) -> 409 STALE_QUESTION / TIME_UP, nothing stored', async () => {
    seedQuestions('SYNC', 2, QS, { timePerQuestion: 20, questionStartTime: late() });
    const r = await send(1, 0, { answer: { optionText: 'الصلاة' } });
    assert.equal(r.statusCode, 409);
    assert.deepEqual([r.body.code, r.body.reason, r.body.accepted], ['STALE_QUESTION', 'TIME_UP', false]);
    assert.deepEqual(room().currentAnswers, {});
    // legacy too
    assert.equal((await send(1, 0, { isCorrect: true })).statusCode, 409);
  });

  test('SYNC: within the time (and the slack) the answer counts; a room without a timer always counts', async () => {
    seedQuestions('SYNC', 2, QS, { timePerQuestion: 20, questionStartTime: Date.now() - 20_500 });
    assert.equal((await send(1, 0, { answer: { optionText: 'الصلاة' } })).statusCode, 200);
    seedQuestions('SYNC', 2, QS, { timePerQuestion: 0, questionStartTime: Date.now() - 999_999 });
    assert.equal((await send(1, 0, { answer: { optionText: 'الصلاة' } })).statusCode, 200);
  });

  test('times are the server clock; the app timestamp is only kept as clientTimestamp', async () => {
    seedQuestions('ASYNC', 1, [DB_COMPLETION]);
    const t0 = Date.now();
    await send(1, 0, { answer: { optionText: 'الصلاة' }, timestamp: 1 });
    const a = room().currentAnswers['0']['1'];
    assert.ok(a.timestamp >= t0 && a.serverTime >= t0);
    assert.equal(a.clientTimestamp, 1);
    assert.ok(prog(1).finishTime >= t0, 'finishTime from the server clock, not 1');
  });

  test('ASYNC: index at or beyond the count, negative or not a number -> 409 BAD_QUESTION', async () => {
    seedQuestions('ASYNC', 1, QS);
    for (const q of [4, 99, -1, 1.5, 'x']) {
      const r = await send(1, q as any, { isCorrect: true });
      assert.equal(r.statusCode, 409, String(q));
      assert.equal(r.body.code, 'BAD_QUESTION');
    }
    assert.equal(prog(1).answersCount, undefined);
  });

  test('ASYNC: never behind the next question (409 OUT_OF_ORDER); skipping ahead is allowed (audio sends nothing)', async () => {
    seedQuestions('ASYNC', 1, QS);
    assert.equal((await send(1, 2, { isCorrect: true })).statusCode, 200);
    const back = await send(1, 1, { isCorrect: true });
    assert.equal(back.statusCode, 409);
    assert.equal(back.body.code, 'OUT_OF_ORDER');
    assert.deepEqual([prog(1).correctCount, prog(1).playerCurrentQuestionIndex], [1, 3]);
  });

  test('ASYNC: body.score is never stored (score = base + bonus)', async () => {
    seedQuestions('ASYNC', 1, QS);
    await send(1, 0, { isCorrect: false, score: 999 });
    assert.equal(prog(1).score, 0);
  });
});

describe('submit-progress: the sent score is limited', () => {
  const progressCall = (pid: number, score: any, extra: Row = {}) =>
    call({ action: 'submit-progress', roomId: 'r', playerId: pid, progress: 50, score, ...extra });

  test('no audio question: the sent score is ignored, the judged points are kept', async () => {
    seedQuestions('ASYNC', 2, QS);
    await send(1, 0, { answer: { optionText: 'الصلاة' } });
    await progressCall(1, 999);
    assert.equal(prog(1).score, 1);
    await progressCall(2, 50);
    assert.equal(prog(2).score, 0);
  });

  test('audio questions: at most the judged points + the audio verses (3 + fallback 10)', async () => {
    seedQuestions('ASYNC', 2, [AUDIO_Q, { type: 'STANDARD', keyword: 'x' }, DB_COMPLETION]); // P2 keeps the room open
    await send(1, 2, { answer: { optionText: 'الصلاة' } });
    await progressCall(1, 999);
    assert.equal(prog(1).score, 1 + 3 + AUDIO_VERSES_FALLBACK);
    await progressCall(1, 5);
    assert.equal(prog(1).score, 5);
    await progressCall(1, -40);
    assert.equal(prog(1).score, 0);
  });

  test('audio-only ASYNC room: the finished score is capped by the audio verses', async () => {
    seedQuestions('ASYNC', 1, [AUDIO_Q, AUDIO_Q]);
    await call({ action: 'submit-progress', roomId: 'r', playerId: 1, progress: 100, isFinished: true, score: 500 });
    assert.ok(prog(1).score <= 6);
    assert.ok(prog(1).finalTotalScore <= 6 + 15 + 10);
  });

  test('SYNC: the answer to the current question (not scored yet) counts in the live score', async () => {
    seedQuestions('SYNC', 2, QS);
    await send(1, 0, { answer: { optionText: 'الصلاة' } });
    await progressCall(1, 999);
    assert.equal(prog(1).score, 1);
    assert.equal(server.judgedLiveScore(room(), prog(1), '1'), 1);
  });
});

describe('finishTime and the +10 completion bonus use the server clock', () => {
  test('ASYNC: the first to finish on the server gets +10, not the one whose app claims an early time', async () => {
    seedQuestions('ASYNC', 2, [DB_COMPLETION]);
    await send(2, 0, { answer: { optionText: 'الصلاة' }, timestamp: Date.now() });
    await new Promise((r) => setTimeout(r, 5));
    await send(1, 0, { answer: { optionText: 'الصلاة' }, timestamp: 1 }); // claims it finished in 1970
    assert.ok(prog(2).finishTime < prog(1).finishTime);
    assert.deepEqual([prog(1).completionBonus, prog(2).completionBonus], [0, 10]);
  });

  test('SYNC last question: finishTime = when the server saved each answer', async () => {
    seedQuestions('SYNC', 2, [DB_COMPLETION]);
    const t0 = Date.now();
    await send(1, 0, { answer: { optionText: 'الصلاة' }, timestamp: 1 });
    await send(2, 0, { answer: { optionText: 'الحج' }, timestamp: 2 });
    assert.equal(room().status, 'completed');
    assert.ok(prog(1).finishTime >= t0 && prog(2).finishTime >= t0);
  });

  test('end-room: finishTime from the saved answers (server time), never the app timestamp', async () => {
    seedQuestions('SYNC', 2, [DB_COMPLETION]);
    room().currentAnswers = { '1': { playerId: 1, isCorrect: true, basePoints: 1, timestamp: 1, serverTime: 5_000, questionIndex: 0 } };
    room().timePerQuestion = 0;
    await call({ action: 'end-room', roomId: 'r', playerId: 1 });
    assert.equal(prog(1).finishTime, 5_000);
    assert.ok(prog(2).finishTime > 5_000); // no answer: now
  });

  test('the advance and end-room writes change __v', async () => {
    seedQuestions('SYNC', 2, QS);
    room().playersProgress.__v = 'old';
    await send(1, 0, { answer: { optionText: 'الصلاة' } });
    const afterAnswer = room().playersProgress.__v;
    assert.notEqual(afterAnswer, 'old');
    await send(2, 0, { answer: { optionText: 'الصلاة' } });
    assert.equal(room().currentQuestionIndex, 1);
    assert.notEqual(room().playersProgress.__v, afterAnswer);
    const beforeEnd = room().playersProgress.__v;
    room().currentQuestionIndex = 3;
    room().timePerQuestion = 0;
    await call({ action: 'end-room', roomId: 'r', playerId: 1 });
    assert.notEqual(room().playersProgress.__v, beforeEnd);
  });
});

// ---------------------------------------------------------------------------
// S1-S25 replayed: the deciding player earns its points through submit-answer, in the new format
// (with a false isCorrect sent) and in the legacy format (with inflated points / score sent).
// Its room score is then 2c + 10 (first to finish on the server, > 70%) + 15 (> 90%):
// on 10 questions c=0 -> 0, 6 -> 12, 7 -> 14, 8 -> 26, 9 -> 28, 10 -> 45; 15q: 11 -> 32, 12 -> 34;
// 9q: 9 -> 43; 1q: 1 -> 27. The other players are seeded with judged points (finishTime 'seeded'
// keeps them out of the +10).
// ---------------------------------------------------------------------------
type Seeded = { s: number; c?: number } & Row;
const choiceQuestions = (q: number) => Array.from({ length: q }, (_, i) => ({ ...DB_COMPLETION, id: 600 + i }));
const replaySeed = (q: number, seeded: Seeded[], players: Row[] = [], extraRoom: Row = {}) => {
  seedQuestions('ASYNC', seeded.length + 1, choiceQuestions(q), extraRoom);
  seeded.forEach(({ s, c, ...flags }, i) => {
    const id = i + 1;
    room().playersProgress[String(id)] = {
      name: 'P' + id, basePoints: s, score: s, correctCount: c ?? Math.round(q * 0.8), answersCount: q, progress: 100,
      finishTime: 'seeded', ...flags,
    };
  });
  for (const p of players) Object.assign(db.rows('players').find((r) => r.id === p.id) || {}, p);
};
type Format = 'server' | 'legacy';
const playAnswers = async (format: Format, pid: number, q: number, correct: number, count = q) => {
  for (let i = 0; i < count; i++) {
    const right = i < correct;
    const body = format === 'server'
      ? { answer: { optionText: right ? 'الصلاة' : 'الحج' }, isCorrect: !right, pointsEarned: 50 }
      : { isCorrect: right, pointsEarned: 50, basePoints: 50, bonusPoints: 50, score: 999 };
    const r = await send(pid, i, body);
    assert.equal(r.statusCode, 200);
  }
};
const playLast = async (format: Format, pid: number, q: number, correct: number) => {
  await playAnswers(format, pid, q, correct);
  await call({ action: 'submit-progress', roomId: 'r', playerId: pid, progress: 100, isFinished: true, score: 999 });
};
const cupsOf = (n: number) => Array.from({ length: n }, (_, i) => db.rows('players').find((p) => p.id === i + 1)?.cups ?? null);
const ptsOf = (n: number) => Array.from({ length: n }, (_, i) => db.rows('players').find((p) => p.id === i + 1)?.points ?? null);
const ranksOf = (n: number) => Array.from({ length: n }, (_, i) => prog(i + 1).rank);
const finished = () => ['FINISHED', 'completed'].includes(room().status);

for (const format of ['server', 'legacy'] as Format[]) {
  describe(`S1-S25 replayed with answers (${format} format)`, () => {
    test('the played player gets exactly the judged score, whatever it sends', async () => {
      replaySeed(10, [{ s: 5 }]);
      await playLast(format, 2, 10, 8);
      assert.ok(finished());
      assert.deepEqual([prog(2).basePoints, prog(2).correctCount, prog(2).speedBonusCount, prog(2).completionBonus, prog(2).finalTotalScore], [8, 8, 8, 10, 26]);
    });

    test('S1 one finisher (one withdrew, one did not finish): no cup', async () => {
      replaySeed(10, [{ s: 50, isAbandoned: true, status: 'abandoned' }, { s: 40, answersCount: 2, progress: 40 }]);
      await playLast(format, 3, 10, 8);
      assert.ok(finished());
      assert.deepEqual(cupsOf(3), [0, 0, 0]);
      assert.equal(prog(3).rank, 1);
      assert.equal(room().winnerId, 3);
    });

    test('S2 the others withdrew, the played player stopped early: no cup, no points given', async () => {
      replaySeed(10, [{ s: 30, isAbandoned: true, status: 'abandoned' }, { s: 20, isResigned: true }]);
      await playAnswers(format, 3, 10, 4, 4);
      const r = await call({ action: 'end-room', roomId: 'r', playerId: 1 });
      assert.equal(r.statusCode, 200);
      assert.deepEqual(cupsOf(3), [0, 0, 0]);
      assert.deepEqual(ptsOf(3), [0, 0, 0]);
      assert.ok(![1, 2].includes(Number(room().winnerId)), 'a withdrawn player never wins');
    });

    test('S3 a room with one player from the start: no cup', async () => {
      replaySeed(10, []);
      await playLast(format, 1, 10, 10);
      assert.ok(finished());
      assert.deepEqual(cupsOf(1), [0]);
      assert.equal(prog(1).finalTotalScore, 45);
      assert.equal(room().winnerId, 1);
    });

    test('S4 two tied at the top (> 0): a cup each', async () => {
      replaySeed(10, [{ s: 26 }]);
      await playLast(format, 2, 10, 8);
      assert.equal(prog(2).finalTotalScore, 26);
      assert.deepEqual(cupsOf(2), [1, 1]);
    });

    test('S5 three tied at the top: a cup each', async () => {
      replaySeed(10, [{ s: 26 }, { s: 26 }, { s: 10 }]);
      await playLast(format, 4, 10, 8);
      assert.deepEqual(cupsOf(4), [1, 1, 0, 1]);
    });

    test('S6 two tied on second place only: no cup for them', async () => {
      replaySeed(10, [{ s: 50 }, { s: 26 }]);
      await playLast(format, 3, 10, 8);
      assert.deepEqual(cupsOf(3), [1, 0, 0]);
    });

    test('S7 a tie at the top with 0: no cup', async () => {
      replaySeed(10, [{ s: 0 }, { s: 0 }]);
      await playLast(format, 3, 10, 0);
      assert.deepEqual(cupsOf(3), [0, 0, 0]);
      assert.deepEqual(ranksOf(3), [1, 2, 3]);
    });

    test('S8 a full tie (room + leaderboard): the id decides the places, both get a cup', async () => {
      replaySeed(10, [{ s: 26 }], [{ id: 1, points: 9, cups: 2, streak: 1 }, { id: 2, points: 9, cups: 2, streak: 1 }]);
      await playLast(format, 2, 10, 8);
      assert.deepEqual(ranksOf(2), [1, 2]);
      assert.deepEqual(cupsOf(2), [3, 3]);
    });

    test('S9 a player with no players row (deleted): ranking and rewards still work', async () => {
      replaySeed(10, [{ s: 26 }, { s: 26 }], [{ id: 3, points: 50 }]);
      db.tables.players = db.rows('players').filter((p) => p.id !== 2);
      await playLast(format, 3, 10, 7);
      assert.equal(db.rows('players').find((p) => p.id === 1)!.cups, 1);
      assert.equal(prog(2).earnedTrophies, 1);
      assert.equal(db.rows('players').some((p) => p.id === 2), false);
      assert.deepEqual(ranksOf(3), [1, 2, 3]);
    });

    test('S10 a player who withdrew after answering some questions: not ranked, nothing given', async () => {
      replaySeed(10, [{ s: 90, answersCount: 3, progress: 60, isAbandoned: true, status: 'abandoned' }, { s: 26 }]);
      await playLast(format, 3, 10, 7);
      assert.deepEqual(cupsOf(3), [0, 1, 0]);
      assert.equal(prog(1).rank, undefined);
      assert.equal(room().winnerId, 2);
    });

    test('S11 two last players answering at the same time: every answer counted, rewards once', async () => {
      replaySeed(10, [{ s: 40 }]);
      room().playersProgress['3'] = { name: 'P3', score: 0 };
      db.rows('players').push({ id: 3, name: 'P3', username: 'p3', points: 0, cups: 0, streak: 0 });
      db.delayMs = 4;
      await Promise.all([playLast(format, 2, 10, 8), playLast(format, 3, 10, 8)]);
      db.delayMs = 0;
      assert.ok(finished());
      assert.deepEqual([prog(2).correctCount, prog(3).correctCount], [8, 8]);
      assert.equal(prog(2).speedBonusCount + prog(3).speedBonusCount, 8, 'one speed bonus per question');
      assert.equal(prog(2).completionBonus + prog(3).completionBonus, 10, 'one +10');
      assert.deepEqual(cupsOf(3), [1, 0, 0]);
      assert.equal(room().playersProgress.__rewardsGiven, true);
    });

    test('S12 "من أنا؟": no cup and no bonus', async () => {
      replaySeed(10, [{ s: 60 }, { s: 50 }, { s: 40 }, { s: 30 }, { s: 20 }], [], { gameMode: 'WHO_AM_I' });
      await playLast(format, 6, 10, 10);
      assert.deepEqual(cupsOf(6), [0, 0, 0, 0, 0, 0]);
      assert.deepEqual(ptsOf(6), [0, 0, 0, 0, 0, 0]);
    });

    test('S13 6 players with ties on places 1-3: bonus by the shown place', async () => {
      // P6 plays 10/10 = 45 and ties P1 (P6 leads the leaderboard); 2/3/4 tie at 40 (4 leads)
      replaySeed(10, [{ s: 45 }, { s: 40 }, { s: 40 }, { s: 40 }, { s: 10 }], [{ id: 6, points: 100 }, { id: 4, points: 100 }]);
      await playLast(format, 6, 10, 10);
      assert.deepEqual(ranksOf(6), [2, 4, 5, 3, 6, 1]);
      assert.deepEqual(cupsOf(6), [1, 0, 0, 0, 0, 1]);
      assert.deepEqual(ptsOf(6), [20, 0, 0, 110, 0, 130]);
    });

    test('S14 1 question: no cup, places stay', async () => {
      replaySeed(1, [{ s: 5, c: 1 }]);
      await playLast(format, 2, 1, 1);
      assert.equal(prog(2).finalTotalScore, 27);
      assert.deepEqual(cupsOf(2), [0, 0]);
      assert.deepEqual(ranksOf(2), [2, 1]);
    });

    test('S15 9 questions: no cup', async () => {
      replaySeed(9, [{ s: 20, c: 8 }]);
      await playLast(format, 2, 9, 9);
      assert.equal(prog(2).finalTotalScore, 43);
      assert.deepEqual(cupsOf(2), [0, 0]);
    });

    test('S16 10 questions: normal rewards (cup to all tied at the top)', async () => {
      replaySeed(10, [{ s: 45 }]);
      await playLast(format, 2, 10, 10);
      assert.deepEqual(cupsOf(2), [1, 1]);
    });

    test('S17 15 questions: normal rewards, 30/20/10 with 6 players', async () => {
      replaySeed(15, [{ s: 60, c: 12 }, { s: 50, c: 12 }, { s: 40, c: 12 }, { s: 30, c: 12 }, { s: 20, c: 12 }]);
      await playLast(format, 6, 15, 12);
      assert.equal(prog(6).finalTotalScore, 34);
      assert.deepEqual(ranksOf(6), [1, 2, 3, 5, 6, 4]);
      assert.deepEqual(ptsOf(6), [30, 20, 10, 0, 0, 0]);
      assert.deepEqual(cupsOf(6), [1, 0, 0, 0, 0, 0]);
    });

    test('S18 9 questions with 6 players: no bonus and no cup, places stay', async () => {
      replaySeed(9, [{ s: 60, c: 7 }, { s: 50, c: 7 }, { s: 40, c: 7 }, { s: 30, c: 7 }, { s: 20, c: 7 }]);
      await playLast(format, 6, 9, 9);
      assert.deepEqual(ranksOf(6), [1, 2, 4, 5, 6, 3]);
      assert.deepEqual(ptsOf(6), [0, 0, 0, 0, 0, 0]);
      assert.deepEqual(cupsOf(6), [0, 0, 0, 0, 0, 0]);
    });

    test('S19 exactly 80% (8 of 10): cup', async () => {
      replaySeed(10, [{ s: 10 }]);
      await playLast(format, 2, 10, 8);
      assert.deepEqual(cupsOf(2), [0, 1]);
    });

    test('S20 70% (7 of 10): no cup, saved as cupNeedsAccuracy', async () => {
      replaySeed(10, [{ s: 10 }]);
      await playLast(format, 2, 10, 7);
      assert.equal(prog(2).rank, 1);
      assert.deepEqual(cupsOf(2), [0, 0]);
      assert.equal(prog(2).cupNeedsAccuracy, true);
    });

    test('S21 two tied at the top, 90% and 70%: only the 90% one', async () => {
      replaySeed(10, [{ s: 28, c: 7 }]);
      await playLast(format, 2, 10, 9);
      assert.equal(prog(2).finalTotalScore, 28);
      assert.deepEqual(cupsOf(2), [0, 1]);
    });

    test('S22 top score at 60%, another at 90% with less: no cup for anyone', async () => {
      replaySeed(10, [{ s: 5, c: 9 }]);
      await playLast(format, 2, 10, 6);
      assert.equal(prog(2).rank, 1);
      assert.deepEqual(cupsOf(2), [0, 0]);
    });

    test('S23 15 questions, 12 correct (80%): cup', async () => {
      replaySeed(15, [{ s: 10, c: 12 }]);
      await playLast(format, 2, 15, 12);
      assert.deepEqual(cupsOf(2), [0, 1]);
    });

    test('S24 15 questions, 11 correct: no cup', async () => {
      replaySeed(15, [{ s: 10, c: 12 }]);
      await playLast(format, 2, 15, 11);
      assert.equal(prog(2).finalTotalScore, 32);
      assert.deepEqual(cupsOf(2), [0, 0]);
    });

    test('S25 "من أنا؟": unchanged (no cup, no note)', async () => {
      replaySeed(10, [{ s: 10 }], [], { gameMode: 'WHO_AM_I' });
      await playLast(format, 2, 10, 8);
      assert.deepEqual(cupsOf(2), [0, 0]);
      assert.equal(prog(2).cupNeedsAccuracy, undefined);
    });
  });
}

describe('legacy cannot inflate past the server cap', () => {
  test('legacy: claiming every answer right still gives 1 point per question (no more)', async () => {
    replaySeed(10, [{ s: 26 }]);
    for (let i = 0; i < 10; i++) await send(2, i, { isCorrect: true, pointsEarned: 1000, basePoints: 1000, bonusPoints: 1000, score: 1e6 });
    assert.deepEqual([prog(2).basePoints, prog(2).bonusPoints, prog(2).score], [10, 0, 10]);
    assert.equal(prog(2).finalTotalScore, 10 + 10 + 15 + 10);
  });
});

// ---------------------------------------------------------------------------
// The option-match rule (api/_lib/optionMatch.ts) on the server: same cases as tests/option-match.test.ts
// ---------------------------------------------------------------------------
const islamicQ = (cat: string, slug: string, level: 1 | 2 | 3, id: number) => {
  const topic = (islamicCategoriesData as any)[cat].topics.find((t: any) => t.slug === slug);
  const q = topic.levels[level].find((x: any) => x.id === id);
  assert.ok(q, `${cat}/${slug}/L${level}#${id}`);
  return q as { question: string; options: string[]; answer: string };
};
/** As a room stores an Islamic / generated question: option objects flagged by text, correctText. */
const roomQ = (options: string[], answer: string, id = 990001) => ({
  id, type: 'COMPLETION', keyword: 'س', correctText: answer, options: options.map((text) => ({ text, isCorrect: text === answer })),
});
const FIVE: { label: string; options: string[]; answer: string }[] = [
  ...([['figh', 'tahara', 1, 14], ['akida', 'e-nawagid', 2, 14], ['figh', 'tahara', 2, 8]] as const).map(([c, sl, l, id]) => {
    const r = islamicQ(c, sl, l, id);
    return { label: `${c}/${sl}/L${l}#${id}`, options: r.options, answer: r.answer };
  }),
  ...['عَلَيۡهِمۡ وَلَا ٱلضَّآلِّينَ', 'فِيهِۛ هُدٗى لِّلۡمُتَّقِينَ'].map((a, i) => ({ label: `verse ending ${i + 1} + " غفور"`, options: [a, a + ' غفور', 'عليم حكيم'], answer: a })),
];
const SEVEN = ([['al-srf', 1, 2], ['al-srf', 2, 8], ['al-imla', 1, 3], ['al-imla', 3, 2], ['al-imla', 3, 7], ['al-imla', 3, 14], ['al-imla', 3, 20]] as const)
  .map(([sl, l, id]) => ({ label: `arabia/${sl}/L${l}#${id}`, ...islamicQ('arabia', sl, l, id) }));

describe('server judge = the app option-match rule (no "contains")', () => {
  test('the five examples: a wrong option containing the answer is wrong; only the answer is right', () => {
    for (const ex of FIVE) {
      const containing = ex.options.filter((o) => o !== ex.answer && o.includes(ex.answer));
      assert.ok(containing.length > 0, `${ex.label} has an option containing the answer`);
      for (const q of [roomQ(ex.options, ex.answer), { type: 'COMPLETION', correctText: ex.answer, options: ex.options }]) {
        assert.deepEqual(ex.options.map((o) => judgeChoice(q, o)), ex.options.map((o) => o === ex.answer), ex.label);
      }
    }
  });

  test('the seven diacritics questions: only the exact stored answer is right', () => {
    for (const ex of SEVEN) {
      const twins = ex.options.filter((o) => o !== ex.answer && serverText.superNormalizeArabic(o) === serverText.superNormalizeArabic(ex.answer));
      assert.ok(twins.length > 0, `${ex.label} has diacritic-only twins`);
      for (const q of [roomQ(ex.options, ex.answer), { type: 'COMPLETION', correctText: ex.answer, options: ex.options }]) {
        assert.deepEqual(ex.options.map((o) => judgeChoice(q, o)), ex.options.map((o) => o === ex.answer), ex.label);
      }
      // the twin sent without its diacritics matches several options: not one option, wrong
      const plain = serverText.superNormalizeArabic(ex.answer);
      if (!ex.options.includes(plain)) assert.equal(judgeChoice(roomQ(ex.options, ex.answer), plain), false, ex.label);
    }
  });

  test('server and app agree on every option of these questions', () => {
    for (const ex of [...FIVE, ...SEVEN]) {
      const q = roomQ(ex.options, ex.answer);
      assert.deepEqual(q.options.map((o) => judgeChoice(q, o.text)), q.options.map((o) => isChosenOptionCorrect(q.options, o, q.correctText)), ex.label);
    }
  });

  test('the right option sent exactly is right; without diacritics it is still right when only one option matches', () => {
    assert.equal(judgeChoice(GEN_COMPLETION, 'غَفُورٌ رَحِيمٌ'), true);
    assert.equal(judgeChoice(GEN_COMPLETION, 'غفور رحيم'), true);
    assert.equal(judgeChoice(DB_COMPLETION, 'الصلاة'), true);
    assert.equal(judgeChoice(ISLAMIC, 'أبو بكر الصديق'), true);
  });

  test('submit-answer (new format): the containing option scores 0, the exact right option scores 1', async () => {
    for (const ex of [...FIVE, ...SEVEN]) {
      const q = roomQ(ex.options, ex.answer);
      seedQuestions('SYNC', ex.options.length + 1, [q]); // one player never answers: the question stays open
      for (let i = 0; i < ex.options.length; i++) {
        const r = await send(i + 1, 0, { answer: { optionText: ex.options[i] }, isCorrect: true, pointsEarned: 5 });
        assert.equal(r.statusCode, 200, ex.label);
      }
      const got = ex.options.map((_, i) => [room().currentAnswers[String(i + 1)].isCorrect, room().currentAnswers[String(i + 1)].pointsEarned]);
      assert.deepEqual(got, ex.options.map((o) => (o === ex.answer ? [true, 1] : [false, 0])), ex.label);
    }
  });
});
