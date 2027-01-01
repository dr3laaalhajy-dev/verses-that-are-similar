/**
 * The groups of the chat, phase 1 (api/_lib/groups.ts and its files, SQL 43). Offline: helpers/groups-db.ts.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';
import { GROUP_COLORS, GROUP_DESCRIPTION_MAX, GROUP_ICONS, GROUP_LIMITS, GROUP_NAME_MAX, GROUP_NAME_MIN } from '../api/_lib/groupLimits.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'ef'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const openDb: () => Promise<GroupsDb> = process.env.GROUPS_TEST_DB
  ? (await import(process.env.GROUPS_TEST_DB)).openGroupsDb : async () => new FakeGroupsDb();

let db: GroupsDb;
/** Every table and function that was asked for. */
let asked: string[] = [];
let sent: any[] = [];
const proxyDb: any = {
  from: (t: string) => { asked.push(t); return db.client.from(t); },
  rpc: (n: string, a: any) => { asked.push(n); return db.client.rpc(n, a); },
  channel: () => ({ send: async (m: any) => { sent.push(m); } }), removeChannel: async () => ({}),
};
let friends: any; let notifications: any; let admin: any;
let G: typeof import('../api/_lib/groupMessages.ts');
let C: typeof import('../api/_lib/groupCommon.ts');
let S: typeof import('../api/_lib/playerSession.ts');
let D: typeof import('../api/_lib/scheduledDeletion.ts');
let safety: typeof import('../api/_lib/groupSafety.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { sent.push(p); }, resolveFullUrl: (u: string) => u } });
  G = await import('../api/_lib/groupMessages.ts');
  C = await import('../api/_lib/groupCommon.ts');
  S = await import('../api/_lib/playerSession.ts');
  D = await import('../api/_lib/scheduledDeletion.ts');
  safety = await import('../api/_lib/groupSafety.ts');
  friends = (await import('../api/friends.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
  admin = (await import('../api/admin.ts')).default;
});

const switches = async (chat: any, groups: any) => {
  await db.set('system_settings', { id: 12 }, { version_control: { chatVisible: chat } });
  await db.set('system_settings', { id: 14 }, { version_control: { groupsVisible: groups } });
};
const player = (id: number, more: Row = {}) => db.put('players', { id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-${String(id).padStart(4, '0')}`, isBlocked: false, createdAt: ago(9 * DAY), ...more });
const befriend = (a: number, b: number) => db.put('friendships', { user_id: String(a), friend_id: String(b), status: 'ACCEPTED' });

beforeEach(async () => {
  db = await openDb();
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 3, 4, 5, 6]) await player(id);
  for (const id of [1, 2, 3, 4, 5, 6]) token[id] = (await S.issuePlayerSession(id)).token;
  for (const id of [2, 3, 4, 5]) await befriend(1, id);
  if (!process.env.GROUPS_TEST_DB) for (const id of [12, 14, 15]) await db.put('system_settings', { id, version_control: {} });
  await switches(true, true);
  asked = [];
  sent = [];
});

async function run(handler: any, method: string, query: Row, body: any, headers: Row = {}) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try { await handler({ method, headers, query, body }, res); } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, log: lines.join('\n') };
}
const READS = ['group-list', 'group-info', 'group-messages', 'group-invites', 'group-banned', 'group-link', 'group-requests', 'group-past'];
const api = (as: number | null, action: string, input: Row = {}, method?: string) => {
  const get = (method ?? ([...READS, 'my-reports'].includes(action) ? 'GET' : 'POST')) === 'GET';
  return run(friends, get ? 'GET' : 'POST', get ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : { action },
    get ? undefined : { action, ...input }, as ? { authorization: `Bearer ${token[as]}` } : {});
};
const ok = async (as: number, action: string, input: Row = {}) => {
  const r = await api(as, action, input);
  assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)} ${r.log}`);
  return r.body;
};
const code = async (as: number, action: string, input: Row = {}) => { const r = await api(as, action, input); return r.status === 200 ? 'ok' : r.body.code; };

const create = async (as = 1, more: Row = {}): Promise<number> => (await ok(as, 'group-create', { clientId: randomUUID(), name: 'حلقة الفجر', ...more })).groupId;
const invite = (groupId: number, playerId: number, as = 1) => code(as, 'group-invite', { groupId, playerId });
const inviteOf = async (playerId: number) => (await ok(playerId, 'group-invites')).invites[0]?.inviteId;
const accept = async (playerId: number) => code(playerId, 'group-invite-answer', { inviteId: await inviteOf(playerId), accept: true });
const join = async (groupId: number, ...ids: number[]) => { for (const id of ids) { assert.equal(await invite(groupId, id), 'ok'); assert.equal(await accept(id), 'ok'); } };
const say = (as: number, groupId: number, body: string, clientId = randomUUID()) => api(as, 'group-send', { groupId, clientId, body });
/** The roles by player: { 1: 'leader', 2: 'member' }, active members only. */
const roles = async (groupId: number) => Object.fromEntries((await db.all('group_members')).filter((m) => Number(m.group_id) === groupId && m.status === 'active').map((m) => [m.player_id, m.role]));
const status = async (groupId: number, id: number) => (await db.all('group_members')).find((m) => Number(m.group_id) === groupId && m.player_id === id)?.status;
const seat = (group_id: number, player_id: number, role = 'member', more: Row = {}) => db.put('group_members', { group_id, player_id, role, ...more });
const theGroup = async (id: number) => (await db.all('groups')).find((g) => Number(g.id) === id)!;
/** Written straight into the table, for the counts and the ages. */
const written = (group_id: number, seq: number, sender_id: number, created_at: string) =>
  db.put('group_messages', { group_id, seq, sender_id, client_id: randomUUID(), body: G.sealGroup(`رسالة ${seq}`, group_id, sender_id), created_at });
const texts = (page: any) => page.messages.filter((m: any) => m.kind === 'text').map((m: any) => m.body);

const EVERY: Record<string, Row> = {
  'group-list': {}, 'group-info': { groupId: 1 }, 'group-messages': { groupId: 1 }, 'group-invites': {}, 'group-create': { clientId: randomUUID(), name: 'مجموعة' },
  'group-send': { groupId: 1, clientId: randomUUID(), body: 'سلام' }, 'group-read': { groupId: 1, seq: 1 }, 'group-leave': { groupId: 1 }, 'group-transfer': { groupId: 1, playerId: 2 },
  'group-delete': { groupId: 1 }, 'group-ban': { groupId: 1, playerId: 2 }, 'group-invite': { groupId: 1, playerId: 2 }, 'group-invite-answer': { inviteId: 1, accept: true },
  'group-add-setting': { whoCanAdd: 'nobody' }, 'group-prefs': { groupId: 1, pinned: true },
  // Phase 4 (SQL 46)
  'group-react': { groupId: 1, seq: 1, reaction: 1 }, 'group-pin-message': { groupId: 1, seq: 1, pinned: true }, 'group-delete-for-me': { groupId: 1, seq: 1 }, 'group-delete-for-all': { groupId: 1, seq: 1 },
  'group-forward': { groupId: 1, seq: 1, to: [{ friendId: 2, clientId: randomUUID() }] },
  // Phase 5 (SQL 47)
  'group-report': { groupId: 1, kind: 'group', reason: 'other' }, 'group-past': {},
  'group-poll-create': { groupId: 1, clientId: randomUUID(), question: 'س؟', options: ['نعم', 'لا'], seconds: 60, maxChoices: 1 }, 'group-vote': { groupId: 1, seq: 1, choices: [1] }, 'group-poll-close': { groupId: 1, seq: 1 },
  'group-co-leader': { groupId: 1, playerId: 2, on: true }, // SQL 64
  // Phase 3 (SQL 44)
  'group-remove': { groupId: 1, playerId: 2 }, 'group-update': { groupId: 1, name: 'اسم' }, 'group-settings': { groupId: 1, write: 'admins' }, 'group-role': { groupId: 1, playerId: 2, role: 'admin' },
  'group-mute-member': { groupId: 1, playerId: 2, hours: 1 }, 'group-banned': { groupId: 1 }, 'group-unban': { groupId: 1, playerId: 2 }, 'group-link': { groupId: 1 }, 'group-link-new': { groupId: 1 },
  'group-link-stop': { groupId: 1 }, 'group-link-preview': { token: 'x' }, 'group-join': { token: 'x' }, 'group-requests': { groupId: 1 }, 'group-request-answer': { requestId: 1, accept: true },
};

const NEEDS_44 = ['group-update', 'group-settings', 'group-role', 'group-mute-member', 'group-unban', 'group-link', 'group-link-new', 'group-link-stop', 'group-link-preview', 'group-join', 'group-requests', 'group-request-answer'];
const NEEDS_46 = ['group-react', 'group-pin-message', 'group-delete-for-me', 'group-delete-for-all', 'group-forward'];
const NEEDS_47 = ['group-report'];
const NEEDS_49 = ['group-poll-create', 'group-vote', 'group-poll-close'];
const links = (on: any) => db.set('system_settings', { id: 15 }, { version_control: { groupInviteLinks: on } });

describe('hidden', () => {
  test('every route is refused, and nothing of the groups is asked for, unless both switches say true', async () => {
    const { GROUP_ACTIONS } = await import('../api/_lib/groups.ts');
    assert.deepEqual([...GROUP_ACTIONS].sort(), Object.keys(EVERY).sort());
    for (const [chat, groups] of [[true, false], [false, true], [true, 'true'], [true, null]]) {
      await switches(chat, groups);
      asked = [];
      for (const [action, input] of Object.entries(EVERY)) {
        const r = await api(1, action, input);
        assert.deepEqual([r.status, r.body.code, r.log], [403, 'GROUPS_HIDDEN', ''], action);
      }
      assert.deepEqual([...new Set(asked)], ['system_settings']);
    }
    assert.equal((await db.all('groups')).length, 0);
  });

  test('before SQL 43: the same quiet refusal, the daily job and the deletion of an account go on', async () => {
    await db.without43();
    // The switch by hand, without the tables: still quiet. What needs SQL 44, 46, 47 or 49 fails alone
    for (const [action, input] of Object.entries(EVERY).filter(([a]) => ![...NEEDS_44, ...NEEDS_46, ...NEEDS_47, ...NEEDS_49, 'group-co-leader'].includes(a))) {
      const r = await api(1, action, input);
      assert.deepEqual([r.status, r.body.code, r.log], [403, 'GROUPS_HIDDEN', ''], action);
    }
    assert.deepEqual(await safety.purgeOldGroups(proxyDb), { messages: 0, groups: 0, repaired: 0, failed: [] });
    const result = await D.permanentlyDeletePlayer(proxyDb, { id: 1, username: 'p1' });
    assert.ok(!result.failedTables.includes('groups'));
    assert.ok(!(await db.all('players')).some((p) => p.id === 1));
  });

  test('no key: stopped, and nothing is saved. No token, or the wrong method: refused', async () => {
    await links(true);
    for (const [action, input] of Object.entries(EVERY)) {
      const r = await api(null, action, input);
      assert.deepEqual([r.status, r.body.code, r.body.tokenRequired], [401, 'GROUPS_AUTH_REQUIRED', undefined], action);
      assert.equal((await api(1, action, input, READS.includes(action) ? 'POST' : 'GET')).status, 405, action);
    }
    const key = process.env.CHAT_ENCRYPTION_KEY;
    try {
      for (const bad of [undefined, '', 'short']) {
        if (bad === undefined) delete process.env.CHAT_ENCRYPTION_KEY; else process.env.CHAT_ENCRYPTION_KEY = bad;
        for (const [action, input] of Object.entries(EVERY)) assert.equal((await api(1, action, input)).body.code, 'GROUPS_STOPPED', action);
      }
    } finally { process.env.CHAT_ENCRYPTION_KEY = key; }
    assert.equal((await db.all('groups')).length, 0);
  });

  test('a failure of the database is "try again" without a text, and never an empty list', async () => {
    const real = db.client;
    db.client = { from: real.from, rpc: async () => ({ data: null, error: { code: '57014', message: 'سر' } }) };
    const r = await api(1, 'group-list');
    assert.deepEqual([r.status, r.body.code], [503, 'GROUPS_UNAVAILABLE']);
    assert.ok(!r.log.includes('سر'));
  });
});

describe('making a group', () => {
  test('the maker leads it; the name, the description and the shape are checked; the same request makes one group', async () => {
    const clientId = randomUUID();
    const groupId = await create(1, { clientId, name: '  حلقة \n  الفجر\u202E ', description: 'كل يوم\nبعد الفجر', icon: 3, color: 2 });
    assert.equal(await create(1, { clientId, name: 'اسم آخر' }), groupId);
    const info = await ok(1, 'group-info', { groupId });
    assert.deepEqual([info.name, info.description, info.icon, info.color, info.role, info.canWrite, info.canAdd], ['حلقة الفجر', 'كل يوم\nبعد الفجر', 3, 2, 'leader', true, true]);
    assert.deepEqual(info.members.map((m: any) => [m.player.id, m.role]), [[1, 'leader']]);
    const page = await ok(1, 'group-messages', { groupId });
    assert.deepEqual(page.messages.map((m: any) => [m.kind, m.event, m.actorId]), [['system', 'created', 1]]);
    for (const bad of [
      { name: '' }, { name: 'ا' }, { name: 'ا'.repeat(41) }, { name: 5 }, { name: '\u200f\u200f\u200f' }, { description: 'ا'.repeat(301) }, { icon: 0 }, { icon: 13 }, { color: 9 },
      { icon: '1' }, { color: 1.5 }, { clientId: 'x' }, { name: 'يا كلب' }, { description: 'هذا يا غبي' },
    ]) assert.equal((await api(1, 'group-create', { clientId: randomUUID(), name: 'اسم', ...bad })).status, 400, JSON.stringify(bad));
    assert.equal((await db.all('groups')).length, 1);
  });

  test('3 in a day, also when they were deleted; 5 led and 20 joined; an account of one day', async () => {
    const made = [await create(), await create(), await create()];
    assert.equal(await code(1, 'group-create', { clientId: randomUUID(), name: 'رابعة' }), 'GROUP_RATE_LIMIT');
    await ok(1, 'group-delete', { groupId: made[0] });
    assert.equal(await code(1, 'group-create', { clientId: randomUUID(), name: 'رابعة' }), 'GROUP_RATE_LIMIT');
    await db.set('group_events', { kind: 'create' }, { created_at: ago(DAY + HOUR) });
    for (let i = 0; i < 3; i++) await create(1);
    await db.set('group_events', { kind: 'create' }, { created_at: ago(DAY + HOUR) });
    assert.equal(await code(1, 'group-create', { clientId: randomUUID(), name: 'سادسة' }), 'GROUP_OWNS_MAX');

    await player(30, { createdAt: ago(23 * HOUR) });
    token[30] = (await S.issuePlayerSession(30)).token;
    assert.equal(await code(30, 'group-create', { clientId: randomUUID(), name: 'جديد' }), 'GROUP_TOO_NEW');
  });

  test('two requests at once never pass a limit', async () => {
    await create(); await create();
    const answers = await Promise.all([1, 2, 3].map(() => code(1, 'group-create', { clientId: randomUUID(), name: 'معاً' })));
    assert.deepEqual(answers.sort(), ['GROUP_RATE_LIMIT', 'GROUP_RATE_LIMIT', 'ok']);
  });
});

describe('joining', () => {
  test('ask: an invitation, and a member only after accepting. A refusal, and the wait after it', async () => {
    const groupId = await create();
    assert.equal(await invite(groupId, 2), 'ok');
    assert.equal(await status(groupId, 2), undefined);
    assert.equal(await code(2, 'group-info', { groupId }), 'GROUP_NOT_FOUND');
    assert.equal(await invite(groupId, 2), 'GROUP_ALREADY_INVITED');
    const [waiting] = (await ok(2, 'group-invites')).invites;
    assert.deepEqual([waiting.group.name, waiting.group.members, waiting.inviter.id], ['حلقة الفجر', 1, 1]);
    assert.ok(!('groupId' in waiting) && !JSON.stringify(waiting).includes('live_key'));
    // Another player's invitation does not exist
    assert.equal(await code(3, 'group-invite-answer', { inviteId: waiting.inviteId, accept: true }), 'GROUP_INVITE_GONE');
    await ok(2, 'group-invite-answer', { inviteId: waiting.inviteId, accept: true });
    await ok(2, 'group-invite-answer', { inviteId: waiting.inviteId, accept: true }); // sent twice
    assert.deepEqual(await roles(groupId), { 1: 'leader', 2: 'member' });
    assert.equal((await db.all('group_messages')).filter((m) => m.event === 'joined').length, 1);
    assert.equal(await invite(groupId, 2), 'GROUP_ALREADY_MEMBER');

    assert.equal(await invite(groupId, 3), 'ok');
    await ok(3, 'group-invite-answer', { inviteId: await inviteOf(3), accept: false });
    assert.equal(await invite(groupId, 3), 'GROUP_NOT_ALLOWED');
    await db.set('group_invites', { player_id: 3 }, { answered_at: ago(8 * DAY) });
    assert.equal(await invite(groupId, 3), 'ok');
    await ok(3, 'group-invite-answer', { inviteId: await inviteOf(3), accept: false });
    await db.set('group_invites', { player_id: 3 }, { answered_at: ago(8 * DAY) });
    await db.set('group_events', { target_id: 3 }, { created_at: ago(2 * DAY) });
    assert.equal(await invite(groupId, 3), 'GROUP_NOT_ALLOWED'); // two refusals end it
  });

  test('friends: at once. nobody: refused like anything else. Who left is always asked again', async () => {
    const groupId = await create();
    assert.equal((await ok(2, 'group-invites')).whoCanAdd, 'ask');
    await ok(2, 'group-add-setting', { whoCanAdd: 'friends' });
    await ok(2, 'group-add-setting', { whoCanAdd: 'friends' });
    assert.equal((await ok(2, 'group-invites')).whoCanAdd, 'friends');
    for (const bad of [undefined, 'all', 1, null]) assert.equal((await api(2, 'group-add-setting', { whoCanAdd: bad })).status, 400);
    assert.deepEqual(await ok(1, 'group-invite', { groupId, playerId: 2 }), { success: true, added: true });
    assert.equal(await status(groupId, 2), 'active');
    await ok(2, 'group-leave', { groupId });
    assert.deepEqual(await ok(1, 'group-invite', { groupId, playerId: 2 }), { success: true, invited: true });
    assert.equal(await status(groupId, 2), 'left');
    await ok(3, 'group-add-setting', { whoCanAdd: 'nobody' });
    const nobody = await api(1, 'group-invite', { groupId, playerId: 3 });
    const stranger = await api(1, 'group-invite', { groupId, playerId: 6 });
    const nothing = await api(1, 'group-invite', { groupId, playerId: 999 });
    assert.deepEqual([nobody.status, nobody.body], [403, stranger.body]);
    assert.deepEqual(nobody.body, nothing.body);
  });

  test('a block either way, with the inviter, the leader or an admin, and a chat block: refused the same way', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.set('group_members', { player_id: 2 }, { role: 'admin' });
    await befriend(2, 5);
    await db.put('player_blocks', { blocker_id: 5, blocked_id: 1 });
    assert.equal(await invite(groupId, 5, 2), 'GROUP_NOT_ALLOWED'); // the leader, though 2 asks
    await db.put('player_blocks', { blocker_id: 1, blocked_id: 4 });
    assert.equal(await invite(groupId, 4), 'GROUP_NOT_ALLOWED');
    assert.equal(await invite(groupId, 3), 'ok');
    await db.put('player_blocks', { blocker_id: 2, blocked_id: 3 });
    assert.equal(await accept(3), 'GROUP_INVITE_GONE'); // checked again when it is accepted
    assert.equal(await inviteOf(3), undefined);
  });

  test('accepting checks all of it again: the friendship, the place of the inviter, the time, the group', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.set('group_members', { player_id: 2 }, { role: 'admin' });
    await befriend(2, 6); await befriend(2, 3);
    assert.equal(await invite(groupId, 6, 2), 'ok');
    await db.set('group_members', { player_id: 2 }, { role: 'member' });
    assert.equal(await accept(6), 'GROUP_INVITE_GONE');
    assert.equal(await invite(groupId, 3), 'ok');
    const old = await inviteOf(3);
    await db.set('group_invites', { id: old }, { expires_at: ago(HOUR) });
    assert.equal(await code(3, 'group-invite-answer', { inviteId: old, accept: true }), 'GROUP_INVITE_GONE');
    assert.equal(await inviteOf(3), undefined);
    assert.equal(await invite(groupId, 3), 'ok'); // an expired one does not stand in the way
    await db.set('friendships', { user_id: '1', friend_id: '3' }, { status: 'PENDING' });
    assert.equal(await accept(3), 'GROUP_INVITE_GONE');
    assert.equal(await invite(groupId, 4), 'ok');
    const waiting = await inviteOf(4);
    await ok(1, 'group-delete', { groupId });
    assert.equal(await inviteOf(4), undefined);
    assert.equal(await code(4, 'group-invite-answer', { inviteId: waiting, accept: true }), 'GROUP_INVITE_GONE');
    assert.deepEqual([await status(groupId, 3), await status(groupId, 4), await status(groupId, 6)], [undefined, undefined, undefined]);
  });

  test('an account that is blocked or waits for its deletion is not added', async () => {
    const groupId = await create();
    await db.set('players', { id: 2 }, { isBlocked: true });
    await db.set('players', { id: 3 }, { scheduledDeleteAt: ago(-DAY), deletedAt: ago(0) });
    assert.deepEqual([await invite(groupId, 2), await invite(groupId, 3)], ['GROUP_NOT_ALLOWED', 'GROUP_NOT_ALLOWED']);
    // Who is not in the group learns nothing of either
    assert.equal(await invite(groupId, 3, 4), 'GROUP_NOT_FOUND');
  });

  test('the last seat: two accept together, one joins, and the other keeps the invitation', async () => {
    const groupId = await create();
    assert.deepEqual([await invite(groupId, 2), await invite(groupId, 3)], ['ok', 'ok']);
    for (let id = 100; id < 100 + GROUP_LIMITS.maxMembers - 2; id++) { await player(id); await seat(groupId, id); }
    const [two, three] = [await inviteOf(2), await inviteOf(3)];
    const answers = await Promise.all([[2, two], [3, three]].map(([id, inviteId]) => code(id, 'group-invite-answer', { inviteId, accept: true })));
    assert.deepEqual(answers.sort(), ['GROUP_FULL', 'ok']);
    assert.equal(Object.keys(await roles(groupId)).length, 30);
    assert.equal(await invite(groupId, 4), 'GROUP_FULL');
    assert.equal([await inviteOf(2), await inviteOf(3)].filter(Boolean).length, 1);
  });

  test('two add the same player together: one membership, one message', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.set('group_members', { player_id: 2 }, { role: 'admin' });
    await befriend(2, 3);
    await ok(3, 'group-add-setting', { whoCanAdd: 'friends' });
    const answers = await Promise.all([invite(groupId, 3, 1), invite(groupId, 3, 2)]);
    assert.deepEqual(answers.sort(), ['GROUP_ALREADY_MEMBER', 'ok']);
    assert.equal((await db.all('group_messages')).filter((m) => m.event === 'added').length, 1);
  });

  test('20 groups for one player: told to them, hidden from who adds them', async () => {
    const groupId = await create();
    await invite(groupId, 2);
    for (let i = 0; i < GROUP_LIMITS.maxJoined; i++) {
      await db.put('groups', { name: `مجموعة ${i}`, icon: 1, color: 1, created_by: 6, client_id: randomUUID() });
    }
    const others = (await db.all('groups')).filter((g) => Number(g.id) !== groupId);
    for (const g of others) { await seat(Number(g.id), 2); await seat(Number(g.id), 3); }
    assert.equal(await accept(2), 'GROUP_JOINED_MAX');
    assert.equal(await code(2, 'group-create', { clientId: randomUUID(), name: 'جديدة' }), 'GROUP_JOINED_MAX');
    await ok(3, 'group-add-setting', { whoCanAdd: 'friends' });
    assert.equal(await invite(groupId, 3), 'GROUP_NOT_ALLOWED');
    await db.set('groups', { id: others[0].id }, { deleted_at: ago(0) }); // a deleted one is not counted
    assert.equal(await accept(2), 'ok');
  });

  test('the limits of inviting: 30 in a day, twice the same player, 10 waiting, 5 refusers', async () => {
    const groupId = await create();
    const log = (target_id: number, n: number) => Promise.all(Array.from({ length: n }, () => db.put('group_events', { group_id: groupId, kind: 'invited', actor_id: 1, target_id })));
    await log(2, 2);
    assert.equal(await invite(groupId, 2), 'GROUP_RATE_LIMIT');
    await log(6, 27);
    assert.equal(await invite(groupId, 3), 'ok'); // the 30th
    assert.equal(await invite(groupId, 4), 'GROUP_RATE_LIMIT');
    await db.set('group_events', { actor_id: 1 }, { created_at: ago(2 * DAY) });

    const second = await create(2);
    for (let id = 200; id < 210; id++) { await player(id); await db.put('group_invites', { group_id: second, player_id: 4, inviter_id: id, expires_at: ago(-DAY), status: 'canceled', answered_at: ago(0) }); }
    assert.equal(await invite(groupId, 4), 'ok');
    for (let i = 0; i < 10; i++) await db.put('groups', { name: `د ${i}`, icon: 1, color: 1, created_by: 6, client_id: randomUUID() });
    for (const g of (await db.all('groups')).filter((x) => x.name.startsWith('د '))) await db.put('group_invites', { group_id: g.id, player_id: 5, inviter_id: 6, expires_at: ago(-DAY) });
    assert.equal(await invite(groupId, 5), 'GROUP_NOT_ALLOWED');

    for (let id = 200; id < 205; id++) await db.put('group_invites', { group_id: second, player_id: id, inviter_id: 1, expires_at: ago(-DAY), status: 'declined', answered_at: ago(HOUR) });
    await player(7); await befriend(1, 7);
    assert.equal(await invite(groupId, 7), 'GROUP_RATE_LIMIT');
  });
});

