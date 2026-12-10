/**
 * SYNC answer sending (src/lib/roomUi.ts sendRoomAnswer, used by AppContext sendSyncRoomAnswer):
 * sent with postWithRetry; every 409 (STALE_QUESTION / TIME_UP / OUT_OF_ORDER / BAD_QUESTION) re-syncs
 * quietly without retrying; 503 / no network: retried, then re-sync. The player is never left with
 * an unanswered request and no re-sync.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-ui-answer.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyRoomAnswer, sendRoomAnswer } from '../src/lib/roomUi.ts';
import { postWithRetry } from '../src/lib/postWithRetry.ts';

const ROOM = { id: 'r', status: 'PLAYING', currentQuestionIndex: 3 };
const reply = (status: number, data: any) => ({ ok: status >= 200 && status < 300, status, json: async () => data }) as any;

/** A fake server answering in turn with the given replies (a thrown Error = no network). */
const fakeServer = (replies: (Response | Error)[]) => {
  const calls: any[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body)));
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  };
  return { calls, post: (b: unknown) => postWithRetry('/api/1v1', b, { fetchImpl, sleep: async () => {} }) };
};
const run = async (replies: (Response | Error)[]) => {
  const srv = fakeServer(replies);
  const accepted: any[] = [];
  let resyncs = 0;
  const outcome = await sendRoomAnswer({ action: 'submit-answer', questionIndex: 3 }, {
    post: srv.post, onAccepted: (d) => accepted.push(d), resync: () => { resyncs++; },
  });
  return { outcome, calls: srv.calls.length, accepted, resyncs };
};

describe('classifyRoomAnswer', () => {
  test('200 with the room = accepted; any 4xx = resync; 5xx / no network = retry', () => {
    assert.equal(classifyRoomAnswer({ ok: true, status: 200, data: ROOM }), 'accepted');
    for (const code of ['STALE_QUESTION', 'TIME_UP', 'OUT_OF_ORDER', 'BAD_QUESTION']) {
      assert.equal(classifyRoomAnswer({ ok: false, status: 409, data: { accepted: false, code, room: ROOM } }), 'resync', code);
    }
    assert.equal(classifyRoomAnswer({ ok: false, status: 400, data: { message: 'Missing fields' } }), 'resync');
    assert.equal(classifyRoomAnswer({ ok: false, status: 503, data: { message: 'Room busy, try again' } }), 'retry');
    assert.equal(classifyRoomAnswer({ ok: false, status: 500, data: null }), 'retry');
    assert.equal(classifyRoomAnswer({ ok: false, status: 0, data: null }), 'retry');
    assert.equal(classifyRoomAnswer({ ok: true, status: 200, data: null }), 'retry'); // no room in the answer
  });
});

describe('sendRoomAnswer', () => {
  test('accepted: the room goes to onAccepted, no re-sync, one request', async () => {
    const r = await run([reply(200, ROOM)]);
    assert.deepEqual([r.outcome, r.calls, r.resyncs], ['accepted', 1, 0]);
    assert.deepEqual(r.accepted, [ROOM]);
  });

  for (const [status, code] of [[409, 'STALE_QUESTION'], [409, 'TIME_UP'], [409, 'OUT_OF_ORDER'], [409, 'BAD_QUESTION'], [409, undefined]] as const) {
    test(`${status} ${code ?? '(no code)'}: one re-sync, not sent again, nothing applied`, async () => {
      const r = await run([reply(status, { accepted: false, ...(code ? { code } : {}), room: ROOM })]);
      assert.deepEqual([r.outcome, r.calls, r.resyncs, r.accepted.length], ['resync', 1, 1, 0]);
    });
  }

  test('503 then 200: retried and accepted (no re-sync needed)', async () => {
    const r = await run([reply(503, { message: 'Room busy, try again' }), reply(200, ROOM)]);
    assert.deepEqual([r.outcome, r.calls, r.resyncs, r.accepted.length], ['accepted', 2, 0, 1]);
  });

  test('no network, then 200: accepted', async () => {
    const r = await run([new Error('offline'), reply(200, ROOM)]);
    assert.deepEqual([r.outcome, r.calls, r.resyncs], ['accepted', 2, 0]);
  });

  test('503 every time: 2 rounds of postWithRetry (8 requests), then exactly one re-sync, no error thrown', async () => {
    const r = await run([reply(503, { message: 'Room busy, try again' })]);
    assert.deepEqual([r.outcome, r.calls, r.resyncs, r.accepted.length], ['retry', 8, 1, 0]);
  });

  test('503 in the first round, then 409 TIME_UP: re-sync (the question is over)', async () => {
    const r = await run([reply(503, {}), reply(503, {}), reply(503, {}), reply(503, {}), reply(409, { code: 'TIME_UP' })]);
    assert.deepEqual([r.outcome, r.calls, r.resyncs], ['resync', 5, 1]);
  });
});

describe('app: every SYNC answer goes through sendSyncRoomAnswer', () => {
  const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
  test('helper: the per-player queue + postWithRetry + quiet re-sync', () => {
    assert.match(ctx, /const sendSyncRoomAnswer = \(body: Record<string, any>, onAccepted: \(data: any\) => void\) => \{\s*roomSendQueueRef\.current\(\(\) => sendRoomAnswer\(body, \{\s*post: \(b\) => postWithRetry\('\/api\/1v1', b\),\s*onAccepted,\s*resync: \(\) => roomResyncRef\.current\('stale'\),/);
  });
  test('the 4 SYNC answers (choice, surah, skip, time over) use it; no plain fetch submit-answer is left', () => {
    assert.equal((ctx.match(/sendSyncRoomAnswer\(\{\s*action: 'submit-answer'/g) || []).length, 4);
    assert.doesNotMatch(ctx, /fetch\('\/api\/1v1', \{\s*method: 'POST',\s*headers: \{ 'Content-Type': 'application\/json' \},\s*body: JSON\.stringify\(\{\s*action: 'submit-answer'/);
    // ASYNC answers keep their queue + postWithRetry
    assert.equal((ctx.match(/roomSendQueueRef\.current\(\(\) => postWithRetry\('\/api\/1v1', \{\s*action: 'submit-answer'/g) || []).length >= 2, true);
  });
  test('no error toast on a refused SYNC answer', () => {
    const helper = ctx.slice(ctx.indexOf('const sendSyncRoomAnswer'), ctx.indexOf('const roomResyncInFlightRef'));
    assert.doesNotMatch(helper, /toast\./);
  });
});
