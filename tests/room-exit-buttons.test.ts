/**
 * "انسحاب" / "إلغاء الغرفة" (top bar, MainLayout.tsx) are hidden once the room is finished, and
 * shown as before while it waits or plays.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-exit-buttons.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRoomFinished, showRoomExitButtons } from '../src/lib/roomExitButtons.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');

describe('showRoomExitButtons', () => {
  test('finished room (FINISHED / completed): hidden on the results screen', () => {
    for (const status of ['FINISHED', 'completed']) {
      assert.equal(isRoomFinished({ status }), true);
      assert.equal(showRoomExitButtons({ status }, 'group_game'), false, status);
      assert.equal(showRoomExitButtons({ status }, 'group_waiting'), false, status);
    }
  });
  test('playing room: shown as before (also "أنهيت التحدي" while others play)', () => {
    assert.equal(showRoomExitButtons({ status: 'PLAYING' }, 'group_game'), true);
    assert.equal(showRoomExitButtons({ status: 'PLAYING', playersProgress: { 1: { finishTime: 1 } } }, 'group_game'), true);
    assert.equal(showRoomExitButtons({}, 'group_game'), true);
  });
  test('waiting room: not shown (the page has its own cancel / withdraw buttons)', () => {
    assert.equal(showRoomExitButtons({ status: 'WAITING' }, 'group_waiting'), false);
    const page = read('src/pages/GroupWaitingPage.tsx');
    assert.match(page, /onClick=\{handleCancelRoomByHost\}/);
    assert.match(page, /الانسحاب من قاعة الانتظار/);
  });
  test('no room, or another screen: not shown (unchanged)', () => {
    assert.equal(showRoomExitButtons(null, 'group_game'), false);
    assert.equal(showRoomExitButtons({ status: 'PLAYING' }, 'home'), false);
    assert.equal(showRoomExitButtons({ status: 'PLAYING' }, 'challenge'), false);
  });
});

describe('where the buttons are', () => {
  test('MainLayout shows the bar only through showRoomExitButtons', () => {
    const src = read('src/components/layout/MainLayout.tsx');
    assert.match(src, /\{showRoomExitButtons\(app\.room, app\.view\) && \(/);
    assert.doesNotMatch(src, /\{app\.room && \(app\.view === 'group_waiting' \|\| app\.view === 'group_game'\) && \(/);
    // The handlers stay (used before the room ends).
    assert.match(src, /app\.setIsCancelRoomModalOpen\(true\)/);
    assert.match(src, /app\.setIsResignModalOpen\(true\)/);
  });
  test('the results screens draw no leave / cancel button of their own', () => {
    for (const f of ['src/pages/GroupGameResultsPage.tsx', 'src/components/GroupResultsBoard.tsx']) {
      const src = read(f);
      assert.doesNotMatch(src, /إلغاء الغرفة|الانسحاب من/, f);
      assert.doesNotMatch(src, /onCancelRoom\(\)|onWithdraw\(\)|setIsCancelRoomModalOpen\(true\)|setIsResignModalOpen\(true\)/, f);
    }
  });
});
