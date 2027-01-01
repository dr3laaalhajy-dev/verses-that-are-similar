/** The activity log page by page with its filters, what is logged since, and the name of the admin on a report. */
import { before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { ACTIVITY_SECTIONS, activitySectionOf } from '../api/_lib/adminActivitySections.ts';
import { periodRange } from '../src/components/Admin/AdminActivityPanel.tsx';
import { ReportCard } from '../src/components/Admin/ReportsPanel.tsx';
import { HandledBy } from '../src/components/Admin/ReportReplyBox.tsx';

type Row = Record<string, any>;
let tables: Record<string, Row[]> = {};
let missing = new Set<string>();
let failing = new Set<string>();
const rows = (t: string) => (tables[t] ||= []);

/** Splits at the commas that are in no brackets and no quotes. */
function split(text: string): string[] {
  const out: string[] = []; let depth = 0; let inside = false; let part = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inside && c === '\\') { part += c + text[++i]; continue; }
    if (c === '"') inside = !inside;
    if (!inside && c === '(') depth++;
    if (!inside && c === ')') depth--;
    if (c === ',' && !depth && !inside) { out.push(part); part = ''; } else part += c;
  }
  return [...out, part];
}
const inList = (list: string) => list.slice(1, -1).split(',');
function like(value: any, pattern: string): boolean {
  let source = '';
  for (let i = 0; i < pattern.length; i++) source += pattern[i] === '\\' ? pattern[++i].replace(/[^\w]/g, '\\$&') : pattern[i] === '%' ? '.*' : pattern[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return value != null && new RegExp(`^${source}$`, 'is').test(String(value));
}
/** One condition of PostgREST: column.operator.value. NULL matches no comparison, as in SQL. */
function condition(text: string): (r: Row) => boolean {
  const [, column, not, op, raw] = /^(\w+)\.(not\.)?(\w+)\.(.*)$/s.exec(text)!;
  const value = raw.startsWith('"') ? raw.slice(1, -1).replace(/\\(.)/gs, '$1') : raw;
  const yes = (r: Row) => (op === 'is' ? r[column] == null : op === 'in' ? inList(value).includes(String(r[column])) : op === 'ilike' ? like(r[column], value) : op === 'eq' ? String(r[column]) === value : assert.fail(op));
  return (r) => (op !== 'is' && r[column] == null ? false : not ? !yes(r) : yes(r));
}

class Query {
  tests: ((r: Row) => boolean)[] = []; op = 'select'; payload: any; max = Infinity; sort?: [string, boolean]; counted = false;
  constructor(private table: string) {}
  select(_c?: string, o?: any) { if (o?.count) this.counted = true; return this; }
  eq(c: string, v: any) { this.tests.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.tests.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.tests.push((r) => (r[c] ?? null) === v); return this; }
  in(c: string, v: any) { this.tests.push((r) => v.map(String).includes(String(r[c]))); return this; }
  not(c: string, op: string, v: any) { this.tests.push(op === 'is' ? (r) => (r[c] ?? null) !== v : condition(`${c}.not.${op}.${v}`)); return this; }
  or(t: string) { const any = split(t).map(condition); this.tests.push((r) => any.some((f) => f(r))); return this; }
  lt(c: string, v: any) { this.tests.push((r) => r[c] < v); return this; }
  gte(c: string, v: any) { this.tests.push((r) => r[c] >= v); return this; }
  order(c: string, o: any) { this.sort = [c, o?.ascending !== false]; return this; }
  limit(n: number) { this.max = n; return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  upsert(p: any) { this.op = 'upsert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  run(): any {
    if (missing.has(this.table)) return { data: null, error: { code: '42P01', message: `relation ${this.table} does not exist` } };
    if (failing.has(this.table)) return { data: null, error: { code: '57014', message: 'timeout' } };
    const all = rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const same = this.op === 'upsert' && all.find((r) => r.id === this.payload.id);
      if (same) { Object.assign(same, this.payload); return { data: [same], error: null }; }
      const row = { id: this.payload.id ?? 1 + Math.max(0, ...all.map((r) => Number(r.id) || 0)), ...this.payload };
      all.push(row); return { data: [row], error: null };
    }
    let found = all.filter((r) => this.tests.every((f) => f(r)));
    const count = found.length;
    if (this.sort) { const [c, up] = this.sort; found = [...found].sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (up ? 1 : -1)); }
    found = found.slice(0, this.max);
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') tables[this.table] = all.filter((r) => !found.includes(r));
    return { data: found.map((r) => ({ ...r })), error: null, count };
  }
  one() { const { data, error } = this.run(); return Promise.resolve({ data: data?.[0] ?? null, error }); }
  maybeSingle() { return this.one(); }
  single() { return this.one(); }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no); }
}
const db = { from: (t: string) => new Query(t), rpc: async (name: string) => ({ data: name === 'support_accept' ? { status: 'accepted' } : null, error: null }) };