describe('anyone may add me (SQL 45)', () => {
  test('a player who is no friend adds them at once; the others still need a friend', async () => {
    const groupId = await create();
    // 6 is not a friend of 1
    for (const whoCanAdd of ['ask', 'friends', 'nobody']) {
      await ok(6, 'group-add-setting', { whoCanAdd });
      assert.equal(await invite(groupId, 6), 'GROUP_NOT_ALLOWED', whoCanAdd);
    }
    await ok(6, 'group-add-setting', { whoCanAdd: 'anyone' });
    assert.equal((await ok(6, 'group-invites')).whoCanAdd, 'anyone');
    assert.equal((await ok(1, 'group-invite', { groupId, playerId: 6 })).added, true);
    assert.equal((await roles(groupId))[6], 'member');
    // A friend too, at once
    await ok(2, 'group-add-setting', { whoCanAdd: 'anyone' });
    assert.equal((await ok(1, 'group-invite', { groupId, playerId: 2 })).added, true);
    // Left: asked from then on, never put back
    await ok(6, 'group-leave', { groupId });
    assert.equal((await ok(1, 'group-invite', { groupId, playerId: 6 })).invited, true);
    await ok(6, 'group-invite-answer', { inviteId: await inviteOf(6), accept: true });
    assert.equal(await status(groupId, 6), 'active');
  });

  test('a block, a ban, a stopped account and who may add in the group are as they were', async () => {
    const groupId = await create();
    await join(groupId, 2);
    for (const id of [5, 6]) await ok(id, 'group-add-setting', { whoCanAdd: 'anyone' });
    assert.equal(await invite(groupId, 6, 2), 'GROUP_FORBIDDEN', 'a member, while the admins add');
    await db.put('player_blocks', { blocker_id: 6, blocked_id: 1 });
    assert.equal(await invite(groupId, 6), 'GROUP_NOT_ALLOWED');
    assert.equal((await ok(1, 'group-invite', { groupId, playerId: 5 })).added, true);
    await ok(1, 'group-ban', { groupId, playerId: 5 });
    assert.equal(await invite(groupId, 5), 'GROUP_NOT_ALLOWED');
    await player(7, { isBlocked: true }); await db.put('group_player_settings', { player_id: 7, who_can_add: 'anyone' });
    assert.equal(await invite(groupId, 7), 'GROUP_NOT_ALLOWED');
  });
});

describe('roles', () => {
  test('what each role may do: the database reads the role of now, never the request', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4);
    await befriend(3, 6); await befriend(2, 6);
    assert.equal(await invite(groupId, 6, 3), 'GROUP_FORBIDDEN');
    for (const action of ['group-ban', 'group-transfer', 'group-delete']) {
      assert.equal(await code(3, action, { groupId, playerId: 4, role: 'leader', actor: 1, me: 1 }), 'GROUP_FORBIDDEN', action);
      assert.equal(await code(6, action, { groupId, playerId: 4 }), 'GROUP_NOT_FOUND', action); // not in it
    }
    await db.set('group_members', { player_id: 2 }, { role: 'admin' });
    await db.set('group_members', { player_id: 4 }, { role: 'admin' });
    assert.equal(await invite(groupId, 6, 2), 'ok');
    // An admin acts on members, never on the leader or another admin
    assert.deepEqual([await code(2, 'group-ban', { groupId, playerId: 1 }), await code(2, 'group-ban', { groupId, playerId: 4 })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN']);
    assert.deepEqual([await code(2, 'group-transfer', { groupId, playerId: 3 }), await code(2, 'group-delete', { groupId })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN']);
    assert.equal(await code(2, 'group-ban', { groupId, playerId: 3 }), 'ok');
    assert.equal(await code(1, 'group-ban', { groupId, playerId: 4 }), 'ok');
    // No admin any more: the next request is a member's
    await db.set('group_members', { player_id: 2 }, { role: 'member' });
    assert.equal(await invite(groupId, 5, 2), 'GROUP_FORBIDDEN');
    await db.set('groups', { id: groupId }, { settings: { add: 'all' } });
    await befriend(2, 5);
    assert.equal(await invite(groupId, 5, 2), 'ok');
    assert.equal((await ok(2, 'group-info', { groupId })).canAdd, true);
  });

  test('every route answers a group of others, a deleted one and one that never was the same way', async () => {
    await links(true);
    const groupId = await create();
    await join(groupId, 2);
    const deleted = await create(3);
    await ok(3, 'group-delete', { groupId: deleted });
    for (const [action, input] of Object.entries(EVERY)) {
      if (!('groupId' in input)) continue;
      const of = async (id: number) => { const r = await api(3, action, { ...input, groupId: id }); return [r.status, r.body]; };
      const none = await of(9999);
      assert.equal(none[0], 404, action);
      assert.deepEqual(await of(groupId), none, action);
      // Its members can report it for 72 hours
      if (action !== 'group-report') assert.deepEqual(await of(deleted), none, action);
      assert.ok([400, 404].includes((await api(3, action, { ...input, groupId: 'x' })).status), action);
    }
    assert.deepEqual(await roles(groupId), { 1: 'leader', 2: 'member' });
  });

  test('leaving: a member; the leader, to the oldest admin and then the oldest member; the last one ends the group', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4, 5);
    const joined: Record<number, number> = { 2: 4, 3: 3, 4: 2, 5: 1 }; // days ago: 2 is the oldest
    for (const [id, days] of Object.entries(joined)) await db.set('group_members', { player_id: id }, { joined_at: ago(days * DAY) });
    await db.set('group_members', { player_id: 4 }, { role: 'admin', role_since: ago(HOUR) });
    await db.set('group_members', { player_id: 5 }, { role: 'admin', role_since: ago(2 * HOUR) });
    const key = (await theGroup(groupId)).live_key;
    await ok(1, 'group-leave', { groupId });
    assert.deepEqual(await roles(groupId), { 2: 'member', 3: 'member', 4: 'admin', 5: 'leader' });
    assert.notEqual((await theGroup(groupId)).live_key, key);
    assert.equal(await code(1, 'group-messages', { groupId }), 'GROUP_NOT_FOUND');
    await ok(5, 'group-leave', { groupId });
    await ok(4, 'group-leave', { groupId });
    assert.deepEqual(await roles(groupId), { 2: 'leader', 3: 'member' });
    await ok(3, 'group-leave', { groupId });
    assert.deepEqual(await ok(2, 'group-leave', { groupId }), { success: true, closed: true });
    assert.ok((await theGroup(groupId)).deleted_at);
    assert.deepEqual((await ok(2, 'group-list')).groups, []);
  });

  test('a blocked account, or one that waits for its deletion, leads only when there is nobody else', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4);
    await db.set('group_members', { player_id: 2 }, { role: 'admin' });
    await db.set('players', { id: 2 }, { isBlocked: true });
    await db.set('players', { id: 3 }, { scheduledDeleteAt: ago(-DAY), deletedAt: ago(0) });
    await ok(1, 'group-leave', { groupId });
    assert.equal((await roles(groupId))[4], 'leader');
    await ok(4, 'group-leave', { groupId });
    assert.equal((await roles(groupId))[2], 'leader');
    assert.equal((await theGroup(groupId)).deleted_at, null);
  });

  test('the leader and the last member leave together: one leader or a deleted group, never a group without a leader', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await Promise.all([1, 2].map((id) => api(id, 'group-leave', { groupId })));
    assert.deepEqual(await roles(groupId), { 3: 'leader' });
    await ok(3, 'group-leave', { groupId });
    assert.ok((await theGroup(groupId)).deleted_at);
  });

  test('passing the lead on: to a member only; the old leader becomes an admin, or a member when there are five', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    assert.equal(await code(1, 'group-transfer', { groupId, playerId: 5 }), 'GROUP_NO_MEMBER');
    assert.equal((await api(1, 'group-transfer', { groupId, playerId: 1 })).status, 400);
    await ok(1, 'group-transfer', { groupId, playerId: 2 });
    assert.deepEqual(await roles(groupId), { 1: 'admin', 2: 'leader', 3: 'member' });
    assert.equal(await code(1, 'group-transfer', { groupId, playerId: 3 }), 'GROUP_FORBIDDEN');
    for (let id = 100; id < 103; id++) { await player(id); await seat(groupId, id, 'admin'); }
    await ok(2, 'group-transfer', { groupId, playerId: 3 });
    assert.deepEqual([(await roles(groupId))[2], (await roles(groupId))[3]], ['member', 'leader']);

    // Two at once: the first one takes the right away from the second
    const again = await create(1);
    await join(again, 4, 5);
    const answers = await Promise.all([4, 5].map((playerId) => code(1, 'group-transfer', { groupId: again, playerId })));
    assert.deepEqual(answers.sort(), ['GROUP_FORBIDDEN', 'ok']);
    assert.equal(Object.values(await roles(again)).filter((r) => r === 'leader').length, 1);
  });

  test('nobody is given a sixth group to lead, nor a blocked account the lead', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    for (let i = 0; i < 5; i++) await db.put('groups', { name: `م ${i}`, icon: 1, color: 1, created_by: 2, client_id: randomUUID() });
    for (const g of (await db.all('groups')).filter((x) => Number(x.id) !== groupId)) await seat(Number(g.id), 2, 'leader');
    const r = await api(1, 'group-transfer', { groupId, playerId: 2 });
    assert.deepEqual([r.status, r.body.error], [403, C.GROUP_MSG.cannotLead]);
    await db.set('players', { id: 3 }, { isBlocked: true });
    assert.equal(await code(1, 'group-transfer', { groupId, playerId: 3 }), 'GROUP_NOT_ALLOWED');
  });

  test('banned: out at once, not invited or added again, also after leaving; the others read "removed"', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await say(2, groupId, 'قبل الحظر');
    await ok(1, 'group-ban', { groupId, playerId: 2 });
    await ok(1, 'group-ban', { groupId, playerId: 2 }); // again: nothing new
    assert.equal((await say(2, groupId, 'بعد الحظر')).body.code, 'GROUP_NOT_FOUND');
    assert.equal(await code(2, 'group-info', { groupId }), 'GROUP_NOT_FOUND');
    assert.equal(await code(2, 'group-leave', { groupId }), 'GROUP_NOT_FOUND');
    assert.deepEqual((await ok(2, 'group-list')).groups, []);
    await ok(2, 'group-add-setting', { whoCanAdd: 'friends' });
    assert.equal(await invite(groupId, 2), 'GROUP_NOT_ALLOWED');
    const page = await ok(3, 'group-messages', { groupId });
    assert.deepEqual(page.messages.filter((m: any) => m.kind === 'system').map((m: any) => m.event), ['joined', 'removed']);
    assert.ok(!JSON.stringify([page, await ok(3, 'group-info', { groupId })]).includes('ban'));
    await ok(3, 'group-leave', { groupId });
    await ok(1, 'group-ban', { groupId, playerId: 3 });
    assert.equal(await status(groupId, 3), 'banned');
    assert.equal(await invite(groupId, 3), 'GROUP_NOT_ALLOWED');
    assert.equal(await code(1, 'group-ban', { groupId, playerId: 6 }), 'GROUP_NO_MEMBER');
    assert.equal((await api(1, 'group-ban', { groupId, playerId: 1 })).status, 400);
  });

  test('a group without a leader is put right when it is opened', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.set('group_members', { player_id: 1 }, { status: 'left', role: 'member', ended_at: ago(0), until_seq: 1 });
    assert.equal((await ok(2, 'group-info', { groupId })).role, 'leader');
  });
});

