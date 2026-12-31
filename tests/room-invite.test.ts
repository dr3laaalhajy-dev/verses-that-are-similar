/**
 * Inviting a friend to a room, and the messages on the channel of a room (src/lib/roomInvite.ts,
 * api/_lib/roomMessage.ts, src/lib/roomChannel.ts, api/1v1.ts). Offline: Supabase is an in-memory fake.
 *   node --import tsx --experimental-test-module-mocks --test tests/room-invite.test.ts
 */
import { describe, test, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roomForMessage, roomPayload } from '../api/_lib/roomMessage.ts';
import { roomInvitePayload } from '../src/lib/roomInvite.ts';
import { __resetRoomChannelsForTests, joinRoomChannel, sendRoomBroadcast } from '../src/lib/roomChannel.ts';

type Row = Record<string, any>;
const clone = (x: any) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const WORD = 'w0rd-of-the-room';

class Db {
  tables: Record<string, Row[]> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Q(this, t); }
}
class Q {
  f: ((r: Row) => boolean)[] = []; op = 'select'; p: any; lim = Infinity;
  constructor(private db: Db, private t: string) {}
  static val(r: Row, c: string) { return c.split(/->>?/).reduce((v: any, k) => v?.[k], r); }
  select() { return this; }
  eq(c: string, v: any) { this.f.push((r) => String(Q.val(r, c)) === String(v)); return this; }
  neq(c: string, v: any) { this.f.push((r) => String(Q.val(r, c)) !== String(v)); return this; }
  is(c: string, v: any) { this.f.push((r) => (Q.val(r, c) ?? null) === v); return this; }
  ilike(c: string, v: any) { this.f.push((r) => String(r[c]).toLowerCase() === String(v).toLowerCase()); return this; }
  in(c: string, vs: any[]) { const s = vs.map(String); this.f.push((r) => s.includes(String(r[c]))); return this; }
  or(expr: string) {
    // Only the friendship question of join: and(a.eq.1,b.eq.2),and(...)
    const pairs = [...expr.matchAll(/and\((\w+)\.eq\.(\w+),(\w+)\.eq\.(\w+)\)/g)];
    if (pairs.length) this.f.push((r) => pairs.some((m) => String(r[m[1]]) === m[2] && String(r[m[3]]) === m[4]));
    return this;
  }
  gte() { return this; } lte() { return this; } gt() { return this; } lt() { return this; } not() { return this; } like() { return this; } order() { return this; }
  limit(n: number) { this.lim = n; return this; }
  update(p: any) { this.op = 'update'; this.p = p; return this; }
  insert(p: any) { this.op = 'insert'; this.p = p; return this; }
  delete() { this.op = 'delete'; return this; }
  async run() {
    const rows = this.db.rows(this.t);
    if (this.op === 'insert') { const added = [this.p].flat().map(clone); rows.push(...added); return { data: clone(added), error: null }; }
    const m = rows.filter((r) => this.f.every((f) => f(r))).slice(0, this.lim);
    if (this.op === 'update') m.forEach((r) => Object.assign(r, clone(this.p)));
    if (this.op === 'delete') this.db.tables[this.t] = rows.filter((r) => !m.includes(r));
    return { data: clone(m), error: null };
  }
  async maybeSingle() { return { data: (await this.run()).data[0] ?? null, error: null }; }
  async single() { return this.maybeSingle(); }
  then(a: any, b: any) { return this.run().then(a, b); }
}
let db = new Db();
let sent: { topic: string; event: string; payload: any }[] = [];
const proxy = {
  from: (t: string) => db.from(t),
  rpc: async () => ({ data: null, error: null }),
  channel: (topic: string) => ({ send: async (m: any) => { sent.push(clone({ topic, event: m.event, payload: m.payload })); return 'ok'; } }),
};
let handler: any;
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  handler = (await import('../api/1v1.ts')).default;
});

