import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleanupPlayerData,
  cleanDeviceToken,
  playerIdentifiers,
  DELETED_PLAYER_NAME,
} from '../api/_lib/accountDeletion.ts';

/**
 * A small in-memory stand-in for the Supabase client: from(table) with
 * select / delete / update, then .eq(column, value) or .filter(column, 'cs', json).
 * Columns listed in `uuidColumns` refuse values that are not uuids (22P02), as a
 * uuid column would; tables in `failing` answer every call with a real error.
 */
function fakeDb(tables: Record<string, any[]>, opts: { uuidColumns?: string[]; failing?: string[]; missingTables?: string[]; missingColumns?: string[] } = {}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const calls: { table: string; op: string; column: string; value: unknown }[] = [];

  const from = (table: string) => {
    let op = 'select';
    let patch: any = null;
    const conds: ((r: any) => boolean)[] = [];
    let lastColumn = '';
    let lastValue: unknown = null;
    let typeError = false;
    let missingColumn = false;

    const builder: any = {
      select() { op = op === 'select' ? 'select' : op; return builder; },
      delete() { op = 'delete'; return builder; },
      update(p: any) { op = 'update'; patch = p; return builder; },
      eq(column: string, value: unknown) {
        lastColumn = column; lastValue = value;
        if (opts.uuidColumns?.includes(`${table}.${column}`) && !uuid.test(String(value))) typeError = true;
        if (opts.missingColumns?.includes(`${table}.${column}`)) missingColumn = true;
        conds.push(r => r[column] === value);
        return builder;
      },
      filter(column: string, operator: string, json: string) {
        assert.equal(operator, 'cs');
        const keys = Object.keys(JSON.parse(json));
        conds.push(r => r[column] && keys.every(k => k in r[column]));
        return builder;
      },
      or() { throw new Error('wide .or() must not be used'); },
      then(resolve: any, reject: any) {
        calls.push({ table, op, column: lastColumn, value: lastValue });
        let result: any;
        if (opts.failing?.includes(table)) result = { data: null, error: { code: '500X', message: 'boom' } };
        else if (opts.missingTables?.includes(table)) result = { data: null, error: { code: 'PGRST205', message: 'table not found' } };
        else if (missingColumn) result = { data: null, error: { code: '42703', message: 'column does not exist' } };
        else if (typeError) result = { data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } };
        else {
          const rows = tables[table] ?? [];
          const hit = rows.filter(r => conds.every(c => c(r)));
          if (op === 'delete') tables[table] = rows.filter(r => !hit.includes(r));
          if (op === 'update') for (const r of hit) Object.assign(r, structuredClone(patch));
          result = { data: op === 'select' ? structuredClone(hit) : null, error: null };
        }
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return builder;
  };
  // A database without the groups (SQL 43): what PostgREST answers for a function that is not there
  const rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'function not found' } });
  return { db: { from, rpc }, tables, calls };
}

const ME = { id: 12, uniquePlayerId: 'MAT-ABC123', username: 'ali', name: 'علي' };
// Another player with exactly the same display name, and a different account.
const OTHER = { id: 34, uniquePlayerId: 'MAT-XYZ789', username: 'ali2', name: 'علي' };

describe('account deletion: identities', () => {
  it('uses id, uniquePlayerId and username with and without @, never the name', () => {
    const ids = playerIdentifiers({ ...ME, username: '@ali' });
    assert.deepEqual(ids.sort(), ['12', '@ali', 'MAT-ABC123', 'ali'].sort());
    assert.ok(!ids.includes(ME.name));
  });
  it('skips empty identities', () => {
    assert.deepEqual(playerIdentifiers({ id: 5, uniquePlayerId: null, username: '' }), ['5']);
  });
});

