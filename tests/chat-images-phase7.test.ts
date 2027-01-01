/**
 * The images of the groups, stage 7 (docs/chat-images-design.md): the setting, sending, opening, reporting, the administration.
 * Offline: helpers/groups-db.ts for the groups and a small bucket in memory. With GROUPS_TEST_DB (see that helper) the same tests
 * run on a real Postgres that also holds SQL 52, 53 and 54. scripts/chat-images-group-trial.ts tries the routes on matin-test.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-images-phase7.test.ts
 */
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { FakeGroupsDb, type GroupsDb, type Row } from './helpers/groups-db.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'cd'.repeat(32); // made up
process.env.JWT_SECRET ||= 'made-up-secret-for-these-tests-only-0123456789';
Object.assign(process.env, { B2_S3_ENDPOINT: 's3.made-up-001.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' });
const HOUR = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const REAL = process.env.GROUPS_TEST_DB;

/** SQL 52 and 54 for the groups, in short: what the routes need of them. */
class ImagesDb extends FakeGroupsDb {
  before54 = false;
  constructor() {
    super();
    const settings = this.group_settings_set.bind(this);
    (this as any).group_settings_set = (a: any) => {
      const { images, ...rest } = a.p_patch;
      if (images === undefined) return settings(a);
      if (this.before54 || !['none', 'admins', 'all'].includes(images)) return { status: 'invalid' };
      // The leader's alone, as 'link' is
      const done = settings({ ...a, p_patch: { ...rest, link: this.rows('groups').find((g) => g.id === a.p_group)?.settings.link ?? 'admins' } });
      if (done.status !== 'ok') return done;
      const g = this.rows('groups').find((x) => x.id === a.p_group)!;
      g.settings = { ...g.settings, images };
      return { status: 'ok', settings: g.settings };
    };
  }
  chat_image_begin({ p_sender: me, p_friend, p_group, p_client_id: client, p_limits: l }: any) {
    assert.ok((p_friend === null) !== (p_group === null));
    if (this.rows('group_messages').some((m) => m.sender_id === me && m.client_id === client)) return { status: 'sent' };
    const g = this.rows('groups').find((x) => x.id === p_group && !x.deleted_at);
    const seat = g && this.rows('group_members').find((m) => m.group_id === p_group && m.player_id === me && m.status === 'active');
    if (!g || !seat) return { status: 'not_found' };
    if (g.suspended_at) return { status: 'suspended' };
    if (seat.write_muted_until > ago(0)) return { status: 'muted', until: seat.write_muted_until };
    if (seat.role === 'member' && g.settings.write === 'admins') return { status: 'admins_only' };
    if (!['admins', 'all'].includes(g.settings.images)) return { status: 'images_closed' };
    if (g.settings.images === 'admins' && seat.role === 'member') return { status: 'images_admins' };
    const images = this.rows('chat_images');
    if (images.filter((i) => i.group_id === p_group && i.created_at > ago(24 * HOUR)).length >= l.groupPerDay) return { status: 'group_full' };
    const row = { id: randomUUID(), kind: 'live', sender_id: me, client_id: client, friend_id: null, group_id: p_group, version_id: null, dropped: false, started_at: ago(0), created_at: ago(0) };
    images.push(row);
    return { status: 'ok', id: row.id };
  }
  chat_image_count_read() { return 'ok'; }
  /** SQL 58. What it answers is tried in chat-images-phase4.test.ts. */
  chat_auto_stop({ p_player, p_needed }: any) { assert.deepEqual([p_player, p_needed], [3, 2]); return false; }
  chat_image_keep({ p_image, p_report_kind, p_report }: any) {
    assert.equal(p_report_kind, 'group');
    const live = this.rows('chat_images').find((i) => i.id === p_image && i.kind === 'live');
    let copy = this.rows('chat_images').find((i) => i.kind === 'evidence' && i.report_id === p_report);
    if (copy?.version_id) return { status: 'done', id: copy.id };
    if (!live || live.dropped || !live.version_id) return { status: 'gone' };
    if (!copy) this.rows('chat_images').push(copy = { id: randomUUID(), kind: 'evidence', sender_id: live.sender_id, source_id: live.id, report_kind: p_report_kind, report_id: p_report, version_id: null, dropped: false, thumb_bytes: live.thumb_bytes, full_bytes: live.full_bytes });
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
let limits: typeof import('../api/_lib/chatImages.ts').IMAGE_LIMITS;
const token: Record<number, string> = {};
const draw = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } }).jpeg().toBuffer();
let image: string; let thumb: string;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async () => {}, resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  limits = (await import('../api/_lib/chatImages.ts')).IMAGE_LIMITS;
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
  [image, thumb] = (await Promise.all([draw(600, 400), draw(240, 160)])).map((f) => f.toString('base64'));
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

