/**
 * "Who am I?" points and answer checks (src/lib/whoAmI.ts + src/utils/normalizeArabic.ts):
 * 2/1 points by hint, automatic normalization, the leader's approve button (spelling only),
 * the "الاسم / لقب" rules (auto / leader's button / none), the one-word warning (second press sends),
 * the leader may approve any close answer (their own too, no approval limit), digits ٠-٩ / ۰-۹ = 0-9,
 * and no fake trophy.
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
  composeWhoAmIAnswer,
  WHO_AM_I_NAME_REQUIRED_MESSAGE,
  isSkippedAnswer,
  scoreAnswerText,
  phaseAt,
  editWhoAmIAnswer,
  whoAnswered,
  parseWhoAmIAnswer,
  whoAmIDisplayName,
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
    assert.match(GAME, /const row = scoreAnswerText\(text, question\.answer, phaseAt\(round, nowMs, PHASE_SECONDS\)\);/);
    assert.equal(scoreAnswerText('عمر بن الخطاب', 'عمر بن الخطاب', 1).points, 2);
    assert.equal(scoreAnswerText('عمر بن الخطاب', 'عمر بن الخطاب', 2).points, 1);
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
    assert.equal(MIN_SIMILARITY, 0.5);
  });

  test('limits (0.5): 4 letters 2 errors, 10 letters 5 errors (one more = no button)', () => {
    assert.equal(matchWhoAmIAnswer('بلزز', 'بلال'), 'review'); // 4 letters, 2 errors -> exactly 0.5
    assert.equal(matchWhoAmIAnswer('بززز', 'بلال'), 'none'); // 4 letters, 3 errors
    const ten = 'عبدرحمنبكر'; // 10 letters
    assert.equal([...ten].length, 10);
    assert.equal(matchWhoAmIAnswer('عبدرحززززز', ten), 'review'); // 5 errors -> exactly 0.5
    assert.equal(matchWhoAmIAnswer('عبدرزززززز', ten), 'none'); // 6 errors
  });

  test('"عمر" for "عمر بن الخطاب": a part of the name -> the leader may approve', () => {
    assert.equal(matchWhoAmIAnswer('عمر', 'عمر بن الخطاب'), 'review');
    assert.equal(canApproveAnswer({ answer: { user_id: 'p', answer_text: 'عمر' }, storedAnswer: 'عمر بن الخطاب' }).allowed, true);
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

describe('full name before sending (warned once, the second press sends)', () => {
  test('one word not accepted automatically is warned, right or wrong word alike', () => {
    assert.equal(answerNeedsFullName('عمر بن الخطاب'), true);
    assert.equal(blocksSingleWord('عمر', 'عمر بن الخطاب'), true); // the right first name
    assert.equal(blocksSingleWord('خالد', 'عمر بن الخطاب'), true); // a wrong word: same message
    assert.equal(blocksSingleWord('  عُمَر  ', 'عمر بن الخطاب'), true);
    assert.equal(FULL_NAME_REQUIRED_MESSAGE, 'يرجى كتابة الاسم الكامل للشخص');
  });

  test('one word accepted automatically (the name or a title) is never warned', () => {
    assert.equal(answerNeedsFullName('بلال'), false);
    assert.equal(blocksSingleWord('بلال', 'بلال'), false);
    assert.equal(blocksSingleWord('الصديق', 'أبو بكر|الصديق'), false);
    assert.equal(blocksSingleWord('الفاروق', 'عمر بن الخطاب / الفاروق'), false);
  });

  test('the second press with the warning shown sends it', () => {
    assert.equal(blocksSingleWord('خالد', 'عمر بن الخطاب'), true); // first press: warned
    assert.equal(blocksSingleWord('خالد', 'عمر بن الخطاب', true), false); // second press: sent
    assert.equal(blocksSingleWord('عمر', 'عمر بن الخطاب / الفاروق', true), false);
  });

  test('several words are always sent', () => {
    assert.equal(blocksSingleWord('عمر بن', 'عمر بن الخطاب'), false);
    assert.equal(blocksSingleWord('', 'عمر بن الخطاب'), false);
  });

  test('refused before any write, so no try is used and the text stays', () => {
    const submit = GAME.slice(GAME.indexOf('const submit = async'), GAME.indexOf("from('who_am_i_answers').insert"));
    assert.match(submit, /if \(!skip && blocksSingleWord\(text, question\.answer, Boolean\(fullNameMsg\)\)\) \{\s*setFullNameMsg\(FULL_NAME_REQUIRED_MESSAGE\);\s*return;\s*\}/);
    // typing changes the text and hides the message, so a new word is warned again
    assert.match(GAME, /setInput\(e\.target\.value\);\s*if \(fullNameMsg\) setFullNameMsg\(''\);/);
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

describe('"الاسم / لقب" (the final matching rule)', () => {
  const OMAR = 'عمر بن الخطاب / الفاروق';
  const table: Array<[string, 'auto' | 'review' | 'none']> = [
    ['عمر بن الخطاب', 'auto'],
    ['الفاروق', 'auto'],
    ['عمر الفاروق', 'auto'],
    ['عمر', 'review'],
    ['خطاب', 'review'],
    ['الخطاب', 'review'],
    ['عمر بن الخطاف', 'review'],
    ['عمر بن عبد العزيز', 'none'],
    ['عمر العزيز', 'none'],
    ['بن', 'none'],
  ];
  for (const [typed, want] of table) {
    test(`"${typed}" -> ${want}`, () => {
      assert.equal(matchWhoAmIAnswer(typed, OMAR), want);
      assert.equal(canApproveAnswer({ answer: { answer_text: typed, is_correct: false }, storedAnswer: OMAR }).allowed, want === 'review');
    });
  }

  test('"أبو بكر الصديق": name words + title, or the whole title', () => {
    const ABU_BAKR = 'عبد الله بن عثمان / أبو بكر / الصديق';
    assert.equal(matchWhoAmIAnswer('أبو بكر الصديق', ABU_BAKR), 'auto');
    assert.equal(matchWhoAmIAnswer('ابوبكر الصديق', ABU_BAKR), 'auto');
    assert.equal(matchWhoAmIAnswer('أبو بكر', ABU_BAKR), 'auto');
    assert.equal(matchWhoAmIAnswer('بكر', ABU_BAKR), 'review'); // not the whole title "أبو بكر"
    assert.equal(matchWhoAmIAnswer('أبو بكر الصديق', 'أبو بكر الصديق'), 'auto');
  });

  test('"الفاروق" alone is never warned; "عمر" alone is warned', () => {
    assert.equal(blocksSingleWord('الفاروق', OMAR), false);
    assert.equal(blocksSingleWord('عمر', OMAR), true);
    assert.equal(blocksSingleWord('بن', OMAR), true);
  });

  test('"ال" is removed but "الله" is kept; lineage words alone get nothing', () => {
    assert.equal(matchWhoAmIAnswer('خالد سيف الله', 'خالد بن الوليد / سيف الله'), 'auto');
    assert.equal(matchWhoAmIAnswer('عبد', 'عبد الله بن عمر'), 'none');
    assert.equal(matchWhoAmIAnswer('ابن', 'عبد الله بن عمر'), 'none');
    assert.equal(matchWhoAmIAnswer('ابنعباس', 'ابن عباس'), 'auto'); // "ابن" glued = "بن"
    assert.equal(matchWhoAmIAnswer('عبداللهبن عمر', 'عبد الله بن عمر'), 'auto');
  });

  test('the old "|" means the same; no separator works as before', () => {
    assert.equal(matchWhoAmIAnswer('الفاروق', 'عمر بن الخطاب|الفاروق'), 'auto');
    assert.equal(matchWhoAmIAnswer('عمر الفاروق', 'عمر بن الخطاب|الفاروق'), 'auto');
    assert.equal(matchWhoAmIAnswer('عمر ابن الخطاب', 'عمر بن الخطاب'), 'auto');
    assert.deepEqual(parseWhoAmIAnswer(' عمر بن الخطاب / الفاروق | أبو حفص '), { name: 'عمر بن الخطاب', titles: ['الفاروق', 'أبو حفص'] });
    assert.equal(whoAmIDisplayName(OMAR), 'عمر بن الخطاب');
    assert.equal(answerNeedsFullName(OMAR), true);
    assert.equal(answerNeedsFullName('حمزة / أسد الله'), false);
  });

  test('the game uses these rules: auto check on send, the name only at the reveal', () => {
    assert.match(GAME, /scoreAnswerText\(text, question\.answer, phaseAt\(round, nowMs, PHASE_SECONDS\)\)/);
    assert.match(GAME, /\{whoAmIDisplayName\(question\?\.answer\)\}/);
    assert.doesNotMatch(GAME, /split\('\|'\)/);
  });

  test('admin answer field explains "الاسم / لقب" (no new column)', () => {
    const ADMIN = read('../src/components/Admin/WhoAmIAdmin.tsx');
    assert.match(ADMIN, /data-testid="who-am-i-answer-format">\s*الصيغة: الاسم الكامل \/ لقب \/ لقب آخر — مثال: عمر بن الخطاب \/ الفاروق/);
    assert.match(ADMIN, /answer: fullAnswer/);
  });
});

describe('8) "لا أعرف"', () => {
  test('an empty answer: answered, 0 points, never correct, shown as "لم يجب"', () => {
    const row = scoreAnswerText('', 'عمر بن الخطاب', 1);
    assert.deepEqual(row, { answer_text: '', phase: 1, is_correct: false, points: 0, overridden: false });
    assert.equal(isSkippedAnswer({ answer_text: '' }), true);
    assert.equal(isSkippedAnswer({ answer_text: 'عمر' }), false);
    // counts as answered (the wait ends when everyone answered)
    assert.ok(whoAnswered([], [{ round_id: 'r1', user_id: 'p1', answer_text: '' }], 'r1').has('p1'));
    // never the approve button
    assert.equal(canApproveAnswer({ answer: { answer_text: '', is_correct: false }, storedAnswer: 'عمر بن الخطاب' }).allowed, false);
  });

  test('the button sends an empty answer with no full-name warning; the reveal shows "لم يجب"', () => {
    assert.match(GAME, /onClick=\{\(\) => submit\(true\)\}[\s\S]{0,120}data-testid="who-am-i-skip"[\s\S]{0,40}لا أعرف/);
    assert.match(GAME, /const text = skip \? WHO_AM_I_SKIP_TEXT : input\.trim\(\);/);
    assert.match(GAME, /if \(!ans \|\| isSkippedAnswer\(ans\)\) \{/);
  });

  test('the results card counts "لم يجب" (skipped or nothing sent)', () => {
    const rounds = [{ id: 'r1', status: 'revealed' }, { id: 'r2', status: 'revealed' }, { id: 'r3', status: 'active' }];
    const answers = [
      { round_id: 'r1', user_id: 'a', answer_text: '', phase: 1, is_correct: false, points: 0 },
      { round_id: 'r2', user_id: 'a', answer_text: 'عمر', phase: 1, is_correct: false, points: 0 },
      { round_id: 'r1', user_id: 'b', answer_text: 'عمر بن الخطاب', phase: 1, is_correct: true, points: 2 },
    ];
    const byId = Object.fromEntries(scoreWhoAmI(answers, rounds, [{ id: 'a' }, { id: 'b' }]).map((p) => [p.id, p]));
    assert.equal(byId.a.noAnswer, 1);
    assert.equal(byId.b.noAnswer, 1); // r2: nothing sent
    assert.equal(byId.a.score, 0);
    const BOARD = read('../src/components/GroupResultsBoard.tsx');
    assert.match(BOARD, /data-testid="who-am-i-no-answer"[\s\S]{0,200}لم يجب: \{p\.noAnswer\}/);
  });
});

/** A tiny fake of the supabase client: one round row and one answer row. */
function fakeClient(round: any, answer: any) {
  const calls = { inserts: 0, updates: [] as any[] };
  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let patch: any = null;
      const q: any = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return q;
        },
        maybeSingle: async () => ({ data: table === 'who_am_i_rounds' && round && filters.id === round.id ? { ...round } : null, error: null }),
        insert: async () => {
          calls.inserts++;
          return { error: null };
        },
        update: (p: any) => {
          patch = p;
          return q;
        },
        then: (resolve: any) => {
          if (patch && table === 'who_am_i_answers' && filters.round_id === answer.round_id && filters.user_id === answer.user_id) {
            Object.assign(answer, patch);
            calls.updates.push(patch);
          }
          return Promise.resolve({ error: null }).then(resolve);
        },
      };
      return q;
    },
  };
  return { client, calls };
}