describe('account deletion: each table keeps the other player with the same name', () => {
  it('friendships: only rows where this player is a side', async () => {
    const f = fakeDb({ friendships: [
      { id: 1, user_id: '12', friend_id: '34' },
      { id: 2, user_id: '56', friend_id: '12' },
      { id: 3, requesterId: 12, addresseeId: 78 },
      { id: 4, user_id: '34', friend_id: '56' },
      { id: 5, user_id: 'علي', friend_id: '56' },
    ] });
    const r = await cleanupPlayerData(f.db, ME);
    assert.deepEqual(r.failedTables, []);
    assert.deepEqual(f.tables.friendships.map(x => x.id), [4, 5]);
  });

  it('notifications: by receiver_id only (user_id is a uuid column), not by name', async () => {
    const f = fakeDb({ notifications: [
      { id: 1, receiver_id: 12 },
      { id: 2, receiver_id: 34, sender_name: 'علي' },
      { id: 3, receiver_id: 34, user_id: null },
    ] });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.notifications.map(x => x.id), [2, 3]);
    assert.ok(!f.calls.some(c => c.table === 'notifications' && c.column !== 'receiver_id'));
  });

  it('device_tokens: user_id is never used (uuid column, not tied to the player)', async () => {
    const f = fakeDb({ device_tokens: [
      { id: 1, user_id: null, token: 'a' },
      { id: 2, user_id: null, token: 'b' },
    ] });
    await cleanupPlayerData(f.db, ME);
    assert.equal(f.tables.device_tokens.length, 2, 'nothing removed without this device token');
    assert.ok(!f.calls.some(c => c.table === 'device_tokens' && c.column === 'user_id'));
  });

  it('user_wird: by unique identities, a wird saved under the name stays', async () => {
    const f = fakeDb({ user_wird: [
      { id: 1, user_id: '12' },
      { id: 2, user_id: 'MAT-ABC123' },
      { id: 3, user_id: 'علي' },
      { id: 4, user_id: 'ali2' },
    ] });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.user_wird.map(x => x.id), [3, 4]);
  });

  it('user_answers, challenge_progress, certificates: only this player', async () => {
    const rows = () => [{ id: 1, user_id: '12' }, { id: 2, user_id: '34' }, { id: 3, user_id: 'علي' }];
    const f = fakeDb({ user_answers: rows(), challenge_progress: rows(), certificates: rows() });
    await cleanupPlayerData(f.db, ME);
    for (const t of ['user_answers', 'challenge_progress', 'certificates']) {
      assert.deepEqual(f.tables[t].map(x => x.id), [2, 3], t);
    }
  });

  it('reactions: by sender_id, a reaction from the other player with the same name stays', async () => {
    const f = fakeDb({ reactions: [
      { id: 1, sender_id: '12', sender_name: 'علي' },
      { id: 2, sender_id: '34', sender_name: 'علي' },
      { id: 3, sender_id: 'علي', sender_name: 'علي' },
    ] });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.reactions.map(x => x.id), [2, 3]);
  });

  it('room_participants: by user_id and player_id, not by name', async () => {
    const f = fakeDb({ room_participants: [
      { id: 1, user_id: '12', name: 'علي' },
      { id: 2, player_id: '12', name: 'علي' },
      { id: 3, user_id: '34', name: 'علي' },
      { id: 4, name: 'علي' },
    ] });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.room_participants.map(x => x.id), [3, 4]);
  });

  it('who_am_i_answers and submissions: anonymized, scores kept, the other player untouched', async () => {
    const f = fakeDb({
      who_am_i_answers: [
        { id: 1, user_id: '12', player_name: 'علي', answer_text: 'أبو بكر', is_correct: true, points: 10 },
        { id: 2, user_id: '34', player_name: 'علي', answer_text: 'عمر', is_correct: false, points: 0 },
      ],
      who_am_i_submissions: [
        { id: 1, user_id: '12', player_name: 'علي' },
        { id: 2, user_id: '34', player_name: 'علي' },
      ],
    });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.who_am_i_answers[0], { id: 1, user_id: '12', player_name: DELETED_PLAYER_NAME, answer_text: '', is_correct: true, points: 10 });
    assert.deepEqual(f.tables.who_am_i_answers[1], { id: 2, user_id: '34', player_name: 'علي', answer_text: 'عمر', is_correct: false, points: 0 });
    assert.equal(f.tables.who_am_i_submissions[0].player_name, DELETED_PLAYER_NAME);
    assert.equal(f.tables.who_am_i_submissions[1].player_name, 'علي');
  });
});

describe('account deletion: this device token', () => {
  it('removes only rows whose token or fcm_token is exactly the sent token', async () => {
    const f = fakeDb({ device_tokens: [
      { id: 1, user_id: null, token: 'tok-mine' },
      { id: 2, user_id: null, fcm_token: 'tok-mine' },
      { id: 3, user_id: null, token: 'tok-other' },
      { id: 4, user_id: null, token: 'tok-mine-2' },
    ] });
    await cleanupPlayerData(f.db, ME, { deviceToken: '  tok-mine ' });
    assert.deepEqual(f.tables.device_tokens.map(x => x.id), [3, 4]);
  });

  it('no token sent: no token or fcm_token delete at all', async () => {
    const f = fakeDb({ device_tokens: [{ id: 1, user_id: '34', token: '' }] });
    await cleanupPlayerData(f.db, ME);
    assert.ok(!f.calls.some(c => c.table === 'device_tokens' && (c.column === 'token' || c.column === 'fcm_token')));
    assert.equal(f.tables.device_tokens.length, 1);
  });

  it('only a non-empty string of sane length counts as a token', () => {
    assert.equal(cleanDeviceToken(' a '), 'a');
    for (const bad of ['', '   ', null, undefined, 12, { a: 1 }, ['a'], 'x'.repeat(4097)]) {
      assert.equal(cleanDeviceToken(bad), null);
    }
  });
});

