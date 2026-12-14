/**
 * Tests for:
 *  1) Role-scoped admin notification history & mutation guards
 *     - FOUNDER sees complete history across all admins and system broadcasts
 *     - Non-FOUNDER (CO_FOUNDER) only sees notifications they sent
 *  2) Founder Activity Log deep-linking & 3s highlight navigation
 */
import { describe, it, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { resolveActivityNavigationTarget } from '../src/lib/adminActivityNavigation.ts';
import { ActivityLogCard } from '../src/components/Admin/AdminActivityPanel.tsx';

type Row = Record<string, any>;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 500;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  private head = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: any) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private run() {
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const row = { id: item.id ?? `id-${this.db.nextId++}`, created_at: new Date().toISOString(), ...item };
        all.push(row);
        out.push({ ...row });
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
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: null }); }
  single() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.data?.[0] ? null : { message: 'none' } }); }
}

const db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({ status: 'ok' }) }),
};

let notificationsHandler: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  await mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  notificationsHandler = (await import('../api/notifications.ts')).default;
});

beforeEach(() => {
  db.tables = {};
  db.rows('admins').push(
    { id: 1, player_id: 1, name: 'علاء المؤسس', username: 'founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, revoked_at: null, token_version: 0 },
    { id: 2, player_id: 2, name: 'أحمد المساعد', username: 'ahmed_cf', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, revoked_at: null, token_version: 0 },
    { id: 3, player_id: 3, name: 'سالم المساعد', username: 'salem_cf', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, revoked_at: null, token_version: 0 },
    { id: 4, player_id: 4, name: 'مشرف الأسئلة', username: 'mod4', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, revoked_at: null, token_version: 0 },
  );
  db.rows('notifications').push(
    { id: 'n-founder', title: 'إعلان المؤسس', body: 'رسالة من المؤسس', sender_role: 'FOUNDER', sender_name: 'علاء المؤسس', sender_admin_id: 1, receiver_id: null, created_at: '2026-12-14T12:00:00Z' },
    { id: 'n-cf2', title: 'تنبيه أحمد', body: 'رسالة من المساعد أحمد', sender_role: 'CO_FOUNDER', sender_name: 'أحمد المساعد', sender_admin_id: 2, receiver_id: '10', created_at: '2026-12-14T11:30:00Z' },
    { id: 'n-cf3-log', title: 'تنبيه سالم المسجل بالسجل', body: 'رسالة من سالم', sender_role: 'CO_FOUNDER', sender_name: 'سالم المساعد', receiver_id: null, created_at: '2026-12-14T11:00:00Z' },
    { id: 'n-system', title: 'تنبيه نظامي', body: 'أذكار الصباح', receiver_id: null, created_at: '2026-12-14T09:00:00Z' },
  );
  db.rows('admin_activity_logs').push({
    id: 10,
    actor_admin_id: 3,
    actor_player_id: 3,
    actor_name: 'سالم المساعد',
    actor_username: 'salem_cf',
    actor_role: 'CO_FOUNDER',
    action: 'send_notification',
    summary: 'أرسل سالم إشعاراً',
    target_type: 'notification',
    target_id: 'n-cf3-log',
    details: { notificationIds: ['n-cf3-log'] },
    created_at: '2026-12-14T11:00:00Z',
  });
  db.rows('device_tokens').push({ id: 1 }, { id: 2 });
});

async function call(opts: { method?: string; query?: any; body?: any; token?: string }) {
  let statusCode = 200;
  let body: any = null;
  const req: any = {
    method: opts.method ?? 'GET',
    query: opts.query ?? {},
    body: opts.body ?? {},
    headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
  };
  const res: any = {
    setHeader() { return this; },
    status(c: number) { statusCode = c; return this; },
    json(b: any) { body = b; return this; },
    end() { return this; },
  };
  await notificationsHandler(req, res);
  return { statusCode, body };
}

describe('Role-scoped admin notification history', () => {
  const tok = (id: number, role: string) => signAdminToken({ adminId: id, role, tv: 0 }, '1h');

  it('rejects unauthenticated (401) and plain ADMIN (403)', async () => {
    assert.equal((await call({ query: { action: 'admin-history' } })).statusCode, 401);
    assert.equal((await call({ query: { action: 'admin-history' }, token: tok(4, 'ADMIN') })).statusCode, 403);
  });

  it('FOUNDER sees the full history (Founder, Co-Founders, and System notifications)', async () => {
    const res = await call({ query: { action: 'admin-history' }, token: tok(1, 'FOUNDER') });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.scope, 'all');
    assert.deepEqual(
      res.body.notifications.map((n: any) => n.id),
      ['n-founder', 'n-cf2', 'n-cf3-log', 'n-system']
    );
    assert.equal(res.body.deviceTokensCount, 2);
  });

  it('CO_FOUNDER only sees notifications they themselves sent', async () => {
    const resCf2 = await call({ query: { action: 'admin-history' }, token: tok(2, 'CO_FOUNDER') });
    assert.equal(resCf2.statusCode, 200);
    assert.equal(resCf2.body.scope, 'own');
    assert.deepEqual(resCf2.body.notifications.map((n: any) => n.id), ['n-cf2']);

    const resCf3 = await call({ query: { action: 'admin-history' }, token: tok(3, 'CO_FOUNDER') });
    assert.equal(resCf3.statusCode, 200);
    assert.equal(resCf3.body.scope, 'own');
    assert.deepEqual(resCf3.body.notifications.map((n: any) => n.id), ['n-cf3-log']);
  });

  it('CO_FOUNDER cannot edit or delete Founder notifications (403), while FOUNDER can', async () => {
    const blockedEdit = await call({
      method: 'PUT',
      query: { action: 'update' },
      body: { id: 'n-founder', title: 'تعديل', body: 'نص' },
      token: tok(2, 'CO_FOUNDER'),
    });
    assert.equal(blockedEdit.statusCode, 403);

    const blockedDel = await call({
      method: 'DELETE',
      query: { action: 'delete', id: 'n-founder' },
      token: tok(2, 'CO_FOUNDER'),
    });
    assert.equal(blockedDel.statusCode, 403);

    const ownDel = await call({
      method: 'DELETE',
      query: { action: 'delete', id: 'n-cf2' },
      token: tok(2, 'CO_FOUNDER'),
    });
    assert.equal(ownDel.statusCode, 200);

    const founderDel = await call({
      method: 'DELETE',
      query: { action: 'delete', id: 'n-cf3-log' },
      token: tok(1, 'FOUNDER'),
    });
    assert.equal(founderDel.statusCode, 200);
  });
});