const switches = async (chat: any, groups: any, images: any) => {
  for (const [id, value] of [[12, { chatVisible: chat }], [14, { groupsVisible: groups }], [16, { chatImagesVisible: images }]] as const) await db.set('system_settings', { id }, { version_control: value });
};
/** Group 'G': 1 leads, 2 is an admin, 3 and 4 are members. 5 and 6 are outside. Images: for all. */
let G: number;
let other: number;
const seat = (group_id: number, player_id: number, role = 'member', more: Row = {}) => db.put('group_members', { group_id, player_id, role, ...more });
const setting = (images: string | undefined, more: Row = {}, group = G) => db.set('groups', { id: group }, { settings: { ...(images ? { images } : {}), ...more } });
beforeEach(async () => {
  db = REAL ? await (await import(REAL)).openGroupsDb() : new ImagesDb();
  files = new Map(); b2 = []; b2Down = false; onUpload = undefined;
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 3, 4, 5, 6]) {
    await db.put('players', { id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, createdAt: ago(9 * 24 * HOUR) });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  if (!REAL) for (const id of [12, 14, 16]) await db.put('system_settings', { id, version_control: {} });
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
const READS = ['group-list', 'group-info', 'group-messages', 'group-past', 'chat-image'];
const api = (as: number, action: string, input: Row = {}) => run(friends, READS.includes(action) ? 'GET' : 'POST', { action, ...input }, token[as]);
const ok = async (as: number, action: string, input: Row = {}) => { const r = await api(as, action, input); assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)} ${r.log}`); return r.body; };
const send = (as: number, more: Row = {}) => api(as, 'chat-image-send', { groupId: G, clientId: randomUUID(), image, thumb, ...more });
/** Not one after the other in the same minute, as far as the limits see. */
const rested = () => db.set('chat_images', { kind: 'live' }, { created_at: ago(2 * HOUR) });
const sent = async (as: number, more: Row = {}) => { await rested(); const r = await send(as, more); assert.equal(r.status, 200, `${JSON.stringify(r.body)} ${r.log}`); return Number(r.body.message.seq); };
const open = (as: number, seq: number, more: Row = {}) => api(as, 'chat-image', { groupId: G, seq, part: 'full', ...more });
const refused = (r: Row, status: number, code: string) => assert.deepEqual([r.status, r.body.code], [status, code], r.log);
const NOT_FOUND = { code: 'IMAGE_NOT_FOUND', error: 'الصورة غير موجودة' };
/** One same answer, and nothing was read from the bucket. */
const closed = async (as: number, seq: number, more: Row = {}) => { b2 = []; const r = await open(as, seq, more); assert.equal(r.status, 404); assert.deepEqual([r.body, b2], [NOT_FOUND, []]); };
const images = () => db.all('chat_images');
const messages = async () => (await db.all('group_messages')).filter((m) => m.kind === 'text');
const nothingLeft = async () => assert.deepEqual([(await messages()).length, (await images()).length, files.size], [0, 0, 0]);

describe('the setting', () => {
  test('nobody at first, for the leader too; only the leader changes it; the app is told what each may do', async () => {
    await setting(undefined);
    refused(await send(1), 403, 'IMAGES_CLOSED');
    const may = async () => Promise.all([1, 2, 3].map(async (id) => (await ok(id, 'group-info', { groupId: G })).canImage ?? false));
    assert.deepEqual(await may(), [false, false, false]);
    assert.equal((await ok(1, 'group-info', { groupId: G })).settings.images, 'none');
    for (const id of [2, 3]) refused(await api(id, 'group-settings', { groupId: G, images: 'all' }), 403, 'GROUP_FORBIDDEN');
    refused(await api(5, 'group-settings', { groupId: G, images: 'all' }), 404, 'GROUP_NOT_FOUND');
    for (const bad of ['leader', true, 1, null, '']) assert.equal((await api(1, 'group-settings', { groupId: G, images: bad })).status, 400);
    assert.equal((await ok(1, 'group-settings', { groupId: G, images: 'admins' })).settings.images, 'admins');
    assert.deepEqual(await may(), [true, true, false]);
    refused(await send(3), 403, 'IMAGES_ADMINS_ONLY'); await nothingLeft(); assert.deepEqual(b2, []);
    await sent(2);
    await ok(1, 'group-settings', { groupId: G, images: 'all' }); assert.deepEqual(await may(), [true, true, true]); await sent(3);
    assert.equal((await ok(1, 'group-settings', { groupId: G, slow: 10 })).settings.images, 'all', 'the others keep it');
  });
  test('who may not write is not told that they may send images', async () => {
    await setting('all', { write: 'admins' }); assert.equal((await ok(3, 'group-info', { groupId: G })).canImage, undefined); assert.equal((await ok(2, 'group-info', { groupId: G })).canImage, true);
    refused(await send(3), 403, 'GROUP_ADMINS_ONLY');
  });
  test('while the images are hidden nothing names them, and the setting is refused', async () => {
    await switches(true, true, false);
    const info = await ok(1, 'group-info', { groupId: G });
    assert.ok(!('canImage' in info) && !('images' in info.settings));
    refused(await api(1, 'group-settings', { groupId: G, images: 'none' }), 403, 'CHAT_IMAGES_HIDDEN');
    assert.ok(!('images' in (await ok(1, 'group-settings', { groupId: G, slow: 10 })).settings));
  });
  test('before SQL 54: said as "not available now", and the other settings go on', { skip: Boolean(REAL) }, async () => {
    (db as ImagesDb).before54 = true;
    const r = await api(1, 'group-settings', { groupId: G, images: 'all' }); refused(r, 503, 'IMAGES_UNAVAILABLE'); assert.match(r.log, /SQL 54/);
    assert.equal((await api(1, 'group-settings', { groupId: G, slow: 10 })).status, 200);
  });
});

describe('sending', () => {
  test('to the group: encrypted before the message, every member opens it, and no answer holds its number', async () => {
    onUpload = async () => assert.equal((await messages()).length, 0, 'the file is there first');
    const clientId = randomUUID();
    const r = await send(3, { clientId }); assert.equal(r.status, 200); assert.equal(r.log, '');
    const seq = Number(r.body.message.seq);
    const [row] = await images();
    assert.deepEqual([row.sender_id, row.friend_id, Number(row.group_id), row.client_id], [3, null, G, clientId]);
    assert.ok(![...files.values()][0].includes(Buffer.from('JFIF')));
    for (const as of [1, 2, 3, 4]) for (const part of ['thumb', 'full']) {
      const seen = await open(as, seq, { part }); assert.equal(seen.status, 200); assert.equal((await sharp(seen.body).metadata()).width, part === 'full' ? 600 : 240);
      assert.match(seen.headers['cache-control'], /no-store/); assert.equal(seen.headers['content-type'], 'image/jpeg');
    }
    const page = await ok(4, 'group-messages', { groupId: G });
    const m = page.messages.at(-1); assert.deepEqual([m.body, m.image], ['صورة', { width: 600, height: 400 }]);
    assert.ok(!JSON.stringify([r.body, page, await ok(4, 'group-list')]).includes(row.id));
    // The answer was lost: the same message again, and one image
    const again = await send(3, { clientId }); assert.deepEqual([again.status, Number(again.body.message.seq), (await messages()).length, (await images()).length], [200, seq, 1, 1]);
    assert.notEqual((await send(3, { clientId, groupId: other })).status, 200, 'not as a message of another group');
    assert.equal((await messages()).length, 1);
  });
  test('an answer to a message', async () => { const first = await sent(1); await sent(3, { replyTo: first }); assert.equal((await ok(4, 'group-messages', { groupId: G })).messages.at(-1).replyTo.seq, first); });

  const before: [string, number, () => unknown, number, string, Row?][] = [
    ['not a member', 5, () => {}, 404, 'GROUP_NOT_FOUND'],
    ['who left', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'left', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['who was banned', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'banned', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['a deleted group', 1, () => db.set('groups', { id: G }, { deleted_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['a suspended group', 1, () => db.set('groups', { id: G }, { suspended_at: ago(0) }), 403, 'GROUP_SUSPENDED'],
    ['a muted member', 3, () => db.set('group_members', { group_id: G, player_id: 3 }, { write_muted_until: ago(-HOUR) }), 403, 'GROUP_MUTED'],
    ['where only the admins write', 3, () => setting('all', { write: 'admins' }), 403, 'GROUP_ADMINS_ONLY'],
    ['images closed', 3, () => setting('none'), 403, 'IMAGES_CLOSED'],
    ['images for the admins', 3, () => setting('admins'), 403, 'IMAGES_ADMINS_ONLY'],
    ['a player whose images are stopped', 3, () => db.put('chat_image_stops', { player_id: 3 }), 403, 'IMAGES_STOPPED'],
    ['to a friend and a group together', 3, () => {}, 400, 'IMAGE_BAD_REQUEST', { friendId: 1 }],
    ['a group number that is not one', 3, () => {}, 400, 'IMAGE_BAD_REQUEST', { groupId: 'x' }],
    ['not an image', 3, () => {}, 400, 'IMAGE_BAD_FILE', { image: Buffer.from('<script>').toString('base64') }],
  ];
  for (const [name, as, change, status, code, more] of before) {
    test(`refused, before any upload: ${name}`, async () => { await change(); refused(await send(as, more), status, code); await nothingLeft(); assert.deepEqual(b2, []); });
  }
  test('refused, before any upload: the group reached its images of the day. A deleted one still counts, another group does not', async () => {
    assert.equal(limits.groupPerDay, 30);
    for (let i = 0; i < limits.groupPerDay; i++) await db.put('chat_images', { id: randomUUID(), kind: 'live', sender_id: i % 2 ? 1 : 2, client_id: randomUUID(), friend_id: null, group_id: G, version_id: 'v', thumb_bytes: 100, full_bytes: 100, dropped: i === 0, created_at: ago(2 * HOUR) });
    const r = await send(3); refused(r, 429, 'IMAGE_GROUP_FULL'); assert.match(r.body.error, /30 صورة/); assert.deepEqual(b2, []);
    assert.equal((await send(3, { groupId: other })).status, 200);
  });

  const row = async (patch: Row) => { const [i] = await images(); await db.set('chat_images', { id: i.id }, patch); };
  const during: [string, () => unknown, number, string][] = [
    ['the image is another player\'s', () => row({ sender_id: 4 }), 404, 'IMAGE_NOT_FOUND'],
    ['it was put up for another group', () => row({ group_id: other }), 404, 'IMAGE_NOT_FOUND'],
    ['it was put up for a friend', () => row({ group_id: null, friend_id: 1 }), 404, 'IMAGE_NOT_FOUND'],
    ['it belongs to another request', () => row({ client_id: randomUUID() }), 404, 'IMAGE_NOT_FOUND'],
    ['it is marked for deletion', () => row({ dropped: true }), 404, 'IMAGE_NOT_FOUND'],
    ['the leader closed the images', () => setting('none'), 403, 'IMAGES_CLOSED'],
    ['the images are for the admins now', () => setting('admins'), 403, 'IMAGES_ADMINS_ONLY'],
    ['the group was suspended', () => db.set('groups', { id: G }, { suspended_at: ago(0) }), 403, 'GROUP_SUSPENDED'],
    ['the sender was banned', () => db.set('group_members', { group_id: G, player_id: 3 }, { status: 'banned', until_seq: 9, ended_at: ago(0) }), 404, 'GROUP_NOT_FOUND'],
    ['the sender was muted', () => db.set('group_members', { group_id: G, player_id: 3 }, { write_muted_until: ago(-HOUR) }), 403, 'GROUP_MUTED'],
    ['an admin stopped the sender\'s images', () => db.put('chat_image_stops', { player_id: 3 }), 403, 'IMAGES_STOPPED'],
  ];
  for (const [name, change, status, code] of during) {
    test(`refused after the upload, and the file is gone: ${name}`, async () => { onUpload = change as any; refused(await send(3), status, code); assert.deepEqual([(await messages()).length, files.size, b2.at(-1)], [0, 0, 'DELETE']); });
  }
  test('the check itself: an image that is in a message already is not used twice', async () => {
    const { groupFileRefusal } = await import('../api/_lib/groupImages.ts');
    const groupImageRefusal = (me: number, target: any, id: string) => groupFileRefusal('image', me, target, id);
    const clientId = randomUUID(); await sent(3, { clientId }); const [{ id }] = await images();
    assert.equal(await groupImageRefusal(3, { groupId: G, clientId }, id), 'used');
    assert.equal(await groupImageRefusal(4, { groupId: G, clientId }, id), 'not_yours'); assert.equal(await groupImageRefusal(3, { groupId: other, clientId }, id), 'not_yours');
  });
  test('the switches: the chat, the groups and the images, each alone hides it, quietly', async () => {
    const seq = await sent(3); b2 = [];
    for (const [a, b, c, code] of [[false, true, true, 'CHAT_IMAGES_HIDDEN'], [true, false, true, 'GROUPS_HIDDEN'], [true, true, false, 'CHAT_IMAGES_HIDDEN']] as const) {
      await switches(a, b, c); for (const r of [await send(3), await open(4, seq)]) { refused(r, 403, code); assert.equal(r.log, ''); }
    }
    assert.deepEqual(b2, []);
  });
  test('never forwarded, to a friend or a group', async () => {
    const seq = await sent(3); await db.put('friendships', { user_id: '4', friend_id: '1', status: 'ACCEPTED' });
    for (const to of [{ friendId: 1 }, { groupId: other }]) { const r = await api(4, 'group-forward', { groupId: G, seq, to: [{ ...to, clientId: randomUUID() }] }); assert.notEqual(r.status, 200); assert.match(r.body.code, /IMAGE/); }
    assert.equal((await messages()).length, 1);
  });
});

describe('opening', () => {
  test('only an active member who sees the message: every other one gets the same answer', async () => {
    const seq = await sent(3);
    await closed(5, seq); await closed(4, 999); await closed(4, 1); await closed(3, seq, { groupId: other });
    await seat(G, 6, 'member', { from_seq: seq }); await closed(6, seq);
    for (const status of ['left', 'removed', 'banned']) { await db.set('group_members', { group_id: G, player_id: 4 }, { status, until_seq: seq + 5, ended_at: ago(0) }); await closed(4, seq); }
    await db.set('groups', { id: G }, { deleted_at: ago(0) }); await closed(1, seq);
  });
  test('a text is not an image; a suspended group shows none; a bad request is told', async () => {
    const seq = await sent(3); const text = Number((await ok(1, 'group-send', { groupId: G, clientId: randomUUID(), body: 'سلام' })).message.seq); await closed(4, text);
    assert.equal((await open(4, seq, { part: 'x' })).status, 400); assert.equal((await open(4, seq, { conversationId: 1 })).status, 400);
    await db.set('groups', { id: G }, { suspended_at: ago(0) }); b2 = []; refused(await open(4, seq), 403, 'GROUP_SUSPENDED'); assert.deepEqual(b2, []);
  });
  test('closing the images later does not hide the ones that are there', async () => { const seq = await sent(3); await setting('none'); assert.equal((await open(4, seq)).status, 200); });
  test('of a player I blocked: a member never, the leader only after asking to see the message', async () => {
    const seq = await sent(3);
    for (const id of [4, 1]) await db.put('player_blocks', { blocker_id: id, blocked_id: 3 });
    await closed(4, seq); await closed(4, seq, { reveal: 1 }); await closed(1, seq); assert.equal((await open(1, seq, { reveal: 1 })).status, 200); assert.equal((await open(2, seq)).status, 200);
  });
  test('deleted for me: not for me. Deleted for all: for nobody', async () => {
    const seq = await sent(3); await ok(4, 'group-delete-for-me', { groupId: G, seq }); await closed(4, seq); assert.equal((await open(2, seq)).status, 200);
    await ok(2, 'group-delete-for-all', { groupId: G, seq }); for (const id of [1, 2, 3]) await closed(id, seq);
  });
  test('its row must be of this group, this sender and this request', async () => {
    const seq = await sent(3); const [{ id, client_id }] = await images();
    for (const bad of [{ group_id: other }, { sender_id: 4 }, { client_id: randomUUID() }, { dropped: true }, { version_id: null, thumb_bytes: null, full_bytes: null }]) {
      const [was] = await images(); await db.set('chat_images', { id }, bad); await closed(4, seq);
      await db.set('chat_images', { id }, Object.fromEntries(Object.keys(bad).map((k) => [k, was[k]])));
    }
    assert.equal((await open(4, seq)).status, 200); assert.ok(client_id);
  });
});

describe('the report', () => {
  const report = (as: number, seq: number, reason: string, more: Row = {}) => api(as, 'group-report', { groupId: G, kind: 'message', seq, reason, ...more });
  const copies = async () => (await images()).filter((i) => i.kind === 'evidence');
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
  const log = async () => (await db.all('admin_activity_logs')).map((e) => e.action);
  beforeEach(async () => { keys = await staff(); });

  test('both reasons are of an image only; the copy is made at once; the group learns nothing', async () => {
    const seq = await sent(3); const text = Number((await ok(3, 'group-send', { groupId: G, clientId: randomUUID(), body: 'سلام' })).message.seq);
    for (const reason of ['indecent_image', 'child_danger']) { const r = await report(4, text, reason); assert.equal(r.status, 400); assert.equal((await api(4, 'group-report', { groupId: G, kind: 'group', reason })).status, 400); assert.equal((await api(4, 'group-report', { groupId: G, kind: 'member', playerId: 3, reason })).status, 400); }
    assert.equal((await db.all('group_reports')).length, 0);
    assert.equal((await report(4, seq, 'child_danger')).status, 200);
    const [[copy], [saved]] = [await copies(), await db.all('group_reports')];
    assert.deepEqual([copy.report_kind, copy.report_id, Boolean(copy.version_id), files.size, saved.reason], ['group', saved.id, true, 2, 'child_danger']);
    assert.equal((await report(4, text, 'other')).status, 200); assert.equal((await copies()).length, 1, 'a text has no copy');
    assert.notEqual((await report(5, seq, 'child_danger')).status, 200); assert.notEqual((await report(3, seq, 'child_danger')).status, 200);
  });
  test('deleted for all within 72 hours, and after leaving: reported with its image', async () => {
    const [a, b] = [await sent(3), await sent(3)];
    await ok(2, 'group-delete-for-all', { groupId: G, seq: a }); assert.equal((await report(4, a, 'indecent_image')).status, 200); assert.ok((await copies())[0].version_id);
    await ok(4, 'group-leave', { groupId: G });
    const past = await ok(4, 'group-past', { groupId: G }); assert.deepEqual(past.messages.filter((m: any) => m.image).map((m: any) => m.seq), [b]);
    assert.equal((await report(4, b, 'indecent_image')).status, 200); assert.equal((await copies()).length, 2);
  });
  test('the bucket is down: the report is saved, and the copy is made when an admin opens it', async () => {
    const seq = await sent(3); b2Down = true; const r = await report(4, seq, 'other'); assert.equal(r.status, 200); assert.match(r.log, /waits for its copy/); b2Down = false;
    assert.equal((await copies())[0].version_id, null); const [{ id }] = await db.all('group_reports');
    assert.equal((await boss(10, 'GET', { view: 'image', reportId: id })).status, 200); assert.ok((await copies())[0].version_id);
  });
  test('for the administration of the groups alone; opening is logged first; around it only the word', async () => {
    const near = await sent(4); const seq = await sent(3); await report(1, seq, 'indecent_image'); assert.ok(near);
    const [{ id }] = await db.all('group_reports');
    for (const as of [20, 50]) assert.equal((await boss(as, 'GET', { view: 'image', reportId: id })).status, 403);
    const { body } = await boss(40, 'GET', { view: 'report', reportId: id });
    assert.deepEqual(body.messages.map((m: any) => [m.body, m.image ?? null]), [['صورة', null], ['صورة', { width: 600, height: 400 }]]);
    const ids = (await images()).map((i) => i.id); assert.ok(!ids.some((x) => JSON.stringify([body, (keys)]).includes(x)));
    for (const as of [10, 30, 40]) { const r = await boss(as, 'GET', { view: 'image', reportId: id }); assert.equal(r.status, 200); assert.equal((await sharp(r.body).metadata()).width, 600); }
    const lines = (await db.all('admin_activity_logs')).filter((e) => e.action === 'open_report_image'); assert.deepEqual(lines.map((e) => [e.target_type, e.target_id]), Array(3).fill(['group_report', id]));
    for (const bad of ['x', randomUUID()]) assert.equal((await boss(10, 'GET', { view: 'image', reportId: bad })).status, 404);
  });
  test('an admin deletes the image: gone for the whole group, calm words in its place, and the copy stays', async () => {
    const seq = await sent(3); await report(4, seq, 'indecent_image'); const [{ id }] = await db.all('group_reports');
    const next = await sent(4);
    for (const as of [20, 40, 50]) assert.equal((await boss(as, 'POST', { op: 'image-delete', reportId: id })).status, 403);
    for (const bad of ['x', randomUUID()]) assert.equal((await boss(30, 'POST', { op: 'image-delete', reportId: bad })).status, 404);
    assert.equal((await open(4, seq)).status, 200, 'still there');
    b2Down = true; const down = await boss(30, 'POST', { op: 'image-delete', reportId: id }); assert.deepEqual([down.status, down.body.fileLeft], [200, true]); b2Down = false; await closed(4, seq);
    const r = await boss(30, 'POST', { op: 'image-delete', reportId: id }); assert.deepEqual([r.status, r.body], [200, { success: true, removed: true }]);
    assert.deepEqual([(await images()).filter((i) => i.kind === 'live').length, (await copies()).length, files.size], [1, 1, 2]);
    for (const as of [1, 3, 4]) { const m = (await ok(as, 'group-messages', { groupId: G })).messages.find((x: any) => x.seq === seq); assert.deepEqual([m.body, m.imageRemoved, m.image], ['تم حذف الصورة', true, undefined]); }
    assert.equal((await open(3, next)).status, 200, 'the other image is as it was');
    const seen = (await boss(40, 'GET', { view: 'report', reportId: id })).body.messages.at(-1); assert.equal(seen.image?.removed ?? (await boss(40, 'GET', { view: 'report', reportId: id })).body.messages.some((m: any) => m.image?.removed), true);
    assert.equal((await boss(30, 'GET', { view: 'image', reportId: id })).status, 200); const lines = (await db.all('admin_activity_logs')).filter((e) => e.action === 'delete_report_image'); assert.deepEqual(lines.map((e) => [e.target_type, e.target_id]), Array(2).fill(['group_report', id]), 'the press that left a file, and the one that finished it');
    refused(await api(3, 'group-forward', { groupId: G, seq, to: [{ friendId: 1, clientId: randomUUID() }] }), 403, 'IMAGE_NOT_FORWARDED');
  });
  test('hidden by the founder: nobody else counts it, lists it, opens it or answers it', async () => {
    const seq = await sent(3); await report(4, seq, 'indecent_image'); await report(1, seq, 'other');
    const id = (await db.all('group_reports')).find((r) => r.reason === 'indecent_image')!.id;
    const hide = (as: number, hidden: boolean) => boss(as, 'POST', { op: 'report-hide', reportId: id, hidden });
    const open = async (as: number) => [(await boss(as, 'GET', { view: 'count' })).body.open, (await boss(as, 'GET', { view: 'list' })).body.openCount];
    for (const as of [20, 30, 40, 50]) assert.equal((await hide(as, true)).status, 403, String(as));
    assert.deepEqual(await open(30), [2, 2]);
    assert.equal((await hide(10, true)).status, 200);
    assert.deepEqual([await open(30), await open(40), await open(10)], [[1, 1], [1, 1], [2, 2]]);
    assert.ok(!JSON.stringify((await boss(30, 'GET', { view: 'list' })).body).includes(id));
    for (const view of ['report', 'image']) assert.equal((await boss(30, 'GET', { view, reportId: id })).status, 404);
    for (const op of ['close', 'image-delete']) assert.equal((await boss(30, 'POST', { op, reportId: id, status: 'reviewed', replyText: 'شكراً لك' })).status, 404);
    // Another report of the same group does not tell of it
    const left = (await db.all('group_reports')).find((r) => r.id !== id)!.id;
    assert.deepEqual((await boss(30, 'GET', { view: 'report', reportId: left })).body.reports, { open: 1, total: 1 });
    const mine = (await boss(10, 'GET', { view: 'report', reportId: id })).body; assert.deepEqual([mine.report.hidden, mine.reports], [true, { open: 2, total: 2 }]);
    assert.equal((await hide(10, false)).status, 200); assert.deepEqual(await open(30), [2, 2]); assert.equal((await copies()).length, 2);
  });
  test('stopping the images from here: only who handles the reports; it holds in the groups and says so', async () => {
    const seq = await sent(3); await report(4, seq, 'indecent_image'); const [{ id }] = await db.all('group_reports');
    for (const as of [20, 40, 50]) assert.equal((await boss(as, 'POST', { op: 'images-stop', playerId: 3, stopped: true })).status, 403);
    const r = await boss(30, 'POST', { op: 'images-stop', playerId: 3, stopped: true }); assert.deepEqual([r.status, r.body.imagesStopped], [200, 'admin']);
    refused(await send(3), 403, 'IMAGES_STOPPED'); await ok(3, 'group-send', { groupId: G, clientId: randomUUID(), body: 'سلام' });
    assert.equal((await boss(30, 'GET', { view: 'report', reportId: id })).body.report.reported.imagesStopped, 'admin');
    assert.equal((await boss(30, 'POST', { op: 'images-stop', playerId: 3, stopped: false })).body.imagesStopped, undefined); await sent(3); assert.ok((await log()).includes('resume_player_images'));
  });
  test('two different players report a child in danger, from the groups or the chat: stopped until one is reviewed', async () => {
    const [a, b] = [await sent(3), await sent(3)];
    asked = []; await report(4, a, 'child_danger'); assert.ok(asked.includes('chat_auto_stop'), 'the admins are told from here too'); await report(4, b, 'child_danger'); await sent(3);
    // The same reporter in the private chat is still one
    await db.put('player_reports', { reporter_id: 4, reported_id: 3, reason: 'child_danger', status: 'new' }); await sent(3);
    await db.put('player_reports', { reporter_id: 1, reported_id: 3, reason: 'child_danger', status: 'new' }); refused(await send(3), 403, 'IMAGES_STOPPED');
    await db.set('player_reports', { reporter_id: 1 }, { status: 'dismissed' }); await sent(3);
    await report(2, a, 'child_danger'); refused(await send(3), 403, 'IMAGES_STOPPED');
    const r = await boss(10, 'POST', { op: 'images-stop', playerId: 3, stopped: false }); assert.equal(r.body.imagesStopped, 'auto', 'an admin is told that it still waits');
  });
  test('a true violation closed from here is written down first and keeps the stop; the account that waited for the report goes when it is closed', async () => {
    const seq = await sent(3); await report(4, seq, 'child_danger'); const [r] = await db.all('group_reports'); const close = (status: string) => boss(30, 'POST', { op: 'close', reportId: r.id, status, replyText: 'شكراً لك' });
    await db.set('players', { id: 3 }, { deletedAt: ago(8 * 24 * HOUR), scheduledDeleteAt: ago(5 * 24 * HOUR) });
    const listed = async () => (await boss(30, 'GET', { view: 'list' })).body.reports.find((x: any) => x.id === r.id); assert.deepEqual((await listed()).deletion, { daysLeft: 25, closed: true }); assert.deepEqual((await boss(30, 'GET', { view: 'report', reportId: r.id })).body.report.deletion, { daysLeft: 25, closed: true });
    await db.set('players', { id: 3 }, { deletedAt: null, scheduledDeleteAt: null }); await db.put('chat_auto_stops', { player_id: 3, reports: [r.id], lifted_at: null });
    asked = []; const done = await close('reviewed'); assert.deepEqual([done.status, done.body.imagesStopped], [200, 'kept']); assert.ok(asked.includes('chat_auto_stop')); refused(await send(3), 403, 'IMAGES_STOPPED');
    await db.set('group_reports', { id: r.id }, { status: 'new' }); await db.set('players', { id: 3 }, { deletedAt: ago(8 * 24 * HOUR), scheduledDeleteAt: ago(5 * 24 * HOUR) });
    assert.equal((await close('dismissed')).status, 200); assert.ok(!(await db.all('players')).some((p) => p.id === 3));
  });
  test('the account of a report about a child is gone: only the founder answers it, where the evidence is', async () => {
    const seq = await sent(3); await report(4, seq, 'child_danger'); const [r] = await db.all('group_reports'); await db.set('group_reports', { id: r.id }, { reported_id: null });
    const close = () => boss(30, 'POST', { op: 'close', reportId: r.id, status: 'dismissed', replyText: 'شكراً لك' }); const seen = async () => (await boss(30, 'GET', { view: 'report', reportId: r.id })).body;
    assert.equal((await seen()).keptForFounder, undefined); await db.put('chat_child_evidence', { report_id: r.id, report_kind: 'group', account_deleted: true, decision: 'new' });
    assert.equal((await seen()).keptForFounder, true); const no = await close(); assert.equal(no.status, 409); assert.match(no.body.message, /المؤسس/); assert.equal((await db.all('group_reports'))[0].status, 'new');
  });
});

describe('the app', () => {
  const show = (component: any, props: any) => renderToStaticMarkup(React.createElement(component, props));
  test('the field: with three things to attach one button opens them; with less they stand as before', async () => {
    const { Composer } = await import('../src/components/chat/Composer.tsx');
    const labels = (more: Row) => [...show(Composer, { friendId: 1, name: 'x', onSent() {}, store: { getDraft: () => '', setDraft() {}, send() {} }, ...more }).matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
    const on = () => {};
    assert.deepEqual(labels({ onAyah: on, onPoll: on }), ['إرسال آية أو صفحة', 'استطلاع أو سؤال', 'إرسال']); assert.deepEqual(labels({ onAyah: on, onImage: on }), ['إرسال آية أو صفحة', 'إرسال صورة', 'إرسال']);
    assert.deepEqual(labels({ onAyah: on, onImage: on, onPoll: on }), ['إرسال صورة أو آية أو استطلاع', 'إرسال']);
  });
  test('the reasons of a report: of an image, of a deleted message, of words', async () => {
    const { GroupReportSheet } = await import('../src/components/chat/GroupReports.tsx');
    const reasons = (of?: string) => [...show(GroupReportSheet, { groupId: 5, target: { about: { kind: 'message', seq: 1 }, name: 'x', text: 'صورة', of }, onClose() {} }).matchAll(/data-report-reason="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual([reasons(), reasons('image'), reasons('either')], [['offensive_behavior', 'other'], ['indecent_image', 'child_danger', 'other'], ['offensive_behavior', 'indecent_image', 'child_danger', 'other']]);
  });
  test('for the admin: covered, the warning, the stop button for who handles, and none for a text', async () => {
    const { GroupReportBody } = await import('../src/components/Admin/GroupReportsPanel.tsx');
    const reported = { id: 3, name: 'خالد', username: 'p3' };
    const details = (image: any, more: Row = {}) => ({ report: { id: 'r', reportNumber: 1, kind: 'message', reason: 'child_danger', status: 'new', reporter: null, reported: { ...reported, ...more }, leader: null, group: { groupId: 5, name: 'x', description: '', icon: 1, color: 1, state: 'active' } }, messages: [{ seq: 1, sentAt: ago(0), sender: reported, reported: true, wasDeleted: false, body: 'صورة', image }], reports: { open: 1, total: 1 }, now: null });
    const body = (d: any, canHandle = true) => show(GroupReportBody, { details: d, canHandle, canBlock: false, isFounder: false, busy: false, onImagesStop() {}, onSuspend() {}, onDelete() {}, onBlock() {}, onReply() {} });
    const page = body(details({ width: 9, height: 6 })); assert.match(page, /data-reported-image="covered"/); assert.match(page, /لا تنسخ الصورة/); assert.match(page, /data-group-action="images-stop"[\s\S]*إيقاف الصور/); assert.doesNotMatch(page, /<img|download|<a /);
    assert.doesNotMatch(body(details({ width: 9, height: 6 }), false), /images-stop/); assert.doesNotMatch(body(details(undefined)), /images-stop|data-reported-image/);
    assert.match(body(details({ width: 9, height: 6 }, { imagesStopped: 'admin' })), /السماح بالصور/); assert.match(body(details({ width: 9, height: 6 }, { imagesStopped: 'auto' })), /موقوفة تلقائياً/);
  });
  test('the screen of the group: everything of the images waits for the switch, and an image is not copied or forwarded', () => {
    const screen = read('src/components/chat/GroupThread.tsx');
    for (const part of ['const canImage = images && info?.canImage === true;', 'onImage={canImage ? ', '{canImage && !readOnly && (', '{canImage && picked && !readOnly && (', '{images && viewed && (', 'image: images ? item.image : undefined', "!item.deleted && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved ? [{ label: 'نسخ'", '!item.poll && !item.image && !item.imageRemoved && !item.voice && !item.voiceRemoved && item.seq']) assert.ok(screen.includes(part), part);
  });
  test('the store: shown at once, one request, never written to the device, forgotten with the player', async () => {
    const { createChatStore } = await import('../src/lib/chatStore.ts'); const { createGroupStore } = await import('../src/lib/groupStore.ts');
    const kept = new Map<string, string>(); const calls: Row[] = []; let fail: [number, any] | null = null; let on = true;
    const storage = () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }) as any;
    const fetch = async (url: string, init?: RequestInit) => {
      const input: any = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams); calls.push(input);
      if (input.action === 'chat-image') return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } });
      const answer = (): [number, any] => {
        if (input.action === 'chat-list') return [200, { conversations: [], groupsVisible: true, ...(on ? { images: true, imagesVisible: true } : {}) }];
        if (input.action === 'chat-image-send') return fail ?? [200, { groupId: 5, message: { seq: 7, kind: 'text', senderId: 1, mine: true, body: 'صورة', createdAt: ago(0), image: { width: 600, height: 400 } } }];
        if (input.action === 'group-messages') return [200, { groupId: 5, messages: [], players: {}, hasMore: false, myReadSeq: 0, channel: null }];
        return [200, { success: true, groups: [], players: {} }];
      };
      const [status, body] = answer(); return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    };
    const deps: any = { fetch, storage, isActive: () => true, isOnline: () => true, hasToken: () => true, tab: storage };
    const chat = createChatStore(deps); const store = createGroupStore(deps, chat);
    store.start(1); chat.allow(true); chat.start(1); await chat.poll();
    for (let i = 0; i < 20 && !store.getState().on; i++) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([chat.getState().images, store.getState().on], [true, true]);
    const picture = { image, thumb, width: 600, height: 400 } as any;
    fail = [503, { code: 'IMAGES_UNAVAILABLE', error: 'x' }];
    const work = store.sendImage(5, picture); const [waiting] = store.getState().outbox[5];
    assert.deepEqual([waiting.body, waiting.image?.width, waiting.image?.src?.startsWith('data:image/jpeg')], ['صورة', 600, true]);
    await work; assert.equal(store.getState().outbox[5][0].state, 'failed'); assert.ok(![...kept.values()].some((v) => v.includes(waiting.clientId)), 'not on the device');
    fail = null; await store.retry(5, waiting.clientId); assert.equal(store.getState().outbox[5], undefined);
    const sentCalls = calls.filter((c) => c.action === 'chat-image-send'); assert.deepEqual(sentCalls.map((c) => [c.groupId, c.friendId, c.clientId]), Array(2).fill([5, undefined, waiting.clientId]));
    assert.ok((await store.openImage(5, 7, 'full')).blob); assert.ok(!calls.some((c) => c.action === 'chat-image'), 'mine: from here');
    await Promise.all([store.openImage(5, 8, 'thumb'), store.openImage(5, 8, 'thumb')]); assert.deepEqual(calls.filter((c) => c.action === 'chat-image').map((c) => [c.groupId, c.seq, c.part, c.conversationId]), [['5', '8', 'thumb', undefined]]);
    on = false; await chat.poll(); assert.ok((await store.openImage(5, 7, 'full')).error, 'hidden');
    chat.start(null); store.start(null);
  });
});

test('SQL 54: one function of 44 with only the new setting in it, the leader\'s alone, and its rollback gives it back word for word', () => {
  const body = (f: string) => /CREATE OR REPLACE FUNCTION public\.group_settings_set\([\s\S]*?\n\$function\$;/.exec(read(`supabase/hotfix/${f}.sql`))![0];
  const [f44, f54] = [body('44-groups-roles'), body('54-chat-images-groups')];
  assert.equal(body('54-rollback'), f44); assert.notEqual(f54, f44);
  assert.equal(f54.replace(/ +when 'images' then e\.value in \('"none"'::jsonb, '"admins"'::jsonb, '"all"'::jsonb\)\n/, '').replace("array['edit', 'link', 'images']", "array['edit', 'link']"), f44);
  const code = read('supabase/hotfix/54-chat-images-groups.sql').replace(/--.*$/gm, '');
  assert.equal([...code.matchAll(/CREATE OR REPLACE FUNCTION/g)].length, 1); assert.ok(!/SECURITY DEFINER|UPDATE public|DELETE FROM|DROP /.test(code));
});

describe('the age in the groups (SQL 55)', () => {
  let forgetAge: (id?: number) => void;
  /** The file has run, and these players have confirmed. */
  const ran = (...confirmed: number[]) => { (db as any).tables.chat_age_confirmations = confirmed.map((player_id) => ({ player_id, confirmed_at: ago(0), withdrawn_at: null })); forgetAge(); };
  const stop = async (id: number, withdrawn_by: number | null = 1) => { (db as any).tables.chat_age_confirmations = [...(await db.all('chat_age_confirmations')).filter((r) => r.player_id !== id), { player_id: id, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by }]; forgetAge(); };
  beforeEach(async () => { forgetAge = (await import('../api/_lib/chatAge.ts')).forgetAge; forgetAge(); });
  after(() => forgetAge());

  test('not answered, answered "no", or withdrawn: every route of the groups and their images is refused, a member of long ago too, and nothing is touched', { skip: REAL ? 'the fake alone' : false }, async () => {
    const seq = await sent(3); ran(1); await db.put('system_settings', { id: 15, version_control: { groupInviteLinks: true } });
    const { GROUP_ACTIONS } = await import('../api/_lib/groups.ts'); assert.ok(GROUP_ACTIONS.size > 20);
    const try1 = async (as: number, action: string) => { const input = { action, groupId: G, seq }; const r = await run(friends, 'POST', input, token[as]); return r.status === 405 ? run(friends, 'GET', input, token[as]) : r; };
    for (const [code, turn] of [['AGE_REQUIRED', async () => {}], ['AGE_DENIED', () => stop(3, null)], ['AGE_WITHDRAWN', () => stop(3)]] as const) {
      await turn();
      for (const action of GROUP_ACTIONS) { asked = []; refused(await try1(3, action), 403, code); assert.ok(!asked.some((t) => /^group/.test(t)), action); }
      b2 = []; refused(await send(3), 403, code); refused(await open(3, seq), 403, code); assert.deepEqual(b2, []);
    }
    assert.equal((await open(1, seq)).status, 200, 'who confirmed goes on');
  });
  test('confirmed: the group is there as it was', { skip: REAL ? 'the fake alone' : false }, async () => {
    const seq = await sent(3); ran(4); assert.equal((await open(4, seq)).status, 200); assert.equal((await ok(4, 'group-messages', { groupId: G })).messages.some((m: any) => m.seq === seq), true);
  });
  // What the others meet: SQL 56, for real in supabase/hotfix, here through the routes
  const no = (id: number) => run(friends, 'POST', { action: 'chat-age-deny', deny: true }, token[id]);
  const names = async (as: number) => (await ok(as, 'group-info', { groupId: G })).members.map((m: any) => m.player.id).sort();
  test('"no": out of every group at once, as who left; the messages stay, a leader is followed, the bell is cleared of groups', { skip: REAL ? 'the fake alone' : false }, async () => {
    ran(2, 4, 5); const seq = await sent(4); (db as any).tables.chat_age_confirmations = (await db.all('chat_age_confirmations')); await db.put('notifications', { receiver_id: '1', title: 'رسائل المجموعات', body: 'رسائل جديدة في مجموعة G' }); await db.put('notifications', { receiver_id: '1', title: 'طلب صداقة', body: 'x' }); await db.put('notifications', { receiver_id: '2', title: 'رسائل المجموعات', body: 'رسائل جديدة في مجموعة G' });
    const done = await no(1); assert.deepEqual([done.status, done.body], [200, { success: true }]); forgetAge();
    const info = await ok(2, 'group-info', { groupId: G }); assert.equal(info.role, 'leader', 'the oldest admin leads'); assert.ok(!info.members.some((m: any) => m.player.id === 1));
    const bell = async (id: string) => [...new Set((await db.all('notifications')).filter((n) => n.receiver_id === id).map((n) => n.title))]; assert.deepEqual([await bell('1'), await bell('2')], [['طلب صداقة'], ['رسائل المجموعات']]);
    const { messages } = await ok(2, 'group-messages', { groupId: G }); assert.ok(messages.some((m: any) => m.seq === seq)); assert.ok(messages.some((m: any) => m.event === 'left' || m.system?.event === 'left' || JSON.stringify(m).includes('"left"')), 'the usual words'); assert.doesNotMatch(JSON.stringify([info, messages]), /AGE|withdrawn|13 سنة|عمر/);
  });
  test('closed, by the player or an admin: nobody adds, invites or accepts them, with the refusal of any other reason', { skip: REAL ? 'the fake alone' : false }, async () => {
    ran(1, 2); await db.put('friendships', { user_id: 1, friend_id: 5, status: 'ACCEPTED' }); await db.put('friendships', { user_id: 1, friend_id: 6, status: 'ACCEPTED' });
    const invite = (player: number) => run(friends, 'POST', { action: 'group-invite', groupId: G, playerId: player }, token[1]);
    await db.put('group_player_settings', { player_id: 6, who_can_add: 'nobody' }); const usual = await invite(6); assert.equal(usual.status, 403);
    for (const by of [null, 1]) { await stop(5, by); const r = await invite(5); assert.deepEqual([r.status, r.body], [usual.status, usual.body]); }
    await db.put('group_join_requests', { group_id: G, player_id: 5, status: 'pending', created_at: ago(1), expires_at: ago(-HOUR) }); await db.put('system_settings', { id: 15, version_control: { groupInviteLinks: true } });
    const [request] = await db.all('group_join_requests'); const answer = await run(friends, 'POST', { action: 'group-request-answer', requestId: request.id, accept: true }, token[1]); assert.equal(answer.status, 410); assert.doesNotMatch(JSON.stringify(answer.body), /عمر|13|AGE/); assert.ok(!(await names(1)).includes(5));
  });
  test('not answered yet: stays in the groups, and may be invited', { skip: REAL ? 'the fake alone' : false }, async () => {
    ran(1); await db.put('friendships', { user_id: 1, friend_id: 5, status: 'ACCEPTED' }); assert.ok((await names(1)).includes(3)); assert.equal((await run(friends, 'POST', { action: 'group-invite', groupId: G, playerId: 5 }, token[1])).status, 200);
  });
});
