/**
 * The images of the chat, stages 4 and 6 (docs/chat-images-design.md): sending, opening and reporting, between friends. One test for every refusal.
 * Offline: a small database and a small bucket in memory. chat_image_begin and chat_send are short copies in JavaScript, so
 * these tests check the routes; scripts/chat-images-send-trial.ts tries the same routes on matin-test and the trial bucket.
 * Run: node --experimental-test-module-mocks --import tsx --test tests/chat-images-phase4.test.ts
 */
import { after, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { mp4, webm } from './helpers/voice-files.ts';
import { cleanVoice } from '../api/_lib/chatVoiceFile.ts';

type Row = Record<string, any>;
process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); // made up
const B2_ENV = { B2_S3_ENDPOINT: 's3.made-up-001.backblazeb2.com', B2_BUCKET: 'made-up-test', B2_KEY_ID: 'made-up-id', B2_APPLICATION_KEY: 'made-up-secret' };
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
/** Tables of a SQL file that has not run. */
let missing = new Set<string>();
/** Columns of one: 'table.column'. A filter on one of them, or naming it, is refused as Postgres does. */
let noColumns = new Set<string>();

function query(table: string): any {
  const tests: ((r: Row) => boolean)[] = []; const named = new Set<string>();
  let [op, payload, max, sort]: [string, any, number, string | null] = ['select', null, Infinity, null];
  const on = (f: (r: Row) => boolean) => { tests.push(f); return q; };
  const run = () => {
    // Until a test has it (SQL 55): the age of nobody is asked
    if (table === 'chat_age_confirmations' && !tables[table]) return { data: null, error: { code: 'PGRST205' } };
    if (missing.has(table)) return { data: null, error: { code: 'PGRST205' } };
    if ([...named, ...Object.keys([payload].flat()[0] ?? {})].some((c) => noColumns.has(`${table}.${c}`))) return { data: null, error: { code: '42703' } };
    if (op === 'insert' && table === 'player_reports' && rows(table).some((r) => r.reporter_id === payload.reporter_id && r.chat_conversation_id === payload.chat_conversation_id && r.chat_seq === payload.chat_seq)) return { data: null, error: { code: '23505' } };
    if (failOnce === `${op} ${table}`) { failOnce = null; return { data: null, error: { code: '08006' } }; }
    if (op === 'insert') { const added = [payload].flat().map((p: Row) => ({ id: rows(table).length + 1, revoked_at: null, ...(table === 'player_reports' ? { status: 'new', created_at: ago(0) } : {}), ...p })); rows(table).push(...added); return { data: structuredClone(added), error: null }; }
    let found = rows(table).filter((r) => tests.every((t) => t(r)));
    if (op === 'update') found.forEach((r) => Object.assign(r, payload));
    if (op === 'delete') tables[table] = rows(table).filter((r) => !found.includes(r));
    if (sort) found = [...found].sort((a, b) => b[sort!] - a[sort!]);
    return { data: structuredClone(found.slice(0, max)), error: null };
  };
  const one = async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; };
  const q: any = {
    select: (list = '*') => { for (const c of String(list).split(',')) named.add(c.trim()); return q; }, insert: (p: any) => { op = 'insert'; payload = p; return q; }, update: (p: any) => { op = 'update'; payload = p; return q; }, delete: () => { op = 'delete'; return q; }, upsert: (p: any) => q.insert(p),
    eq: (c: string, v: any) => on((r) => String(r[c]) === String(v)), neq: (c: string, v: any) => on((r) => String(r[c]) !== String(v)), is: (c: string, v: any) => on((r) => (r[c] ?? null) === v),
    not: (c: string, _o: string, v: any) => on((r) => (r[c] ?? null) !== v), in: (c: string, v: any[]) => on((r) => v.map(String).includes(String(r[c]))),
    ilike: (c: string, v: string) => on((r) => String(r[c]).toLowerCase() === v.replace(/\\(.)/g, '$1').toLowerCase()), gt: (c: string, v: any) => on((r) => r[c] > v), gte: (c: string, v: any) => on((r) => r[c] >= v), lt: (c: string, v: any) => on((r) => r[c] < v), lte: (c: string, v: any) => on((r) => r[c] <= v), or: () => q,
    order: (c: string) => { sort = c; named.add(c); return q; }, limit: (n: number) => { max = n; return q; }, maybeSingle: one, single: one, then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
  };
  for (const f of ['eq', 'neq', 'is', 'not', 'in', 'gt', 'gte', 'lt', 'lte']) { const filter = q[f]; q[f] = (c: string, ...more: any[]) => { named.add(c); return filter(c, ...more); }; }
  return q;
}
const friendsOf = (a: number, b: number) => rows('friendships').some((f) => f.status === 'ACCEPTED' && [f.user_id, f.friend_id].sort().join() === [String(a), String(b)].sort().join());
const pairOf = (a: number, b: number) => rows('chat_conversations').find((c) => c.player_low === Math.min(a, b) && c.player_high === Math.max(a, b));
const place = (a: number, b: number): Row => rows('chat_members').find((m) => m.conversation_id === pairOf(a, b)?.id && m.player_id === a) ?? {};
const profileBlock = (a: number, b: number) => rows('player_blocks').some((x) => x.blocker_id === a && x.blocked_id === b);

/** Open, about a child, by somebody who is still there, and newer than the last lift. */
const childReports = (player: number) => rows('player_reports').filter((r) => r.reported_id === player && r.reason === 'child_danger' && r.status === 'new' && r.reporter_id != null
  && !(Date.parse(r.created_at) <= Date.parse(rows('chat_auto_stops').find((s) => s.player_id === player)?.lifted_at)));
