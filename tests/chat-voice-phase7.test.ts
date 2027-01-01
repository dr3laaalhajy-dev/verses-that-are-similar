/**
 * The voice messages of the groups, stage 7 (docs/voice-messages-design.md): the setting, sending, hearing, reporting, the administration, the screens.
 * Offline: helpers/groups-db.ts for the groups and a small bucket in memory. What SQL 59 does is tried apart, in a Postgres in memory.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-voice-phase7.test.ts
 */
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';
import { mp4, webm } from './helpers/voice-files.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'cd'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
Object.assign(process.env, { B2_S3_ENDPOINT: 's3.made-up-001.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' });
const HOUR = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const BARS = '0123456789abcdef'.repeat(3).slice(0, 40);
const FILE = webm({ seconds: 3 });
const voice = FILE.toString('base64');

/** SQL 57 to 59 for the groups, in short: what the routes need of them. */
class VoiceDb extends FakeGroupsDb {
  before59 = false;
  constructor() {
    super();
    const settings = this.group_settings_set.bind(this);
    (this as any).group_settings_set = (a: any) => {
      const { voice: who, ...rest } = a.p_patch;
      if (who === undefined) return settings(a);
      if (this.before59 || !['none', 'admins', 'all'].includes(who)) return { status: 'invalid' };
      // The leader's alone, as 'link' is
      const done = settings({ ...a, p_patch: { ...rest, link: this.rows('groups').find((g) => g.id === a.p_group)?.settings.link ?? 'admins' } });
      if (done.status !== 'ok') return done;
      const g = this.rows('groups').find((x) => x.id === a.p_group)!;
      g.settings = { ...g.settings, voice: who };
      return { status: 'ok', settings: g.settings };
    };
  }
  chat_voice_begin({ p_sender: me, p_friend, p_group, p_client_id: client, p_limits: l }: any) {
    assert.ok((p_friend === null) !== (p_group === null));
    if (this.rows('group_messages').some((m) => m.sender_id === me && m.client_id === client)) return { status: 'sent' };
    const g = this.rows('groups').find((x) => x.id === p_group && !x.deleted_at);
    const seat = g && this.rows('group_members').find((m) => m.group_id === p_group && m.player_id === me && m.status === 'active');
    if (!g || !seat) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    if (seat.write_muted_until > ago(0)) return { status: 'muted', until: seat.write_muted_until };
    if (seat.role === 'member' && g.settings.write === 'admins') return { status: 'admins_only' };
    if (!['admins', 'all'].includes(g.settings.voice)) return { status: 'voice_closed' };
    if (g.settings.voice === 'admins' && seat.role === 'member') return { status: 'voice_admins' };
    if (Date.now() - Date.parse(this.rows('players').find((p) => p.id === me)!.createdAt) < l.accountHours * HOUR) return { status: 'too_new' };
    const files = this.rows('chat_images').filter((i) => i.media === 'voice' && i.kind === 'live');
    if (files.filter((i) => i.sender_id === me).length >= l.perDay) return { status: 'day_full' };
    if (files.filter((i) => i.group_id === p_group).length >= l.groupPerDay) return { status: 'group_full' };
    const row = { id: randomUUID(), kind: 'live', media: 'voice', sender_id: me, client_id: client, friend_id: null, group_id: p_group, version_id: null, dropped: false, started_at: ago(0), created_at: ago(0) };
    this.rows('chat_images').push(row);
    return { status: 'ok', id: row.id };
  }
  chat_voice_count_read() { return 'ok'; }
  chat_auto_stop() { return false; }
  chat_image_keep({ p_image, p_report_kind, p_report }: any) {
    assert.equal(p_report_kind, 'group');
    const live = this.rows('chat_images').find((i) => i.id === p_image && i.kind === 'live');
    let copy = this.rows('chat_images').find((i) => i.kind === 'evidence' && i.report_id === p_report);
    if (copy?.version_id) return { status: 'done', id: copy.id };
    if (!live || live.dropped || !live.version_id) return { status: 'gone' };
    if (!copy) this.rows('chat_images').push(copy = { id: randomUUID(), kind: 'evidence', media: live.media, sender_id: live.sender_id, source_id: live.id, report_kind: p_report_kind, report_id: p_report, version_id: null, dropped: false, thumb_bytes: live.thumb_bytes, full_bytes: live.full_bytes });
    return { status: 'ok', id: copy.id, version: live.version_id };
  }
  chat_image_kept({ p_evidence, p_version }: any) { const copy = this.rows('chat_images').find((i) => i.id === p_evidence); if (copy) copy.version_id = p_version; return Boolean(copy); }
}

