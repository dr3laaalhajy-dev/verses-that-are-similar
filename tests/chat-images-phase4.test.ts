/**
 * The images of the chat, stage 4 (docs/chat-images-design.md): sending and opening, between friends. One test for every refusal.
 * Offline: a small database and a small bucket in memory. chat_image_begin and chat_send are short copies in JavaScript, so
 * these tests check the routes; scripts/chat-images-send-trial.ts tries the same routes on matin-test and the trial bucket.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-images-phase4.test.ts
 */
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

type Row = Record<string, any>;
process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); // made up
const B2_ENV = { B2_S3_ENDPOINT: 's3.eu-central-003.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' };
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

let tables: Record<string, Row[]> = {};
const rows = (t: string) => (tables[t] ??= []);
/** What a function answers instead of its copy here. */
let instead: Record<string, any> = {};
let calls: string[] = [];
/** Runs before the answer of this table's update, or of the upload. */
let onUpload: (() => void) | undefined;
/** 'update chat_images', 'rpc chat_send': fails once. */
let failOnce: string | null = null;

function query(table: string): any {
  const tests: ((r: Row) => boolean)[] = [];
  let [op, payload, max, sort]: [string, any, number, string | null] = ['select', null, Infinity, null];
  const on = (f: (r: Row) => boolean) => { tests.push(f); return q; };
  const run = () => {
    if (failOnce === `${op} ${table}`) { failOnce = null; return { data: null, error: { code: '08006' } }; }
    if (op === 'insert') { const added = [payload].flat().map((p: Row) => ({ id: rows(table).length + 1, revoked_at: null, ...p })); rows(table).push(...added); return { data: structuredClone(added), error: null }; }
    let found = rows(table).filter((r) => tests.every((t) => t(r)));
    if (op === 'update') found.forEach((r) => Object.assign(r, payload));
    if (op === 'delete') tables[table] = rows(table).filter((r) => !found.includes(r));
    if (sort) found = [...found].sort((a, b) => b[sort!] - a[sort!]);
    return { data: structuredClone(found.slice(0, max)), error: null };
  };
  const one = async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; };
  const q: any = {
    select: () => q, insert: (p: any) => { op = 'insert'; payload = p; return q; }, update: (p: any) => { op = 'update'; payload = p; return q; }, delete: () => { op = 'delete'; return q; }, upsert: (p: any) => q.insert(p),
    eq: (c: string, v: any) => on((r) => String(r[c]) === String(v)), neq: (c: string, v: any) => on((r) => String(r[c]) !== String(v)), is: (c: string, v: any) => on((r) => (r[c] ?? null) === v),
    not: (c: string, _o: string, v: any) => on((r) => (r[c] ?? null) !== v), in: (c: string, v: any[]) => on((r) => v.map(String).includes(String(r[c]))),
    gt: (c: string, v: any) => on((r) => r[c] > v), gte: (c: string, v: any) => on((r) => r[c] >= v), lt: (c: string, v: any) => on((r) => r[c] < v), lte: (c: string, v: any) => on((r) => r[c] <= v), or: () => q,
    order: (c: string) => { sort = c; return q; }, limit: (n: number) => { max = n; return q; }, maybeSingle: one, single: one, then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
  };
  return q;
}
const friendsOf = (a: number, b: number) => rows('friendships').some((f) => f.status === 'ACCEPTED' && [f.user_id, f.friend_id].sort().join() === [String(a), String(b)].sort().join());
const pairOf = (a: number, b: number) => rows('chat_conversations').find((c) => c.player_low === Math.min(a, b) && c.player_high === Math.max(a, b));
const place = (a: number, b: number): Row => rows('chat_members').find((m) => m.conversation_id === pairOf(a, b)?.id && m.player_id === a) ?? {};
const profileBlock = (a: number, b: number) => rows('player_blocks').some((x) => x.blocker_id === a && x.blocked_id === b);

