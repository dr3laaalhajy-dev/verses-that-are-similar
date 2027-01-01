/**
 * "قد تعرفهم" (api/_lib/friendSuggestions.ts): who is suggested, with how many shared friends, and who never is.
 * Offline: a fake database.
 * Run: npm test
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mutualLabel } from '../src/components/chat/NewChat.tsx';

let tables: Record<string, any[]> = {};
let failing = '';
let signedIn: number | null = 1;
const from = (table: string) => {
  const filters: ((r: any) => boolean)[] = [];
  const q: any = {
    select: () => q, limit: () => q,
    eq: (c: string, v: any) => { filters.push((r) => String(r[c]) === String(v)); return q; },
    in: (c: string, v: any[]) => { filters.push((r) => v.map(String).includes(String(r[c]))); return q; },
    not: (c: string) => { filters.push((r) => r[c] != null); return q; },
    then: (ok: any, no: any) => Promise.resolve(table === failing ? { data: null, error: { code: 'x' } } : { data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }).then(ok, no),
  };
  return q;
};
const friends = (a: number, b: number, status = 'ACCEPTED') => ({ user_id: String(a), friend_id: String(b), status });
const player = (id: number, over = {}) => ({ id, name: `p${id}`, username: `u${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, password: 'x', points: 5, ...over });

describe('friend suggestions', () => {
  let handle: any;
  before(async () => {
    mock.module('../api/_lib/supabaseAdmin.js', { namedExports: { supabaseAdmin: { from } } });
    mock.module('../api/_lib/playerSession.js', { namedExports: {
      extractBearerToken: () => (signedIn ? 't' : null), requirePlayer: async () => (signedIn ? { playerId: signedIn } : null),
    } });
    ({ handleFriendSuggestions: handle } = await import('../api/_lib/friendSuggestions.ts'));
  });
  beforeEach(() => {
    failing = ''; signedIn = 1;
    // 1 is a friend of 2 and 3
    tables = { friendships: [friends(1, 2), friends(3, 1)], player_blocks: [], players: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => player(id)) };
  });
  const ask = async (method = 'GET', query: any = {}) => {
    const out: any = {};
    const res: any = { setHeader() {}, status(c: number) { out.status = c; return res; }, json(b: any) { out.body = b; return res; } };
    await handle({ method, query, headers: {} }, res);
    return out;
  };
  const who = async () => (await ask()).body.suggestions.map((s: any) => [s.id, s.mutual]);

  test('friends of friends, the most shared first; one without a shared friend is not there', async () => {
    tables.friendships.push(friends(2, 4), friends(5, 2), friends(5, 3), friends(6, 7), friends(2, 3), friends(4, 2));
    assert.deepEqual(await who(), [[5, 2], [4, 1]]);
    const { body } = await ask();
    assert.deepEqual(Object.keys(body.suggestions[0]).sort(), ['avatarId', 'id', 'mutual', 'name', 'uniquePlayerId', 'username'], 'no names of the shared friends, nothing private');
  });

  test('never: a request waiting or declined, a block either way, a closed or leaving account, an unanswered friendship', async () => {
    for (const id of [4, 5, 6, 7, 8]) tables.friendships.push(friends(2, id));
    tables.friendships.push(friends(1, 4, 'PENDING'), friends(5, 1, 'DECLINED'));
    tables.player_blocks = [{ blocker_id: 1, blocked_id: 6 }, { blocker_id: 7, blocked_id: 1 }];
    assert.deepEqual(await who(), [[8, 1]]);
    tables.players[7].isBlocked = true; assert.deepEqual(await who(), []);
    tables.players[7] = player(8, { scheduledDeleteAt: 'soon' }); assert.deepEqual(await who(), []);
    tables.friendships = [friends(1, 2), friends(2, 8, 'PENDING')]; tables.players[7] = player(8);
    assert.deepEqual(await who(), []);
  });

  test('only for the signed-in player, whoever the address names; and no list when the blocks cannot be read', async () => {
    tables.friendships.push(friends(2, 4));
    assert.deepEqual((await ask('GET', { viewerId: '4' })).body.suggestions.map((s: any) => s.id), [4]);
    failing = 'player_blocks'; assert.deepEqual([(await ask()).status, (await ask()).body.suggestions], [503, undefined]);
    signedIn = null; assert.equal((await ask()).status, 401);
    assert.equal((await ask('POST')).status, 405);
    const route = readFileSync(new URL('../api/friends.ts', import.meta.url), 'utf8');
    assert.ok(route.indexOf('SUGGESTION_ACTIONS.has(action)) return handleFriendSuggestions') < route.indexOf('if (await rejectUnlistedAction('));
  });

  test('how many friends two players share: only the number, for the signed-in player, and nothing over a block', async () => {
    tables.friendships.push(friends(2, 4), friends(4, 3), friends(1, 4), friends(4, 5), friends(1, 6, 'PENDING'), friends(4, 6));
    const count = async (targetId: any) => { const { status, body } = await ask('GET', { action: 'friend-mutual', targetId, viewerId: '5' }); return [status, body.mutual]; };
    const { body } = await ask('GET', { action: 'friend-mutual', targetId: '4' });
    assert.deepEqual(body, { mutual: 2 });
    assert.deepEqual([await count('4'), await count('7')], [[200, 2], [200, 0]]);
    tables.players[1] = player(2, { scheduledDeleteAt: 'soon' }); assert.deepEqual(await count('4'), [200, 1]);
    for (const block of [{ blocker_id: 1, blocked_id: 4 }, { blocker_id: 4, blocked_id: 1 }]) { tables.player_blocks = [block]; assert.deepEqual(await count('4'), [200, 0]); }
    for (const bad of ['1', 'x', '-2', undefined]) assert.equal((await count(bad))[0], 400);
    failing = 'player_blocks'; assert.deepEqual(await count('4'), [503, undefined]);
    failing = ''; signedIn = null; assert.equal((await count('4'))[0], 401);
  });

  test('the words', () => {
    assert.deepEqual([1, 2, 3, 11].map(mutualLabel), ['صديق مشترك', 'صديقان مشتركان', '3 أصدقاء مشتركين', '11 صديقًا مشتركًا']);
  });
});