describe('messages', () => {
  test('encrypted, tied to the group and the sender, and never in a log; the private chat does not open them', async () => {
    const groupId = await create();
    await join(groupId, 2);
    const r = await say(1, groupId, '  سر الحلقة\u0007 ');
    assert.deepEqual([r.status, r.body.message.body, r.body.message.mine, r.body.duplicate], [200, 'سر الحلقة', true, false]);
    const stored = JSON.stringify(await db.all('group_messages'));
    assert.ok(!stored.includes('سر الحلقة') && !r.log.includes('سر الحلقة'));
    const row = (await db.all('group_messages')).find((m) => m.kind === 'text')!;
    assert.match(row.body, /^v1:/);
    const { openChat } = await import('../api/_lib/chatCrypto.ts');
    assert.equal(G.openGroup(row.body, groupId, 1), 'سر الحلقة');
    assert.deepEqual([G.openGroup(row.body, groupId + 1, 1), G.openGroup(row.body, groupId, 2), openChat(row.body, 1), openChat(row.body, 'support:1:player')], [null, null, null, null]);
    const page = await ok(2, 'group-messages', { groupId });
    assert.deepEqual(texts(page), ['سر الحلقة']);
    assert.equal(page.players[1].name, 'لاعب 1');
    // Another key: "try again", never the wrong words
    const key = process.env.CHAT_ENCRYPTION_KEY;
    process.env.CHAT_ENCRYPTION_KEY = '12'.repeat(32);
    try { assert.equal((await api(2, 'group-messages', { groupId })).status, 503); } finally { process.env.CHAT_ENCRYPTION_KEY = key; }
  });

  test('1000 characters, a warning that does not stop it, and the same message once', async () => {
    const groupId = await create();
    assert.equal((await say(1, groupId, '\u{1F600}'.repeat(1000))).status, 200);
    for (const bad of ['', '   ', '\u200f', 'ا'.repeat(1001), 7 as any]) assert.equal((await say(1, groupId, bad)).status, 400);
    const warned = await say(1, groupId, 'يا كلب');
    assert.deepEqual([warned.status, warned.body.warning], [200, 'insult']);
    const id = randomUUID();
    const answers = await Promise.all([say(1, groupId, 'مرة', id), say(1, groupId, 'مرة', id)]);
    assert.deepEqual(answers.map((a) => a.body.duplicate).sort(), [false, true]);
    assert.equal(answers[0].body.message.seq, answers[1].body.message.seq);
    const other = await create();
    assert.equal((await say(1, other, 'مرة', id)).status, 400);
    assert.equal((await api(1, 'group-send', { groupId, clientId: 'x', body: 'x' })).status, 400);
  });

  test('the numbers follow one another when many write together', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    const answers = await Promise.all([1, 2, 3, 1, 2, 3].map((id, i) => say(id, groupId, `رسالة ${i}`)));
    assert.ok(answers.every((a) => a.status === 200));
    const seqs = (await db.all('group_messages')).map((m) => Number(m.seq)).sort((a, b) => a - b);
    assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
  });

  test('the rates: 20 in a minute and 300 in an hour for a player in all the groups, 60 in a minute for a group', async () => {
    const [a, b] = [await create(), await create()];
    await join(a, 2, 3, 4);
    for (let i = 0; i < 19; i++) await written(a, 100 + i, 1, ago(5000));
    assert.equal((await say(1, b, 'العشرون')).status, 200);
    assert.equal((await say(1, b, 'زائدة')).body.code, 'GROUP_RATE_LIMIT');
    assert.equal((await say(2, a, 'غيره يكتب')).status, 200);
    for (let i = 0; i < 40; i++) await written(a, 200 + i, 4, ago(5000));
    assert.equal((await say(3, a, 'المجموعة كلها')).body.code, 'GROUP_RATE_LIMIT');
    const c = await create(5);
    for (let i = 0; i < 300; i++) await written(c, 100 + i, 5, ago(10 * 60_000));
    assert.equal((await say(5, c, 'الساعة')).body.code, 'GROUP_RATE_LIMIT');
  });

  test('stopped by the admins of the app, muted, admins only, slow mode', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await invite(groupId, 3);
    const says = async (id: number) => { const r = await say(id, groupId, 'سلام'); return r.status === 200 ? 'ok' : r.body.code; };
    await db.set('group_members', { player_id: 2 }, { write_muted_until: ago(-HOUR) });
    const muted = await say(2, groupId, 'x');
    assert.deepEqual([muted.body.code, Date.parse(muted.body.until) > Date.now()], ['GROUP_MUTED', true]);
    assert.equal((await ok(2, 'group-info', { groupId })).canWrite, false);
    await ok(2, 'group-leave', { groupId });
    assert.equal(await invite(groupId, 2), 'ok');
    assert.equal(await accept(2), 'ok');
    assert.equal(await says(2), 'GROUP_MUTED'); // leaving and coming back does not end it
    await db.set('group_members', { player_id: 2 }, { write_muted_until: ago(HOUR) });
    await db.set('groups', { id: groupId }, { settings: { write: 'admins' } });
    assert.deepEqual([await says(2), await says(1)], ['GROUP_ADMINS_ONLY', 'ok']);
    await db.set('groups', { id: groupId }, { settings: { slow: 30 } });
    assert.deepEqual([await says(2), await says(2), await says(1), await says(1)], ['ok', 'GROUP_SLOW_MODE', 'ok', 'ok']);
    await db.set('groups', { id: groupId }, { suspended_at: ago(0), settings: {} });
    assert.deepEqual([await says(1), await invite(groupId, 4), await accept(3), await code(1, 'group-transfer', { groupId, playerId: 2 })], Array(4).fill('GROUP_SUSPENDED'));
    assert.ok(await inviteOf(3)); // it may start again
    assert.equal((await ok(2, 'group-messages', { groupId })).messages.length > 0, true);
    assert.equal((await ok(2, 'group-list')).groups[0].suspended, true);
    await ok(2, 'group-leave', { groupId });
  });

  test('a member reads from the day they joined, and after coming back from that day; pages; two months', async () => {
    const groupId = await create();
    await say(1, groupId, 'قبل انضمامه');
    await join(groupId, 2);
    await say(1, groupId, 'أمامه');
    assert.deepEqual(texts(await ok(2, 'group-messages', { groupId })), ['أمامه']);
    assert.deepEqual(texts(await ok(2, 'group-messages', { groupId, before: 3 })), []);
    await ok(2, 'group-leave', { groupId });
    await say(1, groupId, 'في غيابه');
    assert.equal(await invite(groupId, 2), 'ok');
    assert.equal(await accept(2), 'ok');
    await say(1, groupId, 'بعد عودته');
    assert.deepEqual(texts(await ok(2, 'group-messages', { groupId })), ['بعد عودته']);
    for (let i = 0; i < 35; i++) await written(groupId, 1000 + i, 1, ago(HOUR));
    const page = await ok(1, 'group-messages', { groupId });
    assert.deepEqual([page.messages.length, page.hasMore, page.messages[0].seq, page.messages.at(-1).seq], [30, true, 1005, 1034]);
    const older = await ok(1, 'group-messages', { groupId, before: 1005 });
    assert.equal(older.messages.at(-1).seq, 1004);
    for (const before of ['x', 0, -1, 1.5]) assert.equal((await api(1, 'group-messages', { groupId, before })).status, 400);
    await written(groupId, 2000, 1, ago(61 * DAY));
    assert.ok(!(await ok(1, 'group-messages', { groupId })).messages.some((m: any) => m.seq === 2000));
  });

  test('a player I blocked: not in the messages, the count or the last message; the leader sees that there was one', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await say(3, groupId, 'من ثلاثة');
    await say(2, groupId, 'من اثنين');
    await db.put('player_blocks', { blocker_id: 3, blocked_id: 2 });
    await db.put('player_blocks', { blocker_id: 1, blocked_id: 2 });
    assert.deepEqual(texts(await ok(3, 'group-messages', { groupId })), ['من ثلاثة']);
    const [mine] = (await ok(3, 'group-list')).groups;
    assert.deepEqual([mine.unread, mine.lastMessage.body], [0, 'من ثلاثة']);
    assert.deepEqual(texts(await ok(2, 'group-messages', { groupId })), ['من ثلاثة', 'من اثنين']); // is not told
    const leads = await ok(1, 'group-messages', { groupId });
    const hidden = leads.messages.find((m: any) => m.senderId === 2);
    assert.deepEqual([hidden.body, hidden.fromBlocked], ['', true]);
    assert.ok(!JSON.stringify(leads).includes('من اثنين'));
    assert.ok(texts(await ok(1, 'group-messages', { groupId, reveal: 1 })).includes('من اثنين'));
    assert.ok(!texts(await ok(3, 'group-messages', { groupId, reveal: 1 })).includes('من اثنين'));
  });

  test('unread: only words of others, to the last read; never back or past the end', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await say(1, groupId, 'أ'); await say(1, groupId, 'ب'); await say(2, groupId, 'ج');
    const unread = async (id: number) => (await ok(id, 'group-list')).groups[0].unread;
    assert.deepEqual([await unread(1), await unread(2)], [1, 2]);
    const seq = (await ok(2, 'group-messages', { groupId })).messages.at(-1).seq;
    await ok(2, 'group-read', { groupId, seq: 9999 });
    await ok(2, 'group-read', { groupId, seq: 1 });
    assert.equal((await ok(2, 'group-messages', { groupId })).myReadSeq, seq);
    assert.equal(await unread(2), 0);
    assert.equal((await api(2, 'group-read', { groupId, seq: 'x' })).status, 400);
    for (let i = 0; i < 120; i++) await written(groupId, 500 + i, 1, ago(HOUR));
    assert.equal(await unread(2), 99);
  });

  test('the list: newest first, a system message last, and nothing of the server\'s own', async () => {
    const [a, b] = [await create(1, { name: 'الأولى' }), await create(1, { name: 'الثانية' })];
    await say(1, a, 'أحدث');
    await db.set('group_messages', { group_id: b }, { created_at: ago(HOUR) });
    const list = await ok(1, 'group-list');
    assert.deepEqual(list.groups.map((g: any) => g.groupId), [a, b]);
    assert.deepEqual([list.groups[1].lastMessage.event, list.groups[0].lastMessage.body, list.groups[0].members], ['created', 'أحدث', 1]);
    const all = JSON.stringify([list, await ok(1, 'group-info', { groupId: a }), await ok(1, 'group-messages', { groupId: a })]);
    // The members alone get the name of the channel, with the messages
    assert.equal((await ok(1, 'group-messages', { groupId: a })).channel, `group-${(await theGroup(a)).live_key}`);
    assert.ok(!JSON.stringify([list, await ok(1, 'group-info', { groupId: a })]).includes((await theGroup(a)).live_key));
    for (const secret of ['live_key', 'client_id', 'v1:', 'password']) assert.ok(!all.includes(secret), secret);
  });
});

describe('for the screens (phase 2)', () => {
  const channels: string[] = [];
  beforeEach(() => { channels.length = 0; proxyDb.channel = (name: string) => ({ send: async (m: any) => { channels.push(name); sent.push(m); } }); });

  test('an empty signal after every change, on the old name when somebody leaves; none for a refusal or a repeat', async () => {
    const g = await create();
    await join(g, 2, 3);
    const name = async () => `group-${(await theGroup(g)).live_key}`;
    const first = await name();
    channels.length = 0; sent = [];
    const clientId = randomUUID();
    await say(1, g, 'سلام', clientId); await say(1, g, 'سلام', clientId); await say(4, g, 'غريب'); await say(1, g, '  ');
    const ofGroup = () => channels.filter((c) => c.startsWith('group-'));
    assert.deepEqual(ofGroup(), [first]);
    assert.deepEqual(sent.filter((m) => m.type), channels.map(() => ({ type: 'broadcast', event: 'changed', payload: {} })), 'nothing in any of them');
    await ok(2, 'group-leave', { groupId: g });
    assert.deepEqual(ofGroup(), [first, first], 'the rest are still listening there');
    const second = await name();
    assert.notEqual(second, first);
    assert.equal((await ok(3, 'group-messages', { groupId: g })).channel, second);
    assert.equal(await code(2, 'group-messages', { groupId: g }), 'GROUP_NOT_FOUND', 'who left does not get the new one');
    await ok(1, 'group-transfer', { groupId: g, playerId: 3 });
    await ok(3, 'group-ban', { groupId: g, playerId: 1 });
    const third = await name();
    await ok(3, 'group-delete', { groupId: g });
    assert.deepEqual(ofGroup().slice(2), [second, second, third]);
  });

  test('a signal that fails stops nothing', async () => {
    const g = await create();
    proxyDb.channel = () => ({ send: async () => { throw new Error('realtime is down'); } });
    assert.equal((await say(1, g, 'سلام')).status, 200);
  });

  test('pinned, muted and hidden: for me only, and a member only', async () => {
    const g = await create();
    await join(g, 2);
    const mine = async (id: number) => { const { pinned, hidden, mutedUntil } = (await ok(id, 'group-list')).groups[0]; return [pinned, hidden, Boolean(mutedUntil)]; };
    assert.ok((await ok(2, 'group-prefs', { groupId: g, pinned: true, hidden: true, mute: '8h' })).mutedUntil);
    assert.deepEqual([await mine(2), await mine(1)], [[true, true, true], [undefined, undefined, false]]);
    await ok(2, 'group-prefs', { groupId: g, mute: 'off', hidden: false });
    assert.deepEqual(await mine(2), [true, undefined, false]);
    for (const bad of [{}, { mute: 'year' }, { mute: 'constructor' }, { pinned: 'yes' }]) assert.equal((await api(2, 'group-prefs', { groupId: g, ...bad })).status, 400);
    assert.equal(await code(3, 'group-prefs', { groupId: g, pinned: true }), 'GROUP_NOT_FOUND');
  });

  test('beside the list of the chats: only when asked for, with the invitations; hidden or failed, the chats stay as they were', async () => {
    const { groupsBeside } = await import('../api/_lib/groups.ts');
    const g = await create();
    await invite(g, 2);
    assert.deepEqual(await groupsBeside(2, false), { groupsVisible: true });
    const beside: any = await groupsBeside(2, true);
    assert.deepEqual([beside.groups.groups, beside.groups.invites], [[], 1]);
    assert.deepEqual(((await groupsBeside(1, true)) as any).groups.groups.map((x: any) => x.groupId), [g]);
    await db.put('player_blocks', { blocker_id: 2, blocked_id: 1 });
    assert.equal(((await groupsBeside(2, true)) as any).groups.invites, 0, 'the count is of what the screen shows');
    await switches(true, false);
    asked = [];
    assert.deepEqual(await groupsBeside(1, true), {});
    assert.deepEqual([...new Set(asked)], ['system_settings']);
    await switches(true, true);
    await db.without43();
    assert.deepEqual(await groupsBeside(1, true), {});
    assert.match(read('api/friends.ts'), /handleChatAction\(action, req, res, async \(me\) => Object\.assign\(\{\}, \.\.\.\(await Promise\.all\(\[groupsBeside\(me, req\.query\.groups === '1'\), imagesBeside\(me\), voiceBeside\(me\)\]\)\)\), forwardToGroup\)/);
  });

  test('a limit is told in its own words', async () => {
    for (let i = 0; i < 3; i++) await create();
    const r = await api(1, 'group-create', { clientId: randomUUID(), name: 'رابعة' });
    assert.deepEqual([r.status, r.body.error], [429, 'يمكنك إنشاء 3 مجموعات في اليوم على الأكثر، حاول غداً']);
  });
});

describe('looking after a group (phase 3, SQL 44)', () => {
  const events = async (groupId: number) => (await db.all('group_messages')).filter((m) => Number(m.group_id) === groupId && m.kind === 'system').sort((a, b) => Number(a.seq) - Number(b.seq)).map((m) => m.event);
  const admin = async (groupId: number, playerId: number) => ok(1, 'group-role', { groupId, playerId, role: 'admin' });

  test('the name, the description and the shape: the leader and the admins, checked like a new group', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await admin(groupId, 2);
    assert.equal(await code(3, 'group-update', { groupId, name: 'اسم العضو' }), 'GROUP_FORBIDDEN');
    await ok(2, 'group-update', { groupId, name: '  حلقة\n العصر ', color: 4 });
    await ok(1, 'group-update', { groupId, description: 'وصف جديد' });
    await ok(1, 'group-update', { groupId, description: 'وصف جديد' }); // nothing new: not told again
    const g = await theGroup(groupId);
    assert.deepEqual([g.name, g.description, g.icon, g.color], ['حلقة العصر', 'وصف جديد', 1, 4]);
    assert.deepEqual((await events(groupId)).slice(-3), ['admin_on', 'renamed', 'edited']);
    for (const wrong of [{ name: 'أ' }, { name: 'أ'.repeat(41) }, { description: 'أ'.repeat(301) }, { icon: 13 }, { icon: null }, { color: '2' }, { name: 'يا كلب' }]) {
      assert.equal((await api(1, 'group-update', { groupId, ...wrong })).status, 400, JSON.stringify(wrong));
    }
    await ok(1, 'group-settings', { groupId, edit: 'leader' });
    assert.deepEqual([await code(2, 'group-update', { groupId, icon: 3 }), await code(2, 'group-settings', { groupId, write: 'admins' }), await code(1, 'group-update', { groupId, icon: 3 })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN', 'ok']);
    assert.deepEqual([(await ok(2, 'group-info', { groupId })).canEdit, (await ok(1, 'group-info', { groupId })).canEdit], [false, true]);
    await db.set('groups', { id: groupId }, { suspended_at: ago(0) });
    assert.equal(await code(1, 'group-update', { groupId, name: 'اسم آخر' }), 'GROUP_SUSPENDED');
  });

  test('the settings: who writes, who adds, the slow mode; two of them for the leader only', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await admin(groupId, 2);
    await befriend(3, 6);
    assert.deepEqual((await ok(2, 'group-info', { groupId })).settings, { write: 'all', add: 'admins', slow: 0, join: 'direct', edit: 'admins', link: 'admins' });
    assert.equal((await ok(3, 'group-info', { groupId })).settings, undefined);
    assert.equal(await code(3, 'group-settings', { groupId, write: 'admins' }), 'GROUP_FORBIDDEN');
    assert.deepEqual((await ok(2, 'group-settings', { groupId, write: 'admins', add: 'all' })).settings, { write: 'admins', add: 'all', slow: 0, join: 'direct', edit: 'admins', link: 'admins' });
    assert.equal((await say(3, groupId, 'سلام')).body.code, 'GROUP_ADMINS_ONLY');
    assert.equal(await invite(groupId, 6, 3), 'ok');
    await ok(2, 'group-settings', { groupId, write: 'all', slow: 60 });
    assert.deepEqual([(await say(3, groupId, 'أولى')).status, (await say(3, groupId, 'ثانية')).body.code, (await say(2, groupId, 'أ')).status, (await say(2, groupId, 'ب')).status], [200, 'GROUP_SLOW_MODE', 200, 200]);
    assert.deepEqual((await events(groupId)).slice(-2), ['write_admins', 'write_all'], 'only who writes is told to the group');
    for (const mine of [{ edit: 'leader' }, { link: 'leader' }, { write: 'all', link: 'admins' }]) assert.equal(await code(2, 'group-settings', { groupId, ...mine }), 'GROUP_FORBIDDEN');
    for (const wrong of [{}, { write: 'nobody' }, { slow: 5 }, { slow: '10' }, { edit: 'member' }, { constructor: 'x' }]) assert.equal((await api(1, 'group-settings', { groupId, ...wrong })).status, 400);
    // The database refuses what the server would not send
    const raw = async (p_patch: any) => (await db.client.rpc('group_settings_set', { p_group: groupId, p_actor: 1, p_patch, p_limits: GROUP_LIMITS })).data.status;
    assert.deepEqual([await raw({ other: 1 }), await raw({ write: 'x' }), await raw({ slow: 7 }), await raw({})], ['invalid', 'invalid', 'invalid', 'invalid']);
  });

  test('the slow mode is told with what is left of it: to a member only, from their own last message here, and beside the refusal', async () => {
    const groupId = await create(); await join(groupId, 2, 3); await admin(groupId, 2);
    const slow = async (id: number, more: Row = {}) => (await ok(id, 'group-messages', { groupId: String(groupId), ...more })).slow;
    assert.equal(await slow(3), undefined);
    await ok(1, 'group-settings', { groupId, slow: 30 });
    assert.deepEqual([await slow(3), await slow(1), await slow(2)], [{ seconds: 30, leftMs: 0 }, undefined, undefined]);
    assert.equal((await say(2, groupId, 'من المشرف')).status, 200); assert.deepEqual(await slow(3), { seconds: 30, leftMs: 0 }, 'not for what others write');
    const first = await say(3, groupId, 'أولى'); assert.equal(first.status, 200);
    const near = (ms: number, want: number) => assert.ok(ms <= want && ms > want - 5000, `${ms} of ${want}`);
    near((await slow(3)).leftMs, 30_000);
    const no = await say(3, groupId, 'ثانية'); assert.deepEqual([no.status, no.body.code, no.body.slow.seconds], [429, 'GROUP_SLOW_MODE', 30]); near(no.body.slow.leftMs, 30_000);
    assert.equal(await slow(3, { before: String(first.body.message.seq + 1) }), undefined, 'with the newest page only');
    await db.set('group_messages', { sender_id: 3 }, { created_at: ago(20_000) }); near((await slow(3)).leftMs, 10_000);
    await ok(1, 'group-settings', { groupId, slow: 10 }); assert.deepEqual(await slow(3), { seconds: 10, leftMs: 0 }, 'over, like in the database'); assert.equal((await say(3, groupId, 'ثالثة')).status, 200);
    await ok(1, 'group-settings', { groupId, slow: 0 }); assert.equal(await slow(3), undefined);
  });
  test('admins: made and unmade by the leader only, five with the leader, never oneself', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4);
    await admin(groupId, 2);
    for (const [as, playerId, role] of [[2, 3, 'admin'], [2, 2, 'member'], [3, 4, 'admin'], [2, 1, 'member']] as const) {
      assert.ok(['GROUP_FORBIDDEN', undefined].includes(await code(as, 'group-role', { groupId, playerId, role })), `${as} ${playerId}`);
    }
    assert.equal((await api(1, 'group-role', { groupId, playerId: 1, role: 'member' })).status, 400, 'the leader passes the lead on, and is not unmade');
    assert.equal((await api(1, 'group-role', { groupId, playerId: 2, role: 'leader' })).status, 400);
    assert.equal(await code(1, 'group-role', { groupId, playerId: 6, role: 'admin' }), 'GROUP_NO_MEMBER');
    await db.set('players', { id: 3 }, { isBlocked: true });
    assert.equal((await api(1, 'group-role', { groupId, playerId: 3, role: 'admin' })).body.error, C.GROUP_MSG.cannotAdmin);
    for (let id = 100; id < 104; id++) { await player(id); await seat(groupId, id); }
    // Two seats are left and four are asked for at once
    const answers = await Promise.all([100, 101, 102, 103].map((playerId) => code(1, 'group-role', { groupId, playerId, role: 'admin' })));
    assert.deepEqual(answers.sort(), ['GROUP_STAFF_FULL', 'ok', 'ok', 'ok']);
    assert.deepEqual(Object.values(await roles(groupId)).filter((r) => r !== 'member').length, GROUP_LIMITS.maxStaff);
    await ok(1, 'group-role', { groupId, playerId: 2, role: 'member' });
    assert.equal((await roles(groupId))[2], 'member');
    assert.equal((await events(groupId)).at(-1), 'admin_off');
    assert.equal(await code(2, 'group-update', { groupId, name: 'لم يعد مشرفاً' }), 'GROUP_FORBIDDEN');
  });

  test('removing: the leader anybody, an admin the members only; nobody the leader or oneself; the channel changes', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4, 5);
    await admin(groupId, 2); await admin(groupId, 3);
    const key = (await theGroup(groupId)).live_key;
    assert.deepEqual([await code(2, 'group-remove', { groupId, playerId: 1 }), await code(2, 'group-remove', { groupId, playerId: 3 }), await code(4, 'group-remove', { groupId, playerId: 5 }), await code(6, 'group-remove', { groupId, playerId: 5 })],
      ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN', 'GROUP_FORBIDDEN', 'GROUP_NOT_FOUND']);
    for (const as of [1, 2]) assert.equal((await api(as, 'group-remove', { groupId, playerId: as })).status, 400);
    assert.equal((await theGroup(groupId)).live_key, key, 'a refusal changes nothing');
    await ok(2, 'group-remove', { groupId, playerId: 4 });
    const second = (await theGroup(groupId)).live_key;
    await ok(1, 'group-remove', { groupId, playerId: 3 });
    assert.equal(new Set([key, second, (await theGroup(groupId)).live_key]).size, 3);
    assert.deepEqual(await roles(groupId), { 1: 'leader', 2: 'admin', 5: 'member' });
    assert.equal(await code(4, 'group-messages', { groupId }), 'GROUP_NOT_FOUND');
    assert.equal(await code(1, 'group-remove', { groupId, playerId: 4 }), 'ok', 'again: nothing new');
    assert.equal((await events(groupId)).filter((e) => e === 'removed').length, 2);
    // Removed is not banned: they can be asked again, and are always asked
    await ok(4, 'group-add-setting', { whoCanAdd: 'friends' });
    assert.deepEqual((await ok(1, 'group-invite', { groupId, playerId: 4 })).invited, true);
  });

  test('muting: hours or none, told to nobody but the admins; an admin mutes members only', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4);
    await admin(groupId, 2); await admin(groupId, 3);
    const seq = Number((await theGroup(groupId)).last_seq);
    assert.deepEqual([await code(2, 'group-mute-member', { groupId, playerId: 3, hours: 1 }), await code(2, 'group-mute-member', { groupId, playerId: 1, hours: 1 }), await code(4, 'group-mute-member', { groupId, playerId: 2, hours: 1 })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN', 'GROUP_FORBIDDEN']);
    await ok(2, 'group-mute-member', { groupId, playerId: 4, hours: 8 });
    await ok(1, 'group-mute-member', { groupId, playerId: 3, hours: 1 });
    assert.deepEqual([(await say(4, groupId, 'سلام')).body.code, (await say(3, groupId, 'سلام')).body.code], ['GROUP_MUTED', 'GROUP_MUTED']);
    const muted = async (as: number) => (await ok(as, 'group-info', { groupId })).members.filter((m: any) => m.mutedUntil).map((m: any) => m.player.id).sort();
    assert.deepEqual([await muted(1), await muted(4)], [[3, 4], []]);
    assert.ok((await ok(4, 'group-info', { groupId })).writeMutedUntil);
    await ok(2, 'group-mute-member', { groupId, playerId: 4, hours: 0 });
    assert.equal((await say(4, groupId, 'سلام')).status, 200);
    assert.equal(Number((await theGroup(groupId)).last_seq), seq + 1, 'no message of the system');
    for (const hours of [-1, 2, '8', undefined]) assert.equal((await api(1, 'group-mute-member', { groupId, playerId: 4, hours })).status, 400);
  });

  test('the banned: seen and forgiven by the admins, and then asked again like anybody', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await ok(1, 'group-ban', { groupId, playerId: 2 });
    assert.deepEqual((await ok(1, 'group-banned', { groupId })).banned.map((p: any) => p.id), [2]);
    assert.deepEqual([await code(3, 'group-banned', { groupId }), await code(3, 'group-unban', { groupId, playerId: 2 }), await code(1, 'group-unban', { groupId, playerId: 3 })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN', 'GROUP_NO_MEMBER']);
    assert.equal(await invite(groupId, 2), 'GROUP_NOT_ALLOWED');
    await ok(1, 'group-unban', { groupId, playerId: 2 });
    assert.equal(await status(groupId, 2), 'removed');
    assert.equal(await invite(groupId, 2), 'ok');
  });

  test('deleting: the leader only; the link and the requests end with it', async () => {
    await links(true);
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    await join(groupId, 2, 3);
    await admin(groupId, 2);
    const { token: t } = (await ok(1, 'group-link-new', { groupId })).link;
    await ok(6, 'group-join', { token: t });
    assert.deepEqual([await code(2, 'group-delete', { groupId }), await code(3, 'group-delete', { groupId })], ['GROUP_FORBIDDEN', 'GROUP_FORBIDDEN']);
    const requestId = (await ok(1, 'group-requests', { groupId })).requests[0].requestId;
    await ok(1, 'group-delete', { groupId });
    assert.deepEqual([await code(4, 'group-join', { token: t }), await code(1, 'group-request-answer', { requestId, accept: true }), await code(2, 'group-info', { groupId })], ['GROUP_BAD_LINK', 'GROUP_REQUEST_GONE', 'GROUP_NOT_FOUND']);
  });

  test('60 changes in an hour; before SQL 44 only these routes fail, and quietly for the list', async () => {
    const groupId = await create();
    for (let i = 0; i < GROUP_LIMITS.changesPerHour; i++) await db.put('group_events', { kind: 'update', actor_id: 1 });
    assert.equal(await code(1, 'group-update', { groupId, name: 'اسم جديد' }), 'GROUP_RATE_LIMIT');
    await links(true);
    await db.without44();
    for (const action of NEEDS_44) { const r = await api(1, action, { ...EVERY[action], groupId }); assert.deepEqual([r.status, r.body.code], [503, 'GROUPS_UNAVAILABLE'], action); }
    assert.equal((await ok(1, 'group-list')).groups.length, 1);
    assert.equal((await ok(1, 'group-info', { groupId })).requests, 0);
    assert.deepEqual((await safety.purgeOldGroups(proxyDb)).failed, []);
  });
});

