/**
 * The challenge card (api/_lib/roomCards.ts, SQL 49), with the real join and kick of api/1v1.ts. Offline: helpers/groups-db.ts.
 * GROUPS_TEST_DB runs the same tests on a Postgres that holds the SQL files (see that helper).
 *   node --import tsx --experimental-test-module-mocks --test tests/room-cards.test.ts
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'ef'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const openDb: () => Promise<GroupsDb> = process.env.GROUPS_TEST_DB
  ? (await import(process.env.GROUPS_TEST_DB)).openGroupsDb : async () => new FakeGroupsDb();

let db: GroupsDb;
let sent: any[] = [];
/** Runs once, just before the room is written: another writer in the middle of a press. */
let meanwhile: (() => Promise<void>) | null = null;
const proxyDb: any = {
  from: (t: string) => {
    const q = db.client.from(t);
    if (t !== 'rooms') return q;
    const update = q.update.bind(q);
    q.update = (row: any) => {
      const w = update(row);
      const then = w.then.bind(w);
      w.then = (a: any, b: any) => { const f = meanwhile; meanwhile = null; return (f ? f() : Promise.resolve()).then(() => then((x: any) => x)).then(a, b); };
      return w;
    };
    return q;
  },
  rpc: (n: string, a: any) => db.client.rpc(n, a),
  channel: () => ({ send: async () => 'ok' }), removeChannel: async () => ({}),
};
let friends: any; let rooms: any;
let duel: typeof import('../api/1v1.ts');
let P: typeof import('../api/_lib/roomProgress.ts');
let R: typeof import('../api/_lib/roomCards.ts');
let S: typeof import('../api/_lib/playerSession.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { sent.push(p); }, resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  P = await import('../api/_lib/roomProgress.ts');
  R = await import('../api/_lib/roomCards.ts');
  duel = await import('../api/1v1.ts');
  rooms = duel.default;
  friends = (await import('../api/friends.ts')).default;
});

const NAMES: Record<number, string> = { 1: 'خالد', 2: 'سعد', 3: 'عمر', 4: 'علي', 5: 'زيد', 6: 'أنس' };
let group = 0; let room = '';
/** 1 is the host, a friend of 2 and 3, and leads a group with 2, 3, 4 and 5. 6 is a stranger. The room is private. */
beforeEach(async () => {
  db = await openDb();
  S.__clearSessionCacheForTests();
  meanwhile = null;
  for (const [id, name] of Object.entries(NAMES)) await db.put('players', { id: Number(id), name, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, createdAt: ago(9 * 1440 * MIN) });
  for (const id of [1, 2, 3, 4, 5, 6]) token[id] = (await S.issuePlayerSession(id)).token;
  for (const id of [2, 3]) await db.put('friendships', { user_id: '1', friend_id: String(id), status: 'ACCEPTED' });
  if (!process.env.GROUPS_TEST_DB) for (const id of [12, 14, 15]) await db.put('system_settings', { id, version_control: {} });
  await switches(true, true);
  await db.put('groups', { name: 'حلقة الفجر', icon: 1, color: 1, created_by: 1, client_id: randomUUID() });
  group = Number((await db.all('groups'))[0].id);
  for (const id of [1, 2, 3, 4, 5]) await db.put('group_members', { group_id: group, player_id: id, role: id === 1 ? 'leader' : 'member' });
  room = await makeRoom();
  sent = [];
});
const switches = async (chat: any, groups: any) => {
  await db.set('system_settings', { id: 12 }, { version_control: { chatVisible: chat } });
  await db.set('system_settings', { id: 14 }, { version_control: { groupsVisible: groups } });
};
async function makeRoom(more: Row = {}): Promise<string> {
  const id = randomUUID();
  await db.put('rooms', {
    id, code: id.slice(0, 6), name: 'غرفة خالد', isPrivate: true, password: 'pw-secret', player1Id: 1, status: 'WAITING', challengeIds: [] as any, questionCount: 7, gameMode: 'SURAH', timePerQuestion: 20,
    playersProgress: { 1: { progress: 0, name: 'خالد' } }, createdAt: ago(MIN), ...more,
  });
  return id;
}