const HOST = 1, FRIEND = 2, STRANGER = 3;
const call = async (body: Row, method = 'POST') => {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, setHeader() {} };
  const { error, warn, log } = console;
  console.error = console.warn = console.log = () => {};
  try { await handler({ method, body: method === 'GET' ? undefined : body, query: method === 'GET' ? body : {}, headers: {} }, res); } finally { Object.assign(console, { error, warn, log }); }
  return res;
};
const room = () => db.rows('rooms')[0];
const seed = () => {
  db = new Db();
  sent = [];
  for (const id of [HOST, FRIEND, STRANGER]) db.rows('players').push({ id, name: `P${id}`, username: `p${id}` });
  db.rows('friendships').push({ id: 1, user_id: HOST, friend_id: FRIEND, status: 'ACCEPTED' });
  db.rows('rooms').push({
    id: 'r', code: 'ROOM11', name: 'غرفة', status: 'WAITING', isPrivate: true, password: WORD, player1Id: HOST, player2Id: null,
    playersProgress: { [HOST]: { name: 'P1', isOnline: true, status: 'joined' } }, currentAnswers: {}, currentQuestionIndex: 0,
    questionCount: 2, timePerQuestion: 20, gameMode: 'SURAH', transitionMode: 'SYNC',
    challengeIds: [{ id: 50001, type: 'SURAH', keyword: 'a', correctText: '["البقرة"]' }, { id: 50002, type: 'SURAH', keyword: 'b', correctText: '["آل عمران"]' }],
    createdAt: new Date().toISOString(),
  });
};
beforeEach(() => { seed(); __resetRoomChannelsForTests(); });
/** What the app sends when it accepts an invite, in this version and the ones before it. */
const accept = (invite: Row, as: number) => call({ action: 'join', roomId: invite.roomId, id: invite.roomId, player2Id: as, playerName: `P${as}`, password: invite.password, isInvite: true, invitedUserId: as });
const invite = () => roomInvitePayload(room(), { id: HOST, name: 'P1', username: 'p1', target: 'MT-1' }, { id: FRIEND });

