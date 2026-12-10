/**
 * Reload in a group room (src/lib/roomUi.ts roomResumeIndex, used by the reload path of AppContext):
 * an ASYNC player goes back to their own next question, never to question 0; SYNC is unchanged.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ui-reload.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roomResumeIndex } from '../src/lib/roomUi.ts';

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
