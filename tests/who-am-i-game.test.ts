/**
 * "Who am I?" group game (src/lib/whoAmI.ts + src/components/WhoAmIGame.tsx):
 * leader by numeric id, host absence, safety poll, failed writes, one question list for all
 * devices, the end of the game, completed rooms, and question counts at room creation.
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/who-am-i-game.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HOST_ABSENT_MS,
  UNIQUE_VIOLATION,
  buildWhoAmIList,
  capWhoAmICounts,
  decideNextStep,
  fetchWhoAmICategoryCounts,
  guardedWrite,
  isRoomFinished,
  NO_WHO_AM_I_QUESTIONS_MESSAGE,
  resolveWhoAmIConfig,
  visibleWhoAmISelection,
  latestRound,
  nextHostAbsentSince,
  presencePlayerIds,
  questionForRound,
  resolveWhoAmILeader,
  savedQuestionIds,
  scoreWhoAmI,
  totalRoundsFor,
} from '../src/lib/whoAmI.ts';
import { startRoomResync, ROOM_SAFETY_POLL_MS } from '../src/lib/roomSync.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const GAME = read('../src/components/WhoAmIGame.tsx');
const PAGE = read('../src/pages/GroupGameResultsPage.tsx');
const APP = read('../src/contexts/AppContext.tsx');

// ---------------------------------------------------------------------------
// 1) Leader: numeric id, never a name; one leader while the host is present
// ---------------------------------------------------------------------------
describe('leader', () => {
  const T = 1_000_000;
  const lead = (me: unknown, online: string[], absentSince: number | null, now = T) =>
    resolveWhoAmILeader({ myPlayerId: me, hostId: 5, onlinePlayerIds: new Set(online), hostAbsentSince: absentSince, now });

  test('the host (player id = rooms.player1Id) leads, compared by number', () => {
    assert.deepEqual(lead(5, ['5', '9'], null), { isHost: true, isLeader: true, isSubstitute: false, leaderId: '5' });
    assert.equal(lead('5', [], null).isLeader, true); // "5" and 5 are the same player
  });

  test('a name or username never matches the host id (the old bug: "5" vs "alice")', () => {
    for (const me of ['alice', 'Alice', '@alice', 'MT-AAAA']) assert.equal(lead(me, ['5'], null).isHost, false);
    // presence entries without a numeric playerId (old clients / names) are ignored
    assert.deepEqual([...presencePlayerIds({ a: [{ id: 'alice', name: 'Alice' }], b: [{ playerId: 9 }, { playerId: 'x' }] })], ['9']);
  });

  test('host present: the other player is never the leader, however long the game runs', () => {
    const r = lead(9, ['5', '9'], null, T + 10 * 60_000);
    assert.equal(r.isLeader, false);
    assert.equal(r.leaderId, '5');
  });

  test('host absent less than HOST_ABSENT_MS: no substitute yet; then exactly one substitute', () => {
    assert.equal(lead(9, ['9'], T, T + HOST_ABSENT_MS - 1).isLeader, false);
    const r9 = lead(9, ['9', '12'], T, T + HOST_ABSENT_MS);
    const r12 = lead(12, ['9', '12'], T, T + HOST_ABSENT_MS);
    assert.equal(r9.isLeader && r9.isSubstitute, true);
    assert.equal(r12.isLeader, false); // same answer on every device: smallest online id
    assert.equal(r12.leaderId, '9');
  });

  test('absence clock: starts only after presence answered, stops at once when the host returns', () => {
    assert.equal(nextHostAbsentSince(null, { synced: false, hostOnline: false, now: T }), null);
    assert.equal(nextHostAbsentSince(null, { synced: true, hostOnline: false, now: T }), T);
    assert.equal(nextHostAbsentSince(T, { synced: true, hostOnline: false, now: T + 9000 }), T); // continuous
    assert.equal(nextHostAbsentSince(T, { synced: true, hostOnline: true, now: T + 20_000 }), null);
    // back: the host leads again immediately
    assert.equal(lead(9, ['5', '9'], null, T + 20_000).isLeader, false);
  });

  test('the game uses the numeric ids and the page passes them', () => {
    assert.match(PAGE, /playerId=\{app\?\.playerId \?\? null\}/);
    assert.match(PAGE, /hostId=\{room\?\.player1Id \?\? null\}/);
    assert.match(GAME, /playerId: playerId === undefined \|\| playerId === null \? '' : String\(playerId\)/);
    assert.match(GAME, /resolveWhoAmILeader\(\{ myPlayerId: playerId, hostId/);
    assert.doesNotMatch(GAME, /originalLeaderOnline|effectiveLeaderPlayer/);
  });

  test('host moves on by hand; only the substitute advances on its own', () => {
    assert.match(GAME, /if \(!isSubstitute \|\| !round \|\| round\.status !== 'revealed'\) return;/);
    assert.match(GAME, /if \(!isEffectiveLeader \|\| !round \|\| round\.status !== 'active'\) return;/); // reveal: leader only
    // the next button and the VAR override stay leader-only
    assert.match(GAME, /\{isEffectiveLeader \? \(\s*<div className="mt-4 flex justify-center">\s*<button className=\{PRIMARY_BTN\} onClick=\{isLastRound \? \(\) => finishGame\(\) : \(\) => goNext\(\)\}/);
    assert.match(GAME, /\{isEffectiveLeader &&\s*canApproveAnswer\(\{ answer: ans, storedAnswer: question\.answer, leaderUserId: currentUser\.id \}\)\.allowed && \(/);
  });
});

// ---------------------------------------------------------------------------
// 2) Safety poll catches a missed round
// ---------------------------------------------------------------------------
describe('safety poll', () => {
  test('interval, tab visible again and network back all read the state again', () => {
    const listeners: Record<string, () => void> = {};
    const doc: any = { visibilityState: 'visible', addEventListener: (e: string, f: any) => (listeners[e] = f), removeEventListener: () => {} };
    const win: any = { addEventListener: (e: string, f: any) => (listeners['win:' + e] = f), removeEventListener: () => {} };
    let tick: () => void = () => {};
    let usedMs = 0;
    const reasons: string[] = [];
    const stop = startRoomResync({
      onResync: (r) => reasons.push(r), doc, win, intervalMs: ROOM_SAFETY_POLL_MS,
      setIntervalFn: (fn, ms) => { tick = fn; usedMs = ms; return 1; }, clearIntervalFn: () => {},
    });
    tick();
    listeners.visibilitychange();
    listeners['win:online']();
    assert.deepEqual(reasons, ['interval', 'visible', 'online']);
    assert.equal(usedMs, ROOM_SAFETY_POLL_MS);
    stop();
  });

  test('a round created while realtime was down shows up after the next poll', async () => {
    // fake database: round 2 was inserted, but this device never got the realtime event
    const db = { rounds: [{ id: 'r1', round_no: 1, status: 'revealed' }] as any[] };
    let local: any[] = [{ id: 'r1', round_no: 1, status: 'revealed' }];
    db.rounds.push({ id: 'r2', round_no: 2, status: 'active' });
    let tick: () => void = () => {};
    const stop = startRoomResync({
      onResync: () => { local = [...db.rounds]; }, // = refresh()
      doc: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} } as any,
      win: { addEventListener() {}, removeEventListener() {} } as any,
      setIntervalFn: (fn) => { tick = fn; return 1; }, clearIntervalFn: () => {},
    });
    assert.equal(latestRound(local)!.round_no, 1);
    tick();
    assert.equal(latestRound(local)!.id, 'r2');
    stop();
  });

  test('the game starts the poll with ROOM_SAFETY_POLL_MS and refresh', () => {
    assert.match(GAME, /startRoomResync\(\{ onResync: \(\) => \{ refresh\(\); \}, intervalMs: ROOM_SAFETY_POLL_MS \}\)/);
    // refresh also reads the room (status + saved list), and never wipes rounds on a read error
    assert.match(GAME, /from\('rooms'\)\.select\('status, challengeIds, questionCount'\)/);
    assert.match(GAME, /if \(r\.error\) return null;/);
  });
});

// ---------------------------------------------------------------------------
// 3) A failed write never leaves the device stuck
// ---------------------------------------------------------------------------
describe('guarded writes', () => {
  test('failure: the key is released, the state is read again, the next try runs', async () => {
    const ref = { current: null as string | null };
    let refreshes = 0;
    const refresh = () => { refreshes++; };
    assert.equal(await guardedWrite(ref, 'r1', async () => ({ error: { code: '500', message: 'down' } }), refresh), false);
    assert.equal(ref.current, null);
    assert.equal(refreshes, 1);
    assert.equal(await guardedWrite(ref, 'r1', async () => ({ error: null }), refresh), true);
    assert.equal(ref.current, 'r1');
    assert.equal(refreshes, 2);
  });

  test('a thrown error counts as a failure too', async () => {
    const ref = { current: null as string | null };
    assert.equal(await guardedWrite(ref, 'k', async () => { throw new Error('network'); }, () => {}), false);
    assert.equal(ref.current, null);
  });

  test('the same key is not written twice while it succeeded / runs', async () => {
    const ref = { current: null as string | null };
    let writes = 0;
    const w = async () => { writes++; return { error: null }; };
    await guardedWrite(ref, 'k', w, () => {});
    assert.equal(await guardedWrite(ref, 'k', w, () => {}), false);
    assert.equal(writes, 1);
  });

  test('the game uses it for reveal, next round and the end', () => {
    assert.match(GAME, /guardedWrite\(\s*revealingRef,/);
    assert.match(GAME, /guardedWrite\(\s*advancingRoundRef,/);
    assert.match(GAME, /guardedWrite\(\s*finishingRef,/);
  });
});

// ---------------------------------------------------------------------------
// 4) Two devices get the same question
// ---------------------------------------------------------------------------
describe('one question list for every device', () => {
  const ROOM = 'room-1';
  const list = buildWhoAmIList(ROOM, ['q-a', 'q-b', 'q-a', 'q-c', 'q-d'], 3);

  test('the list: unique ids, at most the room count, in order, tagged with the room', () => {
    assert.deepEqual(list.map((q) => q.questionId), ['q-a', 'q-b', 'q-c']);
    assert.deepEqual(list.map((q) => q.id), [1, 2, 3]);
    assert.ok(list.every((q) => q.roomId === ROOM && q.type === 'WHO_AM_I'));
  });

  test('both devices read the same saved list and choose the same question for round N', () => {
    const roomRow = { challengeIds: JSON.parse(JSON.stringify(list)) };
    const deviceA = savedQuestionIds(roomRow.challengeIds, ROOM)!;
    const deviceB = savedQuestionIds(roomRow.challengeIds, ROOM)!;
    for (let n = 1; n <= 3; n++) assert.equal(questionForRound(deviceA, n), questionForRound(deviceB, n));
    assert.deepEqual(decideNextStep(1, 3, deviceA), decideNextStep(1, 3, deviceB));
    assert.deepEqual(decideNextStep(1, 3, deviceA), { kind: 'next', roundNo: 2, questionId: 'q-b' });
  });

  test('both devices create round 2 at once: one row, the same question, no error left', async () => {
    const table: any[] = [];
    const insert = async (row: any) =>
      table.some((r) => r.round_no === row.round_no) ? { error: { code: UNIQUE_VIOLATION } } : (table.push(row), { error: null });
    const ids = savedQuestionIds(list, ROOM)!;
    const results = await Promise.all(['A', 'B'].map(async () => {
      const step = decideNextStep(1, 3, ids);
      assert.equal(step.kind, 'next');
      const s = step as { roundNo: number; questionId: string };
      return guardedWrite({ current: null }, `round-${s.roundNo}`, () => insert({ round_no: s.roundNo, question_id: s.questionId }), () => {}, [UNIQUE_VIOLATION]);
    }));
    assert.deepEqual(results, [true, true]);
    assert.deepEqual(table, [{ round_no: 2, question_id: 'q-b' }]);
  });

  test('placeholders from room creation or a list copied by "play again" are not used', () => {
    assert.equal(savedQuestionIds([{ id: 1, type: 'WHO_AM_I', keyword: 'من أنا؟' }], ROOM), null);
    assert.equal(savedQuestionIds(list, 'another-room'), null);
    assert.equal(savedQuestionIds([], ROOM), null);
    assert.equal(savedQuestionIds(null, ROOM), null);
  });

  test('the leader saves the list in rooms.challengeIds (no new column)', () => {
    assert.match(GAME, /action: 'update-settings', roomId, updatePayload: \{ challengeIds: list \}/);
    assert.doesNotMatch(GAME, /queueRef/); // no more per-device random queue
  });
});

// ---------------------------------------------------------------------------
// 5) The end of the game
// ---------------------------------------------------------------------------
describe('end of the game', () => {
  test('after the last round "next" ends the game', () => {
    assert.deepEqual(decideNextStep(3, 3, ['a', 'b', 'c']), { kind: 'end' });
    assert.deepEqual(decideNextStep(4, 3, ['a', 'b', 'c']), { kind: 'end' });
  });

  test('no question left before the count: the game ends (no "no more questions" alert)', () => {
    assert.deepEqual(decideNextStep(2, 3, ['a', 'b']), { kind: 'end' });
    assert.doesNotMatch(GAME, /لا توجد أسئلة إضافية متاحة/);
    // the end instead of the alert: the substitute ends at once, the host gets the end button
    assert.match(GAME, /if \(step\.kind === 'end'\) \{[\s\S]{0,300}if \(allowFinish\) await finishGame\(\);/);
  });

  test('the decision uses the highest round_no from the database, not a local count', () => {
    const fromDb = [{ round_no: 1 }, { round_no: 3 }, { round_no: 2 }];
    assert.equal(latestRound(fromDb)!.round_no, 3);
    assert.equal(latestRound([]), null);
    assert.match(GAME, /const fresh = await refresh\(\);/);
    assert.match(GAME, /const latest = latestRound\(fresh\.rounds\);/);
    assert.doesNotMatch(GAME, /rounds\.length/);
  });

  test('rounds of a game: the saved list, else the room count', () => {
    assert.equal(totalRoundsFor(['a', 'b'], 5), 2);
    assert.equal(totalRoundsFor(null, 4), 4);
    assert.equal(totalRoundsFor(null, undefined), 10);
  });

  test('the leader always has "end the challenge"; the last round shows a clear end button', () => {
    assert.match(GAME, /\{isEffectiveLeader && \(\s*<div className="[^"]*">\s*<button\s+className="[^"]*"\s+onClick=\{endNow\}/);
    assert.match(GAME, /isLastRound \? 'إنهاء التحدي وعرض النتائج' : 'السؤال التالي'/);
  });

  test('a finished room shows the results at once (status read when the game opens)', () => {
    assert.equal(isRoomFinished('completed'), true);
    assert.equal(isRoomFinished('FINISHED'), true);
    assert.equal(isRoomFinished('PLAYING'), false);
    assert.match(GAME, /useState\(\(\) => isRoomFinished\(roomStatus\)\)/);
    assert.match(PAGE, /roomStatus=\{room\?\.status\}/);
  });
});

// ---------------------------------------------------------------------------
// 6) Question counts at room creation / edit, fallback only in the chosen categories
// ---------------------------------------------------------------------------
describe('question counts', () => {
  test('each category is capped at what it really has; empty ones are dropped', () => {
    assert.deepEqual(
      capWhoAmICounts([{ category: 'الصحابة', count: 5 }, { category: 'الأنبياء', count: 2 }, { category: 'العلماء', count: 3 }], { 'الصحابة': 3, 'الأنبياء': 7, 'العلماء': 0 }),
      [{ category: 'الصحابة', count: 3 }, { category: 'الأنبياء', count: 2 }]
    );
    assert.deepEqual(capWhoAmICounts([{ category: 'x', count: 4 }], null), [{ category: 'x', count: 4 }]);
  });

  test('available counts are read per exact category; a read error means "unknown"', async () => {
    const counts: Record<string, number> = { 'الصحابة': 3, 'الأنبياء': 1 };
    const client = (fail = false) => ({
      from: () => ({ select: () => ({ eq: async (_c: string, v: string) => (fail ? { error: { message: 'x' } } : { count: counts[v] ?? 0, error: null }) }) }),
    });
    assert.deepEqual(await fetchWhoAmICategoryCounts(client(), ['الصحابة', 'الأنبياء', 'الغزوات']), { 'الصحابة': 3, 'الأنبياء': 1, 'الغزوات': 0 });
    assert.equal(await fetchWhoAmICategoryCounts(client(true), ['الصحابة']), null);
  });

  test('room create and room edit both cap the counts before saving', () => {
    assert.equal((APP.match(/const categories_config = capWhoAmICounts\(/g) || []).length, 2);
    assert.equal((APP.match(/await fetchWhoAmICategoryCounts\(supabase, whoAmIRequestedConfig\.map\(c => c\.category\)\)/g) || []).length, 2);
  });

  test('the fallback question query stays inside the chosen categories', () => {
    assert.match(GAME, /from\('who_am_i_questions'\)\.select\('id'\)\.eq\('category', item\.category\)/);
    assert.doesNotMatch(GAME, /\.not\('id', 'in'/); // the old "any question of the bank" query
  });
});

// ---------------------------------------------------------------------------
// 7) Last question: the host approves answers, then ends by hand
// ---------------------------------------------------------------------------
describe('last question: manual approval before the end', () => {
  test('the host ends only by pressing a button: no timer ends the game for the host', () => {
    // every call of finishGame: the end button, "end now" (with confirm), and goNext only with allowFinish
    const calls = GAME.match(/[^\n]*finishGame\(\)[^\n]*/g) || [];
    assert.deepEqual(calls.map((l) => l.trim()), [
      'if (allowFinish) await finishGame();',
      "if (window.confirm('إنهاء التحدي الآن وعرض النتائج؟')) finishGame();",
      '<button className={PRIMARY_BTN} onClick={isLastRound ? () => finishGame() : () => goNext()}>',
    ]);
    // the host's buttons never pass allowFinish; only the substitute's timer does
    assert.equal((GAME.match(/goNext\(true\)/g) || []).length, 1);
    assert.match(GAME, /if \(!isSubstitute \|\| !round \|\| round\.status !== 'revealed'\) return;\s*const timer = setTimeout\(\(\) => \{\s*goNext\(true\);/);
    // no timer calls finishGame directly
    for (const body of GAME.split('setTimeout(').slice(1)) assert.doesNotMatch(body.slice(0, 400), /finishGame/);
  });

  test('"next" on the last round never ends the game for the host (it shows the end button)', () => {
    assert.deepEqual(decideNextStep(3, 3, ['a', 'b', 'c']), { kind: 'end' });
    assert.match(GAME, /if \(step\.kind === 'end'\) \{[\s\S]{0,300}if \(allowFinish\) await finishGame\(\);\s*return true;/);
    assert.match(GAME, /const goNext = async \(allowFinish = false, firstOnly = false\): Promise<boolean> =>/);
    // buttons never pass a click event as allowFinish
    assert.match(GAME, /: \(\) => goNext\(\)\}/);
    assert.doesNotMatch(GAME, /onClick=\{goNext\}/);
  });

  test('after the last reveal the approve button stays until the host ends the game', () => {
    // results replace the question only when the room is completed (finishGame / status from the database)
    assert.match(GAME, /const finished = isRoomCompleted;/);
    assert.equal((GAME.match(/setIsRoomCompleted\(true\)/g) || []).length >= 1, true);
    for (const line of GAME.match(/[^\n]*setIsRoomCompleted\(true\)[^\n]*/g) || []) {
      assert.match(line, /setIsRoomCompleted\(true\);|if \(isRoomFinished\(room\.status\)\) setIsRoomCompleted\(true\);/);
    }
    // the approve button: leader + close wrong answer, in the revealed list, not tied to the round number
    const start = GAME.search(/\{isEffectiveLeader &&\s*canApproveAnswer\(/);
    assert.ok(start > 0);
    const approve = GAME.slice(start, GAME.indexOf('اعتماد الإجابة ✓'));
    assert.ok(approve.length > 0);
    assert.doesNotMatch(approve, /isLastRound|totalForUi/);
  });

  test('an approval made after the reveal counts in the final scores', () => {
    const players = [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }];
    const rounds = [{ id: 'r1', status: 'revealed' }, { id: 'r3', status: 'revealed' }, { id: 'r4', status: 'active' }];
    const answers = [
      { round_id: 'r1', user_id: 'alice', is_correct: true, points: 1 },
      { round_id: 'r3', user_id: 'bob', is_correct: false, points: 0, answer_text: 'ابو بكر' }, // one letter off
      { round_id: 'r4', user_id: 'bob', is_correct: true, points: 1 }, // not revealed: not counted
    ];
    assert.deepEqual(scoreWhoAmI(answers, rounds, players).map((p) => [p.id, p.score]), [['alice', 1], ['bob', 0]]);
    // the host presses "اعتماد الإجابة ✓" on the last round: the row becomes correct with points
    answers[1] = { ...answers[1], is_correct: true, points: 1 };
    const finalScores = scoreWhoAmI(answers, rounds, players);
    assert.deepEqual(finalScores.map((p) => [p.id, p.score]), [['alice', 1], ['bob', 1]]);
    // the final results screen shows these same scores
    assert.match(GAME, /const scores = useMemo\(\(\) => scoreWhoAmI\(answers, rounds, players\)/);
    assert.match(GAME, /<GroupResultsBoard\s+mode="who_am_i"\s+title="🏆 النتيجة النهائية"\s+players=\{scores\.map\(/);
    assert.match(GAME, /const override = async[\s\S]{0,900}update\(\{ is_correct: true, points: pts, overridden: true \}\)[\s\S]{0,200}refresh\(\);/);
  });

  test('automatic end only for the substitute after the host is away 15 s in a row', () => {
    const T = 5_000_000;
    const sub = (since: number | null, now: number) =>
      resolveWhoAmILeader({ myPlayerId: 9, hostId: 5, onlinePlayerIds: new Set(['9']), hostAbsentSince: since, now }).isSubstitute;
    assert.equal(sub(null, T), false); // questions finished, host present: no automatic end
    assert.equal(sub(T, T + HOST_ABSENT_MS - 1), false);
    assert.equal(sub(T, T + HOST_ABSENT_MS), true);
    // the host itself is never a substitute (never ends automatically)
    assert.equal(resolveWhoAmILeader({ myPlayerId: 5, hostId: 5, onlinePlayerIds: new Set(), hostAbsentSince: null, now: T }).isSubstitute, false);
  });
});

describe('category choice at room creation', () => {
  const modal = read('../src/components/WhoAmISettingsModal.tsx');
  const page = read('../src/pages/GroupCreatePage.tsx');
  const ctx = read('../src/contexts/AppContext.tsx');

  test('(أ) the "تم تحديد" counter counts only the categories on screen', () => {
    // A hidden default ('أنبياء ورسل') in the state is neither counted nor saved.
    const shown = ['فئة تجريبية'];
    assert.deepEqual(visibleWhoAmISelection(['أنبياء ورسل', 'فئة تجريبية'], shown), ['فئة تجريبية']);
    assert.deepEqual(visibleWhoAmISelection(['أنبياء ورسل'], shown), []);
    assert.deepEqual(visibleWhoAmISelection(['فئة تجريبية', 'فئة تجريبية'], shown), ['فئة تجريبية']);
    assert.deepEqual(visibleWhoAmISelection(undefined, shown), []);
    assert.match(modal, /تم تحديد \(\{visibleSelected\.length\}\)/);
    assert.match(modal, /const isSelected = visibleSelected\.includes\(cat\)/);
    assert.match(modal, /categories: visibleSelected,/);
    assert.doesNotMatch(modal, /selectedCategories\.length\}/);
  });

  test('(ب) the modal save reaches handleCreateV1 and update-settings', () => {
    assert.match(page, /setSelectedWhoAmICategories\(payload\.categories\)/);
    assert.match(page, /setWhoAmICategoryCounts\(payload\.categoryCounts\)/);
    // Both create and edit build their categories_config from the same resolved choice.
    const uses = ctx.match(/capWhoAmICounts\(\s*whoAmIRequestedConfig,/g) || [];
    assert.equal(uses.length, 2);
    assert.deepEqual(
      resolveWhoAmIConfig(['فئة تجريبية'], { 'فئة تجريبية': 3 }, [{ name: 'أخرى', count: 50 }], 10),
      [{ category: 'فئة تجريبية', count: 3 }]
    );
  });

  test('(ج) no default category that may be missing from the database', () => {
    assert.doesNotMatch(ctx, /useState<string\[\]>\(\['(الصحابة|أنبياء ورسل)'\]\)/);
    assert.doesNotMatch(ctx, /categories: \['أنبياء ورسل'\]/);
    assert.doesNotMatch(ctx, /category: 'الصحابة', count: 5/);
    assert.doesNotMatch(page, /\|\| \['(الصحابة|أنبياء ورسل)'\]/);
    assert.doesNotMatch(modal, /initialCategories = \['الصحابة'\]/);
    assert.doesNotMatch(modal, /: \['الصحابة'\];/);
  });

  test('(د) creating without a choice uses the first category that has questions', () => {
    const available = [
      { name: 'فارغة', count: 0 },
      { name: 'فئة تجريبية', count: 3 },
      { name: 'أخرى', count: 40 },
    ];
    assert.deepEqual(resolveWhoAmIConfig([], {}, available, 10), [{ category: 'فئة تجريبية', count: 3 }]);
    assert.deepEqual(resolveWhoAmIConfig(null, null, [{ name: 'أخرى', count: 40 }], 10), [{ category: 'أخرى', count: 10 }]);
    // No question anywhere: nothing to ask for, and creation shows a clear message.
    assert.deepEqual(resolveWhoAmIConfig([], {}, [{ name: 'فارغة', count: 0 }], 10), []);
    assert.deepEqual(resolveWhoAmIConfig([], {}, [], 10), []);
    assert.match(NO_WHO_AM_I_QUESTIONS_MESSAGE, /لا توجد أسئلة/);
    const guards = ctx.match(/whoAmIRequestedConfig\.length === 0\) \{\s*toast\.error\(NO_WHO_AM_I_QUESTIONS_MESSAGE\)/g) || [];
    assert.equal(guards.length, 2);
  });
});