const keptStop = (row?: Row) => rows('player_reports').some((r) => row?.reports.includes(r.id) && r.status === 'reviewed');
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
  // SQL 57: the same body, for the other kind
  chat_voice_begin({ p_limits, ...a }) {
    assert.deepEqual(Object.keys(p_limits).sort(), ['accountHours', 'appPerDay', 'groupPerDay', 'perDay', 'perHour', 'perMinute']);
    if (place(a.p_friend, a.p_sender).voice_off) return { status: 'voice_off' };
    const old = rows('chat_images').find((i) => i.sender_id === a.p_sender && i.client_id === a.p_client_id);
    if (old && old.media !== 'voice') return { status: 'invalid' };
    const off = place(a.p_friend, a.p_sender).images_off; if (off) place(a.p_friend, a.p_sender).images_off = false;
    const begun = functions.chat_image_begin({ ...a, p_limits: I.IMAGE_LIMITS });
    if (off) place(a.p_friend, a.p_sender).images_off = true;
    if (begun.id) rows('chat_images').find((i) => i.id === begun.id)!.media = 'voice';
    return begun;
  },
  chat_voice_count_read({ p_bytes, p_limits }) { assert.ok(p_bytes > 0); assert.deepEqual(Object.keys(p_limits).sort(), ['appReadBytesPerDay', 'appReadsPerDay', 'readsPerDay', 'sharedReadBytesPerDay', 'sharedReadsPerDay']); return 'ok'; },
  chat_set_voice({ p_player: me, p_other: to, p_off: off }) { if (!pairOf(me, to)) return 'not_allowed'; place(me, to).voice_off = off; return 'ok'; },
  chat_image_count_read: () => 'ok',
  // SQL 55
  chat_age_confirm({ p_player: id }) {
    if (!rows('players').some((p) => p.id === id)) return 'not_found';
    const row = rows('chat_age_confirmations').find((r) => r.player_id === id);
    if (row) return !row.withdrawn_at ? 'ok' : row.withdrawn_by == null ? 'denied' : 'withdrawn';
    rows('chat_age_confirmations').push({ player_id: id, confirmed_at: ago(0), withdrawn_at: null });
    return 'ok';
  },
  chat_age_deny({ p_player: id }) {
    const row = rows('chat_age_confirmations').find((r) => r.player_id === id);
    if (row) return !row.withdrawn_at ? 'confirmed' : row.withdrawn_by == null ? 'denied' : 'withdrawn';
    rows('chat_age_confirmations').push({ player_id: id, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: null });
    return 'denied';
  },
  chat_age_withdraw({ p_player: id, p_admin, p_withdrawn: on }) {
    if (!rows('players').some((p) => p.id === id)) return 'not_found';
    const row = rows('chat_age_confirmations').find((r) => r.player_id === id);
    if (on ? row?.withdrawn_by != null : !row?.withdrawn_at) return 'same';
    tables.chat_age_confirmations = rows('chat_age_confirmations').filter((r) => r !== row);
    if (on) rows('chat_age_confirmations').push({ player_id: id, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: p_admin });
    return 'changed';
  },
  chat_image_keep({ p_image, p_report_kind, p_report }) {
    assert.equal(p_report_kind, 'chat');
    const live = rows('chat_images').find((i) => i.id === p_image && i.kind === 'live');
    let copy = rows('chat_images').find((i) => i.kind === 'evidence' && i.report_id === p_report);
    if (copy?.version_id) return { status: 'done', id: copy.id };
    if (!live || live.dropped || !live.version_id) return { status: 'gone' };
    if (!copy) rows('chat_images').push(copy = { id: randomUUID(), kind: 'evidence', media: live.media, sender_id: live.sender_id, source_id: live.id, report_kind: 'chat', report_id: p_report, version_id: null, dropped: false, thumb_bytes: live.thumb_bytes, full_bytes: live.full_bytes });
    return { status: 'ok', id: copy.id, version: live.version_id };
  },
  chat_image_kept({ p_evidence, p_version }) { const copy = rows('chat_images').find((i) => i.id === p_evidence); if (!copy) return false; copy.version_id = p_version; return true; },
  chat_list: () => [],
  // SQL 58
  chat_auto_stop({ p_player, p_needed }) {
    const row = rows('chat_auto_stops').find((r) => r.player_id === p_player); const open = childReports(p_player);
    const by = (list: Row[]) => new Set(list.map((r) => r.reporter_id)).size;
    if (keptStop(row) || (by(open) >= p_needed && by(open.filter((r) => row?.reports.includes(r.id))) >= p_needed)) { row!.reports = [...new Set([...row!.reports, ...open.map((r) => r.id)])]; return false; }
    if (by(open) < p_needed) { if (row) row.reports = []; return false; }
    if (row) row.reports = open.map((r) => r.id); else rows('chat_auto_stops').push({ player_id: p_player, reports: open.map((r) => r.id), lifted_at: null });
    return true;
  },
  chat_auto_stop_lift({ p_player, p_admin, p_needed }) {
    const row = rows('chat_auto_stops').find((r) => r.player_id === p_player);
    if (new Set(childReports(p_player).map((r) => r.reporter_id)).size < p_needed && !keptStop(row)) return false;
    const lifted = { reports: [], lifted_at: ago(0), lifted_by: p_admin };
    if (row) Object.assign(row, lifted); else rows('chat_auto_stops').push({ player_id: p_player, ...lifted });
    return true;
  },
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
let admin: any;
let signAdmin: (payload: object) => string;
let I: typeof import('../api/_lib/chatImages.ts');
let forgetAge: typeof import('../api/_lib/chatAge.ts').forgetAge;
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
  forgetAge = (await import('../api/_lib/chatAge.ts')).forgetAge;
  X = await import('../api/_lib/chatCrypto.ts');
  S = await import('../api/_lib/playerSession.ts');
  (await import('../api/_lib/playerTokenMode.ts')).__setPlayerTokenModeForTests('off');
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
  signAdmin = (await import('../api/_lib/jwt.ts')).signAdminToken;
  [picture, small] = await Promise.all([draw(600, 400), draw(240, 160)]);
  [image, thumb] = [picture.toString('base64'), small.toString('base64')];
  globalThis.fetch = (async (address: string, init: any) => {
    const url = new URL(address);
    assert.equal(url.host, B2_ENV.B2_S3_ENDPOINT);
    const name = decodeURIComponent(url.pathname).replace('/made-up-test/', '');
    b2.push({ method: init.method, name });
    if (b2Down === init.method) return new Response('', { status: 503 });
    const from = init.headers['x-amz-copy-source'];
    if (from) {
      const [, source, version] = /^\/made-up-test\/(.+)\?versionId=(.+)$/.exec(from)!;
      if (!files.has(`${source}@${version}`)) return new Response('', { status: 404 });
      files.set(`${name}@v${b2.length}`, files.get(`${source}@${version}`)!);
      return new Response('<CopyObjectResult/>', { headers: { 'x-amz-version-id': `v${b2.length}` } });
    }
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
  tables = {}; instead = {}; calls = []; onUpload = undefined; failOnce = null; missing = new Set(); noColumns = new Set(); signals = 0; pushes = [];
  files = new Map(); b2 = []; b2Down = null;
  Object.assign(process.env, B2_ENV);
  S.__clearSessionCacheForTests();
  forgetAge();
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

const ask = (as: number | null, action: string, input: Row = {}, method = action === 'chat-image' || action === 'chat-voice' || action === 'chat-messages' || action === 'chat-list' ? 'GET' : 'POST') => call(friends, as ? token[as] : null, action, input, method);
async function call(handler: any, bearer: string | null, action: string, input: Row, method: string) {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200, body: undefined, setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; }, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await handler({
      method, headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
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
    ['a group beside the friend, while the groups are hidden', () => send(1, 2, { groupId: 3 }), 403, 'GROUPS_HIDDEN'],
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
  test('its message does not open: refused, not answered as sent. Deleted meanwhile: answered as sent', async () => {
    const clientId = randomUUID(); await send(1, 2, { clientId }); b2 = [];
    const saved = rows('chat_messages')[0]; const { body } = saved;
    saved.body = 'v1:broken'; refused(await send(1, 2, { clientId }), 400, 'IMAGE_BAD_REQUEST');
    for (const gone of ['v0:deleted', X.sealChat('\u0001m1;x\u0001', 1)]) { saved.body = gone; assert.equal((await send(1, 2, { clientId })).status, 200); }
    saved.body = body; assert.equal((await send(1, 2, { clientId })).status, 200);
    assert.deepEqual([rows('chat_messages').length, files.size, b2], [1, 1, []]);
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

// chatMediaSend.ts holds the steps for every kind of file. A made-up kind, whose message is a word: nothing in them is of the images
describe('the steps of sending, for another kind of file', () => {
  const LIMITS = { perDay: 7 };
  let asked: Row[]; let why: string | null;
  const go = async (input: Row, sizes: Row = { full_bytes: 5 }) => {
    const M = await import('../api/_lib/chatMediaSend.ts');
    const kind = {
      tag: 'other', begin: 'other_begin', limits: LIMITS, label: 'محذوف', refusals: { invalid: [400, 'OTHER_BAD', 'x'], rate_limited: [429, 'OTHER_RATE', 'x'], off: [403, 'OTHER_OFF', 'x'] },
      own: (c: any) => (c?.text === 'ملف' ? c : undefined), friendRefusal: async () => why, groupRefusal: async () => 'off',
    } as import('../api/_lib/chatMediaSend.ts').MediaKind;
    const res: any = { status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
    const target = M.readDestination(kind, 1, input);
    if (!target) return null;
    await M.sendMedia(kind, 1, target, { seal: (id, senderId) => ({ file: Buffer.from(`${id}:${senderId}`), sizes: sizes as any }), content: () => ({ text: 'ملف' }) }, res);
    return { status: res.statusCode, body: res.body };
  };
  beforeEach(() => {
    asked = []; why = null;
    functions.other_begin = (a) => { asked.push(a); return functions.chat_image_begin({ ...a, p_limits: I.IMAGE_LIMITS }); };
  });
  after(() => { delete functions.other_begin; });
  test('its own function and limits, its own bytes and sizes, and its own message', async () => {
    const clientId = randomUUID();
    assert.equal((await go({ friendId: 2, clientId }))!.status, 200);
    assert.deepEqual(asked, [{ p_sender: 1, p_friend: 2, p_group: null, p_client_id: clientId, p_limits: LIMITS }]); assert.ok(!calls.includes('chat_image_begin'));
    const [row] = rows('chat_images'); assert.equal(row.full_bytes, 5); assert.equal('thumb_bytes' in row, false);
    assert.equal([...files.values()][0].toString(), `${row.id}:1`); assert.equal(X.openChat(rows('chat_messages')[0].body, 1), 'ملف');
    assert.equal((await go({ friendId: 2, clientId }))!.status, 200, 'the same request again');
    assert.deepEqual([rows('chat_messages').length, files.size], [1, 1]);
  });
  test('its own refusals, before the upload and after it. The number of a message of another kind: refused', async () => {
    instead.other_begin = { status: 'rate_limited' };
    assert.deepEqual(await go({ friendId: 2, clientId: randomUUID() }), { status: 429, body: { code: 'OTHER_RATE', error: 'x' } }); assert.deepEqual(b2, []);
    instead = {}; why = 'off';
    assert.equal((await go({ friendId: 2, clientId: randomUUID() }))!.body.code, 'OTHER_OFF'); nothingLeft();
    const clientId = randomUUID(); await send(1, 2, { clientId });
    assert.equal((await go({ friendId: 2, clientId }))!.body.code, 'OTHER_BAD');
  });
  test('a friend or a group, never both', async () => { assert.equal(await go({ friendId: 2, groupId: 3, clientId: randomUUID() }), null); });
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

describe('the report of an image (stage 6)', () => {
  const report = (as: number, more: Row = {}) => ask(as, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image', ...more });
  const copies = () => rows('chat_images').filter((i) => i.kind === 'evidence');
  const reportRow = () => rows('player_reports')[0];
  /** 1 the founder, 2 a co-founder, 3 a plain admin, 4 a co-founder without the reports, 5 one who only reads them. */
  const asAdmin = (id: number, input: Row, method = 'GET') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const see = (id: number, reportId = reportRow().id) => asAdmin(id, { view: 'image', reportId });
  const stop = (id: number, input: Row = {}) => asAdmin(id, { op: 'images-stop', playerId: 1, stopped: true, ...input }, 'POST');
  const logged = () => rows('admin_activity_logs').map((l) => l.action);
  /** An open report about a child, by this player. */
  const child = (reporter_id: number | null, status = 'new', reported_id = 1) => rows('player_reports').push({ id: randomUUID(), reporter_id, reported_id, reason: 'child_danger', status, created_at: ago(0), chat_seq: 90 + rows('player_reports').length });
  beforeEach(() => {
    const one = (id: number, role: string, permissions: any = null) => rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, permissions, canManageUsers: false, revoked_at: null, token_version: 0 });
    one(1, 'FOUNDER'); one(2, 'CO_FOUNDER'); one(3, 'ADMIN'); one(4, 'CO_FOUNDER', { reports: [] }); one(5, 'CO_FOUNDER', { reports: ['view'] });
  });

  test('saved with both new reasons, and the file is copied to evidence/ inside B2, still encrypted', async () => {
    for (const reason of ['indecent_image', 'child_danger', 'other']) {
      tables.chat_images = []; tables.player_reports = []; tables.chat_messages = []; pairOf(1, 2)!.last_seq = 0;
      await send(1, 2); b2 = [];
      const r = await report(2, { reason });
      assert.deepEqual([r.status, r.body.success, r.log], [200, true, '']);
      const [copy] = copies(); const live = rows('chat_images')[0];
      assert.deepEqual([copy.source_id, copy.report_id, copy.sender_id, reportRow().reason, reportRow().reported_id], [live.id, reportRow().id, 1, reason, 1]);
      assert.deepEqual(b2, [{ method: 'PUT', name: `evidence/${copy.id}` }]); assert.ok(files.has(`evidence/${copy.id}@${copy.version_id}`));
      assert.ok(!JSON.stringify([r.body, reportRow()]).includes(live.id), 'its number is told to nobody, and is encrypted in the report');
    }
  });
  test('refused: a new reason about words, about a player, in a group; a reason that is none; my own; twice; not in the conversation', async () => {
    await send(1, 2); await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' });
    const words = await report(2, { seq: 2, reason: 'child_danger' }); assert.equal(words.status, 400); assert.match(words.body.error, /ليست صورة/);
    assert.equal((await ask(2, 'report-player', { playerId: 1, reason: 'child_danger' })).status, 400);
    const { isReportReason } = await import('../api/_lib/playerSafety.ts'); assert.equal(isReportReason('child_danger'), false, 'groupReports.ts asks this one');
    assert.equal((await report(2, { reason: 'nonsense' })).status, 400); assert.equal((await report(1)).status, 400); assert.equal((await report(5)).status, 404);
    assert.equal(rows('player_reports').length, 0); assert.equal((await report(2)).status, 200); assert.equal((await report(2)).status, 409);
    assert.deepEqual([rows('player_reports').length, copies().length], [1, 1]);
  });
  test('deleted for both: within 72 hours the image still goes with the report; later neither', async () => {
    await send(1, 2); await ask(1, 'chat-delete-for-all', { conversationId: 1, seq: 1 }); await closed(2);
    assert.equal((await report(2)).status, 200); assert.ok(copies()[0].version_id);
    assert.equal((await see(1)).status, 200);
    tables.player_reports = []; tables.chat_deleted_texts = []; assert.equal((await report(2)).status, 410); assert.equal(rows('player_reports').length, 0);
  });
  test('the row is not the image of this message: the report is saved, and nothing is copied', async () => {
    for (const change of [{ sender_id: 5 }, { friend_id: 5 }, { client_id: 'x' }, { dropped: true }]) {
      tables.chat_images = []; tables.player_reports = []; tables.chat_messages = []; pairOf(1, 2)!.last_seq = 0;
      await send(1, 2); Object.assign(rows('chat_images')[0], change);
      assert.equal((await report(2)).status, 200); assert.equal(copies().length, 0);
    }
  });
  test('B2 does not copy: the report is saved all the same, and the copy is made when an admin opens it', async () => {
    await send(1, 2); b2Down = 'PUT';
    const r = await report(2); assert.equal(r.status, 200); assert.match(r.log, /waits for its copy/); assert.ok(!r.log.includes(rows('chat_images')[0].id));
    assert.equal(copies()[0].version_id, null); assert.equal((await see(1)).status, 503);
    b2Down = null; assert.equal((await see(1)).status, 200); assert.ok(copies()[0].version_id);
  });
  test('a copy that was not recorded does not stay in B2', async () => {
    await send(1, 2); failOnce = 'rpc chat_image_kept'; assert.equal((await report(2)).status, 200); assert.deepEqual([...files.keys()].filter((n) => n.startsWith('evidence/')), []);
  });
  test('the images hidden again: an image can still be reported', async () => { await send(1, 2); switches(true, false); assert.equal((await report(2)).status, 200); assert.ok(copies()[0].version_id); });

  test('the admin sees the copy, not the original, and each opening is logged before it', async () => {
    await send(1, 2); await report(2);
    const live = rows('chat_images')[0]; files.delete(`live/${live.id}@${live.version_id}`); tables.chat_images = copies(); tables.chat_messages = []; b2 = [];
    for (const id of [1, 2, 5]) {
      const r = await see(id); assert.equal(r.status, 200); const { width, format } = await sharp(r.body).metadata(); assert.deepEqual([width, format], [600, 'jpeg']);
      assert.equal(r.headers['content-type'], 'image/jpeg'); assert.match(r.headers['cache-control'], /no-store/); assert.equal(r.headers['x-content-type-options'], 'nosniff');
    }
    assert.ok(b2.every((x) => x.method === 'GET' && x.name.startsWith('evidence/')));
    const lines = rows('admin_activity_logs'); assert.deepEqual(logged(), Array(3).fill('open_report_image')); assert.deepEqual([lines[0].target_type, lines[0].target_id, lines[0].actor_admin_id], ['report', reportRow().id, 1]);
  });
  test('who may not: a plain admin, one without the reports, no token. Nothing is read or logged', async () => {
    await send(1, 2); await report(2); b2 = [];
    for (const id of [3, 4]) assert.equal((await see(id)).status, 403);
    assert.equal((await call(admin, null, 'reports', { view: 'image', reportId: reportRow().id }, 'GET')).status, 401); assert.equal((await call(admin, token[2], 'reports', { view: 'image', reportId: reportRow().id }, 'GET')).status, 401);
    assert.deepEqual([b2, logged()], [[], []]);
  });
  test('what does not open: no such report, one about words, and a copy past its time', async () => {
    await send(1, 2); await report(2);
    for (const id of [randomUUID(), 'x']) assert.equal((await see(1, id)).status, 404);
    rows('player_reports').push({ id: '11111111-1111-4111-8111-111111111111', reported_id: 1, chat_seq: 2, chat_body: X.sealChat('سلام', 1) }, { id: '21111111-1111-4111-8111-111111111111', reported_id: 1 });
    for (const id of ['11111111-1111-4111-8111-111111111111', '21111111-1111-4111-8111-111111111111']) assert.equal((await see(1, id)).status, 400);
    copies()[0].source_id = randomUUID(); assert.equal((await see(1)).status, 410, 'the copy of another image');
    copies()[0].source_id = rows('chat_images')[0].id; copies()[0].dropped = true; assert.equal((await see(1)).status, 410);
    copies()[0].dropped = false; reportRow().chat_body = null; assert.equal((await see(1)).status, 410); assert.deepEqual(logged(), []);
  });
  test('the list says that it is an image, its size and nothing more', async () => {
    await send(1, 2); await report(2);
    const { body } = await asAdmin(1, {}); assert.deepEqual([body.reports[0].message.body, body.reports[0].message.image], ['صورة', { width: 600, height: 400 }]);
    for (const i of rows('chat_images')) assert.ok(!JSON.stringify(body).includes(i.id));
    assert.equal((await asAdmin(3, {})).body.reports?.[0]?.message, undefined);
  });

  test('stopped by an admin: no image goes out, before any upload; texts and older images go on; lifted, it goes', async () => {
    await send(1, 2); b2 = [];
    assert.deepEqual((await stop(2)).body, { success: true, stopped: true, imagesStopped: 'admin' }); assert.equal((await stop(1)).status, 200, 'again: the same');
    const r = await send(1, 2); refused(r, 403, 'IMAGES_STOPPED'); assert.match(r.body.error, /متوقف في حسابك/); assert.deepEqual(b2, []); assert.equal(rows('chat_images').length, 1);
    assert.equal((await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })).status, 200); assert.equal((await open(2)).status, 200); assert.equal((await send(2, 1)).status, 200, 'the other still sends');
    const list = (await asAdmin(1, {})).body; assert.deepEqual(list.stoppedImages, [{ id: 1, name: 'P1', username: 'p1' }]);
    await stop(1, { stopped: false }); assert.equal((await send(1, 2)).status, 200);
    assert.deepEqual(logged(), ['stop_player_images', 'resume_player_images']); assert.deepEqual([rows('admin_activity_logs')[0].target_type, rows('admin_activity_logs')[0].target_name], ['player', 'P1']);
  });
  test('stopped while the file was going up: no message, and the file is gone', async () => {
    onUpload = () => { rows('chat_image_stops').push({ player_id: 1 }); }; refused(await send(1, 2), 403, 'IMAGES_STOPPED'); nothingLeft();
  });
  test('stopped after an image was sent, and only the answer was lost: the same request gets its message', async () => {
    const clientId = randomUUID(); await send(1, 2, { clientId }); await stop(1); const r = await send(1, 2, { clientId }); assert.deepEqual([r.status, r.body.message.seq], [200, 1]);
  });
  test('who may stop: only who handles the reports', async () => {
    for (const id of [3, 4, 5]) assert.equal((await stop(id)).status, 403); assert.equal(rows('chat_image_stops').length, 0);
    for (const bad of [{ playerId: 'x' }, { stopped: 'yes' }, { playerId: undefined }]) assert.equal((await stop(1, bad)).status, 400); assert.equal((await stop(1, { playerId: 77 })).status, 404);
  });
  test('two players with an open report about a child: stopped by itself until the review. One, the same twice, a closed one, or a deleted reporter: not', async () => {
    const goes = async () => { tables.chat_images = []; return (await send(1, 2)).status; };
    child(2); assert.equal(await goes(), 200); child(2); assert.equal(await goes(), 200); child(5, 'reviewed'); assert.equal(await goes(), 200); child(null); assert.equal(await goes(), 200); child(5, 'new', 2); assert.equal(await goes(), 200);
    child(5); refused(await send(1, 2), 403, 'IMAGES_STOPPED');
    const { reports, stoppedImages } = (await asAdmin(1, {})).body; assert.equal(reports.find((r: any) => r.reported.id === 1).reported.imagesStopped, 'auto'); assert.equal(stoppedImages, undefined);
    rows('player_reports').at(-1)!.status = 'reviewed'; assert.equal(await goes(), 200);
  });
  test('before SQL 53: images are sent, and stopping says which file is needed. Any other failure of the check stops the sending', async () => {
    missing.add('chat_image_stops'); assert.equal((await send(1, 2)).status, 200); const r = await stop(1); assert.equal(r.status, 503); assert.match(r.body.message, /53-chat-images-safety/); assert.equal((await asAdmin(1, {})).status, 200);
    missing.clear(); failOnce = 'select chat_image_stops'; refused(await send(1, 2), 503, 'IMAGES_UNAVAILABLE');
  });
});

describe('an admin deletes the image of a report', () => {
  const report = (as: number, more: Row = {}) => ask(as, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image', ...more });
  const copies = () => rows('chat_images').filter((i) => i.kind === 'evidence');
  const live = () => rows('chat_images').filter((i) => i.kind === 'live');
  const asAdmin = (id: number, input: Row, method = 'POST') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const remove = (id: number, reportId = rows('player_reports')[0].id) => asAdmin(id, { op: 'image-delete', reportId });
  const logged = () => rows('admin_activity_logs').map((l) => l.action);
  const inBucket = (prefix: string) => [...files.keys()].filter((n) => n.startsWith(prefix)).length;
  const shown = async (as: number, seq = 1) => (await ask(as, 'chat-messages', { conversationId: 1, friendId: as === 1 ? 2 : 1 })).body.messages.find((m: any) => m.seq === seq);
  /** Everything as it was before the request. */
  const untouched = async () => { assert.deepEqual([live().length, live()[0].dropped, inBucket('live/')], [1, false, 1]); assert.equal((await open(2)).status, 200); assert.ok((await shown(2)).image); };
  beforeEach(async () => {
    const one = (id: number, role: string, permissions: any = null) => rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, permissions, canManageUsers: false, revoked_at: null, token_version: 0 });
    one(1, 'FOUNDER'); one(2, 'CO_FOUNDER'); one(3, 'ADMIN'); one(4, 'CO_FOUNDER', { reports: [] }); one(5, 'CO_FOUNDER', { reports: ['view'] });
    await send(1, 2); await report(2); signals = 0;
  });

  test('hidden by the founder: for every other admin the report and its image do not exist, and nothing is deleted', async () => {
    const id = rows('player_reports')[0].id;
    const hide = (as: number, hidden: any = true, reportId: any = id) => asAdmin(as, { op: 'report-hide', reportId, hidden });
    const list = async (as: number) => (await asAdmin(as, {}, 'GET')).body;
    const image = async (as: number, reportId = id) => (await asAdmin(as, { view: 'image', reportId }, 'GET')).status;
    for (const as of [2, 3, 4, 5]) assert.equal((await hide(as)).status, 403, String(as));
    assert.deepEqual([(await list(2)).reports.length, await image(2)], [1, 200], 'nothing happened');
    assert.equal((await hide(1, 'yes')).status, 400); assert.equal((await hide(1, true, 'x')).status, 400); assert.equal((await hide(1, true, randomUUID())).status, 404);

    assert.deepEqual((await hide(1)).body, { success: true, hidden: true });
    for (const as of [2, 3, 5]) assert.deepEqual((await list(as)).reports, [], String(as));
    // By its number too, in any case or with spaces: read, answered, its image opened or deleted
    for (const name of [id, id.toUpperCase(), ` ${id} `]) {
      assert.equal(await image(2, name), 404);
      for (const body of [{ status: 'reviewed' }, { op: 'image-delete' }]) assert.equal((await asAdmin(2, { reportId: name, ...body })).status, 404);
    }
    assert.equal((await hide(2, false)).status, 403, 'nobody else shows it again');
    const [mine] = (await list(1)).reports; assert.deepEqual([mine.id, mine.hidden, await image(1)], [id, true, 200]);
    await untouched(); assert.deepEqual([copies().length, inBucket('evidence/')], [1, 1]);

    // Not read: not shown either
    failOnce = 'select system_settings'; assert.equal((await asAdmin(2, {}, 'GET')).status, 503);
    assert.equal((await hide(1, false)).status, 200); assert.deepEqual([(await list(2)).reports[0].id, (await list(2)).reports[0].hidden, await image(2)], [id, undefined, 200]);
    assert.ok(['hide_report', 'show_report'].every((x) => logged().includes(x)));
  });
  test('two reports hidden at the same moment: both stay hidden', async () => {
    const other = { ...rows('player_reports')[0], id: randomUUID() }; rows('player_reports').push(other);
    const ids = rows('player_reports').map((r) => r.id);
    assert.equal((await asAdmin(1, { op: 'report-hide', reportId: ids[0], hidden: true })).status, 200); await asAdmin(1, { op: 'report-hide', reportId: ids[0], hidden: false });
    const done = await Promise.all(ids.map((reportId) => asAdmin(1, { op: 'report-hide', reportId, hidden: true })));
    assert.deepEqual(done.map((d) => d.status), [200, 200]); assert.deepEqual((await asAdmin(2, {}, 'GET')).body.reports, []);
  });
  test('gone at once for both sides, with calm words in its place; the copy stays and still opens; one line in the log', async () => {
    const r = await remove(2); assert.deepEqual([r.status, r.body], [200, { success: true, removed: true }]);
    assert.deepEqual([live().length, inBucket('live/'), copies().length, inBucket('evidence/')], [0, 0, 1, 1]);
    for (const as of [1, 2]) { const m = await shown(as); assert.deepEqual([m.body, m.imageRemoved, m.image, m.deleted], ['تم حذف الصورة', true, undefined, undefined]); await closed(as); }
    assert.ok(signals > 0, 'both sides are told to read again');
    const seen = await asAdmin(1, { view: 'image', reportId: rows('player_reports')[0].id }, 'GET'); assert.equal(seen.status, 200); assert.equal((await sharp(seen.body).metadata()).width, 600);
    const [line] = rows('admin_activity_logs').filter((l) => l.action === 'delete_report_image');
    assert.deepEqual([line.target_type, line.target_id, line.actor_admin_id], ['report', rows('player_reports')[0].id, 2]);
    const image = (await asAdmin(1, {}, 'GET')).body.reports[0].message.image; assert.deepEqual(image, { width: 600, height: 400, removed: true });
  });
  test('the words cannot be forwarded as an image could not, and a reply to it says the same', async () => {
    await ask(2, 'chat-send', { friendId: 1, clientId: randomUUID(), body: 'رد', replyTo: 1 }); await remove(1);
    refused(await ask(1, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 5, clientId: randomUUID() }] }), 403, 'IMAGE_NOT_FORWARDED');
    assert.ok(!JSON.stringify((await ask(1, 'chat-messages', { conversationId: 1, friendId: 2 })).body).includes('\\u0001'));
  });
  test('again: the same answer, and nothing is done or logged twice', async () => {
    await remove(1); b2 = []; const r = await remove(1); assert.deepEqual([r.status, r.body.removed], [200, true]);
    assert.deepEqual([b2, logged().filter((a) => a === 'delete_report_image').length], [[], 1]);
  });
  test('who may not: a plain admin, one without the reports, one who only reads them, a player, nobody', async () => {
    for (const id of [3, 4, 5]) assert.equal((await remove(id)).status, 403);
    const input = { op: 'image-delete', reportId: rows('player_reports')[0].id };
    for (const bearer of [null, token[2]]) assert.equal((await call(admin, bearer, 'reports', input, 'POST')).status, 401);
    assert.deepEqual(logged(), []); await untouched();
  });
  test('what is not there: no such report, one about words, one whose copy is past its time', async () => {
    for (const id of [randomUUID(), 'x', undefined as any]) assert.equal((await asAdmin(1, { op: 'image-delete', reportId: id })).status, 404);
    rows('player_reports').push({ id: '11111111-1111-4111-8111-111111111111', reported_id: 1, chat_seq: 2, chat_body: X.sealChat('سلام', 1) });
    assert.equal((await remove(1, '11111111-1111-4111-8111-111111111111')).status, 400);
    rows('player_reports')[0].chat_body = null; assert.equal((await remove(1)).status, 410); await untouched();
  });
  test('the copy of the report could not be made: nothing is deleted. It works after', async () => {
    tables.chat_images = live(); files = new Map([...files].filter(([n]) => n.startsWith('live/'))); b2Down = 'PUT';
    const r = await remove(1); assert.equal(r.status, 503); assert.match(r.body.message, /نسخة الدليل/); assert.deepEqual(logged(), []); b2Down = null; await untouched();
    assert.equal((await remove(1)).status, 200); assert.deepEqual([live().length, inBucket('evidence/')], [0, 1]);
  });
  test('the copy of another report is made first too', async () => {
    copies()[0].version_id = 'v1'; const other = randomUUID();
    rows('chat_images').push({ id: randomUUID(), kind: 'evidence', sender_id: 1, source_id: live()[0].id, report_kind: 'chat', report_id: other, version_id: null, dropped: false, thumb_bytes: live()[0].thumb_bytes, full_bytes: live()[0].full_bytes });
    b2Down = 'PUT'; assert.equal((await remove(1)).status, 503); b2Down = null; await untouched();
    assert.equal((await remove(1)).status, 200); assert.ok(copies().every((c) => c.version_id)); assert.equal(live().length, 0);
  });
  test('another report holds the image this moment: not now', async () => {
    live()[0].hold_until = new Date(Date.now() + DAY).toISOString(); assert.equal((await remove(1)).status, 503); await untouched();
    live()[0].hold_until = ago(1000); assert.equal((await remove(1)).status, 200); assert.equal(live().length, 0);
  });
  test('B2 does not delete the file: the chat no longer shows it, the admin is told, and it waits for the cleanup; a second press finishes it', async () => {
    b2Down = 'DELETE'; const r = await remove(1); assert.deepEqual([r.status, r.body.fileLeft], [200, true]); assert.match(r.log, /waits for the cleanup/); assert.ok(!r.log.includes(live()[0].id));
    assert.deepEqual([live()[0].dropped, inBucket('live/')], [true, 1]); await closed(2); assert.equal((await shown(2)).imageRemoved, true);
    b2Down = null; const again = await remove(1); assert.deepEqual([again.status, again.body.fileLeft], [200, undefined]); assert.deepEqual([live().length, inBucket('live/')], [0, 0]);
  });
  test('its sender had deleted it for all: the message stays a deleted one, and the file goes', async () => {
    await ask(1, 'chat-delete-for-all', { conversationId: 1, seq: 1 }); const before = structuredClone(rows('chat_messages')[0].body);
    assert.equal((await remove(1)).status, 200); assert.equal(rows('chat_messages')[0].body, before); assert.equal((await shown(2)).deleted, true); assert.equal(inBucket('live/'), 0);
  });
  test('the other images and messages are as they were', async () => {
    await send(1, 2); await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' }); await remove(1);
    assert.equal((await open(2, 2)).status, 200); assert.equal((await shown(2, 3)).body, 'سلام'); assert.equal(live().length, 1);
  });
});

describe('the age (SQL 55)', () => {
  const asAdmin = (id: number, input: Row, method = 'POST') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const withdraw = (id: number, input: Row = {}) => asAdmin(id, { op: 'age-withdraw', playerId: 1, withdrawn: true, ...input });
  const confirm = (as: number | null, input: Row = { confirm: true }) => ask(as, 'chat-age-confirm', input);
  const deny = (as: number | null, input: Row = { deny: true }) => ask(as, 'chat-age-deny', input);
  const say = (from: number, to: number) => ask(from, 'chat-send', { friendId: to, clientId: randomUUID(), body: 'سلام' });
  const logged = () => rows('admin_activity_logs').map((l) => l.action);
  const READS = ['chat-list', 'chat-messages', 'chat-image', 'chat-info', 'card-state', 'chat-search', 'chat-search-all'];
  /** The file has run: nobody has confirmed. */
  const ran = () => { tables.chat_age_confirmations = []; };
  beforeEach(() => {
    const one = (id: number, role: string, permissions: any = null) => rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, permissions, canManageUsers: false, revoked_at: null, token_version: 0 });
    one(1, 'FOUNDER'); one(2, 'CO_FOUNDER'); one(3, 'ADMIN'); one(4, 'CO_FOUNDER', { reports: [] }); one(5, 'CO_FOUNDER', { reports: ['view'] });
  });

  test('not confirmed: every route of the chat, the images and the cards is refused the same way, and does nothing', async () => {
    ran();
    const { CHAT_ACTIONS } = await import('../api/_lib/chat.ts'); const { ROOM_CARD_ACTIONS } = await import('../api/_lib/roomCards.ts');
    const all = [...CHAT_ACTIONS, ...I.CHAT_IMAGE_ACTIONS, ...ROOM_CARD_ACTIONS]; assert.ok(all.length > 15);
    for (const action of all) {
      calls = []; b2 = [];
      let r = await ask(1, action, { friendId: 2, conversationId: 1, seq: 1 }, 'POST'); if (r.status === 405) r = await ask(1, action, { friendId: 2, conversationId: 1, seq: 1 }, 'GET');
      refused(r, 403, 'AGE_REQUIRED'); assert.match(r.body.error, /13/); assert.equal(r.body.tokenRequired, undefined, action); assert.deepEqual([calls, b2, r.log], [[], [], ''], action);
    }
    nothingLeft(); assert.deepEqual(rows('chat_age_confirmations'), [], 'asking keeps nothing');
  });
  test('an old player and a new one alike: asked, confirms once, and everything opens as it was', async () => {
    await say(2, 1); await send(2, 1); ran(); // what an old player had before the file
    rows('players').push({ id: 9, name: 'P9', username: 'p9', uniquePlayerId: 'MT-0009', isBlocked: false }); token[9] = (await S.issuePlayerSession(9)).token;
    for (const id of [1, 9]) {
      refused(await ask(id, 'chat-list'), 403, 'AGE_REQUIRED'); assert.deepEqual((await confirm(id)).body, { success: true });
      assert.equal((await ask(id, 'chat-list')).status, 200); assert.deepEqual((await confirm(id)).body, { success: true }, 'twice: the same');
    }
    assert.equal(rows('chat_age_confirmations').length, 2);
    assert.deepEqual((await ask(1, 'chat-messages', { conversationId: 1, friendId: 2 })).body.messages.map((m: any) => m.body), ['سلام', 'صورة']); assert.equal((await open(1, 2)).status, 200);
    assert.deepEqual(Object.keys(rows('chat_age_confirmations')[0]).sort(), ['confirmed_at', 'id', 'player_id', 'withdrawn_at'].filter((k) => k !== 'id'), 'no birth date');
  });
  test('what does not confirm: no token, another method, another word than true. The chat hidden: hidden', async () => {
    ran(); assert.equal((await confirm(null)).status, 401);
    for (const bad of [{}, { confirm: 'true' }, { confirm: 1 }, { confirm: false }]) assert.equal((await confirm(1, bad)).status, 400);
    assert.equal((await ask(1, 'chat-age-confirm', { confirm: true }, 'GET')).status, 405);
    switches(false, true); refused(await confirm(1), 403, 'CHAT_HIDDEN'); assert.deepEqual(rows('chat_age_confirmations'), []);
    switches(true, true); await confirm(1, { confirm: true, playerId: 2 }); assert.deepEqual(rows('chat_age_confirmations').map((r) => r.player_id), [1], 'for the player of the token alone');
  });
  test('the friends, their requests, blocking and the report of a player ask for nothing', async () => {
    ran(); for (const [action, input] of [['report-player', { playerId: 2, reason: 'other' }], ['block', { playerId: 2 }], ['list', {}], ['friends', {}]] as const) {
      const r = await ask(1, action, input, action === 'list' || action === 'friends' ? 'GET' : 'POST'); assert.ok(!String(r.body?.code).startsWith('AGE'), action);
    }
  });
  test('a friend who has not confirmed: the message is kept for them, without a notification; one who has is told', async () => {
    ran(); await confirm(1); assert.equal((await say(1, 2)).status, 200); await new Promise((r) => setImmediate(r)); assert.equal(pushes.length, 0);
    await confirm(2); assert.equal((await ask(2, 'chat-messages', { conversationId: 1, friendId: 1 })).body.messages.length, 1);
    await say(1, 2); await new Promise((r) => setImmediate(r)); assert.equal(pushes.length, 1);
  });
  test('withdrawn: refused everywhere at once and cannot confirm again; no message or image reaches them; lifted: asked again', async () => {
    ran(); await confirm(1); await confirm(2); await say(1, 2); const before = rows('chat_messages').length;
    assert.deepEqual((await withdraw(2)).body, { success: true, withdrawn: true, changed: true, player: { id: 1, name: 'P1', username: 'p1' } });
    for (const r of [await ask(1, 'chat-list'), await send(1, 2), await open(1), await confirm(1)]) refused(r, 403, 'AGE_WITHDRAWN');
    b2 = []; for (const r of [await say(2, 1), await send(2, 1)]) assert.equal(r.status, 403); assert.deepEqual(b2, [], 'refused before the upload');
    assert.equal(rows('chat_messages').length, before, 'what was sent stays'); assert.equal((await ask(2, 'chat-list')).status, 200, 'the others go on');
    assert.equal((await withdraw(1)).status, 200, 'again: the same');
    assert.equal((await withdraw(1, { withdrawn: false })).body.withdrawn, false); refused(await ask(1, 'chat-list'), 403, 'AGE_REQUIRED'); await confirm(1); assert.equal((await say(2, 1)).status, 200);
    assert.deepEqual(logged(), ['withdraw_chat_age', 'restore_chat_age']); const [line] = rows('admin_activity_logs'); assert.deepEqual([line.target_type, line.target_name, line.actor_admin_id], ['player', 'P1', 2]);
  });
  test('"no": kept, closes every route at once, is not asked again and never becomes a "yes" by itself; nothing reaches them', async () => {
    await send(1, 2); await new Promise((r) => setImmediate(r)); assert.deepEqual(pushes.length, 1, 'to 2, before the answer'); pushes = []; ran(); await confirm(2); assert.deepEqual((await deny(1)).body, { success: true });
    const kept = structuredClone(rows('chat_age_confirmations').find((r) => r.player_id === 1)!); assert.deepEqual([kept.confirmed_at, kept.withdrawn_by, Boolean(kept.withdrawn_at)], [null, null, true]);
    const { CHAT_ACTIONS } = await import('../api/_lib/chat.ts'); const { ROOM_CARD_ACTIONS } = await import('../api/_lib/roomCards.ts');
    for (const action of [...CHAT_ACTIONS, ...I.CHAT_IMAGE_ACTIONS, ...ROOM_CARD_ACTIONS]) {
      const input = { friendId: 2, conversationId: 1, seq: 1 }; let r = await ask(1, action, input, 'POST'); if (r.status === 405) r = await ask(1, action, input, 'GET');
      refused(r, 403, 'AGE_DENIED'); assert.match(r.body.error, /غير متاحة لحسابك/);
    }
    refused(await confirm(1), 403, 'AGE_DENIED'); assert.deepEqual((await deny(1)).body, { success: true }, 'twice: the same');
    assert.deepEqual(rows('chat_age_confirmations').find((r) => r.player_id === 1), kept, 'as it was answered');
    b2 = []; const card = { friendId: 1, clientId: randomUUID(), ayah: { surah: 1, ayah: 1 } };
    const usual = await say(2, 77); // any other reason: not a friend
    for (const r of [await say(2, 1), await ask(2, 'chat-send', card), await send(2, 1)]) { assert.equal(r.status, 403); assert.deepEqual([r.body.code, r.body.error], [usual.body.code, usual.body.error], 'the same words, nothing of the age'); } assert.deepEqual(b2, []); await new Promise((r) => setImmediate(r)); assert.equal(pushes.length, 0);
    assert.ok(!String((await ask(1, 'list', {}, 'GET')).body?.code).startsWith('AGE'), 'the friends go on'); assert.deepEqual(logged(), [], 'not an action of an admin');
  });
  test('"no" does not touch an earlier "yes" or the withdrawal of an admin. What is not a "no" keeps nothing', async () => {
    ran(); assert.equal((await deny(null)).status, 401); for (const bad of [{}, { deny: 'true' }, { deny: false }, { confirm: true }]) assert.equal((await deny(1, bad)).status, 400);
    assert.equal((await ask(1, 'chat-age-deny', { deny: true }, 'GET')).status, 405); assert.deepEqual(rows('chat_age_confirmations'), []);
    await confirm(1); assert.deepEqual((await deny(1)).body, { success: true, confirmed: true }); assert.equal((await ask(1, 'chat-list')).status, 200);
    await withdraw(1); refused(await deny(1), 403, 'AGE_WITHDRAWN'); assert.equal(rows('chat_age_confirmations')[0].withdrawn_by, 1);
    for (const code of ['PGRST202', '08006']) { instead.chat_age_deny = { error: { code } }; refused(await deny(2), 503, 'AGE_UNAVAILABLE'); }
  });
  test('the administration tells a "no" of the player from a withdrawal, and opens either; then the player is asked again', async () => {
    ran(); await deny(1); await withdraw(1, { playerId: 4 });
    for (const reported_id of [1, 4]) rows('player_reports').push({ id: randomUUID(), reporter_id: 2, reported_id, reason: 'other', status: 'new', created_at: ago(0) });
    const { withdrawnAges, reports } = (await asAdmin(1, {}, 'GET')).body;
    assert.deepEqual(withdrawnAges.map((p: any) => [p.id, p.ageWithdrawn]), [[4, 'admin'], [1, 'player']]); assert.deepEqual(reports.map((r: any) => [r.reported.id, r.reported.ageWithdrawn]).sort(), [[1, 'player'], [4, 'admin']]);
    for (const id of [3, 4, 5]) assert.equal((await withdraw(id, { withdrawn: false })).status, 403); refused(await confirm(1), 403, 'AGE_DENIED');
    for (const id of [1, 4]) { assert.equal((await withdraw(2, { playerId: id, withdrawn: false })).body.changed, true); refused(await ask(id, 'chat-list'), 403, 'AGE_REQUIRED'); await confirm(id); assert.equal((await ask(id, 'chat-list')).status, 200); }
    const [, no, taken] = rows('admin_activity_logs').map((l) => l.summary); assert.match(no, /قفل جواب "لا"/); assert.match(taken, /سحب تأكيد العمر/);
    assert.equal((await withdraw(2, { withdrawn: false })).body.changed, false, 'nothing to open'); assert.equal(logged().length, 3);
  });
  test('an admin withdraws after a "no": it is the admin\'s from now on', async () => {
    ran(); await deny(1); assert.equal((await withdraw(1)).body.changed, true); refused(await confirm(1), 403, 'AGE_WITHDRAWN'); refused(await ask(1, 'chat-list'), 403, 'AGE_WITHDRAWN');
  });
  test('withdrawn before any confirmation, by the name of the account; the list says who, and the report too', async () => {
    ran(); assert.equal((await withdraw(1, { playerId: undefined, username: '@p4' })).status, 200); refused(await confirm(4), 403, 'AGE_WITHDRAWN');
    rows('player_reports').push({ id: randomUUID(), reporter_id: 2, reported_id: 4, reason: 'other', status: 'new', created_at: ago(0) });
    const { withdrawnAges, reports } = (await asAdmin(1, {}, 'GET')).body; assert.deepEqual(withdrawnAges, [{ id: 4, name: 'P4', username: 'p4', ageWithdrawn: 'admin' }]); assert.equal(reports[0].reported.ageWithdrawn, 'admin');
    assert.equal((await asAdmin(3, {}, 'GET')).body.withdrawnAges, undefined, 'a plain admin is not told');
  });
  test('who may withdraw: only who handles the reports. And what is not a request', async () => {
    ran(); for (const id of [3, 4, 5]) assert.equal((await withdraw(id)).status, 403);
    for (const bearer of [null, token[2]]) assert.equal((await call(admin, bearer, 'reports', { op: 'age-withdraw', playerId: 1, withdrawn: true }, 'POST')).status, 401);
    for (const bad of [{ withdrawn: 'yes' }, { playerId: undefined }, { username: 'p1' }]) assert.equal((await withdraw(1, bad)).status, 400);
    for (const none of [{ playerId: 77 }, { playerId: 'x' }, { playerId: undefined, username: 'nobody' }, { playerId: undefined, username: '%' }]) assert.equal((await withdraw(1, none)).status, 404);
    assert.deepEqual([rows('chat_age_confirmations'), logged()], [[], []]);
  });
  test('before SQL 55: as before, nobody is asked, and withdrawing names the file. The database down: refused, not let in', async () => {
    assert.equal((await ask(1, 'chat-list')).status, 200); assert.equal((await send(1, 2)).status, 200);
    instead.chat_age_withdraw = { error: { code: 'PGRST202' } }; const r = await withdraw(1); assert.equal(r.status, 503); assert.match(r.body.message, /55-chat-age/); assert.equal((await asAdmin(1, {}, 'GET')).status, 200);
    ran(); failOnce = 'select chat_age_confirmations'; refused(await ask(1, 'chat-list'), 503, 'AGE_UNAVAILABLE');
    failOnce = 'rpc chat_age_confirm'; refused(await confirm(1), 503, 'AGE_UNAVAILABLE');
  });
});

