/**
 * The support conversation (api/_lib/support.ts, supportAdmin.ts, SQL 42).
 * Offline: a fake database. Its support_* functions follow 42-support-chat.sql in plain JavaScript, so these
 * tests check the routes; the SQL itself still has to be tried on matin-test.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { firstName, shownAdminName } from '../api/_lib/supportText.ts';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { can, cleanPermissions, sectionsOf, withoutTickOnly } from '../api/_lib/adminPermissions.ts';
import { createSupportStore, isSupportRoute } from '../src/lib/supportStore.ts';
import { isAdminSupportRoute } from '../src/lib/adminSection.ts';
import { getNotificationTargetRoute } from '../src/lib/notificationRouting.ts';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
process.env.CHAT_ENCRYPTION_KEY = 'cd'.repeat(32); // made up
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op = 'select'; private payload: any; private max = Infinity; private sort: [string, boolean] | null = null;
  constructor(private db: FakeDb, private table: string) {}
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  private columns = '';
  select(columns = '') { this.columns = columns; return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  upsert(p: any, o: { onConflict: string }) {
    this.db.tables[this.table] = this.db.rows(this.table).filter((r) => r[o.onConflict] !== p[o.onConflict]);
    return this.insert({ created_at: ago(0), ...p });
  }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  not(c: string, _op: string, v: any) { return this.on((r) => (r[c] ?? null) !== v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  gt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] > v); }
  lt(c: string, v: any) { return this.on((r) => r[c] != null && r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] != null && r[c] <= v); }
  order(c: string, o?: any) { this.sort = [c, o?.ascending !== false]; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: any; error: any } {
    // The list only: the check of the admin's own token reads one row
    if (this.table === 'admins' && this.db.admins && !this.columns.includes('token_version')) return this.db.admins(this.columns);
    if (this.db.failing.has(this.table)) return { data: null, error: { code: '42P01' } };
    const rows = this.db.rows(this.table);
    if (this.op === 'insert') {
      if (this.table === 'support_ratings' && rows.some((r) => r.ticket_id === this.payload.ticket_id)) return { data: null, error: { code: '23505' } };
      const row = { id: rows.length + 1, created_at: ago(0), ...this.payload };
      rows.push(row);
      return { data: [structuredClone(row)], error: null };
    }
    let found = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update' && this.payload.rating_note) assert.match(this.payload.rating_note, SEALED);
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') {
      this.db.tables[this.table] = rows.filter((r) => !found.includes(r));
      if (this.table === 'support_tickets') {
        const gone = found.map((t) => t.id);
        this.db.tables.support_messages = this.db.rows('support_messages').filter((m) => !gone.includes(m.ticket_id)); // CASCADE
        this.db.rows('support_ratings').forEach((r) => { if (gone.includes(r.ticket_id)) r.ticket_id = null; }); // SET NULL
      }
    }
    if (this.sort) { const [c, up] = this.sort; found = [...found].sort((a, b) => (a[c] < b[c] ? -1 : 1) * (up ? 1 : -1)); }
    return { data: structuredClone(found.slice(0, this.max)), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}

/** The two CHECKs of SQL 42, read from the file itself. */
const CHECKS = [...read('supabase/hotfix/42-support-chat.sql').matchAll(/_sealed CHECK \(.*?~ '([^']+)'\)/g)].map((m) => m[1]);
const SEALED = new RegExp(CHECKS[0]);

class FakeDb {
  tables: Record<string, Row[]> = {};
  failing = new Set<string>();
  /** What support_requeue was given. */
  requeues: number[][] = [];
  /** The answer to a read of the admins, in place of the real one. */
  admins: ((columns: string) => { data: any; error: any }) | null = null;
  rows(t: string) { return (this.tables[t] ??= []); }
  from(t: string) { return new Query(this, t); }
  async rpc(name: string, a: any): Promise<{ data: any; error: any }> {
    if (this.failing.has('support_tickets')) return { data: null, error: { code: 'PGRST202' } };
    return { data: structuredClone((this as any)[name](a)), error: null };
  }
  private ticket(id: number) { return this.rows('support_tickets').find((t) => t.id === id); }
  private add(t: Row, m: Row) {
    t.last_seq += 1; t.last_message_at = ago(0);
    assert.match(m.body, SEALED); // the CHECK of SQL 42
    this.rows('support_messages').push({ ticket_id: t.id, seq: t.last_seq, admin_name: null, automatic: false, created_at: ago(0), ...m });
  }
  private release(t: Row) {
    Object.assign(t, { status: 'waiting', admin_id: null, admin_name: null, accepted_at: null, admin_first_at: null, admin_open_until: null, requeued_at: ago(0) });
  }
  support_open({ p_player, p_client_id, p_body }: any) {
    if (this.rows('support_blocks').some((b) => b.player_id === p_player)) return { status: 'blocked' };
    const mine = this.rows('support_tickets').filter((t) => t.player_id === p_player);
    const open = mine.find((t) => t.status !== 'closed');
    if (open) return { status: 'exists', ticket_id: open.id };
    const closed = mine.map((t) => t.closed_at).sort().at(-1);
    if (closed > ago(5 * MIN)) return { status: 'cooldown', retry_at: new Date(Date.parse(closed) + 5 * MIN).toISOString() };
    const t: Row = {
      id: this.rows('support_tickets').length + 1, player_id: p_player, status: 'waiting', admin_id: null, admin_name: null, accepted_at: null, admin_first_at: null,
      requeued_at: null, barred_admin_id: null, barred_until: null, last_seq: 0, player_read_seq: 1, admin_read_seq: 0, player_open_until: null, admin_open_until: null,
      created_at: ago(0), closed_at: null, closed_by: null, rating_note: null,
    };
    this.rows('support_tickets').push(t);
    this.add(t, { sender: 'player', client_id: p_client_id, body: p_body });
    return { status: 'opened', ticket_id: t.id };
  }
  support_accept({ p_ticket, p_admin, p_admin_name, p_client_id, p_body }: any) {
    const t = this.ticket(p_ticket);
    if (!t) return { status: 'not_found' };
    if (t.status !== 'waiting') return { status: t.status === 'closed' ? 'closed' : t.admin_id === p_admin ? 'mine' : 'taken' };
    if (t.barred_admin_id === p_admin && t.barred_until > ago(0)) return { status: 'barred' };
    Object.assign(t, { status: 'active', admin_id: p_admin, admin_name: p_admin_name, accepted_at: ago(0), admin_first_at: null, admin_read_seq: 0 });
    this.add(t, { sender: 'admin', admin_name: p_admin_name, automatic: true, client_id: p_client_id, body: p_body });
    return { status: 'accepted', player_id: t.player_id };
  }
  support_send({ p_ticket, p_side, p_actor, p_client_id, p_body }: any) {
    const t = this.ticket(p_ticket);
    if (!t || (p_side === 'player' && t.player_id !== p_actor)) return { status: 'not_found' };
    if (p_side === 'admin' && t.admin_id !== p_actor) return { status: 'not_yours' };
    const all = this.rows('support_messages').filter((m) => m.ticket_id === p_ticket && m.sender === p_side);
    const again = all.find((m) => m.client_id === p_client_id);
    if (again) return { status: 'duplicate', seq: again.seq, created_at: again.created_at };
    if (t.status !== 'active') return { status: 'not_active' };
    if (p_side === 'admin' && !t.admin_first_at && t.accepted_at <= ago(15 * MIN)) return { status: 'expired' };
    if (p_side === 'player' && all.filter((m) => m.created_at > ago(MIN)).length >= 10) return { status: 'rate_limited' };
    this.add(t, { sender: p_side, admin_name: p_side === 'admin' ? t.admin_name : null, client_id: p_client_id, body: p_body });
    if (p_side === 'admin') t.admin_first_at ??= ago(0);
    t[`${p_side}_read_seq`] = t.last_seq;
    return { status: 'sent', seq: t.last_seq, created_at: ago(0) };
  }
  support_switch({ p_ticket, p_player }: any) {
    const t = this.ticket(p_ticket);
    if (!t || t.player_id !== p_player) return { status: 'not_found' };
    if (t.status !== 'active') return { status: 'not_active' };
    if (Date.parse(t.admin_first_at ?? ago(0)) < Date.parse(t.accepted_at) + 5 * MIN) return { status: 'too_early' };
    const admin_id = t.admin_id;
    this.release(t);
    Object.assign(t, { barred_admin_id: admin_id, barred_until: ago(-30 * MIN) });
    return { status: 'released', admin_id };
  }
  support_requeue({ p_allowed }: any) {
    this.requeues.push(p_allowed);
    return this.rows('support_tickets').filter((t) => t.status === 'active').flatMap((t) => {
      const left = t.admin_id === null || !p_allowed.includes(t.admin_id);
      if (!left && (t.admin_first_at || t.accepted_at > ago(15 * MIN))) return [];
      const row = { ticket_id: t.id, player_id: t.player_id, admin_id: t.admin_id, reason: left ? 'left' : 'silent' };
      this.release(t);
      return [row];
    });
  }
  support_stats() {
    const ids = [...new Set(this.rows('support_tickets').map((t) => t.admin_id).filter(Boolean))];
    return ids.map((admin_id) => {
      const ratings = this.rows('support_ratings').filter((r) => r.admin_id === admin_id);
      const stars = ratings.filter((r) => r.stars !== null);
      return {
        admin_id, conversations: this.rows('support_tickets').filter((t) => t.admin_id === admin_id).length, ratings: ratings.length,
        stars_avg: stars.length ? stars.reduce((n, r) => n + r.stars, 0) / stars.length : null,
        solved_yes: ratings.filter((r) => r.solved === true).length, solved_answers: ratings.filter((r) => r.solved !== null).length,
      };
    });
  }
}

let db = new FakeDb();
const proxyDb: any = {
  from: (t: string) => db.from(t), rpc: (n: string, a: any) => db.rpc(n, a),
  channel: () => ({ send: async () => {}, subscribe: () => ({}) }), removeChannel: async () => ({}),
};
let pushes: Row[] = [];
let friends: any; let admin: any;
let P: typeof import('../api/_lib/support.ts');
let S: typeof import('../api/_lib/playerSession.ts');
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async (p: any) => { pushes.push(p); } } });
  P = await import('../api/_lib/support.ts');
  S = await import('../api/_lib/playerSession.ts');
  friends = (await import('../api/friends.ts')).default;
  admin = (await import('../api/admin.ts')).default;
});