describe('Founder Activity Log navigation & 3s highlight', () => {
  it('resolves every activity targetType to its exact Admin tab and glow selector', () => {
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'report', targetId: 'rep-uuid-1' }),
      { tab: 'reports', targetId: 'rep-uuid-1', highlightSelector: '[data-report-card="rep-uuid-1"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'player', targetId: '42', targetName: 'سالم' }),
      { tab: 'users', targetId: '42', fallbackSearch: 'سالم', highlightSelector: '[data-user-item="42"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'rating', targetId: 'rat-7' }),
      { tab: 'ratings', targetId: 'rat-7', highlightSelector: '[data-rating-card="rat-7"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'challenge', targetId: '99', summary: 'تعديل سؤال في قسم تكملة الآية' }),
      { tab: 'COMPLETION', targetId: '99', highlightSelector: '[data-challenge-card="99"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'who_am_i_category', targetId: 'cat-1' }),
      { tab: 'who_am_i', targetId: 'cat-1', subMode: 'categories', highlightSelector: '[data-who-am-i-category="cat-1"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'who_am_i_question', targetId: 'q-12' }),
      { tab: 'who_am_i', targetId: 'q-12', subMode: 'questions', highlightSelector: '[data-who-am-i-question="q-12"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'notification', targetId: 'notif-5' }),
      { tab: 'notifications', targetId: 'notif-5', highlightSelector: '[data-notification-history-id="notif-5"]' }
    );
    assert.deepEqual(
      resolveActivityNavigationTarget({ targetType: 'whats_new', targetId: 'upd-3' }),
      { tab: 'app_update', targetId: 'upd-3', highlightSelector: '[data-whats-new-album="upd-3"]' }
    );
  });

  it('ActivityLogCard renders interactive link button when onNavigate is provided', () => {
    const html = renderToStaticMarkup(
      React.createElement(ActivityLogCard, {
        entry: {
          id: 7,
          actorAdminId: 2,
          actorPlayerId: 2,
          actorName: 'أحمد',
          actorUsername: 'ahmed',
          actorRole: 'CO_FOUNDER',
          action: 'dismiss_report',
          summary: 'قام المساعد أحمد بتجاهل البلاغ',
          targetType: 'report',
          targetId: 'rep-1',
          targetName: null,
          details: null,
          createdAt: '2026-12-14T12:00:00Z',
        },
        onNavigate: () => {},
      })
    );
    assert.match(html, /data-activity-clickable="true"/);
    assert.match(html, /role="button"/);
    assert.match(html, /الانتقال إلى العنصر/);
  });

  it('CSS includes admin-target-glow pulse animation and edited files remain emoji-free', () => {
    const css = read('src/index.css');
    assert.match(css, /\.admin-target-glow/);
    assert.match(css, /@keyframes adminTargetPulse/);

    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
    for (const f of [
      'api/_lib/notificationHistoryScope.ts',
      'src/lib/adminActivityNavigation.ts',
      'src/components/Admin/AdminActivityPanel.tsx',
      'src/components/Admin/ReportsPanel.tsx',
      'src/components/Admin/RatingsPanel.tsx',
      'tests/activity-nav-and-notification-scope.test.ts',
    ]) {
      assert.doesNotMatch(read(f), EMOJI, f);
    }
  });
});