describe('9) "تعديل الإجابة"', () => {
  const OMAR = 'عمر بن الخطاب / الفاروق';
  const start = Date.parse('2026-12-08T10:00:00Z');
  const mk = (status: string) => {
    const round = { id: 'r1', status, started_at: new Date(start).toISOString() };
    const answer = { round_id: 'r1', user_id: 'p1', answer_text: 'خالد', phase: 1, is_correct: false, points: 0, overridden: false };
    return { round, answer, ...fakeClient(round, answer) };
  };

  test('an edit before the reveal replaces the answer (UPDATE, no new row)', async () => {
    const { client, calls, answer } = mk('active');
    const res = await editWhoAmIAnswer(client, { roundId: 'r1', userId: 'p1', text: 'عمر بن الخطاب', storedAnswer: OMAR, nowMs: start + 5_000, phaseSeconds: 20 });
    assert.deepEqual(res, { ok: true });
    assert.equal(calls.inserts, 0);
    assert.equal(calls.updates.length, 1);
    assert.equal(answer.answer_text, 'عمر بن الخطاب');
    assert.equal(answer.is_correct, true);
    assert.equal(answer.points, 2);
  });

  test('an edit after the reveal is refused at write time (the leader too)', async () => {
    const { client, calls, answer } = mk('revealed');
    const res = await editWhoAmIAnswer(client, { roundId: 'r1', userId: 'p1', text: 'عمر بن الخطاب', storedAnswer: OMAR, nowMs: start + 5_000, phaseSeconds: 20 });
    assert.deepEqual(res, { ok: false, reason: 'revealed' });
    assert.equal(calls.updates.length, 0);
    assert.equal(answer.answer_text, 'خالد');
    const missing = await editWhoAmIAnswer(client, { roundId: 'nope', userId: 'p1', text: 'x', storedAnswer: OMAR, nowMs: start, phaseSeconds: 20 });
    assert.equal(missing.ok, false);
  });

  test('the "أجاب" count does not grow', async () => {
    const { client, answer } = mk('active');
    const before = whoAnswered([{ round_id: 'r1', user_id: 'p1' }], [answer], 'r1').size;
    await editWhoAmIAnswer(client, { roundId: 'r1', userId: 'p1', text: 'الفاروق', storedAnswer: OMAR, nowMs: start + 1_000, phaseSeconds: 20 });
    assert.equal(whoAnswered([{ round_id: 'r1', user_id: 'p1' }], [answer], 'r1').size, before);
    assert.doesNotMatch(GAME.slice(GAME.indexOf('if (editing && myAnswer)'), GAME.indexOf('const row = scoreAnswerText')), /insert\(/);
  });

  test('points follow the hint at the moment of the edit, not the first send', async () => {
    const { client, answer } = mk('active');
    answer.phase = 1; // first sent at the first hint
    await editWhoAmIAnswer(client, { roundId: 'r1', userId: 'p1', text: 'عمر الفاروق', storedAnswer: OMAR, nowMs: start + 25_000, phaseSeconds: 20 });
    assert.equal(answer.phase, 2);
    assert.equal(answer.points, 1);
    assert.equal(phaseAt({ started_at: new Date(start).toISOString() }, start + 19_000, 20), 1);
    assert.equal(phaseAt({ started_at: new Date(start).toISOString() }, start + 20_000, 20), 2);
  });

  test('an edit to "لا أعرف" or a wrong answer drops points and any approval', async () => {
    const { client, answer } = mk('active');
    Object.assign(answer, { is_correct: true, points: 2, overridden: true });
    await editWhoAmIAnswer(client, { roundId: 'r1', userId: 'p1', text: '', storedAnswer: OMAR, nowMs: start + 1_000, phaseSeconds: 20 });
    assert.deepEqual({ t: answer.answer_text, c: answer.is_correct, p: answer.points, o: answer.overridden }, { t: '', c: false, p: 0, o: false });
  });

  test('the screen: edit button while not revealed, closed at the reveal for everyone', () => {
    assert.match(GAME, /const canType = !revealed && !timeUp && \(!iSubmitted \|\| \(editing && !!myAnswer\)\);/);
    assert.match(GAME, /if \(revealed \|\| timeUp\) setEditing\(false\);/);
    assert.match(GAME, /\{!revealed && iSubmitted && !editing && \([\s\S]{0,400}onClick=\{startEdit\} data-testid="who-am-i-edit"/);
    assert.match(GAME, /const res = await editWhoAmIAnswer\(supabase, \{/);
  });
});

describe('10) admin: full name required, title optional', () => {
  test('compose "الاسم / لقب"', () => {
    assert.equal(composeWhoAmIAnswer('عمر بن الخطاب', 'الفاروق'), 'عمر بن الخطاب / الفاروق');
    assert.equal(composeWhoAmIAnswer(' عمر  بن الخطاب ', ''), 'عمر بن الخطاب');
    assert.equal(composeWhoAmIAnswer('عمر بن الخطاب', 'الفاروق / أبو حفص'), 'عمر بن الخطاب / الفاروق / أبو حفص');
    assert.equal(composeWhoAmIAnswer('عمر بن الخطاب / الفاروق', ''), 'عمر بن الخطاب / الفاروق');
    assert.equal(composeWhoAmIAnswer('', 'الفاروق'), ''); // no name -> nothing to save
    assert.equal(composeWhoAmIAnswer('  ', ''), '');
  });

  test('the form refuses a missing name with a clear message; edit splits name / titles', () => {
    const ADMIN = read('../src/components/Admin/WhoAmIAdmin.tsx');
    assert.match(ADMIN, /const fullAnswer = composeWhoAmIAnswer\(questionForm\.answer, questionForm\.titles\);\s*if \(!fullAnswer\) \{\s*notify\(WHO_AM_I_NAME_REQUIRED_MESSAGE, 'error'\);\s*return;/);
    assert.match(WHO_AM_I_NAME_REQUIRED_MESSAGE, /الاسم الكامل إلزامي/);
    assert.match(ADMIN, /الاسم الكامل <span className="text-red-500">\*<\/span>/);
    assert.match(ADMIN, /اللقب <span className="text-slate-400 font-bold">\(اختياري\)<\/span>/);
    assert.match(ADMIN, /answer: parseWhoAmIAnswer\(q\.answer\)\.name,\s*titles: parseWhoAmIAnswer\(q\.answer\)\.titles\.join\(' \/ '\)/);
  });

  test('one question window with one name field and one title field (nothing duplicated)', () => {
    const ADMIN = read('../src/components/Admin/WhoAmIAdmin.tsx');
    const count = (re: RegExp) => (ADMIN.match(re) || []).length;
    assert.equal(count(/MODAL: ADD \/ EDIT QUESTION/g), 1);
    assert.equal(count(/<form onSubmit=\{handleSaveQuestion\}/g), 1);
    assert.equal(count(/data-testid="who-am-i-answer-name"/g), 1);
    assert.equal(count(/data-testid="who-am-i-answer-titles"/g), 1);
    assert.equal(count(/الإجابة الصحيحة <span/g), 0);
  });
});

describe('11) full-name warning text and rule', () => {
  test('"يرجى كتابة الاسم الكامل للشخص": one word, not automatic, name of several words', () => {
    assert.equal(FULL_NAME_REQUIRED_MESSAGE, 'يرجى كتابة الاسم الكامل للشخص');
    assert.equal(blocksSingleWord('عمر', 'عمر بن الخطاب / الفاروق'), true);
    assert.equal(blocksSingleWord('الفاروق', 'عمر بن الخطاب / الفاروق'), false); // automatic
    assert.equal(blocksSingleWord('حمز', 'حمزة'), false); // one-word name: never warned
    assert.equal(blocksSingleWord('عمر', 'عمر بن الخطاب', true), false); // second press sends
  });
});
