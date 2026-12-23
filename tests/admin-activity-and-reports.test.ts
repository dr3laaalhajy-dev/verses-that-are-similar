import { describe, it, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import bcrypt from 'bcryptjs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import AdminActivityPanel, { ActivityLogCard } from '../src/components/Admin/AdminActivityPanel.tsx';
import ReportsPanel, { ReportCard } from '../src/components/Admin/ReportsPanel.tsx';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 100;
  dropActivityTable = false;
  from(t: string) {
    return new Query(this, t);
  }
  rows(t: string) {
    return (this.tables[t] ||= []);
  }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict = 'id';
  private max = Infinity;
  private head = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_cols?: string, opts?: any) {
    if (opts?.head) this.head = true;
    return this;
  }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: any) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: any; error: any; count?: number } {
    if (this.table === 'admin_activity_logs' && this.db.dropActivityTable) {
      return { data: null, error: { code: '42P01', message: 'relation "public.admin_activity_logs" does not exist' } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const existing = this.op === 'upsert'
          ? all.find((r) => String(r[this.conflict]) === String(item[this.conflict]))
          : undefined;
        if (existing) {
          Object.assign(existing, item);
          out.push({ ...existing });
        } else {
          const row = { id: item.id ?? this.db.nextId++, ...item };
          all.push(row);
          out.push({ ...row });
        }
      }
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r)));
    const sliced = matched.slice(0, this.max);
    if (this.op === 'update') sliced.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !sliced.includes(r));
    return {
      data: this.head ? null : sliced.map((r) => ({ ...r })),
      error: null,
      count: matched.length,
    };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: r.error } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };
let adminHandler: any;
let challengesHandler: any;

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
  };
}

const tok = (adminId: number, role: string) => signAdminToken({ adminId, role, tv: 0 }, '1h');

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
  challengesHandler = (await import('../api/challenges.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  const now = new Date().toISOString();
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'المؤسس علاء', password: bcrypt.hashSync('p', 4), role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: 1, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 2, username: 'player-2', name: 'خالد', password: bcrypt.hashSync('p', 4), role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 2, activated_at: now, revoked_at: null, token_version: 0 },
    { id: 3, username: 'player-3', name: 'ياسر', password: bcrypt.hashSync('p', 4), role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, player_id: 3, activated_at: now, revoked_at: null, token_version: 0 },
  );
  db.rows('players').push(
    { id: 1, username: 'founder', name: 'علاء', points: 0, cups: 0, isBlocked: false },
    { id: 10, username: 'player10', name: 'سالم', points: 50, cups: 2, isBlocked: false },
  );
});

describe('Founder Activity Log (API & fallback)', () => {
  for (const dropTable of [false, true]) {
    it(`records CO_FOUNDER & ADMIN changes with from->to diffs and enforces Founder-only access (dropTable=${dropTable})`, async () => {
      db.dropActivityTable = dropTable;

      // 1. CO_FOUNDER edits player points 50 -> 120 and blocks player
      const editRes = mockRes();
      await adminHandler({
        method: 'POST',
        query: { action: 'users' },
        headers: { authorization: `Bearer ${tok(2, 'CO_FOUNDER')}` },
        body: { subAction: 'update-info', id: 10, points: 120, cups: 5 },
      } as any, editRes);
      assert.equal(editRes.statusCode, 200);

      const blockRes = mockRes();
      await adminHandler({
        method: 'POST',
        query: { action: 'users' },
        headers: { authorization: `Bearer ${tok(2, 'CO_FOUNDER')}` },
        body: { subAction: 'toggle-block', id: 10, isBlocked: true },
      } as any, blockRes);
      assert.equal(blockRes.statusCode, 200);

      // 2. ADMIN adds a challenge
      const addChRes = mockRes();
      await challengesHandler({
        method: 'POST',
        query: {},
        headers: { authorization: `Bearer ${tok(3, 'ADMIN')}` },
        body: { keyword: 'ربنا لا تزغ قلوبنا', type: 'STANDARD', verses: [{ surah: 'آل عمران', juz: 3 }] },
      } as any, addChRes);
      assert.equal(addChRes.statusCode, 201);

      // 3. CO_FOUNDER & ADMIN are blocked from reading activity-log (403)
      for (const [id, role] of [[2, 'CO_FOUNDER'], [3, 'ADMIN']] as const) {
        const deny = mockRes();
        await adminHandler({
          method: 'GET',
          query: { action: 'activity-log' },
          headers: { authorization: `Bearer ${tok(id, role)}` },
        } as any, deny);
        assert.equal(deny.statusCode, 403);
      }

      // 4. FOUNDER retrieves full activity log with natural Arabic descriptions & before/after diffs
      const listRes = mockRes();
      await adminHandler({
        method: 'GET',
        query: { action: 'activity-log' },
        headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
      } as any, listRes);
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.body.logs.length, 3);

      const updateEntry = listRes.body.logs.find((l: any) => l.action === 'update_player');
      assert.ok(updateEntry);
      assert.match(updateEntry.summary, /قام المساعد المؤسس خالد بتعديل بيانات اللاعب سالم/);
      assert.match(updateEntry.summary, /النقاط من 50 إلى 120/);
      assert.match(updateEntry.summary, /الكؤوس من 2 إلى 5/);
      assert.equal(updateEntry.details.changes[0].from, '50');
      assert.equal(updateEntry.details.changes[0].to, '120');

      const blockEntry = listRes.body.logs.find((l: any) => l.action === 'block_player');
      assert.match(blockEntry.summary, /قام المساعد المؤسس خالد بحظر اللاعب سالم/);

      const challengeEntry = listRes.body.logs.find((l: any) => l.action === 'create_challenge');
      assert.match(challengeEntry.summary, /قام المشرف ياسر بإضافة سؤال جديد/);
    });
  }
});