let handlers: Record<string, any> = {};
const token = (id: number, role: string) => signAdminToken({ adminId: id, role, tv: 0 }, '1h');
const FOUNDER = () => token(1, 'FOUNDER');
async function call(handler: any, method: string, bearer: string | null, query: Row, body?: Row) {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  await handler({ method, query, body, headers: bearer ? { authorization: `Bearer ${bearer}` } : {} }, res);
  return res;
}
const log = async (query: Row = {}, bearer = FOUNDER()) => call(handlers.admin, 'GET', bearer, { action: 'activity-log', paged: '1', ...query });
const ids = (r: any) => r.body.logs.map((l: any) => l.id);
const logged = () => rows('admin_activity_logs');
const entry = (id: number, more: Row = {}): Row => ({
  id, actor_admin_id: 2, actor_player_id: 20, actor_name: 'أحمد', actor_username: '', actor_role: 'CO_FOUNDER', action: 'update_player', summary: `عمل ${id}`,
  target_type: 'player', target_id: '9', target_name: 'سالم', details: null, created_at: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString(), ...more,
});
const REPORT = (n: number) => `${n}1111111-1111-4111-8111-111111111111`;

before(async () => {
  process.env.CHAT_ENCRYPTION_KEY ||= 'ab'.repeat(32);
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  handlers = {
    admin: (await import('../api/admin.ts')).default,
    settings: (await import('../api/settings.ts')).default,
    notifications: (await import('../api/notifications.ts')).default,
    friends: (await import('../api/_lib/playerSafety.ts')),
  };
});
beforeEach(() => {
  missing = new Set(); failing = new Set();
  const admin = (id: number, role: string, name: string, player: number, more: Row = {}) => ({ id, username: `player-${player}`, name, role, canManageUsers: true, player_id: player, activated_at: 'x', password: 'secret-hash', revoked_at: null, token_version: 0, permissions: null, ...more });
  tables = {
    admins: [admin(1, 'FOUNDER', 'علاء', 10), admin(2, 'CO_FOUNDER', 'أحمد', 20), admin(3, 'ADMIN', 'ياسر', 30)],
    players: [{ id: 10, name: 'علاء', username: 'alaa' }, { id: 20, name: 'أحمد', username: 'ahmad' }, { id: 30, name: 'ياسر', username: 'yaser' }, { id: 9, name: 'سالم', username: 'salem' }],
  };
});