describe('around it', () => {
  test('an image is not forwarded', async () => {
    await send(1, 2);
    const r = await ask(1, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 5, clientId: randomUUID() }] });
    refused(r, 403, 'IMAGE_NOT_FORWARDED'); assert.equal(rows('chat_messages').length, 1);
    assert.match(readFileSync(new URL('../api/_lib/groupMessageActions.ts', import.meta.url), 'utf8'), /if \(content\.image \|\| content\.imageRemoved\) return res\.status\(403\)\.json\(IMAGE_NOT_FORWARDED\)/);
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

// docs/voice-messages-design.md, stage 4
describe('the voice messages, between friends', () => {
  const BARS = '0123456789abcdef'.repeat(2) + '01234567';
  const recording = webm({ seconds: 12.4 });
  const voice = recording.toString('base64');
  const cleaned = (file: Buffer) => { const v = cleanVoice(file); assert.ok(v.ok); return v.bytes; };
  const only = (chat: any, images: any, sound: any) => { switches(chat, images); rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: sound } }); };
  const say = (from: number, to: number, more: Row = {}) => ask(from, 'chat-voice-send', { friendId: to, clientId: randomUUID(), voice, bars: BARS, ...more });
  const hear = (as: number, seq: any = 1, conversationId: any = 1) => ask(as, 'chat-voice', { conversationId, seq });
  const silent = async (as: number, ...a: [seq?: any, conversation?: any]) => {
    calls = []; b2 = []; const r = await hear(as, ...a);
    assert.equal(r.status, 404); assert.deepEqual(r.body, { code: 'VOICE_NOT_FOUND', error: 'الرسالة الصوتية غير موجودة' }); assert.deepEqual([calls, b2], [[], []]);
  };
  // The images are off all through: the voice does not follow them
  beforeEach(() => only(true, false, true));

  test('its own switch and the one of the chat, whatever the images are: else refused quietly, and nothing is touched', async () => {
    await say(1, 2); calls = []; b2 = [];
    for (const turn of [() => only(false, true, true), () => only(true, true, false), () => only(true, true, 'true'), () => switches(true, true)]) {
      turn();
      for (const r of [await say(1, 2), await hear(2), await ask(2, 'chat-voice-off', { friendId: 1, off: true })]) { refused(r, 403, 'CHAT_VOICE_HIDDEN'); assert.equal(r.log, ''); }
      const { body } = await ask(1, 'chat-list'); assert.ok(!('voice' in body) && !('voiceOffIds' in body)); calls = [];
    }
    assert.deepEqual([b2, rows('chat_messages').length], [[], 1]);
    only(true, false, true); const { body } = await ask(1, 'chat-list'); assert.equal(body.voice, true); assert.ok(!('images' in body));
  });
  test('no token, a wrong method, no variables of B2', async () => {
    const r = await ask(null, 'chat-voice-send'); refused(r, 401, 'CHAT_AUTH_REQUIRED'); assert.equal(r.body.tokenRequired, undefined);
    assert.equal((await ask(1, 'chat-voice-send', {}, 'GET')).status, 405); assert.equal((await ask(1, 'chat-voice', {}, 'POST')).status, 405);
    delete process.env.B2_BUCKET; refused(await say(1, 2), 503, 'VOICE_UNAVAILABLE');
  });
  test('sent: encrypted in B2 before the message, its length and kind from the bytes, and both hear it', async () => {
    for (const [file, kind] of [[recording, 'webm'], [mp4({ seconds: 3 }), 'mp4']] as const) {
      onUpload = () => assert.equal(rows('chat_messages').length, kind === 'webm' ? 0 : 1, 'the file is there first');
      const r = await say(1, 2, { voice: file.toString('base64'), ms: 1, kind: 'x' });
      assert.equal(r.status, 200); assert.equal(r.log, '');
      const row = rows('chat_images').at(-1)!; const message = rows('chat_messages').at(-1)!;
      assert.deepEqual([row.media, row.sender_id, row.friend_id, 'thumb_bytes' in row], ['voice', 1, 2, false]);
      const stored = [...files.values()].at(-1)!; assert.equal(stored.length, row.full_bytes); assert.ok(!stored.includes(file.subarray(40, 140)));
      assert.equal(r.body.message.body, 'رسالة صوتية'); assert.deepEqual([r.body.message.voice.kind, r.body.message.voice.bars], [kind, BARS]);
      assert.ok(Math.abs(r.body.message.voice.ms - (kind === 'webm' ? 12_400 : 3000)) < 80);
      for (const as of [1, 2]) {
        const heard = await hear(as, message.seq); assert.equal(heard.status, 200); assert.ok(cleaned(file).equals(heard.body));
        assert.equal(heard.headers['content-type'], `audio/${kind}`); assert.equal(heard.headers['x-content-type-options'], 'nosniff'); assert.match(heard.headers['cache-control'], /no-store/);
      }
      const page = await ask(2, 'chat-messages', { conversationId: 1 }); assert.deepEqual(page.body.messages.at(-1).voice, r.body.message.voice);
      assert.ok(!JSON.stringify([r.body, page.body, pushes]).includes(row.id), 'its number is in no answer');
    }
  });

  const bad: [string, () => Promise<Row>, number, string][] = [
    ['not a friend', () => say(1, 4), 403, 'CHAT_NOT_ALLOWED'],
    ['I blocked them in the chat', () => { place(1, 2).chat_blocked = true; return say(1, 2); }, 403, 'CHAT_BLOCKED_BY_ME'],
    ['the friend does not receive them', () => { place(2, 1).voice_off = true; return say(1, 2); }, 403, 'VOICE_OFF'],
    ['a group, while the groups are hidden', () => say(1, 2, { friendId: undefined, groupId: 3 }), 403, 'GROUPS_HIDDEN'],
    ['to myself', () => say(1, 1), 400, 'VOICE_BAD_REQUEST'],
    ['bars that are not 40 heights', () => say(1, 2, { bars: `${BARS.slice(1)}\u0001` }), 400, 'VOICE_BAD_REQUEST'],
    ['no recording', () => say(1, 2, { voice: undefined }), 400, 'VOICE_BAD_FILE'],
    ['an image in its place', () => say(1, 2, { voice: image }), 400, 'VOICE_BAD_FILE'],
    ['not base64', () => say(1, 2, { voice: `${voice.slice(0, -4)}****` }), 400, 'VOICE_BAD_FILE'],
    ['too short', () => say(1, 2, { voice: webm({ seconds: 0.5 }).toString('base64') }), 400, 'VOICE_TOO_SHORT'],
    ['too long', () => say(1, 2, { voice: webm({ seconds: 62 }).toString('base64') }), 413, 'VOICE_TOO_LARGE'],
    ['too many bytes', () => say(1, 2, { voice: 'A'.repeat(700_000) }), 413, 'VOICE_TOO_LARGE'],
  ];
  for (const [name, work, status, code] of bad) test(`refused, before any upload: ${name}`, async () => { refused(await work(), status, code); nothingLeft(); assert.deepEqual(b2, []); });
  test('stopped by an admin, or by two reports about a child: images and voice alike', async () => {
    tables.chat_image_stops = [{ player_id: 1 }]; refused(await say(1, 2), 403, 'VOICE_STOPPED');
    tables.chat_image_stops = []; tables.player_reports = [2, 5].map((reporter_id) => ({ reporter_id, reported_id: 1, reason: 'child_danger', status: 'new' })); refused(await say(1, 2), 403, 'VOICE_STOPPED');
    nothingLeft();
  });
  test('the age: an account that answered "no" neither sends nor hears', async () => {
    tables.chat_age_confirmations = [2, 5].map((player_id) => ({ player_id, confirmed_at: ago(0), withdrawn_at: null })); await ask(1, 'chat-age-confirm', { confirm: true });
    assert.equal((await say(1, 2)).status, 200);
    tables.chat_age_confirmations = [{ player_id: 1, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: null }, { player_id: 2, confirmed_at: ago(0), withdrawn_at: null }]; forgetAge();
    for (const r of [await say(1, 2), await hear(1)]) refused(r, 403, 'AGE_DENIED');
  });
  test('every limit: its own answer, before any upload', async () => {
    for (const [status, http, code, words] of [
      ['too_new', 403, 'VOICE_TOO_NEW', 'بعد يوم'], ['rate_limited', 429, 'VOICE_RATE_LIMIT', 'انتظر'], ['day_full', 429, 'VOICE_DAY_FULL', '25 رسالة صوتية'], ['app_full', 429, 'VOICE_APP_FULL', 'متوقف مؤقتاً'], ['busy', 409, 'VOICE_BUSY', 'قيد الإرسال'],
    ] as const) { instead.chat_voice_begin = { status }; const r = await say(1, 2); refused(r, http, code); assert.ok(r.body.error.includes(words)); }
    instead.chat_voice_begin = { status: 'something new' }; refused(await say(1, 2), 503, 'VOICE_UNAVAILABLE'); nothingLeft(); assert.deepEqual(b2, []);
  });
  test('changed while it was going up: refused, and the file is gone', async () => {
    const row = () => rows('chat_images')[0];
    const changes: [() => void, number, string][] = [
      [() => { row().media = 'image'; }, 404, 'VOICE_NOT_FOUND'], [() => { row().sender_id = 5; }, 404, 'VOICE_NOT_FOUND'], [() => { row().friend_id = 5; }, 404, 'VOICE_NOT_FOUND'],
      [() => { place(2, 1).voice_off = true; }, 403, 'VOICE_OFF'], [() => { tables.friendships = []; }, 403, 'CHAT_NOT_ALLOWED'],
    ];
    for (const [change, status, code] of changes) { place(2, 1).voice_off = false; onUpload = change; refused(await say(1, 2), status, code); nothingLeft(); assert.equal(b2.at(-1)!.method, 'DELETE'); }
  });
  test('the same request again: the first answer, nothing twice. Its number is not taken by an image, nor the other way', async () => {
    const clientId = randomUUID(); const first = await say(1, 2, { clientId }); const again = await say(1, 2, { clientId });
    assert.equal(again.status, 200); assert.deepEqual(again.body.message.voice, first.body.message.voice); assert.deepEqual([rows('chat_messages').length, files.size, pushes.length], [1, 1, 1]);
    only(true, true, true); refused(await send(1, 2, { clientId }), 400, 'IMAGE_BAD_REQUEST');
    const other = randomUUID(); await send(1, 2, { clientId: other }); refused(await say(1, 2, { clientId: other }), 400, 'VOICE_BAD_REQUEST');
  });
  test('B2 is down: not sent, nothing about whose in the log, then it goes with the same number', async () => {
    const clientId = randomUUID(); b2Down = 'PUT'; const r = await say(1, 2, { clientId });
    refused(r, 503, 'VOICE_UNAVAILABLE'); assert.ok(!r.log.includes(rows('chat_images')[0].id)); b2Down = null; assert.equal((await say(1, 2, { clientId })).status, 200);
  });

  test('hearing: one answer for every reason, neither counted nor read', async () => {
    await say(1, 2); await silent(5); await silent(4); await silent(2, 9); await silent(2, 1, 99);
    const [m, row] = [rows('chat_messages')[0], rows('chat_images')[0]];
    const cases: [Row, Row][] = [
      [m, { body: 'v0:deleted' }], [m, { hidden_for_recipient: true }], [m, { created_at: ago(61 * DAY) }], [m, { body: X.sealChat(`\u0001m1;v=${randomUUID()}:w:12340:${BARS}\u0001`, 1) }], [m, { body: X.sealChat('رسالة صوتية', 1) }],
      [row, { media: 'image' }], [row, { sender_id: 5 }], [row, { friend_id: 5 }], [row, { kind: 'evidence' }], [row, { dropped: true }], [row, { version_id: null }], [place(1, 2), { chat_blocked: true }],
    ];
    for (const [where, change] of cases) { const was = { ...where }; Object.assign(where, change); await silent(2); Object.assign(where, was); }
    assert.equal((await hear(2)).status, 200);
    place(2, 1).chat_blocked = true; assert.equal((await hear(1)).status, 200, 'mine, though blocked: nothing tells me');
    for (const r of [await hear(2, 'x'), await hear(2, 1, 0)]) refused(r, 400, 'VOICE_BAD_REQUEST');
  });
  test('a recording is not opened as an image, nor an image as a recording', async () => {
    only(true, true, true); await say(1, 2); await send(1, 2);
    await closed(2, 1); await silent(2, 2);
    // Even with the message of one pointing to the file of the other
    const [sound, picture] = rows('chat_images'); const [first, second] = rows('chat_messages');
    first.body = X.sealChat(`\u0001m1;i=${sound.id}:600x400\u0001`, 1); second.body = X.sealChat(`\u0001m1;v=${picture.id}:w:12340:${BARS}\u0001`, 1);
    await closed(2, 1); await silent(2, 2);
  });
  test('the limits of hearing, a file that is gone, one that was changed', async () => {
    await say(1, 2);
    for (const full of ['day_full', 'app_full']) { instead.chat_voice_count_read = full; b2 = []; refused(await hear(2), 429, 'VOICE_READS_FULL'); assert.deepEqual(b2, []); }
    instead = {}; const [key, bytes] = [...files][0];
    files.set(key, Buffer.from(bytes).fill(1, 40, 60)); refused(await hear(2), 503, 'VOICE_UNAVAILABLE'); files.clear(); refused(await hear(2), 404, 'VOICE_NOT_FOUND');
  });
  test('"no voice from this friend": mine alone, one way, apart from the images', async () => {
    assert.equal((await ask(2, 'chat-voice-off', { friendId: 1, off: true })).status, 200);
    assert.deepEqual((await ask(2, 'chat-list')).body.voiceOffIds, [1]); assert.ok(!('voiceOffIds' in (await ask(1, 'chat-list')).body));
    assert.equal((await ask(1, 'chat-messages', { conversationId: 1 })).body.voiceOff, true); assert.ok(!('voiceOff' in (await ask(2, 'chat-messages', { conversationId: 1 })).body));
    refused(await say(1, 2), 403, 'VOICE_OFF'); assert.equal((await say(2, 1)).status, 200);
    only(true, true, true); assert.equal((await send(1, 2)).status, 200, 'an image still goes');
    for (const input of [{ friendId: 1 }, { friendId: 2, off: true }, { friendId: 1, off: 'x' }]) refused(await ask(2, 'chat-voice-off', input), 400, 'VOICE_BAD_REQUEST');
    assert.equal((await ask(4, 'chat-voice-off', { friendId: 1, off: true })).status, 404);
  });
  test('not forwarded, answered as a word, reported as a message, and the mark cannot be typed', async () => {
    await say(1, 2);
    refused(await ask(2, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 1, clientId: randomUUID() }] }), 403, 'VOICE_NOT_FORWARDED');
    assert.equal((await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'offensive_behavior' })).status, 200);
    assert.equal((await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image' })).status, 400);
    await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: `\u0001m1;v=${rows('chat_images')[0].id}:w:12340:${BARS}\u0001` });
    assert.equal((await ask(2, 'chat-messages', { conversationId: 1 })).body.messages[1].voice, undefined); await silent(2, 2);
  });
});

