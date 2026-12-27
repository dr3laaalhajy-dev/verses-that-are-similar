/**
 * Reload in a group room (src/lib/roomUi.ts roomResumeIndex, used by the reload path of AppContext):
 * an ASYNC player goes back to their own next question, never to question 0; SYNC is unchanged.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ui-reload.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESUME_MIN_SECONDS, roomResumeIndex, roomResumeState } from '../src/lib/roomUi.ts';
import { readRoomPosition, saveRoomPosition } from '../src/lib/roomPosition.ts';

const qs = Array.from({ length: 8 }, (_, i) => ({ id: 990000 + i, type: 'COMPLETION' }));
/** As the poll answer looks after a reload: the room-wide index of an ASYNC room stays 0. */
const asyncRoom = (myNext: number | undefined) => ({
  id: 'r', transitionMode: 'ASYNC', status: 'PLAYING', currentQuestionIndex: 0, challenges: qs,
  participants: [{ id: 7, name: 'علي', username: 'ali' }, { id: 8, name: 'سارة', username: 'sara' }],
  playersProgress: { 7: { name: 'علي', ...(myNext === undefined ? {} : { playerCurrentQuestionIndex: myNext }) }, 8: { name: 'سارة', playerCurrentQuestionIndex: 1 } },
});

describe('ASYNC reload: the player continues where they were', () => {
  test('answered 5 questions -> question 5, not 0 (by name or by username)', () => {
    assert.equal(roomResumeIndex(asyncRoom(5), 'علي', null, 8), 5);
    assert.equal(roomResumeIndex(asyncRoom(5), null, 'ALI', 8), 5);
    assert.equal(roomResumeIndex(asyncRoom(5), 'سارة', 'sara', 8), 1);
  });
  test('no progress yet -> 0; finished (index = count) -> the last question, as on resume', () => {
    assert.equal(roomResumeIndex(asyncRoom(undefined), 'علي', 'ali', 8), 0);
    assert.equal(roomResumeIndex(asyncRoom(8), 'علي', 'ali', 8), 7);
  });
  test('a player not found in the room -> 0', () => {
    assert.equal(roomResumeIndex(asyncRoom(5), 'غريب', 'x', 8), 0);
  });
});

describe('SYNC reload: unchanged (the room question)', () => {
  test('the room currentQuestionIndex, whatever the player progress says', () => {
    const r = { ...asyncRoom(5), transitionMode: 'SYNC', currentQuestionIndex: 3 };
    assert.equal(roomResumeIndex(r, 'علي', 'ali', 8), 3);
    assert.equal(roomResumeIndex({ ...r, currentQuestionIndex: undefined }, 'علي', 'ali', 8), 0);
  });
});