describe('account deletion: rooms', () => {
  it('keeps the group room and anonymizes only playersProgress[player.id]', async () => {
    const f = fakeDb({ rooms: [{
      id: 'g1', player1Id: 34, player2Id: null,
      playersProgress: {
        '12': { name: 'علي', username: 'ali', score: 40, correctCount: 4 },
        '34': { name: 'علي', username: 'ali2', score: 30 },
        __lastReaction: { type: 'LEAVE', playerId: 12, playerName: 'علي' },
      },
      lastReaction: { type: 'LEAVE', playerId: 12, playerName: 'علي' },
    }] });
    const r = await cleanupPlayerData(f.db, ME);
    assert.deepEqual(r.failedTables, []);
    const room = f.tables.rooms[0];
    assert.ok(room, 'the room is not deleted');
    assert.deepEqual(room.playersProgress['12'], { name: DELETED_PLAYER_NAME, score: 40, correctCount: 4 });
    assert.deepEqual(room.playersProgress['34'], { name: 'علي', username: 'ali2', score: 30 });
    assert.equal(room.playersProgress.__lastReaction.playerName, DELETED_PLAYER_NAME);
    assert.equal(room.lastReaction.playerName, DELETED_PLAYER_NAME);
  });

  it('leaves a room alone when only the name matches', async () => {
    const before = {
      id: 'g2', player1Id: 34,
      playersProgress: { '34': { name: 'علي', score: 30 }, __lastReaction: { playerId: 34, playerName: 'علي' } },
      lastReaction: { playerId: 34, playerName: 'علي' },
    };
    const f = fakeDb({ rooms: [structuredClone(before)] });
    await cleanupPlayerData(f.db, ME);
    assert.deepEqual(f.tables.rooms[0], before);
    assert.ok(!f.calls.some(c => c.table === 'rooms' && c.op === 'update'));
  });

  it('deletes only the WAITING rooms this player created', async () => {
    const f = fakeDb({ rooms: [
      { id: 'w-mine', player1Id: 12, status: 'WAITING', playersProgress: { '12': { name: 'علي' } } },
      { id: 'p-mine', player1Id: 12, status: 'PLAYING', playersProgress: { '12': { name: 'علي', score: 3 } } },
      { id: 'f-mine', player1Id: 12, status: 'FINISHED', playersProgress: { '12': { name: 'علي', score: 9 } } },
      { id: 'w-guest', player1Id: 34, player2Id: 12, status: 'WAITING', playersProgress: { '12': { name: 'علي' } } },
      { id: 'w-other', player1Id: 34, status: 'WAITING', playersProgress: { '34': { name: 'علي' } } },
    ] });
    const r = await cleanupPlayerData(f.db, ME);
    assert.deepEqual(r.failedTables, []);
    assert.deepEqual(f.tables.rooms.map(x => x.id), ['p-mine', 'f-mine', 'w-guest', 'w-other']);
    assert.equal(f.tables.rooms[0].playersProgress['12'].name, DELETED_PLAYER_NAME);
    assert.equal(f.tables.rooms[1].playersProgress['12'].score, 9);
  });

  it('keeps a 1v1 room the player sat in, ids kept, name anonymized', async () => {
    const f = fakeDb({ rooms: [{ id: 'd1', player1Id: 34, player2Id: 12, winnerId: 12, playersProgress: { '12': { name: 'علي', score: 5 } } }] });
    await cleanupPlayerData(f.db, ME);
    const room = f.tables.rooms[0];
    assert.equal(room.player2Id, 12);
    assert.equal(room.playersProgress['12'].name, DELETED_PLAYER_NAME);
  });
});