describe('the report of a voice message (stage 6)', () => {
  const BARS = '0123456789abcdef'.repeat(2) + '01234567';
  const recording = webm({ seconds: 12.4 });
  const cleaned = (() => { const v = cleanVoice(recording); assert.ok(v.ok); return v.bytes; })();
  const say = (from: number, to: number, more: Row = {}) => ask(from, 'chat-voice-send', { friendId: to, clientId: randomUUID(), voice: recording.toString('base64'), bars: BARS, ...more });
  const report = (as: number, more: Row = {}) => ask(as, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_voice', ...more });
  /** 1 the founder, 2 a co-founder, 3 a plain admin, 4 a co-founder without the reports, 5 one who only reads them. */
  const asAdmin = (id: number, input: Row, method = 'GET') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const listen = (id: number, reportId = reportRow().id) => asAdmin(id, { view: 'voice', reportId });
  const remove = (id: number, reportId = reportRow().id) => asAdmin(id, { op: 'voice-delete', reportId }, 'POST');
  const reportRow = () => rows('player_reports')[0];
  const copies = () => rows('chat_images').filter((i) => i.kind === 'evidence');
  const live = () => rows('chat_images').filter((i) => i.kind === 'live');
  const inBucket = (prefix: string) => [...files.keys()].filter((n) => n.startsWith(prefix)).length;
  const logged = () => rows('admin_activity_logs').map((l) => l.action);
  const shown = async (as: number, seq = 1) => (await ask(as, 'chat-messages', { conversationId: 1 })).body.messages.find((m: any) => m.seq === seq);
  const heard = (r: Row) => { assert.equal(r.status, 200); assert.ok(cleaned.equals(r.body)); };
  beforeEach(() => {
    switches(true, false); rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: true } });
    const one = (id: number, role: string, permissions: any = null) => rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, permissions, canManageUsers: false, revoked_at: null, token_version: 0 });
    one(1, 'FOUNDER'); one(2, 'CO_FOUNDER'); one(3, 'ADMIN'); one(4, 'CO_FOUNDER', { reports: [] }); one(5, 'CO_FOUNDER', { reports: ['view'] });
  });

  test('saved with each reason of a voice message, and its file is copied to evidence/ inside B2, still encrypted', async () => {
    for (const reason of ['indecent_voice', 'child_danger', 'offensive_behavior', 'other']) {
      tables.chat_images = []; tables.player_reports = []; tables.chat_messages = []; pairOf(1, 2)!.last_seq = 0;
      await say(1, 2); b2 = []; const r = await report(2, { reason }); assert.deepEqual([r.status, r.body.success, r.log], [200, true, '']);
      const [copy] = copies(); assert.deepEqual([copy.media, copy.source_id, copy.report_id, reportRow().reason, reportRow().reported_id], ['voice', live()[0].id, reportRow().id, reason, 1]);
      assert.deepEqual(b2, [{ method: 'PUT', name: `evidence/${copy.id}` }]); assert.ok(!files.get(`evidence/${copy.id}@${copy.version_id}`)!.includes(recording.subarray(40, 140)));
      assert.ok(!JSON.stringify([r.body, reportRow()]).includes(live()[0].id), 'its number is told to nobody, and is encrypted in the report');
    }
  });
  test('each reason only about its own kind; not my own, and not by who is not in the conversation', async () => {
    await say(1, 2); switches(true, true); rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: true } }); await send(1, 2); await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' });
    for (const [seq, reason] of [[1, 'indecent_image'], [2, 'indecent_voice'], [3, 'indecent_voice'], [3, 'child_danger'], [1, 'nonsense']] as const) assert.equal((await report(2, { seq, reason })).status, 400, `${seq} ${reason}`);
    assert.equal((await ask(2, 'report-player', { playerId: 1, reason: 'indecent_voice' })).status, 400);
    assert.equal((await report(1)).status, 400); assert.equal((await report(5)).status, 404); assert.equal(rows('player_reports').length, 0);
  });
  test('one player, one message, one report: a second one is refused, whatever its reason, and does not count for the stop', async () => {
    await say(1, 2); assert.equal((await report(2, { reason: 'child_danger' })).status, 200);
    for (const reason of ['child_danger', 'indecent_voice', 'other']) assert.equal((await report(2, { reason })).status, 409);
    assert.deepEqual([rows('player_reports').length, copies().length], [1, 1]); assert.equal((await say(1, 2)).status, 200, 'one player does not stop another');
    assert.equal((await report(2, { seq: 2, reason: 'child_danger' })).status, 200); assert.equal((await say(1, 2)).status, 200, 'nor by reporting more messages');
  });
  test('the reported player is not told: not by a notification, not in any answer, nor by the stop', async () => {
    await say(1, 2); pushes = []; signals = 0; await report(2, { reason: 'child_danger', note: 'كلمة سر' }); assert.deepEqual([pushes, signals], [[], 0]);
    rows('player_reports').push({ id: randomUUID(), reporter_id: 5, reported_id: 1, reason: 'child_danger', status: 'new', created_at: ago(0) });
    const stop = await say(1, 2); refused(stop, 403, 'VOICE_STOPPED');
    const answers = [stop.body, (await ask(1, 'chat-messages', { conversationId: 1 })).body, (await ask(1, 'chat-list')).body, (await call(friends, token[1], 'my-reports', {}, 'GET')).body];
    for (const word of ['بلاغ', 'أبلغ', 'report', 'كلمة سر', 'child_danger', 'P2', 'P5']) assert.ok(!JSON.stringify(answers[0]).includes(word), word);
    for (const word of ['كلمة سر', 'child_danger', reportRow().id, copies()[0].id]) assert.ok(!JSON.stringify(answers).includes(word), word);
  });

  test('the admin hears the copy, not the original; each time is logged with the name, before the bytes; nothing is kept on the way', async () => {
    await say(1, 2); await report(2); b2 = [];
    for (const id of [1, 2, 5]) {
      const r = await listen(id); heard(r);
      assert.equal(r.headers['content-type'], 'audio/webm'); assert.match(r.headers['cache-control'], /no-store/); assert.equal(r.headers['x-content-type-options'], 'nosniff'); assert.equal(r.headers['content-disposition'], undefined);
    }
    assert.ok(b2.every((x) => x.method === 'GET' && x.name === `evidence/${copies()[0].id}`));
    const lines = rows('admin_activity_logs'); assert.deepEqual(lines.map((l) => [l.action, l.actor_admin_id, l.target_type, l.target_id]), [1, 2, 5].map((id) => ['open_report_voice', id, 'report', reportRow().id])); assert.match(lines[0].summary, /استمع .*A1.* إلى الرسالة الصوتية في البلاغ/);
  });
  test('who may not hear: a plain admin, one without the reports, the players of the conversation, nobody. Nothing is read or logged', async () => {
    await say(1, 2); await report(2); b2 = [];
    for (const id of [3, 4]) { assert.equal((await listen(id)).status, 403); assert.equal((await remove(id)).status, 403); }
    assert.equal((await remove(5)).status, 403, 'who only reads them deletes nothing');
    for (const bearer of [null, token[1], token[2], 'x']) for (const [input, method] of [[{ view: 'voice', reportId: reportRow().id }, 'GET'], [{ op: 'voice-delete', reportId: reportRow().id }, 'POST']] as const) assert.equal((await call(admin, bearer, 'reports', input, method)).status, 401);
    assert.deepEqual([b2, logged(), live().length], [[], [], 1]);
  });
  test('only what was reported: no other recording is reached, by any number', async () => {
    await say(1, 2); await say(1, 2); await report(2); b2 = [];
    for (const id of [live()[0].id, live()[1].id, copies()[0].id, randomUUID(), 'x', '']) assert.equal((await listen(1, id)).status, 404, id);
    for (const more of [{ seq: 2 }, { imageId: live()[1].id }, { id: live()[1].id }]) { const r = await asAdmin(1, { view: 'voice', reportId: reportRow().id, ...more }); heard(r); }
    assert.ok(b2.every((x) => x.name === `evidence/${copies()[0].id}`)); assert.equal(b2.length, 3);
    // Its report was changed to point at the other recording: the copy is not of it, so nothing opens
    const other = X.openChat(rows('chat_messages')[1].body, 1)!; reportRow().chat_body = X.sealChat(other, 1); rows('admin_activity_logs').length = 0; b2 = [];
    assert.equal((await listen(1)).status, 410); assert.deepEqual([b2, logged()], [[], []]);
  });
  test('not as an image, nor an image as a recording; a report about words has none', async () => {
    await say(1, 2); await report(2);
    assert.equal((await asAdmin(1, { view: 'image', reportId: reportRow().id })).status, 400); assert.equal((await asAdmin(1, { op: 'image-delete', reportId: reportRow().id }, 'POST')).status, 400);
    copies()[0].media = 'image'; assert.equal((await listen(1)).status, 410); copies()[0].media = 'voice';
    rows('player_reports').push({ id: '11111111-1111-4111-8111-111111111111', reported_id: 1, chat_seq: 2, chat_body: X.sealChat('سلام', 1) });
    for (const r of [await listen(1, '11111111-1111-4111-8111-111111111111'), await remove(1, '11111111-1111-4111-8111-111111111111')]) { assert.equal(r.status, 400); assert.match(r.body.message, /صوتية/); }
    assert.equal(live().length, 1); assert.deepEqual(logged(), []);
  });
  test('hidden by the founder: for the others there is no such recording', async () => {
    await say(1, 2); await report(2); await asAdmin(1, { op: 'report-hide', reportId: reportRow().id, hidden: true }, 'POST');
    assert.equal((await listen(2)).status, 404); assert.equal((await remove(2)).status, 404); assert.equal(live().length, 1); heard(await listen(1));
  });
  test('the list says that it is a voice message, its length and bars, and nothing more', async () => {
    await say(1, 2); await report(2); const { body } = await asAdmin(1, {}); const { message } = body.reports[0];
    assert.equal(message.body, 'رسالة صوتية'); assert.deepEqual([message.voice.kind, message.voice.bars, message.image], ['webm', BARS, undefined]); assert.deepEqual(Object.keys(message.voice).sort(), ['bars', 'kind', 'ms']);
    for (const i of rows('chat_images')) assert.ok(!JSON.stringify(body).includes(i.id)); assert.equal((await asAdmin(3, {})).body.reports?.[0]?.message, undefined);
  });

  test('the copy stays and is heard: its sender deleted the message, an admin deleted it, or its 60 days passed', async () => {
    const gone: [string, () => Promise<unknown>][] = [
      ['its sender', async () => { assert.equal((await ask(1, 'chat-delete-for-all', { conversationId: 1, seq: 1 })).status, 200); const l = live()[0]; if (l) files.delete(`live/${l.id}@${l.version_id}`); tables.chat_images = copies(); }],
      ['an admin', () => remove(1)],
      ['its time', async () => { const l = live()[0]; files.delete(`live/${l.id}@${l.version_id}`); tables.chat_images = copies(); tables.chat_messages = []; }],
    ];
    for (const [who, work] of gone) {
      tables.chat_images = []; tables.player_reports = []; tables.chat_messages = []; tables.chat_deleted_texts = []; files = new Map(); pairOf(1, 2)!.last_seq = 0;
      await say(1, 2); await report(2); await work(); assert.deepEqual([inBucket('live/'), inBucket('evidence/')], [0, 1], who); heard(await listen(1)); await hear404(2);
      assert.equal((await asAdmin(1, {})).body.reports[0].message.voice.removed, true, who);
    }
  });
  const hear404 = async (as: number) => assert.equal((await ask(as, 'chat-voice', { conversationId: 1, seq: 1 })).status, 404);
  test('deleted by its sender before the report: within 72 hours it still goes with it', async () => {
    await say(1, 2); await ask(1, 'chat-delete-for-all', { conversationId: 1, seq: 1 }); assert.equal((await report(2)).status, 200); heard(await listen(1));
  });
  test('B2 does not copy: the report is saved all the same, nothing is deleted without a copy, and it is made when an admin listens', async () => {
    await say(1, 2); b2Down = 'PUT'; const r = await report(2); assert.equal(r.status, 200); assert.match(r.log, /voice of a report waits for its copy/); assert.ok(!r.log.includes(live()[0].id));
    assert.equal((await listen(1)).status, 503); assert.equal((await remove(1)).status, 503); assert.equal(live().length, 1); assert.deepEqual(logged(), []);
    b2Down = null; heard(await listen(1)); assert.ok(copies()[0].version_id);
  });
  test('deleted by an admin: gone at once for both, with calm words in its place, neither forwarded nor heard; one line in the log', async () => {
    await say(1, 2); await say(1, 2); await report(2); signals = 0;
    assert.deepEqual((await remove(2)).body, { success: true, removed: true }); assert.deepEqual([live().length, inBucket('live/')], [1, 1], 'the other one stays');
    for (const as of [1, 2]) { const m = await shown(as); assert.deepEqual([m.body, m.voiceRemoved, m.voice, m.imageRemoved, m.deleted], ['تم حذف الرسالة الصوتية', true, undefined, undefined, undefined]); await hear404(as); }
    assert.ok(signals > 0); refused(await ask(1, 'chat-forward', { conversationId: 1, seq: 1, to: [{ friendId: 5, clientId: randomUUID() }] }), 403, 'VOICE_NOT_FORWARDED');
    assert.equal((await remove(1)).status, 200, 'again'); const lines = rows('admin_activity_logs').filter((l) => l.action === 'delete_report_voice'); assert.deepEqual(lines.map((l) => [l.target_id, l.actor_admin_id]), [[reportRow().id, 2]]);
  });
  test('the same request after an admin deleted it: answered as sent, not sent again', async () => {
    const clientId = randomUUID(); await say(1, 2, { clientId }); await report(2); await remove(1); const r = await say(1, 2, { clientId }); assert.equal(r.status, 200); assert.deepEqual([rows('chat_messages').length, live().length], [1, 0]);
  });
  test('stopped by an admin: images and voice together, the log says both; lifted, both go', async () => {
    const stop = (stopped: boolean) => asAdmin(1, { op: 'images-stop', playerId: 1, stopped }, 'POST'); switches(true, true); rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: true } });
    await stop(true); refused(await say(1, 2), 403, 'VOICE_STOPPED'); refused(await send(1, 2), 403, 'IMAGES_STOPPED'); assert.equal((await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })).status, 200);
    await stop(false); assert.equal((await say(1, 2)).status, 200); assert.equal((await send(1, 2)).status, 200); assert.ok(rows('admin_activity_logs').every((l) => l.summary.includes('الصور والصوت')));
  });
  test('the marks of a removed image and a removed recording are apart, and cannot be typed', async () => {
    const { packContent, readContent } = await import('../api/_lib/chatContent.ts');
    assert.deepEqual(readContent(packContent({ text: '', voiceRemoved: true })), { text: 'تم حذف الرسالة الصوتية', voiceRemoved: true }); assert.deepEqual(readContent(packContent({ text: '', imageRemoved: true })), { text: 'تم حذف الصورة', imageRemoved: true });
    await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: packContent({ text: '', voiceRemoved: true }) }); assert.equal((await shown(2))?.voiceRemoved, undefined);
  });
});