async function run(handler: any, method: string, query: Row, body: any, as: number | null) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try { await handler({ method, headers: as ? { authorization: `Bearer ${token[as]}` } : {}, query, body }, res); } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, log: lines.join('\n') };
}
const api = (as: number | null, action: string, input: Row = {}) => run(friends, 'POST', { action }, { action, ...input }, as);
const get = (as: number | null, action: string, input: Row = {}) => run(friends, 'GET', { action, ...input }, undefined, as);
const game = (as: number, action: string, input: Row = {}) => run(rooms, 'POST', {}, { action, ...input }, as);
const code = async (r: Promise<any>) => { const { status, body, log } = await r; return status === 200 ? 'ok' : body?.code ?? `${status} ${log}`; };

const send = (to: Row = { groupId: group }, more: Row = {}, as = 1) => api(as, 'card-send', { roomId: room, clientId: randomUUID(), ...to, ...more });
const card = async (to?: Row, more?: Row): Promise<string> => { const r = await send(to, more); assert.equal(r.status, 200, JSON.stringify(r)); return r.body.message.card; };
const press = (as: number | null, cardId: any) => api(as, 'card-press', { cardId });
/** What the app does after a press. */
const enter = (as: number, roomId = room, more: Row = {}) => game(as, 'join', { roomId, player2Id: String(as), viaInvite: true, ...more });
const kick = (id: number) => game(1, 'kick-player', { roomId: room, hostId: 1, targetPlayerId: id });
const theRoom = async (id = room) => (await db.all('rooms')).find((r) => r.id === id)!;
const progress = async () => (await theRoom()).playersProgress;
const inside = async () => Object.keys(await progress()).filter((k) => /^\d+$/.test(k)).map(Number);
const seat = (id: number, patch: Row) => db.set('group_members', { group_id: group, player_id: id }, patch);