const functions: Record<string, (a: any) => any> = {
  chat_image_begin({ p_sender: me, p_friend: to, p_client_id: client, p_limits }) {
    assert.ok(Object.values(p_limits).length === 9 && Object.values(p_limits).every((n) => typeof n === 'number'));
    if (rows('chat_messages').some((m) => m.sender_id === me && m.client_id === client)) return { status: 'sent' };
    if (profileBlock(me, to) || place(me, to).chat_blocked) return { status: 'blocked_by_me' };
    if (profileBlock(to, me) || !friendsOf(me, to)) return { status: 'not_friends' };
    if (place(to, me).images_off) return { status: 'images_off' };
    const old = rows('chat_images').find((i) => i.sender_id === me && i.client_id === client);
    if (old) {
      if (old.friend_id !== to) return { status: 'invalid' };
      if (old.dropped || old.started_at) return { status: 'busy' };
      old.started_at = ago(0);
      return { status: 'ok', id: old.id };
    }
    const row = { id: randomUUID(), kind: 'live', sender_id: me, client_id: client, friend_id: to, group_id: null, version_id: null, dropped: false, started_at: ago(0) };
    rows('chat_images').push(row);
    return { status: 'ok', id: row.id };
  },
  chat_image_count_read: () => 'ok',
  chat_list: () => [],
  chat_set_images({ p_player: me, p_other: to, p_off: off }) { if (!pairOf(me, to)) return 'not_allowed'; place(me, to).images_off = off; return 'ok'; },
  chat_send({ p_sender: me, p_recipient: to, p_client_id: client, p_body: body }) {
    const again = rows('chat_messages').find((m) => m.sender_id === me && m.client_id === client);
    if (again) return again.conversation_id === pairOf(me, to)?.id ? { ...again, status: 'duplicate' } : { status: 'invalid' };
    if (profileBlock(me, to) || place(me, to).chat_blocked) return { status: 'blocked_by_me' };
    if (profileBlock(to, me) || !friendsOf(me, to)) return { status: 'not_friends' };
    const c = pairOf(me, to)!;
    c.last_seq += 1;
    const silent = Boolean(place(to, me).chat_blocked);
    const m = { conversation_id: c.id, seq: c.last_seq, sender_id: me, client_id: client, body, hidden_for_sender: false, hidden_for_recipient: silent, silent_blocked: silent, created_at: ago(0) };
    rows('chat_messages').push(m);
    return { ...m, status: 'sent' };
  },
};
const db: any = {
  from: query,
  async rpc(name: string, a: any) {
    calls.push(name);
    if (failOnce === `rpc ${name}`) { failOnce = null; return { data: null, error: { code: '08006' } }; }
    const other = instead[name];
    return other?.error ? { data: null, error: other.error } : { data: structuredClone(other ?? functions[name](a)), error: null };
  },
  channel: () => ({ send: async () => { signals += 1; }, subscribe: () => ({}) }), removeChannel: async () => ({}),
};
let signals = 0;
let pushes: Row[] = [];

/** The bucket: name@version -> bytes. */
let files = new Map<string, Buffer>();
let b2: { method: string; name: string }[] = [];
let b2Down: string | null = null;
const realFetch = globalThis.fetch;

let friends: any;
let I: typeof import('../api/_lib/chatImages.ts');
let X: typeof import('../api/_lib/chatCrypto.ts');
let S: typeof import('../api/_lib/playerSession.ts');
const token: Record<number, string> = {};
let picture: Buffer; let small: Buffer;
let image: string; let thumb: string;
const draw = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } }).jpeg().toBuffer();

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { pushes.push(p); } } });
  I = await import('../api/_lib/chatImages.ts');
  X = await import('../api/_lib/chatCrypto.ts');
  S = await import('../api/_lib/playerSession.ts');
  (await import('../api/_lib/playerTokenMode.ts')).__setPlayerTokenModeForTests('off');
  friends = (await import('../api/friends.ts')).default;
  [picture, small] = await Promise.all([draw(600, 400), draw(240, 160)]);
  [image, thumb] = [picture.toString('base64'), small.toString('base64')];
  globalThis.fetch = (async (address: string, init: any) => {
    const url = new URL(address);
    assert.equal(url.host, B2_ENV.B2_S3_ENDPOINT);
    const name = decodeURIComponent(url.pathname).replace('/made-up-test/', '');
    b2.push({ method: init.method, name });
    if (b2Down === init.method) return new Response('', { status: 503 });
    if (init.method === 'PUT') { files.set(`${name}@v${b2.length}`, Buffer.from(init.body)); onUpload?.(); return new Response('', { headers: { 'x-amz-version-id': `v${b2.length}` } }); }
    const key = `${name}@${url.searchParams.get('versionId')}`;
    if (!files.has(key)) return new Response('', { status: 404 });
    if (init.method === 'DELETE') { files.delete(key); return new Response(null, { status: 204 }); }
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.range)!;
    return new Response(new Uint8Array(files.get(key)!.subarray(Number(start), Number(end) + 1)), { status: 206 });
  }) as typeof fetch;
});
after(() => { globalThis.fetch = realFetch; });