describe('the automatic stop: told once, in the log, and lifted by one press (SQL 58)', () => {
  const BARS = '0123456789abcdef'.repeat(2) + '01234567';
  const voice = webm({ seconds: 3 }).toString('base64');
  const say = (from: number, to: number) => ask(from, 'chat-voice-send', { friendId: to, clientId: randomUUID(), voice, bars: BARS });
  const asAdmin = (id: number, input: Row, method = 'POST') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const lift = (id: number, playerId: any = 1) => asAdmin(id, { op: 'auto-stop-lift', playerId });
  const notices = () => rows('notifications').filter((n) => n.title === 'إيقاف تلقائي للصور والصوت');
  const logged = (action: string) => rows('admin_activity_logs').filter((l) => l.action === action);
  /** 1 sends each of their two friends a voice message, and each reports it. */
  const twoReports = async () => {
    assert.equal((await say(1, 2)).status, 200); assert.equal((await say(1, 5)).status, 200); const seqs = [1, 2].map((id) => rows('chat_conversations').find((c) => c.id === id)!.last_seq);
    for (const [i, reporter] of [2, 5].entries()) assert.equal((await ask(reporter, 'chat-report', { conversationId: i + 1, seq: seqs[i], reason: 'child_danger' })).status, 200);
  };
  const past = () => rows('player_reports').forEach((r) => { r.created_at = ago(60_000); });
  beforeEach(() => {
    switches(true, true); rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: true } });
    const one = (id: number, role: string, player_id: number | null, permissions: any = null) => rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, player_id, permissions, canManageUsers: false, revoked_at: null, token_version: 0 });
    one(1, 'FOUNDER', 101); one(2, 'CO_FOUNDER', 102); one(3, 'ADMIN', 103); one(4, 'CO_FOUNDER', 104, { reports: [] }); one(5, 'CO_FOUNDER', 105, { reports: ['view'] }); one(6, 'CO_FOUNDER', 106, { reports: [], groups: ['view', 'handle'] });
  });

  test('two players: images and voice stop, whoever handles the reports is told once without a name, and it is in the log', async () => {
    await twoReports(); refused(await say(1, 2), 403, 'VOICE_STOPPED'); refused(await send(1, 2), 403, 'IMAGES_STOPPED'); assert.equal((await say(2, 1)).status, 200, 'the other still sends');
    assert.deepEqual(notices().map((n) => n.receiver_id).sort(), ['101', '102', '106']);
    for (const word of ['P1', 'p1', 'P2', 'P5']) assert.ok(!JSON.stringify(notices()).includes(word), word); assert.equal(notices()[0].target_url, '/settings?page=admin&section=reports');
    const [line] = logged('auto_stop_player_images'); assert.deepEqual([line.actor_role, line.actor_admin_id, line.target_id, line.target_name], ['SYSTEM', null, '1', 'P1']); assert.ok(!/P2|P5/.test(line.summary), 'not who reported');
    rows('player_reports').push({ id: randomUUID(), reporter_id: 4, reported_id: 1, reason: 'child_danger', status: 'new', created_at: ago(0) });
    const { noteChildReport } = await import('../api/_lib/chatAutoStop.ts'); await noteChildReport(1); assert.deepEqual([notices().length, logged('auto_stop_player_images').length], [3, 1], 'a third report: the same stop');
  });
  test('the reported player is an admin too: not told', async () => {
    rows('admins')[1].player_id = 1; await twoReports(); assert.deepEqual(notices().map((n) => n.receiver_id).sort(), ['101', '106']);
  });
  const answer = async (i: number, status: string) => { const r = await asAdmin(1, { reportId: rows('player_reports')[i].id, status }); assert.equal(r.status, 200); };
  const listed = async () => (await asAdmin(1, {}, 'GET')).body;
  test('closed as a true violation: it stays, after both are closed too, and is shown as waiting for a decision. Lifted by one press', async () => {
    await twoReports(); past(); await answer(0, 'reviewed'); refused(await say(1, 2), 403, 'VOICE_STOPPED'); await answer(1, 'dismissed'); refused(await say(1, 2), 403, 'VOICE_STOPPED'); refused(await send(1, 2), 403, 'IMAGES_STOPPED');
    let seen = await listed(); assert.deepEqual(seen.waitingStops, [{ id: 1, name: 'P1', username: 'p1' }]); assert.ok(seen.reports.every((r: any) => r.reported.imagesStopped === 'kept')); assert.equal(logged('auto_stop_player_images').length, 1);
    assert.deepEqual((await lift(1)).body, { success: true }); assert.equal((await say(1, 2)).status, 200); seen = await listed(); assert.equal(seen.waitingStops, undefined); assert.equal(logged('lift_auto_stop').length, 1);
  });
  test('the other decision: stopped for good. Allowed again later, nothing is left of the automatic one', async () => {
    await twoReports(); past(); await answer(0, 'reviewed'); await answer(1, 'reviewed'); const stop = (stopped: boolean) => asAdmin(1, { op: 'images-stop', playerId: 1, stopped });
    assert.equal((await stop(true)).body.imagesStopped, 'admin'); assert.equal((await listed()).waitingStops, undefined); assert.equal((await stop(false)).body.imagesStopped, undefined); assert.equal((await say(1, 2)).status, 200);
  });
  test('closed as not true: with two others still open it stays, with fewer it ends; what is confirmed after that does not bring it back', async () => {
    await twoReports(); rows('player_reports').push({ id: randomUUID(), reporter_id: 4, reported_id: 1, reason: 'child_danger', status: 'new', created_at: ago(0) });
    await answer(0, 'dismissed'); refused(await say(1, 2), 403, 'VOICE_STOPPED'); await answer(1, 'dismissed'); assert.equal((await say(1, 2)).status, 200);
    await answer(2, 'reviewed'); assert.equal((await say(1, 2)).status, 200); assert.equal((await listed()).waitingStops, undefined);
  });
  test('a report that came during the stop keeps it too; one confirmed without a stop starts none', async () => {
    await twoReports(); rows('player_reports').push({ id: randomUUID(), reporter_id: 4, reported_id: 1, reason: 'child_danger', status: 'new', created_at: ago(0) });
    await answer(2, 'reviewed'); await answer(0, 'dismissed'); await answer(1, 'dismissed'); refused(await say(1, 2), 403, 'VOICE_STOPPED');
    rows('player_reports').push({ id: randomUUID(), reporter_id: 5, reported_id: 2, reason: 'child_danger', status: 'new', created_at: ago(0) }); await answer(3, 'reviewed'); assert.equal((await say(2, 1)).status, 200);
  });
  test('the stop cannot be written down: the report is not closed as true, so the stop does not end with it', async () => {
    await twoReports(); failOnce = 'rpc chat_auto_stop'; assert.equal((await asAdmin(1, { reportId: rows('player_reports')[0].id, status: 'reviewed' })).status, 500); assert.equal(rows('player_reports')[0].status, 'new'); refused(await say(1, 2), 403, 'VOICE_STOPPED');
  });
  test('closed as not true it ends by itself, and a later one is a new stop, told again', async () => {
    await twoReports(); await answer(0, 'dismissed');
    assert.equal((await say(1, 2)).status, 200); await twoReports(); refused(await say(1, 2), 403, 'VOICE_STOPPED'); assert.equal(logged('auto_stop_player_images').length, 2);
  });
  test('lifted by one press: both go again, the reports stay open, it is in the log with the name; old reports do not stop again, new ones do', async () => {
    await twoReports(); past(); assert.deepEqual((await lift(2)).body, { success: true });
    assert.equal((await say(1, 2)).status, 200); assert.equal((await send(1, 2)).status, 200); assert.ok(rows('player_reports').every((r) => r.status === 'new'));
    const [line] = logged('lift_auto_stop'); assert.deepEqual([line.actor_admin_id, line.target_id], [2, '1']); assert.match(line.summary, /A2/);
    const shown = (await asAdmin(1, {}, 'GET')).body.reports; assert.ok(shown.every((r: any) => r.reported.imagesStopped === undefined));
    assert.equal((await lift(1)).status, 409, 'nothing is left to lift'); assert.equal(logged('lift_auto_stop').length, 1);
    rows('chat_auto_stops')[0].lifted_at = ago(30_000); await twoReports(); refused(await say(1, 2), 403, 'VOICE_STOPPED'); assert.equal(logged('auto_stop_player_images').length, 2);
  });
  test('the lift does not touch what an admin stopped', async () => {
    await twoReports(); past(); await asAdmin(1, { op: 'images-stop', playerId: 1, stopped: true }); assert.deepEqual((await lift(1)).body, { success: true, imagesStopped: 'admin' }); refused(await say(1, 2), 403, 'VOICE_STOPPED');
  });
  test('who may lift: only who handles the reports', async () => {
    await twoReports(); past(); for (const id of [3, 4, 5]) assert.equal((await lift(id)).status, 403);
    for (const bearer of [null, token[1]]) assert.equal((await call(admin, bearer, 'reports', { op: 'auto-stop-lift', playerId: 1 }, 'POST')).status, 401);
    assert.equal((await lift(1, 'x')).status, 400); assert.equal((await lift(1, 77)).status, 404); refused(await say(1, 2), 403, 'VOICE_STOPPED');
  });
  test('before SQL 58: it stops and ends as before, untold, and lifting names the file. The admins are not reached: the report is saved', async () => {
    missing.add('chat_auto_stops'); instead = { chat_auto_stop: { error: { code: 'PGRST202' } }, chat_auto_stop_lift: { error: { code: 'PGRST202' } } };
    await twoReports(); refused(await say(1, 2), 403, 'VOICE_STOPPED'); assert.deepEqual(notices(), []); const r = await lift(1); assert.equal(r.status, 503); assert.match(r.body.message, /58-chat-voice-safety/);
    missing.clear(); instead = {}; tables.player_reports = []; missing.add('notifications'); await twoReports(); assert.equal(rows('player_reports').length, 2); assert.equal(logged('auto_stop_player_images').length, 1);
  });
  test('the lifts cannot be read: nothing is sent, rather than sent by who is stopped', async () => { failOnce = 'select chat_auto_stops'; refused(await say(1, 2), 503, 'VOICE_UNAVAILABLE'); nothingLeft(); });
});