describe('account deletion: column types and failures', () => {
  it('a uuid column that refuses text ids is not a failure', async () => {
    const f = fakeDb(
      { user_wird: [{ id: 1, user_id: '12' }], notifications: [{ id: 1, receiver_id: 12 }] },
      { uuidColumns: ['user_wird.user_id'] },
    );
    const r = await cleanupPlayerData(f.db, ME);
    assert.deepEqual(r.failedTables, []);
    assert.deepEqual(f.tables.notifications, [], 'receiver_id still works');
  });

  it('room_participants missing (table or its columns) is ignored and the rest still runs', async () => {
    for (const opts of [{ missingTables: ['room_participants'] }, { missingColumns: ['room_participants.user_id', 'room_participants.player_id'] }]) {
      const f = fakeDb({ room_participants: [{ id: 1, user_id: '12' }], reactions: [{ id: 1, sender_id: '12' }] }, opts);
      const r = await cleanupPlayerData(f.db, ME);
      assert.deepEqual(r.failedTables, []);
      assert.deepEqual(f.tables.reactions, []);
    }
  });

  it('a failing table is reported by name, the other tables still run, nothing personal is logged', async () => {
    const f = fakeDb(
      { friendships: [{ id: 1, user_id: '12' }], reactions: [{ id: 1, sender_id: '12' }] },
      { failing: ['friendships'] },
    );
    const logged: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => { logged.push(a.map(String).join(' ')); };
    try {
      const r = await cleanupPlayerData(f.db, ME);
      assert.deepEqual(r.failedTables, ['friendships']);
    } finally {
      console.error = orig;
    }
    assert.deepEqual(f.tables.reactions, []);
    const text = logged.join('\n');
    assert.match(text, /friendships/);
    for (const v of ['12', 'ali', 'MAT-ABC123', 'علي']) assert.ok(!text.includes(v), `log must not contain ${v}`);
  });

  it('every write is one equality on one column', async () => {
    const f = fakeDb({});
    await cleanupPlayerData(f.db, { ...ME, username: '@ali' });
    for (const c of f.calls.filter(c => c.op !== 'select')) {
      assert.ok(c.column, `${c.table} ${c.op} has a column`);
      assert.notEqual(c.value, ME.name, `${c.table}.${c.column} matched by name`);
    }
  });
});

describe('account deletion: delete-account & permanent purge handlers', () => {
  const regSrc = readFileSync(new URL('../api/player-register.ts', import.meta.url), 'utf8');
  const start = regSrc.indexOf("action === 'delete-account'");
  const block = regSrc.slice(start, regSrc.indexOf('REGISTER MODE', start));
  const schedSrc = readFileSync(new URL('../api/_lib/scheduledDeletion.ts', import.meta.url), 'utf8');

  it('schedules 3-day deletion on delete-account with deviceToken and revokes sessions first', () => {
    const revokeIdx = block.indexOf("revokeAllPlayerSessions(Number(player.id), 'account_deleted')");
    const schedIdx = block.indexOf('schedulePlayerDeletion(supabaseAdmin, Number(player.id), { deviceToken })');
    assert.ok(revokeIdx > 0 && schedIdx > revokeIdx);
    assert.doesNotMatch(block, /from\('rooms'\)/);
    assert.doesNotMatch(block, /\.or\(/);
  });

  it('permanentlyDeletePlayer cleans up before deleting the player row and preserves rooms', () => {
    const fnStart = schedSrc.indexOf('export async function permanentlyDeletePlayer');
    const fnBlock = schedSrc.slice(fnStart, schedSrc.indexOf('export async function getPendingDeletionPlayerIds'));
    const cleanup = fnBlock.indexOf('cleanupPlayerData(db, player, options)');
    const del = fnBlock.indexOf(".from('players')");
    assert.ok(cleanup > 0 && del > cleanup);
    assert.doesNotMatch(fnBlock, /from\('rooms'\)/);
    assert.doesNotMatch(fnBlock, /\.or\(/);
  });
});

describe('account deletion: the app sends and clears this device token', () => {
  for (const file of ['../src/contexts/AppContext.tsx', '../src/components/Settings/SettingsView.tsx']) {
    it(file.split('/').pop()!, () => {
      const src = readFileSync(new URL(file, import.meta.url), 'utf8');
      const start = src.indexOf("action: 'delete-account'");
      const block = src.slice(start - 400, start + 2200);
      assert.match(block, /const deviceToken = localStorage\.getItem\('fcm_device_token'\)/);
      assert.match(block, /\.\.\.\(deviceToken \? \{ deviceToken \} : \{\}\)/);
      const sent = block.indexOf('deviceToken } : {}');
      const cleared = block.indexOf("localStorage.removeItem('fcm_device_token')");
      const failCheck = block.indexOf('!res.ok');
      assert.ok(cleared > failCheck && failCheck > sent, 'cleared only after a successful delete');
    });
  }
});
