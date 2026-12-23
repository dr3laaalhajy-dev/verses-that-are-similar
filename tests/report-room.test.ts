/**
 * The room kept with a report (api/_lib/reportRoom.ts, SQL 25), from the results screen to the database.
 * Fully offline (in-memory fake DB). Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/report-room.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportQuestion } from '../src/lib/questionReports.ts';
import { reportPlayer } from '../src/lib/playerBlocks.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ROOM = '11111111-1111-4111-8111-111111111111';
let saved: any[] = [];
let insertError: (row: any) => any = () => null;
let roomError: any = null;
let lib: typeof import('../api/_lib/reportRoom.ts');

before(async () => {
  const db = {
    from: () => ({
      select() { return this; },
      eq(_c: string, id: string) { return { maybeSingle: async () => (roomError ? { data: null, error: roomError } : { data: id === ROOM ? { id, playersProgress: { 11: {}, 12: {}, __v: 'x' } } : null, error: null }) }; },
      async insert(row: any) { const error = insertError(row); if (!error) saved.push(row); return { error }; },
    }),
  };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  lib = await import('../api/_lib/reportRoom.ts');
});
beforeEach(() => { saved = []; insertError = () => null; roomError = null; });

describe('which room is kept', () => {
  test('only one the sender (and the reported player) was in', async () => {
    assert.equal(await lib.reportRoomId(ROOM, 11), ROOM);
    assert.equal(await lib.reportRoomId(ROOM.toUpperCase(), 11, 12), ROOM);
    assert.equal(await lib.reportRoomId(ROOM, 99), null);
    assert.equal(await lib.reportRoomId(ROOM, 11, 99), null);
    for (const bad of [undefined, null, '', 'x', 5, {}, '22222222-2222-4222-8222-222222222222']) assert.equal(await lib.reportRoomId(bad, 11), null);
  });
  test('the rooms cannot be read: no room, and no error', async () => {
    roomError = { code: '57014' };
    assert.equal(await lib.reportRoomId(ROOM, 11), null);
  });
});

describe('a report is never lost for its room', () => {
  test('saved with the room; without one the column is not even named', async () => {
    await lib.insertReport('player_reports', { reason: 'other' }, ROOM);
    await lib.insertReport('player_reports', { reason: 'other' }, null);
    assert.deepEqual(saved, [{ reason: 'other', room_id: ROOM }, { reason: 'other' }]);
  });
  test('before SQL 25: saved as before', async () => {
    insertError = (row) => ('room_id' in row ? { code: 'PGRST204' } : null);
    assert.deepEqual(await lib.insertReport('question_reports', { reason: 'unclear' }, ROOM), { error: null });
    assert.deepEqual(saved, [{ reason: 'unclear' }]);
  });
  test('any other error is returned, and nothing is saved twice', async () => {
    insertError = () => ({ code: '23514' });
    assert.equal((await lib.insertReport('question_reports', { reason: 'unclear' }, ROOM)).error.code, '23514');
    assert.deepEqual(saved, []);
  });
});

describe('the app', () => {
  const bodies: any[] = [];
  const fake = (async (_u: any, o: any) => { bodies.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }); }) as typeof fetch;
  test('sends the room when there is one', async () => {
    const q = { source: 'challenges' as const, questionId: '7' };
    await reportQuestion(q, 'unclear', '', fake, ROOM);
    await reportPlayer(12, 'cheating', '', fake, ROOM);
    await reportQuestion(q, 'unclear', '', fake);
    await reportPlayer(12, 'cheating', '', fake);
    assert.deepEqual(bodies.map((b) => b.roomId), [ROOM, ROOM, undefined, undefined]);
  });
  test('both results screens of a room give it, down to the two forms', () => {
    assert.match(read('src/pages/GroupGameResultsPage.tsx'), /<QuestionReportButton[^>]*?roomId=\{room\?\.id\}/s);
    assert.match(read('src/components/WhoAmIGame.tsx'), /<QuestionReportButton .*roomId=\{roomId\} \/>/);
    const sheet = read('src/components/challenge/QuestionReport.tsx');
    for (const part of ['ReportSteps', 'ReportPlayerForm', 'QuestionReportForm']) assert.match(sheet, new RegExp(`<${part} .*roomId=\\{roomId\\}`));
    assert.match(sheet, /reportQuestion\(question, reason, note, fetch, roomId\)/);
    assert.match(read('src/components/profile/PlayerSafetySheets.tsx'), /reportPlayer\(target\.id, reason, note, fetch, roomId\)/);
  });
  test('both server handlers use it', () => {
    assert.match(read('api/_lib/playerSafety.ts'), /reportRoomId\(body\?\.roomId, me, target\);[\s\S]*insertReport\('player_reports'/);
    assert.match(read('api/_lib/questionReports.ts'), /reportRoomId\(req\.body\?\.roomId, me\);[\s\S]*insertReport\('question_reports'/);
  });
});