describe('the log: every filter over all of it', () => {
  it('one person: everything they did, page after page, however much the others did', async () => {
    for (let i = 1; i <= 400; i++) logged().push(entry(i, i % 4 ? { actor_admin_id: 1, actor_player_id: 10, actor_name: 'علاء', actor_role: 'FOUNDER' } : {}));
    const first = await log({ person: 'p20' });
    assert.equal(first.body.logs.length, 50);
    const second = await log({ person: 'p20', before: first.body.next });
    assert.equal(second.body.next, null);
    assert.deepEqual([...ids(first), ...ids(second)], Array.from({ length: 100 }, (_, i) => 400 - i * 4));
    // Exactly a full page: no page after it is offered
    assert.equal((await log({ person: 'p20', before: '204' })).body.next, null);
  });

  it('an entry from before the account was linked, and an admin account that was made again, are the same person', async () => {
    logged().push(entry(1, { actor_player_id: null }), entry(2, { actor_admin_id: 77 }), entry(3, { actor_admin_id: 3, actor_player_id: 30 }));
    assert.deepEqual(ids(await log({ person: 'p20' })), [2, 1]);
  });

  it('each section has its own, an unknown target is in "other", and every entry is in exactly one', async () => {
    const kinds: Array<[string, string | null]> = [
      ['block_player', 'player'], ['auto_stop_player_images', 'player'], ['block_support', 'player'], ['close_support', 'support'], ['pause_admin', 'admin'], ['reply_report', 'report'],
      ['open_report_voice', 'report'], ['open_report_voice', 'group_report'], ['delete_group', 'group'], ['reply_question_report', 'question_report'], ['create_challenge', 'challenge'],
      ['who_am_i_add_question', 'who_am_i_question'], ['send_notification', 'notification'], ['review_rating', 'rating'], ['tester_approve', 'tester'], ['x', 'whats_new'],
      ['update_settings', 'settings'], ['update_app_version', 'app_update'], ['something_new', 'a_new_thing'], ['no_target', null],
    ];
    kinds.forEach(([action, target_type], i) => logged().push(entry(i + 1, { action, target_type, actor_role: 'SYSTEM', actor_admin_id: null, actor_player_id: null })));
    const seen: number[] = [];
    for (const { id } of ACTIVITY_SECTIONS) {
      const r = await log({ section: id });
      // The database and the copy kept without the table agree
      assert.deepEqual(ids(r), kinds.flatMap(([action, targetType], i) => (activitySectionOf({ action, targetType }) === id ? [i + 1] : [])).reverse(), id);
      seen.push(...ids(r));
    }
    assert.deepEqual(seen.sort((a, b) => a - b), kinds.map((_, i) => i + 1));
    assert.deepEqual(ids(await log({ section: 'support' })), [4, 3]);
    assert.deepEqual(ids(await log({ section: 'other' })), [20, 19]);
    assert.equal((await log()).body.logs[0].actorRole, 'SYSTEM');
  });

  it('the time, the role and the search, together', async () => {
    logged().push(entry(1), entry(2, { target_name: 'لاعب, "خاص" (1)' }), entry(3, { actor_role: 'ADMIN', target_name: 'لاعب, "خاص" (1)' }), entry(4, { target_name: '100%' }), entry(5));
    const at = (id: number) => logged()[id - 1].created_at;
    assert.deepEqual(ids(await log({ from: at(2), to: at(4) })), [3, 2]);
    assert.deepEqual(ids(await log({ search: ', "خاص" (' })), [3, 2]);
    assert.deepEqual(ids(await log({ search: '%' })), [4]);
    assert.deepEqual(ids(await log({ search: 'خاص', role: 'ADMIN', section: 'users', from: at(1) })), [3]);
  });

  it('what is not understood is refused, never ignored', async () => {
    for (const bad of [{ section: 'x' }, { person: 'x' }, { person: 'p1),id.gt.(0' }, { from: 'yesterday' }, { before: '1;2' }]) assert.equal((await log(bad)).statusCode, 400, JSON.stringify(bad));
  });

  it('without the table: the copy, with the same filters; a failed read is an error, not an empty log', async () => {
    missing.add('admin_activity_logs');
    const kept = Array.from({ length: 60 }, (_, i) => ({ id: `act-${100 - i}-a`, actorAdminId: i % 2 ? 1 : 2, actorPlayerId: i % 2 ? 10 : 20, actorName: 'أ', actorUsername: '', actorRole: 'ADMIN', action: 'a', summary: '', targetType: i % 3 ? 'report' : 'player', targetId: null, targetName: null, details: null, createdAt: '2026-01-01T00:00:00Z' }));
    rows('system_settings').push({ id: 4, version_control: { activityLogs: kept } });
    const first = await log();
    assert.equal(first.body.logs.length, 50);
    assert.equal((await log({ before: first.body.next })).body.logs.length, 10);
    assert.deepEqual(ids(await log({ person: 'p20', section: 'users' })), kept.filter((_, i) => i % 6 === 0).map((e) => e.id));
    missing.clear(); failing.add('admin_activity_logs');
    assert.equal((await log()).statusCode, 500);
  });

  it('the people: who is an admin, and who was one and is in the log', async () => {
    rows('admins').push({ id: 4, name: 'بلا نشاط', username: 'player-40', role: 'ADMIN', player_id: 40, revoked_at: 'x' });
    logged().push(entry(1, { actor_admin_id: 2, actor_player_id: null }), entry(2, { actor_admin_id: 50, actor_player_id: 60, actor_name: 'محذوف', actor_role: 'ADMIN' }), entry(3, { actor_admin_id: null, actor_player_id: null, actor_name: 'النظام', actor_role: 'SYSTEM' }));
    const r = await call(handlers.admin, 'GET', FOUNDER(), { action: 'activity-log', view: 'people' });
    assert.deepEqual(r.body.people.map((p: any) => [p.key, p.name, !!p.former]), [['p10', 'علاء', false], ['p20', 'أحمد', false], ['p30', 'ياسر', false], ['p60', 'محذوف', true]]);
    assert.doesNotMatch(JSON.stringify(r.body), /secret-hash|password/);
  });

  it('the founder alone, for the log and for the people; an older app still gets its list', async () => {
    logged().push(entry(1));
    for (const t of [token(2, 'CO_FOUNDER'), token(3, 'ADMIN')]) {
      assert.equal((await log({}, t)).statusCode, 403);
      assert.equal((await call(handlers.admin, 'GET', t, { action: 'activity-log', view: 'people' })).statusCode, 403);
    }
    const old = await call(handlers.admin, 'GET', FOUNDER(), { action: 'activity-log' });
    assert.deepEqual([ids(old), 'next' in old.body], [[1], false]);
  });

  it('the days are the days of the device', () => {
    const now = new Date(2026, 4, 10, 15);
    assert.deepEqual(periodRange('all', '', now), {});
    assert.equal(periodRange('today', '', now).from, new Date(2026, 4, 10).toISOString());
    assert.equal(periodRange('7', '', now).from, new Date(2026, 4, 4).toISOString());
    assert.deepEqual(periodRange('day', '2026-05-31', now), { from: new Date(2026, 4, 31).toISOString(), to: new Date(2026, 5, 1).toISOString() });
  });
});

