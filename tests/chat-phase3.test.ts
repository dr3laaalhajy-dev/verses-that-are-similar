/**
 * Chat between friends, phase 3: reports of a message, blocking, the word filter, the daily deletion
 * and account deletion. Offline, on a small fake database; the functions of 37-chat-safety.sql still
 * have to be tried on matin-test. Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); // made up
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const SQL = read('supabase/hotfix/37-chat-safety.sql');

let tables: Record<string, Row[]> = {};
/** Table or function -> the error code it answers with. */
let failing: Record<string, string> = {};
let rpc: Record<string, (a: any) => any> = {};
const rows = (t: string) => (tables[t] ??= []);

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op = 'select'; private payload: any; private max = Infinity; private head = false;
  constructor(private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  select(_c?: string, o?: any) { this.head = !!o?.head; return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  upsert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  not(c: string, _op: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] <= v); }
  filter() { return this.on(() => false); }
  or(expr: string) {
    const groups = [...expr.matchAll(/and\(([^)]*)\)/g)].map((m) => m[1].split(',').map((c) => c.split('.')));
    return this.on((r) => groups.some((g) => g.every(([c, op, v]) => (String(r[c]) === v) === (op === 'eq'))));
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): any {
    // Until a test has it (SQL 55): the age of nobody is asked
    if (this.table === 'chat_age_confirmations' && !tables[this.table]) return { data: null, error: { code: 'PGRST205' } };
    if (failing[this.table]) return { data: null, error: { code: failing[this.table] } };
    const all = rows(this.table);
    if (this.op === 'insert') {
      const p = this.payload;
      if (this.table === 'player_reports' && p.chat_seq != null
        && all.some((r) => r.reporter_id === p.reporter_id && r.chat_conversation_id === p.chat_conversation_id && r.chat_seq === p.chat_seq)) return { data: null, error: { code: '23505' } };
      all.push({ id: this.table === 'player_reports' ? randomUUID() : all.length + 1, created_at: new Date().toISOString(), revoked_at: null, ...(this.table === 'player_reports' ? { status: 'new', reviewed_at: null } : {}), ...p });
      return { data: [structuredClone(all.at(-1))], error: null };
    }
    const found = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') remove(this.table, found);
    return { data: this.head ? null : structuredClone(found), count: found.length, error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

/** table.column -> what the SQL files say happens when the row it points to is deleted. */
const foreignKeys = ['13-reports-blocks', '34-chat-tables', '37-chat-safety'].flatMap((file) =>
  [...read(`supabase/hotfix/${file}.sql`).matchAll(/CREATE TABLE IF NOT EXISTS public\.(\w+) \(([\s\S]*?)\n\);/g)].flatMap(([, table, body]) =>
    [...body.matchAll(/^\s+(\w+)\s.*REFERENCES public\.(\w+)\(id\)(?: ON DELETE (CASCADE|SET NULL))?/gm)].map(([, column, parent, rule]) => ({ table, column, parent, rule }))));

function remove(table: string, gone: Row[]) {
  tables[table] = rows(table).filter((r) => !gone.includes(r));
  for (const fk of foreignKeys.filter((k) => k.parent === table)) {
    const children = rows(fk.table).filter((r) => gone.some((g) => g.id === r[fk.column]));
    if (fk.rule === 'SET NULL') children.forEach((r) => { r[fk.column] = null; });
    else if (children.length) remove(fk.table, children);
  }
}

const db: any = {
  from: (t: string) => new Query(t),
  rpc: async (name: string, a: any) => (failing[name] ? { data: null, error: { code: failing[name] } } : { data: rpc[name]?.(a) ?? null, error: null }),
  channel: () => ({ send: async () => ({}), subscribe: () => ({}), on() { return this; } }), removeChannel: async () => ({}),
};

let friends: any; let admin: any; let notifications: any;
let S: typeof import('../api/_lib/playerSession.ts');
let K: typeof import('../api/_lib/chatSafety.ts');
let X: typeof import('../api/_lib/chatCrypto.ts');
let W: typeof import('../api/_lib/chatWords.ts');
let jwt: typeof import('../api/_lib/jwt.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  S = await import('../api/_lib/playerSession.ts');
  K = await import('../api/_lib/chatSafety.ts');
  X = await import('../api/_lib/chatCrypto.ts');
  W = await import('../api/_lib/chatWords.ts');
  jwt = await import('../api/_lib/jwt.ts');
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
});

// 1 Alice and 2 Bob are friends and wrote to each other; 3 Carol is outside.
beforeEach(async () => {
  tables = {}; failing = {};
  S.__clearSessionCacheForTests();
  for (const [i, name] of ['Alice', 'Bob', 'Carol'].entries()) {
    rows('players').push({ id: i + 1, name, username: name.toLowerCase(), uniquePlayerId: `MT-000${i + 1}`, isBlocked: false, password: 'secret-hash' });
    token[i + 1] = (await S.issuePlayerSession(i + 1)).token;
  }
  rows('system_settings').push({ id: 12, version_control: { chatVisible: true } });
  rows('friendships').push({ id: 1, user_id: '1', friend_id: '2', status: 'ACCEPTED' });
  rows('chat_conversations').push({ id: 7, player_low: 1, player_high: 2, last_seq: 3 });
  rows('chat_members').push(...[1, 2].map((player_id) => ({ conversation_id: 7, player_id, delivered_seq: 0, read_seq: 0, cleared_seq: 0 })));
  const message = (seq: number, sender_id: number, body: string) => ({ conversation_id: 7, seq, sender_id, client_id: randomUUID(), body, hidden_for_sender: false, hidden_for_recipient: false, created_at: ago((10 - seq) * 60_000) });
  rows('chat_messages').push(message(1, 1, 'أول'), message(2, 2, 'كلام مسيء'), message(3, 2, 'سر آخر'));
  rows('admins').push(
    { id: 1, username: 'f', name: 'F', role: 'FOUNDER', revoked_at: null, token_version: 0 },
    { id: 2, username: 'c', name: 'C', role: 'CO_FOUNDER', canManageUsers: false, permissions: null, revoked_at: null, token_version: 0 },
    { id: 3, username: 'a', name: 'A', role: 'ADMIN', permissions: null, revoked_at: null, token_version: 0 },
    { id: 4, username: 'n', name: 'N', role: 'CO_FOUNDER', canManageUsers: false, permissions: { reports: [] }, revoked_at: null, token_version: 0 },
  );
  rpc = {
    chat_send: ({ p_sender, p_client_id, p_body }) => {
      const again = rows('chat_messages').find((m) => m.client_id === p_client_id);
      if (again) return { ...again, status: 'duplicate' };
      const m = { ...rows('chat_messages')[0], seq: rows('chat_messages').length + 1, sender_id: p_sender, client_id: p_client_id, body: p_body, created_at: new Date().toISOString() };
      rows('chat_messages').push(m);
      return { ...m, status: 'sent' };
    },
  };
});

let logged = '';
async function call(handler: any, method: string, query: Row, body: any, bearer?: string) {
  const res: any = {
    statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  logged = '';
  console.error = console.warn = console.log = (...a: any[]) => { logged += `${a.join(' ')}\n`; };
  try { await handler({ method, query, body, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} }, res); } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body };
}
const act = (as: number, action: string, input: Row = {}) => call(friends, 'POST', {}, { action, ...input }, token[as]);
const report = (as: number, seq: any, input: Row = {}) => act(as, 'chat-report', { conversationId: 7, seq, reason: 'offensive_behavior', ...input });
const asAdmin = (id: number, query: Row = {}) => call(admin, 'GET', { action: 'reports', ...query }, undefined, jwt.signAdminToken({ adminId: id, role: rows('admins')[id - 1].role, tv: 0 }, '1h'));

