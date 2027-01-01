/**
 * A second leader of a group (SQL 64): made by the first one, who stays. Offline: helpers/groups-db.ts.
 * GROUPS_TEST_DB runs the same tests on a Postgres that holds the SQL files (see that helper).
 * Run: node --import tsx --experimental-test-module-mocks --test tests/group-second-leader.test.ts
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';

process.env.CHAT_ENCRYPTION_KEY = 'ef'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const openDb: () => Promise<GroupsDb> = process.env.GROUPS_TEST_DB
  ? (await import(process.env.GROUPS_TEST_DB)).openGroupsDb : async () => new FakeGroupsDb();

let db: GroupsDb;
const proxyDb: any = {
  from: (t: string) => db.client.from(t), rpc: (n: string, a: any) => db.client.rpc(n, a),
  channel: () => ({ send: async () => {} }), removeChannel: async () => ({}),
};
let friends: any; let S: any; let G: any;
const token: Record<number, string> = {};
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async () => {}, resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  G = await import('../api/_lib/groupMessages.ts');
  friends = (await import('../api/friends.ts')).default;
});

/** 1 leads, 2 and 3 and 4 and 5 are members. */
let group = 0;
beforeEach(async () => {
  db = await openDb();
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 3, 4, 5, 6, 7]) {
    await db.put('players', { id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, createdAt: ago(216 * HOUR) });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  if (!process.env.GROUPS_TEST_DB) for (const id of [12, 14, 15]) await db.put('system_settings', { id, version_control: {} });
  await db.set('system_settings', { id: 12 }, { version_control: { chatVisible: true } });
  await db.set('system_settings', { id: 14 }, { version_control: { groupsVisible: true } });
  await db.set('system_settings', { id: 15 }, { version_control: { groupInviteLinks: true } });
  group = (await ok(1, 'group-create', { clientId: randomUUID(), name: 'حلقة الفجر' })).groupId;
  for (const id of [2, 3, 4, 5]) await db.put('group_members', { group_id: group, player_id: id, role: 'member' });
});

