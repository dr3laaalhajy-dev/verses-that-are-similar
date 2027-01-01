/**
 * Admin replies to reports (players and questions) + player "بلاغاتي" screen.
 * Offline unit & SSR tests covering:
 *  - Admin POST ?action=reports / question-reports with a reply: a template or free text; before and after SQL 19 and 23
 *  - Notification delivery to reporter on admin reply
 *  - Player GET ?action=friends&action=my-reports (session required, own reports only, zero admin leaks)
 *  - mark-reports-seen: the session player's own reports only
 *  - ReportCard reply editor + templates + saved reply view
 *  - MyReportsList UI (empty state, pending state, admin reply card) + zero emojis
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import { __setPlayerTokenModeForTests as setTokenMode } from '../api/_lib/playerTokenMode.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { REPLY_TEMPLATES } from '../api/_lib/reportReplyRules.ts';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, Row[]> = {};
  /** Columns of player_reports whose SQL file was not run. */
  missingCols: string[] = [];
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
  channel() { return { send: async () => ({ status: 'ok' }) }; }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  private head = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_c = '*', o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: any) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private run() {
    const missing = this.op === 'update' && this.table === 'player_reports'
      ? this.db.missingCols.find((c) => c in this.payload)
      : undefined;
    if (missing) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${missing}' column` } };
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        if (this.op === 'upsert' && item.id != null) {
          const idx = all.findIndex((r) => String(r.id) === String(item.id));
          if (idx >= 0) {
            all[idx] = { ...all[idx], ...item };
            out.push({ ...all[idx] });
            continue;
          }
        }
        const row = { id: item.id ?? all.length + 1, ...item };
        all.push(row);
        out.push({ ...row });
      }
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') {
      for (const r of matched) Object.assign(r, this.payload);
      return { data: matched.map((r) => ({ ...r })), error: null };
    }
    if (this.head) return { data: null, error: null, count: matched.length };
    return { data: matched.map((r) => ({ ...r })), error: null, count: matched.length };
  }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
  single() {
    const r = this.run();
    if (r.error) return Promise.resolve({ data: null, error: r.error });
    const list = Array.isArray(r.data) ? r.data : [];
    return list[0]
      ? Promise.resolve({ data: list[0], error: null })
      : Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'no rows' } });
  }
  maybeSingle() {
    const r = this.run();
    if (r.error) return Promise.resolve({ data: null, error: r.error });
    const list = Array.isArray(r.data) ? r.data : [];
    return Promise.resolve({ data: list[0] ?? null, error: null });
  }
}

const db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  rpc: async () => ({ data: null, error: null }),
  channel: () => ({ send: async () => ({ status: 'ok' }) }),
};

let adminHandler: any;
let friendsHandler: any;
let jwtLib: any;
let sessionLib: any;

before(async () => {
  setTokenMode('enforce');
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  await mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  jwtLib = await import('../api/_lib/jwt.ts');
  sessionLib = await import('../api/_lib/playerSession.ts');
  adminHandler = (await import('../api/admin.ts')).default;
  friendsHandler = (await import('../api/friends.ts')).default;
});

const P1 = '11111111-1111-4111-8111-111111111111';
const P3 = '22222222-2222-4222-8222-222222222222';
const Q1 = '33333333-3333-4333-8333-333333333333';
const Q3 = '44444444-4444-4444-8444-444444444444';

