/**
 * Admin replies to player reports + player "بلاغاتي" screen.
 * Offline unit & SSR tests covering:
 *  - Admin POST ?action=reports with adminReply (both native SQL column & system_settings fallback)
 *  - Notification delivery to reporter on admin reply
 *  - Player GET ?action=friends&action=my-reports (session required, own reports only, zero admin leaks)
 *  - ReportCard reply editor + quick reply templates + saved reply view
 *  - MyReportsList UI (empty state, pending state, admin reply card) + zero emojis
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, Row[]> = {};
  missingReplyCol = false;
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
  private cols = '*';
  constructor(private db: FakeDb, private table: string) {}
  select(c = '*', o?: any) { this.cols = c; if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not() { return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private run() {
    if (
      this.db.missingReplyCol &&
      this.table === 'player_reports' &&
      ((this.op === 'select' && this.cols.includes('admin_reply')) ||
        (this.op === 'update' && this.payload && 'admin_reply' in this.payload))
    ) {
      return { data: null, error: { code: '42703', message: 'column "admin_reply" does not exist' } };
    }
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
  process.env.REQUIRE_PLAYER_TOKEN = 'true';
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  await mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  jwtLib = await import('../api/_lib/jwt.ts');
  sessionLib = await import('../api/_lib/playerSession.ts');
  adminHandler = (await import('../api/admin.ts')).default;
  friendsHandler = (await import('../api/friends.ts')).default;
});

function seed() {
  db.tables = {};
  db.missingReplyCol = false;
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', points: 50, isBlocked: false, uniquePlayerId: 'MT-AAAA' },
    { id: 2, name: 'Bob', username: 'bob', points: 20, isBlocked: false, uniquePlayerId: 'MT-BBBB' },
    { id: 3, name: 'Carl', username: 'carl', points: 10, isBlocked: false, uniquePlayerId: 'MT-CCCC' },
  );
  db.rows('admins').push(
    { id: 1, player_id: 1, name: 'Founder', username: 'founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, revoked_at: null, token_version: 0 },
  );
  db.rows('player_sessions').push(
    { id: 's-1', player_id: 1, token_hash: sessionLib.hashSessionToken('ptok-1'), revoked_at: null, expires_at: null },
    { id: 's-3', player_id: 3, token_hash: sessionLib.hashSessionToken('ptok-3'), revoked_at: null, expires_at: null },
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
}

beforeEach(seed);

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

  for (const missingCol of [false, true]) {
    test(`saves admin reply, moves new->reviewed, notifies reporter, and shows in my-reports (missingCol=${missingCol})`, async () => {
      db.missingReplyCol = missingCol;
      const reportId = '11111111-1111-4111-8111-111111111111';
      const replyText = 'تم رصد مخالفة وتم معاقبة الشخص ونشكرك على تبليغك';

      const postRes = await call(adminHandler, {
        method: 'POST',
        query: { action: 'reports' },
        body: { reportId, adminReply: replyText },
        token: adminTok(),
      });
      assert.equal(postRes.statusCode, 200);
      assert.equal(postRes.body.status, 'reviewed');
      assert.equal(postRes.body.adminReply, replyText);
      assert.ok(postRes.body.adminRepliedAt);

      // Admin GET sees the reply
      const adminGet = await call(adminHandler, {
        method: 'GET',
        query: { action: 'reports' },
        token: adminTok(),
      });
      assert.equal(adminGet.statusCode, 200);
      const adminItem = adminGet.body.reports.find((r: any) => r.id === reportId);
      assert.equal(adminItem.adminReply, replyText);

      // Notification sent to reporter (player 1) linking to My Reports
      const notif = db.rows('notifications').find((n) => String(n.receiver_id) === '1');
      assert.ok(notif, 'reporter notification should be created');
      assert.equal(notif.target_url, '/settings?page=myReports');
      assert.equal(notif.body, replyText);

      // Reporter GET ?action=my-reports sees ONLY their own report + admin reply
      const issued = await sessionLib.issuePlayerSession(1, { db: proxyDb, maxActiveSessions: 5 });
      const myRes = await call(friendsHandler, {
        method: 'GET',
        query: { action: 'my-reports' },
        token: issued.token,
      });
      assert.equal(myRes.statusCode, 200);
      assert.equal(myRes.body.reports.length, 1);
      assert.equal(myRes.body.reports[0].id, reportId);
      assert.equal(myRes.body.reports[0].adminReply, replyText);
      assert.equal(myRes.body.reports[0].status, 'reviewed');
      assert.deepEqual(myRes.body.reports[0].reported, { id: 2, name: 'Bob', username: 'bob' });

      // Never leak reviewed_by or admin details
      const jsonStr = JSON.stringify(myRes.body);
      assert.ok(!jsonStr.includes('reviewed_by'));
      assert.ok(!jsonStr.includes('reviewedBy'));
    });
  }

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
});

describe('Admin ReportCard & Player MyReportsList UI', () => {
  test('ReportCard shows quick reply templates, textarea, and saved reply bubble', async () => {
    const { ReportCard, QUICK_ADMIN_REPORT_REPLIES } = await import('../src/components/Admin/ReportsPanel.tsx');
    assert.ok(QUICK_ADMIN_REPORT_REPLIES.includes('لم نرى أي مخالفة'));
    assert.ok(QUICK_ADMIN_REPORT_REPLIES.includes('تم رصد مخالفة وتم معاقبة الشخص ونشكرك على تبليغك'));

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
    const editorHtml = renderToStaticMarkup(
      React.createElement(ReportCard, {
        report: pendingReport,
        canManageUsers: true,
        busy: false,
        onStatus: () => {},
        onBlock: () => {},
        onReply: () => {},
      })
    );
    assert.match(editorHtml, /data-report-reply-editor/);
    assert.match(editorHtml, /data-report-reply-input/);
    assert.match(editorHtml, /لم نرى أي مخالفة/);
    assert.match(editorHtml, /تم رصد مخالفة وتم معاقبة الشخص ونشكرك على تبليغك/);
    assert.match(editorHtml, /إرسال الرد/);

    const repliedHtml = renderToStaticMarkup(
      React.createElement(ReportCard, {
        report: { ...pendingReport, status: 'reviewed', adminReply: 'لم نرى أي مخالفة', adminRepliedAt: '2026-12-14T12:00:00Z' },
        canManageUsers: false,
        busy: false,
        onStatus: () => {},
        onBlock: () => {},
        onReply: () => {},
      })
    );
    assert.match(repliedHtml, /data-report-saved-reply/);
    assert.match(repliedHtml, /لم نرى أي مخالفة/);
    assert.match(repliedHtml, /تعديل الرد/);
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
    assert.match(listHtml, /data-my-report-reply="rep-1"/);
    assert.ok(listHtml.includes('تم رصد مخالفة وتم معاقبة الشخص ونشكرك على تبليغك'));
    assert.match(listHtml, /data-my-report-pending="rep-2"/);
    assert.ok(listHtml.includes('بلاغك قيد المراجعة'));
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
      'tests/report-replies.test.ts',
    ]) {
      assert.doesNotMatch(read(f), EMOJI, f);
    }
  });
});
