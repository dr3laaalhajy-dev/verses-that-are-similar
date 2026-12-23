/**
 * App rating & feedback notes end-to-end tests:
 *  - api/settings.ts?target=app-rating (via api/_lib/appRatingHandler.ts)
 *  - api/admin.ts?action=ratings (GET list + stats + newCount, POST mark reviewed)
 *  - SQL 14 (14-app-ratings.sql & 14-rollback.sql)
 *  - src/lib/appRating.ts & SettingsView integration
 *  - src/components/Admin/RatingsPanel.tsx & AdminDashboard integration
 *  - No emojis in any new/changed files
 * Offline run:
 *   node --import tsx --experimental-test-module-mocks --test tests/app-ratings.test.ts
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
  failing = new Set<string>();
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private opts: any = null;
  private max = Infinity;
  private head = false;
  private orderCol: string | null = null;
  private orderAsc = true;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  lte(c: string, v: any) { this.filters.push((r) => String(r[c]) <= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order(c: string, o?: { ascending?: boolean }) {
    this.orderCol = c;
    this.orderAsc = o?.ascending !== false;
    return this;
  }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: any) { this.op = 'upsert'; this.payload = d; this.opts = o; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: any; error: any; count?: number } {
    if (this.db.failing.has(this.table)) {
      return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        if (this.op === 'upsert' && this.opts?.onConflict) {
          const keys = String(this.opts.onConflict).split(',');
          const existing = all.find((r) => keys.every((k) => r[k] != null && String(r[k]) === String(item[k])));
          if (existing) {
            Object.assign(existing, item);
            out.push({ ...existing });
            continue;
          }
        }
        const id = this.table === 'player_sessions'
          ? `sess-${++this.db.seq}`
          : this.table === 'app_ratings'
            ? `00000000-0000-4000-8000-${String(++this.db.seq).padStart(12, '0')}`
            : item.id ?? all.length + 100;
        const nowIso = new Date().toISOString();
        const row = this.table === 'player_sessions'
          ? { id, revoked_at: null, revoked_reason: null, ...item }
          : this.table === 'app_ratings'
            ? { id, status: 'new', created_at: nowIso, updated_at: nowIso, reviewed_at: null, reviewed_by: null, ...item }
            : { id, ...item };
        all.push(row);
        out.push({ ...row });
      }
      return { data: out, error: null };
    }
    let matched = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.orderCol) {
      const col = this.orderCol;
      const asc = this.orderAsc;
      matched = matched.slice().sort((a, b) => {
        const av = String(a[col] ?? '');
        const bv = String(b[col] ?? '');
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    matched = matched.slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: this.head ? null : matched.map((r) => ({ ...r })), error: null, count: matched.length };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  rpc: async () => ({ data: null, error: null }),
};

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    setHeader() {},
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

let S: typeof import('../api/_lib/playerSession.ts');
let jwtLib: typeof import('../api/_lib/jwt.ts');
let settingsHandler: any;
let adminHandler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  S = await import('../api/_lib/playerSession.ts');
  jwtLib = await import('../api/_lib/jwt.ts');
  settingsHandler = (await import('../api/settings.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows('players').push(
    { id: 1, name: 'أحمد', username: 'ahmed', uniquePlayerId: 'MT-AAAA', isBlocked: false, password: 'hash' },
    { id: 2, name: 'سارة', username: 'sara', uniquePlayerId: 'MT-BBBB', isBlocked: false, password: 'hash' },
    { id: 3, name: 'عمر', username: 'omar', uniquePlayerId: 'MT-CCCC', isBlocked: false, password: 'hash' },
  );
  db.rows('admins').push(
    { id: 1, username: 'founder', name: 'المؤسس', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: false, player_id: 1, revoked_at: null, token_version: 0 },
    { id: 2, username: 'mod', name: 'مشرف', role: 'ADMIN', isSuperAdmin: false, canManageUsers: false, player_id: 3, revoked_at: null, token_version: 0 },
  );
});

const playerToken = async (id: number) => (await S.issuePlayerSession(id, { db: proxyDb, maxActiveSessions: 5 })).token;

async function call(handler: any, opts: { method?: string; body?: any; query?: any; token?: string | null }) {
  const res = mockRes();
  const headers: Record<string, string> = { 'x-vercel-forwarded-for': '203.0.113.10' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const origErr = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    await handler({ method: opts.method ?? 'POST', body: opts.body, query: opts.query ?? {}, headers } as any, res);
  } finally {
    console.error = origErr;
    console.warn = origWarn;
  }
  return res;
}

describe('player rating submission (api/settings.ts?target=app-rating)', () => {
  test('requires a valid player session token (401 without or invalid token)', async () => {
    const r1 = await call(settingsHandler, { query: { target: 'app-rating' }, body: { rating: 5, note: 'ممتاز' } });
    assert.equal(r1.statusCode, 401);
    const r2 = await call(settingsHandler, { query: { target: 'app-rating' }, token: 'bad-token', body: { rating: 5 } });
    assert.equal(r2.statusCode, 401);
    assert.equal(db.rows('app_ratings').length, 0);
  });

  test('rejects non-POST methods with 405', async () => {
    const t = await playerToken(2);
    const r = await call(settingsHandler, { method: 'GET', query: { target: 'app-rating' }, token: t });
    assert.equal(r.statusCode, 405);
  });

  test('validates rating stars (1..5 integer) and note length (<= 500)', async () => {
    const t = await playerToken(2);
    for (const bad of [0, 6, -1, 3.5, 'abc', null, undefined]) {
      const r = await call(settingsHandler, { query: { target: 'app-rating' }, token: t, body: { rating: bad } });
      assert.equal(r.statusCode, 400, `rating=${String(bad)}`);
    }
    const tooLong = await call(settingsHandler, {
      query: { target: 'app-rating' },
      token: t,
      body: { rating: 5, note: 'أ'.repeat(501) },
    });
    assert.equal(tooLong.statusCode, 400);
    assert.equal(db.rows('app_ratings').length, 0);
  });

  test('saves rating & note tied to session player_id, and re-rating replaces the previous row', async () => {
    const t = await playerToken(2);
    const first = await call(settingsHandler, {
      query: { target: 'app-rating' },
      token: t,
      body: { playerId: 999, rating: 4, note: '  تطبيق رائع جداً  ' },
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.success, true);
    assert.equal(db.rows('app_ratings').length, 1);
    assert.equal(db.rows('app_ratings')[0].player_id, 2);
    assert.equal(db.rows('app_ratings')[0].rating, 4);
    assert.equal(db.rows('app_ratings')[0].note, 'تطبيق رائع جداً');
    assert.equal(db.rows('app_ratings')[0].status, 'new');

    // Simulate admin reviewing the first rating
    db.rows('app_ratings')[0].status = 'reviewed';
    db.rows('app_ratings')[0].reviewed_at = '2026-12-14T00:00:00Z';
    db.rows('app_ratings')[0].reviewed_by = 1;

    // Player submits an updated rating with empty note: replaces existing row and resets status to 'new'
    const second = await call(settingsHandler, {
      query: { target: 'app-rating' },
      token: t,
      body: { rating: 5, note: '   ' },
    });
    assert.equal(second.statusCode, 200);
    assert.equal(db.rows('app_ratings').length, 1);
    assert.equal(db.rows('app_ratings')[0].rating, 5);
    assert.equal(db.rows('app_ratings')[0].note, null);
    assert.equal(db.rows('app_ratings')[0].status, 'new');
    assert.equal(db.rows('app_ratings')[0].reviewed_at, null);
    assert.equal(db.rows('app_ratings')[0].reviewed_by, null);
  });

  test('returns 500 with Arabic error if DB fails', async () => {
    db.failing.add('app_ratings');
    const t = await playerToken(2);
    const r = await call(settingsHandler, { query: { target: 'app-rating' }, token: t, body: { rating: 5, note: 'test' } });
    assert.equal(r.statusCode, 500);
    assert.ok(typeof r.body.error === 'string' && r.body.error.length > 0);
  });
});

describe('admin ratings endpoint (api/admin.ts?action=ratings)', () => {
  const founderToken = () => jwtLib.signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');
  const modToken = () => jwtLib.signAdminToken({ adminId: 2, role: 'ADMIN', tv: 0 }, '1h');

  test('requires admin token (401 without token or with player token)', async () => {
    assert.equal((await call(adminHandler, { method: 'GET', query: { action: 'ratings' } })).statusCode, 401);
    const pTok = await playerToken(2);
    assert.equal((await call(adminHandler, { method: 'GET', query: { action: 'ratings' }, token: pTok })).statusCode, 401);
  });

  test('GET returns ratings, safe player identity, stats, and handles deleted accounts (player_id=null)', async () => {
    db.rows('app_ratings').push(
      {
        id: '11111111-1111-4111-8111-111111111111',
        player_id: 2,
        rating: 5,
        note: 'ممتاز ومفيد جداً',
        status: 'new',
        created_at: '2026-12-14T05:00:00Z',
        updated_at: '2026-12-14T06:00:00Z',
        reviewed_at: null,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        player_id: null,
        rating: 3,
        note: null,
        status: 'reviewed',
        created_at: '2026-12-13T05:00:00Z',
        updated_at: '2026-12-13T05:00:00Z',
        reviewed_at: '2026-12-13T06:00:00Z',
      }
    );

    const r = await call(adminHandler, { method: 'GET', query: { action: 'ratings' }, token: modToken() });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.newCount, 1);
    assert.equal(r.body.totalCount, 2);
    assert.equal(r.body.notesCount, 1);
    assert.equal(r.body.averageRating, 4);
    assert.deepEqual(r.body.distribution, { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 });
    assert.equal(r.body.ratings.length, 2);
    assert.deepEqual(r.body.ratings[0].player, { id: 2, name: 'سارة', username: 'sara' });
    assert.equal(r.body.ratings[0].player.password, undefined);
    assert.equal(r.body.ratings[1].player, null);
  });

  test('POST marks rating as reviewed, validates input, and handles missing row', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    db.rows('app_ratings').push({
      id,
      player_id: 2,
      rating: 4,
      note: 'أضيفوا ميزة البحث',
      status: 'new',
      created_at: '2026-12-14T05:00:00Z',
      updated_at: '2026-12-14T05:00:00Z',
      reviewed_at: null,
      reviewed_by: null,
    });

    const bad = await call(adminHandler, {
      method: 'POST',
      query: { action: 'ratings' },
      token: founderToken(),
      body: { ratingId: 'not-a-uuid', status: 'reviewed' },
    });
    assert.equal(bad.statusCode, 400);

    const notFound = await call(adminHandler, {
      method: 'POST',
      query: { action: 'ratings' },
      token: founderToken(),
      body: { ratingId: '99999999-9999-4999-8999-999999999999', status: 'reviewed' },
    });
    assert.equal(notFound.statusCode, 404);

    const ok = await call(adminHandler, {
      method: 'POST',
      query: { action: 'ratings' },
      token: founderToken(),
      body: { ratingId: id, status: 'reviewed' },
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.status, 'reviewed');
    assert.equal(db.rows('app_ratings')[0].status, 'reviewed');
    assert.equal(db.rows('app_ratings')[0].reviewed_by, 1);
  });
});

describe('SQL 14 and rollback', () => {
  const sql = read('supabase/hotfix/14-app-ratings.sql');
  const rb = read('supabase/hotfix/14-rollback.sql');

  test('table definition, constraints, RLS, and server-only privileges', () => {
    assert.match(sql, /BEGIN;[\s\S]*COMMIT;/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.app_ratings/);
    assert.match(sql, /player_id\s+integer\s+REFERENCES public\.players\(id\) ON DELETE SET NULL/);
    assert.match(sql, /CONSTRAINT app_ratings_player_unique UNIQUE \(player_id\)/);
    assert.match(sql, /CHECK \(rating >= 1 AND rating <= 5\)/);
    assert.match(sql, /CHECK \(note IS NULL OR char_length\(note\) <= 500\)/);
    assert.match(sql, /CHECK \(status IN \('new', 'reviewed'\)\)/);
    assert.match(sql, /ALTER TABLE public\.app_ratings ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /REVOKE ALL ON public\.app_ratings FROM PUBLIC;/);
    assert.match(sql, /REVOKE ALL ON public\.app_ratings FROM anon, authenticated;/);
    assert.doesNotMatch(sql, /CREATE POLICY|GRANT /);
  });

  test('rollback drops app_ratings inside a transaction', () => {
    assert.match(rb, /BEGIN;\s*\nDROP TABLE IF EXISTS public\.app_ratings;\s*\nCOMMIT;/);
    assert.match(rb, /to_regclass\('public\.app_ratings'\)/);
  });
});

describe('client helper, SettingsView, RatingsPanel, and AdminDashboard UI', () => {
  test('submitAppRating validates stars, cleans note, and handles success/error/network', async () => {
    const L = await import('../src/lib/appRating.ts');
    const bad = await L.submitAppRating(0, 'test');
    assert.equal(bad.ok, false);

    const sent: any[] = [];
    const okFetch = (async (url: string, init?: any) => {
      sent.push({ url, init });
      return new Response(JSON.stringify({ success: true, message: L.APP_RATING_SENT_MESSAGE }), { status: 200 });
    }) as typeof fetch;

    const ok = await L.submitAppRating(5, `  ملاحظة  \r\n${'س'.repeat(600)}`, okFetch);
    assert.equal(ok.ok, true);
    assert.equal(sent[0].url, '/api/settings?target=app-rating');
    const body = JSON.parse(sent[0].init.body);
    assert.equal(body.rating, 5);
    assert.equal(body.note.length, 500);

    const errFetch = (async () => new Response(JSON.stringify({ error: 'خطأ من الخادم' }), { status: 400 })) as unknown as typeof fetch;
    assert.deepEqual(await L.submitAppRating(4, 'جيد', errFetch), { ok: false, message: 'خطأ من الخادم' });

    const unauthFetch = (async () => new Response(JSON.stringify({ code: 'SESSION_INVALID' }), { status: 401 })) as unknown as typeof fetch;
    const unauthRes = await L.submitAppRating(4, 'جيد', unauthFetch);
    assert.equal(unauthRes.ok, false);
    assert.ok(unauthRes.message.includes('جلسة الدخول'));

    const downFetch = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    assert.deepEqual(await L.submitAppRating(4, 'جيد', downFetch), { ok: false, message: L.APP_RATING_NETWORK_ERROR });
  });

  test('RatingsPanel renders dedicated error empty state instead of 0.0 summary on failure', () => {
    const panel = read('src/components/Admin/RatingsPanel.tsx');
    assert.match(panel, /error && ratings\.length === 0/);
    assert.match(panel, /data-ratings-error-empty/);
  });

  test('SettingsView submits rating to server before closing and handles errors', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    assert.match(view, /submitAppRating\(ratingInput, ratingNote\)/);
    assert.match(view, /data-settings-rate-error/);
    assert.match(view, /id="app-rating-note"/);
    assert.match(view, /htmlFor="app-rating-note"/);
  });

  test('AdminDashboard integrates the ratings tab, badge, and panel', () => {
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.match(dash, /data-admin-tab="ratings"/);
    assert.match(dash, /data-ratings-badge/);
    assert.match(dash, /action=ratings/);
    assert.match(dash, /<RatingsPanel canHandle=\{allows\('ratings', 'handle'\)\} token=\{token\} onNewCount=\{setRatingsNewCount\} \/>/);
    assert.match(dash, /التقييم والملاحظات/);
  });

  test('RatingsPanel renders summary, cards, filters, and action button cleanly', async () => {
    const { RatingCard, RatingsSummaryCard, filterRatings } = await import('../src/components/Admin/RatingsPanel.tsx');
    const items = [
      {
        id: 'r1',
        rating: 5,
        note: 'تطبيق رائع ومفيد',
        status: 'new' as const,
        createdAt: '2026-12-14T05:00:00Z',
        updatedAt: '2026-12-14T05:00:00Z',
        reviewedAt: null,
        player: { id: 2, name: 'سارة', username: 'sara' },
      },
      {
        id: 'r2',
        rating: 3,
        note: null,
        status: 'reviewed' as const,
        createdAt: '2026-12-13T05:00:00Z',
        updatedAt: '2026-12-13T05:00:00Z',
        reviewedAt: '2026-12-13T06:00:00Z',
        player: null,
      },
    ];

    const summaryHtml = renderToStaticMarkup(
      React.createElement(RatingsSummaryCard, {
        summary: { totalCount: 2, newCount: 1, notesCount: 1, averageRating: 4, distribution: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 } },
        starFilter: null,
        onSelectStar: () => {},
      })
    );
    assert.ok(summaryHtml.includes('4.0'));
    assert.ok(summaryHtml.includes('إجمالي التقييمات'));

    const cardNew = renderToStaticMarkup(
      React.createElement(RatingCard, { item: items[0], busy: false, onMarkReviewed: () => {} })
    );
    for (const t of ['تطبيق رائع ومفيد', 'سارة', '@sara', 'جديد', 'تمت المراجعة', '(5/5)', 'ممتاز ومفيد']) {
      assert.ok(cardNew.includes(t), t);
    }

    const cardDone = renderToStaticMarkup(
      React.createElement(RatingCard, { item: items[1], busy: false, onMarkReviewed: () => {} })
    );
    assert.ok(cardDone.includes('حساب محذوف'));
    assert.ok(!cardDone.includes('data-rating-action="reviewed"'));

    assert.equal(filterRatings(items, 'all', null).length, 2);
    assert.equal(filterRatings(items, 'new', null).length, 1);
    assert.equal(filterRatings(items, 'with_notes', null).length, 1);
    assert.equal(filterRatings(items, 'all', 3).length, 1);
  });
});

test('no emoji in new or changed files', () => {
  const files = [
    'api/_lib/appRatingHandler.ts',
    'src/lib/appRating.ts',
    'src/components/Admin/RatingsPanel.tsx',
    'src/components/Settings/SettingsView.tsx',
    'src/components/Admin/AdminDashboard.tsx',
    'supabase/hotfix/14-app-ratings.sql',
    'supabase/hotfix/14-rollback.sql',
    'tests/app-ratings.test.ts',
  ];
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
  for (const f of files) {
    assert.doesNotMatch(read(f), EMOJI, f);
  }
});