describe('what was not logged before', () => {
  const boss = (action: string, body: Row) => call(handlers.admin, 'POST', FOUNDER(), { action }, body);
  const actions = () => logged().map((l) => l.action);

  it('the admins: pause, resume, permissions, a new code, revoke, delete. No code in the log', async () => {
    assert.equal((await boss('pause-admin', { adminId: 3, paused: true })).statusCode, 200);
    await boss('pause-admin', { adminId: 3, paused: true }); // nothing changed
    await boss('pause-admin', { adminId: 3, paused: false });
    await boss('set-admin-permissions', { adminId: 3, role: 'CO_FOUNDER', canManageUsers: false });
    const code = (await boss('reactivate-admin', { adminId: 3 })).body.activationCode;
    await boss('revoke-admin', { adminId: 3 });
    await boss('revoke-admin', { adminId: 3, remove: true });
    assert.deepEqual(actions(), ['pause_admin', 'resume_admin', 'set_admin_permissions', 'reactivate_admin', 'revoke_admin', 'delete_admin']);
    for (const l of logged()) assert.deepEqual([l.actor_admin_id, l.actor_player_id, l.actor_role, l.target_type, l.target_name], [1, 10, 'FOUNDER', 'admin', 'ياسر']);
    assert.deepEqual(logged()[2].details.changes.map((c: any) => c.field), ['role', 'canManageUsers']);
    assert.ok(code && !JSON.stringify(logged()).includes(code));
  });

  it('the testers, without an address; nothing when nothing changed', async () => {
    rows('app_testers').push({ id: 5, email: 'someone@example.com', status: 'PENDING' });
    await boss('testers', { subAction: 'approve', testerId: 5 });
    await boss('testers', { subAction: 'approve', testerId: 99 });
    await boss('testers', { subAction: 'delete-rejected' });
    await boss('testers', { subAction: 'delete', testerId: 5 });
    assert.deepEqual(actions(), ['tester_approve', 'tester_delete']);
    assert.doesNotMatch(JSON.stringify(logged()), /example\.com/);
  });

  it('the sections of the app: only those that changed. The app update too', async () => {
    rows('system_settings').push({ id: 1, hideAudioChallenge: false, hideSurahChallenge: true });
    const all = { hideAudioChallenge: true, hideCompletionChallenge: false, hideSurahChallenge: true, hideIslamicVideos: false };
    assert.equal((await call(handlers.settings, 'POST', FOUNDER(), {}, all)).statusCode, 200);
    await call(handlers.settings, 'POST', FOUNDER(), {}, all);
    assert.deepEqual(logged().map((l) => l.details.changes.map((c: any) => [c.field, c.from, c.to])), [[['hideAudioChallenge', 'ظاهر', 'مخفي']]]);
    await call(handlers.settings, 'POST', FOUNDER(), { target: 'version-control' }, { latestAndroidVersionCode: 41, isForceUpdate: true });
    assert.deepEqual([actions()[1], logged()[1].target_id], ['update_app_version', '41']);
  });

  it('a notification changed or deleted by an admin: its title, never its text', async () => {
    rows('notifications').push({ id: '7', title: 'دعوة', body: 'الرمز ABCD', receiver_id: '9', sender_admin_id: 2 });
    const put = await call(handlers.notifications, 'PUT', token(2, 'CO_FOUNDER'), {}, { id: '7', title: 'دعوة جديدة', body: 'الرمز ABCD' });
    assert.equal(put.statusCode, 200);
    assert.equal((await call(handlers.notifications, 'DELETE', FOUNDER(), { id: '7' })).statusCode, 200);
    assert.deepEqual(logged().map((l) => [l.action, l.actor_admin_id, l.target_name]), [['update_notification', 2, 'دعوة جديدة'], ['delete_notification', 1, 'دعوة جديدة']]);
    assert.doesNotMatch(JSON.stringify(logged()), /ABCD/);
  });

  it('a co-founder still owns the notification they sent, after 200 newer entries of others', async () => {
    rows('notifications').push({ id: '8', title: 'قديم', body: 'نص', receiver_id: 'ALL' });
    logged().push(entry(1, { action: 'send_notification', target_type: 'notification', target_id: '8' }));
    for (let i = 2; i <= 260; i++) logged().push(entry(i, { actor_admin_id: 1 }));
    assert.equal((await call(handlers.notifications, 'DELETE', token(2, 'CO_FOUNDER'), { id: '8' })).statusCode, 200);
  });

  it('a support conversation: who took it and who closed it, once', async () => {
    rows('admins')[1].permissions = { support: ['view', 'handle'] };
    rows('support_tickets').push({ id: 6, player_id: 9, status: 'waiting', admin_id: null, last_seq: 1, admin_read_seq: 0 });
    assert.equal((await boss('support', { op: 'accept', ticketId: 6 })).statusCode, 200);
    Object.assign(rows('support_tickets')[0], { status: 'active', admin_id: 1 });
    await boss('support', { op: 'close', ticketId: 6 });
    await boss('support', { op: 'close', ticketId: 6 });
    assert.deepEqual(logged().map((l) => [l.action, l.target_type, l.target_id, l.target_name]), [['accept_support', 'support', '6', 'سالم'], ['close_support', 'support', '6', 'سالم']]);
  });
});