const switches = (chatVisible: any, chatImagesVisible: any) => { tables.system_settings = [{ id: 12, version_control: { chatVisible } }, { id: 16, version_control: { chatImagesVisible } }]; };

// 1 is a friend of 2 and 5, with a conversation each (1 and 2). 4 is nobody's friend; 2 and 5 are not friends.
beforeEach(async () => {
  tables = {}; instead = {}; calls = []; onUpload = undefined; failOnce = null; signals = 0; pushes = [];
  files = new Map(); b2 = []; b2Down = null;
  Object.assign(process.env, B2_ENV);
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 4, 5]) {
    rows('players').push({ id, name: `P${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  for (const [n, friend] of [2, 5].entries()) {
    rows('friendships').push({ id: n + 1, user_id: '1', friend_id: String(friend), status: 'ACCEPTED' });
    rows('chat_conversations').push({ id: n + 1, player_low: 1, player_high: friend, last_seq: 0, live_key: 'k'.repeat(40) });
    for (const player_id of [1, friend]) rows('chat_members').push({ conversation_id: n + 1, player_id, delivered_seq: 0, read_seq: 0, cleared_seq: 0, chat_blocked: false, images_off: false });
  }
  switches(true, true);
});

async function ask(as: number | null, action: string, input: Row = {}, method = action === 'chat-image' || action === 'chat-messages' || action === 'chat-list' ? 'GET' : 'POST') {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200, body: undefined, setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; }, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await friends({
      method, headers: as ? { authorization: `Bearer ${token[as]}` } : {},
      query: method === 'GET' ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : {}, body: method === 'GET' ? undefined : { action, ...input },
    }, res);
  } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, headers, log: lines.join('\n') };
}
const send = (from: number, to: number, more: Row = {}) => ask(from, 'chat-image-send', { friendId: to, clientId: randomUUID(), image, thumb, ...more });
const open = (as: number, seq: any = 1, part = 'full', conversationId: any = 1) => ask(as, 'chat-image', { conversationId, seq, part });
const refused = (r: Row, status: number, code: string) => assert.deepEqual([r.status, r.body.code], [status, code]);
/** No message, no row and no file. */
const nothingLeft = () => assert.deepEqual([rows('chat_messages').length, rows('chat_images').length, files.size], [0, 0, 0]);
const NOT_FOUND = { code: 'IMAGE_NOT_FOUND', error: 'الصورة غير موجودة' };
const notThere = (r: Row) => { assert.equal(r.status, 404); assert.deepEqual(r.body, NOT_FOUND); };
/** Asked as player `as`: refused, and neither counted nor read. */
const closed = async (as: number, ...a: [seq?: any, part?: string, conversation?: any]) => { calls = []; b2 = []; notThere(await open(as, ...a)); assert.deepEqual([calls, b2], [[], []]); };

describe('both switches', () => {
  test('one of the two is off, missing or not exactly true: both routes are refused quietly, and nothing is touched', async () => {
    await send(1, 2);
    calls = []; b2 = [];
    const off = [() => switches(false, true), () => switches(true, false), () => switches(true, 'true'), () => { tables.system_settings = tables.system_settings.filter((r) => r.id !== 16); }, () => { tables.system_settings = []; }];
    for (const turn of off) {
      switches(true, true); turn();
      for (const r of [await send(1, 2), await open(2)]) { refused(r, 403, 'CHAT_IMAGES_HIDDEN'); assert.equal(r.log, ''); }
    }
    assert.deepEqual([calls, b2, rows('chat_messages').length], [[], [], 1]);
  });
  test('no token: told, without signing out. A wrong token: refused. A wrong method: 405', async () => {
    for (const action of ['chat-image-send', 'chat-image']) {
      const r = await ask(null, action); refused(r, 401, 'CHAT_AUTH_REQUIRED'); assert.equal(r.body.tokenRequired, undefined);
    }
    token[9] = 'x'.repeat(43); assert.equal((await send(9, 2)).status, 401);
    assert.equal((await ask(1, 'chat-image-send', {}, 'GET')).status, 405); assert.equal((await ask(1, 'chat-image', {}, 'POST')).status, 405);
    assert.deepEqual(calls, []);
  });
  test('without the variables of B2: "not available now", and the chat goes on', async () => {
    delete process.env.B2_BUCKET;
    refused(await send(1, 2), 503, 'IMAGES_UNAVAILABLE'); assert.equal((await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })).status, 200);
  });
});

describe('sending', () => {
  test('to a friend: encrypted in B2 before the message, one message, both open it', async () => {
    onUpload = () => assert.equal(rows('chat_messages').length, 0, 'the file is there first');
    const r = await send(1, 2);
    assert.equal(r.status, 200); assert.equal(r.log, '');
    const [row] = rows('chat_images');
    assert.deepEqual([row.sender_id, row.friend_id, row.dropped, Boolean(row.version_id)], [1, 2, false, true]);
    const [file] = files.values();
    assert.ok(!file.includes(picture.subarray(0, 200)) && !file.includes(Buffer.from('JFIF')));
    assert.equal(X.openChat(rows('chat_messages')[0].body, 1), `\u0001m1;i=${row.id}:600x400\u0001`);
    for (const as of [1, 2]) for (const part of ['thumb', 'full']) {
      const seen = await open(as, 1, part);
      assert.equal(seen.status, 200);
      const { width, format } = await sharp(seen.body).metadata();
      assert.deepEqual([width, format], [part === 'full' ? 600 : 240, 'jpeg']);
      assert.equal(seen.headers['content-type'], 'image/jpeg'); assert.equal(seen.headers['x-content-type-options'], 'nosniff'); assert.match(seen.headers['cache-control'], /no-store/);
    }
    assert.equal(pushes.length, 1);
  });
  test('no answer holds the number of the image: a size and a word', async () => {
    const sent = await send(1, 2);
    const id = rows('chat_images')[0].id;
    const page = await ask(2, 'chat-messages', { conversationId: 1 });
    const [m] = page.body.messages;
    assert.deepEqual([m.body, m.image], ['صورة', { width: 600, height: 400 }]);
    assert.ok(!JSON.stringify([sent.body, page.body, pushes]).includes(id));
  });

  const refusals: [string, () => Promise<Row> | Row, number, string][] = [
    ['not a friend', () => send(1, 4), 403, 'CHAT_NOT_ALLOWED'],
    ['the friend blocked me from the profile: the same as not a friend', () => { rows('player_blocks').push({ blocker_id: 2, blocked_id: 1 }); return send(1, 2); }, 403, 'CHAT_NOT_ALLOWED'],
    ['I blocked them in the chat', () => { place(1, 2).chat_blocked = true; return send(1, 2); }, 403, 'CHAT_BLOCKED_BY_ME'],
    ['I blocked them from the profile', () => { rows('player_blocks').push({ blocker_id: 1, blocked_id: 2 }); return send(1, 2); }, 403, 'CHAT_BLOCKED_BY_ME'],
    ['the friend does not receive my images', () => { place(2, 1).images_off = true; return send(1, 2); }, 403, 'IMAGES_OFF'],
    ['to myself', () => send(1, 1), 400, 'IMAGE_BAD_REQUEST'],
    ['no friend', () => send(1, 2, { friendId: undefined }), 400, 'IMAGE_BAD_REQUEST'],
    ['a group: not in this stage', () => send(1, 2, { groupId: 3 }), 400, 'IMAGE_BAD_REQUEST'],
    ['a request number that is not one', () => send(1, 2, { clientId: 'x' }), 400, 'IMAGE_BAD_REQUEST'],
    ['no small image', () => send(1, 2, { thumb: undefined }), 400, 'IMAGE_BAD_FILE'],
    ['text in place of an image', () => send(1, 2, { image: Buffer.from('<script>').toString('base64') }), 400, 'IMAGE_BAD_FILE'],
    ['not base64', () => send(1, 2, { image: `${image.slice(0, -4)}****` }), 400, 'IMAGE_BAD_FILE'],
    ['a PNG', async () => send(1, 2, { image: (await sharp(picture).png().toBuffer()).toString('base64') }), 400, 'IMAGE_BAD_FILE'],
    ['too many bytes', () => send(1, 2, { image: 'A'.repeat(500_000) }), 413, 'IMAGE_TOO_LARGE'],
    ['too wide', async () => send(1, 2, { image: (await draw(1400, 900)).toString('base64') }), 413, 'IMAGE_TOO_LARGE'],
    ['a small image of another shape', async () => send(1, 2, { thumb: (await draw(160, 240)).toString('base64') }), 400, 'IMAGE_BAD_FILE'],
    ['the small one larger than the full one', async () => send(1, 2, { image: (await draw(90, 60)).toString('base64') }), 400, 'IMAGE_BAD_FILE'],
  ];
  for (const [name, work, status, code] of refusals) {
    test(`refused, before any upload: ${name}`, async () => { refused(await work(), status, code); nothingLeft(); assert.deepEqual(b2, []); });
  }
  test('refused, before any upload: the friend\'s account waits for its deletion', async () => {
    rows('players').find((p) => p.id === 2)!.scheduledDeleteAt = ago(-DAY);
    refused(await send(1, 2), 403, 'CHAT_NOT_ALLOWED'); nothingLeft(); assert.deepEqual(b2, []);
  });
  test('images_off is one way: who chose it still sends', async () => { place(2, 1).images_off = true; assert.equal((await send(2, 1)).status, 200); });
  test('every limit: its own answer, before any upload', async () => {
    for (const [status, http, code, words] of [
      ['too_new', 403, 'IMAGE_TOO_NEW', 'بعد يوم'], ['rate_limited', 429, 'IMAGE_RATE_LIMIT', 'انتظر'], ['day_full', 429, 'IMAGE_DAY_FULL', '20 صورة'], ['app_full', 429, 'IMAGE_APP_FULL', 'متوقف مؤقتاً'], ['busy', 409, 'IMAGE_BUSY', 'قيد الإرسال'],
    ] as const) {
      instead.chat_image_begin = { status };
      const r = await send(1, 2); refused(r, http, code); assert.ok(r.body.error.includes(words));
    }
    instead.chat_image_begin = { status: 'something new' };
    refused(await send(1, 2), 503, 'IMAGES_UNAVAILABLE'); nothingLeft(); assert.deepEqual(b2, []);
  });

  // The second check, just before the message is saved: what changed while the file was going up
  const row = () => rows('chat_images')[0];
  const between: [string, () => void, number, string][] = [
    ['the image is another player\'s', () => { row().sender_id = 5; }, 404, 'IMAGE_NOT_FOUND'],
    ['it was put up for another friend', () => { row().friend_id = 5; }, 404, 'IMAGE_NOT_FOUND'],
    ['it was put up for a group', () => { row().friend_id = null; row().group_id = 3; }, 404, 'IMAGE_NOT_FOUND'],
    ['it belongs to another request', () => { row().client_id = randomUUID(); }, 404, 'IMAGE_NOT_FOUND'],
    ['it is a copy for a report', () => { row().kind = 'evidence'; }, 404, 'IMAGE_NOT_FOUND'],
    ['it is marked for deletion', () => { row().dropped = true; }, 404, 'IMAGE_NOT_FOUND'],
    ['the friend stopped my images meanwhile', () => { place(2, 1).images_off = true; }, 403, 'IMAGES_OFF'],
    ['the friendship ended meanwhile', () => { tables.friendships = []; }, 403, 'CHAT_NOT_ALLOWED'],
    ['the friend blocked me from the profile meanwhile', () => { rows('player_blocks').push({ blocker_id: 2, blocked_id: 1 }); }, 403, 'CHAT_NOT_ALLOWED'],
    ['I blocked them meanwhile', () => { place(1, 2).chat_blocked = true; }, 403, 'CHAT_BLOCKED_BY_ME'],
  ];
  for (const [name, change, status, code] of between) {
    test(`refused after the upload, and the file is gone: ${name}`, async () => { onUpload = change; refused(await send(1, 2), status, code); nothingLeft(); assert.equal(b2.at(-1)!.method, 'DELETE'); assert.equal(pushes.length, 0); });
  }
  test('the check itself: not whole yet, unknown, deleted, or in a message already', async () => {
    const target = { friendId: 2, clientId: randomUUID() };
    await send(1, 2, target);
    const { id } = row();
    assert.equal(await I.imageRefusal(1, target, id), 'used', 'a private message has it');
    rows('group_messages').push(rows('chat_messages').pop()!);
    assert.equal(await I.imageRefusal(1, target, id), 'used', 'a message of a group has it');
    tables.group_messages = [];
    assert.equal(await I.imageRefusal(1, target, id), null);
    assert.equal(await I.imageRefusal(1, target, randomUUID()), 'not_yours'); assert.equal(await I.imageRefusal(5, target, id), 'not_yours');
    assert.equal(await I.imageRefusal(1, { ...target, friendId: 5 }, id), 'not_yours');
    row().version_id = null; assert.equal(await I.imageRefusal(1, target, id), 'not_yours');
    tables.chat_images = []; assert.equal(await I.imageRefusal(1, target, id), 'not_yours');
  });
  test('an image is not sent in a second message: the same number to another friend is refused', async () => {
    const clientId = randomUUID();
    await send(1, 2, { clientId }); b2 = [];
    const r = await send(1, 5, { clientId });
    assert.equal(r.status, 400); assert.equal(rows('chat_messages').length, 1); assert.deepEqual(b2, []);
  });
  test('the number of an image sent by the device means nothing', async () => {
    await send(1, 5); const theirs = rows('chat_images')[0].id;
    await send(1, 2, { id: theirs, imageId: theirs });
    assert.ok(!X.openChat(rows('chat_messages')[1].body, 1)!.includes(theirs));
  });
  test('the mark cannot be typed', async () => {
    await send(1, 5); const { id } = rows('chat_images')[0];
    await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: `\u0001m1;i=${id}:600x400\u0001` });
    const page = await ask(2, 'chat-messages', { conversationId: 1 });
    assert.equal(page.body.messages[0].image, undefined); await closed(2);
  });
});

describe('the same request again', () => {
  test('after it was sent: the first answer, one message, no second upload or notification', async () => {
    const clientId = randomUUID();
    const first = await send(1, 2, { clientId });
    const again = await send(1, 2, { clientId });
    assert.equal(again.status, 200); assert.equal(again.body.message.seq, first.body.message.seq); assert.deepEqual(again.body.message.image, { width: 600, height: 400 });
    assert.deepEqual([rows('chat_messages').length, rows('chat_images').length, files.size, pushes.length], [1, 1, 1, 1]);
  });
  test('the number of a text message: refused', async () => {
    const clientId = randomUUID();
    await ask(1, 'chat-send', { friendId: 2, clientId, body: 'سلام' });
    refused(await send(1, 2, { clientId }), 400, 'IMAGE_BAD_REQUEST'); assert.deepEqual(b2, []);
  });
  test('B2 is down: "not available now", no message, nothing in the log about whose. Then it goes with the same number', async () => {
    const clientId = randomUUID(); b2Down = 'PUT';
    const r = await send(1, 2, { clientId });
    refused(r, 503, 'IMAGES_UNAVAILABLE'); assert.equal(rows('chat_messages').length, 0); assert.ok(!r.log.includes(rows('chat_images')[0].id));
    b2Down = null; assert.equal((await send(1, 2, { clientId })).status, 200); assert.deepEqual([rows('chat_images').length, files.size], [1, 1]);
  });
  test('the version was not saved: the file does not stay unknown', async () => {
    failOnce = 'update chat_images';
    refused(await send(1, 2), 503, 'IMAGES_UNAVAILABLE'); assert.equal(files.size, 0); assert.equal(rows('chat_messages').length, 0);
  });
  test('the database failed while saving the message: the image stays, and the next try does not upload again', async () => {
    const clientId = randomUUID(); failOnce = 'rpc chat_send';
    refused(await send(1, 2, { clientId }), 503, 'IMAGES_UNAVAILABLE'); assert.equal(files.size, 1);
    assert.equal((await send(1, 2, { clientId })).status, 200); assert.equal(b2.filter((c) => c.method === 'PUT').length, 1);
  });
  test('a refused image that could not be deleted waits, marked, for the daily cleanup', async () => {
    b2Down = 'DELETE'; onUpload = () => { tables.friendships = []; };
    refused(await send(1, 2), 403, 'CHAT_NOT_ALLOWED'); assert.deepEqual([rows('chat_images')[0].dropped, files.size], [true, 1]);
  });
});

describe('opening: one same answer for every reason, neither counted nor read', () => {
  beforeEach(async () => { await send(1, 2); });
  const m = () => rows('chat_messages')[0];
  const row = () => rows('chat_images')[0];
  const cases: [string, () => void | Promise<unknown>, (number | undefined)?][] = [
    ['not in the conversation', () => {}, 5], ['nobody\'s friend', () => {}, 4],
    ['the message is a text, though a row has its sender and request', () => { m().body = X.sealChat('صورة', 1); }],
    ['the message points to an image that does not exist', () => { m().body = X.sealChat(`\u0001m1;i=${randomUUID()}:600x400\u0001`, 1); }],
    ['the message points to another image of the same sender, to another friend', async () => { await send(1, 5); m().body = rows('chat_messages')[1].body; }],
    ['the message points to another message\'s image, to the same friend', async () => { await send(1, 2); m().body = rows('chat_messages')[1].body; }],
    ['the message is damaged', () => { m().body = 'v1:broken'; }],
    ['the image is another player\'s', () => { row().sender_id = 5; }], ['it is for another friend', () => { row().friend_id = 5; }], ['it is a group\'s', () => { row().friend_id = null; row().group_id = 3; }],
    ['it is a copy for a report', () => { row().kind = 'evidence'; }], ['it is marked for deletion', () => { row().dropped = true; }], ['its upload did not end', () => { row().version_id = null; }], ['its row is gone', () => { tables.chat_images = []; }],
    ['deleted for both', () => { m().body = 'v0:deleted'; }], ['deleted for me', () => { m().hidden_for_recipient = true; }], ['I deleted the conversation', () => { place(2, 1).cleared_seq = 1; }], ['older than 60 days', () => { m().created_at = ago(61 * DAY); }],
    ['its sender blocked me in the chat', () => { place(1, 2).chat_blocked = true; }], ['its sender blocked me from the profile', () => { rows('player_blocks').push({ blocker_id: 1, blocked_id: 2 }); }],
  ];
  for (const [name, change, as = 2] of cases) test(name, async () => { await change(); await closed(as); });
  test('no such message, or conversation', async () => { await closed(2, 9); await closed(2, 1, 'full', 99); });
  test('a malformed request: 400', async () => {
    for (const r of [await open(2, 'x'), await open(2, 1, 'all'), await open(2, 1, 'full', 0), await open(2, 1, '')]) refused(r, 400, 'IMAGE_BAD_REQUEST');
  });
  test('who blocked, or was blocked, still opens their own; who blocked opens the other\'s', async () => {
    place(1, 2).chat_blocked = true;
    assert.equal((await open(1)).status, 200, 'mine, though I blocked');
    place(1, 2).chat_blocked = false; place(2, 1).chat_blocked = true;
    assert.equal((await open(1)).status, 200, 'mine, though blocked: nothing tells me'); assert.equal((await open(2)).status, 200);
  });
  test('blocked in the chat: the sender is answered as always, the other never gets it, also after the block ended', async () => {
    place(2, 1).chat_blocked = true;
    const before = [pushes.length, signals];
    const r = await send(1, 2);
    assert.equal(r.status, 200); assert.deepEqual([pushes.length, signals], before); assert.equal((await open(1, 2)).status, 200);
    place(2, 1).chat_blocked = false; await closed(2, 2);
  });
  test('after the friendship ended, what was received is still opened, as the texts are read', async () => { tables.friendships = []; assert.equal((await open(2)).status, 200); });
  test('the limits of opening: "tomorrow", and B2 is not asked', async () => {
    for (const full of ['day_full', 'app_full']) { instead.chat_image_count_read = full; b2 = []; const r = await open(2); refused(r, 429, 'IMAGE_READS_FULL'); assert.ok(r.body.error.includes('غداً')); assert.deepEqual(b2, []); }
  });
  test('the file is gone from B2: not there. B2 is down, or the file was changed: "not available now"', async () => {
    const [key, bytes] = [...files][0];
    files.clear(); notThere(await open(2));
    files.set(key, Buffer.from(bytes).fill(1, 40, 60)); refused(await open(2, 1, 'thumb'), 503, 'IMAGES_UNAVAILABLE');
    b2Down = 'GET'; refused(await open(2), 503, 'IMAGES_UNAVAILABLE');
  });
  test('a file put in the place of another does not open', async () => {
    await send(1, 2);
    const [a, b] = [...files.keys()]; files.set(a, files.get(b)!);
    refused(await open(2, 1), 503, 'IMAGES_UNAVAILABLE');
  });
});

describe('what the app asks to draw its screens (stage 5)', () => {
  const list = async (as: number) => (await ask(as, 'chat-list')).body;
  test('the list says that the images are shown, only while both switches and B2 are there', async () => {
    assert.equal((await list(1)).images, true);
    for (const turn of [() => switches(true, false), () => { tables.system_settings.pop(); }, () => { delete process.env.B2_KEY_ID; }]) {
      switches(true, true); turn(); const body = await list(1); assert.ok(!('images' in body) && !('imagesOffIds' in body));
    }
  });
  test('"no images from this friend": mine alone, one way, told to the friend only in the open conversation', async () => {
    const set = (off: any, friendId: any = 1) => ask(2, 'chat-image-off', { friendId, off });
    assert.deepEqual((await set(true)).body, { success: true, off: true });
    assert.deepEqual((await list(2)).imagesOffIds, [1]); assert.equal((await list(1)).imagesOffIds, undefined);
    const page = async (as: number) => (await ask(as, 'chat-messages', { conversationId: 1 })).body.imagesOff;
    assert.deepEqual([await page(1), await page(2)], [true, undefined]);
    refused(await send(1, 2), 403, 'IMAGES_OFF'); assert.equal((await send(2, 1)).status, 200);
    await set(false); assert.equal(await page(1), undefined); assert.equal((await send(1, 2)).status, 200);
    assert.equal((await set(true, 4)).status, 404); for (const bad of [await set('yes'), await set(true, 2), await set(true, 'x')]) refused(bad, 400, 'IMAGE_BAD_REQUEST');
    switches(true, false); refused(await set(true), 403, 'CHAT_IMAGES_HIDDEN');
  });
});

describe('around it', () => {
  test('an image is not forwarded', async () => {
    await send(1, 2);
    const r = await ask(1, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 5, clientId: randomUUID() }] });
    refused(r, 403, 'IMAGE_NOT_FORWARDED'); assert.equal(rows('chat_messages').length, 1);
    assert.match(readFileSync(new URL('../api/_lib/groupMessageActions.ts', import.meta.url), 'utf8'), /if \(content\.image\) return res\.status\(403\)\.json\(IMAGE_NOT_FORWARDED\)/);
  });
  test('the mark: there and back; anything near it is not taken for one', async () => {
    const { packContent, readContent } = await import('../api/_lib/chatContent.ts');
    const id = randomUUID();
    const content = { text: 'صورة', image: { id, width: 1280, height: 7 } };
    assert.deepEqual(readContent(packContent(content)), content);
    for (const bad of [`i=${id}`, `i=${id}:0x5`, `i=${id}:5x`, `i=${id}:99999x5`, `i=${id.slice(1)}:5x5`, `i=../${id}:5x5`, `f;i=${id}:5x5`]) assert.equal(readContent(`\u0001m1;${bad}\u0001`), null, bad);
    assert.equal(readContent(`\u0001m1;i=${id}:5x5\u0001x`), null);
  });
  test('no new top-level function: 11 of 12', () => {
    assert.equal((readdirSync(new URL('../api/', import.meta.url), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.startsWith('_')).length, 11);
  });
});
