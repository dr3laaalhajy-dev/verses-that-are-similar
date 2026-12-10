/**
 * Phase B of "the server judges": the app sends the player's own answer (`answer`), never a verdict
 * or points, and the server (api/_lib/answerJudge.ts scoreAnswer) judges it.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-answer-format.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { choiceAnswer, progressScoreField, surahAnswer } from '../src/lib/roomAnswer.ts';
import { scoreAnswer } from '../api/_lib/answerJudge.ts';
import { correctOptionIndexes, optionText } from '../api/_lib/optionMatch.ts';
import { getTargetedIslamicQuestions } from '../src/utils/islamicChallengeHelper.ts';

const APP = readFileSync('src/contexts/AppContext.tsx', 'utf8');
/** Source of `const <name> = ...` up to the next top-level handler. */
export const fnSource = (name: string) => {
  const start = APP.indexOf(`const ${name} = `);
  assert.ok(start > 0, name);
  const next = APP.slice(start + 10).search(/\n  const [a-zA-Z]+ = /);
  return APP.slice(start, start + 10 + next);
};
/** Every submit-answer request body written in a function (from the action line to its timestamp). */
export const submitBodies = (src: string) => {
  const out: string[] = [];
  let i = src.indexOf("action: 'submit-answer'");
  while (i >= 0) {
    const end = src.indexOf('timestamp: Date.now()', i);
    out.push(src.slice(i, end));
    i = src.indexOf("action: 'submit-answer'", end);
  }
  return out;
};
export const VERDICT_FIELDS = /\b(isCorrect|pointsEarned|basePoints|bonusPoints|score)\s*[:,]/;
const ROOM = { gameMode: 'MIXED' };

describe('choice questions (complete the verse, Islamic): answer = the chosen option text', () => {
  test('choiceAnswer takes the option text as listed', () => {
    assert.deepEqual(choiceAnswer({ text: 'يَعْلَمُونَ', isCorrect: true }), { optionText: 'يَعْلَمُونَ' });
    assert.deepEqual(choiceAnswer('  نص  '), { optionText: '  نص  ' });
    assert.equal(choiceAnswer(null), null);
    assert.equal(choiceAnswer({ text: '' }), null);
  });

  test('handleConfirmAnswer sends answer and no verdict / points (ASYNC and SYNC)', () => {
    const bodies = submitBodies(fnSource('handleConfirmAnswer'));
    assert.equal(bodies.length, 2);
    for (const b of bodies) {
      assert.ok(b.includes('answer: choiceAnswer(selectedOption)'), b);
      assert.ok(!VERDICT_FIELDS.test(b), b);
    }
  });

  test('the server judges what the app sends: every option of real Islamic questions', () => {
    const qs = getTargetedIslamicQuestions({ all: 200 }, [1, 2, 3], ['akida', 'figh', 'general']);
    for (const q of qs) {
      const shown = q.options.map((o) => ({ text: optionText(o) })); // as generateOptions lists them
      const right = correctOptionIndexes(q.options, q.correctText);
      shown.forEach((opt, i) => {
        const r = scoreAnswer(q, ROOM, { answer: choiceAnswer(opt) });
        assert.equal(r.format, 'server');
        assert.equal(r.isCorrect, right.includes(i), `${q.keyword} / ${opt.text}`);
        assert.equal(r.pointsEarned, right.includes(i) ? 1 : 0);
      });
    }
  });

  test('complete-the-verse question with diacritics: only the exact right option counts', () => {
    const q = { type: 'COMPLETION', correctText: 'وَهُوَ الْعَلِيمُ', options: ['وَهُوَ الْعَلِيمُ', 'وَهُوَ الْعَلِيمُ الْحَكِيمُ', 'لا يَعْلَمُونَ'] };
    assert.equal(scoreAnswer(q, ROOM, { answer: choiceAnswer({ text: 'وَهُوَ الْعَلِيمُ' }) }).isCorrect, true);
    assert.equal(scoreAnswer(q, ROOM, { answer: choiceAnswer({ text: 'وَهُوَ الْعَلِيمُ الْحَكِيمُ' }) }).isCorrect, false);
  });
});