describe('app: the reload path uses it and says the player is online', () => {
  const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
  const start = ctx.indexOf('// غرفة نشطة PLAYING');
  const block = ctx.slice(start, ctx.indexOf('setSkillsType(detectedMode);', start));
  test('no data.currentQuestionIndex left in the reload path', () => {
    assert.ok(start > 0);
    assert.match(block, /const reloadIndex = roomResumeIndex\(data, playerName, playerUsername, mapped\.length\);/);
    assert.match(block, /setCurrentChallengeIndex\(reloadIndex\);/);
    assert.match(block, /const curQ = mapped\[reloadIndex\] \|\| mapped\[0\];/);
    assert.doesNotMatch(block, /data\.currentQuestionIndex/);
  });
  test('ASYNC: presence isOnline true is sent, like handleResumeActiveRoom', () => {
    assert.match(block, /if \(data\.transitionMode === 'ASYNC'\) \{[\s\S]*action: 'presence'[\s\S]*isOnline: true/);
  });
});

describe('ASYNC return: everything the player comes back to', () => {
  const timed = (mine: Record<string, any>) => {
    const r: any = { ...asyncRoom(undefined), timePerQuestion: 20, questionStartTime: Date.now() - 600_000 };
    r.playersProgress = { ...r.playersProgress, 7: { name: 'علي', ...mine } };
    return r;
  };

  test('own question, the tallies of the server, and a full clock (not the clock of the room start)', () => {
    const back = roomResumeState(timed({ playerCurrentQuestionIndex: 5, answersCount: 5, correctCount: 3, score: 4 }), 'علي', 'ali', 8, null);
    assert.deepEqual(back, { index: 5, done: false, timeLeft: 20, correct: 3, wrong: 2, score: 4 });
  });
  test('the time left on that question is kept, with a short minimum', () => {
    const room = timed({ playerCurrentQuestionIndex: 5 });
    assert.equal(roomResumeState(room, 'علي', 'ali', 8, { roomId: 'r', index: 5, timeLeft: 12 }).timeLeft, 12);
    assert.equal(roomResumeState(room, 'علي', 'ali', 8, { roomId: 'r', index: 5, timeLeft: 1 }).timeLeft, RESUME_MIN_SECONDS);
    assert.equal(roomResumeState(room, 'علي', 'ali', 8, { roomId: 'r', index: 4, timeLeft: 3 }).timeLeft, 20, 'another question');
  });
  test('all answered: the last question, closed', () => {
    const back = roomResumeState(timed({ playerCurrentQuestionIndex: 8, answersCount: 8, correctCount: 8, score: 8 }), 'علي', 'ali', 8, null);
    assert.deepEqual([back.index, back.done, back.correct], [7, true, 8]);
  });
  test('audio questions already passed are passed again; an unanswered choice question is not', () => {
    const room: any = asyncRoom(undefined);
    room.challenges = ['STANDARD', 'AUDIO', 'COMPLETION', 'STANDARD'].map((type, id) => ({ id, type }));
    const at = (index: number) => roomResumeIndex(room, 'علي', 'ali', 4, { roomId: 'r', index, timeLeft: 9 });
    assert.deepEqual([at(0), at(1), at(2), at(3)], [0, 1, 2, 2]);
  });
  test('the saved position belongs to one room', () => {
    const data: Record<string, string> = {};
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
    saveRoomPosition({ roomId: 'r', index: 3, timeLeft: 7 }, storage);
    assert.deepEqual(readRoomPosition('r', storage), { roomId: 'r', index: 3, timeLeft: 7 });
    assert.equal(readRoomPosition('other', storage), null);
    data.quran_room_position = 'broken';
    assert.equal(readRoomPosition('r', storage), null);
  });
});

describe('app: every way back into an ASYNC room restores the player', () => {
  const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
  const part = (from: string, to: string) => {
    const start = ctx.indexOf(from);
    assert.ok(start > 0, from);
    return ctx.slice(start, ctx.indexOf(to, start));
  };
  test('join again (link, invite, and the address the resume button pushes): never question 1', () => {
    const join = part('const handleJoinV1 = async', "toast.success('تم دخول الغرفة بنجاح')");
    assert.match(join, /asyncRoomOnScreenRef\.current === String\(data\.id\)\) return;/);
    assert.ok(join.indexOf('restoreAsyncRoom(data, mapped)') > join.indexOf('setCurrentChallengeIndex(0)'));
  });
  test('resume button, reload, and the waiting screen', () => {
    assert.match(part('const handleResumeActiveRoom =', 'const isRoomLeader'), /if \(isAsyncRoom\) restoreAsyncRoom\(targetRoom, mapped\);/);
    assert.match(part('// غرفة نشطة PLAYING', '.catch(err =>'  + ' {\n          console.error(\'Room recovery'), /restoreAsyncRoom\(data, mapped\)/);
    assert.match(part("if (view === 'group_waiting' && data.status === 'PLAYING')", "} else if (view === 'challenge'"), /restoreAsyncRoom\(data, mapped\)/);
  });
  test('the game page never asks the server to move or end an ASYNC room by itself', () => {
    const page = readFileSync(new URL('../src/pages/ChallengeGamePage.tsx', import.meta.url), 'utf8');
    const stop = page.indexOf('if (isAsyncRoom) return;');
    assert.ok(stop > 0 && stop < page.indexOf('if (!hasAllAnswered) return;'));
  });
});