describe('reporting a message', () => {
  test('the copy is the saved message, whatever the device says', async () => {
    const r = await report(1, 2, { note: ' تعليق ', body: 'مزور', chat_body: 'مزور', message: 'مزور', reported_id: 3, reporter_id: 3, playerId: 3 });
    assert.deepEqual([r.status, r.body.success], [200, true]);
    const [saved] = rows('player_reports');
    assert.deepEqual([saved.reporter_id, saved.reported_id, saved.reason, saved.note, saved.chat_conversation_id, saved.chat_seq, X.openChat(saved.chat_body, 2), saved.chat_sent_at],
      [1, 2, 'offensive_behavior', 'تعليق', 7, 2, 'كلام مسيء', rows('chat_messages')[1].created_at]);
    assert.ok(!JSON.stringify(rows('player_reports')).includes('مزور'));
  });

  test('a verse and a forwarded message are copied in words, without the form they are kept in', async () => {
    const put = (seq: number, opened: string) => { rows('chat_messages').find((m) => m.seq === seq)!.body = X.sealChat(opened, 2); };
    put(2, '\u0001m1;f;a=2:255\u0001'); put(3, '\u0001m1;f\u0001كلام مسيء');
    assert.deepEqual([(await report(1, 2)).status, (await report(1, 3)).status], [200, 200]);
    assert.deepEqual(rows('player_reports').map((r) => X.openChat(r.chat_body, 2)), ['آية سورة البقرة رقم 255', 'كلام مسيء']);
  });

  test('its own limit: once for each message, apart from the 24 hours of the player', async () => {
    const player = () => act(1, 'report-player', { playerId: 2, reason: 'cheating' });
    assert.equal((await report(1, 2)).status, 200);
    const again = await report(1, 2);
    assert.deepEqual([again.status, again.body.error], [409, 'أبلغت عن هذه الرسالة من قبل']);
    assert.equal((await report(1, 3)).status, 200);
    assert.equal((await player()).status, 200, 'message reports do not use up the report of the player');
    assert.equal((await player()).status, 409);
    assert.equal(rows('player_reports').length, 3);
  });

  test('refused: outsiders, own, hidden, cleared, too old or unknown messages, bad reasons and notes', async () => {
    assert.equal((await report(3, 2)).status, 404);
    assert.equal((await report(1, 1)).status, 400);
    for (const seq of [99, 0, 'x', undefined]) assert.ok([400, 404].includes((await report(1, seq)).status));
    assert.equal((await report(1, 2, { reason: 'spam' })).status, 400);
    assert.equal((await report(1, 2, { note: 'x'.repeat(201) })).status, 400);
    const m = rows('chat_messages')[1];
    m.hidden_for_recipient = true; assert.equal((await report(1, 2)).status, 404);
    m.hidden_for_recipient = false; m.created_at = ago(61 * DAY); assert.equal((await report(1, 2)).status, 404);
    rows('chat_members')[0].cleared_seq = 3; assert.equal((await report(1, 3)).status, 404);
    assert.equal(rows('player_reports').length, 0);
  });

  test('works after the block, and even when the sender deleted it on their side', async () => {
    rows('chat_messages')[1].hidden_for_sender = true;
    await act(1, 'block-player', { playerId: 2 });
    assert.equal((await report(1, 2)).status, 200);
  });

  test('before SQL 37: refused, never saved without the copy; reporting the player still works', async () => {
    failing.player_reports = 'PGRST204';
    assert.equal((await report(1, 2)).status, 503);
    assert.ok(!logged.includes('كلام مسيء'));
    failing = {};
    assert.equal((await act(1, 'report-player', { playerId: 2, reason: 'other' })).status, 200);
  });

  test('my reports: marked as about a message, without the text or its place', async () => {
    await report(1, 2);
    const r = await call(friends, 'GET', { action: 'my-reports' }, undefined, token[1]);
    assert.equal(r.body.reports[0].aboutMessage, true);
    assert.ok(!/كلام مسيء|chat_|conversation/.test(JSON.stringify(r.body)));
  });
});