describe('the account of a reported sender', () => {
  const expired = () => { const p = rows('players').find((x) => x.id === 1)!; p.deletedAt = ago(5 * DAY); p.scheduledDeleteAt = ago(DAY); };
  test('it waits for the review of the report of a file, and goes after it. A report about words does not hold it', async () => {
    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts');
    await send(1, 2); await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image' }); expired();
    assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, []); assert.ok(rows('players').some((p) => p.id === 1)); assert.equal([...files.keys()].filter((n) => n.startsWith('evidence/')).length, 1);
    rows('player_reports')[0].status = 'reviewed'; rows('player_reports').push({ id: randomUUID(), reporter_id: 5, reported_id: 1, reason: 'offensive_behavior', status: 'new' });
    assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, [1]);
  });
  const only = async () => { await send(1, 2); await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image' }); };
  const leave = (days: number) => { const p = rows('players').find((x) => x.id === 1)!; p.deletedAt = ago((days + 3) * DAY); p.scheduledDeleteAt = ago(days * DAY); };
  const boss = (input: Row, method = 'POST') => { if (!rows('admins').length) rows('admins').push({ id: 1, name: 'A1', username: 'a1', role: 'FOUNDER', player_id: 101, canManageUsers: true, revoked_at: null, token_version: 0 }); return call(admin, signAdmin({ adminId: 1, tv: 0 }), 'reports', input, method); };
  const there = () => rows('players').some((p) => p.id === 1);
  test('30 days after the grace it goes, with the report still open; the day before it does not', async () => {
    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts'); await only();
    leave(29); assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, []); leave(30); assert.equal(rows('player_reports')[0].status, 'new'); assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, [1]); assert.ok(!there());
  });
  test('the report is closed: the account goes at once after the grace, whatever the answer, and not before it ends', async () => {
    await only(); leave(-2); assert.equal((await boss({ reportId: rows('player_reports')[0].id, status: 'reviewed' })).status, 200); assert.ok(there(), 'still in the grace');
    for (const status of ['reviewed', 'dismissed']) { rows('player_reports')[0].status = 'new'; leave(4); assert.equal((await boss({ reportId: rows('player_reports')[0].id, status })).status, 200); assert.ok(!there(), status); rows('players').push({ id: 1, name: 'P1', username: 'p1' }); if (!rows('player_reports').length) break; }
  });
  test('the admins see it is urgent and how many days are left, on that open report alone', async () => {
    await only(); rows('player_reports').push({ id: randomUUID(), reporter_id: 5, reported_id: 1, reason: 'offensive_behavior', status: 'new', created_at: ago(0) }); const seen = async () => (await boss({}, 'GET')).body.reports.map((r: any) => r.deletion);
    assert.deepEqual(await seen(), [undefined, undefined], 'nobody asked for a deletion'); leave(4); assert.deepEqual((await seen()).filter(Boolean), [{ daysLeft: 26, closed: true }]); leave(-2); assert.deepEqual((await seen()).filter(Boolean), [{ daysLeft: 32, closed: false }]);
    leave(4); const file = rows('player_reports')[0]; file.status = 'reviewed'; assert.deepEqual((await seen()).filter(Boolean), []);
  });
  describe('the evidence of a child in danger after its account is gone (SQL 62)', () => {
    const YEAR = 365 * DAY; const BARS = '0123456789abcdef'.repeat(2) + '01234567';
    /** What the trigger of SQL 62 leaves, tried on a real Postgres apart: the copy with its hold, and the few words about it. */
    const gone = async (media: 'image' | 'voice', decision = 'new', age = 10 * DAY) => {
      rows('system_settings').push({ id: 17, version_control: { chatVoiceVisible: true } });
      const sent = media === 'image' ? await send(1, 2) : await ask(1, 'chat-voice-send', { friendId: 2, clientId: randomUUID(), voice: webm({ seconds: 3 }).toString('base64'), bars: BARS }); assert.equal(sent.status, 200);
      assert.equal((await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'child_danger' })).status, 200); const { id } = rows('player_reports')[0];
      tables.player_reports = []; tables.players = rows('players').filter((p) => p.id !== 1); rows('chat_child_evidence').push({ report_id: id, report_kind: 'chat', account_id: 1, username: 'p1', reported_at: ago(age), message_at: ago(age + 1000), decision, account_deleted: true });
      await boss({}, 'GET'); rows('admins').push({ id: 2, name: 'A2', username: 'a2', role: 'CO_FOUNDER', player_id: 102, permissions: null, canManageUsers: true, revoked_at: null, token_version: 0 }); return id as string;
    };
    const as = (id: number, input: Row, method = 'POST') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
    const open = (id: number, reportId: string) => as(id, { view: 'kept-file', reportId }, 'GET');
    const logged = (action: string) => rows('admin_activity_logs').filter((l) => l.action === action);
    for (const media of ['image', 'voice'] as const) {
      test(`${media}: the founder alone sees it and opens it, each opening is in the log with the name and without the account`, async () => {
        const id = await gone(media); const seen = (await as(1, {}, 'GET')).body; assert.equal(seen.newCount, 1);
        const [item] = seen.keptEvidence; assert.deepEqual([item.reportId, item.accountId, item.username, item.decision, item.media, item.kind], [id, 1, 'p1', 'new', media, 'chat']); assert.equal(new Date(item.until).getUTCFullYear(), new Date(item.reportedAt).getUTCFullYear() + 1);
        assert.deepEqual(Object.keys(item).sort(), ['accountId', 'decision', 'kind', 'media', 'messageAt', 'reportId', 'reportedAt', 'until', 'username']);
        const ok = await open(1, id); assert.equal(ok.status, 200); assert.ok(ok.body.length > 20); await open(1, id); const lines = logged(`open_kept_${media}`); assert.equal(lines.length, 2); assert.equal(lines[0].actor_admin_id, 1); assert.ok(!JSON.stringify(lines).includes('p1'));
        const other = (await as(2, {}, 'GET')).body; assert.equal(other.keptEvidence, undefined); assert.equal(other.newCount, 0); assert.equal((await open(2, id)).status, 403); assert.equal((await as(2, { op: 'kept-decide', reportId: id, status: 'dismissed' })).status, 403);
        for (const bearer of [null, token[2]]) assert.equal((await call(admin, bearer, 'reports', { view: 'kept-file', reportId: id }, 'GET')).status, 401);
        for (const who of [1, 2]) assert.equal((await as(who, { view: media, reportId: id }, 'GET')).status, 404, 'the old way does not open it'); assert.equal(logged(`open_kept_${media}`).length, 2);
      });
    }
    test('nobody opens it after its year, when its copy is dropped, or when the row is of another account', async () => {
      const id = await gone('image'); const row = rows('chat_child_evidence')[0]; const file = rows('chat_images').find((i) => i.kind === 'evidence')!;
      row.reported_at = ago(YEAR + 2 * DAY); assert.equal((await open(1, id)).status, 410); assert.deepEqual((await as(1, {}, 'GET')).body.keptEvidence, [], 'empty, and still there'); row.reported_at = ago(DAY);
      file.dropped = true; assert.equal((await open(1, id)).status, 410); file.dropped = false; row.account_id = 9; assert.equal((await open(1, id)).status, 410); row.account_id = 1; row.account_deleted = false; assert.equal((await open(1, id)).status, 410); assert.equal(logged('open_kept_image').length, 0);
    });
    test('the founder answers an open one, once, and it is in the log', async () => {
      const id = await gone('image'); const decide = (status: any) => as(1, { op: 'kept-decide', reportId: id, status }); assert.equal((await decide('new')).status, 400);
      const asked: any[] = []; functions.chat_child_decide = (a: any) => { asked.push(a); return 'ok'; }; assert.equal((await decide('reviewed')).status, 200); assert.deepEqual(asked, [{ p_report: id, p_decision: 'reviewed', p_admin: 1 }]); assert.equal(logged('confirm_kept_evidence').length, 1);
      assert.equal((await decide('dismissed')).status, 200); assert.equal(logged('drop_kept_evidence').length, 1); instead = { chat_child_decide: 'closed' }; assert.equal((await decide('dismissed')).status, 409); instead = { chat_child_decide: 'not_found' }; assert.equal((await decide('dismissed')).status, 410); assert.equal(logged('drop_kept_evidence').length, 1);
    });
    test('the night forgets what is older than a year; before SQL 62 the list, the opening and the words are as before', async () => {
      const { purgeChatImages } = await import('../api/_lib/chatImageCleanup.ts'); const id = await gone('image'); instead = { chat_images_take: [] }; await purgeChatImages(db); assert.equal(rows('chat_child_evidence').length, 1);
      rows('chat_child_evidence')[0].reported_at = ago(YEAR + 2 * DAY); await purgeChatImages(db); assert.equal(rows('chat_child_evidence').length, 0);
      missing.add('chat_child_evidence'); const seen = await as(1, {}, 'GET'); assert.equal(seen.status, 200); assert.equal(seen.body.keptEvidence, undefined); assert.equal((await open(1, id)).status, 410);
    });
    test('an open report about a child says how long the evidence stays; another reason does not, nor before SQL 62', async () => {
      await send(1, 2); await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'child_danger' }); const seen = async () => (await boss({}, 'GET')).body.reports[0].evidenceUntil;
      assert.equal(new Date(await seen()).getUTCFullYear(), new Date().getUTCFullYear() + 1); missing.add('chat_child_evidence'); assert.equal(await seen(), undefined); missing.clear(); rows('player_reports')[0].reason = 'indecent_image'; assert.equal(await seen(), undefined);
    });
  });
  test('the reports cannot be read: not deleted today', async () => {
    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts'); expired(); failOnce = 'select chat_images';
    const saved = console.error; console.error = () => {}; try { assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, []); } finally { console.error = saved; }
  });
  test('an admin does not delete it either while the report is open', async () => {
    rows('admins').push({ id: 1, name: 'A1', username: 'a1', role: 'FOUNDER', canManageUsers: true, revoked_at: null, token_version: 0 });
    await send(1, 2); await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'indecent_image' });
    const remove = async () => { const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } }; await admin({ method: 'DELETE', headers: { authorization: `Bearer ${signAdmin({ adminId: 1, tv: 0 })}` }, query: { action: 'users', id: '1' } }, res); return res; };
    const no = await remove(); assert.equal(no.statusCode, 409); assert.match(no.body.message, /بلاغ مفتوح/); assert.ok(rows('players').some((p) => p.id === 1));
    rows('player_reports')[0].status = 'dismissed'; assert.equal((await remove()).statusCode, 200); assert.ok(!rows('players').some((p) => p.id === 1));
  });
  test('the daily deletion takes a copy only when its report has lost its text: never while the report is open', () => {
    const sql = readFileSync(new URL('../supabase/hotfix/52-chat-images.sql', import.meta.url), 'utf8'); assert.match(sql, /i\.kind = 'evidence' and case i\.report_kind\s+when 'chat' then not exists \(select 1 from public\.player_reports r where r\.id = i\.report_id and r\.chat_body is not null\)/);
    for (const later of ['54-chat-images-groups', '55-chat-age', '57-chat-voice', '58-chat-voice-safety', '62-child-evidence']) assert.doesNotMatch(readFileSync(new URL(`../supabase/hotfix/${later}.sql`, import.meta.url), 'utf8'), /FUNCTION public\.chat_images_take/);
  });
});

