/**
 * "Who am I?" points and answer checks (src/lib/whoAmI.ts + src/utils/normalizeArabic.ts):
 * 2/1 points by hint, automatic normalization, the leader's approve button (spelling only),
 * the full-name rule before sending, the leader may approve any close answer (their own too,
 * no approval limit), digits ٠-٩ / ۰-۹ = 0-9, and no fake trophy.
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/who-am-i-points.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WHO_AM_I_POINTS,
  MIN_SIMILARITY,
  FULL_NAME_REQUIRED_MESSAGE,
  FULL_NAME_HINT,
  pointsForPhase,
  editDistance,
  answerSimilarity,
  matchWhoAmIAnswer,
  answerNeedsFullName,
  blocksSingleWord,
  canApproveAnswer,
  scoreWhoAmI,
} from '../src/lib/whoAmI.ts';
import { isAnswerCorrect, normalizeArabic, normalizeArabicWords } from '../src/utils/normalizeArabic.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const GAME = read('../src/components/WhoAmIGame.tsx');
const RESULTS = read('../src/pages/GroupGameResultsPage.tsx');

describe('points by hint', () => {
  test('first hint 2, second hint 1', () => {
    assert.deepEqual({ ...WHO_AM_I_POINTS }, { 1: 2, 2: 1 });
    assert.equal(pointsForPhase(1), 2);
    assert.equal(pointsForPhase(2), 1);
    assert.equal(pointsForPhase('1'), 2);
    assert.equal(pointsForPhase(3), 0);
  });

  test('the screen labels match (no "10 نقاط" / "5 نقاط") and the old fixed table is gone', () => {
    assert.doesNotMatch(GAME, /10 نقاط|5 نقاط/);
    assert.match(GAME, /التلميح الأول \{!revealed && phase === 1 && '· نقطتان'\}/);
    assert.match(GAME, /التلميح الثاني · نقطة واحدة/);
    assert.doesNotMatch(GAME, /POINTS\[/);
    assert.match(GAME, /const pts = correct \? pointsForPhase\(ph\) : 0;/);
  });

  test('an approval keeps the points of the hint it was sent at (2 / 1)', () => {
    assert.match(GAME, /const pts = pointsForPhase\(a\.phase\);/);
    const rounds = [{ id: 'r1', status: 'revealed' }, { id: 'r2', status: 'revealed' }];
    const answers = [
      { round_id: 'r1', user_id: 'a', phase: 1, is_correct: true, overridden: true, points: pointsForPhase(1) },
      { round_id: 'r2', user_id: 'a', phase: 2, is_correct: true, overridden: true, points: pointsForPhase(2) },
      { round_id: 'r1', user_id: 'b', phase: 2, is_correct: true, overridden: false, points: pointsForPhase(2) },
    ];
    const scores = scoreWhoAmI(answers, rounds, [{ id: 'a' }, { id: 'b' }]);
    assert.deepEqual(scores.map((p) => [p.id, p.score, p.approved]), [['a', 3, 2], ['b', 1, 0]]);
  });
});

describe('automatic normalization (already in normalizeArabic, not repeated)', () => {
  test('hamza, diacritics, tatweel, ى/ي, ة/ه, extra spaces, ابن/بن/إبن', () => {
    assert.equal(isAnswerCorrect('اسامه بن زيد', 'أسامة بن زيد'), true);
    assert.equal(isAnswerCorrect('إسامة   بن  زيد', 'أسامة بن زيد'), true);
    assert.equal(isAnswerCorrect('أُسَامَةُ بنُ زَيْد', 'أسامة بن زيد'), true);
    assert.equal(isAnswerCorrect('أسـامة بن زيد', 'أسامة بن زيد'), true);
    assert.equal(isAnswerCorrect('موسي', 'موسى'), true);
    assert.equal(isAnswerCorrect('عمر إبن الخطاب', 'عمر بن الخطاب'), true);
    assert.equal(isAnswerCorrect('عمر ابن الخطاب', 'عمر بن الخطاب'), true);
    assert.equal(matchWhoAmIAnswer('اسامه بن زيد', 'أسامة بن زيد'), 'auto');
  });

  test('normalizeArabic is unchanged by the word helper', () => {
    assert.equal(normalizeArabic('عبد الله  بن عمر'), 'عبداللهبنعمر');
    assert.deepEqual(normalizeArabicWords('عمر إبن الخطاب'), ['عمر', 'بن', 'الخطاب']);
    assert.deepEqual(normalizeArabicWords('   '), []);
  });
});

describe("leader's approve button: shown for close spelling only (the only guard)", () => {
  test('similarity = 1 - edit distance / correct length', () => {
    assert.equal(editDistance('عمر', 'عمر'), 0);
    assert.equal(editDistance('عمز', 'عمر'), 1);
    assert.equal(answerSimilarity('عمز', 'عمر'), 1 - 1 / 3);
    assert.equal(MIN_SIMILARITY, 0.6);
  });

  test('limits: 3 letters 1 error, 6 letters 2 errors, 10 letters 4 errors (one more = disabled)', () => {
    assert.equal(matchWhoAmIAnswer('بلز', 'بلال'.slice(0, 3)), 'review'); // 3 letters, 1 error
    assert.equal(matchWhoAmIAnswer('بزز', 'بلا'), 'none'); // 3 letters, 2 errors
    assert.equal(matchWhoAmIAnswer('ابوبزز', 'ابوبكر'), 'review'); // 6 letters, 2 errors
    assert.equal(matchWhoAmIAnswer('ابززرز', 'ابوبكر'), 'none'); // 6 letters, 3 errors
    const ten = 'عبدالرحمن' + 'ب'; // 10 letters
    assert.equal([...ten].length, 10);
    assert.equal(matchWhoAmIAnswer('عبدالززززب', ten), 'review'); // 4 errors -> exactly 0.6
    assert.equal(matchWhoAmIAnswer('عبدالزززززز'.slice(0, 10), ten), 'none'); // 5 errors
  });

  test('"عمر" for "عمر بن الخطاب" is NOT a review case (the first-name rule was removed)', () => {
    assert.equal(matchWhoAmIAnswer('عمر', 'عمر بن الخطاب'), 'none');
    assert.equal(canApproveAnswer({ answer: { user_id: 'p', answer_text: 'عمر' }, storedAnswer: 'عمر بن الخطاب' }).allowed, false);
  });

  test('a far word keeps the button disabled', () => {
    const check = canApproveAnswer({ answer: { user_id: 'p', answer_text: 'خالد' }, storedAnswer: 'أبو بكر الصديق' });
    assert.deepEqual(check, { allowed: false, reason: 'too-far' });
  });

  test('close spelling is allowed for another player', () => {
    const check = canApproveAnswer({ answer: { user_id: 'p', answer_text: 'عمر بن الخطاط' }, storedAnswer: 'عمر بن الخطاب' });
    assert.deepEqual(check, { allowed: true });
  });

  test('any accepted form ("a|b") counts', () => {
    assert.equal(matchWhoAmIAnswer('الصديق', 'أبو بكر|الصديق'), 'auto');
    assert.equal(matchWhoAmIAnswer('الصديغ', 'أبو بكر|الصديق'), 'review');
  });
});

describe("approvals: any close answer, the leader's own too", () => {
  const close = { answer_text: 'عمر بن الخطاط', is_correct: false };

  test("the leader approves their own close answer and gets the points of its hint", () => {
    const rounds = [{ id: 'r1', status: 'revealed' }, { id: 'r2', status: 'revealed' }];
    const own1 = { id: 'a1', round_id: 'r1', user_id: 'host', phase: 1, answer_text: 'عمر بن الخطاط', is_correct: false, points: 0 };
    const own2 = { id: 'a2', round_id: 'r2', user_id: 'host', phase: 2, answer_text: 'ابو بكر الصديغ', is_correct: false, points: 0 };
    assert.deepEqual(canApproveAnswer({ answer: own1, storedAnswer: 'عمر بن الخطاب' }), { allowed: true });
    assert.deepEqual(canApproveAnswer({ answer: own2, storedAnswer: 'أبو بكر الصديق' }), { allowed: true });
    // what the approval writes: is_correct + the points of the hint it was sent at (2 / 1)
    const approved = [own1, own2].map((a) => ({ ...a, is_correct: true, overridden: true, points: pointsForPhase(a.phase) }));
    const [host] = scoreWhoAmI(approved, rounds, [{ id: 'host' }]);
    assert.deepEqual({ score: host.score, approved: host.approved }, { score: 3, approved: 2 });
    assert.match(GAME, /const pts = pointsForPhase\(a\.phase\);/);
  });

  test("no button for the leader's own far answer", () => {
    const far = { user_id: 'host', answer_text: 'خالد بن الوليد', is_correct: false };
    assert.deepEqual(canApproveAnswer({ answer: far, storedAnswer: 'عمر بن الخطاب' }), { allowed: false, reason: 'too-far' });
  });

  test('no rule about whose answer it is any more', () => {
    const lib = read('../src/lib/whoAmI.ts');
    assert.doesNotMatch(lib, /own-answer|leaderUserId/);
    assert.doesNotMatch(GAME, /leaderUserId/);
  });

  test('no approval limit: the library has no cap at all', () => {
    const lib = read('../src/lib/whoAmI.ts');
    assert.doesNotMatch(lib, /MAX_MANUAL_APPROVALS|approvalsUsed|countManualApprovals|'limit'/);
    assert.doesNotMatch(GAME, /MAX_MANUAL_APPROVALS|approvalsUsed|countManualApprovals/);
    // Many approvals already made never block a close answer.
    const check = canApproveAnswer({ answer: { ...close, user_id: 'p' }, storedAnswer: 'عمر بن الخطاب' });
    assert.deepEqual(check, { allowed: true });
  });

  test('an answer already correct needs no approval', () => {
    assert.equal(canApproveAnswer({ answer: { ...close, is_correct: true, user_id: 'p' }, storedAnswer: 'عمر بن الخطاب' }).reason, 'already-correct');
  });

  test('the button shows only when allowed, the write checks again, approved answers are marked', () => {
    assert.match(GAME, /const check = canApproveAnswer\(\{[\s\S]*?\}\);\s*if \(!check\.allowed\) return;/);
    assert.match(GAME, /\{isEffectiveLeader &&\s*canApproveAnswer\(\{ answer: ans, storedAnswer: question\.answer \}\)\.allowed && \(/);
    assert.match(GAME, /معتمدة من القائد/);
    assert.doesNotMatch(GAME, /className="badge">VAR</);
  });
});

describe('full name before sending', () => {
  test('one word for a two-word answer is refused, right or wrong word alike', () => {
    assert.equal(answerNeedsFullName('عمر بن الخطاب'), true);
    assert.equal(blocksSingleWord('عمر', 'عمر بن الخطاب'), true); // the right first name
    assert.equal(blocksSingleWord('خالد', 'عمر بن الخطاب'), true); // a wrong word: same message
    assert.equal(blocksSingleWord('  عُمَر  ', 'عمر بن الخطاب'), true);
    assert.equal(FULL_NAME_REQUIRED_MESSAGE, 'اكتب الاسم الكامل');
  });

  test('one word for a one-word answer is sent normally', () => {
    assert.equal(answerNeedsFullName('بلال'), false);
    assert.equal(blocksSingleWord('بلال', 'بلال'), false);
    assert.equal(blocksSingleWord('خالد', 'بلال'), false);
    // One accepted form of one word is enough to allow one word.
    assert.equal(blocksSingleWord('الصديق', 'أبو بكر|الصديق'), false);
  });

  test('several words are always sent', () => {
    assert.equal(blocksSingleWord('عمر بن', 'عمر بن الخطاب'), false);
    assert.equal(blocksSingleWord('', 'عمر بن الخطاب'), false);
  });

  test('refused before any write, so no try is used and the text stays', () => {
    const submit = GAME.slice(GAME.indexOf('const submit = async'), GAME.indexOf("from('who_am_i_answers').insert"));
    assert.match(submit, /if \(blocksSingleWord\(text, question\.answer\)\) \{\s*setFullNameMsg\(FULL_NAME_REQUIRED_MESSAGE\);\s*return;\s*\}/);
    assert.ok(submit.indexOf('blocksSingleWord') < submit.indexOf('setBusy(true)'));
    assert.doesNotMatch(submit.slice(0, submit.indexOf('blocksSingleWord')), /setInput\(''\)/);
  });

  test('fixed note under the answer box when the answer has several words', () => {
    assert.equal(FULL_NAME_HINT, 'اكتب الاسم الكامل (مثل: فلان بن فلان)');
    assert.match(GAME, /answerNeedsFullName\(question\.answer\) && \(\s*<p className="[^"]*" data-testid="who-am-i-fullname-hint">\{FULL_NAME_HINT\}<\/p>/);
  });
});

describe('no fake trophy for "who am I?" rooms', () => {
  test('the results page reward effect skips WHO_AM_I rooms', () => {
    const effect = RESULTS.slice(RESULTS.indexOf('// Smart Verification'), RESULTS.indexOf('// Rematch / Play Again'));
    assert.match(effect, /const isWhoAmIRoom = room\?\.gameMode === 'WHO_AM_I';\s*if \(isWhoAmIRoom\) return;/);
    assert.ok(effect.indexOf("gameMode === 'WHO_AM_I'") < effect.indexOf('setCups'));
    assert.match(effect, /room\?\.gameMode, app/);
  });
});

describe('spaces are ignored (normalize, then remove every space)', () => {
  test('"عبدالله" for "عبد الله": correct automatically, no full-name message', () => {
    assert.equal(matchWhoAmIAnswer('عبدالله', 'عبد الله'), 'auto');
    assert.equal(isAnswerCorrect('عبدالله', 'عبد الله'), true);
    assert.equal(blocksSingleWord('عبدالله', 'عبد الله'), false);
  });

  test('"ابوبكر" for "أبو بكر": correct automatically, no full-name message', () => {
    assert.equal(matchWhoAmIAnswer('ابوبكر', 'أبو بكر'), 'auto');
    assert.equal(isAnswerCorrect('ابوبكر', 'أبو بكر'), true);
    assert.equal(blocksSingleWord('ابوبكر', 'أبو بكر'), false);
  });

  test('any accepted form counts ("أبو بكر الصديق|أبو بكر")', () => {
    assert.equal(blocksSingleWord('ابوبكر', 'أبو بكر الصديق|أبو بكر'), false);
    assert.equal(matchWhoAmIAnswer('ابوبكر', 'أبو بكر الصديق|أبو بكر'), 'auto');
  });

  test('"عبدالله" for "عبد الله بن عمر": full-name message', () => {
    assert.equal(blocksSingleWord('عبدالله', 'عبد الله بن عمر'), true);
  });

  test('"ابوبكر" for "أبو بكر الصديق": full-name message', () => {
    assert.equal(blocksSingleWord('ابوبكر', 'أبو بكر الصديق'), true);
  });

  test('approve-button similarity is measured without spaces', () => {
    // "عبداللة بن عمر" vs "عبد الله بن عمر": only the ة/ه and the space differ -> same after normalization
    assert.equal(matchWhoAmIAnswer('عبداللة بنعمر', 'عبد الله بن عمر'), 'auto');
    // one wrong letter, spaces placed differently: still close (review)
    assert.equal(matchWhoAmIAnswer('عبدال لهبن عمز', 'عبد الله بن عمر'), 'review');
    assert.equal(answerSimilarity(normalizeArabic('عبدال لهبن عمز'), normalizeArabic('عبد الله بن عمر')), 1 - 1 / [...normalizeArabic('عبد الله بن عمر')].length);
  });
});

describe('digits: ٠-٩ and ۰-۹ are the same as 0-9', () => {
  test('"جواب تجريبي ١" = "جواب تجريبي 1" (automatic)', () => {
    assert.equal(isAnswerCorrect('جواب تجريبي 1', 'جواب تجريبي ١'), true);
    assert.equal(isAnswerCorrect('جواب تجريبي ١', 'جواب تجريبي 1'), true);
    assert.equal(matchWhoAmIAnswer('جواب تجريبي 1', 'جواب تجريبي ١'), 'auto');
    assert.equal(isAnswerCorrect('جواب تجريبي ۱', 'جواب تجريبي ١'), true); // Persian ۱
    assert.equal(isAnswerCorrect('جواب بديل 2', 'جواب تجريبي ٢|جواب بديل ٢'), true);
    assert.equal(normalizeArabic('٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹'), '01234567890123456789');
  });

  test('the similarity uses the same digits', () => {
    assert.equal(matchWhoAmIAnswer('جواب تجريبى 1', 'جواب تجريبي ١'), 'auto'); // ى/ي + digit
    assert.equal(matchWhoAmIAnswer('جواب تجريبز 1', 'جواب تجريبي ١'), 'review'); // one letter off
    assert.equal(answerSimilarity(normalizeArabic('جواب 12'), normalizeArabic('جواب ١٢')), 1);
  });

  test('a different number is not the same, and words are never turned into digits', () => {
    assert.equal(isAnswerCorrect('جواب تجريبي 2', 'جواب تجريبي ١'), false);
    assert.equal(isAnswerCorrect('جواب تجريبي واحد', 'جواب تجريبي ١'), false);
    assert.equal(normalizeArabic('واحد'), 'واحد');
  });
});