let db: GroupsDb;
let asked: string[] = [];
const proxyDb: any = {
  from: (t: string) => { asked.push(t); return db.client.from(t); }, rpc: (n: string, a: any) => { asked.push(n); return db.client.rpc(n, a); },
  channel: () => ({ send: async () => {} }), removeChannel: async () => ({}),
};
/** The bucket: name@version -> bytes. */
let files = new Map<string, Buffer>();
let b2: string[] = [];
let b2Down = false;
let onUpload: (() => Promise<unknown>) | undefined;
const realFetch = globalThis.fetch;
let friends: any; let admin: any;
let S: typeof import('../api/_lib/playerSession.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async () => {}, resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
  globalThis.fetch = (async (address: string, init: any) => {
    const url = new URL(address);
    const name = decodeURIComponent(url.pathname).replace('/made-up-test/', '');
    b2.push(init.method);
    if (b2Down) return new Response('', { status: 503 });
    const version = `v${b2.length}`;
    const from = init.headers['x-amz-copy-source'];
    if (from) {
      const [, source, of] = /^\/made-up-test\/(.+)\?versionId=(.+)$/.exec(from)!;
      if (!files.has(`${source}@${of}`)) return new Response('', { status: 404 });
      files.set(`${name}@${version}`, files.get(`${source}@${of}`)!);
      return new Response('<CopyObjectResult/>', { headers: { 'x-amz-version-id': version } });
    }
    if (init.method === 'PUT') { files.set(`${name}@${version}`, Buffer.from(init.body)); await onUpload?.(); return new Response('', { headers: { 'x-amz-version-id': version } }); }
    const key = `${name}@${url.searchParams.get('versionId')}`;
    if (!files.has(key)) return new Response('', { status: 404 });
    if (init.method === 'DELETE') { files.delete(key); return new Response(null, { status: 204 }); }
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.range)!;
    return new Response(new Uint8Array(files.get(key)!.subarray(Number(start), Number(end) + 1)), { status: 206 });
  }) as typeof fetch;
});
after(() => { globalThis.fetch = realFetch; });

const switches = async (chat: any, groups: any, shown: any) => {
  for (const [id, value] of [[12, { chatVisible: chat }], [14, { groupsVisible: groups }], [17, { chatVoiceVisible: shown }]] as const) await db.set('system_settings', { id }, { version_control: value });
};
/** Group 'G': 1 leads, 2 is an admin, 3 and 4 are members. 5 is outside. Voice: for all. */
let G: number;
let other: number;
const seat = (group_id: number, player_id: number, role = 'member', more: Row = {}) => db.put('group_members', { group_id, player_id, role, ...more });
const setting = (who: string | undefined, more: Row = {}, group = G) => db.set('groups', { id: group }, { settings: { ...(who ? { voice: who } : {}), ...more } });
beforeEach(async () => {
  db = new VoiceDb();
  files = new Map(); b2 = []; b2Down = false; onUpload = undefined;
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 3, 4, 5]) {
    await db.put('players', { id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, createdAt: ago(9 * 24 * HOUR) });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  for (const id of [12, 14, 17]) await db.put('system_settings', { id, version_control: {} });
  await switches(true, true, true);
  const create = async (as: number) => Number((await ok(as, 'group-create', { clientId: randomUUID(), name: 'حلقة الفجر' })).groupId);
  G = await create(1); other = await create(1);
  await seat(G, 2, 'admin'); await seat(G, 3); await seat(G, 4); await seat(other, 3);
  await setting('all'); await setting('all', {}, other);
  asked = [];
});