describe('the page of a player: stopping without a report', () => {
  const ADMINS: [number, string, any?][] = [[1, 'FOUNDER'], [2, 'CO_FOUNDER'], [3, 'ADMIN'], [4, 'CO_FOUNDER', { reports: [] }], [5, 'CO_FOUNDER', { reports: ['view'] }]];
  const as = (id: number, input: Row, method = 'POST') => call(admin, signAdmin({ adminId: id, tv: 0 }), 'reports', input, method);
  const stops = async (id = 1) => { const r = await as(id, { view: 'player-stops', playerId: 1 }, 'GET'); assert.equal(r.status, 200, r.log); return r.body; };
  const pictures = (stopped: boolean, reason: unknown = 'طلب ولي الأمر', id = 1) => as(id, { op: 'images-stop', playerId: 1, stopped, reason });
  const chat = (withdrawn: boolean, reason: unknown = 'طلب ولي الأمر', id = 1) => as(id, { op: 'age-withdraw', playerId: 1, withdrawn, reason });
  const log = () => rows('admin_activity_logs').map((l) => [l.action, l.summary, l.details]);
  beforeEach(() => {
    for (const [id, role, permissions = null] of ADMINS) rows('admins').push({ id, name: `A${id}`, username: `a${id}`, role, permissions, canManageUsers: true, revoked_at: null, token_version: 0 });
    tables.chat_age_confirmations = [1, 2].map((player_id) => ({ player_id, confirmed_at: ago(DAY), withdrawn_at: null })); forgetAge();
  });
  test('the images and the voice: stopped and given back, with the reason in the activity log', async () => {
    assert.deepEqual(await stops(), { images: null, chat: null });
    assert.equal((await pictures(true, '  طلب\nولي   الأمر ')).status, 200); assert.deepEqual(await stops(), { images: 'admin', chat: null }); refused(await send(1, 2), 403, 'IMAGES_STOPPED');
    assert.equal((await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })).status, 200, 'the chat goes on');
    assert.equal((await pictures(false, 'وافق ولي الأمر')).status, 200); assert.equal((await send(1, 2)).status, 200); assert.deepEqual(await stops(), { images: null, chat: null });
    const lines = log(); assert.deepEqual(lines.map(([a, , d]) => [a, d]), [['stop_player_images', { reason: 'طلب ولي الأمر' }], ['resume_player_images', { reason: 'وافق ولي الأمر' }]]);
    assert.match(lines[0][1], /أوقف .*الصور والصوت من اللاعب: P1\. السبب: طلب ولي الأمر$/); assert.match(lines[1][1], /السبب: وافق ولي الأمر$/);
  });
  test('the whole chat: the images and the voice stop with it; given back, the player is asked again', async () => {
    assert.equal((await chat(true)).status, 200); assert.deepEqual(await stops(), { images: null, chat: 'admin' });
    for (const r of [await send(1, 2), await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })]) refused(r, 403, 'AGE_WITHDRAWN');
    assert.equal((await chat(false, 'انتهى السبب')).status, 200); assert.deepEqual(await stops(), { images: null, chat: null }); refused(await send(1, 2), 403, 'AGE_REQUIRED');
    const lines = log(); assert.deepEqual(lines.map(([a, , d]) => [a, d]), [['withdraw_chat_age', { reason: 'طلب ولي الأمر' }], ['restore_chat_age', { reason: 'انتهى السبب' }]]);
    assert.match(lines[0][1], /أوقف .*الشات كله عن اللاعب: P1\. السبب: طلب ولي الأمر$/); assert.match(lines[1][1], /أعاد .*الشات إلى اللاعب: P1\. السبب: انتهى السبب$/);
  });
  test('a reason that says nothing, or is too long, is refused and nothing changes; from a report none is asked for', async () => {
    for (const bad of ['', '  ', 'لا', 'س'.repeat(121), 5, null, {}]) { for (const r of [await pictures(true, bad), await chat(true, bad)]) { assert.equal(r.status, 400); assert.match(r.body.message, /سبباً قصيراً/); } }
    assert.deepEqual([await stops(), log()], [{ images: null, chat: null }, []]);
    await as(1, { op: 'images-stop', playerId: 1, stopped: true }); await as(1, { op: 'age-withdraw', playerId: 1, withdrawn: true }); assert.deepEqual(log().map(([, s, d]) => [s.includes('السبب'), d]), [[false, null], [false, null]]);
  });
  test('an automatic stop and the player\'s own "no" are told apart', async () => {
    for (const reporter_id of [2, 5]) rows('player_reports').push({ id: randomUUID(), reporter_id, reported_id: 1, reason: 'child_danger', status: 'new', created_at: ago(0) });
    tables.chat_age_confirmations = [{ player_id: 1, confirmed_at: null, withdrawn_at: ago(0), withdrawn_by: null }]; assert.deepEqual(await stops(2), { images: 'auto', chat: 'player' });
  });
  test('only the founder and who handles the reports, for reading it too', async () => {
    for (const id of [3, 4, 5]) for (const r of [await pictures(true, 'سبب كاف', id), await chat(true, 'سبب كاف', id), await as(id, { view: 'player-stops', playerId: 1 }, 'GET')]) assert.equal(r.status, 403, String(id));
    for (const bearer of [null, token[2]]) assert.equal((await call(admin, bearer, 'reports', { view: 'player-stops', playerId: 1 }, 'GET')).status, 401);
    assert.equal((await as(1, { view: 'player-stops', playerId: 'x' }, 'GET')).status, 400); failOnce = 'select chat_image_stops'; assert.equal((await as(1, { view: 'player-stops', playerId: 1 }, 'GET')).status, 503);
  });
});

