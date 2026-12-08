/**
 * "Who am I?" automatic start: once the room has started, the leader's device creates round 1
 * by itself (no second "ابدأ التحدي" button), only once, never a later round, and a failed
 * write shows "إعادة المحاولة". Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/who-am-i-autostart.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HOST_ABSENT_MS,
  UNIQUE_VIOLATION,
  firstRoundStep,
  guardedWrite,
  resolveWhoAmILeader,
  shouldAutoStartFirstRound,
} from '../src/lib/whoAmI.ts';

const GAME = readFileSync(new URL('../src/components/WhoAmIGame.tsx', import.meta.url), 'utf8');
const IDS = ['q1', 'q2', 'q3'];

/** who_am_i_rounds with UNIQUE(room_id, round_no), like the database. */
function fakeRounds(opts: { fail?: boolean } = {}) {
  const rows: { round_no: number; question_id: string }[] = [];
  return {
    rows,
    latest: () => (rows.length ? Math.max(...rows.map((r) => r.round_no)) : null),
    insert: async (row: { round_no: number; question_id: string }) => {
      if (opts.fail) return { error: { code: '08006', message: 'network' } };
      if (rows.some((r) => r.round_no === row.round_no)) return { error: { code: UNIQUE_VIOLATION } };
      rows.push(row);
      return { error: null };
    },
  };
}

/** One device's automatic start (what WhoAmIGame does with goNext(false, true)). */
async function autoStart(db: ReturnType<typeof fakeRounds>, ref: { current: string | null }, latestSeen = db.latest()) {
  const step = firstRoundStep(latestSeen, IDS.length, IDS);
  if (step.kind !== 'next') return true;
  return guardedWrite(ref, `round-${step.roundNo}`, () => db.insert({ round_no: step.roundNo, question_id: step.questionId }), () => {}, [UNIQUE_VIOLATION]);
}

describe('automatic first round', () => {
  test('created once, by the leader, as soon as the game opens with no round', async () => {
    assert.equal(shouldAutoStartFirstRound({ isLeader: true, hasRound: false, finished: false, attempted: false }), true);
    assert.equal(shouldAutoStartFirstRound({ isLeader: true, hasRound: false, finished: false, attempted: true }), false);
    assert.equal(shouldAutoStartFirstRound({ isLeader: false, hasRound: false, finished: false, attempted: false }), false);
    assert.equal(shouldAutoStartFirstRound({ isLeader: true, hasRound: true, finished: false, attempted: false }), false);
    assert.equal(shouldAutoStartFirstRound({ isLeader: true, hasRound: false, finished: true, attempted: false }), false);

    const db = fakeRounds();
    assert.equal(await autoStart(db, { current: null }), true);
    assert.deepEqual(db.rows, [{ round_no: 1, question_id: 'q1' }]);
  });

  test('the page opened twice (two tabs at once) still makes one round 1', async () => {
    const db = fakeRounds();
    // both tabs read "no round" before either wrote
    const [a, b] = await Promise.all([autoStart(db, { current: null }, null), autoStart(db, { current: null }, null)]);
    assert.equal(a, true);
    assert.equal(b, true); // duplicate key = already done, not an error (no retry button)
    assert.equal(db.rows.length, 1);
    // a third open later reads the round and writes nothing
    assert.deepEqual(firstRoundStep(db.latest(), IDS.length, IDS), { kind: 'exists' });
  });

  test('a player who comes back later reads the current round: no new round, no restart', async () => {
    const db = fakeRounds();
    db.rows.push({ round_no: 1, question_id: 'q1' }, { round_no: 2, question_id: 'q2' });
    assert.deepEqual(firstRoundStep(2, IDS.length, IDS), { kind: 'exists' });
    assert.equal(await autoStart(db, { current: null }), true);
    assert.equal(db.rows.length, 2);
    // in the game: firstOnly stops before any list / insert once a round exists
    assert.match(GAME, /if \(firstOnly && latest\) return true; \/\/ a round exists already/);
    assert.ok(GAME.indexOf('if (firstOnly && latest) return true;') < GAME.indexOf('const ids = await ensureQuestionList(fresh.room);'));
    // the automatic start never creates a later round
    assert.match(GAME, /const step = firstOnly \? firstRoundStep\(null, total, ids\) : decideNextStep\(done, total, ids\);/);
  });

  test('a failed write shows "إعادة المحاولة" and the retry can write again', async () => {
    const failing = fakeRounds({ fail: true });
    const ref = { current: null as string | null };
    assert.equal(await autoStart(failing, ref), false);
    assert.equal(ref.current, null); // released: the retry is allowed
    const ok = fakeRounds();
    assert.equal(await autoStart(ok, ref), true);
    assert.equal(ok.rows.length, 1);

    assert.match(GAME, /const ok = await goNext\(false, true\);\s*if \(!ok\) setStartFailed\(true\);/);
    assert.match(GAME, /\{isEffectiveLeader && startFailed \? \(\s*<div className="[^"]*" data-testid="who-am-i-start-failed">/);
    assert.match(GAME, /onClick=\{\(\) => startFirstRound\(\)\}\s*>\s*إعادة المحاولة/);
  });

  test('no permanent "ابدأ التحدي" button any more; the effect runs once per page', () => {
    const code = GAME.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(code, /ابدأ التحدي/);
    assert.match(GAME, /autoStartAttemptedRef\.current = true;\s*startFirstRound\(\);/);
    assert.match(GAME, /attempted: autoStartAttemptedRef\.current/);
  });

  test('a substitute starts only after the host was really away 15 s', () => {
    const now = 1_000_000;
    const online = new Set(['5', '9']);
    const before = resolveWhoAmILeader({ myPlayerId: 5, hostId: 1, onlinePlayerIds: online, hostAbsentSince: now - (HOST_ABSENT_MS - 1000), now });
    assert.equal(shouldAutoStartFirstRound({ isLeader: before.isLeader, hasRound: false, finished: false, attempted: false }), false);
    const after = resolveWhoAmILeader({ myPlayerId: 5, hostId: 1, onlinePlayerIds: online, hostAbsentSince: now - HOST_ABSENT_MS, now });
    assert.equal(shouldAutoStartFirstRound({ isLeader: after.isLeader, hasRound: false, finished: false, attempted: false }), true);
    const other = resolveWhoAmILeader({ myPlayerId: 9, hostId: 1, onlinePlayerIds: online, hostAbsentSince: now - HOST_ABSENT_MS, now });
    assert.equal(other.isLeader, false); // only one substitute (smallest id)
  });
});