describe('the invitation link (phase 3, SQL 44)', () => {
  beforeEach(async () => { await links(true); });
  const link = async (groupId: number, more: Row = {}): Promise<string> => (await ok(1, 'group-link-new', { groupId, ...more })).link.token;
  const ask = (as: number, t: string) => code(as, 'group-join', { token: t });
  /** The link makes requests, and lets nobody in. */
  const approve = (groupId: number, as = 1) => ok(as, 'group-settings', { groupId, join: 'approve' });
  const requests = async (groupId: number, as = 1) => (await ok(as, 'group-requests', { groupId })).requests;
  const answer = async (groupId: number, playerId: number, accept: boolean, as = 1) => code(as, 'group-request-answer', { requestId: (await requests(groupId)).find((r: any) => r.player.id === playerId)?.requestId ?? 9999, accept });

  test('off: every route of the link is refused, nothing of it is asked for or shown, and the groups go on', async () => {
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    const t = await link(groupId);
    await ask(6, t);
    for (const value of [false, 'true', null]) {
      await links(value);
      asked = [];
      for (const [action, input] of Object.entries(EVERY).filter(([a]) => /link|join|request/.test(a))) {
        const r = await api(1, action, { ...input, groupId, token: t });
        assert.deepEqual([r.status, r.body.code, r.log], [403, 'GROUP_LINKS_OFF', ''], action);
      }
      assert.deepEqual([...new Set(asked)], ['system_settings']);
      const info = await ok(1, 'group-info', { groupId });
      const { groupsBeside } = await import('../api/_lib/groups.ts');
      const list: any = await groupsBeside(1, true);
      assert.deepEqual([info.canLink, info.requests, list.groupLinks, list.groups.groups[0].requests], [undefined, undefined, undefined, undefined]);
      assert.ok(!asked.includes('group_links') && !asked.includes('group_join_requests'));
    }
  });

  test('saved as a hash and a sealed copy; the admins see it again, a member never; nothing of it in a log', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    assert.equal((await ok(1, 'group-link', { groupId })).link, null);
    const t = await link(groupId);
    assert.match(t, /^[\w-]{32}$/);
    const [row] = await db.all('group_links');
    assert.ok(!JSON.stringify(await db.all('group_links')).includes(t));
    assert.match(row.token_hash, /^[0-9a-f]{64}$/);
    assert.equal((await ok(1, 'group-link', { groupId })).link.token, t);
    assert.ok(Math.abs(Date.parse(row.expires_at) - Date.now() - 7 * DAY) < 60_000, 'a week unless told otherwise');
    for (const action of ['group-link', 'group-link-new', 'group-link-stop', 'group-requests']) assert.equal(await code(3, action, { groupId }), 'GROUP_FORBIDDEN', action);
    await ok(1, 'group-role', { groupId, playerId: 2, role: 'admin' });
    assert.equal((await ok(2, 'group-link', { groupId })).link.token, t);
    await ok(1, 'group-settings', { groupId, link: 'leader' });
    for (const action of ['group-link', 'group-link-new', 'group-link-stop', 'group-requests']) assert.equal(await code(2, action, { groupId }), 'GROUP_FORBIDDEN', action);
    assert.equal((await ok(2, 'group-info', { groupId })).canLink, undefined);
    for (const days of [2, '7', 0]) assert.equal((await api(1, 'group-link-new', { groupId, days })).status, 400);
    const real = db.client;
    db.client = { from: real.from, rpc: async (n: string, a: any) => (n === 'group_link_use' ? { data: null, error: { code: '57014' } } : real.rpc(n, a)) };
    const failed = await api(6, 'group-join', { token: t });
    assert.deepEqual([failed.status, failed.log.includes(t)], [503, false]);
  });

  test('it lets in at once: a member with one message of the system, a new list, and never twice', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await say(1, groupId, 'قبل انضمامه');
    const t = await link(groupId);
    const look = await ok(6, 'group-link-preview', { token: t });
    assert.deepEqual([look.status, look.direct, look.group.members], ['open', true, 2]);
    assert.equal(await status(groupId, 6), undefined, 'looking is not joining');
    const both = await Promise.all([ok(6, 'group-join', { token: t }), ok(6, 'group-join', { token: t })]);
    assert.deepEqual(both, [{ status: 'member', groupId }, { status: 'member', groupId }]);
    assert.equal((await roles(groupId))[6], 'member');
    assert.equal((await db.all('group_join_requests')).length, 0);
    assert.deepEqual((await ok(6, 'group-messages', { groupId })).messages.map((m: any) => m.event), ['joined'], 'from the day they joined');
    // Left by themselves: back at once. Removed: only with an answer, though the group asks for none
    await ok(6, 'group-leave', { groupId });
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'member');
    await ok(1, 'group-remove', { groupId, playerId: 6 });
    assert.equal((await ok(6, 'group-link-preview', { token: t })).direct, undefined);
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'requested');
    assert.equal(await status(groupId, 6), 'removed');
    assert.equal((await requests(groupId))[0].wasRemoved, true);
  });

  test('at once or after approval: who may have the link chooses; a request from before is let in at once after', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await ok(1, 'group-role', { groupId, playerId: 2, role: 'admin' });
    assert.equal((await ok(1, 'group-info', { groupId })).settings.join, 'direct');
    assert.equal(await code(3, 'group-settings', { groupId, join: 'approve' }), 'GROUP_FORBIDDEN');
    await approve(groupId, 2);
    const t = await link(groupId);
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'requested');
    // The right over the link is the one that counts, not the one over the settings
    await ok(1, 'group-settings', { groupId, edit: 'leader' });
    assert.equal(await code(2, 'group-settings', { groupId, join: 'direct' }), 'ok');
    assert.equal(await code(2, 'group-settings', { groupId, join: 'approve', write: 'admins' }), 'GROUP_FORBIDDEN');
    await ok(1, 'group-settings', { groupId, edit: 'admins', link: 'leader' });
    for (const input of [{ join: 'approve' }, { join: 'approve', slow: 10 }]) assert.equal(await code(2, 'group-settings', { groupId, ...input }), 'GROUP_FORBIDDEN');
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'member');
    assert.deepEqual([await requests(groupId), (await db.all('group_join_requests'))[0].status], [[], 'accepted']);
    assert.equal((await api(1, 'group-settings', { groupId, join: 'open' })).status, 400);
    await links(false);
    assert.equal(await code(1, 'group-settings', { groupId, join: 'approve' }), 'GROUP_LINKS_OFF');
  });

  test('40 players by one link at once: 30 members', async () => {
    const groupId = await create();
    const t = await link(groupId);
    const ids = Array.from({ length: 40 }, (_, i) => 100 + i);
    for (const id of ids) { await player(id); token[id] = (await S.issuePlayerSession(id)).token; }
    const answers = await Promise.all(ids.map((id) => ask(id, t)));
    assert.deepEqual([answers.filter((a) => a === 'ok').length, answers.filter((a) => a === 'GROUP_FULL').length], [29, 11]);
    assert.equal(Object.keys(await roles(groupId)).length, GROUP_LIMITS.maxMembers);
  });

  test('after approval: a request, and a member only when an admin accepts', async () => {
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    await join(groupId, 2, 3);
    const t = await link(groupId);
    // 6 is nobody's friend here
    const look = await ok(6, 'group-link-preview', { token: t });
    assert.deepEqual(look, { status: 'open', group: { name: 'حلقة الفجر', description: '', icon: 1, color: 1, members: 3 } });
    assert.equal((await db.all('group_join_requests')).length, 0);
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'requested');
    assert.equal((await ok(6, 'group-join', { token: t })).status, 'requested');
    assert.equal((await db.all('group_join_requests')).length, 1);
    assert.equal(await code(6, 'group-info', { groupId }), 'GROUP_NOT_FOUND');
    assert.deepEqual([(await ok(1, 'group-info', { groupId })).requests, (await ok(1, 'group-list')).groups[0].requests, (await ok(3, 'group-list')).groups[0].requests], [1, 1, undefined]);
    const [r] = await requests(groupId);
    assert.deepEqual([r.player.id, r.wasRemoved], [6, undefined]);
    for (const as of [3, 6, 4]) assert.ok(['GROUP_FORBIDDEN', 'GROUP_REQUEST_GONE', 'GROUP_NOT_FOUND'].includes(await code(as, 'group-request-answer', { requestId: r.requestId, accept: true })));
    assert.equal(await code(4, 'group-request-answer', { requestId: r.requestId, accept: true }), await code(4, 'group-request-answer', { requestId: 9999, accept: true }), 'who is not in the group learns nothing of a request');
    await ok(1, 'group-request-answer', { requestId: r.requestId, accept: true });
    await ok(1, 'group-request-answer', { requestId: r.requestId, accept: true });
    assert.equal((await roles(groupId))[6], 'member');
    assert.equal((await ok(6, 'group-messages', { groupId })).messages.length, 1, 'from the day they joined');
    assert.deepEqual(await ok(6, 'group-join', { token: t }), { status: 'member', groupId });
    assert.equal(await code(1, 'group-request-answer', { requestId: r.requestId, accept: false }), 'GROUP_REQUEST_GONE');
  });

  test('stopped, renewed, old, wrong: dead at once, and all the same answer', async () => {
    const groupId = await create();
    const first = await link(groupId);
    const second = await link(groupId, { days: 1 });
    const said = async (t: any) => { const r = await api(6, 'group-link-preview', { token: t }); return [r.status, r.body]; };
    const wrong = await said('A'.repeat(32));
    assert.deepEqual(wrong, [410, { code: 'GROUP_BAD_LINK', error: 'الرابط غير صالح' }]);
    for (const t of [first, 'short', undefined, { a: 1 }]) assert.deepEqual(await said(t), wrong);
    assert.equal((await said(second))[0], 200);
    assert.equal((await db.all('group_links')).filter((l) => !l.revoked_at).length, 1);
    await ok(1, 'group-link-stop', { groupId });
    await ok(1, 'group-link-stop', { groupId });
    assert.deepEqual(await said(second), wrong);
    assert.equal((await ok(1, 'group-link', { groupId })).link, null);
    assert.ok((await db.all('group_links')).every((l) => l.token_sealed === null), 'the copy goes with it');
    const third = await link(groupId, { days: null });
    const live = (await db.all('group_links')).find((l) => !l.revoked_at)!;
    assert.equal(live.expires_at, null);
    await db.set('group_links', { id: live.id }, { expires_at: ago(1000) });
    assert.deepEqual(await said(third), wrong);
    assert.equal((await ok(1, 'group-link', { groupId })).link, null);
    // Two renewals at once: one link lives
    await Promise.all([link(groupId), link(groupId)]);
    assert.equal((await db.all('group_links')).filter((l) => !l.revoked_at).length, 1);
  });

  test('banned, blocked by an admin, refused, stopped by the app: "not valid". Removed: a request like any other, and marked', async () => {
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    await join(groupId, 2, 3, 4);
    await ok(1, 'group-role', { groupId, playerId: 2, role: 'admin' });
    const t = await link(groupId);
    await ok(1, 'group-remove', { groupId, playerId: 3 });
    await ok(1, 'group-ban', { groupId, playerId: 4 });
    assert.equal(await ask(4, t), 'GROUP_BAD_LINK');
    assert.equal(await ask(3, t), 'ok');
    assert.equal(await status(groupId, 3), 'removed', 'not back by the link alone');
    assert.equal((await requests(groupId))[0].wasRemoved, true);
    await db.put('player_blocks', { blocker_id: 6, blocked_id: 2 });
    assert.equal(await ask(6, t), 'GROUP_BAD_LINK', 'a block with an admin, either way');
    // Banned after asking: the request is not shown, and not accepted by who still has its number
    const { requestId } = (await requests(groupId))[0];
    await ok(1, 'group-ban', { groupId, playerId: 3 });
    assert.deepEqual(await requests(groupId), []);
    assert.equal(await code(1, 'group-request-answer', { requestId, accept: true }), 'GROUP_REQUEST_GONE');
    assert.equal(await status(groupId, 3), 'banned');
    assert.equal(await ask(5, t), 'ok');
    assert.equal(await answer(groupId, 5, false), 'ok');
    assert.equal(await ask(5, t), 'GROUP_BAD_LINK');
    await db.set('group_join_requests', { player_id: 5 }, { answered_at: ago(8 * DAY) });
    assert.equal(await ask(5, t), 'ok', 'once more after a week');
    await db.set('groups', { id: groupId }, { suspended_at: ago(0) });
    await db.put('players', { id: 50, name: 'جديد', username: 'p50', uniquePlayerId: 'MT-0050', isBlocked: false, createdAt: ago(DAY) });
    token[50] = (await S.issuePlayerSession(50)).token;
    assert.equal(await ask(50, t), 'GROUP_BAD_LINK');
    assert.equal(await code(1, 'group-link-stop', { groupId }), 'ok', 'a link can always be stopped');
  });

  test('30 members whatever comes together: 40 requests accepted at once, with an invitation and a direct addition', async () => {
    const groupId = await create();
    await ok(1, 'group-invite', { groupId, playerId: 2 });
    const invited = await inviteOf(2);
    await ok(3, 'group-add-setting', { whoCanAdd: 'friends' });
    const l = await link(groupId);
    for (let id = 100; id < 140; id++) { await player(id); await db.put('group_join_requests', { group_id: groupId, player_id: id, expires_at: ago(-DAY) }); }
    const waiting = await requests(groupId);
    assert.equal(waiting.length, 40);
    const answers = await Promise.all([
      ...waiting.map((r: any) => code(1, 'group-request-answer', { requestId: r.requestId, accept: true })),
      code(2, 'group-invite-answer', { inviteId: invited, accept: true }), code(1, 'group-invite', { groupId, playerId: 3 }),
    ]);
    assert.equal(answers.filter((a) => a === 'ok').length, 29);
    assert.deepEqual([...new Set(answers.filter((a) => a !== 'ok'))], ['GROUP_FULL']);
    assert.equal(Object.keys(await roles(groupId)).length, GROUP_LIMITS.maxMembers);
    assert.equal(await code(6, 'group-link-preview', { token: l }), 'GROUP_FULL');
    assert.equal((await requests(groupId)).length > 0, true, 'who did not fit still waits');
  });

  test('40 invitations at once: 30 go, and no more', async () => {
    const groupId = await create();
    for (let id = 100; id < 140; id++) { await player(id); await befriend(1, id); }
    const answers = await Promise.all(Array.from({ length: 40 }, (_, i) => invite(groupId, 100 + i)));
    assert.deepEqual([answers.filter((a) => a === 'ok').length, answers.filter((a) => a === 'GROUP_RATE_LIMIT').length], [30, 10]);
    assert.equal((await db.all('group_invites')).length, GROUP_LIMITS.invitesPerDay);
  });

  test('two admins answer one request together: one answer counts, one membership', async () => {
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    await join(groupId, 2);
    await ok(1, 'group-role', { groupId, playerId: 2, role: 'admin' });
    await ask(6, await link(groupId));
    const { requestId } = (await requests(groupId))[0];
    const answers = await Promise.all([code(1, 'group-request-answer', { requestId, accept: true }), code(2, 'group-request-answer', { requestId, accept: false })]);
    assert.deepEqual(answers.sort(), ['GROUP_REQUEST_GONE', 'ok']);
    const joined = (await db.all('group_messages')).filter((m) => m.event === 'joined' && m.target_id === 6).length;
    assert.equal(joined, (await roles(groupId))[6] ? 1 : 0);
  });

  test('10 tries in ten minutes and 30 in a day, right or wrong; 10 new links in a day; 20 groups', async () => {
    const groupId = await create();
    await ok(1, 'group-settings', { groupId, join: 'approve' });
    const t = await link(groupId);
    for (let i = 0; i < 9; i++) await code(6, 'group-link-preview', { token: 'B'.repeat(32) });
    assert.equal(await ask(6, t), 'ok');
    const many = await api(6, 'group-link-preview', { token: t });
    assert.deepEqual([many.body.code, many.body.error], ['GROUP_RATE_LIMIT', C.GROUP_MSG.linkTries]);
    await db.set('group_events', { kind: 'link_try' }, { created_at: ago(HOUR) });
    for (let i = 0; i < 19; i++) await db.put('group_events', { kind: 'link_try', actor_id: 6, created_at: ago(HOUR) });
    assert.equal(await ask(6, t), 'ok');
    assert.equal(await ask(6, t), 'GROUP_RATE_LIMIT');
    for (let i = 1; i < 10; i++) await link(groupId);
    assert.equal((await api(1, 'group-link-new', { groupId })).body.error, C.GROUP_MSG.linkRate);
    const last = (await ok(1, 'group-link', { groupId })).link.token;
    for (let i = 0; i < 20; i++) await db.put('groups', { name: `م ${i}`, icon: 1, color: 1, created_by: 3, client_id: randomUUID() });
    for (const g of (await db.all('groups')).filter((x) => Number(x.id) !== groupId)) for (const id of [4, 5]) await seat(Number(g.id), id);
    assert.equal(await ask(4, last), 'GROUP_JOINED_MAX', 'told to them');
    await db.put('group_join_requests', { group_id: groupId, player_id: 5, expires_at: ago(-DAY) });
    assert.equal(await answer(groupId, 5, true), 'GROUP_NOT_ALLOWED', 'and hidden from who accepts');
  });

  test('the daily job: ended requests and links after 30 days, events after 90, nothing newer', async () => {
    const groupId = await create();
    for (const [n, expires, revoked] of [[1, ago(31 * DAY), null], [2, ago(29 * DAY), ago(29 * DAY)], [3, null, ago(31 * DAY)]] as const) {
      await db.put('group_links', { group_id: groupId, token_hash: String(n).repeat(64), token_sealed: revoked ? null : (await import('../api/_lib/chatCrypto.ts')).sealChat('x', 1), expires_at: expires, revoked_at: revoked });
    }
    for (const [id, expires] of [[2, 31], [3, 29], [4, -1]] as const) await db.put('group_join_requests', { group_id: groupId, player_id: id, expires_at: ago(expires * DAY) });
    await db.put('group_events', { kind: 'link_try', actor_id: 6, created_at: ago(91 * DAY) });
    await db.put('group_events', { kind: 'link_try', actor_id: 5, created_at: ago(89 * DAY) });
    assert.deepEqual((await safety.purgeOldGroups(proxyDb)).failed, []);
    assert.deepEqual((await db.all('group_links')).map((l) => l.token_hash[0]), ['2']);
    assert.deepEqual((await db.all('group_join_requests')).map((r) => r.player_id).sort(), [3, 4]);
    assert.deepEqual((await db.all('group_events')).filter((e) => e.kind === 'link_try').map((e) => e.actor_id), [5]);
  });
});