describe('the admin on a report: for the founder alone', () => {
  const KINDS = [['reports', 'player_reports'], ['question-reports', 'question_reports'], ['groups', 'group_reports']] as const;
  const seed = (table: string) => rows(table).push(
    { id: REPORT(1), report_number: 1, reporter_id: 9, status: 'reviewed', created_at: '2026-01-04', reviewed_at: '2026-01-04', admin_reply: 'شكراً', replied_at: '2026-01-04', replied_by: 2, reviewed_by: 2 },
    { id: REPORT(2), report_number: 2, reporter_id: 9, status: 'dismissed', created_at: '2026-01-03', reviewed_at: '2026-01-03', reviewed_by: 3 },
    { id: REPORT(3), report_number: 3, reporter_id: 9, status: 'reviewed', created_at: '2026-01-02', reviewed_at: '2026-01-02', reviewed_by: null },
    { id: REPORT(4), report_number: 4, reporter_id: 9, status: 'reviewed', created_at: '2026-01-01', reviewed_at: '2026-01-01', admin_reply: 'تم', replied_at: '2026-01-01', replied_by: 2, reviewed_by: 3 },
  );
  const list = (action: string, bearer: string) => call(handlers.admin, 'GET', bearer, { action, view: 'list' });
  const byNumber = (r: any) => new Map<string, any>(r.body.reports.map((x: any) => [x.id, x]));

  for (const [action, table] of KINDS) {
    it(`${action}: who answered, who reviewed, and nothing where it is not known`, async () => {
      seed(table);
      const r = await list(action, FOUNDER());
      assert.equal(r.statusCode, 200);
      const of = byNumber(r);
      const names = [1, 2, 3, 4].map((n) => [of.get(REPORT(n)).repliedBy, of.get(REPORT(n)).reviewedBy]);
      assert.deepEqual(names, [['المساعد المؤسس أحمد', undefined], [undefined, 'المشرف ياسر'], [undefined, undefined], ['المساعد المؤسس أحمد', 'المشرف ياسر']]);
    });

    it(`${action}: no other admin gets a name, in the list or after a reply`, async () => {
      seed(table);
      rows('admins')[1].permissions = { groups: ['view', 'handle'] };
      const other = token(2, 'CO_FOUNDER');
      const r = await list(action, other);
      assert.equal(r.statusCode, 200);
      assert.doesNotMatch(JSON.stringify(r.body), /repliedBy|reviewedBy|replied_by|reviewed_by|ياسر/);
      for (const row of rows(table)) row.status = 'new';
      const body = { op: 'close', reportId: REPORT(2), status: 'reviewed', replyText: 'شكراً لك' };
      const send = (t: string) => call(handlers.admin, 'POST', t, { action }, action === 'groups' ? body : { ...body, op: undefined });
      const theirs = await send(other);
      assert.equal(theirs.statusCode, 200, JSON.stringify(theirs.body));
      assert.doesNotMatch(JSON.stringify(theirs.body), /repliedBy|reviewedBy/);
      rows(table)[1].status = 'new';
      assert.equal((await send(FOUNDER())).body.repliedBy, 'المؤسس علاء');
    });
  }

  it('the names were not read: the reports are there without them', async () => {
    seed('player_reports');
    const real = db.from;
    try {
      let reads = 0;
      (db as any).from = (t: string) => { const q: any = real(t); if (t === 'admins' && ++reads > 1) q.run = () => ({ data: null, error: { code: '57014' } }); return q; };
      const r = await list('reports', FOUNDER());
      assert.deepEqual([r.statusCode, r.body.reports.length, r.body.reports.some((x: any) => x.repliedBy)], [200, 4, false]);
    } finally { db.from = real; }
  });

  it('the player: no name in "بلاغاتي" and none in the notification', async () => {
    const src = readFileSync(new URL('../api/_lib/playerSafety.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /replied_by|reviewed_by|repliedBy|reviewedBy|reportHandlers|\.\.\.r\b/);
    rows('player_reports').push({ id: REPORT(1), reporter_id: 9, status: 'new', created_at: '2026-01-04' });
    await call(handlers.admin, 'POST', token(2, 'CO_FOUNDER'), { action: 'reports' }, { reportId: REPORT(1), status: 'reviewed', replyText: 'شكراً لك' });
    const [bell] = rows('notifications');
    assert.equal(bell.sender_name, 'الإدارة');
    assert.doesNotMatch(JSON.stringify(bell), /أحمد|ahmad|admin_id/);
  });

  it('the cards: the name when it was sent, no empty line when it was not', () => {
    const report: any = { id: '1', reason: 'other', note: null, status: 'reviewed', createdAt: '2026-01-01', reviewedAt: null, adminReply: 'شكراً', reporter: null, reported: null };
    const card = (more: Row) => renderToStaticMarkup(React.createElement(ReportCard as any, { report: { ...report, ...more }, onReply() {}, onBlock() {} }));
    assert.match(card({ repliedBy: 'المشرف أحمد' }), /ردّ: <bdi>المشرف أحمد<\/bdi>/);
    assert.doesNotMatch(card({}), /data-report-handled-by/);
    assert.match(renderToStaticMarkup(React.createElement(HandledBy, { of: { reviewedBy: 'المشرف ياسر' } })), /راجعه: <bdi>المشرف ياسر/);
  });
});