describe('blocking from the conversation', () => {
  test('from the profile: the friendship ends, both can still read, neither can write', async () => {
    const page = (as: number) => call(friends, 'GET', { action: 'chat-messages', conversationId: '7' }, undefined, token[as]);
    assert.equal((await page(1)).body.canSend, true);
    assert.equal((await act(1, 'block-player', { playerId: 2 })).status, 200);
    assert.deepEqual([rows('friendships').length, rows('chat_messages').length], [0, 3]);
    const [mine, theirs] = [await page(1), await page(2)];
    for (const r of [mine, theirs]) assert.deepEqual([r.status, r.body.messages.length, r.body.canSend], [200, 3, false]);
    assert.ok(!/block|حظر/i.test(JSON.stringify(theirs.body)), 'the other is not told why');
  });
});

describe('the word filter', () => {
  const send = (body: string, clientId = randomUUID()) => act(1, 'chat-send', { friendId: 2, clientId, body });

  test('the message is sent, the sender is warned, the admins get everything but the text', async () => {
    const r = await send('يا غبي تعال');
    assert.deepEqual([r.status, r.body.message.body, r.body.warning], [200, 'يا غبي تعال', 'insult']);
    const [w] = rows('chat_word_warnings');
    assert.deepEqual([w.sender_id, w.recipient_id, w.kind], [1, 2, 'insult']);
    assert.deepEqual(Object.keys(w).sort(), ['created_at', 'id', 'kind', 'recipient_id', 'revoked_at', 'sender_id'], 'revoked_at comes from the fake');
    assert.equal(rows('players')[0].isBlocked, false);
    const clean = await send('السلام عليكم');
    assert.ok(!('warning' in clean.body));
    assert.equal(rows('chat_word_warnings').length, 1);
  });

  test('a forwarded message goes through the filter as well', async () => {
    rows('chat_messages')[1].body = X.sealChat('يا غبي تعال', 2);
    const r = await act(1, 'chat-forward', { conversationId: 7, seq: 2, to: [{ friendId: 2, clientId: randomUUID() }] });
    assert.deepEqual([r.status, r.body.results[0].ok, r.body.results[0].warning], [200, true, 'insult']);
    assert.deepEqual(rows('chat_word_warnings').map((w) => [w.sender_id, w.recipient_id, w.kind]), [[1, 2, 'insult']], 'who forwards it is the one warned');
  });

  test('sent again after a lost answer: warned, recorded once', async () => {
    const id = randomUUID();
    await send('يا غبي', id);
    assert.equal((await send('يا غبي', id)).body.warning, 'insult');
    assert.equal(rows('chat_word_warnings').length, 1);
  });

  test('a warning that cannot be saved never stops the message', async () => {
    failing.chat_word_warnings = 'PGRST205';
    const r = await send('يا غبي');
    assert.deepEqual([r.status, r.body.warning], [200, 'insult']);
    assert.ok(!logged.includes('غبي'));
  });

  test('spellings of a listed word match; parts of words and clean words do not', () => {
    for (const s of ['يا كلب', 'يَا كَلْبُ', 'يا كلللللب', 'يا كـــلب!', 'ويا كلب', 'انت، يا كلب؟', 'يا\nكلب', 'FUCK you', 'يا غبيّة', 'أولاد الكلب']) assert.ok(W.chatWordKind(s), s);
    for (const s of ['كلب', 'كمثل الحمار يحمل أسفارا', 'لحم الخنزير', 'ولا تقربوا الزنا', 'وكلبهم باسط ذراعيه', 'يا كلبي الصغير', 'Sussex', 'classic', '']) assert.equal(W.chatWordKind(s), null, s);
    assert.equal(W.chatWordKind('راح أقتلك'), 'threat');
  });

  test('no explanation of any verse is warned about, and every kind has a name for the admins', async () => {
    const strings = (v: any): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
    const tafsir = strings(JSON.parse(read('src/data/quran/tafseer_muyassar.json')));
    assert.ok(tafsir.length > 6000);
    assert.deepEqual(tafsir.filter(W.chatWordKind), []);
    const { WARNING_KIND_LABELS } = await import('../src/components/Admin/ChatWarnings.tsx');
    assert.deepEqual(Object.keys(WARNING_KIND_LABELS).sort(), Object.keys(W.CHAT_WORDS).sort());
    for (const kind of Object.keys(W.CHAT_WORDS)) assert.match(kind, /^[a-z_]{1,30}$/, 'the check of SQL 37');
  });
});