describe('one message (phase 4, SQL 46)', () => {
  /** 1 leads, 2 and 4 are admins, 3 and 5 members. Messages 11 to 15 are of the player with that last digit. */
  const five = async (more: Row = {}) => {
    const g = await create();
    for (const [id, role] of [[2, 'admin'], [3, 'member'], [4, 'admin'], [5, 'member']] as const) await seat(g, id, role);
    for (const id of [1, 2, 3, 4, 5]) await written(g, 10 + id, id, ago(MIN));
    await db.set('groups', { id: g }, { last_seq: 15, ...more });
    return g;
  };
  const MIN = 60_000;
  const page = async (as: number, groupId: number, more: Row = {}) => ok(as, 'group-messages', { groupId, ...more });
  const at = async (as: number, groupId: number, seq: number) => (await page(as, groupId)).messages.find((m: any) => m.seq === seq);
  const react = (as: number, groupId: number, seq: number, reaction: any) => code(as, 'group-react', { groupId, seq, reaction });
  const pin = (as: number, groupId: number, seq: number, pinned: any = true) => code(as, 'group-pin-message', { groupId, seq, pinned });
  const erase = (as: number, groupId: number, seq: number) => code(as, 'group-delete-for-all', { groupId, seq });
  const signals = () => sent.filter((m) => m.event === 'changed').length;
  const reply = (as: number, groupId: number, body: string, replyTo: any, clientId = randomUUID()) => api(as, 'group-send', { groupId, clientId, body, replyTo });

  test('an answer: the quote is read for each player, and goes when it was deleted, hidden or of a blocked player', async () => {
    const g = await five();
    const clientId = randomUUID();
    const first = (await reply(3, g, 'وأنا', 12, clientId)).body;
    assert.deepEqual(first.message.replyTo, { seq: 12, senderId: 2, mine: false, body: 'رسالة 12' });
    const again = (await reply(3, g, 'وأنا', 12, clientId)).body;
    assert.deepEqual([again.duplicate, again.message], [true, first.message], 'sent twice: one message, with its quote');
    assert.equal((await at(2, g, first.message.seq)).replyTo.mine, true);
    const gone = { seq: 12, mine: false, body: '', missing: true };
    await db.put('player_blocks', { blocker_id: 5, blocked_id: 2 });
    assert.deepEqual((await at(5, g, first.message.seq)).replyTo, gone);
    await ok(4, 'group-delete-for-me', { groupId: g, seq: 12 });
    assert.deepEqual((await at(4, g, first.message.seq)).replyTo, gone);
    await ok(2, 'group-delete-for-all', { groupId: g, seq: 12 });
    assert.deepEqual((await at(1, g, first.message.seq)).replyTo, gone);
    // Not one this player can see: saved without a quote, like the private chat
    for (const bad of [12, 1, 999, 'x', -1, null]) assert.equal((await reply(3, g, 'رد', bad)).body.message.replyTo, undefined, String(bad));
    const other = await create(2);
    assert.equal((await reply(2, other, 'رد', 12)).body.message.replyTo, undefined, 'a number of another group');
  });

  test('an answer, a verse and a forwarded message are refused like any other: muted, admins only, slow, suspended', async () => {
    const g = await five();
    const elsewhere = await create(3);
    const from = (await say(3, elsewhere, 'من هناك')).body.message.seq;
    const tries = async (as: number) => [
      (await reply(as, g, 'رد', 11)).body.code ?? 'ok', await code(as, 'group-send', { groupId: g, clientId: randomUUID(), ayah: { surah: 2, ayah: 255 } }),
      ...(as === 3 ? [(await ok(3, 'group-forward', { groupId: elsewhere, seq: from, to: [{ groupId: g, clientId: randomUUID() }] })).results[0].code ?? 'ok'] : []),
    ];
    const all = (c: string) => [c, c, c];
    await db.set('group_members', { group_id: g, player_id: 3 }, { write_muted_until: ago(-HOUR) });
    assert.deepEqual(await tries(3), all('GROUP_MUTED'));
    await db.set('group_members', { group_id: g, player_id: 3 }, { write_muted_until: null });
    await db.set('groups', { id: g }, { settings: { write: 'admins' } });
    assert.deepEqual([await tries(3), await tries(2), await tries(1)], [all('GROUP_ADMINS_ONLY'), ['ok', 'ok'], ['ok', 'ok']]);
    await db.set('groups', { id: g }, { settings: { slow: 60 } });
    await db.set('group_messages', { group_id: g, sender_id: 3 }, { created_at: ago(30_000) });
    assert.deepEqual([await tries(3), await tries(2)], [all('GROUP_SLOW_MODE'), ['ok', 'ok']]);
    await db.set('groups', { id: g }, { settings: {}, suspended_at: ago(0) });
    assert.deepEqual([await tries(3), await tries(1)], [all('GROUP_SUSPENDED'), ['GROUP_SUSPENDED', 'GROUP_SUSPENDED']]);
  });

  test('a verse: two numbers inside the encrypted text, and its words come from the device', async () => {
    const g = await five();
    const { message } = await ok(3, 'group-send', { groupId: g, clientId: randomUUID(), ayah: { surah: 2, ayah: 255 }, replyTo: 11 });
    assert.deepEqual([message.ayah, message.body, message.replyTo.seq], [{ surah: 2, ayah: 255 }, 'آية سورة البقرة رقم 255', 11]);
    assert.match((await db.all('group_messages')).find((m) => Number(m.seq) === message.seq)!.body, /^v1:/);
    const leaf = (await ok(3, 'group-send', { groupId: g, clientId: randomUUID(), page: 255 })).message;
    assert.deepEqual([leaf.page, leaf.body, leaf.ayah], [255, 'صفحة 255 من المصحف', undefined]);
    for (const bad of [{ page: 605 }, { page: '5' }, { page: null }, { page: 5, body: 'نص' }, { ayah: { surah: 2, ayah: 287 } }, { ayah: null }, { ayah: { surah: '2', ayah: 1 } }, { ayah: { surah: 2, ayah: 1 }, body: 'نص' }]) {
      assert.equal((await api(3, 'group-send', { groupId: g, clientId: randomUUID(), ...bad })).status, 400, JSON.stringify(bad));
    }
  });

  test('reactions: every role, also who is muted or may not write; one each, changed, taken back', async () => {
    const g = await five({ settings: { write: 'admins' } });
    await db.set('group_members', { group_id: g, player_id: 3 }, { write_muted_until: ago(-HOUR) });
    for (const id of [1, 2, 3]) assert.equal(await react(id, g, 15, 1), 'ok');
    assert.equal(await react(5, g, 15, 4), 'ok', 'my own');
    const m = await at(3, g, 15);
    assert.deepEqual([m.reactions, m.reaction], [[{ n: 1, count: 3 }, { n: 4, count: 1 }], 1]);
    assert.ok(!('reaction' in (await at(4, g, 15))));
    sent = [];
    assert.equal(await react(3, g, 15, 4), 'ok');
    assert.equal(await react(3, g, 15, 4), 'ok'); // the same again: nobody is told
    assert.equal(signals(), 1);
    assert.deepEqual((await at(3, g, 15)).reactions, [{ n: 1, count: 2 }, { n: 4, count: 2 }]);
    assert.equal(await react(3, g, 15, 0), 'ok');
    assert.equal((await db.all('group_reactions')).length, 3);
    // From a player I blocked: not counted
    await db.put('player_blocks', { blocker_id: 4, blocked_id: 1 });
    assert.deepEqual((await at(4, g, 15)).reactions, [{ n: 1, count: 1 }, { n: 4, count: 1 }]);
    for (const bad of [7, -1, 1.5, '1', null, undefined]) assert.equal((await api(3, 'group-react', { groupId: g, seq: 15, reaction: bad })).status, 400, String(bad));
    assert.deepEqual([await react(6, g, 15, 1), await react(3, g, 1, 1), await react(3, g, 99, 1)], ['GROUP_NOT_FOUND', 'GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE'], 'an outsider, a system message, none');
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.deepEqual([await react(1, g, 15, 2), await react(3, g, 15, 2)], ['GROUP_SUSPENDED', 'GROUP_SUSPENDED']);
  });

  test('deleting for all: who may delete whose', async () => {
    // By: 1 the leader, 2 an admin, 3 a member. Of: 1 the leader, 2 and 4 admins, 3 and 5 members
    const [yes, no] = ['ok', 'GROUP_FORBIDDEN'];
    const table: Record<number, string[]> = { 1: [yes, yes, yes, yes, yes], 2: [no, yes, yes, no, yes], 3: [no, no, yes, no, no] };
    for (const [by, answers] of Object.entries(table)) {
      await db.set('group_events', { kind: 'create' }, { created_at: ago(2 * DAY) });
      const g = await five();
      for (const [i, expected] of answers.entries()) assert.equal(await erase(Number(by), g, 11 + i), expected, `${by} -> ${i + 1}`);
      const left = (await db.all('group_messages')).filter((m) => Number(m.group_id) === g && m.kind === 'text');
      assert.deepEqual(left.filter((m) => m.body === null).map((m) => [Number(m.seq), m.deleted_by_admin]).sort(), answers.flatMap((a, i) => (a === yes ? [[11 + i, i + 1 !== Number(by)]] : [])));
    }
    const g = Number((await db.all('groups')).at(-1)!.id);
    assert.equal(await erase(6, g, 11), 'GROUP_NOT_FOUND');
    // Who left is like a member
    await ok(4, 'group-leave', { groupId: g });
    assert.equal(await erase(2, g, 14), 'ok');
  });

  test('deleting for all: my own within an hour, others at any time; nothing in a suspended group', async () => {
    const g = await five();
    await db.set('group_messages', { group_id: g, kind: 'text' }, { created_at: ago(2 * HOUR) });
    assert.deepEqual([await erase(3, g, 13), await erase(2, g, 12), await erase(2, g, 13), await erase(1, g, 11), await erase(1, g, 12)], ['GROUP_TOO_LATE', 'GROUP_TOO_LATE', 'ok', 'ok', 'ok']);
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.deepEqual([await erase(1, g, 15), await erase(5, g, 15)], ['GROUP_SUSPENDED', 'GROUP_SUSPENDED']);
  });

  test('deleted: no text, quote, pin or reaction left; the encrypted copy is kept 72 hours and no route answers it', async () => {
    const g = await five();
    await react(5, g, 13, 1); await pin(1, g, 13);
    const saved = (await db.all('group_messages')).find((m) => Number(m.seq) === 13)!.body;
    sent = [];
    assert.deepEqual([await erase(2, g, 13), await erase(2, g, 13), signals()], ['ok', 'ok', 1]);
    const m = await at(5, g, 13);
    assert.deepEqual([m.deleted, m.deletedByAdmin, m.body, m.reactions], [true, true, '', undefined]);
    assert.deepEqual([(await page(5, g)).pinned, (await db.all('group_reactions')).length], [[], 0]);
    assert.deepEqual((await db.all('group_deleted_texts')).map((r) => [Number(r.seq), r.body]), [[13, saved]]);
    assert.deepEqual((await db.all('group_events')).filter((e) => e.kind === 'message_delete').map((e) => [e.actor_id, e.target_id]), [[2, 3]]);
    assert.ok(!JSON.stringify(await page(1, g)).includes('رسالة 13') && !JSON.stringify(await ok(1, 'group-list')).includes('رسالة 13'));
    // Nothing more can be done to it
    assert.deepEqual([await react(3, g, 13, 1), await pin(1, g, 13), (await api(3, 'group-forward', { groupId: g, seq: 13, to: [{ friendId: 1, clientId: randomUUID() }] })).body.code], ['GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE']);
    // Read by its daily deletion, and for the report of an image (groupImages.ts): never answered
    for (const file of readdirSync(new URL('../api/_lib/', import.meta.url)).filter((n) => n.endsWith('.ts') && !['groupSafety.ts', 'groupImages.ts'].includes(n))) assert.ok(!read(`api/_lib/${file}`).includes("from('group_deleted_texts')"), file);
    await safety.purgeOldGroups(proxyDb); assert.equal((await db.all('group_deleted_texts')).length, 1);
    await db.set('group_deleted_texts', { seq: 13 }, { deleted_at: ago(73 * HOUR) });
    await safety.purgeOldGroups(proxyDb); assert.equal((await db.all('group_deleted_texts')).length, 0);
  });

  test('deleting for me: gone from my pages and my list only, also in a suspended group', async () => {
    const g = await five({ suspended_at: ago(0) });
    sent = [];
    assert.equal(await code(3, 'group-delete-for-me', { groupId: g, seq: 15 }), 'ok');
    assert.equal(await at(3, g, 15), undefined);
    assert.equal((await ok(3, 'group-list')).groups[0].lastMessage.seq, 14);
    assert.equal((await ok(2, 'group-list')).groups[0].lastMessage.seq, 15);
    assert.ok(await at(5, g, 15));
    assert.equal(signals(), 0, 'nobody hears of it');
    assert.deepEqual([await code(3, 'group-delete-for-me', { groupId: g, seq: 15 }), await code(3, 'group-delete-for-me', { groupId: g, seq: 1 }), await code(6, 'group-delete-for-me', { groupId: g, seq: 14 })], ['GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE', 'GROUP_NOT_FOUND']);
  });

  test('pinning: the leader and the admins, three at most, and only for who can see the message', async () => {
    const g = await five();
    assert.deepEqual([await pin(3, g, 11), await pin(6, g, 11), await pin(2, g, 1)], ['GROUP_FORBIDDEN', 'GROUP_NOT_FOUND', 'GROUP_NO_MESSAGE']);
    assert.deepEqual([await pin(1, g, 11), await pin(2, g, 12), await pin(2, g, 12), await pin(1, g, 13), await pin(1, g, 14)], ['ok', 'ok', 'ok', 'ok', 'GROUP_PINS_FULL']);
    assert.deepEqual((await page(5, g)).pinned.map((m: any) => m.seq), [13, 12, 11]);
    assert.ok(!('pinned' in (await page(5, g, { before: 14 }))), 'with the newest page only');
    assert.deepEqual([await pin(3, g, 11, false), await pin(2, g, 11, false), await pin(1, g, 14)], ['GROUP_FORBIDDEN', 'ok', 'ok']);
    // Came later, or blocked the writer: not shown to them
    await seat(g, 6, 'member', { from_seq: 13 });
    assert.deepEqual((await page(6, g)).pinned.map((m: any) => m.seq), [14]);
    await db.put('player_blocks', { blocker_id: 5, blocked_id: 4 });
    assert.deepEqual((await page(5, g)).pinned.map((m: any) => m.seq), [13, 12]);
    assert.equal((await api(1, 'group-pin-message', { groupId: g, seq: 11, pinned: 'yes' })).status, 400);
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.equal(await pin(1, g, 14, false), 'GROUP_SUSPENDED');
  });

  test('forwarding from a group to a friend and to a group: a copy, marked, without who wrote it or where', async () => {
    const g = await five();
    const to = await create(1, { name: 'مجموعة ثانية' });
    const targets = [{ friendId: 2, clientId: randomUUID() }, { groupId: to, clientId: randomUUID() }, { friendId: 6, clientId: randomUUID() }, { groupId: 999, clientId: randomUUID() }];
    const { results } = await ok(1, 'group-forward', { groupId: g, seq: 13, to: targets });
    assert.deepEqual(results.map((r: any) => [r.friendId ?? null, r.groupId ?? null, r.ok]), [[2, null, true], [null, to, true], [6, null, false], [null, 999, false]]);
    const copy = (await page(1, to)).messages.at(-1);
    assert.deepEqual([copy.body, copy.forwarded, copy.senderId], ['رسالة 13', true, 1]);
    assert.ok(!JSON.stringify(copy).includes('لاعب 3'));
    assert.equal(results[0].message.forwarded, true);
    const again = await ok(1, 'group-forward', { groupId: g, seq: 13, to: [targets[1]] });
    assert.equal(again.results[0].duplicate, true);
    const id = randomUUID();
    for (const bad of [[], undefined, [{ groupId: to, clientId: 'x' }], [{ groupId: to, friendId: 2, clientId: id }], [{ groupId: to, clientId: id }, { groupId: to, clientId: randomUUID() }], Array.from({ length: 6 }, (_, i) => ({ groupId: i + 1, clientId: randomUUID() }))]) {
      assert.equal((await api(1, 'group-forward', { groupId: g, seq: 13, to: bad })).status, 400, JSON.stringify(bad));
    }
    assert.deepEqual([await code(1, 'group-forward', { groupId: g, seq: 1, to: [targets[0]] }), await code(6, 'group-forward', { groupId: g, seq: 13, to: [targets[0]] })], ['GROUP_NO_MESSAGE', 'GROUP_NOT_FOUND']);
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.equal(await code(1, 'group-forward', { groupId: g, seq: 13, to: [targets[0]] }), 'GROUP_SUSPENDED');
  });

  test('forwarding from a private chat to a group: with every check of the group, and only while the groups are shown', async () => {
    const g = await five();
    const { conversationId, message } = await ok(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'من الخاص' });
    const forward = async (groupId = g) => (await ok(1, 'chat-forward', { conversationId, seq: message.seq, to: [{ groupId, clientId: randomUUID() }] })).results[0];
    assert.deepEqual([(await forward()).ok, (await page(2, g)).messages.at(-1).body], [true, 'من الخاص']);
    assert.equal((await forward(999)).code, 'GROUP_NOT_FOUND');
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.equal((await forward()).code, 'GROUP_SUSPENDED');
    await db.set('groups', { id: g }, { suspended_at: null });
    await switches(true, false);
    const refused = await forward();
    assert.deepEqual([refused.ok, refused.code, refused.groupId], [false, 'GROUPS_HIDDEN', g]);
  });

  test('back to an answered message, and the older ones deleted since', async () => {
    const g = await create(); await seat(g, 2);
    for (let seq = 11; seq <= 90; seq++) await written(g, seq, 1, ago(MIN));
    await db.set('groups', { id: g }, { last_seq: 90 });
    const back = await page(2, g, { before: 61, until: 20 });
    assert.deepEqual([back.messages[0].seq, back.messages.length, back.hasMore], [20, 41, true]);
    await ok(1, 'group-delete-for-all', { groupId: g, seq: 15 }); await ok(1, 'group-delete-for-all', { groupId: g, seq: 88 });
    assert.deepEqual((await page(2, g)).gone, [{ seq: 15 }], 'the other one is in the page itself');
    assert.ok(!('gone' in back));
  });

  test('at the same time: reactions, pins up to the limit, and deleting with an answer', async () => {
    const g = await five();
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => react(id, g, 13, id))), ['ok', 'ok', 'ok', 'ok', 'ok']);
    assert.deepEqual(await Promise.all([1, 2, 1].map((n) => react(3, g, 14, n))), ['ok', 'ok', 'ok']);
    assert.equal((await db.all('group_reactions')).filter((r) => Number(r.seq) === 14).length, 1, 'one player, one reaction');
    const pins = await Promise.all([11, 12, 13, 14, 15].map((seq, i) => pin(i % 2 ? 2 : 1, g, seq)));
    assert.deepEqual([pins.filter((x) => x === 'ok').length, pins.filter((x) => x === 'GROUP_PINS_FULL').length], [3, 2]);
    const [answer, gone, late] = await Promise.all([reply(2, g, 'رد', 13), erase(3, g, 13), react(5, g, 13, 2)]);
    assert.deepEqual([answer.status, gone, ['ok', 'GROUP_NO_MESSAGE'].includes(late)], [200, 'ok', true]);
    const quote = (await at(1, g, answer.body.message.seq)).replyTo;
    assert.ok(quote === undefined || quote.missing, 'never the text of the deleted one');
    assert.equal((await db.all('group_reactions')).filter((r) => Number(r.seq) === 13).length, 0);
  });

  test('before SQL 46: the groups go on as they were, and only the new actions fail', async () => {
    const g = await five();
    await db.put('player_blocks', { blocker_id: 5, blocked_id: 2 }); await db.put('player_blocks', { blocker_id: 4, blocked_id: 3 });
    await db.without46();
    const seen = await page(5, g);
    assert.deepEqual([texts(seen).length, seen.extras], [4, undefined]);
    assert.equal((await at(4, g, 13)).fromBlocked, true);
    assert.equal((await say(3, g, 'سلام')).status, 200);
    assert.equal((await ok(3, 'group-list')).groups.length, 1);
    for (const [action, input] of Object.entries(EVERY).filter(([a]) => NEEDS_46.includes(a))) assert.equal(await code(1, action, { ...input, groupId: g, seq: 13 }), 'GROUPS_UNAVAILABLE', action);
    assert.equal((await reply(3, g, 'رد', 11)).body.code, 'GROUPS_UNAVAILABLE');
  });
});