async function run(handler: any, method: string, input: Row, bearer?: string) {
  const headers: Record<string, string> = {};
  const res: any = { statusCode: 200, setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; }, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  const get = method === 'GET';
  try {
    await handler({ method, headers: bearer ? { authorization: `Bearer ${bearer}` } : {}, query: get ? Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) : { action: input.action }, body: get ? undefined : input }, res);
  } finally { Object.assign(console, saved); }
  return { status: res.statusCode as number, body: res.body, headers, log: lines.join('\n') };
}
const READS = ['group-list', 'group-info', 'group-messages', 'group-past', 'chat-voice'];
const api = (as: number, action: string, input: Row = {}) => run(friends, READS.includes(action) ? 'GET' : 'POST', { action, ...input }, token[as]);
const ok = async (as: number, action: string, input: Row = {}) => { const r = await api(as, action, input); assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)} ${r.log}`); return r.body; };
const send = (as: number, more: Row = {}) => api(as, 'chat-voice-send', { groupId: G, clientId: randomUUID(), voice, bars: BARS, ...more });
const sent = async (as: number, more: Row = {}) => { const r = await send(as, more); assert.equal(r.status, 200, `${JSON.stringify(r.body)} ${r.log}`); return Number(r.body.message.seq); };
const hear = (as: number, seq: number, more: Row = {}) => api(as, 'chat-voice', { groupId: G, seq, ...more });
const refused = (r: Row, status: number, code: string) => assert.deepEqual([r.status, r.body.code], [status, code], r.log);
/** One same answer, and nothing was read from the bucket. */
const closed = async (as: number, seq: number, more: Row = {}) => { b2 = []; const r = await hear(as, seq, more); assert.deepEqual([r.status, r.body.code, b2], [404, 'VOICE_NOT_FOUND', []]); };
const saved = () => db.all('chat_images');
const messages = async () => (await db.all('group_messages')).filter((m) => m.kind === 'text');
const info = (as: number) => ok(as, 'group-info', { groupId: G });

describe('the setting', () => {
  test('closed at first, for the leader too; only the leader opens and closes it; every member is told', async () => {
    await setting(undefined); refused(await send(1), 403, 'VOICE_CLOSED');
    const told = async () => Promise.all([1, 2, 3].map(async (id) => { const i = await info(id); return [i.voice, i.canVoice ?? false]; }));
    assert.deepEqual(await told(), Array(3).fill(['none', false])); assert.equal((await info(1)).settings.voice, 'none'); assert.equal((await info(3)).settings, undefined);
    for (const id of [2, 3]) refused(await api(id, 'group-settings', { groupId: G, voice: 'all' }), 403, 'GROUP_FORBIDDEN');
    refused(await api(5, 'group-settings', { groupId: G, voice: 'all' }), 404, 'GROUP_NOT_FOUND');
    for (const bad of ['leader', true, 1, null, '']) assert.equal((await api(1, 'group-settings', { groupId: G, voice: bad })).status, 400);
    assert.equal((await ok(1, 'group-settings', { groupId: G, voice: 'admins' })).settings.voice, 'admins');
    assert.deepEqual(await told(), [['admins', true], ['admins', true], ['admins', false]]);
    refused(await send(3), 403, 'VOICE_ADMINS_ONLY'); assert.deepEqual([(await messages()).length, (await saved()).length, b2], [0, 0, []]); await sent(2);
    await ok(1, 'group-settings', { groupId: G, voice: 'all' }); const seq = await sent(3);
    await ok(1, 'group-settings', { groupId: G, voice: 'none' }); refused(await send(3), 403, 'VOICE_CLOSED'); assert.equal((await hear(4, seq)).status, 200, 'what was sent stays');
    assert.equal((await ok(1, 'group-settings', { groupId: G, slow: 10 })).settings.voice, 'none');
  });
  test('apart from the images: neither names or opens the other', async () => {
    const i = await info(1); assert.ok(!('images' in i.settings) && !('canImage' in i)); refused(await api(1, 'group-settings', { groupId: G, images: 'all' }), 403, 'CHAT_IMAGES_HIDDEN');
    await setting(undefined, { images: 'all' }); refused(await send(3), 403, 'VOICE_CLOSED');
  });
  test('while voice is hidden nothing names it, and the setting is refused', async () => {
    await switches(true, true, false); const i = await info(1); assert.ok(!('voice' in i) && !('canVoice' in i) && !('voice' in i.settings));
    refused(await api(1, 'group-settings', { groupId: G, voice: 'none' }), 403, 'CHAT_VOICE_HIDDEN'); assert.ok(!('voice' in (await ok(1, 'group-settings', { groupId: G, slow: 10 })).settings));
  });
  test('row 17 is not there at all: the same as hidden', async () => {
    await setting('all'); (await db.client.from('system_settings').delete().eq('id', 17)); assert.ok(!(await db.all('system_settings')).some((r) => Number(r.id) === 17));
    const i = await info(1); assert.ok(!('voice' in i) && !('canVoice' in i) && !('voice' in i.settings)); assert.ok(!('voice' in (await ok(1, 'group-list'))));
    for (const r of [await send(1), await hear(1, 1), await api(1, 'group-settings', { groupId: G, voice: 'all' })]) refused(r, 403, 'CHAT_VOICE_HIDDEN');
  });
  test('before SQL 59: "not available now", and the other settings go on', async () => {
    (db as unknown as VoiceDb).before59 = true; const r = await api(1, 'group-settings', { groupId: G, voice: 'all' }); refused(r, 503, 'VOICE_UNAVAILABLE'); assert.match(r.log, /SQL 59/);
    assert.equal((await api(1, 'group-settings', { groupId: G, slow: 10 })).status, 200);
  });
  test('who may not write is not told that they may record', async () => { await setting('all', { write: 'admins' }); assert.equal((await info(3)).canVoice, undefined); assert.equal((await info(2)).canVoice, true); refused(await send(3), 403, 'GROUP_ADMINS_ONLY'); });
});

describe('sending', () => {
  test('encrypted before the message; every member hears it; no answer holds its number', async () => {
    onUpload = async () => assert.equal((await messages()).length, 0, 'the file is there first');
    const clientId = randomUUID(); const r = await send(3, { clientId }); assert.equal(r.status, 200); assert.equal(r.log, ''); const seq = Number(r.body.message.seq);
    const [row] = await saved(); assert.deepEqual([row.sender_id, row.friend_id, Number(row.group_id), row.media], [3, null, G, 'voice']); assert.ok(![...files.values()][0].includes(Buffer.from('OpusHead')));
    for (const as of [1, 2, 3, 4]) { const h = await hear(as, seq); assert.equal(h.status, 200); assert.equal(h.headers['content-type'], 'audio/webm'); assert.ok(h.body.includes(Buffer.from('OpusHead'))); assert.match(h.headers['cache-control'], /no-store/); }
    const page = await ok(4, 'group-messages', { groupId: G }); const m = page.messages.at(-1); assert.deepEqual([m.body, m.voice.kind, m.voice.bars, m.voice.id], ['رسالة صوتية', 'webm', BARS, undefined]);
    assert.ok(!JSON.stringify([r.body, page, await ok(4, 'group-list')]).includes(row.id));
    const again = await send(3, { clientId }); assert.deepEqual([again.status, Number(again.body.message.seq), (await messages()).length, files.size], [200, seq, 1, 1], 'the answer was lost: one message');
    onUpload = undefined; assert.equal((await send(4, { voice: mp4({ seconds: 3 }).toString('base64'), replyTo: seq })).status, 200);
  });
  const before: [string, number, () => unknown, number, string, Row?][] = [
    ['not a member', 5, () => {}, 404, 'GROUP_NOT_FOUND'],
    ['who left', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'left', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['who was banned', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'banned', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['a suspended group', 1, () => db.set('groups', { id: G }, { suspended_at: ago(0) }), 403, 'GROUP_SUSPENDED'],
    ['a muted member', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { write_muted_until: ago(-HOUR) }), 403, 'GROUP_MUTED'],
    ['a new account', 3, () => db.set('players', { id: 3 }, { createdAt: ago(HOUR) }), 403, 'VOICE_TOO_NEW'],
    ['a player who was stopped', 3, () => db.put('chat_image_stops', { player_id: 3 }), 403, 'VOICE_STOPPED'],
    ['to a friend and a group together', 3, () => {}, 400, 'VOICE_BAD_REQUEST', { friendId: 1 }],
    ['not a recording', 3, () => {}, 400, 'VOICE_BAD_FILE', { voice: Buffer.from('<script>').toString('base64') }],
  ];
  for (const [name, as, change, status, code, more] of before) test(`refused, before any upload: ${name}`, async () => { await change(); refused(await send(as, more), status, code); assert.deepEqual([(await messages()).length, (await saved()).length, b2], [0, 0, []]); });
  test('the limits of the day: of the player, and of the group', async () => {
    const put = (sender_id: number, group_id: number, n: number) => Promise.all(Array.from({ length: n }, () => db.put('chat_images', { id: randomUUID(), kind: 'live', media: 'voice', sender_id, client_id: randomUUID(), friend_id: null, group_id, version_id: 'v', full_bytes: 9, dropped: false, created_at: ago(2 * HOUR) })));
    await put(3, other, 25); refused(await send(3), 429, 'VOICE_DAY_FULL'); assert.equal((await send(4)).status, 200);
    await put(2, G, 15); await put(1, G, 14); const r = await send(4); refused(r, 429, 'VOICE_GROUP_FULL'); assert.match(r.body.error, /30 رسالة صوتية/);
  });
  test('the slow mode: the second one waits as a text does, and its file does not stay', async () => {
    await setting('all', { slow: 60 }); await sent(3); refused(await send(3), 429, 'GROUP_SLOW_MODE'); assert.deepEqual([(await messages()).length, files.size], [1, 1]); await sent(2); await sent(2);
  });
  const during: [string, () => unknown, number, string][] = [
    ['the leader closed it', () => setting('none'), 403, 'VOICE_CLOSED'], ['for the admins now', () => setting('admins'), 403, 'VOICE_ADMINS_ONLY'],
    ['the group was suspended', () => db.set('groups', { id: G }, { suspended_at: ago(0) }), 403, 'GROUP_SUSPENDED'],
    ['the sender was removed', () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'removed', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['the sender was stopped', () => db.put('chat_image_stops', { player_id: 3 }), 403, 'VOICE_STOPPED'],
    ['its row is of another group', () => db.set('chat_images', { group_id: G }, { group_id: other }), 404, 'VOICE_NOT_FOUND'],
    ['its row is of an image', () => db.set('chat_images', { group_id: G }, { media: 'image' }), 404, 'VOICE_NOT_FOUND'],
  ];
  for (const [name, change, status, code] of during) test(`refused after the upload, and the file is gone: ${name}`, async () => { onUpload = change as any; refused(await send(3), status, code); assert.deepEqual([(await messages()).length, files.size, b2.at(-1)], [0, 0, 'DELETE']); });
  test('the switches of the chat, the groups and the voice, each alone; and never forwarded', async () => {
    const seq = await sent(3); await db.put('friendships', { user_id: '4', friend_id: '1', status: 'ACCEPTED' });
    for (const to of [{ friendId: 1 }, { groupId: other }]) refused(await api(4, 'group-forward', { groupId: G, seq, to: [{ ...to, clientId: randomUUID() }] }), 403, 'VOICE_NOT_FORWARDED');
    b2 = [];
    for (const [a, b, c, code] of [[false, true, true, 'CHAT_VOICE_HIDDEN'], [true, false, true, 'GROUPS_HIDDEN'], [true, true, false, 'CHAT_VOICE_HIDDEN']] as const) { await switches(a, b, c); for (const r of [await send(3), await hear(4, seq)]) { refused(r, 403, code); assert.equal(r.log, ''); } }
    assert.deepEqual(b2, []);
  });
  test('the age (SQL 55): who said "no" or has not answered neither sends nor hears', async () => {
    const seq = await sent(3); const { forgetAge } = await import('../api/_lib/chatAge.ts'); const said = (rows: Row[]) => { (db as any).tables.chat_age_confirmations = rows; forgetAge(); };
    const yes = { player_id: 1, confirmed_at: ago(0), withdrawn_at: null };
    try {
      for (const [code, rows] of [['AGE_REQUIRED', []], ['AGE_DENIED', [{ player_id: 3, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: null }]], ['AGE_WITHDRAWN', [{ player_id: 3, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: 1 }]]] as const) {
        said([yes, ...rows]); b2 = []; asked = []; refused(await send(3), 403, code); refused(await hear(3, seq), 403, code); assert.ok(!b2.length && !asked.some((t) => /^group/.test(t)));
      }
      assert.equal((await hear(1, seq)).status, 200, 'who said yes goes on');
    } finally { delete (db as any).tables.chat_age_confirmations; forgetAge(); }
  });
});

describe('hearing', () => {
  test('only an active member who sees the message. Who left, was removed or banned: the answer of a message that is not there', async () => {
    const seq = await sent(3); await closed(5, seq); await closed(4, 999); await closed(3, seq, { groupId: other });
    for (const status of ['left', 'removed', 'banned']) { await db.set('group_members', { group_id: G, player_id: 4 }, { status, until_seq: seq + 5, ended_at: ago(0) }); await closed(4, seq); }
    await seat(G, 5, 'member', { from_seq: seq }); await closed(5, seq); await db.set('groups', { id: G }, { deleted_at: ago(0) }); await closed(1, seq);
  });
  test('a suspended group plays none; a text is not one; a bad request is told', async () => {
    const seq = await sent(3); await closed(4, Number((await ok(1, 'group-send', { groupId: G, clientId: randomUUID(), body: 'سلام' })).message.seq));
    assert.equal((await hear(4, seq, { conversationId: 1 })).status, 400); assert.equal((await hear(4, seq, { groupId: 'x' })).status, 400);
    await db.set('groups', { id: G }, { suspended_at: ago(0) }); b2 = []; refused(await hear(4, seq), 403, 'GROUP_SUSPENDED'); assert.deepEqual(b2, []);
  });
  test('of a player I blocked: a member never, the leader after asking; deleted for me and for all', async () => {
    const seq = await sent(3); for (const id of [4, 1]) await db.put('player_blocks', { blocker_id: id, blocked_id: 3 });
    await closed(4, seq); await closed(4, seq, { reveal: 1 }); await closed(1, seq); assert.equal((await hear(1, seq, { reveal: 1 })).status, 200);
    await ok(2, 'group-delete-for-me', { groupId: G, seq }); await closed(2, seq); assert.equal((await hear(3, seq)).status, 200); await ok(1, 'group-delete-for-all', { groupId: G, seq }); await closed(3, seq);
  });
});

describe('the report', () => {
  const report = (as: number, seq: number, reason: string, more: Row = {}) => api(as, 'group-report', { groupId: G, kind: 'message', seq, reason, ...more });
  const copies = async () => (await saved()).filter((i) => i.kind === 'evidence');
  const staff = async () => {
    const { signAdminToken } = await import('../api/_lib/jwt.ts');
    const one = async (id: number, role: string, permissions: any) => {
      await db.put('admins', { id, username: `a${id}`, name: `مشرف ${id}`, password: 'x', role, isSuperAdmin: false, canManageUsers: false, player_id: null, revoked_at: null, token_version: 0, permissions });
      return [id, signAdminToken({ adminId: id, username: `a${id}`, tv: 0 })] as const;
    };
    return Object.fromEntries(await Promise.all([one(10, 'FOUNDER', null), one(20, 'CO_FOUNDER', { reports: ['view', 'handle'] }), one(30, 'CO_FOUNDER', { groups: ['view', 'handle'] }), one(40, 'CO_FOUNDER', { groups: ['view'] }), one(50, 'ADMIN', { groups: ['view', 'handle'] })])) as Record<number, string>;
  };
  let keys: Record<number, string>;
  const boss = (as: number, method: string, input: Row) => run(admin, method, { action: 'groups', ...input }, keys[as]);
  beforeEach(async () => { keys = await staff(); });

  test('its two reasons, of a voice message only; the copy is made at once; the words of an image are refused', async () => {
    const seq = await sent(3); const text = Number((await ok(3, 'group-send', { groupId: G, clientId: randomUUID(), body: 'سلام' })).message.seq);
    for (const [of, reason] of [[text, 'indecent_voice'], [text, 'child_danger'], [seq, 'indecent_image']] as const) assert.equal((await report(4, of, reason)).status, 400);
    assert.equal((await api(4, 'group-report', { groupId: G, kind: 'group', reason: 'indecent_voice' })).status, 400); assert.equal((await db.all('group_reports')).length, 0);
    asked = []; assert.equal((await report(4, seq, 'child_danger')).status, 200); assert.ok(asked.includes('chat_auto_stop'), 'the automatic stop is asked for');
    const [[copy], [row]] = [await copies(), await db.all('group_reports')]; assert.deepEqual([copy.media, copy.report_id, Boolean(copy.version_id), files.size], ['voice', row.id, true, 2]);
  });
  test('deleted for all, or after leaving, within 72 hours: reported with its voice; what is past is not played', async () => {
    const [a, b] = [await sent(3), await sent(3)]; await ok(2, 'group-delete-for-all', { groupId: G, seq: a }); assert.equal((await report(4, a, 'indecent_voice')).status, 200);
    await ok(4, 'group-leave', { groupId: G }); const past = await ok(4, 'group-past', { groupId: G }); assert.deepEqual(past.messages.filter((m: any) => m.voice).map((m: any) => [m.seq, m.voice]), [[b, true]]);
    assert.equal((await report(4, b, 'indecent_voice')).status, 200); assert.equal((await copies()).length, 2); await closed(4, b);
  });
  test('the admin: only the reported one, by its permission, every hearing in the log first', async () => {
    await sent(4); const seq = await sent(3); await report(1, seq, 'indecent_voice'); const [{ id }] = await db.all('group_reports');
    for (const as of [20, 50]) assert.equal((await boss(as, 'GET', { view: 'voice', reportId: id })).status, 403);
    const { body } = await boss(40, 'GET', { view: 'report', reportId: id }); assert.deepEqual(body.messages.map((m: any) => [m.body, m.voice?.kind ?? null]), [['رسالة صوتية', null], ['رسالة صوتية', 'webm']]);
    assert.ok(!(await saved()).some((x) => JSON.stringify(body).includes(x.id)));
    for (const as of [10, 30, 40]) { const r = await boss(as, 'GET', { view: 'voice', reportId: id }); assert.equal(r.status, 200, r.log); assert.equal(r.headers['content-type'], 'audio/webm'); }
    assert.notEqual((await boss(10, 'GET', { view: 'image', reportId: id })).status, 200, 'not as an image');
    const lines = (await db.all('admin_activity_logs')).filter((e) => e.action === 'open_report_voice'); assert.deepEqual(lines.map((e) => [e.target_type, e.target_id]), Array(3).fill(['group_report', id]));
  });
  test('deleted by an admin: gone for all, calm words in its place, the evidence stays', async () => {
    const seq = await sent(3); await report(4, seq, 'indecent_voice'); const [{ id }] = await db.all('group_reports');
    for (const as of [20, 40, 50]) assert.equal((await boss(as, 'POST', { op: 'voice-delete', reportId: id })).status, 403);
    const r = await boss(30, 'POST', { op: 'voice-delete', reportId: id }); assert.deepEqual([r.status, r.body], [200, { success: true, removed: true }], r.log); await closed(4, seq);
    for (const as of [1, 3, 4]) { const m = (await ok(as, 'group-messages', { groupId: G })).messages.at(-1); assert.deepEqual([m.body, m.voiceRemoved, m.voice], ['تم حذف الرسالة الصوتية', true, undefined]); }
    assert.equal((await boss(40, 'GET', { view: 'report', reportId: id })).body.messages.at(-1).voice.removed, true); assert.equal((await boss(30, 'GET', { view: 'voice', reportId: id })).status, 200); assert.deepEqual([(await copies()).length, files.size], [1, 1]);
    refused(await api(3, 'group-forward', { groupId: G, seq, to: [{ friendId: 1, clientId: randomUUID() }] }), 403, 'VOICE_NOT_FORWARDED');
  });
});

describe('the app', () => {
  const show = (component: any, props: any) => renderToStaticMarkup(React.createElement(component, props));
  test('closed is said to every member, in the information and over the field, and the leader is told where', async () => {
    const { VOICE_FOR, voiceClosedText } = await import('../src/components/chat/groupFormat'); assert.deepEqual(VOICE_FOR, { none: 'مغلقة، يفتحها القائد', admins: 'للمشرفين فقط', all: 'متاحة للجميع' });
    assert.match(voiceClosedText('none', 'member'), /مغلقة في هذه المجموعة/); assert.match(voiceClosedText('none', 'leader'), /إعدادات المجموعة/); assert.match(voiceClosedText('admins', 'member'), /للمشرفين/);
    const screen = read('src/components/chat/GroupThread.tsx');
    for (const part of ["const canVoice = voice && info?.canVoice === true;", "{voice && !canVoice && info?.voice && info.voice !== 'all' && (", 'onVoice={canVoice ? ', 'voice: voice ? item.voice : undefined', '!info?.suspended && items.some', 'useEffect(() => () => voicePlayer.stop(), []);']) assert.ok(screen.includes(part), part);
    assert.match(read('src/components/chat/GroupInfo.tsx'), /\{info\.voice && \(\s*<div data-group-voice/);
  });
  test('the reasons of a report, and what the player is told', async () => {
    const { GroupReportSheet } = await import('../src/components/chat/GroupReports.tsx');
    const page = (of?: string) => show(GroupReportSheet, { groupId: 5, target: { about: { kind: 'message', seq: 1 }, name: 'x', text: 'رسالة صوتية', of }, onClose() {} }); const reasons = (of: string) => [...page(of).matchAll(/data-report-reason="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual([reasons('voice'), reasons('eitherVoice')], [['indecent_voice', 'child_danger', 'other'], ['offensive_behavior', 'indecent_voice', 'child_danger', 'other']]); assert.match(page('voice'), /نسخة من هذه الرسالة الصوتية/);
  });
  test('for the admin: covered, its delete and its stop only for who handles', async () => {
    const { GroupReportBody } = await import('../src/components/Admin/GroupReportsPanel.tsx'); const reported = { id: 3, name: 'خالد', username: 'p3' };
    const body = (removed: boolean, canHandle = true) => show(GroupReportBody, { details: { report: { id: 'r', reportNumber: 1, kind: 'message', reason: 'indecent_voice', status: 'new', reporter: null, reported, leader: null, group: { groupId: 5, name: 'x', description: '', icon: 1, color: 1, state: 'active' } }, messages: [{ seq: 1, sentAt: ago(0), sender: reported, reported: true, wasDeleted: false, body: 'رسالة صوتية', voice: { kind: 'mp4', ms: 5000, bars: BARS, ...(removed ? { removed } : {}) } }], reports: { open: 1, total: 1 }, now: null }, canHandle, canBlock: false, isFounder: false, busy: false, onImagesStop() {}, onVoiceDelete() {}, onSuspend() {}, onDelete() {}, onBlock() {}, onReply() {} });
    const page = body(false); assert.match(page, /data-reported-voice/); assert.match(page, /voice-delete[\s\S]*حذف الصوت/); assert.match(page, /images-stop/); assert.doesNotMatch(page, /<audio|download|<a /);
    assert.doesNotMatch(body(true), /voice-delete/); assert.match(body(true), /data-voice-gone/); assert.doesNotMatch(body(false, false), /voice-delete|images-stop/);
  });
  test('the store: shown at once, sent to the group, never on the device, heard by its message, hidden with the switch', async () => {
    const { createChatStore } = await import('../src/lib/chatStore.ts'); const { createGroupStore } = await import('../src/lib/groupStore.ts');
    const kept = new Map<string, string>(); const calls: Row[] = []; let fail: [number, any] | null = [404, { code: 'VOICE_NOT_FOUND', error: 'x' }]; let on = true;
    const storage = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }) as any;
    const fetch = async (url: string, init?: RequestInit) => {
      const input: any = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams); calls.push(input);
      if (input.action === 'chat-voice') return new Response('theirs', { headers: { 'content-type': 'audio/webm' } });
      const [status, body] = input.action === 'chat-list' ? [200, { conversations: [], groupsVisible: true, ...(on ? { voice: true } : {}) }]
        : input.action === 'chat-voice-send' ? fail ?? [200, { groupId: 5, message: { seq: 7, kind: 'text', senderId: 1, mine: true, body: 'رسالة صوتية', createdAt: ago(0), voice: { kind: 'webm', ms: 3000, bars: BARS } } }]
          : input.action === 'group-messages' ? [200, { groupId: 5, messages: [], players: {}, hasMore: false, myReadSeq: 0, channel: null }] : [200, { success: true, groups: [], players: {} }];
      return new Response(JSON.stringify(body), { status: status as number, headers: { 'content-type': 'application/json' } });
    };
    const deps: any = { fetch, storage, isActive: () => true, isOnline: () => true, hasToken: () => true, tab: storage }; const chat = createChatStore(deps); const store = createGroupStore(deps, chat);
    store.start(1); chat.allow(true); chat.start(1); await chat.poll(); for (let i = 0; i < 20 && !store.getState().on; i++) await new Promise((r) => setTimeout(r, 5));
    const work = store.sendVoice(5, { blob: new Blob([new Uint8Array([1, 2, 3])]), kind: 'webm', ms: 3000, bars: BARS }); const [waiting] = store.getState().outbox[5]; assert.deepEqual([waiting.body, waiting.voice?.ms], ['رسالة صوتية', 3000]); assert.ok((await store.openVoice(5, waiting.clientId)).blob, 'before it is sent');
    await work; assert.equal(store.getState().outbox[5][0].state, 'failed', 'the group is not lost with it'); assert.ok(![...kept.values()].some((v) => v.includes(waiting.clientId)), 'not on the device');
    fail = null; await store.retry(5, waiting.clientId); assert.equal(store.getState().outbox[5], undefined); assert.deepEqual(calls.filter((c) => c.action === 'chat-voice-send').map((c) => [c.groupId, c.friendId, c.voice]), Array(2).fill([5, undefined, 'AQID']));
    assert.ok((await store.openVoice(5, '7')).blob); assert.ok(!calls.some((c) => c.action === 'chat-voice'), 'mine: from here'); await store.openVoice(5, '8'); assert.deepEqual(calls.filter((c) => c.action === 'chat-voice').map((c) => [c.groupId, c.seq, c.conversationId]), [['5', '8', undefined]]);
    on = false; await chat.poll(); assert.ok((await store.openVoice(5, '7')).error, 'hidden'); chat.start(null); store.start(null);
  });
});

test('SQL 59: the function of 54 with only the new setting in it, the leader\'s alone; its rollback gives 54 back word for word and closes the voice', () => {
  const body = (f: string) => /CREATE OR REPLACE FUNCTION public\.group_settings_set\([\s\S]*?\n\$function\$;/.exec(read(`supabase/hotfix/${f}.sql`))![0]; const [f54, f59] = [body('54-chat-images-groups'), body('59-chat-voice-groups')];
  assert.equal(body('59-rollback'), f54); assert.notEqual(f59, f54);
  assert.equal(f59.replace(/ +when 'voice' then e\.value in \('"none"'::jsonb, '"admins"'::jsonb, '"all"'::jsonb\)\n/, '').replace("'images', 'voice']", "'images']"), f54);
  const code = (f: string) => read(`supabase/hotfix/${f}.sql`).replace(/--.*$/gm, ''); assert.equal([...code('59-chat-voice-groups').matchAll(/CREATE OR REPLACE FUNCTION/g)].length, 1); assert.ok(!/SECURITY DEFINER|UPDATE public|DELETE FROM|DROP /.test(code('59-chat-voice-groups')));
  assert.ok(!/CREATE|UPDATE|DELETE|DROP|ALTER|GRANT/.test(code('59-check'))); assert.match(code('59-rollback'), /settings - 'voice'/);
});

test('the activity log: what was done with the evidence of a deleted account is under the reports, and opens it there', async () => {
  const { activitySectionOf } = await import('../api/_lib/adminActivitySections.ts');
  const { resolveActivityNavigationTarget } = await import('../src/lib/adminActivityNavigation.ts');
  for (const action of ['open_kept_voice', 'open_kept_image', 'confirm_kept_evidence', 'drop_kept_evidence']) {
    assert.equal(activitySectionOf({ action, targetType: 'kept_evidence' }), 'reports');
    assert.deepEqual(resolveActivityNavigationTarget({ action, targetType: 'kept_evidence', targetId: 'r1' }), { tab: 'reports', targetId: 'r1', highlightSelector: '[data-kept="r1"]' });
  }
  assert.equal(activitySectionOf({ action: 'auto_stop_player_images', targetType: 'player' }), 'users');
});