describe('the admins', () => {
  test('see the reported message only, and only the roles that have the section', async () => {
    await report(1, 2);
    await act(1, 'report-player', { playerId: 2, reason: 'cheating' });
    for (const id of [1, 2]) {
      const { reports } = (await asAdmin(id)).body;
      assert.deepEqual(reports.map((r: any) => r.message?.body), ['كلام مسيء', undefined]);
      assert.ok(!/سر آخر|chat_|conversation/i.test(JSON.stringify(reports)));
    }
    assert.ok(!JSON.stringify((await asAdmin(3)).body).includes('كلام مسيء'), 'a plain ADMIN');
    assert.equal((await asAdmin(4)).status, 403);
  });

  test('the warnings: a count for each player, then who, when and what kind', async () => {
    rows('chat_word_warnings').push({ sender_id: 1, recipient_id: 2, kind: 'insult', created_at: 't1' }, { sender_id: 1, recipient_id: null, kind: 'threat', created_at: 't2' });
    rpc.chat_warning_counts = () => [{ sender_id: 1, total: 2, kinds: { insult: 1, threat: 1 }, last_at: 't2' }, { sender_id: 99, total: 1, kinds: {}, last_at: 't' }];
    const list = (await asAdmin(2, { view: 'chat-warnings' })).body;
    assert.deepEqual(list, { available: true, players: [{ player: { id: 1, name: 'Alice', username: 'alice', isBlocked: false }, total: 2, kinds: { insult: 1, threat: 1 }, lastAt: 't2' }] });
    const { events } = (await asAdmin(1, { view: 'chat-warnings', playerId: '1' })).body;
    assert.deepEqual(events.map((e: any) => [e.kind, e.at, e.recipient?.name]), [['insult', 't1', 'Bob'], ['threat', 't2', undefined]]);
    for (const id of [3, 4]) assert.equal((await asAdmin(id, { view: 'chat-warnings' })).status, 403);
    failing.chat_warning_counts = 'PGRST202';
    assert.deepEqual((await asAdmin(1, { view: 'chat-warnings' })).body, { available: false, players: [] });
  });

  test('no route of the admins touches the conversations', () => {
    for (const file of ['api/admin.ts', ...readdirSync(new URL('../api/_lib/', import.meta.url)).filter((n) => /^admin/.test(n)).map((n) => `api/_lib/${n}`)]) {
      assert.doesNotMatch(read(file), /chat_messages|chat_conversations|chat_members|chat_list/, file);
    }
    assert.doesNotMatch(read('api/_lib/chatSafety.ts'), /from\('chat_(messages|conversations|members)'\)/);
  });

  test('the card shows the message as plain text, or that its copy is gone', async () => {
    const { ReportCard } = await import('../src/components/Admin/ReportsPanel.tsx');
    const card = (message: any) => renderToStaticMarkup(React.createElement(ReportCard, {
      report: { id: 'x', reason: 'other', note: null, status: 'new', createdAt: '', reviewedAt: null, reporter: null, reported: null, message }, canManageUsers: false, busy: false, onReply() {}, onBlock() {},
    } as any));
    assert.ok(card({ body: '<b>x</b>', sentAt: null }).includes('&lt;b&gt;x&lt;/b&gt;'));
    assert.match(card({ body: null, sentAt: null }), /حُذفت نسخة الرسالة/);
    assert.ok(!card(undefined).includes('data-reported-message'));
  });
});