describe('this code on a database where the images are shown, and SQL 57 to 63 have not run', () => {
  const as = (input: Row, method = 'POST') => call(admin, signAdmin({ adminId: 1, tv: 0 }), 'reports', input, method);
  beforeEach(() => {
    rows('admins').push({ id: 1, name: 'A1', username: 'a1', role: 'FOUNDER', permissions: null, canManageUsers: true, revoked_at: null, token_version: 0 });
    for (const t of ['chat_auto_stops', 'chat_child_evidence']) missing.add(t);
    noColumns = new Set(['chat_images.media', 'chat_members.voice_off', 'chat_image_usage.voice_sent', 'chat_image_usage.voice_reads', 'chat_image_usage.voice_read_bytes']);
    for (const name of ['chat_voice_begin', 'chat_voice_count_read', 'chat_set_voice', 'chat_auto_stop', 'chat_auto_stop_lift', 'chat_child_decide']) instead[name] = { error: { code: 'PGRST202' } };
  });
  test('the chat and the images go on: list, text, image, opening, turning off', async () => {
    assert.equal((await ask(1, 'chat-send', { friendId: 2, clientId: randomUUID(), body: 'سلام' })).status, 200);
    const sent = await send(1, 2); assert.deepEqual([sent.status, sent.log], [200, '']); const seq = sent.body.message.seq;
    for (const part of ['thumb', 'full']) { const o = await open(2, seq, part); assert.deepEqual([o.status, o.log], [200, '']); }
    const list = await ask(2, 'chat-list'); assert.deepEqual([list.status, list.body.images, 'voice' in list.body, list.log], [200, true, false, '']);
    const page = await ask(2, 'chat-messages', { conversationId: 1 }); assert.equal(page.status, 200); assert.ok(page.body.messages.at(-1).image && !('voiceOff' in page.body));
    assert.equal((await ask(2, 'chat-image-off', { friendId: 1, off: true })).status, 200); refused(await send(1, 2), 403, 'IMAGES_OFF');
    assert.ok(!calls.some((c) => /voice/.test(c)));
  });
  test('the report of an image, and what the admins do with it: as before', async () => {
    await send(1, 2); const r = await ask(2, 'chat-report', { conversationId: 1, seq: 1, reason: 'child_danger' }); assert.deepEqual([r.status, r.log], [200, '']);
    const id = rows('player_reports')[0].id; const list = await as({}, 'GET'); assert.equal(list.status, 200); assert.ok(list.body.reports[0].message.image); assert.equal((await as({ view: 'image', reportId: id }, 'GET')).status, 200);
    assert.equal((await as({ op: 'images-stop', playerId: 1, stopped: true, reason: 'طلب ولي الأمر' })).status, 200); refused(await send(1, 2), 403, 'IMAGES_STOPPED');
    assert.equal((await as({ op: 'images-stop', playerId: 1, stopped: false, reason: 'طلب ولي الأمر' })).status, 200); assert.equal((await send(1, 2)).status, 200);
    assert.equal((await as({ op: 'image-delete', reportId: id })).status, 200); assert.equal((await as({ reportId: id, status: 'reviewed' })).status, 200); assert.equal(rows('player_reports')[0].status, 'reviewed');
  });
  test('and the night cleanup deletes as before', async () => {
    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts'); await send(1, 2);
    const p = rows('players').find((x) => x.id === 1)!; p.deletedAt = ago(5 * DAY); p.scheduledDeleteAt = ago(DAY); assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, [1]);
  });
});

describe('row 17 is not there: the voice is hidden, whatever SQL has run', () => {
  test('the server: nothing names it, and every way in is refused before the database and the bucket', async () => {
    assert.ok(!rows('system_settings').some((r) => r.id === 17)); const { readVoiceVisible, readImagesVisible } = await import('../api/_lib/chatSwitches.ts'); assert.deepEqual([await readVoiceVisible(db), await readImagesVisible(db)], [false, true]);
    const list = (await ask(1, 'chat-list')).body; assert.equal(list.images, true); assert.ok(!('voice' in list) && !('voiceOffIds' in list)); calls = []; b2 = [];
    const voice = webm({ seconds: 3 }).toString('base64');
    for (const r of [await ask(1, 'chat-voice-send', { friendId: 2, clientId: randomUUID(), voice, bars: '0'.repeat(40) }), await ask(1, 'chat-voice-send', { groupId: 1, clientId: randomUUID(), voice, bars: '0'.repeat(40) }), await ask(2, 'chat-voice', { conversationId: 1, seq: 1 }), await ask(2, 'chat-voice-off', { friendId: 1, off: true })]) refused(r, 403, 'CHAT_VOICE_HIDDEN');
    assert.deepEqual([calls, b2], [[], []]); nothingLeft();
  });
});