function seed() {
  db.tables = {};
  db.missingCols = [];
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', points: 50, isBlocked: false, uniquePlayerId: 'MT-AAAA' },
    { id: 2, name: 'Bob', username: 'bob', points: 20, isBlocked: false, uniquePlayerId: 'MT-BBBB' },
    { id: 3, name: 'Carl', username: 'carl', points: 10, isBlocked: false, uniquePlayerId: 'MT-CCCC' },
  );
  db.rows('admins').push(
    { id: 1, player_id: 1, name: 'Founder', username: 'founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, revoked_at: null, token_version: 0 },
    { id: 2, player_id: null, name: 'Admin', username: 'adm', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, revoked_at: null, token_version: 0 },
    { id: 3, player_id: null, name: 'Old', username: 'old', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, revoked_at: '2026-01-01T00:00:00Z', token_version: 0 },
  );
  db.rows('player_reports').push(
    {
      id: '11111111-1111-4111-8111-111111111111',
      reporter_id: 1,
      reported_id: 2,
      reason: 'cheating',
      note: 'استخدم وسيلة غير مشروعة',
      status: 'new',
      created_at: '2026-12-14T10:00:00Z',
      reviewed_at: null,
      reviewed_by: null,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      reporter_id: 3,
      reported_id: 2,
      reason: 'other',
      note: 'بلاغ يخص لاعب آخر',
      status: 'new',
      created_at: '2026-12-13T10:00:00Z',
      reviewed_at: null,
      reviewed_by: null,
    },
  );
  const q = { question_source: 'challenges', question_id: '7', question_text: 'نص السؤال', reason: 'spelling', note: null, status: 'new', reviewed_at: null, reviewed_by: null };
  db.rows('question_reports').push(
    { ...q, id: Q1, reporter_id: 1, created_at: '2026-12-15T10:00:00Z' },
    { ...q, id: Q3, reporter_id: 3, question_text: 'سؤال لاعب آخر', created_at: '2026-12-12T10:00:00Z' },
  );
}

/** The session tokens of players 1 and 3. */
let ptok1 = '';
let ptok3 = '';
beforeEach(async () => {
  seed();
  ptok1 = (await sessionLib.issuePlayerSession(1, { db: proxyDb, maxActiveSessions: 5 })).token;
  ptok3 = (await sessionLib.issuePlayerSession(3, { db: proxyDb, maxActiveSessions: 5 })).token;
});

async function call(handler: any, opts: { method?: string; query?: any; body?: any; token?: string }) {
  let code = 200;
  let body: any = null;
  const req: any = {
    method: opts.method ?? 'GET',
    query: opts.query ?? {},
    body: opts.body ?? {},
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
  };
  const res: any = {
    setHeader() { return this; },
    status(c: number) { code = c; return this; },
    json(b: any) { body = b; return this; },
    end() { return this; },
  };
  await handler(req, res);
  return { statusCode: code, body };
}