describe('deleting an account, and the daily job', () => {
  test('the lead passes on, the messages go, the group stays; a group of one is deleted', async () => {
    const [groupId, alone] = [await create(), await create()];
    await join(groupId, 2, 3);
    await say(1, groupId, 'رسالة من سيُحذف'); await say(2, groupId, 'تبقى');
    await invite(groupId, 4);
    const { failedTables } = await D.permanentlyDeletePlayer(proxyDb, { id: 1, username: 'p1' });
    assert.ok(!failedTables.includes('groups'));
    assert.deepEqual(await roles(groupId), { 2: 'leader', 3: 'member' });
    const page = await ok(3, 'group-messages', { groupId });
    assert.deepEqual(texts(page), ['تبقى']);
    assert.equal(page.players[1], undefined);
    assert.ok(page.messages.some((m: any) => m.event === 'left' && m.targetId === null));
    assert.equal(await inviteOf(4), undefined);
    assert.ok((await theGroup(alone)).deleted_at);
    assert.equal((await theGroup(groupId)).created_by, null);
  });

  test('a failure of that step does not stop the deletion, and the daily job puts the group right', async () => {
    const groupId = await create();
    await join(groupId, 2);
    const real = db.client;
    db.client = { from: real.from, rpc: async (n: string, a: any) => (n === 'group_remove_player' ? { data: null, error: { code: '55P03' } } : real.rpc(n, a)) };
    const saved = console.error; console.error = () => {};
    try { assert.ok((await D.permanentlyDeletePlayer(proxyDb, { id: 1, username: 'p1' })).failedTables.includes('groups')); } finally { console.error = saved; }
    db.client = real;
    assert.deepEqual(await roles(groupId), { 2: 'member' });
    assert.equal((await safety.purgeOldGroups(proxyDb)).repaired, 1);
    assert.deepEqual(await roles(groupId), { 2: 'leader' });
  });

  test('in the three days before the deletion: not in the list of members, and still the leader after coming back', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.set('players', { id: 1 }, { scheduledDeleteAt: ago(-DAY), deletedAt: ago(0) });
    assert.deepEqual((await ok(2, 'group-info', { groupId })).members.map((m: any) => m.player.id), [2]);
    assert.equal((await roles(groupId))[1], 'leader');
  });

  test('messages after 60 days, deleted groups after 72 hours, and the old rows; nothing newer', async () => {
    const [kept, gone, recent] = [await create(), await create(), await create()];
    await join(kept, 2, 3);
    await written(kept, 500, 1, ago(61 * DAY)); await written(kept, 501, 1, ago(59 * DAY));
    for (const id of [gone, recent]) await ok(1, 'group-delete', { groupId: id });
    await db.set('groups', { id: gone }, { deleted_at: ago(73 * HOUR) });
    await db.set('groups', { id: recent }, { deleted_at: ago(71 * HOUR) });
    await ok(2, 'group-leave', { groupId: kept });
    await ok(1, 'group-ban', { groupId: kept, playerId: 3 });
    for (const id of [2, 3]) await db.set('group_members', { player_id: id }, { ended_at: ago(91 * DAY) });
    await db.set('group_invites', { player_id: 2 }, { created_at: ago(31 * DAY) });
    await db.set('group_events', { kind: 'left' }, { created_at: ago(91 * DAY) });
    const done = await safety.purgeOldGroups(proxyDb);
    assert.deepEqual([done.messages, done.groups, done.failed], [1, 1, []]);
    assert.deepEqual((await db.all('groups')).map((g) => Number(g.id)).sort(), [kept, recent].sort());
    assert.deepEqual((await db.all('group_messages')).filter((m) => Number(m.seq) >= 500).map((m) => Number(m.seq)), [501]);
    assert.deepEqual([await status(kept, 2), await status(kept, 3), await status(kept, 1)], [undefined, 'banned', 'active']);
    assert.deepEqual((await db.all('group_invites')).map((i) => i.player_id), [3]);
    assert.ok(!(await db.all('group_events')).some((e) => e.kind === 'left'));
  });

  test('part of cleanup-deleted, after the accounts; its failure stops nothing', async () => {
    const saved = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'cron-secret-for-tests';
    try {
      const groupId = await create();
      await join(groupId, 2);
      const real = db.client;
      db.client = { from: real.from, rpc: async (n: string, a: any) => (n.startsWith('group_') ? { data: null, error: { code: '57014' } } : real.rpc(n, a)) };
      const failed = await run(notifications, 'GET', { job: 'cleanup-deleted' }, undefined, { authorization: 'Bearer cron-secret-for-tests' });
      assert.deepEqual([failed.status, failed.body.success, failed.body.groups.failed], [200, true, ['leaders', 'groups', 'messages', 'reports', 'polls and cards']]);
      db.client = real;
      await db.set('players', { id: 1 }, { scheduledDeleteAt: ago(HOUR), deletedAt: ago(4 * DAY) });
      const r = await run(notifications, 'GET', { job: 'cleanup-deleted' }, undefined, { authorization: 'Bearer cron-secret-for-tests' });
      assert.deepEqual([r.status, r.body.purgedIds, r.body.groups.failed], [200, [1], []]);
      assert.deepEqual(await roles(groupId), { 2: 'leader' });
    } finally { if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved; }
  });
});

