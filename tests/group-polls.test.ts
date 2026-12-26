/**
 * The polls of the groups (api/_lib/groupPolls.ts, SQL 49 and 51), through api/friends.ts. Offline: helpers/groups-db.ts.
 * GROUPS_TEST_DB runs the same tests on a Postgres that holds the SQL files (see that helper).
 *   node --import tsx --experimental-test-module-mocks --test tests/group-polls.test.ts
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';
import { packContent, readContent } from '../api/_lib/chatContent.ts';

process.env.CHAT_ENCRYPTION_KEY = 'ef'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
const MIN = 60_000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const openDb: () => Promise<GroupsDb> = process.env.GROUPS_TEST_DB
  ? (await import(process.env.GROUPS_TEST_DB)).openGroupsDb : async () => new FakeGroupsDb();

let db: GroupsDb;
let pushed: any[] = [];
let signals: { name: string; message: any }[] = [];
let broken = false;
const proxyDb: any = {
  from: (t: string) => db.client.from(t),
  rpc: async (n: string, a: any) => (broken && n === 'group_poll_stands' ? { data: null, error: { code: 'XX000', message: 'down' } } : db.client.rpc(n, a)),
  channel: (name: string) => ({ send: async (message: any) => { signals.push({ name, message }); return 'ok'; } }), removeChannel: async () => ({}),
};
let friends: any;
let S: typeof import('../api/_lib/playerSession.ts');
const token: Record<number, string> = {};
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { pushed.push(p); }, resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  friends = (await import('../api/friends.ts')).default;
});

const KEY = 'ab'.repeat(32);
let group = 0;
/** 1001 leads, 1002 is an admin, 1003 to 1005 are members, 1006 is a stranger. Long numbers: one of them in an answer is found as text. */
beforeEach(async () => {
  db = await openDb();
  S.__clearSessionCacheForTests();
  broken = false;
  for (const id of [1001, 1002, 1003, 1004, 1005, 1006]) {
    await db.put('players', { id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-${id}`, isBlocked: false, createdAt: ago(9 * DAY) });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  if (!process.env.GROUPS_TEST_DB) for (const id of [12, 14, 15]) await db.put('system_settings', { id, version_control: {} });
  await db.set('system_settings', { id: 12 }, { version_control: { chatVisible: true } });
  await db.set('system_settings', { id: 14 }, { version_control: { groupsVisible: true } });
  await db.put('groups', { name: 'حلقة الفجر', icon: 1, color: 1, created_by: 1001, client_id: randomUUID(), live_key: KEY });
  group = Number((await db.all('groups'))[0].id);
  for (const id of [1001, 1002, 1003, 1004, 1005]) await db.put('group_members', { group_id: group, player_id: id, role: id === 1001 ? 'leader' : id === 1002 ? 'admin' : 'member' });
  pushed = []; signals = [];
});

async function run(method: string, action: string, input: Row, as: number | null) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  const headers = as ? { authorization: `Bearer ${token[as]}` } : {};
  try { await friends(method === 'GET' ? { method, headers, query: { action, ...input } } : { method, headers, query: { action }, body: { action, ...input } }, res); } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, log: lines.join('\n') };
}
const api = (as: number | null, action: string, input: Row = {}) => run('POST', action, input, as);
const code = async (r: Promise<any>) => { const { status, body, log } = await r; return status === 200 ? 'ok' : body?.code ?? `${status} ${body?.error ?? log}`; };
const POLL = { question: 'متى نلتقي؟', options: ['بعد الفجر', 'بعد العصر', 'بعد العشاء'], seconds: 86_400, maxChoices: 1 };
const create = (as = 1001, more: Row = {}) => api(as, 'group-poll-create', { groupId: group, clientId: randomUUID(), ...POLL, ...more });
const made = async (as?: number, more?: Row): Promise<number> => { const r = await create(as, more); assert.equal(r.status, 200, JSON.stringify(r)); return r.body.message.seq; };
const vote = (as: number | null, seq: any, choices: any, more: Row = {}) => api(as, 'group-vote', { groupId: group, seq, choices, ...more });
const close = (as: number, seq: any) => api(as, 'group-poll-close', { groupId: group, seq });
const page = async (as: number, more: Row = {}) => { const r = await run('GET', 'group-messages', { groupId: String(group), ...more }, as); assert.equal(r.status, 200, r.log); return r.body; };
const stands = async (as: number, seq: number) => (await page(as)).polls?.find((p: any) => p.seq === seq);
const seat = (id: number, patch: Row) => db.set('group_members', { group_id: group, player_id: id }, patch);
const closesAt = (seq: number, closes_at: string) => db.set('group_polls', { group_id: group, seq }, { created_at: ago(2 * DAY), closes_at });

describe('making one', () => {
  test('a message like any other, encrypted, with the words for an older app; and how it stands', async () => {
    const r = await create(1001, { question: '  متى\n نلتقي؟ ' });
    assert.equal(r.status, 200, r.log);
    const m = r.body.message;
    assert.deepEqual([m.kind, m.mine, m.poll], ['poll', true, { question: POLL.question, options: POLL.options }]);
    assert.equal(m.body, 'استطلاع: متى نلتقي؟\n1. بعد الفجر\n2. بعد العصر\n3. بعد العشاء');
    const [p] = r.body.polls;
    assert.deepEqual([p.seq, p.maxChoices, p.closed, p.voters, p.counts, p.mine], [m.seq, 1, false, 0, [0, 0, 0], []]);
    assert.ok(Math.abs(Date.parse(p.closesAt) - Date.now() - DAY) < MIN);
    const row = (await db.all('group_messages')).find((x) => Number(x.seq) === m.seq)!;
    assert.match(row.body, /^v1:/);
    assert.ok(!JSON.stringify([await db.all('group_messages'), await db.all('group_polls'), await db.all('group_events')]).includes('الفجر'), 'the words are nowhere else');
    const seen = (await page(1003)).messages.at(-1);
    assert.deepEqual([seen.kind, seen.poll, seen.senderId, seen.mine], ['poll', m.poll, 1001, false]);
  });
  test('the dates', async () => {
    for (const [seconds, ms] of [[5, 5000], [30, 30_000], [2700, 0.75 * HOUR], [604_800, 7 * DAY]] as const) assert.ok(Math.abs(Date.parse((await create(1001, { seconds })).body.polls[0].closesAt) - Date.now() - ms) < 4000, `${seconds}`);
    assert.equal((await create(1001, { seconds: null, maxChoices: 3 })).body.polls[0].closesAt, null);
  });
  test('the lengths are checked by character before anything is encrypted', async () => {
    const long = '𝟙'.repeat(200); const option = '𝟙'.repeat(80);
    const r = await create(1001, { question: long, options: [option, ...'ابجدح'.split('').map((c) => c + option.slice(2))] });
    assert.deepEqual([r.status, r.body.message?.poll?.question === long, r.body.message?.poll?.options.length], [200, true, 6], JSON.stringify(r.body).slice(0, 200));
    const no = async (more: Row, words: RegExp) => { const x = await create(1001, more); assert.equal(x.status, 400, JSON.stringify(more)); assert.match(x.body.error, words); };
    await no({ question: long + 'ا' }, /اكتب السؤال/);
    for (const question of ['', '  \n', '\u200f', undefined, 5]) await no({ question }, /اكتب السؤال/);
    for (const options of [['أ'], [], undefined, 'أب', ['أ', ''], ['أ', 5], ['أ', option + 'ا'], ['1', '2', '3', '4', '5', '6', '7']]) await no({ options }, /خيارات/);
    for (const options of [['نعم', ' نعم '], ['نعم', 'لا', 'نعم\u200f']]) await no({ options }, /متطابقين/);
    for (const bad of [{ maxChoices: '1' }, { maxChoices: undefined }, { maxChoices: 0 }, { maxChoices: 4 }, { seconds: 0 }, { seconds: 4 }, { seconds: 7.5 }, { seconds: 604_801 }, { seconds: '60' }, { seconds: undefined }, { answer: 0 }, { answer: 4 }, { answer: null }, { answer: '1' }, { answer: 1, maxChoices: 2 }, { clientId: 'x' }, { groupId: 'x' }]) await no(bad, /طلب غير صالح/);
    assert.equal((await db.all('group_polls')).length, 1);
  });
  test('the leader and the admins; not a member, a stranger, a muted admin, nor in a suspended group', async () => {
    assert.deepEqual([await code(create(1001)), await code(create(1002))], ['ok', 'ok']);
    assert.deepEqual([await code(create(1003)), await code(create(1006))], ['GROUP_FORBIDDEN', 'GROUP_NOT_FOUND']);
    assert.equal((await api(null, 'group-poll-create', { groupId: group })).status, 401);
    const may = async (as: number) => (await run('GET', 'group-info', { groupId: String(group) }, as)).body.canPoll;
    assert.deepEqual([await may(1001), await may(1002), await may(1003)], [true, true, undefined]);
    await seat(1002, { write_muted_until: ago(-HOUR) });
    assert.deepEqual([await code(create(1002)), await may(1002)], ['GROUP_MUTED', undefined]);
    await db.set('groups', { id: group }, { suspended_at: ago(0) });
    assert.deepEqual([await code(create(1001)), await may(1001)], ['GROUP_SUSPENDED', undefined]);
  });
  test('five open: a closed, an ended or a deleted one makes room', async () => {
    const seqs: number[] = []; for (let i = 0; i < 5; i++) seqs.push(await made());
    const full = await create(1002);
    assert.deepEqual([full.status, full.body.code], [409, 'GROUP_POLLS_FULL']);
    assert.match(full.body.error, /5 استطلاعات/);
    await close(1001, seqs[0]); assert.deepEqual([await code(create()), await code(create())], ['ok', 'GROUP_POLLS_FULL']);
    await closesAt(seqs[1], ago(1)); assert.deepEqual([await code(create()), await code(create())], ['ok', 'GROUP_POLLS_FULL']);
    await api(1001, 'group-delete-for-all', { groupId: group, seq: seqs[2] }); assert.deepEqual([await code(create()), await code(create())], ['ok', 'GROUP_POLLS_FULL']);
  });
  test('the same request again: one poll, as it was saved, and one notification', async () => {
    const clientId = randomUUID();
    const first = await create(1001, { clientId }); const seq = first.body.message.seq;
    await vote(1003, seq, [2]);
    pushed = []; signals = [];
    const again = await create(1001, { clientId, question: 'غيره' });
    assert.deepEqual([again.body.duplicate, again.body.message, again.body.polls[0].counts], [true, first.body.message, [0, 1, 0]]);
    assert.deepEqual([(await db.all('group_polls')).length, pushed.length, signals.length], [1, 0, 0]);
    const both = randomUUID(); const two = await Promise.all([create(1001, { clientId: both }), create(1001, { clientId: both })]);
    assert.deepEqual([two.map((r) => r.status), new Set(two.map((r) => r.body.message.seq)).size, (await db.all('group_polls')).length], [[200, 200], 1, 2]);
    // The number of a message that is not a poll
    const text = randomUUID(); await api(1001, 'group-send', { groupId: group, clientId: text, body: 'سلام' });
    assert.equal(await code(create(1001, { clientId: text })), 'GROUP_BAD_REQUEST');
  });
  test('"new messages", as any message; a bad word is a warning only', async () => {
    await made(); assert.ok(pushed.length > 0);
    assert.ok(!JSON.stringify(pushed).includes('نلتقي'), 'never the words');
    const kinds = new Set(pushed.map((p) => p.metadata?.type));
    pushed = []; await db.set('group_members', { group_id: group }, { notified_at: null });
    await api(1001, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' });
    assert.deepEqual(new Set(pushed.map((p) => p.metadata?.type)), kinds);
    const r = await create(1001, { options: ['نعم', 'غبي'] });
    assert.deepEqual([r.status, Boolean(r.body.warning), (await db.all('group_word_warnings')).length], [200, Boolean(r.body.warning), r.body.warning ? 1 : 0]);
  });
});

describe('voting', () => {
  test('one choice: given, changed, taken back; each with an empty signal and no notification', async () => {
    const seq = await made(); pushed = []; signals = [];
    const step = async (as: number, choices: number[]) => { const r = await vote(as, seq, choices); assert.equal(r.status, 200, r.log); const [p] = r.body.polls; return [p.voters, p.counts, p.mine]; };
    assert.deepEqual(await step(1003, [1]), [1, [1, 0, 0], [1]]);
    assert.deepEqual(await step(1004, [1]), [2, [2, 0, 0], [1]]);
    assert.deepEqual(await step(1003, [3]), [2, [1, 0, 1], [3]]);
    assert.deepEqual(await step(1003, [3]), [2, [1, 0, 1], [3]]);
    assert.deepEqual(await step(1003, []), [1, [1, 0, 0], []]);
    assert.equal(signals.length, 4, 'not for the vote that changed nothing');
    assert.deepEqual(signals[0], { name: `group-${KEY}`, message: { type: 'broadcast', event: 'changed', payload: {} } });
    assert.equal(pushed.length, 0);
    assert.deepEqual([(await stands(1004, seq)).mine, (await stands(1005, seq)).mine], [[1], []]);
  });
  test('several choices; what does not fit is refused and changes nothing', async () => {
    const many = await made(1001, { maxChoices: 3 }); const one = await made();
    assert.deepEqual((await vote(1003, many, [3, 1])).body.polls[0], { seq: many, maxChoices: 3, closesAt: (await stands(1003, many)).closesAt, closed: false, voters: 1, counts: [1, 0, 1], mine: [1, 3] });
    for (const [seq, choices] of [[one, [1, 2]], [many, [4]], [many, [1, 1]], [many, [0]], [many, ['1']], [many, [1.5]], [many, '1'], [many, null], [many, [1, 2, 3, 4, 5, 6, 7]], ['x', [1]]]) assert.equal((await vote(1003, seq, choices)).status, 400, JSON.stringify(choices));
    assert.deepEqual((await stands(1003, many)).counts, [1, 0, 1]);
  });
  test('no more than the poll takes; one made before SQL 51 stays as it was', async () => {
    const two = await made(1001, { maxChoices: 2 });
    assert.deepEqual([await code(vote(1003, two, [1, 2, 3])), await code(vote(1003, two, [1, 3])), (await stands(1003, two)).mine, await code(vote(1003, two, []))], ['GROUP_BAD_REQUEST', 'ok', [1, 3], 'ok']);
    const { GROUP_LIMITS } = await import('../api/_lib/groupLimits.ts');
    const old = async (p_multiple: boolean) => {
      const body = (await db.all('group_messages')).find((m) => Number(m.seq) === two)!.body;
      const { data } = await db.client.rpc('group_poll_create', { p_group: group, p_player: 1001, p_client_id: randomUUID(), p_body: body, p_options: 3, p_multiple, p_duration: 'day', p_limits: GROUP_LIMITS });
      return Number(data.seq);
    };
    const [one, many] = [await old(false), await old(true)];
    assert.deepEqual([(await stands(1003, one)).maxChoices, (await stands(1003, many)).maxChoices], [1, 3]);
    assert.deepEqual([await code(vote(1003, one, [1, 2])), await code(vote(1003, one, [2])), await code(vote(1003, one, [])), await code(vote(1003, many, [1, 2, 3]))], ['GROUP_BAD_REQUEST', 'ok', 'ok', 'ok']);
  });
  test('who may: also the muted, and where only the admins write; not a stranger, who left, nor in a suspended group', async () => {
    const seq = await made();
    await seat(1003, { write_muted_until: ago(-HOUR) });
    await db.set('groups', { id: group }, { settings: { write: 'admins' } });
    assert.deepEqual([await code(vote(1003, seq, [1])), await code(vote(1004, seq, [1])), await code(vote(1006, seq, [1])), (await vote(null, seq, [1])).status], ['ok', 'ok', 'GROUP_NOT_FOUND', 401]);
    await api(1004, 'group-leave', { groupId: group });
    assert.deepEqual([await code(vote(1004, seq, [2])), (await stands(1001, seq)).counts], ['GROUP_NOT_FOUND', [2, 0, 0]], 'the vote of who left stays counted');
    await db.set('groups', { id: group }, { suspended_at: ago(0) });
    assert.deepEqual([await code(vote(1003, seq, [2])), await code(vote(1003, seq, [])), (await stands(1003, seq)).counts], ['GROUP_SUSPENDED', 'GROUP_SUSPENDED', [2, 0, 0]]);
  });
  test('only a poll this player sees', async () => {
    const seq = await made();
    const text = (await api(1001, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' })).body.message.seq;
    assert.deepEqual([await code(vote(1003, text, [1])), await code(vote(1003, 999, [1])), await code(close(1001, text))], ['GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE', 'GROUP_NO_MESSAGE']);
    await api(1003, 'group-delete-for-me', { groupId: group, seq });
    await db.put('player_blocks', { blocker_id: 1004, blocked_id: 1001 });
    await seat(1005, { from_seq: text });
    for (const as of [1003, 1004, 1005]) assert.deepEqual([await code(vote(as, seq, [1])), (await page(as, { polls: String(seq) })).polls], ['GROUP_NO_MESSAGE', undefined], String(as));
  });
  test('ended: by its date or by an admin', async () => {
    const seq = await made(); await vote(1003, seq, [1]);
    await closesAt(seq, ago(1));
    assert.deepEqual([await code(vote(1003, seq, [2])), await code(vote(1003, seq, [])), await stands(1003, seq).then((p) => [p.closed, p.counts])], ['GROUP_POLL_CLOSED', 'GROUP_POLL_CLOSED', [true, [1, 0, 0]]]);
  });
  test('together: several players, and the same player twice', async () => {
    const seq = await made(1001, { maxChoices: 3 }); const all = [1001, 1002, 1003, 1004, 1005];
    const r = await Promise.all(all.map((id, i) => vote(id, seq, [1 + (i % 3)])));
    assert.deepEqual([r.map((x) => x.status), (await stands(1001, seq)).voters, (await stands(1001, seq)).counts], [[200, 200, 200, 200, 200], 5, [2, 2, 1]]);
    const one = await made(); await Promise.all([vote(1003, one, [1]), vote(1003, one, [2])]);
    const p = await stands(1003, one); assert.deepEqual([p.voters, p.counts.reduce((a: number, b: number) => a + b), p.mine.length], [1, 1, 1]);
  });
});

describe('closing', () => {
  test('who made it, the leader or an admin; for good, and told once by an empty signal', async () => {
    const seq = await made(1002); await vote(1003, seq, [2]); pushed = []; signals = [];
    assert.deepEqual([await code(close(1003, seq)), await code(close(1006, seq))], ['GROUP_FORBIDDEN', 'GROUP_NOT_FOUND']);
    const r = await close(1001, seq);
    assert.deepEqual([r.status, r.body.polls[0].closed, r.body.polls[0].counts], [200, true, [0, 1, 0]]);
    assert.deepEqual([await code(close(1002, seq)), await code(vote(1003, seq, [1])), signals.length, pushed.length], ['ok', 'GROUP_POLL_CLOSED', 1, 0]);
    assert.deepEqual(signals[0].message.payload, {});
    // An admin who is a member now still closes their own
    const own = await made(1002); await seat(1002, { role: 'member' });
    assert.equal(await code(close(1002, own)), 'ok');
  });
  test('not in a suspended group', async () => {
    const seq = await made(); await db.set('groups', { id: group }, { suspended_at: ago(0) });
    assert.equal(await code(close(1001, seq)), 'GROUP_SUSPENDED');
  });
  test('a vote with the closing or the deleting: it counts, or is refused', async () => {
    const a = await made(); const [v] = await Promise.all([code(vote(1003, a, [1])), close(1001, a)]);
    assert.ok(['ok', 'GROUP_POLL_CLOSED'].includes(v), v);
    assert.equal((await stands(1001, a)).voters, v === 'ok' ? 1 : 0);
    const b = await made(); const [w] = await Promise.all([code(vote(1003, b, [1])), api(1001, 'group-delete-for-all', { groupId: group, seq: b })]);
    assert.ok(['ok', 'GROUP_NO_MESSAGE'].includes(w), w);
    assert.deepEqual([await code(vote(1003, b, [2])), await stands(1003, b)], ['GROUP_NO_MESSAGE', undefined]);
  });
});

describe('as a message', () => {
  test('answered, pinned, reported, deleted; never forwarded', async () => {
    const seq = await made(); await vote(1003, seq, [1]);
    await api(1003, 'group-send', { groupId: group, clientId: randomUUID(), body: 'أفضل الفجر', replyTo: seq });
    assert.match((await page(1003)).messages.at(-1).replyTo.body, /^استطلاع: متى نلتقي؟/);
    assert.equal(await code(api(1002, 'group-pin-message', { groupId: group, seq, pinned: true })), 'ok');
    assert.deepEqual((await page(1003)).pinned[0].poll.options, POLL.options);
    const forward = await api(1003, 'group-forward', { groupId: group, seq, to: [{ groupId: group, clientId: randomUUID() }] });
    assert.deepEqual([forward.status, forward.body.code], [403, 'POLL_NOT_FORWARDED']);
    assert.equal(await code(api(1003, 'group-report', { groupId: group, kind: 'message', seq, reason: 'other', note: '' })), 'ok');
    await api(1001, 'group-delete-for-all', { groupId: group, seq });
    const m = (await page(1003)).messages.find((x: any) => x.seq === seq);
    assert.deepEqual([m.deleted, m.body, m.poll, (await page(1003)).polls], [true, '', undefined, undefined]);
    await db.client.rpc('group_purge_polls_cards', {});
    assert.deepEqual([(await db.all('group_polls')).length, (await db.all('group_poll_votes')).length], [0, 0]);
  });
  test('older ones the app still shows come when they are asked for', async () => {
    const seq = await made(); const last = (await api(1001, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' })).body.message.seq;
    assert.equal((await page(1003, { before: String(seq) })).polls, undefined);
    for (const asked of [`${seq}`, `x,${seq},-1,${seq},999`]) assert.deepEqual((await page(1003, { before: String(seq), polls: asked })).polls.map((p: any) => p.seq), [seq]);
    assert.equal((await page(1003, { before: String(last) })).polls[0].seq, seq);
  });
  test('the numbers cannot be read: the messages still come', async () => {
    const seq = await made(); broken = true;
    const body = await page(1003);
    assert.deepEqual([body.messages.at(-1).seq, body.messages.at(-1).poll.question, body.polls], [seq, POLL.question, undefined]);
  });
  test('before SQL 49: only the polls fail', async () => {
    await db.without49();
    for (const r of [await create(), await vote(1003, 1, [1]), await close(1001, 1)]) assert.deepEqual([r.status, r.body.code], [503, 'GROUPS_UNAVAILABLE']);
    assert.equal(await code(api(1001, 'group-send', { groupId: group, clientId: randomUUID(), body: 'سلام' })), 'ok');
    assert.equal((await page(1003)).messages.length, 1);
  });
});

describe('a question with a right answer', () => {
  const QUIZ = { question: 'كم آية في سورة الكوثر؟', options: ['آيتان', 'ثلاث', 'أربع'], answer: 2 };
  test('the answer is kept as a number, and told to nobody who has not answered: not in the message, nor how it stands', async () => {
    const r = await create(1001, QUIZ);
    assert.deepEqual([r.status, r.body.message.poll, r.body.message.body.startsWith('سؤال: ')], [200, { question: QUIZ.question, options: QUIZ.options, quiz: true }, true], JSON.stringify(r.body));
    assert.deepEqual([r.body.polls[0].quiz, r.body.polls[0].answer, r.body.polls[0].counts, r.body.polls[0].maxChoices], [true, 2, [0, 0, 0], 1], 'who wrote it knows');
    const seq = r.body.message.seq;
    await vote(1004, seq, [2]);
    for (const as of [1002, 1003]) {
      const p = await stands(as, seq);
      assert.deepEqual(p, { seq, maxChoices: 1, closesAt: p.closesAt, closed: false, voters: 1, mine: [], quiz: true }, 'an admin neither');
      assert.doesNotMatch(JSON.stringify(await page(as)), /"answer"|"counts"/);
    }
  });
  test('one answer, for good: right or wrong at once, the same again is no failure, another is refused', async () => {
    const seq = await made(1001, QUIZ); signals = [];
    const wrong = (await vote(1003, seq, [3])).body.polls[0];
    assert.deepEqual([wrong.mine, wrong.answer, wrong.counts, wrong.voters], [[3], 2, [0, 0, 1], 1]);
    assert.deepEqual([(await vote(1004, seq, [2])).body.polls[0].counts, signals.length], [[0, 1, 1], 2]);
    assert.deepEqual([await code(vote(1003, seq, [2])), await code(vote(1003, seq, [])), await code(vote(1003, seq, [3])), await code(vote(1005, seq, [])), await code(vote(1005, seq, [1, 2])), await code(vote(1005, seq, [4]))],
      ['GROUP_QUIZ_ANSWERED', 'GROUP_BAD_REQUEST', 'ok', 'GROUP_BAD_REQUEST', 'GROUP_BAD_REQUEST', 'GROUP_BAD_REQUEST']);
    const both = await Promise.all([vote(1005, seq, [1]), vote(1005, seq, [2])]);
    assert.deepEqual([both.map((x) => x.status).sort(), (await stands(1005, seq)).mine.length, (await stands(1005, seq)).voters], [[200, 409], 1, 3]);
    assert.equal(signals.length, 3);
  });
  test('who wrote it does not answer; another admin and the muted do; not a stranger, nor who joined after it', async () => {
    const seq = await made(1002, QUIZ);
    await seat(1003, { write_muted_until: ago(-HOUR) }); await seat(1005, { from_seq: seq });
    assert.deepEqual([await code(vote(1002, seq, [2])), await code(vote(1001, seq, [2])), await code(vote(1003, seq, [1])), await code(vote(1006, seq, [2])), await code(vote(1005, seq, [2]))],
      ['GROUP_OWN_QUIZ', 'ok', 'ok', 'GROUP_NOT_FOUND', 'GROUP_NO_MESSAGE']);
    assert.deepEqual((await stands(1002, seq)).counts, [1, 1, 0]);
  });
  test('closed, or past its time: the right answer comes to everybody, and no more answers', async () => {
    const [closed, ended] = [await made(1001, QUIZ), await made(1001, QUIZ)];
    await close(1001, closed); await closesAt(ended, ago(1));
    for (const seq of [closed, ended]) {
      const p = await stands(1003, seq);
      assert.deepEqual([p.closed, p.answer, p.counts, p.mine], [true, 2, [0, 0, 0], []]);
      assert.equal(await code(vote(1003, seq, [2])), 'GROUP_POLL_CLOSED');
    }
  });
  test('the same request again: the first answer stays', async () => {
    const clientId = randomUUID();
    const first = await create(1001, { ...QUIZ, clientId }); const again = await create(1001, { ...QUIZ, answer: 3, seconds: 5, clientId });
    assert.deepEqual([again.body.duplicate, again.body.polls[0].answer, again.body.polls[0].closesAt], [true, 2, first.body.polls[0].closesAt]);
  });
  test('before SQL 51: only the polls fail', async () => {
    const seq = await made(); await db.without51();
    for (const r of [await create(), await vote(1003, seq, [1])]) assert.deepEqual([r.status, r.body.code], [503, 'GROUPS_UNAVAILABLE']);
    assert.deepEqual([await code(close(1001, seq)), (await page(1003)).polls, (await page(1003)).messages.length], ['ok', undefined, 1]);
  });
});

test('no answer tells of a player: not who voted, nor who closed it', async () => {
  const seq = await made(1002, { maxChoices: 3 });
  const answers: any[] = [];
  for (const id of [1003, 1004]) answers.push((await vote(id, seq, [1, 2])).body);
  answers.push((await close(1001, seq)).body, (await vote(1005, seq, [1])).body, (await create(1003)).body);
  for (const as of [1001, 1002, 1005]) answers.push((await page(as)).polls);
  assert.equal(answers.at(-1)[0].voters, 2);
  assert.doesNotMatch(JSON.stringify(answers), /100[1-6]|لاعب \d/);
  for (const p of answers.flatMap((a) => (Array.isArray(a) ? a : a.polls ?? []))) assert.deepEqual(Object.keys(p).sort(), ['closed', 'closesAt', 'counts', 'maxChoices', 'mine', 'seq', 'voters']);
  // In the page itself: only who wrote it, as with every message
  const m = (await page(1005)).messages.at(-1);
  assert.deepEqual([m.senderId, /1001|1003|1004/.test(JSON.stringify(m))], [1002, false]);
});

test('the form of a poll inside the text: it opens as it was packed, and a broken one is not a poll', () => {
  const poll = { question: 'س؟', options: ['1. أ', 'استطلاع: ب'] };
  assert.deepEqual(readContent(packContent({ text: '', poll }))!.poll, poll);
  assert.deepEqual(readContent(packContent({ text: '', poll: { ...poll, quiz: true } }))!.poll, { ...poll, quiz: true });
  for (const bad of ['\u0001m1;r\u0001س\nأ\nب', '\u0001m1;p\u0001س', '\u0001m1;p\u0001س\nأ', '\u0001m1;p\u0001س\nأ\n', '\u0001m1;p\u0001س\n1\n2\n3\n4\n5\n6\n7', '\u0001m1;p\u0001']) assert.equal(readContent(bad), null, JSON.stringify(bad));
  assert.equal(readContent('استطلاع: س؟\n1. أ\n2. ب')!.poll, undefined, 'typed by a player');
});