describe('surah name: answer = the names as the player typed them', () => {
  test('surahAnswer keeps the typed text; the bonus box only when filled', () => {
    assert.deepEqual(surahAnswer(['سورة البقره ', ''], ''), { surahs: ['سورة البقره ', ''] });
    assert.deepEqual(surahAnswer(['يس'], ' الملك'), { surahs: ['يس'], bonusSurah: ' الملك' });
    assert.deepEqual(surahAnswer(undefined), { surahs: [] });
  });

  test('handleSubmitSurah sends answer and no verdict / points (ASYNC and SYNC)', () => {
    const bodies = submitBodies(fnSource('handleSubmitSurah'));
    assert.equal(bodies.length, 2);
    for (const b of bodies) {
      assert.ok(b.includes('answer: surahAnswer(surahInputs, surahBonusInput)'), b);
      assert.ok(!VERDICT_FIELDS.test(b), b);
    }
  });

  test('the server judges the typed names like the app (required + bonus out of the room range)', () => {
    // يس (juz 22-23), الملك (juz 29), البقرة (juz 1-3); room limited to juz 29.
    const q = { type: 'SURAH', correctText: JSON.stringify(['يس', 'الملك', 'البقرة']) };
    const room = { selected_juz: [29] };
    const right = scoreAnswer(q, room, { answer: surahAnswer(['سورة المُلك']) });
    assert.equal(right.isCorrect, true);
    assert.equal(right.pointsEarned, 1);
    const withBonus = scoreAnswer(q, room, { answer: surahAnswer(['الملك'], 'يس') });
    assert.equal(withBonus.pointsEarned, 3); // 1 + 2 for a surah outside the range
    const wrong = scoreAnswer(q, room, { answer: surahAnswer(['الكهف']) });
    assert.equal(wrong.isCorrect, false);
    assert.equal(wrong.pointsEarned, 0);
  });
});

describe('skip and time over: answer null (server format), no wrong answer with points', () => {
  for (const fn of ['handleRoomTimeout', 'handleSkip']) {
    test(`${fn} sends answer: null and no verdict / points (ASYNC and SYNC)`, () => {
      const bodies = submitBodies(fnSource(fn));
      assert.equal(bodies.length, 2);
      for (const b of bodies) {
        assert.ok(/answer: null\b/.test(b), b);
        assert.ok(!VERDICT_FIELDS.test(b), b);
      }
    });
  }

  test('the server scores answer: null as 0 for every kind', () => {
    for (const q of [{ type: 'COMPLETION', correctText: 'أ', options: ['أ', 'ب'] }, { type: 'SURAH', correctText: 'يس' }, { type: 'STANDARD', verses: [{}, {}] }]) {
      const r = scoreAnswer(q, ROOM, { answer: null });
      assert.equal(r.format, 'server');
      assert.equal(r.isCorrect, false);
      assert.equal(r.pointsEarned, 0);
    }
  });
});

describe('syncGroupProgress: no points sent (audio rooms excepted)', () => {
  test('the submit-progress body has no score key; only progressScoreField may add one', () => {
    const src = fnSource('syncGroupProgress');
    const body = src.slice(src.indexOf("action: 'submit-progress'"), src.indexOf('isFinished\n'));
    assert.ok(!/\bscore\s*:/.test(body), body);
    assert.ok(!/\b(isCorrect|pointsEarned|basePoints|bonusPoints)\s*:/.test(body), body);
    assert.ok(body.includes('...progressScoreField(challenges, room,'), body);
  });

  test('rooms without audio questions never send a score', () => {
    const islamic = getTargetedIslamicQuestions({ all: 5 }, [1], ['akida']);
    assert.deepEqual(progressScoreField(islamic, { gameMode: 'ISLAMIC' }, 99), {});
    assert.deepEqual(progressScoreField([{ type: 'SURAH' }, { type: 'COMPLETION' }], { gameMode: 'MIXED' }, 7), {});
    assert.deepEqual(progressScoreField([], {}, 7), {});
    assert.deepEqual(progressScoreField(undefined, {}, 7), {});
  });

  test('a room with an audio question still sends it (the server limits it to its verses)', () => {
    assert.deepEqual(progressScoreField([{ type: 'COMPLETION' }, { type: 'STANDARD', verses: [{}] }], { gameMode: 'MIXED' }, 4), { score: 4 });
    assert.deepEqual(progressScoreField([{ type: 'AUDIO' }], {}, 0), { score: 0 });
  });
});

describe('the server verdict in the reply is used when present', () => {
  test('choice and surah answers apply it after the room reply (ASYNC and SYNC)', () => {
    for (const fn of ['handleConfirmAnswer', 'handleSubmitSurah']) {
      const calls = fnSource(fn).match(/applyServerVerdict\(data, /g) || [];
      assert.equal(calls.length, 2, fn);
    }
    const helper = fnSource('applyServerVerdict');
    assert.ok(helper.includes('serverAnswerVerdict(data, playerName, playerUsername, qIndex)'));
    assert.ok(helper.includes('if (!fix || !verdict) return;'));
  });
});