describe('reports, blocks and the administration (SQL 47)', () => {
  const report = (as: number, groupId: number, input: Row = {}) => code(as, 'group-report', { groupId, kind: 'group', reason: 'other', ...input });
  const about = (seq: number) => ({ kind: 'message', seq, reason: 'offensive_behavior' });
  const seqOf = async (as: number, groupId: number, body: string) => { const r = await say(as, groupId, body); assert.equal(r.status, 200, JSON.stringify(r.body)); return Number(r.body.message.seq); };
  const evidence = async () => (await db.all('group_report_messages')).sort((a, b) => a.seq - b.seq);
  const ALL = { groups: ['view', 'handle'] };
  /** 10 the founder, 20 a co-founder, 30 a co-founder with the tick, 40 with 'view' alone, 50 a plain admin. */
  const staff = async () => {
    const { signAdminToken } = await import('../api/_lib/jwt.ts');
    const one = async (id: number, role: string, permissions: any) => {
      await db.put('admins', { id, username: `a${id}`, name: `مشرف ${id}`, password: 'x', role, isSuperAdmin: false, canManageUsers: false, player_id: null, revoked_at: null, token_version: 0, permissions });
      return [id, signAdminToken({ adminId: id, username: `a${id}`, tv: 0 })] as const;
    };
    return Object.fromEntries(await Promise.all([
      one(10, 'FOUNDER', null), one(20, 'CO_FOUNDER', null), one(30, 'CO_FOUNDER', ALL), one(40, 'CO_FOUNDER', { groups: ['view'] }), one(50, 'ADMIN', ALL),
    ])) as Record<number, string>;
  };
  let keys: Record<number, string>;
  const boss = (as: number | null, method: string, input: Row = {}) => run(admin, method, { action: 'groups', ...(method === 'GET' ? input : {}) }, method === 'GET' ? undefined : input, as ? { authorization: `Bearer ${keys[as]}` } : {});
  const opened = async (as = 10) => (await boss(as, 'GET', { view: 'list' })).body.reports;
  const log = async () => (await db.all('admin_activity_logs')).map((e) => e.action);
  beforeEach(async () => { keys = await staff(); });

  test('a message: its sealed text is kept with three before and three after, none of them from before the reporter came', async () => {
    const groupId = await create();
    await seqOf(1, groupId, 'قبل دخوله');
    await join(groupId, 2, 3);
    const seqs: number[] = [];
    for (let i = 0; i < 9; i++) seqs.push(await seqOf(i % 2 ? 3 : 1, groupId, `كلام ${i}`));
    assert.equal(await report(2, groupId, { ...about(seqs[4]), note: '  يؤذي \u202E الناس ' }), 'ok');
    const [row] = await db.all('group_reports');
    assert.deepEqual([row.kind, Number(row.group_id), Number(row.seq), row.reporter_id, row.reported_id, row.leader_id, row.group_name, row.status], ['message', groupId, seqs[4], 2, 1, 1, 'حلقة الفجر', 'new']);
    const kept = await evidence();
    assert.deepEqual(kept.map((m) => Number(m.seq)), seqs.slice(1, 8));
    assert.deepEqual(kept.filter((m) => m.is_reported).map((m) => Number(m.seq)), [seqs[4]]);
    for (const m of kept) assert.ok(m.body.startsWith('v') && G.openGroup(m.body, groupId, m.sender_id)?.includes('كلام'));
    assert.ok(!JSON.stringify(row).includes('كلام'));
    assert.equal(await report(3, groupId, about(seqs[0])), 'ok');
    assert.equal((await evidence()).filter((m) => Number(m.seq) < seqs[0]).length, 0, 'nothing from before 3 came');
  });

  test('refused: your own message, yourself, a system message, what you did not see, a stranger, and anything not well formed', async () => {
    const groupId = await create();
    const early = await seqOf(1, groupId, 'قبل');
    await join(groupId, 2);
    const mine = await seqOf(2, groupId, 'لي');
    assert.equal(await report(2, groupId, about(mine)), 'GROUP_SELF');
    assert.equal(await report(2, groupId, { kind: 'member', playerId: 2 }), 'GROUP_SELF');
    for (const seq of [1, early, 999]) assert.notEqual(await report(2, groupId, about(seq)), 'ok', String(seq));
    assert.notEqual(await report(2, groupId, { kind: 'member', playerId: 5 }), 'ok');
    assert.equal(await report(6, groupId), 'GROUP_NOT_FOUND');
    assert.equal(await report(2, 999), 'GROUP_NOT_FOUND');
    for (const bad of [{ kind: 'x' }, { kind: 'message' }, { kind: 'member' }, { reason: 'spam' }, { reason: undefined }, { note: 'ا'.repeat(201) }]) {
      assert.equal((await api(2, 'group-report', { groupId, kind: 'group', reason: 'other', ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await db.all('group_reports')).length, 0);
  });

  test('once for a message; a member and the group: not while it is open, nor within a day; ten a day', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    const seq = await seqOf(1, groupId, 'كلام');
    const answers = await Promise.all([1, 2, 3].map(() => report(2, groupId, about(seq))));
    assert.deepEqual(answers.sort(), ['GROUP_REPORT_REPEATED', 'GROUP_REPORT_REPEATED', 'ok']);
    assert.equal(await report(3, groupId, about(seq)), 'ok', 'another player may');
    for (const what of [{}, { kind: 'member', playerId: 1 }]) {
      assert.deepEqual([await report(2, groupId, what), await report(2, groupId, what)], ['ok', 'GROUP_REPORT_REPEATED']);
    }
    await db.set('group_reports', { reporter_id: 2 }, { created_at: ago(2 * DAY) });
    assert.equal(await report(2, groupId), 'GROUP_REPORT_REPEATED', 'still open');
    await db.set('group_reports', { reporter_id: 2 }, { status: 'dismissed', reviewed_at: ago(DAY) });
    assert.deepEqual([await report(2, groupId), await report(2, groupId, about(seq))], ['ok', 'GROUP_REPORT_REPEATED']);
    for (let i = 1; i < GROUP_LIMITS.reportsPerDay; i++) assert.equal(await report(2, groupId, about(await seqOf(1, groupId, `ك ${i}`))), 'ok');
    const last = await api(2, 'group-report', { groupId, ...about(await seqOf(1, groupId, 'الأخيرة')) });
    assert.deepEqual([last.status, last.body.error], [429, C.GROUP_MSG.reportRate]);
  });

  test('deleted for everyone: its copy is the evidence for 72 hours, and nothing after them', async () => {
    const groupId = await create();
    await join(groupId, 2);
    const [a, b] = [await seqOf(1, groupId, 'أولى'), await seqOf(1, groupId, 'ثانية')];
    for (const seq of [a, b]) await ok(1, 'group-delete-for-all', { groupId, seq });
    await db.set('group_deleted_texts', { seq: b }, { deleted_at: ago(73 * HOUR) });
    assert.equal(await report(2, groupId, about(a)), 'ok');
    assert.equal(await report(2, groupId, about(b)), 'GROUP_EVIDENCE_GONE');
    const [kept] = await evidence();
    assert.deepEqual([kept.was_deleted, G.openGroup(kept.body, groupId, 1)?.includes('أولى')], [true, true]);
  });

  test('after leaving, a removal, a ban and the deletion of the group: 72 hours, and only what was seen inside', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4, 5);
    const seq = await seqOf(1, groupId, 'رآها الجميع');
    await ok(2, 'group-leave', { groupId });
    await ok(1, 'group-remove', { groupId, playerId: 3 });
    await ok(1, 'group-ban', { groupId, playerId: 4 });
    const later = await seqOf(1, groupId, 'بعد خروجهم');
    const how = { 2: 'left', 3: 'removed', 4: 'removed' };
    for (const [id, expected] of Object.entries(how).map(([k, v]) => [Number(k), v] as const)) {
      assert.deepEqual((await ok(id, 'group-past')).past.map((p: any) => [p.groupId, p.how]), [[groupId, expected]]);
      const page = await ok(id, 'group-past', { groupId });
      assert.deepEqual(page.messages.map((m: any) => m.body), ['رآها الجميع']);
      assert.ok(page.players[1] && !('mine' in page));
      assert.notEqual(await report(id, groupId, about(later)), 'ok');
      assert.equal(await report(id, groupId, about(seq)), 'ok');
      assert.equal(await report(id, groupId, { kind: 'member', playerId: 1 }), 'ok');
      await db.set('group_members', { player_id: id }, { ended_at: ago(73 * HOUR) });
      assert.deepEqual((await ok(id, 'group-past')).past, []);
      assert.equal(await code(id, 'group-past', { groupId }), 'GROUP_NOT_FOUND');
      assert.equal(await report(id, groupId), 'GROUP_NOT_FOUND');
    }
    assert.deepEqual((await ok(5, 'group-past')).past, []);
    assert.equal(await code(5, 'group-past', { groupId }), 'GROUP_NOT_FOUND', 'a member has the group itself');
    await ok(1, 'group-delete', { groupId });
    assert.deepEqual((await ok(5, 'group-past')).past.map((p: any) => p.how), ['deleted']);
    assert.equal(await report(5, groupId, about(later)), 'ok');
    await db.set('groups', { id: groupId }, { deleted_at: ago(73 * HOUR) });
    assert.equal(await report(5, groupId), 'GROUP_NOT_FOUND');
  });

  test('nobody in the group learns of a report or who made it: no message, no event, no signal, no field', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    const seq = await seqOf(1, groupId, 'كلام');
    const [messages, events] = [(await db.all('group_messages')).length, (await db.all('group_events')).length];
    sent = [];
    const answer = await ok(2, 'group-report', { groupId, ...about(seq) });
    assert.deepEqual(Object.keys(answer).sort(), ['message', 'success']);
    assert.deepEqual([(await db.all('group_messages')).length, (await db.all('group_events')).length, sent], [messages, events, []]);
    for (const id of [1, 3]) {
      const seen = JSON.stringify(await Promise.all([ok(id, 'group-info', { groupId }), ok(id, 'group-messages', { groupId }), ok(id, 'group-list'), ok(id, 'my-reports')]));
      assert.ok(!/report(ed|er)?(Id|_id|By)|offensive/.test(seen), String(id));
      assert.equal((await ok(id, 'my-reports')).reports.length, 0);
    }
  });

  test('the reporter reads the reply with the other reports, and "seen" is written', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await report(2, groupId, about(await seqOf(1, groupId, 'كلام')));
    const [mine] = (await ok(2, 'my-reports')).reports;
    assert.deepEqual([mine.type, mine.about, mine.groupName, mine.reported.id, mine.status, mine.adminReply ?? null], ['group', 'message', 'حلقة الفجر', 1, 'new', null]);
    const [open] = await opened();
    sent = [];
    const closed = await boss(30, 'POST', { op: 'close', reportId: open.id, status: 'reviewed', replyText: 'راجعنا بلاغك' });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal((await boss(30, 'POST', { op: 'close', reportId: open.id, status: 'reviewed', replyText: 'مرة ثانية' })).status, 409);
    assert.equal((await ok(2, 'my-reports')).reports[0].adminReply, 'راجعنا بلاغك');
    await ok(2, 'mark-reports-seen');
    assert.ok((await db.all('group_reports'))[0].reply_seen_at);
    assert.ok((await log()).includes('close_group_report'));
  });

  test('the administration: who is let in, and who is not', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await report(2, groupId);
    const [{ id }] = await opened();
    const reads = [{ view: 'count' }, { view: 'list' }, { view: 'report', reportId: id }];
    const writes = [{ op: 'suspend', groupId, suspended: true }, { op: 'close', reportId: id, status: 'reviewed', replyText: 'تم' }, { op: 'delete', groupId }];
    for (const input of reads) {
      for (const as of [20, 50]) { const r = await boss(as, 'GET', input); assert.equal(r.status, 403, `${as} ${input.view}`); assert.ok(!JSON.stringify(r.body).includes('حلقة')); }
      assert.equal((await boss(null, 'GET', input)).status, 401);
      for (const as of [10, 30, 40]) assert.equal((await boss(as, 'GET', input)).status, 200, `${as} ${input.view}`);
    }
    for (const input of writes) for (const as of [20, 40, 50]) assert.equal((await boss(as, 'POST', input)).status, 403, `${as} ${input.op}`);
    assert.equal((await boss(30, 'POST', { op: 'delete', groupId })).status, 403, 'the founder alone deletes');
    // The token of a player is nothing here
    assert.equal((await run(admin, 'GET', { action: 'groups', view: 'list' }, undefined, { authorization: `Bearer ${token[1]}` })).status, 401);
    assert.equal((await db.all('group_reports'))[0].status, 'new');
    assert.equal((await theGroup(groupId)).suspended_at, null);
  });

  test('the permission is closed unless it is ticked, and a co-founder cannot pass it on', async () => {
    const P = await import('../api/_lib/adminPermissions.ts');
    for (const permissions of [null, {}, { reports: ['view', 'handle'] }, { groups: true }, { groups: [] }]) {
      assert.equal(P.can({ role: 'CO_FOUNDER', canManageUsers: true, permissions } as any, 'groups', 'view'), false, JSON.stringify(permissions));
    }
    assert.equal(P.can({ role: 'ADMIN', canManageUsers: false, permissions: ALL } as any, 'groups', 'view'), false);
    assert.equal(P.can({ role: 'FOUNDER', canManageUsers: true, permissions: null } as any, 'groups', 'handle'), true);
    assert.ok(!P.sectionsOf('ADMIN').some((s) => s.id === 'groups') && P.sectionsOf('CO_FOUNDER').some((s) => s.id === 'groups'));
    assert.equal((P.withoutTickOnly({ groups: ['view'], reports: ['view'] } as any) as any)?.groups, undefined);
  });

  test('the evidence is opened for the administration alone, each opening is logged, and the list holds no text', async () => {
    const groupId = await create();
    await join(groupId, 2, 3);
    await seqOf(3, groupId, 'سياق');
    await report(2, groupId, { ...about(await seqOf(1, groupId, 'المبلَّغ عنها')), note: 'ملاحظة' });
    const listed = await boss(10, 'GET', { view: 'list' });
    assert.ok(!JSON.stringify(listed.body).includes('المبلَّغ عنها'));
    assert.deepEqual([listed.body.openCount, listed.body.reports[0].reporter.id, listed.body.reports[0].reported.id, listed.body.reports[0].group.state], [1, 2, 1, 'active']);
    assert.ok(!(await log()).includes('open_group_report'));
    const { body } = await boss(40, 'GET', { view: 'report', reportId: listed.body.reports[0].id });
    assert.deepEqual(body.messages.map((m: any) => [m.body, m.sender.id, m.reported]), [['سياق', 3, false], ['المبلَّغ عنها', 1, true]]);
    assert.deepEqual(body.now.members.map((m: any) => [m.player.id, m.role]).sort(), [[1, 'leader'], [2, 'member'], [3, 'member']]);
    assert.equal(body.report.note, 'ملاحظة');
    const entry = (await db.all('admin_activity_logs')).find((e) => e.action === 'open_group_report')!;
    assert.ok(entry.actor_admin_id === 40 && !JSON.stringify(entry).includes('المبلَّغ'));
    for (const bad of ['x', '1', '00000000-0000-4000-8000-000000000000']) assert.equal((await boss(10, 'GET', { view: 'report', reportId: bad })).status, 404);
  });

  test('stopping a group: every act is refused, reading, leaving and reporting stay; and it is lifted', async () => {
    await links(true);
    const groupId = await create();
    await join(groupId, 2, 3);
    const seq = await seqOf(1, groupId, 'كلام');
    assert.equal((await boss(30, 'POST', { op: 'suspend', groupId, suspended: true })).status, 404, 'nobody reported it');
    await report(2, groupId);
    sent = [];
    assert.equal((await boss(30, 'POST', { op: 'suspend', groupId, suspended: true })).status, 200);
    assert.ok(sent.some((m) => m.event === 'changed'), 'the members are told to ask again');
    assert.equal((await boss(30, 'POST', { op: 'suspend', groupId, suspended: true })).status, 200);
    assert.deepEqual([(await theGroup(groupId)).suspended_by, (await log()).filter((a) => a === 'suspend_group').length], [30, 1]);
    const refused: [number, string, Row][] = [
      [1, 'group-send', { clientId: randomUUID(), body: 'سلام' }], [2, 'group-send', { clientId: randomUUID(), body: 'سلام' }], [1, 'group-invite', { playerId: 4 }],
      [1, 'group-update', { name: 'اسم' }], [1, 'group-settings', { write: 'admins' }], [1, 'group-role', { playerId: 2, role: 'admin' }], [1, 'group-mute-member', { playerId: 2, hours: 1 }],
      [1, 'group-link-new', {}], [2, 'group-react', { seq, reaction: 1 }], [1, 'group-pin-message', { seq, pinned: true }], [1, 'group-delete-for-all', { seq }], [1, 'group-delete', {}],
    ];
    for (const [as, action, input] of refused) assert.equal(await code(as, action, { groupId, ...input }), 'GROUP_SUSPENDED', action);
    const info = await ok(1, 'group-info', { groupId });
    assert.deepEqual([info.suspended, info.canWrite], [true, false]);
    assert.ok(!('suspendedBy' in info));
    assert.deepEqual(texts(await ok(2, 'group-messages', { groupId })), ['كلام']);
    assert.equal(await report(2, groupId, about(seq)), 'ok');
    await ok(3, 'group-leave', { groupId });
    assert.equal((await boss(30, 'POST', { op: 'suspend', groupId, suspended: false })).status, 200);
    assert.equal(await code(1, 'group-send', { groupId, clientId: randomUUID(), body: 'عدنا' }), 'ok');
    assert.deepEqual([(await theGroup(groupId)).suspended_by, (await log()).includes('resume_group')], [null, true]);
  });

  test('the founder deletes a group: gone at once for its members, and the report keeps its evidence after it is erased', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await report(2, groupId, about(await seqOf(1, groupId, 'دليل')));
    const [{ id }] = await opened();
    assert.equal((await boss(10, 'POST', { op: 'delete', groupId })).status, 200);
    assert.equal(await code(1, 'group-info', { groupId }), 'GROUP_NOT_FOUND');
    assert.equal((await boss(10, 'POST', { op: 'delete', groupId })).status, 404);
    assert.ok((await log()).includes('delete_group'));
    await db.set('groups', { id: groupId }, { deleted_at: ago(73 * HOUR) });
    assert.equal((await safety.purgeOldGroups(proxyDb)).groups, 1);
    const { body } = await boss(10, 'GET', { view: 'report', reportId: id });
    assert.deepEqual([body.report.group.state, body.report.group.name, body.now, body.messages[0].body], ['erased', 'حلقة الفجر', null, 'دليل']);
  });

  test('the filter: a name or a description is refused, a message only warns and is counted without its text', async () => {
    const groupId = await create();
    for (const bad of [{ name: 'يا كلب' }, { description: 'هذا يا غبي' }]) assert.equal((await api(1, 'group-update', { groupId, ...bad })).status, 400, JSON.stringify(bad));
    assert.equal((await theGroup(groupId)).name, 'حلقة الفجر');
    const clientId = randomUUID();
    for (let i = 0; i < 2; i++) {
      const r = await say(1, groupId, 'يا كلب', clientId);
      assert.deepEqual([r.status, Boolean(r.body.warning)], [200, true]);
    }
    const warnings = await db.all('group_word_warnings');
    assert.deepEqual(warnings.map((w) => [w.sender_id, Number(w.group_id)]), [[1, groupId]], 'sent twice, counted once');
    assert.ok(!JSON.stringify(warnings).includes('كلب'));
    await join(groupId, 2); await report(2, groupId);
    const { body } = await boss(10, 'GET', { view: 'report', reportId: (await opened())[0].id });
    assert.deepEqual(body.now.members.map((m: any) => m.warnings), [1, 0]);
  });

  test('before SQL 47: only the reports wait; the groups, the messages, the daily job and my reports go on', async () => {
    const groupId = await create();
    await join(groupId, 2);
    await db.without47();
    const r = await api(2, 'group-report', { groupId, kind: 'group', reason: 'other' });
    assert.ok(r.status === 503 && r.body.code !== 'GROUPS_HIDDEN', JSON.stringify(r.body));
    assert.equal((await say(1, groupId, 'يا كلب')).status, 200);
    assert.deepEqual((await safety.purgeOldGroups(proxyDb)).failed, []);
    assert.equal((await api(2, 'my-reports')).status, 200);
    assert.equal((await api(2, 'mark-reports-seen')).status, 200);
    assert.deepEqual((await boss(10, 'GET', { view: 'count' })).body, { available: false, open: 0 });
    assert.deepEqual([(await boss(10, 'GET', { view: 'list' })).status, (await boss(10, 'GET', { view: 'list' })).body.code], [503, 'GROUPS_NEED_SQL']);
  });

  test('cleaning: the evidence six months after closing, the report after a year, an open one never', async () => {
    const groupId = await create();
    await join(groupId, 2, 3, 4);
    const seq = await seqOf(1, groupId, 'يا كلب');
    for (const id of [2, 3, 4]) assert.equal(await report(id, groupId, about(seq)), 'ok');
    for (const id of [2, 3, 4]) await db.set('group_reports', { reporter_id: id }, { created_at: ago(900 * DAY) });
    await db.set('group_reports', { reporter_id: 3 }, { status: 'reviewed', reviewed_at: ago(200 * DAY) });
    await db.set('group_reports', { reporter_id: 4 }, { status: 'dismissed', reviewed_at: ago(370 * DAY) });
    await db.set('group_word_warnings', { sender_id: 1 }, { created_at: ago(200 * DAY) });
    assert.deepEqual((await safety.purgeOldGroups(proxyDb)).failed, []);
    const left = await db.all('group_reports');
    assert.deepEqual(left.map((r) => r.reporter_id).sort(), [2, 3]);
    assert.deepEqual([...new Set((await evidence()).map((e) => e.report_id))], [left.find((r) => r.reporter_id === 2)!.id]);
    assert.equal((await db.all('group_word_warnings')).length, 0);
  });

  test('deleting an account: its messages leave the evidence, and the report stays without its number', async () => {
    const groupId = await create(3);
    await befriend(3, 1); await befriend(3, 2);
    for (const id of [1, 2]) { assert.equal(await invite(groupId, id, 3), 'ok'); assert.equal(await accept(id), 'ok'); }
    await seqOf(3, groupId, 'سياق');
    assert.equal(await report(2, groupId, about(await seqOf(1, groupId, 'يا كلب'))), 'ok');
    await D.permanentlyDeletePlayer(proxyDb, { id: 1, username: 'p1' });
    let [row] = await db.all('group_reports');
    assert.deepEqual([row.reporter_id, row.reported_id, (await evidence()).map((e) => e.sender_id), (await db.all('group_word_warnings')).length], [2, null, [3], 0]);
    await D.permanentlyDeletePlayer(proxyDb, { id: 2, username: 'p2' });
    [row] = await db.all('group_reports');
    assert.equal(row.reporter_id, null);
    const shown = (await boss(10, 'GET', { view: 'report', reportId: row.id })).body;
    assert.deepEqual([shown.report.reporter, shown.report.reported], [null, null]);
    assert.equal((await boss(10, 'POST', { op: 'close', reportId: row.id, status: 'dismissed', replyText: 'أُغلق' })).status, 200);
  });
});