async function api(as: number, action: string, input: Row = {}) {
  const get = ['group-info', 'group-list', 'group-messages'].includes(action);
  let status = 200; let body: any;
  const res: any = { setHeader() {}, status(s: number) { status = s; return this; }, json(b: any) { body = b; return this; }, end() { return this; } };
  const [log, warn] = [console.error, console.warn];
  console.error = console.warn = () => {};
  try {
    await friends({ method: get ? 'GET' : 'POST', query: get ? { action, ...input } : { action }, body: get ? undefined : { action, ...input }, headers: { authorization: `Bearer ${token[as]}` }, socket: {} } as any, res);
  } finally { [console.error, console.warn] = [log, warn]; }
  return { status, body };
}
async function ok(as: number, action: string, input: Row = {}) {
  const r = await api(as, action, input);
  assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)}`);
  return r.body;
}
const code = async (as: number, action: string, input: Row = {}) => { const r = await api(as, action, { groupId: group, ...input }); return r.status === 200 ? 'ok' : r.body.code; };
const lead = (as: number, playerId: number, on = true) => code(as, 'group-co-leader', { playerId, on });
const info = (as: number) => ok(as, 'group-info', { groupId: group });
/** What the members are shown: { 1: 'leader', 2: 'member' }. */
const shown = async (as = 1) => Object.fromEntries((await info(as)).members.map((m: any) => [m.player.id, m.role]));
const seatOf = async (id: number) => (await db.all('group_members')).find((m) => Number(m.group_id) === group && m.player_id === id)!;

describe('made by the first leader, who stays', () => {
  test('both are shown as leaders, to everybody; only the two of them are told who is first', async () => {
    assert.equal((await info(1)).canCoLead, true);
    assert.equal(await lead(1, 2), 'ok');
    for (const as of [1, 2, 3]) assert.deepEqual(await shown(as), { 1: 'leader', 2: 'leader', 3: 'member', 4: 'member', 5: 'member' });
    const [one, two, three] = [await info(1), await info(2), await info(3)];
    assert.deepEqual([one.role, one.owner, one.canCoLead], ['leader', true, true]);
    assert.deepEqual([two.role, two.owner, two.canCoLead], ['leader', false, undefined]);
    assert.ok(!('owner' in three) && !('canCoLead' in three));
    assert.ok(!JSON.stringify(three.members).includes('owner') && !JSON.stringify(three.members).includes('co_leader'));
    assert.equal((await ok(2, 'group-list')).groups[0].role, 'leader');
    const last = (await ok(3, 'group-messages', { groupId: group })).messages.at(-1);
    assert.deepEqual([last.event, last.actorId, last.targetId], ['co_leader_on', 1, 2]);
  });
  test('taken back: an admin again, and the same once more changes nothing', async () => {
    await lead(1, 2);
    assert.equal(await lead(1, 2), 'ok');
    assert.equal(await lead(1, 2, false), 'ok');
    assert.equal((await shown())[2], 'admin');
    assert.equal(await lead(1, 2, false), 'ok');
    assert.equal((await db.all('group_events')).filter((e) => String(e.kind).startsWith('co_leader')).length, 2);
  });
  test('only by the first leader, for a member who is there, and within five with the admins', async () => {
    await ok(1, 'group-role', { groupId: group, playerId: 3, role: 'admin' });
    await lead(1, 2);
    for (const as of [2, 3, 4]) { assert.equal(await lead(as, 5), 'GROUP_FORBIDDEN'); assert.equal(await lead(as, as === 2 ? 3 : 2, false), 'GROUP_FORBIDDEN'); }
    assert.equal(await lead(6, 5), 'GROUP_NOT_FOUND');
    assert.equal(await lead(1, 6), 'GROUP_NO_MEMBER');
    assert.equal(await lead(1, 1), undefined, 'not to themselves');
    assert.equal(await code(1, 'group-co-leader', { playerId: 4, on: 'yes' }), undefined);
    await ok(1, 'group-role', { groupId: group, playerId: 4, role: 'admin' });
    await ok(1, 'group-role', { groupId: group, playerId: 5, role: 'admin' });
    await db.put('group_members', { group_id: group, player_id: 6, role: 'member' });
    assert.equal(await lead(1, 6), 'GROUP_STAFF_FULL');
    assert.equal(await lead(1, 5), 'ok', 'an admin already has a place');
    await db.set('players', { id: 4 }, { isBlocked: true });
    assert.equal(await lead(1, 4), 'GROUP_NOT_ALLOWED');
  });
});

describe('what the second leader may do', () => {
  beforeEach(async () => { await lead(1, 2); });
  test('the admins, every setting, and any message', async () => {
    assert.equal(await code(2, 'group-role', { playerId: 3, role: 'admin' }), 'ok');
    assert.equal(await code(2, 'group-settings', { edit: 'leader' }), 'ok');
    assert.equal(await code(3, 'group-update', { name: 'اسم آخر' }), 'GROUP_FORBIDDEN', 'kept from the admins');
    assert.equal(await code(2, 'group-update', { name: 'اسم آخر' }), 'ok');
    assert.equal(await code(2, 'group-settings', { link: 'leader' }), 'ok');
    assert.equal((await info(2)).canLink, true);
    assert.equal(await code(2, 'group-mute-member', { playerId: 3, hours: 1 }), 'ok');
    const seq = Number((await ok(3, 'group-messages', { groupId: group })).messages.at(-1).seq) + 1;
    await db.set('groups', { id: group }, { last_seq: seq + 1 });
    for (const [i, from] of [3, 2].entries()) await db.put('group_messages', { group_id: group, seq: seq + i, sender_id: from, client_id: randomUUID(), body: G.sealGroup('رسالة', group, from), created_at: ago(2 * HOUR) });
    assert.equal(await code(3, 'group-delete-for-all', { seq: seq + 1 }), 'GROUP_FORBIDDEN', 'an admin, for a message of a leader');
    assert.equal(await code(2, 'group-delete-for-all', { seq }), 'ok', 'of an admin');
    assert.equal(await code(2, 'group-delete-for-all', { seq: seq + 1 }), 'ok', 'their own after an hour');
    assert.equal(await code(2, 'group-role', { playerId: 3, role: 'member' }), 'ok');
    assert.equal(await code(2, 'group-role', { playerId: 3, role: 'admin' }), 'ok');
    assert.equal(await code(2, 'group-remove', { playerId: 3 }), 'ok');
    assert.equal(await code(2, 'group-ban', { playerId: 4 }), 'ok');
  });
  test('nothing to the first leader or to another like them, and not the group itself', async () => {
    await lead(1, 3);
    for (const playerId of [1, 3]) {
      assert.equal(await code(2, 'group-remove', { playerId }), 'GROUP_FORBIDDEN');
      assert.equal(await code(2, 'group-ban', { playerId }), 'GROUP_FORBIDDEN');
      assert.equal(await code(2, 'group-role', { playerId, role: 'member' }), 'GROUP_FORBIDDEN');
      assert.equal(await code(2, 'group-role', { playerId, role: 'admin' }), 'GROUP_FORBIDDEN');
      assert.equal(await code(2, 'group-mute-member', { playerId, hours: 1 }), 'GROUP_FORBIDDEN');
    }
    assert.equal(await code(2, 'group-transfer', { playerId: 4 }), 'GROUP_FORBIDDEN');
    assert.equal(await code(2, 'group-delete'), 'GROUP_FORBIDDEN');
    assert.deepEqual(await shown(), { 1: 'leader', 2: 'leader', 3: 'leader', 4: 'member', 5: 'member' });
  });
  test('an admin does nothing to them; the first leader anything', async () => {
    await ok(1, 'group-role', { groupId: group, playerId: 3, role: 'admin' });
    assert.equal(await code(3, 'group-remove', { playerId: 2 }), 'GROUP_FORBIDDEN');
    assert.equal(await code(3, 'group-mute-member', { playerId: 2, hours: 1 }), 'GROUP_FORBIDDEN');
    assert.equal(await code(1, 'group-mute-member', { playerId: 2, hours: 1 }), 'ok');
    assert.equal(await code(1, 'group-remove', { playerId: 2 }), 'ok');
  });
});

describe('leaving and passing it on', () => {
  test('the mark goes with the place: removed, made a member, or made the first', async () => {
    await lead(1, 2);
    await ok(1, 'group-role', { groupId: group, playerId: 2, role: 'member' });
    assert.equal((await seatOf(2)).co_leader, false);
    await lead(1, 2);
    await ok(2, 'group-leave', { groupId: group });
    assert.equal((await seatOf(2)).co_leader, false);
    await lead(1, 3);
    await ok(1, 'group-transfer', { groupId: group, playerId: 3 });
    assert.deepEqual([(await seatOf(3)).role, (await seatOf(3)).co_leader], ['leader', false]);
    assert.equal((await info(3)).owner, true);
    assert.equal((await shown())[1], 'admin');
  });
  test('the first leader leaves without choosing: to the second, before an older admin', async () => {
    await ok(1, 'group-role', { groupId: group, playerId: 3, role: 'admin' });
    await lead(1, 2);
    await ok(1, 'group-leave', { groupId: group });
    assert.deepEqual(await shown(2), { 2: 'leader', 3: 'admin', 4: 'member', 5: 'member' });
    assert.deepEqual([(await info(2)).owner, (await info(2)).canCoLead], [true, true]);
  });
});

test('before SQL 64: the groups work, without the button, and only this action fails', async () => {
  await db.without64!();
  const one = await info(1);
  assert.deepEqual([one.role, one.owner, one.canCoLead], ['leader', true, undefined]);
  assert.equal(await lead(1, 2), 'GROUPS_UNAVAILABLE');
  assert.equal(await code(1, 'group-role', { playerId: 2, role: 'admin' }), 'ok');
  assert.equal((await ok(2, 'group-list')).groups[0].role, 'admin');
});

test('SQL 64: starts only from the functions as their files left them, and its rollback gives those back word for word', () => {
  const read = (f: string) => readFileSync(new URL(`../supabase/hotfix/${f}`, import.meta.url), 'utf8');
  const [main, check, back] = [read('64-groups-second-leader.sql'), read('64-check.sql'), read('64-rollback.sql')];
  const files: Record<string, string> = {
    group_promote_next: '43-groups-core.sql', group_end_membership: '43-groups-core.sql', group_change_check: '44-groups-roles.sql',
    group_set_role: '44-groups-roles.sql', group_member_mute: '44-groups-roles.sql', group_delete_message: '46-groups-messages.sql',
  };
  for (const [name, file] of Object.entries(files)) {
    const whole = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?AS \\$function\\$([\\s\\S]*?)\\$function\\$;`).exec(read(file))!;
    const md5 = createHash('md5').update(whole[1].replace(/\s/g, '')).digest('hex');
    assert.ok(main.includes(`('${name}', '${md5}')`) && check.includes(`('${name}', '${md5}')`), name);
    assert.ok(back.includes(whole[0]), `${name} in the rollback`);
  }
  assert.doesNotMatch(main, /DELETE FROM|DROP TABLE|SECURITY DEFINER/);
});