describe('Admin report replies + My Reports API', () => {
  const adminTok = () => jwtLib.signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');

  const adminOnly = () => jwtLib.signAdminToken({ adminId: 2, role: 'ADMIN', tv: 0 }, '1h');
  const reply = (action: string, body: any, token: any = adminTok()) =>
    call(adminHandler, { method: 'POST', query: { action }, body, token });
  const mine = (token: string, action = 'my-reports', body: any = {}) =>
    call(friendsHandler, { method: action === 'my-reports' ? 'GET' : 'POST', query: { action }, body, token });
  const row = (table: string, id: string) => db.rows(table).find((r) => r.id === id)!;

  const SQL23 = ['reply_template', 'replied_at', 'replied_by', 'reply_seen_at'];
  for (const [when, missing] of [
    ['after SQL 23', []],
    ['after SQL 19 only', SQL23],
    ['before both', [...SQL23, 'admin_reply', 'admin_replied_at']],
  ] as Array<[string, string[]]>) {
    test(`player report: a template is saved, closes the report, notifies the reporter and shows in my-reports (${when})`, async () => {
      db.missingCols = missing;
      const template = REPLY_TEMPLATES.player[0];
      const postRes = await reply('reports', { reportId: P1, status: 'reviewed', replyTemplate: template.id });
      assert.equal(postRes.statusCode, 200);
      assert.equal(postRes.body.status, 'reviewed');
      assert.equal(postRes.body.adminReply, template.text);
      assert.ok(postRes.body.adminRepliedAt);
      if (!missing.length) {
        const saved = row('player_reports', P1);
        assert.equal(saved.reply_template, 'reviewed');
        assert.equal(saved.replied_by, 1);
        assert.equal(saved.reply_seen_at, null);
      }

      const adminGet = await call(adminHandler, { query: { action: 'reports' }, token: adminTok() });
      assert.equal(adminGet.body.reports.find((r: any) => r.id === P1).adminReply, template.text);

      const notif = db.rows('notifications').find((n) => String(n.receiver_id) === '1');
      assert.ok(notif, 'reporter notification should be created');
      assert.equal(notif.target_url, `/settings/my-reports/${P1}`);
      assert.equal(notif.body, template.text);

      const my = await mine(ptok1);
      assert.equal(my.statusCode, 200);
      const item = my.body.reports.find((r: any) => r.id === P1);
      assert.equal(item.type, 'player');
      assert.equal(item.adminReply, template.text);
      assert.equal(item.status, 'reviewed');
      assert.equal(item.unread, !missing.length);
      assert.deepEqual(item.reported, { id: 2, name: 'Bob', username: 'bob' });
      assert.doesNotMatch(JSON.stringify(my.body), /reviewed_?by|replied_?by|reporter/i);
    });
  }

  test('player report: an empty text, an unknown template or no status is refused, and nothing is saved', async () => {
    for (const body of [
      { status: 'reviewed', replyText: ' \n ' },
      { status: 'reviewed', replyText: 'ا'.repeat(501) },
      { status: 'reviewed', replyTemplate: 'fixed', replyText: 'نص' },
      { status: 'reviewed', adminReply: 'نص حر' },
      { status: 'reviewed', replyTemplate: 'fixed' },
      { status: 'new', replyTemplate: 'reviewed' },
      { replyTemplate: 'reviewed' },
    ]) {
      assert.equal((await reply('reports', { reportId: P1, ...body })).statusCode, 400, JSON.stringify(body));
    }
    assert.equal(row('player_reports', P1).status, 'new');
    assert.equal(row('player_reports', P1).admin_reply, undefined);
    assert.equal(db.rows('notifications').length, 0);
  });

  test('question report: a template or free text, cleaned, 500 characters at most, and logged', async () => {
    const t = REPLY_TEMPLATES.question[1];
    let r = await reply('question-reports', { reportId: Q1, status: 'dismissed', replyTemplate: t.id, replyText: t.text });
    assert.equal(r.statusCode, 200);
    assert.equal(row('question_reports', Q1).reply_template, 'no_error');
    assert.equal(row('question_reports', Q1).status, 'dismissed');

    // An edited template is free text. HTML stays as plain characters.
    r = await reply('question-reports', { reportId: Q1, status: 'reviewed', replyTemplate: t.id, replyText: ' أصلحنا\u0000 \u202Eالسؤال\u0007 <b>\nشكراً ' });
    assert.equal(r.statusCode, 200);
    const saved = row('question_reports', Q1);
    assert.equal(saved.admin_reply, 'أصلحنا السؤال <b>\nشكراً');
    assert.equal(saved.reply_template, null);
    assert.equal(saved.replied_by, 1);

    assert.equal((await reply('question-reports', { reportId: Q1, status: 'reviewed', replyText: 'س'.repeat(501) })).statusCode, 400);
    assert.equal((await reply('question-reports', { reportId: Q1, status: 'reviewed', replyText: ' \u0000 ' })).statusCode, 400);
    assert.equal(row('question_reports', Q1).admin_reply, 'أصلحنا السؤال <b>\nشكراً');
    assert.equal((await reply('question-reports', { reportId: Q1, status: 'reviewed', replyText: 'س'.repeat(500) })).statusCode, 200);

    const logs = db.rows('admin_activity_logs').filter((l) => l.action === 'reply_question_report');
    assert.equal(logs.length, 3);
    // The reporter is told, and the notification opens this report
    const told = db.rows('notifications').filter((n) => String(n.receiver_id) === '1');
    assert.equal(told.length, 3);
    assert.ok(told.every((n) => n.target_url === `/settings/my-reports/${Q1}`));
  });

  test('replies need an active admin, any role: not a player, not a revoked admin', async () => {
    const revoked = jwtLib.signAdminToken({ adminId: 3, role: 'ADMIN', tv: 0 }, '1h');
    for (const [action, id, template] of [['reports', P1, 'reviewed'], ['question-reports', Q1, 'fixed']]) {
      const body = { reportId: id, status: 'reviewed', replyTemplate: template };
      for (const token of [undefined, ptok1, revoked]) {
        const r = await call(adminHandler, { method: 'POST', query: { action }, body, ...(token ? { token } : {}) });
        assert.equal(r.statusCode, 401, `${action} ${token}`);
      }
      assert.equal((await reply(action, body, adminOnly())).statusCode, 200);
    }
  });

  test('my-reports: only the session player\'s reports, both types, newest first, 50 at most', async () => {
    const r = await call(friendsHandler, { query: { action: 'my-reports', playerId: '3', reporter_id: '3' }, body: { playerId: 3 }, token: ptok1 });
    assert.deepEqual(r.body.reports.map((x: any) => x.id), [Q1, P1]);
    assert.deepEqual(r.body.reports[0].question, { source: 'challenges', id: '7', text: 'نص السؤال' });
    assert.deepEqual((await mine(ptok3)).body.reports.map((x: any) => x.id), [P3, Q3]);

    for (let i = 0; i < 60; i++) {
      db.rows('question_reports').push({ ...row('question_reports', Q1), id: `q-${i}`, created_at: '2026-01-01T00:00:00Z' });
    }
    assert.equal((await mine(ptok1)).body.reports.length, 50);
  });

  test('mark-reports-seen touches the session player\'s replied reports only', async () => {
    const at = '2026-12-16T10:00:00Z';
    for (const [t, id] of [['player_reports', P1], ['player_reports', P3], ['question_reports', Q1], ['question_reports', Q3]]) {
      Object.assign(row(t, id), { admin_reply: 'رد', replied_at: at, reply_seen_at: null });
    }
    db.rows('question_reports').push({ ...row('question_reports', Q1), id: 'no-reply', admin_reply: null, replied_at: null });
    assert.equal((await call(friendsHandler, { method: 'POST', query: { action: 'mark-reports-seen' } })).statusCode, 401);
    assert.equal((await call(friendsHandler, { query: { action: 'mark-reports-seen' }, token: ptok1 })).statusCode, 405);

    // One report: only it, and only the player's own
    assert.equal((await mine(ptok1, 'mark-reports-seen', { reportId: P3 })).statusCode, 200);
    assert.equal((await mine(ptok1, 'mark-reports-seen', { reportId: 'x' })).statusCode, 400);
    assert.deepEqual([P1, P3].map((id) => row('player_reports', id).reply_seen_at), [null, null]);
    await mine(ptok1, 'mark-reports-seen', { reportId: Q1 });
    assert.ok(row('question_reports', Q1).reply_seen_at);
    assert.equal(row('player_reports', P1).reply_seen_at, null);
    // An app from before names none: all of them
    const r = await mine(ptok1, 'mark-reports-seen', { playerId: 3 });
    assert.equal(r.statusCode, 200);
    assert.ok(row('player_reports', P1).reply_seen_at);
    assert.ok(row('question_reports', Q1).reply_seen_at);
    assert.equal(row('player_reports', P3).reply_seen_at, null);
    assert.equal(row('question_reports', Q3).reply_seen_at, null);
    assert.equal(row('question_reports', 'no-reply').reply_seen_at, null);
    assert.ok((await mine(ptok1)).body.reports.every((x: any) => !x.unread));
    assert.ok((await mine(ptok3)).body.reports.every((x: any) => x.unread));

    // A new reply is unread again.
    await reply('reports', { reportId: P1, status: 'reviewed', replyTemplate: 'no_action' });
    assert.equal((await mine(ptok1)).body.reports.find((x: any) => x.id === P1).unread, true);
  });

  test('my-reports requires valid player session (401 without token)', async () => {
    const r = await call(friendsHandler, { method: 'GET', query: { action: 'my-reports' } });
    assert.equal(r.statusCode, 401);
  });

  test('POST ?action=reports rejects empty reply with no status (400)', async () => {
    const r = await call(adminHandler, {
      method: 'POST',
      query: { action: 'reports' },
      body: { reportId: '11111111-1111-4111-8111-111111111111', adminReply: '   ' },
      token: adminTok(),
    });
    assert.equal(r.statusCode, 400);
  });

  test('player report: what is in the box closes it and reaches the reporter, a ready message or my own words', async () => {
    const [found, none] = REPLY_TEMPLATES.player;
    assert.deepEqual([found.text, none.text], ['شكراً لك، راجعنا بلاغك واتخذنا الإجراء المناسب.', 'شكراً لك، راجعنا بلاغك ولم نجد ما يستدعي إجراءً حالياً.']);
    const id = '44444444-4444-4444-8444-444444444444';
    for (const [body, text, template] of [
      [{ replyText: found.text, replyTemplate: 'reviewed' }, found.text, 'reviewed'],
      [{ replyText: none.text, replyTemplate: 'no_action' }, none.text, 'no_action'],
      [{ replyText: ' وجدنا مخالفة\u0000 ونبّهنا اللاعب ' }, 'وجدنا مخالفة ونبّهنا اللاعب', null],
      [{ replyText: `${found.text} وشكراً`, replyTemplate: 'reviewed' }, `${found.text} وشكراً`, null],
    ] as const) {
      db.tables.player_reports = [{ id, reporter_id: 1, reported_id: 2, reason: 'other', note: null, status: 'new', created_at: '2026-12-20T10:00:00Z', reviewed_at: null }];
      db.tables.notifications = [];
      const r = await reply('reports', { reportId: id, status: 'reviewed', ...body });
      assert.deepEqual([r.statusCode, r.body.status, r.body.adminReply], [200, 'reviewed', text]);
      const [saved] = db.rows('player_reports');
      assert.deepEqual([saved.status, saved.admin_reply, saved.reply_template], ['reviewed', text, template]);
      assert.deepEqual(db.rows('notifications').map((n) => [n.receiver_id, n.body]), [['1', text]]);
    }
  });
});