describe('the notifications (phase 6, SQL 50)', () => {
  const channels: string[] = [];
  beforeEach(async () => {
    channels.length = 0;
    proxyDb.channel = (name: string) => ({ send: async (m: any) => { channels.push(name); sent.push(m); } });
    await links(true);
  });
  const TITLE = { messages: 'رسائل المجموعات', requests: 'طلبات الانضمام إلى مجموعة', invite: 'دعوة إلى مجموعة', added: 'أُضفت إلى مجموعة', removed: 'خروج من مجموعة', suspended: 'إيقاف مجموعة' };
  /** Who has it in the bell. */
  const bell = async (title: string) => (await db.all('notifications')).filter((n) => n.title === title).map((n) => Number(n.receiver_id)).sort((a, b) => a - b);
  const pushes = () => sent.filter((p) => p.receiverIds);
  /** A clean start, as if nobody was told of anything. */
  const quiet = async (groupId: number) => {
    for (const n of await db.all('notifications')) await proxyDb.from('notifications').delete().eq('id', n.id);
    await db.set('group_members', { group_id: groupId }, { notified_at: null });
    sent = []; channels.length = 0;
  };
  const four = async () => { const g = await create(); await join(g, 2, 3, 4); await quiet(g); return g; };
  const place = (groupId: number, player_id: number, patch: Row) => db.set('group_members', { group_id: groupId, player_id }, patch);
  const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();
  const link = async (groupId: number) => (await ok(1, 'group-link-new', { groupId })).link.token;

  test('a message: the name of the group and nothing else, to every other member, in one request to the phones', async () => {
    const g = await four();
    await say(2, g, 'نص سري');
    assert.deepEqual(await bell(TITLE.messages), [1, 3, 4]);
    assert.equal(pushes().length, 1);
    const [push] = pushes();
    assert.deepEqual({ ...push, receiverIds: [...push.receiverIds].sort() }, {
      title: 'متين', body: 'رسائل جديدة في مجموعة حلقة الفجر', targetUrl: `/group?open=${g}`, receiverIds: ['1', '3', '4'], preferenceCategory: 'friends',
      metadata: { type: 'GROUP_MESSAGE', route: `/group?open=${g}` }, savedNotification: { saved: true }, tag: `group_${g}`,
    });
    for (const secret of ['نص سري', 'لاعب 2', 'p2']) assert.ok(!JSON.stringify([sent, await db.all('notifications')]).includes(secret), secret);
    assert.deepEqual(channels.filter((c) => !c.startsWith('group-')).sort(), ['notifications-1', 'notifications-3', 'notifications-4'], 'each on their own channel, never the one of everybody');
    assert.deepEqual(sent.filter((m) => m.event).map((m) => m.payload), channels.map(() => ({})));
  });
  test('five minutes for each member and each group, and one line in the bell', async () => {
    const g = await four();
    const other = await create(1, { name: 'حلقة العصر' }); await join(other, 2); await quiet(other);
    await say(1, g, 'أ'); await say(3, g, 'ب'); await say(1, g, 'ج');
    assert.deepEqual(pushes().map((p) => [...p.receiverIds].sort()), [['2', '3', '4'], ['1']], 'the second told only who had not been told');
    await say(1, other, 'د');
    assert.deepEqual(pushes().at(-1).receiverIds, ['2'], 'another group has its own five minutes');
    await place(g, 2, { notified_at: ago(4.9 * 60_000) }); await say(1, g, 'هـ');
    assert.equal(pushes().length, 3);
    await place(g, 2, { notified_at: ago(5.1 * 60_000) }); await say(1, g, 'و');
    assert.deepEqual(pushes().at(-1).receiverIds, ['2']);
    assert.deepEqual((await db.all('notifications')).filter((n) => Number(n.receiver_id) === 2).map((n) => n.body).sort(), ['رسائل جديدة في مجموعة حلقة العصر', 'رسائل جديدة في مجموعة حلقة الفجر']);
  });
  test('an answer to a message of theirs: after one minute', async () => {
    const g = await four();
    const seq = (await say(2, g, 'سؤال')).body.message.seq;
    await quiet(g);
    for (const id of [2, 3, 4]) await place(g, id, { notified_at: ago(2 * 60_000) });
    assert.equal((await api(1, 'group-send', { groupId: g, clientId: randomUUID(), body: 'جواب', replyTo: seq })).status, 200);
    assert.deepEqual(await bell(TITLE.messages), [2]);
    await place(g, 2, { notified_at: ago(2 * 60_000), muted_until: ahead(HOUR) }); await quiet(g).then(() => place(g, 3, { notified_at: ago(0) })).then(() => place(g, 4, { notified_at: ago(0) }));
    await api(1, 'group-send', { groupId: g, clientId: randomUUID(), body: 'جواب', replyTo: seq });
    assert.deepEqual(await bell(TITLE.messages), [], 'not to who muted it');
  });
  test('not to who muted it, hid it, has it open or blocked the writer, nor of a repeat, a refusal or a stopped group', async () => {
    const g = await create(); await join(g, 2, 3, 4, 5); await quiet(g);
    await ok(2, 'group-prefs', { groupId: g, mute: '8h' });
    await ok(3, 'group-prefs', { groupId: g, hidden: true });
    await ok(4, 'group-messages', { groupId: g, open: '1' });
    await db.put('player_blocks', { blocker_id: 5, blocked_id: 1 });
    await say(1, g, 'أ');
    assert.deepEqual([await bell(TITLE.messages), pushes().length], [[], 0]);
    await place(g, 2, { muted_until: ago(1000) });
    const clientId = randomUUID();
    await say(1, g, 'ب', clientId);
    assert.deepEqual(await bell(TITLE.messages), [2], 'the mute is over');
    await quiet(g);
    await say(1, g, 'ب', clientId); await say(6, g, 'غريب');
    assert.equal(pushes().length, 0);
    await say(2, g, 'من غير المحظور');
    assert.deepEqual(await bell(TITLE.messages), [1, 5], 'blocked is the writer, not the group');
    await quiet(g);
    await db.set('groups', { id: g }, { suspended_at: ago(0) });
    assert.equal(await code(1, 'group-send', { groupId: g, clientId: randomUUID(), body: 'ج' }), 'GROUP_SUSPENDED');
    assert.deepEqual([await bell(TITLE.messages), pushes().length], [[], 0]);
  });
  test('opening the group takes its line out of the bell and starts the five minutes again; leaving it lets them come', async () => {
    const g = await four();
    await say(1, g, 'أ');
    assert.deepEqual(await bell(TITLE.messages), [2, 3, 4]);
    await ok(2, 'group-messages', { groupId: g });
    assert.deepEqual(await bell(TITLE.messages), [2, 3, 4], 'an app that only asks, without the group in front');
    channels.length = 0;
    await ok(2, 'group-messages', { groupId: g, open: '1' });
    assert.deepEqual(await bell(TITLE.messages), [3, 4]);
    assert.deepEqual(channels, ['notifications-2']);
    const until = async () => (await db.all('group_members')).find((m) => Number(m.group_id) === g && m.player_id === 2)!.open_until;
    const first = await until();
    await ok(2, 'group-messages', { groupId: g, open: '1' });
    assert.deepEqual([await until(), channels.length], [first, 1], 'not written again while it is fresh');
    await say(1, g, 'ب');
    assert.deepEqual(await bell(TITLE.messages), [3, 4]);
    await ok(2, 'group-prefs', { groupId: g, open: false });
    assert.equal(await until(), null);
    await say(1, g, 'ج');
    assert.deepEqual(await bell(TITLE.messages), [2, 3, 4], 'at once: the opening ended the wait');
    assert.equal((await api(2, 'group-prefs', { groupId: g, open: true })).status, 400, 'only the server says open');
  });
  test('an invitation and being added at once: to that player alone, by name; the answer tells nobody', async () => {
    const g = await create(); await quiet(g);
    assert.equal(await invite(g, 2), 'ok');
    assert.deepEqual((await db.all('notifications')).map((n) => [Number(n.receiver_id), n.title, n.body]), [[2, TITLE.invite, 'يدعوك لاعب 1 إلى مجموعة حلقة الفجر']]);
    assert.deepEqual([pushes().length, pushes()[0].targetUrl], [1, '/group?open=invites']);
    await quiet(g);
    assert.equal(await invite(g, 2), 'GROUP_ALREADY_INVITED');
    await accept(2);
    await invite(g, 3); await quiet(g);
    await ok(3, 'group-invite-answer', { inviteId: await inviteOf(3), accept: false });
    assert.deepEqual([await db.all('notifications'), pushes()], [[], []], 'the inviter is not told');
    await ok(4, 'group-add-setting', { whoCanAdd: 'friends' });
    await invite(g, 4);
    assert.deepEqual((await db.all('notifications')).map((n) => [Number(n.receiver_id), n.title, n.body]), [[4, TITLE.added, 'أضافك لاعب 1 إلى مجموعة حلقة الفجر']]);
  });
  test('removed or banned: the same words, to that player alone; leaving tells nobody', async () => {
    const g = await four();
    await ok(1, 'group-remove', { groupId: g, playerId: 2 });
    await ok(1, 'group-ban', { groupId: g, playerId: 3 });
    const found = (await db.all('notifications')).map((n) => [Number(n.receiver_id), n.title, n.body]);
    assert.deepEqual(found.sort(), [[2, TITLE.removed, 'لم تعد عضواً في مجموعة حلقة الفجر'], [3, TITLE.removed, 'لم تعد عضواً في مجموعة حلقة الفجر']]);
    await quiet(g);
    await ok(4, 'group-leave', { groupId: g });
    assert.equal(await code(4, 'group-remove', { groupId: g, playerId: 1 }), 'GROUP_NOT_FOUND');
    assert.deepEqual([await db.all('notifications'), pushes()], [[], []]);
  });
  test('requests to join: to who may answer them, many in half an hour are one, and none when the link lets in at once', async () => {
    const g = await four();
    await db.set('group_members', { group_id: g, player_id: 2 }, { role: 'admin' });
    await db.set('group_members', { group_id: g, player_id: 3 }, { role: 'admin' });
    for (const id of [7, 8]) { await player(id); token[id] = (await S.issuePlayerSession(id)).token; }
    const t = await link(g);
    await ok(5, 'group-join', { token: t });
    assert.deepEqual(await bell(TITLE.requests), [], 'in at once');
    await ok(1, 'group-settings', { groupId: g, join: 'approve' });
    await db.put('player_blocks', { blocker_id: 3, blocked_id: 6 });
    await quiet(g);
    assert.equal(await code(6, 'group-join', { token: t }), 'GROUP_BAD_LINK');
    assert.deepEqual(await bell(TITLE.requests), [], 'one of the admins blocked them');
    await proxyDb.from('player_blocks').delete().eq('blocker_id', 3);
    await place(g, 3, { hidden: true });
    await ok(6, 'group-link-preview', { token: t });
    assert.deepEqual(await bell(TITLE.requests), [], 'looking is not asking');
    await ok(6, 'group-join', { token: t }); await ok(6, 'group-join', { token: t });
    assert.deepEqual([await bell(TITLE.requests), pushes().length], [[1, 2], 1], 'not a member, nor who hid the group');
    assert.equal((await db.all('notifications'))[0].body, 'طلب انضمام أو أكثر ينتظر الموافقة في مجموعة حلقة الفجر');
    assert.ok(!JSON.stringify(sent).includes('لاعب 6'));
    await place(g, 3, { hidden: false });
    await ok(7, 'group-join', { token: t });
    assert.deepEqual([await bell(TITLE.requests), pushes().length, pushes()[1].receiverIds], [[1, 2, 3], 2, ['3']], 'the two were told a moment ago');
    for (const n of await db.all('notifications')) await db.set('notifications', { id: n.id }, { created_at: ago(31 * 60_000) });
    await place(g, 2, { muted_until: ahead(HOUR) });
    await ok(1, 'group-settings', { groupId: g, link: 'leader' });
    await ok(8, 'group-join', { token: t });
    assert.deepEqual(pushes().at(-1).receiverIds, ['1'], 'the leader alone answers now');
    assert.deepEqual(await bell(TITLE.requests), [1, 2, 3], 'in the place of the old one');
  });
  test('stopped by the administration: every member; not when it is lifted, repeated, or while the groups are hidden', async () => {
    const { notifySuspended } = await import('../api/_lib/groupNotifications.ts');
    const { signAdminToken } = await import('../api/_lib/jwt.ts');
    await db.put('admins', { id: 10, username: 'a10', name: 'المؤسس', password: 'x', role: 'FOUNDER', isSuperAdmin: false, canManageUsers: false, player_id: null, revoked_at: null, token_version: 0, permissions: null });
    const g = await four();
    await ok(4, 'group-leave', { groupId: g });
    await ok(2, 'group-report', { groupId: g, kind: 'group', reason: 'other' });
    await quiet(g);
    const stop = (suspended: boolean) => run(admin, 'POST', { action: 'groups' }, { op: 'suspend', groupId: g, suspended }, { authorization: `Bearer ${signAdminToken({ adminId: 10, username: 'a10', tv: 0 })}` });
    assert.equal((await stop(true)).status, 200); assert.equal((await stop(true)).status, 200);
    assert.deepEqual([await bell(TITLE.suspended), pushes().length], [[1, 2, 3], 1]);
    await quiet(g);
    assert.equal((await stop(false)).status, 200);
    for (const [chat, groups] of [[false, true], [true, false]]) { await switches(chat, groups); await notifySuspended(g); assert.equal((await stop(true)).status, 200); await stop(false); }
    assert.deepEqual([await db.all('notifications'), pushes()], [[], []]);
  });
  test('the switch of the player: every kind, and the friends\' one stops them too', async () => {
    const g = await four();
    assert.equal((await ok(2, 'group-invites')).notify, true, 'on until they turn it off');
    await ok(2, 'group-add-setting', { whoCanAdd: 'friends' });
    assert.deepEqual(await ok(2, 'group-add-setting', { notify: false }), { success: true, notify: false });
    const mine = await ok(2, 'group-invites');
    assert.deepEqual([mine.notify, mine.whoCanAdd], [false, 'friends'], 'the other setting stays');
    for (const bad of [null, 'false', 0]) assert.equal((await api(2, 'group-add-setting', { notify: bad })).status, 400);
    // Row 8, where the database has no table of preferences
    await proxyDb.from('system_settings').upsert({ id: 8, version_control: { playerNotificationPrefs: [{ playerId: 3, friendsEnabled: false }] } }, { onConflict: 'id' });
    const real = proxyDb.from;
    proxyDb.from = (t: string) => (t === 'player_notification_prefs' ? { select: async () => ({ data: null, error: { code: '42P01' } }) } : real(t));
    try {
      await say(1, g, 'أ');
      assert.deepEqual([await bell(TITLE.messages), pushes()[0].receiverIds], [[4], ['4']]);
      await ok(1, 'group-remove', { groupId: g, playerId: 2 }); await ok(1, 'group-remove', { groupId: g, playerId: 3 });
      assert.deepEqual(await bell(TITLE.removed), []);
    } finally { proxyDb.from = real; }
    await ok(2, 'group-add-setting', { notify: true });
    assert.equal((await ok(2, 'group-invites')).notify, true);
  });
  test('before SQL 50: all of them come, and the app is not told of a switch', async () => {
    const g = await four();
    await db.without50();
    const mine = await ok(2, 'group-invites');
    assert.deepEqual(['notify' in mine, mine.whoCanAdd], [false, 'ask']);
    assert.deepEqual([(await api(2, 'group-add-setting', { notify: false })).status, await code(2, 'group-add-setting', { whoCanAdd: 'nobody' })], [503, 'ok']);
    await say(1, g, 'أ');
    assert.deepEqual(await bell(TITLE.messages), [2, 3, 4]);
  });
  test('one that cannot be saved or sent stops nothing, and the log has no name', async () => {
    const g = await four();
    const real = proxyDb.from;
    proxyDb.from = (t: string) => { if (t === 'notifications') throw new Error('حلقة الفجر is down'); return real(t); };
    try {
      const r = await say(1, g, 'أ');
      assert.equal(r.status, 200);
      assert.match(r.log, /group notification failed/);
      assert.ok(!r.log.includes('حلقة'));
      assert.equal(await code(1, 'group-remove', { groupId: g, playerId: 2 }), 'ok');
    } finally { proxyDb.from = real; }
  });
  test('hidden: nothing is asked for, saved or sent', async () => {
    const g = await four();
    await switches(true, false); asked = [];
    await say(1, g, 'أ'); await api(1, 'group-invite', { groupId: g, playerId: 5 }); await api(1, 'group-remove', { groupId: g, playerId: 2 });
    assert.ok(!asked.some((t) => t === 'notifications' || t.startsWith('group')));
    await switches(true, true);
    assert.deepEqual([await db.all('notifications'), pushes()], [[], []]);
  });
  test('more than twenty members: still each on their own channel', async () => {
    const g = await create();
    for (let id = 10; id < 38; id++) { await player(id); await seat(g, id); }
    await quiet(g);
    await say(1, g, 'أ');
    assert.equal((await bell(TITLE.messages)).length, 28);
    assert.equal(channels.filter((c) => /^notifications-\d+$/.test(c)).length, 28);
    assert.ok(channels.every((c) => /^(notifications-\d+|group-[0-9a-f]{64})$/.test(c)));
    assert.equal(pushes().length, 1);
  });
  test('SQL 50 adds one column and nothing else', () => {
    const sql = read('supabase/hotfix/50-groups-notifications.sql').replace(/--.*$/gm, '');
    assert.equal([...sql.matchAll(/ADD COLUMN/g)].length, 1);
    assert.ok(!/CREATE|GRANT|REVOKE|DROP|SECURITY DEFINER/.test(sql));
    assert.match(sql, /ADD COLUMN IF NOT EXISTS notify boolean NOT NULL DEFAULT true/);
    assert.match(read('supabase/hotfix/50-rollback.sql'), /DROP COLUMN IF EXISTS notify;/);
  });
});

describe('beside the rest', () => {
  test('SQL 47: server only, nothing before it changed, and the existing reports are not touched', () => {
    const code47 = read('supabase/hotfix/47-groups-safety.sql').replace(/--.*$/gm, '');
    const back = read('supabase/hotfix/47-rollback.sql').replace(/--.*$/gm, '');
    const before = ['43-groups-core', '44-groups-roles', '45-groups-add-anyone', '46-groups-messages'].map((f) => read(`supabase/hotfix/${f}.sql`)).join('');
    const made = [...code47.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?\$function\$([\s\S]*?)\$function\$/g)];
    assert.equal(made.length, 4);
    for (const [text, name] of made) {
      assert.match(text, /SECURITY INVOKER\s+SET search_path = public, pg_temp/, name);
      assert.ok(!before.includes(`FUNCTION public.${name}(`), `${name}: a new one`);
      assert.equal(code47.split(`'${name}'`).length - 1, 4, `${name}: in both fingerprints, the grants and the verification`);
      assert.ok(back.includes(`DROP FUNCTION IF EXISTS public.${name}(`), name);
    }
    assert.ok(!/(player_reports|question_reports|chat_\w+|system_settings)\b/.test((code47 + back).replace(/'chat\\_%'/g, '')));
    assert.ok(!/CREATE POLICY|ALTER PUBLICATION|SECURITY DEFINER/i.test(code47));
    assert.equal([...code47.matchAll(/ENABLE ROW LEVEL SECURITY/g)].length, 3);
  });
  test('SQL 45: two functions of 43 with only the new choice in them, and its rollback gives them back word for word', () => {
    const [f43, f45, back] = ['43-groups-core', '45-groups-add-anyone', '45-rollback'].map((f) => read(`supabase/hotfix/${f}.sql`));
    const all = (text: string) => Object.fromEntries([...text.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?\$function\$;/g)].map((m) => [m[1], m[0].split('\n')]));
    const [before, now, after] = [all(f43), all(f45), all(back)];
    assert.deepEqual([Object.keys(now), Object.keys(after)], [['group_check_add', 'group_invite'], ['group_check_add', 'group_invite']]);
    for (const name of Object.keys(now)) {
      assert.deepEqual(after[name], before[name], name);
      const added = now[name].filter((line) => !before[name].includes(line));
      assert.ok(added.length <= 3 && added.some((line) => line.includes("'anyone'")), `${name}: ${added.join('|')}`);
    }
    assert.ok(!/system_settings|DROP TABLE/.test(f45));
  });
  test('SQL 46: server only, a lock before every read, the copy before the text goes, and nothing of the files before it changed', () => {
    const code46 = read('supabase/hotfix/46-groups-messages.sql').replace(/--.*$/gm, '');
    const before = read('supabase/hotfix/43-groups-core.sql') + read('supabase/hotfix/44-groups-roles.sql');
    const back = read('supabase/hotfix/46-rollback.sql').replace(/--.*$/gm, '');
    const made = [...code46.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?\$function\$([\s\S]*?)\$function\$/g)];
    assert.equal(made.length, 7);
    for (const [text, name] of made) {
      assert.match(text, /SECURITY INVOKER\s+SET search_path = public, pg_temp/, name);
      assert.ok(!before.includes(`FUNCTION public.${name}(`), `${name}: a new one`);
      assert.equal(code46.split(`'${name}'`).length - 1, 4, `${name}: in both fingerprints, the grants and the verification`);
      assert.ok(back.includes(`DROP FUNCTION IF EXISTS public.${name}(`), name);
    }
    const body = (name: string) => made.find((m) => m[1] === name)![2];
    for (const [name, lock] of [['group_react', 'for share'], ['group_delete_message', 'for update'], ['group_pin_message', 'for update']]) {
      assert.ok(body(name).indexOf(lock) > 0 && body(name).indexOf(lock) < body(name).search(/group_change_check|public\.group_members|group_sees/), name);
    }
    assert.ok(body('group_delete_message').indexOf('insert into public.group_deleted_texts') < body('group_delete_message').indexOf('set body = null'));
    assert.ok(!/(ALTER|DROP) (TABLE|FUNCTION) (?!public\.group_(reactions|hidden_messages))/i.test(code46));
    assert.ok(!/system_settings/.test(code46 + back) && !/DROP TABLE IF EXISTS (?!public\.group_reactions, public\.group_hidden_messages;)/.test(back));
  });
  test('SQL 44: server only, a lock before every read, and nothing of 43 or the chat changed', () => {
    const code44 = read('supabase/hotfix/44-groups-roles.sql').replace(/--.*$/gm, '');
    const made = [...code44.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?\$function\$([\s\S]*?)\$function\$/g)];
    assert.equal(made.length, 11);
    const code43 = read('supabase/hotfix/43-groups-core.sql');
    const back = read('supabase/hotfix/44-rollback.sql').replace(/--.*$/gm, '');
    for (const [text, name, body] of made) {
      assert.match(text, /SECURITY INVOKER\s+SET search_path = public, pg_temp/, name);
      assert.ok(!code43.includes(`FUNCTION public.${name}(`), `${name}: not one of 43`);
      assert.equal(code44.split(`'${name}'`).length - 1, 4, `${name}: in both fingerprints, the grants and the verification`);
      assert.ok(back.includes(`DROP FUNCTION IF EXISTS public.${name}(`), name);
      if (['group_change_check', 'group_link_refuses'].includes(name)) continue;
      const check = body.search(/group_change_check|group_link_refuses/);
      assert.ok(body.indexOf('for update') > 0 && body.indexOf('for update') < check, `${name}: the lock, then the role of now`);
    }
    for (const [, name] of code44.matchAll(/group_limit\(p_limits, '(\w+)'\)/g)) assert.ok(name in GROUP_LIMITS, name);
    assert.ok(!/(ALTER|DROP) (TABLE|FUNCTION) (?!public\.group_(links|join_requests))/i.test(code44));
    assert.ok(!/UPDATE public\.system_settings|INSERT INTO public\.system_settings/.test(code44), 'the switch is left to its owner');
    assert.ok(!/public\.(chat|support|players)|public\.group(s|_members|_messages|_events|_invites)\b/.test(back));
  });

  test('no action has two owners, and the private chat, the support and the app do not know the groups', async () => {
    const { SUPPORT_ACTIONS } = await import('../api/_lib/support.ts');
    const { CHAT_ACTIONS } = await import('../api/_lib/chat.ts');
    for (const action of Object.keys(EVERY)) assert.ok(!CHAT_ACTIONS.has(action) && !SUPPORT_ACTIONS.has(action), action);
    for (const file of ['chat.ts', 'support.ts', 'supportAdmin.ts', 'chatSafety.ts', 'chatCrypto.ts', 'chatContent.ts', 'chatLive.ts']) {
      assert.ok(!/group_(members|messages|send|list)|groups\.js/.test(read(`api/_lib/${file}`)), file);
    }
    for (const file of readdirSync(new URL('../api/_lib/', import.meta.url)).filter((n) => /^group(s|Common|Messages|MessageActions|Invites|Safety|Roles|Links|Reports|Admin)\.ts$/.test(n))) {
      assert.ok(!/from\('(chat|support)_/.test(read(`api/_lib/${file}`)), file);
    }
  });

  test('SQL 43: server only, the same limits as the server, a lock before every read of a role, and nothing changed of the chat', () => {
    const sql = read('supabase/hotfix/43-groups-core.sql');
    const code43 = sql.replace(/--.*$/gm, '');
    const made = [...code43.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?\$function\$([\s\S]*?)\$function\$/g)];
    assert.equal(made.length, 22);
    for (const [text, name] of made) {
      assert.match(text, /SECURITY INVOKER\s+SET search_path = public, pg_temp/, name);
      assert.match(name, /^group_/);
      assert.equal(code43.split(`'${name}'`).length - 1, 2, `${name}: in the grants and in the verification`);
    }
    for (const name of ['group_create', 'group_send', 'group_invite', 'group_invite_answer', 'group_add_member', 'group_transfer']) {
      const body = made.find((m) => m[1] === name)![2];
      const lock = body.indexOf('pg_advisory_xact_lock(43');
      assert.ok(lock > 0, name);
      if (name !== 'group_create') assert.ok(body.indexOf('for update') > lock, `${name}: the player first, then the group`);
    }
    for (const name of ['group_end_membership', 'group_delete', 'group_transfer', 'group_send']) {
      const body = made.find((m) => m[1] === name)![2];
      assert.ok(body.indexOf('for update') > 0 && body.indexOf('for update') < body.indexOf('from public.group_members'), name);
    }
    for (const [, name] of code43.matchAll(/group_limit\(p_limits, '(\w+)'\)/g)) assert.ok(name in GROUP_LIMITS, name);
    const both = code43 + read('supabase/hotfix/44-groups-roles.sql') + read('supabase/hotfix/46-groups-messages.sql') + read('supabase/hotfix/47-groups-safety.sql') + read('supabase/hotfix/49-groups-polls-cards.sql');
    for (const name of Object.keys(GROUP_LIMITS)) assert.ok(both.includes(`group_limit(p_limits, '${name}')`), name);
    assert.ok(sql.includes(`char_length(name) BETWEEN ${GROUP_NAME_MIN} AND ${GROUP_NAME_MAX}`));
    assert.ok(sql.includes(`char_length(description) <= ${GROUP_DESCRIPTION_MAX}`));
    assert.ok(sql.includes(`icon BETWEEN 1 AND ${GROUP_ICONS} AND color BETWEEN 1 AND ${GROUP_COLORS}`));
    assert.ok(!/(ALTER|DROP|UPDATE|INSERT INTO|DELETE FROM|CREATE OR REPLACE FUNCTION) (TABLE )?(IF EXISTS )?public\.(chat|support|players|notifications|friendships|player_)/i.test(code43));
    const back = read('supabase/hotfix/43-rollback.sql').replace(/--.*$/gm, '');
    for (const [, name] of made) assert.ok(back.includes(`DROP FUNCTION IF EXISTS public.${name}(`), name);
    assert.ok(!/public\.(chat|support|players)/.test(back));
  });
});