describe('the invite', () => {
  test('says which room and who invites, all that the window of the invite shows', () => {
    const { timestamp, ...rest } = invite();
    assert.ok(Math.abs(Date.now() - timestamp) < 5000);
    assert.deepEqual(rest, {
      roomId: 'r', roomCode: 'ROOM11', roomName: 'غرفة', hostName: 'P1', hostUsername: 'p1', senderTarget: 'MT-1', senderId: HOST,
      isPrivate: true, isInvite: true, invitedUserId: FRIEND, gameMode: 'SURAH',
    });
  });
  test('a room or a host without a name: the usual words', () => {
    const p = roomInvitePayload({ id: 'r' }, {}, { id: 2 });
    assert.deepEqual([p.roomName, p.hostName, p.hostUsername], ['غرفة التحدي', 'صديقك', undefined]);
  });
  test('the friend enters the private room by it; another player does not', async () => {
    assert.equal((await accept(invite(), STRANGER)).statusCode, 403);
    assert.equal((await accept(invite(), FRIEND)).statusCode, 200);
    assert.deepEqual(Object.keys(room().playersProgress).filter((k) => !k.startsWith('_')).sort(), ['1', '2']);
  });
  test('an invite of an older version of the host is accepted as before', async () => {
    assert.equal((await accept({ ...invite(), password: WORD }, FRIEND)).statusCode, 200);
  });
  test('typing the password: the right one enters, a wrong or an empty one does not', async () => {
    const type = (password?: string) => call({ action: 'join', roomId: 'r', player2Id: STRANGER, playerName: 'P3', password });
    for (const wrong of ['no', '', undefined]) assert.equal((await type(wrong)).statusCode, 403);
    assert.equal((await type(` ${WORD} `)).statusCode, 200);
  });
  test('the waiting page sends this payload, and accepting still passes on what an invite holds', () => {
    const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.match(read('pages/GroupWaitingPage.tsx'), /sendRoomInvite\(friendTarget, roomInvitePayload\(/);
    assert.match(read('components/friends/RoomInviteModal.tsx'), /password: invite\.password/);
    assert.match(read('contexts/AppContext.tsx'), /password: roomOrInvite\.password/);
  });
});

describe('the messages on the channel of the room', () => {
  test('roomForMessage and roomPayload: the entry of the room is left out, nothing else, and the room itself is not changed', () => {
    const r = { id: 'r', password: WORD, challenges: [1] };
    assert.deepEqual(roomForMessage(r), { id: 'r', challenges: [1] });
    assert.equal(r.password, WORD);
    assert.deepEqual(roomPayload({ roomId: 'r', room: r }), { roomId: 'r', room: { id: 'r', challenges: [1] } });
    for (const same of [null, undefined, 'x', 5, [1]]) assert.equal(roomPayload(same), same);
    const plain = { roomId: 'r', room: null };
    assert.equal(roomPayload(plain), plain);
  });
  test('from the app: over HTTP and over the live channel', async () => {
    const out: Row[] = [];
    const channel: any = {
      on() { return channel; },
      subscribe(cb: any) { cb('SUBSCRIBED'); return channel; },
      send: async (m: any) => { out.push(m.payload); },
      httpSend: async (_event: string, payload: any) => { out.push(payload); },
    };
    const client = { channel: () => channel, getChannels: () => [], removeChannel: async () => 'ok' };
    const settings = { name: 'جديد', isPrivate: true, password: WORD, questionCount: 5 };
    await sendRoomBroadcast(client, 'r', 'room_settings_updated', settings);
    joinRoomChannel(client, 'r', {});
    await new Promise((r) => setTimeout(r, 5));
    await sendRoomBroadcast(client, 'r', 'room_settings_updated', settings);
    await sendRoomBroadcast(client, 'r', 'question_advanced', { roomId: 'r', room: { id: 'r', password: WORD, challenges: [] } });
    const kept = { name: 'جديد', isPrivate: true, questionCount: 5 };
    assert.deepEqual(out, [kept, kept, { roomId: 'r', room: { id: 'r', challenges: [] } }]);
    assert.equal(settings.password, WORD, 'what is saved and shown to the host is not touched');
  });
  test('from the server: a whole private room, from entering to its end', async () => {
    assert.equal((await accept(invite(), FRIEND)).statusCode, 200);
    assert.equal((await call({ action: 'start', roomId: 'r' })).statusCode, 200);
    for (let step = 0; step < 6 && room().status === 'PLAYING'; step++) {
      const progress = room().playersProgress;
      if (progress.__roundState?.phase === 'REVEAL') progress.__roundState.revealEndsAt = progress.__roundState.revealStartedAt = Date.now() - 60_000;
      else room().questionStartTime = Date.now() - 60_000;
      await call({ action: 'poll', roomId: 'r', playerId: HOST }, 'GET');
    }
    assert.notEqual(room().status, 'PLAYING', 'played to the end');
    const events = new Set(sent.map((m) => m.event));
    for (const e of ['player_joined', 'round_reveal', 'question_advanced', 'room_completed']) assert.ok(events.has(e), e);
    assert.ok(sent.some((m) => m.event === 'question_advanced' && m.payload.room?.id === 'r'), 'with the room itself');
    assert.doesNotMatch(JSON.stringify(sent), new RegExp(WORD));
    assert.equal(room().password, WORD, 'the room keeps it: a late player may type it');
  });
  test('every room inside a message of api/1v1.ts goes through roomForMessage', () => {
    const src = readFileSync(new URL('../api/1v1.ts', import.meta.url), 'utf8');
    const messages = src.split("type: 'broadcast'").slice(1).map((part) => part.slice(0, part.indexOf('})')));
    assert.ok(messages.length >= 10);
    const rooms = messages.flatMap((m) => m.match(/\broom: .*/g) || []);
    assert.equal(rooms.length, 3);
    for (const line of rooms) assert.match(line, /^room: roomForMessage\(/);
  });
});