describe('Reports numbering and search', () => {
  it('returns sequential reportNumber in GET ?action=reports', async () => {
    db.rows('player_reports').push(
      { id: '00000000-0000-4000-8000-000000000002', reporter_id: 1, reported_id: 10, reason: 'cheating', note: 'ثاني بلاغ', status: 'new', created_at: '2026-12-12T12:00:00Z' },
      { id: '00000000-0000-4000-8000-000000000001', reporter_id: 1, reported_id: 10, reason: 'other', note: 'أول بلاغ', status: 'reviewed', created_at: '2026-12-10T10:00:00Z' },
    );
    const res = mockRes();
    await adminHandler({
      method: 'GET',
      query: { action: 'reports' },
      headers: { authorization: `Bearer ${tok(1, 'FOUNDER')}` },
    } as any, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.reports[0].reportNumber, 2);
    assert.equal(res.body.reports[1].reportNumber, 1);
  });

  it('ReportsPanel & ReportCard render report numbers and search box without emojis', () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(ReportCard, {
        report: {
          id: 'r-12',
          reportNumber: 12,
          reason: 'cheating',
          note: 'تلاعب',
          status: 'new',
          createdAt: '2026-12-12T10:00:00Z',
          reviewedAt: null,
          reporter: { id: 1, name: 'A', username: 'alice' },
          reported: { id: 2, name: 'B', username: 'bob', isBlocked: false },
        },
        canManageUsers: true,
        busy: false,
        onReviewed: () => {},
        onAction: () => {},
      })
    );
    assert.match(cardHtml, /data-report-number="12"/);

    const panelHtml = renderToStaticMarkup(
      React.createElement(ReportsPanel, {
        token: 'tok',
        canManageUsers: true,
        askConfirm: () => {},
      })
    );
    assert.match(panelHtml, /data-reports-search/);
  });

  it('AdminActivityPanel & AdminDashboard wire Founder-only activity tab cleanly without emojis', () => {
    const actSrc = readFileSync(new URL('../src/components/Admin/AdminActivityPanel.tsx', import.meta.url), 'utf8');
    const dashSrc = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    assert.doesNotMatch(actSrc, EMOJI);
    assert.match(dashSrc, /canSeeActivityLogTab = isCurrentUserFounder/);
    assert.match(dashSrc, /data-admin-tab="activity"/);
    assert.match(dashSrc, /<AdminActivityPanel token=\{token\}/);

    const card = renderToStaticMarkup(
      React.createElement(ActivityLogCard, {
        entry: {
          id: 1,
          actorAdminId: 2,
          actorPlayerId: 2,
          actorName: 'خالد',
          actorUsername: 'khalid',
          actorRole: 'CO_FOUNDER',
          action: 'update_player',
          summary: 'قام المساعد المؤسس خالد بتعديل بيانات اللاعب سالم: النقاط من 50 إلى 120',
          targetType: 'player',
          targetId: '10',
          targetName: 'سالم',
          details: { changes: [{ field: 'points', label: 'النقاط', from: '50', to: '120' }] },
          createdAt: '2026-12-14T12:00:00Z',
        },
      })
    );
    assert.match(card, /مساعد مؤسس/);
    assert.match(card, /من 50 إلى 120/);
    assert.match(card, /120/);

    const panel = renderToStaticMarkup(React.createElement(AdminActivityPanel, { token: 'tok' }));
    assert.match(panel, /data-activity-panel/);
    assert.match(panel, /data-activity-search/);
  });
});