describe('sending', () => {
  test('to a group and to a friend: a message that holds the number of the card, and nothing of the room', async () => {
    for (const to of [{ groupId: group }, { friendId: 2 }]) {
      const r = await send(to);
      assert.equal(r.status, 200, r.log);
      assert.deepEqual([r.body.message.body, r.body.message.mine, r.body.duplicate], ['دعوة إلى تحدٍّ جماعي', true, false]);
      const row = (await db.all('room_cards')).find((c) => c.id === r.body.message.card)!;
      assert.deepEqual([row.room_id, row.host_id, row.recipient_id, row.group_id === null ? null : Number(row.group_id)], [room, 1, 'friendId' in to ? 2 : null, 'groupId' in to ? group : null]);
      const life = Date.parse(r.body.expiresAt) - Date.now();
      assert.ok(life > 8 * MIN && life <= 9 * MIN, 'ends with the room, ten minutes after it was made');
      for (const secret of ['pw-secret', (await theRoom()).code, room]) assert.ok(!JSON.stringify([r.body, sent]).includes(secret), secret);
    }
    const page = (await get(4, 'group-messages', { groupId: String(group) })).body.messages;
    assert.deepEqual([page[0].card, page[0].body], [(await db.all('room_cards')).find((c) => c.group_id !== null)!.id, 'دعوة إلى تحدٍّ جماعي']);
    const { conversationId } = (await db.all('chat_members')).map((m) => ({ conversationId: m.conversation_id }))[0];
    assert.match((await db.all('chat_messages'))[0].body, /^v1:/);
    assert.ok(conversationId);
    // Nobody is invited by the sending
    assert.equal((await progress()).__invited, undefined);
    assert.equal((await db.all('room_card_invites')).length, 0);
  });

  test('only the host of now, to a friend or their own group, while the room waits', async () => {
    assert.equal(await code(send({ friendId: 4 })), 'CHAT_NOT_ALLOWED');
    assert.equal(await code(send({ friendId: 1 })), 'CARD_BAD_REQUEST');
    assert.equal(await code(send({ groupId: 999 })), 'GROUP_NOT_FOUND');
    assert.equal(await code(send({ groupId: group }, {}, 2)), 'CARD_NOT_HOST');
    assert.equal(await code(send({ groupId: group }, {}, 6)), 'GROUP_NOT_FOUND');
    for (const bad of [{ roomId: 'x' }, { clientId: 'x' }, { friendId: 2 }, { groupId: undefined }, { groupId: 'x' }]) assert.equal(await code(send({ groupId: group }, bad)), 'CARD_BAD_REQUEST', JSON.stringify(bad));
    assert.equal(await code(send(undefined, { roomId: randomUUID() })), 'CARD_ROOM_ENDED');
    await db.set('rooms', { id: room }, { status: 'PLAYING' });
    assert.equal(await code(send()), 'CARD_ROOM_ENDED');
    await db.set('rooms', { id: room }, { status: 'WAITING', createdAt: ago(10 * MIN) });
    assert.equal(await code(send()), 'CARD_ROOM_ENDED');
    await db.set('groups', { id: group }, { suspended_at: ago(0) });
    assert.equal(await code(send()), 'GROUP_SUSPENDED');
    assert.deepEqual([(await db.all('room_cards')).length, (await db.all('group_messages')).length], [0, 0]);
  });

  test('three in ten minutes, friends and groups together; the same request once; a message that was refused does not count', async () => {
    await seat(1, { write_muted_until: ago(-60 * MIN) });
    for (let i = 0; i < 4; i++) assert.equal(await code(send()), 'GROUP_MUTED');
    assert.equal((await db.all('room_cards')).length, 0);
    await seat(1, { write_muted_until: null });
    const clientId = randomUUID();
    const first = await send(undefined, { clientId });
    const again = await send(undefined, { clientId });
    assert.deepEqual([again.body.duplicate, again.body.message.card], [true, first.body.message.card]);
    assert.equal(await code(send({ friendId: 2 }, { clientId })), 'CARD_BAD_REQUEST', 'the same number for another');
    assert.deepEqual([await code(send({ friendId: 2 })), await code(send()), await code(send()), await code(send({ friendId: 3 }))], ['ok', 'ok', 'CARD_RATE_LIMIT', 'CARD_RATE_LIMIT']);
    assert.equal((await db.all('group_messages')).length, 2);
    await db.set('room_cards', { host_id: 1 }, { created_at: ago(10 * MIN + 1000), expires_at: ago(1000) });
    assert.equal(await code(send()), 'ok');
  });

  test('two together never pass the limit', async () => {
    await card(); await card();
    assert.deepEqual((await Promise.all([1, 2, 3].map(() => code(send())))).sort(), ['CARD_RATE_LIMIT', 'CARD_RATE_LIMIT', 'ok']);
  });

  test('hidden with the chat, the groups, or the challenge itself; without a session; before SQL 49', async () => {
    const [ofGroup, ofFriend] = [await card(), await card({ friendId: 2 })];
    const all = async (as: number | null, id: string, to: Row) => [await code(send(to, {}, as as number)), await code(press(as === null ? null : 2, id))];
    assert.deepEqual(await all(null, ofGroup, { groupId: group }), ['CHAT_AUTH_REQUIRED', 'CHAT_AUTH_REQUIRED']);
    await switches(true, false);
    assert.deepEqual(await all(1, ofGroup, { groupId: group }), ['GROUPS_HIDDEN', 'GROUPS_HIDDEN']);
    assert.deepEqual(await all(1, ofFriend, { friendId: 2 }), ['ok', 'ok']);
    assert.deepEqual((await get(2, 'card-state', { ids: `${ofGroup},${ofFriend}` })).body.cards.map((c: any) => c.state), ['no_card', 'ok']);
    await switches(false, true);
    assert.deepEqual(await all(1, ofFriend, { friendId: 2 }), ['CHAT_HIDDEN', 'CHAT_HIDDEN']);
    await switches(true, true);
    await db.put('system_settings', { id: 8, version_control: { hideGroupChallenge: true } });
    assert.deepEqual(await all(1, ofGroup, { groupId: group }), ['CARD_HIDDEN', 'CARD_HIDDEN']);
    await db.set('system_settings', { id: 8 }, { version_control: { hideGroupChallenge: false } });
    assert.equal((await run(friends, 'GET', { action: 'card-press' }, undefined, 1)).status, 405);
    await db.without49();
    assert.deepEqual(await all(1, ofGroup, { groupId: group }), ['CARD_HIDDEN', 'CARD_HIDDEN']);
    assert.equal(await code(api(1, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' })), 'ok', 'the messages go on');
  });
});

describe('pressing and entering', () => {
  test('join refuses before the press and accepts after it, a friend or not; the answer has no code or password', async () => {
    const id = await card();
    for (const who of [2, 4]) {
      assert.equal((await enter(who)).status, 403);
      const r = await press(who, id);
      assert.deepEqual([r.status, Object.keys(r.body).sort(), r.body.roomId], [200, ['expiresAt', 'roomId', 'success'], room]);
      assert.equal((await enter(who)).status, 200);
    }
    assert.deepEqual(await inside(), [1, 2, 4]);
    assert.deepEqual((await db.all('room_card_invites')).map((i) => i.player_id).sort(), [2, 4]);
    // Again, and by the host: nothing is written
    const before = JSON.stringify(await progress());
    assert.deepEqual([await code(press(2, id)), await code(press(1, id))], ['ok', 'ok']);
    assert.equal(JSON.stringify(await progress()), before);
  });

  test('the invitation of a press lives a minute; a longer one of the host is not shortened', async () => {
    const id = await card();
    await press(4, id);
    const { __invited, ...rest } = await progress();
    const left = __invited[4] + duel.INVITE_TTL_MS - Date.now();
    assert.ok(left > 50_000 && left <= R.PRESS_LIFE_MS, String(left));
    await db.set('rooms', { id: room }, { playersProgress: { ...rest, __invited: { 4: Date.now() - duel.INVITE_TTL_MS } } });
    assert.equal((await enter(4)).status, 403, 'over');
    const host = Date.now() - 1000;
    await db.set('rooms', { id: room }, { playersProgress: { ...rest, __invited: { 4: host, 5: host } } });
    await press(4, id);
    assert.deepEqual((await progress()).__invited, { 4: host, 5: host });
  });

  test('not for others: a stranger, who left or was put out of the group, a block, another friend', async () => {
    const [ofGroup, ofFriend] = [await card(), await card({ friendId: 2 })];
    await seat(5, { status: 'removed', ended_at: ago(0), until_seq: 99 });
    assert.deepEqual([await code(press(6, ofGroup)), await code(press(5, ofGroup)), await code(press(3, ofFriend)), await code(press(2, randomUUID())), await code(press(2, 'x'))],
      ['CARD_NOT_FOUND', 'CARD_NOT_FOUND', 'CARD_NOT_FOUND', 'CARD_NOT_FOUND', 'CARD_BAD_REQUEST']);
    for (const pair of [{ blocker_id: 1, blocked_id: 4 }, { blocker_id: 3, blocked_id: 1 }]) await db.put('player_blocks', pair);
    assert.deepEqual([await code(press(4, ofGroup)), await code(press(3, ofGroup))], ['CARD_NOT_FOUND', 'CARD_NOT_FOUND']);
    await db.set('chat_members', { player_id: 2 }, { chat_blocked: true });
    assert.equal(await code(press(2, ofFriend)), 'CARD_NOT_FOUND');
    assert.equal((await progress()).__invited, undefined);
    await db.set('groups', { id: group }, { suspended_at: ago(0) });
    assert.equal(await code(press(2, ofGroup)), 'GROUP_SUSPENDED');
  });

  test('ended: the start, another host, its ten minutes, or the host left the group', async () => {
    const id = await card();
    const now = () => code(press(4, id));
    for (const [change, back] of [[{ status: 'PLAYING' }, { status: 'WAITING' }], [{ player1Id: 2 }, { player1Id: 1 }]]) {
      await db.set('rooms', { id: room }, change);
      assert.equal(await now(), 'CARD_ENDED', JSON.stringify(change));
      await db.set('rooms', { id: room }, back);
    }
    assert.equal(await now(), 'ok');
    await seat(1, { role: 'member', status: 'left', ended_at: ago(0), until_seq: 99 });
    assert.equal(await now(), 'CARD_ENDED');
    await seat(1, { role: 'leader', status: 'active', ended_at: null, until_seq: null });
    await db.set('room_cards', { id }, { created_at: ago(11 * MIN), expires_at: ago(MIN) });
    assert.equal(await now(), 'CARD_ENDED');
  });

  test('kicked: the list as kick-player really writes it stops the press, and only for that player', async () => {
    const id = await card();
    await press(4, id); await enter(4);
    assert.equal((await kick(4)).status, 200);
    // Texts: the number, the name, the username and the public number
    assert.deepEqual((await progress()).__kicked, ['4', 'علي', 'p4', 'MT-0004']);
    assert.equal(await code(press(4, id)), 'CARD_KICKED');
    assert.equal((await enter(4)).status, 403);
    assert.equal(await code(press(5, id)), 'ok');
    // A number that only starts the same, or is no text, is another player
    const { __kicked, ...rest } = await progress();
    await db.set('rooms', { id: room }, { playersProgress: { ...rest, __kicked: ['45', '14', 'MT-0005'] } });
    assert.deepEqual([await code(press(4, id)), await code(press(5, id))], ['ok', 'ok']);
  });

  test('a kick, a start or another press in the middle of a press is seen, and never erased', async () => {
    const id = await card();
    meanwhile = async () => { await kick(4); };
    assert.equal(await code(press(4, id)), 'CARD_KICKED');
    assert.equal((await progress()).__invited?.[4], undefined);
    meanwhile = async () => { const p = await progress(); await db.set('rooms', { id: room }, { status: 'PLAYING', playersProgress: { ...p, __v: randomUUID() } }); };
    assert.equal(await code(press(5, id)), 'CARD_ENDED');
    await db.set('rooms', { id: room }, { status: 'WAITING' });
    meanwhile = async () => { await press(3, id); };
    assert.equal(await code(press(5, id)), 'ok');
    assert.deepEqual(Object.keys((await progress()).__invited).sort(), ['3', '5']);
  });

  test('all press together: every one of them is invited, enters, and is there once', async () => {
    const id = await card();
    assert.deepEqual(await Promise.all([2, 3, 4, 5, 5].map((who) => code(press(who, id)))), ['ok', 'ok', 'ok', 'ok', 'ok']);
    assert.deepEqual(Object.keys((await progress()).__invited).sort(), ['2', '3', '4', '5']);
    assert.deepEqual((await Promise.all([2, 3, 4, 5, 5].map((who) => enter(who)))).map((r) => r.status), [200, 200, 200, 200, 200]);
    assert.deepEqual(await inside(), [1, 2, 3, 4, 5]);
    assert.equal((await db.all('room_card_invites')).length, 4);
  });

  test('an open room asks for no invitation', async () => {
    await db.set('rooms', { id: room }, { isPrivate: false, password: null });
    const id = await card();
    assert.equal(await code(press(4, id)), 'ok');
    assert.equal((await progress()).__invited, undefined);
    assert.equal((await enter(4)).status, 200);
  });
});

describe('the state of a card', () => {
  test('what it shows, only while it works for this player; never the code, the password or who is in', async () => {
    const id = await card();
    const other = randomUUID();
    const state = async (as: number, ids = id) => (await get(as, 'card-state', { ids })).body.cards;
    const [shown, missing] = await state(4, `${id},${other}`);
    assert.deepEqual({ ...shown, expiresAt: 0 }, { cardId: id, state: 'ok', expiresAt: 0, roomName: 'غرفة خالد', gameMode: 'SURAH', questionCount: 7, timePerQuestion: 20, players: 1, inside: false });
    assert.deepEqual(missing, { cardId: other, state: 'no_card' });
    await press(4, id); await enter(4);
    assert.deepEqual((await state(4)).map((c: any) => [c.players, c.inside]), [[2, true]]);
    assert.deepEqual(await state(6), [{ cardId: id, state: 'no_card' }]);
    await kick(4);
    assert.deepEqual(await state(4), [{ cardId: id, state: 'kicked' }]);
    await db.set('rooms', { id: room }, { status: 'PLAYING' });
    assert.deepEqual(await state(5), [{ cardId: id, state: 'ended' }]);
    for (const bad of ['', 'x', `${id},x`, Array.from({ length: 11 }, () => randomUUID()).join()]) assert.equal((await get(4, 'card-state', { ids: bad })).status, 400, bad);
    assert.equal((await db.all('room_card_invites')).length, 1, 'looking records nothing');
  });
});

describe('forwarding', () => {
  test('a card is refused from a group and from a chat, to anyone; a text or a verse still goes', async () => {
    const g = (await send()).body.message.seq;
    const f = await send({ friendId: 2 });
    const to = () => ({ to: [{ friendId: 3, clientId: randomUUID() }, { groupId: group, clientId: randomUUID() }] });
    const before = [(await db.all('group_messages')).length, (await db.all('chat_messages')).length];
    for (const who of [1, 4]) assert.equal(await code(api(who, 'group-forward', { groupId: group, seq: g, ...to() })), 'CARD_NOT_FORWARDED');
    for (const who of [1, 2]) assert.equal(await code(api(who, 'chat-forward', { conversationId: f.body.conversationId, seq: f.body.message.seq, ...to() })), 'CARD_NOT_FORWARDED');
    assert.deepEqual([(await db.all('group_messages')).length, (await db.all('chat_messages')).length], before);
    const text = (await api(1, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' })).body.message.seq;
    assert.equal(await code(api(1, 'group-forward', { groupId: group, seq: text, ...to() })), 'ok');
  });

  test('a player cannot write a card by hand, nor send one with a message', async () => {
    const id = await card();
    const r = await api(4, 'group-send', { groupId: group, clientId: randomUUID(), body: `\u0001m1;c=${id}\u0001`, card: id });
    assert.deepEqual([r.body.message.card, r.body.message.body], [undefined, `m1;c=${id}`]);
    const { packContent, readContent } = await import('../api/_lib/chatContent.ts');
    assert.deepEqual(readContent(packContent({ text: 'x', card: id, forwarded: true })), { text: 'دعوة إلى تحدٍّ جماعي', card: id });
    for (const bad of [`\u0001m1;f;c=${id}\u0001`, `\u0001m1;c=${id}\u0001نص`, '\u0001m1;c=12\u0001']) assert.equal(readContent(bad), null);
  });
});

describe('the notification', () => {
  const pushes = () => sent.filter((p) => p.title);
  const told = () => pushes().flatMap((p) => p.receiverIds ?? [p.receiverId]).map(Number).sort();
  const bell = async () => (await db.all('notifications')).map((n) => Number(n.receiver_id)).sort();

  test('a friend: who calls, in place of "a new message"; not when muted, open, in the room, or put out of it', async () => {
    await send({ friendId: 2 });
    assert.equal(pushes().length, 1);
    assert.deepEqual([pushes()[0].body, pushes()[0].receiverId, pushes()[0].preferenceCategory, pushes()[0].targetUrl], ['صديقك خالد يدعوك إلى التحدي', '2', 'friends', '/friends?chat=1']);
    assert.deepEqual(await bell(), []);
    const again = async () => { sent = []; await db.set('room_cards', { host_id: 1 }, { created_at: ago(11 * MIN), expires_at: ago(MIN) }); await card({ friendId: 2 }); return told(); };
    for (const [on, off] of [[{ muted_until: ago(-MIN) }, { muted_until: null }], [{ open_until: ago(-MIN) }, { open_until: null }], [{ chat_blocked: true }, { chat_blocked: false }]]) {
      await db.set('chat_members', { player_id: 2 }, on);
      assert.deepEqual(await again(), [], JSON.stringify(on));
      await db.set('chat_members', { player_id: 2 }, off);
    }
    assert.deepEqual(await again(), [2]);
    await db.set('rooms', { id: room }, { playersProgress: { 1: {}, 2: { name: 'سعد' } } });
    assert.deepEqual(await again(), []);
    await db.set('rooms', { id: room }, { playersProgress: { 1: {}, __kicked: ['2', 'سعد'] } });
    assert.deepEqual(await again(), []);
  });

  test('a group: who calls and the group, to every member outside the room, also right after a message', async () => {
    await api(3, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' });
    await db.set('rooms', { id: room }, { playersProgress: { 1: {}, 2: { name: 'سعد' } } });
    sent = [];
    await card();
    assert.deepEqual(told(), [3, 4, 5]);
    assert.deepEqual([pushes().length, pushes()[0].body, pushes()[0].targetUrl], [1, 'خالد يدعو إلى تحدٍّ في مجموعة حلقة الفجر', `/group?open=${group}`]);
    const lines = (await db.all('notifications')).filter((n) => n.title === 'تحدٍّ في مجموعة');
    assert.deepEqual(lines.map((n) => Number(n.receiver_id)).sort(), [3, 4, 5]);
    // The second of the same host takes the place of the first
    await card();
    assert.equal((await db.all('notifications')).filter((n) => n.title === 'تحدٍّ في مجموعة').length, 3);
  });

  test('not to who muted or hid the group, has it open, turned it off, or is apart from the host by a block', async () => {
    const only = async (expected: number[], why: string) => {
      sent = [];
      await db.set('room_cards', { host_id: 1 }, { created_at: ago(11 * MIN), expires_at: ago(MIN) });
      await card();
      assert.deepEqual(told(), expected, why);
    };
    for (const [on, off] of [[{ muted_until: ago(-MIN) }, { muted_until: null }], [{ hidden: true }, { hidden: false }], [{ open_until: ago(-MIN) }, { open_until: null }]]) {
      await seat(2, on); await only([3, 4, 5], JSON.stringify(on)); await seat(2, off);
    }
    await db.put('group_player_settings', { player_id: 3, who_can_add: 'ask', notify: false });
    await only([2, 4, 5], 'turned off');
    await db.put('player_blocks', { blocker_id: 4, blocked_id: 1 }); await db.put('player_blocks', { blocker_id: 1, blocked_id: 5 });
    await only([2], 'blocks, both ways');
    await db.set('room_cards', { host_id: 1 }, { created_at: ago(11 * MIN), expires_at: ago(MIN) });
    await card({ friendId: 2 });
    await db.set('chat_members', { player_id: 2 }, { chat_blocked: true });
    await only([], 'blocked in the chat');
  });

  test('in the bell it ends after two days like the other calls, and opens its group', async () => {
    const { groupCardText, groupRouteOf } = await import('../api/_lib/groupNotificationText.ts');
    const { REMINDER_LIFE_MS, REMINDER_TITLE_FILTER, expiresAt } = await import('../api/_lib/dailyReminders.ts');
    const text = groupCardText('خالد', 'حلقة الفجر');
    const at = Date.now();
    assert.equal(expiresAt({ ...text, receiver_id: '2', created_at: new Date(at).toISOString() }), at + REMINDER_LIFE_MS);
    assert.ok(REMINDER_TITLE_FILTER.includes(text.title));
    assert.equal(new URLSearchParams(groupRouteOf(text.title, text.body)!.split('?')[1]).get('named'), 'حلقة الفجر');
    assert.equal(expiresAt({ title: text.title, body: 'نص آخر', receiver_id: '2', created_at: new Date(at).toISOString() }), null);
  });
});

describe('beside the rest', () => {
  test('the daily job takes a card a day after its end, with who pressed it', async () => {
    const { purgeOldGroups } = await import('../api/_lib/groupSafety.ts');
    const [old, fresh] = [await card(), await card()];
    await db.set('room_cards', { id: old }, { created_at: ago(1500 * MIN), expires_at: ago(1495 * MIN) });
    assert.deepEqual((await purgeOldGroups(proxyDb)).failed, []);
    assert.deepEqual((await db.all('room_cards')).map((c) => c.id), [fresh]);
  });

  test('the copy of updatePlayersProgress and its numbers are those of api/1v1.ts', () => {
    const body = (file: string) => /^export async function updatePlayersProgress\([\s\S]*?^}/m.exec(read(file))![0];
    assert.equal(body('api/_lib/roomProgress.ts'), body('api/1v1.ts'));
    assert.deepEqual([P.INVITE_TTL_MS, P.ROOM_WRITE_TRIES], [duel.INVITE_TTL_MS, duel.ROOM_WRITE_TRIES]);
  });
});