describe('Admin ReportCard & Player MyReportsList UI', () => {
  const pendingReport: any = {
    id: 'r1',
    reportNumber: 4,
    reason: 'cheating',
    note: 'نوت',
    status: 'new',
    createdAt: '2026-12-14T10:00:00Z',
    reviewedAt: null,
    reporter: { id: 1, name: 'Alice', username: 'alice' },
    reported: { id: 2, name: 'Bob', username: 'bob', isBlocked: false },
  };

  test('a question card writes the reply, or edits the saved one', async () => {
    const { QuestionReportCard } = await import('../src/components/Admin/QuestionReportsPanel.tsx');
    const card = (extra: any) => renderToStaticMarkup(
      React.createElement(QuestionReportCard, {
        report: { id: 'q1', source: 'challenges', questionId: '7', questionText: 'نص', place: '', question: null, reason: 'spelling', note: null, status: 'new', createdAt: '2026-12-14T10:00:00Z', reviewedAt: null, reporter: null, ...extra },
        busy: false,
        onStatus: () => {},
        onReply: () => {},
        onOpenQuestion: () => {},
      })
    );
    const html = card({});
    assert.match(html, /<textarea/);
    assert.doesNotMatch(html, /<textarea[^>]*readOnly/i);
    for (const t of REPLY_TEMPLATES.question) assert.match(html, new RegExp(`data-report-template="${t.id}"`));
    assert.match(html, /إرسال الرد/);
    assert.match(card({ status: 'reviewed', adminReply: 'رد' }), /تعديل الرد/);
  });

  test('ReportCard: the box with its two messages, "reviewed" and the block apart; a closed one keeps only the block', async () => {
    const { ReportCard } = await import('../src/components/Admin/ReportsPanel.tsx');
    const card = (extra: any = {}, props: any = {}) => renderToStaticMarkup(
      React.createElement(ReportCard, { report: { ...pendingReport, ...extra }, canManageUsers: true, busy: false, onReply: () => {}, onBlock: () => {}, ...props })
    );
    const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
    const box = ['وُجدت مخالفة', 'لم توجد مخالفة', 'تمت المراجعة'];
    assert.deepEqual(buttons(card()), [...box, 'حظر اللاعب']);
    assert.deepEqual(buttons(card({ message: { body: 'نص', sentAt: null } })), [...box, 'حظر اللاعب'], 'the same for a message');
    assert.match(card(), /<textarea/);
    assert.doesNotMatch(card(), /<textarea[^>]*readOnly/i);
    assert.match(card(), /<button[^>]*disabled=""[^>]*data-report-action="reviewed"/, 'nothing to send yet');
    assert.deepEqual(buttons(card({}, { canManageUsers: false })), box);
    assert.deepEqual(buttons(card({ reported: { ...pendingReport.reported, isBlocked: true } })), box);
    assert.deepEqual(buttons(card({}, { canHandle: false, canManageUsers: false })), []);

    const old = card({ status: 'dismissed', adminReply: 'لم نرى أي مخالفة', adminRepliedAt: '2026-12-14T12:00:00Z' });
    assert.deepEqual(buttons(old), ['حظر اللاعب']);
    assert.match(old, /data-report-saved-reply/);
    assert.ok(old.includes('لم نرى أي مخالفة') && old.includes('تم التجاهل') && !old.includes('<textarea'));
    assert.doesNotMatch(card({ status: 'reviewed' }), /data-report-saved-reply/);
  });

  test('the panel: two sections, opened by what the report is about; the block is apart', async () => {
    const { default: ReportsPanel, sectionOf } = await import('../src/components/Admin/ReportsPanel.tsx');
    assert.equal(sectionOf({}), 'players');
    assert.equal(sectionOf({ message: { body: null, sentAt: null } }), 'messages', 'also after its copy was deleted');
    const { chatStore } = await import('../src/lib/chatStore.ts');
    const panel = () => renderToStaticMarkup(React.createElement(ReportsPanel, { token: 't', canManageUsers: true, askConfirm: () => {} }));
    assert.ok(!panel().includes('data-chat-warnings'), 'not before the chat is shown');
    chatStore.allow(true);
    const html = panel();
    chatStore.allow(false);
    for (const s of ['بلاغات اللاعبين', 'بلاغات الرسائل', 'data-chat-warnings']) assert.ok(html.includes(s), s);
    const block = read('src/components/Admin/ReportsPanel.tsx').split('const block =')[1].split('const numberedReports')[0];
    assert.doesNotMatch(block, /close\(|action=reports/, 'a block closes nothing and sends no reply');
  });

  test('MyReportsList renders empty state, pending state, and admin reply cleanly', async () => {
    const { MyReportsList, MY_REPORTS_EMPTY_TEXT } = await import('../src/components/Settings/MyReportsPage.tsx');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(MyReportsList, { reports: [], loading: false, error: null, onRefresh: () => {} })
    );
    assert.match(emptyHtml, /data-my-reports-empty/);
    assert.ok(emptyHtml.includes(MY_REPORTS_EMPTY_TEXT));

    const listHtml = renderToStaticMarkup(
      React.createElement(MyReportsList, {
        reports: [
          {
            id: 'rep-1',
            reportNumber: 9,
            reason: 'offensive_behavior',
            note: 'سلوك غير لائق',
            status: 'reviewed',
            createdAt: '2026-12-14T10:00:00Z',
            reviewedAt: '2026-12-14T11:00:00Z',
            adminReply: 'تم رصد مخالفة وتم معاقبة الشخص ونشكرك على تبليغك',
            adminRepliedAt: '2026-12-14T11:00:00Z',
            reported: { id: 2, name: 'Bob', username: 'bob' },
          },
          {
            id: 'rep-2',
            reportNumber: 8,
            reason: 'other',
            note: null,
            status: 'new',
            createdAt: '2026-12-13T10:00:00Z',
            reviewedAt: null,
            adminReply: null,
            adminRepliedAt: null,
            reported: { id: 3, name: 'Carl', username: 'carl' },
          },
        ],
        loading: false,
        error: null,
      })
    );
    // A short card each: the reply itself is on the screen of the report
    assert.match(listHtml, /<button[^>]*data-my-report-card="rep-1"[\s\S]*وصل رد[\s\S]*data-my-report-card="rep-2"[\s\S]*قيد المراجعة/);
    assert.ok(!listHtml.includes('تم رصد مخالفة'));
  });

  test('the screen of a report: sent, reviewed, answered, whatever its state', async () => {
    const { MyReportDetails } = await import('../src/components/Settings/MyReportsPage.tsx');
    const show = (over: any) => renderToStaticMarkup(React.createElement(MyReportDetails, { report: {
      id: 'r', reportNumber: 9, reason: 'other', note: 'ما كتبته', status: 'new', createdAt: '2026-12-14T10:00:00Z', reviewedAt: null,
      adminReply: null, adminRepliedAt: null, reported: { id: 2, name: 'Bob', username: 'bob' }, ...over,
    } }));
    assert.match(show({}), /أرسلت البلاغ[\s\S]*ما كتبته[\s\S]*data-my-report-pending="r"[\s\S]*سيظهر الرد هنا/);
    assert.match(show({ status: 'reviewed', adminReply: 'شكراً <b>', reviewedAt: '2026-12-15T10:00:00Z' }), /تمت المراجعة[\s\S]*data-my-report-reply="r"[^>]*>شكراً &lt;b&gt;/);
    assert.match(show({ status: 'dismissed' }), /رُفض البلاغ[\s\S]*أُغلق البلاغ[\s\S]*لم تكتب رداً/);
    assert.doesNotMatch(show({ status: 'reviewed' }), /قيد المراجعة|سيظهر الرد/);
  });

  test('MyReportsList: a question report, the type filter, "رُفض", and an error is not "no reports"', async () => {
    const { MyReportsList, MY_REPORTS_EMPTY_TEXT } = await import('../src/components/Settings/MyReportsPage.tsx');
    const html = renderToStaticMarkup(React.createElement(MyReportsList, {
      reports: [{
        id: 'q1', type: 'question', reason: 'spelling', note: null, status: 'dismissed', createdAt: '2026-12-14T10:00:00Z', reviewedAt: null,
        adminReply: null, adminRepliedAt: null, reported: null, question: { source: 'challenges', id: '7', text: 'نص الآية' },
      }],
      loading: false, error: null,
    }));
    assert.match(html, /data-my-report-type="question"/);
    assert.match(html, /quran-text[^>]*>نص الآية</);
    assert.ok(html.includes('رُفض'));
    assert.equal(html.match(/data-my-reports-filter/g)?.length, 3);

    const failed = renderToStaticMarkup(React.createElement(MyReportsList, { reports: [], loading: false, error: 'تعذر', onRefresh: () => {} }));
    assert.match(failed, /data-my-reports-error/);
    assert.ok(!failed.includes(MY_REPORTS_EMPTY_TEXT));
    assert.ok(failed.includes('إعادة المحاولة'));
  });

  test('settings row: a dot only while a reply is unread; opening the page clears it', async () => {
    const { SettingsRow } = await import('../src/components/Settings/SettingsMenu.tsx');
    const rowHtml = (dotLabel?: string) => renderToStaticMarkup(
      React.createElement(SettingsRow, { id: 'myReports', icon: null, bg: '#fff', color: '#000', text: 'بلاغاتي', onClick: () => {}, dotLabel })
    );
    assert.match(rowHtml('رد جديد من الإدارة'), /data-settings-row-dot/);
    assert.doesNotMatch(rowHtml(), /data-settings-row-dot/);
    assert.match(read('src/components/Settings/SettingsView.tsx'), /<MyReportsPage [^>]*openId=\{openReportId\} onOpen=\{openReport\} onSeen=\{\(\) => setUnreadReportReply\(false\)\} \/>/);
  });

  test('SQL 23: the template ids of the code, one transaction, nothing dropped; its rollback keeps SQL 19', () => {
    const sql = read('supabase/hotfix/23-report-replies.sql').replace(/--.*$/gm, '');
    const ids = [...sql.matchAll(/reply_template IN \(([^)]*)\)/g)].map((m) => m[1].match(/\w+/g));
    assert.deepEqual(ids, [REPLY_TEMPLATES.player.map((t) => t.id), REPLY_TEMPLATES.question.map((t) => t.id)]);
    assert.match(sql, /BEGIN;[\s\S]*COMMIT;/);
    assert.doesNotMatch(sql, /\b(DROP|DELETE FROM|TRUNCATE|UPDATE)\b/i);
    const back = read('supabase/hotfix/23-rollback.sql').replace(/--.*$/gm, '');
    assert.doesNotMatch(back.split('question_reports')[0], /DROP COLUMN IF EXISTS admin_reply/);
  });

  test('new and changed files contain zero emojis', () => {
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
    for (const f of [
      'api/_lib/reportReplies.ts',
      'api/_lib/playerSafety.ts',
      'src/lib/playerBlocks.ts',
      'src/components/Settings/MyReportsPage.tsx',
      'src/components/Settings/SettingsMenu.tsx',
      'src/components/Admin/ReportsPanel.tsx',
      'src/content/guide/account.ts',
      'supabase/hotfix/19-report-replies.sql',
      'supabase/hotfix/23-report-replies.sql',
      'supabase/hotfix/23-rollback.sql',
      'api/_lib/reportReplyRules.ts',
      'src/components/Admin/ReportReplyBox.tsx',
      'src/components/Admin/QuestionReportsPanel.tsx',
      'tests/report-replies.test.ts',
    ]) {
      assert.doesNotMatch(read(f), EMOJI, f);
    }
  });
});