const show = (value: any) => { db.tables.system_settings = [{ id: 13, version_control: { supportVisible: value } }]; };
const BOTH = { support: ['view', 'handle'] };
// Players 1 and 2. Admins: 10 the founder (player 5), 20 and 30 with the support, 40 a co-founder without it, 50 sees only.
const ROLE: Record<number, string> = { 10: 'FOUNDER', 20: 'ADMIN', 30: 'CO_FOUNDER', 40: 'CO_FOUNDER', 50: 'ADMIN' };
beforeEach(async () => {
  db = new FakeDb();
  pushes = [];
  S.__clearSessionCacheForTests();
  for (const id of [1, 2, 5, 6, 7, 8, 9]) db.rows('players').push({ id, name: `لاعب ${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false });
  for (const id of [1, 2, 6]) token[id] = (await S.issuePlayerSession(id)).token;
  const person = (id: number, player_id: number, permissions: any) => ({
    id, role: ROLE[id], username: `player-${player_id}`, name: `الاسم الحقيقي ${id}`, player_id, permissions, canManageUsers: id === 40, revoked_at: null, token_version: 0,
  });
  db.rows('admins').push(person(10, 5, null), person(20, 6, BOTH), person(30, 7, BOTH), person(40, 8, null), person(50, 9, { support: ['view'] }));
  for (const [id, name] of [[5, 'علاء الحاجي'], [6, 'سالم أحمد'], [7, 'ليلى']] as const) db.rows('players').find((p) => p.id === id)!.name = name;
  show(true);
});

async function run(handler: any, method: string, headers: Row, action: string, input: Row) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  const saved = { error: console.error, warn: console.warn, log: console.log };
  const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try {
    await handler({
      method, headers, query: method === 'GET' ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : { action },
      body: method === 'GET' ? undefined : { action, ...input },
    }, res);
  } finally { Object.assign(console, saved); }
  return { status: res.statusCode, body: res.body, log: lines.join('\n') };
}
const player = (as: number | null, action: string, input: Row = {}) => run(
  friends, ['support-state', 'support-messages'].includes(action) ? 'GET' : 'POST', as ? { authorization: `Bearer ${token[as]}` } : {}, action, input,
);
const boss = (as: number, method: 'GET' | 'POST', input: Row) => run(admin, method, { authorization: `Bearer ${signAdminToken({ adminId: as, role: ROLE[as], tv: 0 }, '1h')}` }, 'support', input);
const PROBLEM = 'لم تُحسب نقاطي بعد التحدي';
const open = (as = 1) => player(as, 'support-open', { clientId: randomUUID(), body: PROBLEM });
const accept = (as = 20, ticketId = 1) => boss(as, 'POST', { op: 'accept', ticketId });
const say = (as: number, body: string, ticketId = 1) => player(as, 'support-send', { ticketId, clientId: randomUUID(), body });
const answer = (as: number, body: string, ticketId = 1) => boss(as, 'POST', { op: 'send', ticketId, clientId: randomUUID(), body });
const T = () => db.rows('support_tickets')[0];
const accepted = async (minutes: number) => { await open(); await accept(); T().accepted_at = ago(minutes * MIN); pushes = []; db.tables.notifications = []; };

describe('the player', () => {
  const EVERY: Record<string, Row> = {
    'support-state': {}, 'support-messages': { ticketId: 1 }, 'support-open': { clientId: randomUUID(), body: PROBLEM }, 'support-send': { ticketId: 1, clientId: randomUUID(), body: 'x' },
    'support-switch': { ticketId: 1 }, 'support-close': { ticketId: 1 }, 'support-rate': { ticketId: 1, stars: 5 },
  };
  test('hidden by default, with a switch of its own; no token: refused; no key: stopped', async () => {
    await open();
    for (const hide of [() => { db.tables.system_settings = [{ id: 12, version_control: { chatVisible: true } }]; }, () => show(false), () => show('true')]) {
      hide();
      for (const [action, input] of Object.entries(EVERY)) assert.deepEqual([(await player(1, action, input)).body.code], ['SUPPORT_HIDDEN'], action);
    }
    show(true);
    for (const [action, input] of Object.entries(EVERY)) assert.equal((await player(null, action, input)).status, 401, action);
    const key = process.env.CHAT_ENCRYPTION_KEY;
    delete process.env.CHAT_ENCRYPTION_KEY;
    try {
      assert.equal((await player(1, 'support-state')).status, 503);
      assert.equal((await boss(10, 'GET', { view: 'list' })).status, 503);
    } finally { process.env.CHAT_ENCRYPTION_KEY = key; }
  });

  test('the problem comes first, within its limits; one open request; a short wait after closing; the block', async () => {
    assert.equal((await player(1, 'support-state')).body.ticket, null);
    for (const body of ['', 'قصير', '   قصير     ', 'ا'.repeat(1001), 5]) assert.equal((await player(1, 'support-open', { clientId: randomUUID(), body })).status, 400);
    assert.equal(db.rows('support_tickets').length, 0);
    assert.equal((await open()).status, 200);
    assert.deepEqual([(await open()).body.code, db.rows('support_tickets').length], ['SUPPORT_EXISTS', 1]);
    await player(1, 'support-close', { ticketId: 1 });
    const early = await open();
    assert.deepEqual([early.status, early.body.code], [429, 'SUPPORT_COOLDOWN']);
    assert.ok(Date.parse((await player(1, 'support-state')).body.retryAt) > Date.now());
    T().closed_at = ago(6 * MIN);
    assert.equal((await open()).status, 200);
    assert.equal((await boss(20, 'POST', { op: 'block', playerId: 2, blocked: true })).status, 403);
    assert.equal((await boss(10, 'POST', { op: 'block', playerId: 2, blocked: true })).status, 200);
    assert.deepEqual([(await open(2)).status, (await player(2, 'support-state')).body.blocked], [403, true]);
    await boss(10, 'POST', { op: 'block', playerId: 2, blocked: false });
    assert.equal((await open(2)).status, 200);
  });

  test('without an open request nothing can be sent, switched or read', async () => {
    for (const [action, input] of Object.entries(EVERY)) {
      if (action === 'support-state' || action === 'support-open') continue;
      assert.equal((await player(1, action, input)).status, 404, action);
    }
    await open();
    assert.equal((await say(1, 'هل من أحد')).status, 409); // waiting: nobody accepted yet
    await player(1, 'support-close', { ticketId: 1 });
    assert.equal((await say(1, 'هل من أحد')).status, 409);
    assert.equal(db.rows('support_messages').length, 1);
  });

  test('another player\'s conversation does not exist: 404 on every route, and nothing changes', async () => {
    await accepted(6);
    const before = structuredClone(db.tables.support_tickets);
    for (const [action, input] of Object.entries(EVERY)) {
      if (action === 'support-state' || action === 'support-open') continue;
      const other = await player(2, action, input);
      const none = await player(2, action, { ...input, ticketId: 999 });
      assert.deepEqual([other.status, other.body], [404, none.body], action);
    }
    assert.equal((await player(2, 'support-state')).body.ticket, null);
    assert.deepEqual(db.tables.support_tickets, before);
  });

  test('the texts are encrypted, tied to the player and the side, and never in a log or a notification', async () => {
    await open(); await accept(); await say(1, 'سر اللاعب'); await answer(20, 'سر المشرف');
    const stored = JSON.stringify([db.tables, pushes]);
    for (const text of [PROBLEM, 'سر اللاعب', 'سر المشرف']) assert.ok(!stored.includes(text), text);
    const [m] = db.rows('support_messages');
    assert.equal(P.openSupport(m.body, 1, 'player'), PROBLEM);
    assert.equal(P.openSupport(m.body, 2, 'player'), null);
    assert.equal(P.openSupport(m.body, 1, 'admin'), null);
    const { openChat } = await import('../api/_lib/chatCrypto.ts');
    assert.equal(openChat(m.body, 1), null);
    for (const p of pushes) assert.deepEqual([p.savedNotification, p.metadata.type], [{ transient: true }, 'SUPPORT']);
  });

  test('messages: limits, no double save, and no push while the conversation is in front of them', async () => {
    await accepted(1);
    const clientId = randomUUID();
    const first = await player(1, 'support-send', { ticketId: 1, clientId, body: 'مرة واحدة' });
    assert.equal((await player(1, 'support-send', { ticketId: 1, clientId, body: 'مرة واحدة' })).body.seq, first.body.seq);
    assert.equal((await say(1, 'ا'.repeat(1001))).status, 400);
    for (let i = 0; i < 8; i++) await say(1, `رسالة ${i}`);
    assert.equal((await say(1, 'زائدة')).status, 429);
    pushes = [];
    await answer(20, 'أهلاً');
    assert.deepEqual(pushes.map((p) => [p.receiverIds, p.body, p.targetUrl]), [[['1'], 'رد جديد من الإدارة', '/settings?page=support']]);
    assert.equal((await player(1, 'support-state')).body.ticket.unread, true);
    await player(1, 'support-messages', { ticketId: 1, open: 1 });
    assert.equal((await player(1, 'support-state')).body.ticket.unread, false);
    pushes = [];
    await answer(20, 'ثانية');
    assert.equal(pushes.length, 0);
    assert.equal(db.rows('notifications').length, 0); // nothing of it is saved
  });

  test('sees the chosen name, never the admin\'s real name or number', async () => {
    await open(); await accept(); await answer(20, 'أهلاً');
    const r = await player(1, 'support-messages', { ticketId: 1 });
    assert.equal(r.body.ticket.adminName, 'المشرف سالم');
    assert.deepEqual(r.body.messages.map((m: Row) => m.name), [undefined, 'المشرف سالم', 'المشرف سالم']);
    assert.equal(r.body.messages[1].body, 'السلام عليكم ورحمة الله وبركاته. أنا المشرف سالم في إدارة متين. أهلاً بك، كيف أستطيع مساعدتك اليوم؟');
    assert.doesNotMatch(JSON.stringify(r.body), /الاسم الحقيقي|أحمد|admin_id|adminId/);
  });
});

describe('another admin', () => {
  test('before five minutes the server refuses, whatever the app says; after them it accepts', async () => {
    await accepted(4);
    assert.equal((await player(1, 'support-state')).body.ticket.canSwitch, false);
    const early = await player(1, 'support-switch', { ticketId: 1, canSwitch: true, acceptedAt: ago(DAY) });
    assert.deepEqual([early.status, early.body.code, T().status], [409, 'SUPPORT_TOO_EARLY', 'active']);
    T().accepted_at = ago(5 * MIN + 1000);
    assert.equal((await player(1, 'support-state')).body.ticket.canSwitch, true);
    assert.equal((await player(1, 'support-switch', { ticketId: 1 })).status, 200);
    assert.equal(T().status, 'waiting');
    // Back in the list at once; not for the same admin
    assert.deepEqual([(await accept(20)).status, (await accept(30)).status], [409, 200]);
  });
  test('the greeting is not an answer; a real one in time removes the button, a late one does not', async () => {
    await accepted(6);
    assert.equal((await player(1, 'support-state')).body.ticket.canSwitch, true);
    await answer(20, 'تأخرت');
    assert.equal((await player(1, 'support-state')).body.ticket.canSwitch, true);
    assert.equal((await player(1, 'support-switch', { ticketId: 1 })).status, 200);
    await accept(30); await answer(30, 'حاضرة');
    T().accepted_at = ago(60 * MIN); T().admin_first_at = ago(58 * MIN);
    assert.equal((await player(1, 'support-switch', { ticketId: 1 })).status, 409);
  });
});

describe('fifteen minutes without a word', () => {
  const told = () => db.rows('notifications').map((n) => [n.receiver_id, n.title]);
  test('goes back when the player looks, once, and both are told', async () => {
    await accepted(14);
    await player(1, 'support-state');
    assert.equal(T().status, 'active');
    T().accepted_at = ago(15 * MIN + 1000);
    const r = await player(1, 'support-messages', { ticketId: 1 });
    assert.deepEqual([r.body.ticket.status, r.body.ticket.requeued, r.body.ticket.adminName], ['waiting', true, undefined]);
    assert.ok(pushes.some((p) => p.receiverIds.join() === '1' && p.body === 'نبحث لك عن مشرف آخر'));
    assert.ok(told().some(([to, title]) => to === '6' && title === 'عاد طلب الدعم إلى القائمة'));
    assert.ok(!told().some(([to, title]) => to === '6' && title === 'طلب دعم جديد'));
    const count = pushes.length;
    await player(1, 'support-state'); await boss(20, 'GET', { view: 'list' });
    assert.equal(pushes.length, count);
    assert.equal((await accept(20)).status, 200); // they may take it again
  });
  test('goes back when an admin looks, or in the daily job; not after a real message', async () => {
    for (const look of [() => boss(30, 'GET', { view: 'count' }), () => boss(30, 'GET', { view: 'list' }), () => P.purgeOldSupport(proxyDb)]) {
      db.tables.support_tickets = []; db.tables.support_messages = [];
      await accepted(16);
      await look();
      assert.equal(T().status, 'waiting');
    }
    await accept(20); await answer(20, 'معك'); T().accepted_at = ago(DAY);
    await boss(30, 'GET', { view: 'list' });
    assert.equal(T().status, 'active');
  });
  test('the late admin cannot write; an admin who lost the permission loses the request', async () => {
    await accepted(16);
    assert.equal((await answer(20, 'آسف')).status, 409);
    assert.deepEqual([T().status, db.rows('support_messages').length], ['waiting', 2]);
    await accept(20); await answer(20, 'معك');
    db.rows('admins').find((a) => a.id === 20)!.permissions = null;
    await boss(30, 'GET', { view: 'count' });
    assert.equal(T().status, 'waiting');
  });
});

describe('the permissions were not read', () => {
  const FAILED: Record<string, (columns: string) => { data: any; error: any }> = {
    'an error': () => ({ data: null, error: { code: '57014' } }),
    'a cut connection': () => { throw new Error('fetch failed'); },
    'no data and no error': () => ({ data: null, error: null }),
    'the permissions column not seen': (columns) => (columns.includes('permissions')
      ? { data: null, error: { code: 'PGRST204' } } : { data: [{ id: 10, role: 'FOUNDER', player_id: 5 }, { id: 20, role: 'ADMIN', player_id: 6 }], error: null }),
  };
  for (const [name, answerWith] of Object.entries(FAILED)) {
    test(`${name}: support_requeue is never called, and the pages still open`, async () => {
      await accepted(20);
      db.requeues = [];
      db.admins = answerWith;
      const before = structuredClone(T());
      assert.equal((await player(1, 'support-state')).body.ticket.status, 'active');
      assert.equal((await player(1, 'support-messages', { ticketId: 1 })).status, 200);
      for (const input of [{ view: 'count' }, { view: 'list' }, { view: 'messages', ticketId: 1 }]) assert.equal((await boss(20, 'GET', input)).status, 200, input.view);
      assert.equal((await answer(20, 'تأخرت')).status, 409);
      const saved = [console.warn, console.error];
      console.warn = console.error = () => {};
      try { assert.deepEqual(await P.purgeOldSupport(proxyDb), { failed: ['requeue'] }); } finally { [console.warn, console.error] = saved; }
      assert.deepEqual([db.requeues, T(), pushes], [[], before, []]);
      db.admins = null; // read again: now it goes back
      await player(1, 'support-state');
      assert.deepEqual([db.requeues, T().status], [[[10, 20, 30]], 'waiting']);
    });
  }
  test('an empty list goes only after a good read that found nobody', async () => {
    await accepted(1);
    db.requeues = [];
    db.admins = () => ({ data: [{ id: 40, role: 'CO_FOUNDER', player_id: 8, permissions: null }, { id: 50, role: 'ADMIN', player_id: 9, permissions: { support: ['view'] } }], error: null });
    await boss(20, 'GET', { view: 'count' });
    assert.deepEqual([db.requeues, T().status], [[[]], 'waiting']);
  });
});

describe('the admins', () => {
  test('two accept in the same moment: one gets it, the other is told', async () => {
    await open();
    const both = await Promise.all([accept(20), accept(30)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.equal(both.find((r) => r.status === 409)!.body.message, 'قبله مشرف آخر');
    assert.equal(db.rows('support_messages').filter((m) => m.automatic).length, 1);
    const loser = both[0].status === 409 ? 20 : 30;
    const lists = (await boss(loser, 'GET', { view: 'list' })).body;
    assert.deepEqual([lists.waiting, lists.open], [[], []]);
  });

  test('the tick decides: no permission, seeing only, seeing and handling', async () => {
    await open();
    for (const input of [{ view: 'count' }, { view: 'list' }, { view: 'messages', ticketId: 1 }, { view: 'team' }]) assert.equal((await boss(40, 'GET', input)).status, 403);
    for (const as of [40, 50]) for (const op of ['accept', 'send', 'close', 'delete', 'block']) assert.equal((await boss(as, 'POST', { op, ticketId: 1 })).status, 403, op);
    const list = (await boss(50, 'GET', { view: 'list' })).body;
    assert.equal(list.waiting[0].text, PROBLEM);
    assert.equal((await boss(20, 'GET', { view: 'team' })).status, 403);
    assert.equal(T().status, 'waiting');
  });

  test('support is given only by the founder\'s tick', () => {
    for (const role of ['ADMIN', 'CO_FOUNDER']) {
      for (const permissions of [null, undefined, {}, { support: [] }, { reports: ['view'] }]) assert.equal(can({ role, canManageUsers: true, permissions } as any, 'support', 'view'), false);
      assert.deepEqual(cleanPermissions({ support: ['handle', 'view'] }, role, false), BOTH);
      assert.equal(cleanPermissions({ support: [] }, role, false), null);
      assert.ok(sectionsOf(role).some((s) => s.id === 'support'));
    }
    assert.equal(can({ role: 'FOUNDER', canManageUsers: true }, 'support', 'handle'), true);
  });

  test('a co-founder who has the support cannot pass it on to the admin they add', () => {
    assert.deepEqual(withoutTickOnly({ support: ['view'], room_details: ['view'], questions: ['add'] }), { questions: ['add'] });
    assert.equal(withoutTickOnly(null), null);
    assert.match(read('api/admin.ts'), /cleanPermissions\(withoutTickOnly\(caller\.permissions\), role, false\)/);
  });

  test('the notice: only those who can accept, not a word of the problem, and it opens the requests', async () => {
    await open();
    assert.deepEqual(db.rows('notifications').map((n) => n.receiver_id).sort(), ['5', '6', '7']);
    for (const n of db.rows('notifications')) {
      assert.deepEqual([n.title, n.target_url], ['طلب دعم جديد', '/settings?page=admin&section=support']);
      assert.doesNotMatch(n.body, /نقاطي|لاعب 1/);
      assert.equal(isAdminSupportRoute(getNotificationTargetRoute({ ...n, target_url: null } as any)!), true); // from the title alone too
    }
  });

  test('who reads: the admin of the conversation and the founder; who writes: only its admin', async () => {
    await open(); await accept(20); await say(1, 'تفاصيل');
    assert.equal((await boss(30, 'GET', { view: 'messages', ticketId: 1 })).status, 404);
    for (const as of [20, 10]) assert.equal((await boss(as, 'GET', { view: 'messages', ticketId: 1 })).body.messages.length, 3);
    for (const as of [30, 10]) assert.equal((await answer(as, 'أنا أيضاً')).status, 404);
    assert.equal((await boss(30, 'POST', { op: 'close', ticketId: 1 })).status, 404);
    assert.equal((await boss(20, 'GET', { view: 'count' })).body.unread, 1);
    await boss(10, 'GET', { view: 'messages', ticketId: 1, open: 1 }); // the founder's look is not the admin's
    assert.equal((await boss(20, 'GET', { view: 'count' })).body.unread, 1);
    await boss(20, 'GET', { view: 'messages', ticketId: 1, open: 1 });
    assert.equal((await boss(20, 'GET', { view: 'count' })).body.unread, 0);
    assert.equal((await boss(20, 'POST', { op: 'close', ticketId: 1 })).status, 200);
    assert.deepEqual([T().status, T().closed_by], ['closed', 'admin']);
  });

  test('the name: the first name of the account, as it is now; nobody types it; not one\'s own request', async () => {
    await open();
    assert.equal((await boss(20, 'GET', { view: 'list' })).body.shownAs, 'المشرف سالم');
    assert.equal((await boss(20, 'POST', { op: 'name', name: 'غيره' })).status, 400);
    db.rows('players').find((p) => p.id === 6)!.name = 'عمر الحاج';
    await accept(20);
    assert.equal(T().admin_name, 'المشرف عمر');
    await player(6, 'support-open', { clientId: randomUUID(), body: PROBLEM });
    assert.equal((await accept(20, 2)).status, 403);
    assert.equal((await boss(10, 'GET', { view: 'team' })).body.admins.find((a: Row) => a.id === 20).name, 'عمر الحاج');
  });
  test('the first name: two-word names stay whole, and an account cannot claim a role', () => {
    const names: Array<[any, string]> = [['عمر', 'عمر'], ['  عمر   الحاج ', 'عمر'], ['عبد الرحمن أحمد', 'عبد الرحمن'], ['أبو بكر سالم', 'أبو بكر'], ['عبدالله علي', 'عبدالله'], ['Omar Ali', 'Omar'], ['عبد', 'عبد'],
      ['المؤسس علاء', ''], ['المُؤَسِّس', ''], ['المـشرف', ''], ['Founder', ''], ['', ''], [null, ''], ['123', ''], ['ا'.repeat(31), '']];
    for (const [account, first] of names) assert.equal(firstName(account), first, String(account));
    assert.deepEqual([shownAdminName('FOUNDER', 'علاء الحاجي'), shownAdminName('ADMIN', 'المؤسس'), shownAdminName('CO_FOUNDER', 'عمر كذا')], ['المؤسس علاء', 'المشرف', 'المشرف عمر']);
  });

  test('before SQL 42 the panel says what to run', async () => {
    db.failing.add('support_tickets');
    const r = await boss(10, 'GET', { view: 'list' });
    assert.deepEqual([r.status, r.body.code], [503, 'SUPPORT_NEEDS_SQL']);
  });
});

describe('the rating, the founder, and the end of the year', () => {
  test('optional in every part, once, only after the end; the founder sees it, deletes, and the numbers stay', async () => {
    await open(); await accept(20);
    assert.equal((await player(1, 'support-rate', { ticketId: 1, stars: 5 })).status, 409);
    await player(1, 'support-close', { ticketId: 1 });
    assert.equal((await player(1, 'support-state')).body.ticket.canRate, true);
    for (const bad of [{}, { stars: 0 }, { stars: 6 }, { stars: '5' }, { solved: 'yes' }, { note: 'ا'.repeat(501) }]) assert.equal((await player(1, 'support-rate', { ticketId: 1, ...bad })).status, 400);
    assert.equal((await player(1, 'support-rate', { ticketId: 1, solved: true, stars: 4, note: 'شكراً جزيلاً' })).status, 200);
    assert.equal((await player(1, 'support-rate', { ticketId: 1, stars: 1 })).status, 409);
    assert.equal((await player(1, 'support-state')).body.ticket.canRate, false);
    assert.ok(!JSON.stringify(db.tables).includes('شكراً جزيلاً'));
    assert.ok(!('player_id' in db.rows('support_ratings')[0]));
    const [s] = (await boss(10, 'GET', { view: 'team' })).body.admins.filter((a: Row) => a.id === 20);
    assert.deepEqual([s.conversations, s.stars, s.solvedPercent, s.notes[0].note], [1, 4, 100, 'شكراً جزيلاً']);
    const own = (await boss(20, 'GET', { view: 'messages', ticketId: 1 })).body.ticket;
    assert.equal(own.rating, undefined); // the founder's only
    assert.equal((await boss(20, 'POST', { op: 'delete', ticketId: 1 })).status, 403);
    assert.equal((await boss(10, 'POST', { op: 'delete', ticketId: 1 })).status, 200);
    assert.deepEqual([db.rows('support_tickets').length, db.rows('support_messages').length, db.rows('support_ratings')[0].ticket_id], [0, 0, null]);
  });

  test('a request nobody accepted is not rated', async () => {
    await open(); await player(1, 'support-close', { ticketId: 1 });
    assert.equal((await player(1, 'support-state')).body.ticket.canRate, false);
    assert.equal((await player(1, 'support-rate', { ticketId: 1, stars: 5 })).status, 409);
  });

  test('the daily job deletes what is a year old, and keeps the rest', async () => {
    const row = (id: number, status: string, days: number) => ({ id, player_id: id, status, admin_id: 20, admin_first_at: ago(DAY), accepted_at: ago(DAY), last_message_at: ago(days * DAY), closed_at: status === 'closed' ? ago(days * DAY) : null });
    db.tables.support_tickets = [row(1, 'closed', 366), row(2, 'closed', 364), row(3, 'active', 366), row(4, 'active', 3)];
    db.tables.support_ratings = [{ id: 1, created_at: ago(366 * DAY) }, { id: 2, created_at: ago(3 * DAY) }];
    assert.deepEqual(await P.purgeOldSupport(proxyDb), { failed: [] });
    assert.deepEqual([db.rows('support_tickets').map((t) => t.id), db.rows('support_ratings').map((r) => r.id)], [[2, 4], [2]]);
    assert.match(read('api/notifications.ts'), /purgeOldSupport\(supabaseAdmin\)/);
  });
});

describe('SQL 42', () => {
  const sql = read('supabase/hotfix/42-support-chat.sql');
  const code = sql.replace(/--.*$/gm, '');
  test('the functions run as the caller, with a fixed path, for the server only', () => {
    const functions = [...code.matchAll(/CREATE OR REPLACE FUNCTION public\.(support_\w+)\(/g)].map((m) => m[1]);
    assert.deepEqual(functions, ['support_open', 'support_accept', 'support_send', 'support_switch', 'support_requeue', 'support_stats']);
    assert.equal(code.match(/SECURITY INVOKER\s+SET search_path = public, pg_temp/g)!.length, 6);
    assert.doesNotMatch(code, /SECURITY DEFINER|CREATE POLICY|ALTER PUBLICATION|TO (anon|authenticated)|DISABLE ROW/i);
    assert.equal(code.match(/ENABLE ROW LEVEL SECURITY/g)!.length, 5);
    for (const name of functions) assert.equal(code.match(new RegExp(`public\\.${name}\\(`, 'g'))!.length, 3, name); // made, revoked, granted
  });
  test('nothing that exists is changed: only its own tables, and row 13', () => {
    for (const m of code.matchAll(/(?:CREATE TABLE IF NOT EXISTS|ALTER TABLE|UPDATE|INSERT INTO|DELETE FROM|DROP \w+)\s+public\.(\w+)/gi)) assert.match(m[1], /^support_|^system_settings$/, m[0]);
    assert.doesNotMatch(code, /\bDROP\b|\bTRUNCATE\b|chat_/i);
    assert.match(code, /VALUES \(13, '\{"supportVisible":false\}'::jsonb\)\s+ON CONFLICT \(id\) DO NOTHING/);
  });
  test('one winner and one open request are the database\'s work; the times are its clock\'s', () => {
    assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS uq_support_tickets_one_open ON public\.support_tickets \(player_id\) WHERE status <> 'closed'/);
    assert.match(code, /update public\.support_tickets s\s+set status = 'active'[\s\S]*?where s\.id = p_ticket and s\.status = 'waiting'/);
    assert.match(code, /t\.accepted_at \+ interval '5 minutes'/);
    assert.match(code, /t\.accepted_at <= clock_timestamp\(\) - interval '15 minutes'/);
    assert.match(code, /for update skip locked/);
  });
  test('only encrypted texts are saved: the same shape as chat_send of SQL 39, within the lengths', async () => {
    const shape = /p_body !~ '([^']+)'/.exec(read('supabase/hotfix/39-chat-encryption.sql'))![1];
    assert.deepEqual(CHECKS, [shape, shape]);
    assert.match(code, /support_tickets_note_sealed CHECK \(rating_note IS NULL OR rating_note ~ /);
    assert.match(code, /support_messages_body_sealed CHECK \(body ~ /);
    assert.match(code, /char_length\(body\) BETWEEN 1 AND 5500/);
    assert.match(code, /char_length\(rating_note\) BETWEEN 1 AND 3000/);
    for (const plain of ['نص مكشوف', 'plain', '', 'v1:abc', `${P.sealSupport('x', 1, 'player')}\n`]) assert.doesNotMatch(plain, SEALED);
    // The longest texts allowed, in the widest letters
    for (const [n, max] of [[1000, 5500], [500, 3000]]) {
      const sealed = P.sealSupport('\u{20000}'.repeat(n), 1, 'player');
      assert.match(sealed, SEALED);
      assert.ok(sealed.length <= max);
    }
  });
  test('the rollback removes exactly what it made', () => {
    const back = read('supabase/hotfix/42-rollback.sql').replace(/--.*$/gm, '');
    for (const m of code.matchAll(/CREATE TABLE IF NOT EXISTS (public\.\w+)/g)) assert.ok(back.includes(m[1]), m[1]);
    assert.equal(back.match(/DROP FUNCTION IF EXISTS/g)!.length, 6);
  });
});

describe('the app', () => {
  type Reply = { status?: number; body: any };
  function store(replies: Record<string, Reply | (() => Reply)>, saved: Row = {}) {
    const asked: string[] = [];
    let active = true;
    const s = createSupportStore({
      isActive: () => active, hasToken: () => true,
      storage: () => ({ getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } }),
      fetch: async (url) => {
        const action = new URL(url, 'http://x').searchParams.get('action')!;
        asked.push(action);
        const r = replies[action];
        const { status = 200, body } = typeof r === 'function' ? r() : r;
        return new Response(JSON.stringify(body), { status });
      },
    });
    s.allow(true);
    return { s, asked, saved, sleep: () => { active = false; } };
  }
  const ticket = (status: string, more: Row = {}) => ({ id: 1, status, lastSeq: 1, unread: false, requeued: false, canSwitch: false, canRate: false, createdAt: ago(0), ...more });
  const settle = () => new Promise((r) => setTimeout(r, 20));

  test('nothing is asked at the start without an open request; the settings ask, even before the player is known', async () => {
    const a = store({ 'support-state': { body: { ticket: null } } });
    a.s.start(1); await settle();
    assert.deepEqual(a.asked, []);
    a.s.look(); await settle();
    assert.deepEqual([a.asked, a.s.getState().visible], [['support-state'], true]);
    const b = store({ 'support-state': { status: 403, body: { code: 'SUPPORT_HIDDEN' } } });
    b.s.look(); b.s.start(1); await settle();
    assert.deepEqual([b.asked, b.s.getState().visible], [['support-state'], false]);
  });

  test('accepted: it opens at once, or after the challenge', async () => {
    for (const busy of [false, true]) {
      let status = 'waiting';
      const a = store({ 'support-state': () => ({ body: { ticket: ticket(status) } }), 'support-messages': () => ({ body: { ticket: ticket(status), messages: [], more: false } }) }, { matin_support_1: '1' });
      a.s.start(1); a.s.setBusy(busy); await settle();
      assert.equal(a.s.getState().isOpen, false);
      status = 'active';
      await a.s.poll();
      assert.deepEqual([a.s.getState().isOpen, a.s.getState().opensLater], [!busy, busy]);
      assert.equal(a.asked.at(-1), busy ? 'support-state' : 'support-messages'); // its messages at once
      a.s.setBusy(false);
      assert.equal(a.s.getState().isOpen, true);
      a.sleep(); a.s.start(null);
    }
  });

  test('another player starts from nothing; a closed request is forgotten on this device', async () => {
    const a = store({ 'support-state': { body: { ticket: ticket('closed') } } }, { matin_support_1: '1' });
    a.s.start(1); await settle();
    assert.deepEqual([a.s.getState().ticket?.status, a.saved], ['closed', {}]);
    // Writing a new request: the old one does not come back over the form
    a.s.startOver();
    await a.s.poll();
    assert.equal(a.s.getState().ticket, null);
    a.s.start(2);
    assert.equal(a.s.getState().ticket, null);
  });

  test('the addresses, and what the screens say', async () => {
    assert.deepEqual(['/settings?page=support', 'https://matin.example/settings?page=support', '/settings', '/settings?page=admin&section=support', '/friends?page=support'].map(isSupportRoute), [true, true, false, false, false]);
    assert.equal(isAdminSupportRoute('/settings?page=admin'), false);
    // The bell sends "page=" to the mushaf, but not the settings'
    assert.match(read('src/components/NotificationBell.tsx'), /target\.includes\('page='\) && !target\.startsWith\('\/settings'\)/);
    const window_ = read('src/components/support/SupportWindow.tsx');
    for (const text of ['هذه المحادثة مع إدارة متين، وقد يطّلع عليها المؤسس', 'يمكنك إغلاق المحادثة إلى أن يقبلك مشرف، وسيصلك تنبيه', 'هل حُلّت مشكلتك؟', 'تجاوز', 'طلب مشرف آخر']) assert.ok(window_.includes(text), text);
    const { SupportMessages } = await import('../src/components/support/SupportThread.tsx');
    const html = renderToStaticMarkup(React.createElement(SupportMessages, { mine: 'player', messages: [
      { seq: 1, from: 'player', body: '<b>مشكلة</b>', createdAt: ago(0) }, { seq: 2, from: 'admin', name: 'المشرف سالم', body: 'أهلاً', createdAt: ago(0) },
    ] }));
    assert.ok(html.includes('المشرف سالم') && html.includes('&lt;b&gt;'));
  });

  test('no emoji; the texts of friends are read by no support file', () => {
    for (const f of ['api/_lib/support.ts', 'api/_lib/supportAdmin.ts', 'api/_lib/supportText.ts', 'src/lib/supportStore.ts', 'src/components/support/SupportWindow.tsx', 'src/components/support/SupportThread.tsx', 'src/components/Admin/SupportPanel.tsx']) {
      const text = read(f);
      assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, f);
      assert.doesNotMatch(text, /chat_(messages|conversations|members)/, f);
    }
    for (const m of (read('api/_lib/support.ts') + read('api/_lib/supportAdmin.ts')).matchAll(/console\.\w+\((.*)\)/g)) assert.doesNotMatch(m[1], /\b(text|body|note)\b/);
  });
});