describe('the daily deletion', () => {
  const cron = () => call(notifications, 'GET', { job: 'cleanup-deleted' }, undefined, process.env.CRON_SECRET);

  test('batches until nothing is left; copies and warnings after six months', async () => {
    const left = [1000, 1000, 12]; const asked: any[] = [];
    rpc.chat_purge_old = (a) => { asked.push(a); return left.shift(); };
    const copy = (reviewed_at: string | null) => ({ id: randomUUID(), chat_seq: 1, chat_body: 'نسخة', reviewed_at, status: 'reviewed' });
    rows('player_reports').push(copy(ago(190 * DAY)), copy(ago(170 * DAY)), copy(null));
    rows('chat_word_warnings').push({ created_at: ago(190 * DAY) }, { created_at: ago(170 * DAY) });
    rows('chat_deleted_texts').push({ seq: 1, deleted_at: ago(3 * DAY + 1000) }, { seq: 2, deleted_at: ago(3 * DAY - 60_000) });
    assert.deepEqual(await K.purgeOldChat(db), { messages: 2012, failed: [] });
    assert.deepEqual(asked, Array(3).fill({ p_limit: 1000 }));
    assert.deepEqual(rows('player_reports').map((r) => r.chat_body), [null, 'نسخة', 'نسخة'], 'the report itself stays');
    assert.equal(rows('chat_word_warnings').length, 1);
    // About a child: a true violation a year from the report, whenever it was reviewed. Not true: as the others
    const child = (status: string, reported: number, reviewed: number) => ({ ...copy(ago(reviewed * DAY)), reason: 'child_danger', status, created_at: ago(reported * DAY) });
    tables.player_reports = [child('reviewed', 350, 340), child('reviewed', 370, 20), child('dismissed', 200, 190), child('dismissed', 200, 100), { ...child('new', 380, 0), reviewed_at: null }];
    rpc.chat_purge_old = () => 0; await K.purgeOldChat(db); assert.deepEqual(rows('player_reports').map((r) => r.chat_body !== null), [true, false, false, true, true]);
    assert.deepEqual(rows('chat_deleted_texts').map((r) => r.seq), [2]);
  });

  test('the texts deleted for both: one file touches their table, and the browser has no right to it', () => {
    const files = ['api', 'api/_lib', 'src/lib'].flatMap((dir) => readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((n) => n.endsWith('.ts')).map((n) => `${dir}/${n}`));
    assert.deepEqual(files.filter((f) => read(f).includes('chat_deleted_texts')), ['api/_lib/chatSafety.ts']);
    assert.deepEqual(files.filter((f) => /\bdeletedText\(/.test(read(f))).sort(), ['api/_lib/chat.ts', 'api/_lib/chatSafety.ts']);
    const sql = read('supabase/hotfix/41-chat-deleted-evidence.sql').replace(/--.*$/gm, '');
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /REVOKE ALL ON public\.chat_deleted_texts FROM PUBLIC, anon, authenticated;/);
    assert.deepEqual([...sql.matchAll(/^GRANT .* TO (\w+);/gm)].map((m) => m[1]), ['service_role']);
    assert.doesNotMatch(sql, /FUNCTION|DROP|CREATE POLICY|ALTER PUBLICATION|\bUPDATE public|\bplayers\b/);
  });

  test('part of cleanup-deleted; its failure and the rest\'s do not touch each other', async () => {
    rpc.chat_purge_old = () => 5;
    rows('players')[2].scheduledDeleteAt = ago(DAY);
    failing = { chat_purge_old: '57014', player_reports: '57014' };
    let r = await cron();
    assert.deepEqual([r.status, r.body.purgedCount, r.body.chat], [200, 1, { messages: 0, failed: ['reports', 'messages'] }]);
    failing = {};
    r = await cron();
    assert.deepEqual(r.body.chat, { messages: 5, failed: [] });
    let purged = 0;
    rpc.chat_purge_old = () => { purged += 1; return 0; };
    failing = { players: '57014', system_settings: '57014', player_token_warnings: '57014' };
    await cron();
    assert.equal(purged, 1);
  });

  test('the SQL: two months are inside the function, in batches, for the server only', async () => {
    const { CHAT_RETENTION_DAYS } = await import('../api/_lib/chat.ts');
    assert.ok(SQL.includes(`created_at < now() - interval '${CHAT_RETENTION_DAYS} days'`));
    assert.match(SQL, /FUNCTION public\.chat_purge_old\(p_limit integer\)/);
    assert.match(SQL, /limit least\(greatest\(coalesce\(p_limit, 0\), 0\), 5000\)\s+for update skip locked/);
    for (const f of ['chat_purge_old', 'chat_warning_counts']) assert.ok(SQL.includes(`REVOKE ALL ON FUNCTION public.${f}(integer) FROM PUBLIC, anon, authenticated;`));
    assert.match(SQL, /ALTER TABLE public\.chat_word_warnings ENABLE ROW LEVEL SECURITY/);
    assert.match(SQL, /REVOKE ALL ON public\.chat_word_warnings FROM PUBLIC, anon, authenticated;/);
    assert.match(SQL, /UNIQUE INDEX[\s\S]{0,80}\(reporter_id, chat_conversation_id, chat_seq\)/);
    const table = SQL.match(/CREATE TABLE IF NOT EXISTS public\.chat_word_warnings \(([\s\S]*?)\n\);/)![1];
    assert.doesNotMatch(table, /body|text_|message/, 'no column for the text');
  });
});

describe('deleting an account', () => {
  test('its conversations and messages go on both sides; others stay', async () => {
    const chatKeys = foreignKeys.filter((k) => k.table.startsWith('chat_'));
    assert.equal(chatKeys.length, 9);
    assert.deepEqual(chatKeys.filter((k) => k.rule !== 'CASCADE').map((k) => `${k.table}.${k.column}`), ['chat_word_warnings.recipient_id']);

    rows('chat_conversations').push({ id: 8, player_low: 1, player_high: 3, last_seq: 1 });
    rows('chat_members').push({ conversation_id: 8, player_id: 1 }, { conversation_id: 8, player_id: 3 });
    rows('chat_messages').push({ conversation_id: 8, seq: 1, sender_id: 3, body: 'تبقى' });
    rows('chat_settings').push({ player_id: 1 }, { player_id: 2 });
    rows('chat_word_warnings').push({ id: 1, sender_id: 2, recipient_id: 1, kind: 'insult' }, { id: 2, sender_id: 1, recipient_id: 2, kind: 'insult' });
    await report(1, 2);
    rows('players')[1].scheduledDeleteAt = ago(1000);

    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts');
    assert.deepEqual((await purgeExpiredPendingDeletions(db)).purgedIds, [2]);
    assert.deepEqual(rows('chat_conversations').map((c) => c.id), [8]);
    assert.deepEqual(rows('chat_messages').map((m) => m.body), ['تبقى']);
    assert.deepEqual(rows('chat_members').map((m) => m.conversation_id), [8, 8]);
    assert.deepEqual(rows('chat_settings').map((s) => s.player_id), [1]);
    assert.deepEqual(rows('chat_word_warnings').map((w) => [w.sender_id, w.recipient_id]), [[1, null]]);
    assert.equal(rows('player_reports').length, 0, 'and the copies of their messages');
  });

  test('during the three days of regret nothing is deleted', async () => {
    rows('players')[1].scheduledDeleteAt = ago(-DAY);
    const { purgeExpiredPendingDeletions } = await import('../api/_lib/scheduledDeletion.ts');
    await purgeExpiredPendingDeletions(db);
    assert.equal(rows('chat_messages').length, 3);
  });
});
