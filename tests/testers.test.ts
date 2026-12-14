/**
 * Google Play testers flow tests:
 *  - api/settings.ts?target=testers (POST email submit, error propagation, column fallbacks)
 *  - api/admin.ts?action=testers (GET list with createdAt / created_at fallback, POST approve / add-manual)
 * Run:
 *   node --import tsx --experimental-test-module-mocks --test tests/testers.test.ts
 */
import { test, mock, before, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  allowedCols: Record<string, Set<string>> = {};
  failingInsert = new Set<string>();
  simulateSeqLag = false;
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private orderCol: string | null = null;
  private orderAsc = true;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string) { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  or(_expr: string) { return this; }
  order(c: string, o?: { ascending?: boolean }) {
    this.orderCol = c;
    this.orderAsc = o?.ascending !== false;
    return this;
  }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private checkCols(obj: Record<string, any>) {
    const allowed = this.db.allowedCols[this.table];
    if (!allowed) return null;
    for (const k of Object.keys(obj)) {
      if (!allowed.has(k)) {
        return { code: 'PGRST204', message: `Could not find the '${k}' column of '${this.table}' in the schema cache` };
      }
    }
    return null;
  }

  private run(): { data: any; error: any } {
    const allowed = this.db.allowedCols[this.table];
    if (this.orderCol && allowed && !allowed.has(this.orderCol)) {
      return { data: null, error: { code: '42703', message: `column ${this.table}.${this.orderCol} does not exist` } };
    }

    const all = this.db.rows(this.table);
    if (this.op === 'insert') {
      if (this.db.failingInsert.has(this.table)) {
        return { data: null, error: { code: '42501', message: 'permission denied' } };
      }
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out: Row[] = [];
      for (const item of items) {
        const colErr = this.checkCols(item);
        if (colErr) return { data: null, error: colErr };
        if (item.id === undefined && this.db.simulateSeqLag) {
          const nextAutoId = 1;
          if (all.some((r) => Number(r.id) === nextAutoId)) {
            return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "app_testers_pkey"' } };
          }
        }
        const id = item.id ?? ++this.db.seq;
        const row = { id, created_at: new Date().toISOString(), ...item };
        all.push(row);
        out.push({ ...row });
      }
      return { data: out, error: null };
    }

    if (this.op === 'update') {
      const colErr = this.checkCols(this.payload);
      if (colErr) return { data: null, error: colErr };
    }

    let matched = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.orderCol) {
      const col = this.orderCol;
      const asc = this.orderAsc;
      matched = matched.slice().sort((a, b) => {
        if (typeof a[col] === 'number' && typeof b[col] === 'number') {
          return asc ? a[col] - b[col] : b[col] - a[col];
        }
        const av = String(a[col] ?? '');
        const bv = String(b[col] ?? '');
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    matched = matched.slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }

  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    setHeader() {},
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

let jwtLib: typeof import('../api/_lib/jwt.ts');
let settingsHandler: any;
let adminHandler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  jwtLib = await import('../api/_lib/jwt.ts');
  settingsHandler = (await import('../api/settings.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows('admins').push({
    id: 1,
    username: 'founder',
    name: 'المؤسس',
    role: 'FOUNDER',
    isSuperAdmin: true,
    canManageUsers: true,
    player_id: 1,
    revoked_at: null,
    token_version: 0,
  });
});

async function call(handler: any, opts: { method?: string; body?: any; query?: any; token?: string | null }) {
  const res = mockRes();
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const origErr = console.error;
  console.error = () => {};
  try {
    await handler({ method: opts.method ?? 'POST', body: opts.body, query: opts.query ?? {}, headers } as any, res);
  } finally {
    console.error = origErr;
  }
  return res;
}

describe('Google Play testers API and Admin dashboard testers tab', () => {
  const founderToken = () => jwtLib.signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');

  test('submitting email saves PENDING request and appears in admin list even with snake_case columns', async () => {
    // Simulate a DB table that only has snake_case columns (created_at, updated_at, no createdAt/updatedAt/name)
    db.allowedCols.app_testers = new Set(['id', 'email', 'status', 'created_at', 'updated_at', 'approved_at']);

    const submit = await call(settingsHandler, {
      method: 'POST',
      query: { target: 'testers' },
      body: { email: 'Player.Test@Gmail.com ' },
    });
    assert.equal(submit.statusCode, 200);
    assert.equal(submit.body.status, 'PENDING');
    assert.equal(db.rows('app_testers').length, 1);
    assert.equal(db.rows('app_testers')[0].email, 'player.test@gmail.com');

    const adminGet = await call(adminHandler, {
      method: 'GET',
      query: { action: 'testers' },
      token: founderToken(),
    });
    assert.equal(adminGet.statusCode, 200);
    assert.equal(adminGet.body.testers.length, 1);
    assert.equal(adminGet.body.testers[0].email, 'player.test@gmail.com');
    assert.ok(adminGet.body.testers[0].createdAt, 'normalizes createdAt from created_at');
    assert.equal(adminGet.body.stats.pending, 1);
  });

  test('insert failure returns 500 error instead of silently returning 200 success', async () => {
    db.failingInsert.add('app_testers');
    const submit = await call(settingsHandler, {
      method: 'POST',
      query: { target: 'testers' },
      body: { email: 'user@gmail.com' },
    });
    assert.equal(submit.statusCode, 500);
    assert.ok(typeof submit.body.error === 'string' && submit.body.error.length > 0);
  });

  test('admin add-manual works when app_testers has no name column', async () => {
    db.allowedCols.app_testers = new Set(['id', 'email', 'status', 'createdAt', 'updatedAt']);

    const res = await call(adminHandler, {
      method: 'POST',
      query: { action: 'testers' },
      token: founderToken(),
      body: { subAction: 'add-manual', email: 'manual@gmail.com' },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(db.rows('app_testers').length, 1);
    assert.equal(db.rows('app_testers')[0].status, 'APPROVED');
  });

  test('recovers from app_testers_pkey 23505 sequence lag (migrated rows) and normalizes lowercase status', async () => {
    db.simulateSeqLag = true;
    db.rows('app_testers').push({ id: 1, email: 'old@gmail.com', status: 'pending', created_at: '2026-11-10T00:00:00Z' });
    db.rows('app_testers').push({ id: 5, email: 'old2@gmail.com', status: 'APPROVED', created_at: '2026-11-11T00:00:00Z' });

    const submit = await call(settingsHandler, {
      method: 'POST',
      query: { target: 'testers' },
      body: { email: 'newuser@gmail.com' },
    });
    assert.equal(submit.statusCode, 200);
    assert.equal(submit.body.status, 'PENDING');

    const inserted = db.rows('app_testers').find((r) => r.email === 'newuser@gmail.com');
    assert.ok(inserted, 'new user should actually be saved in app_testers despite pkey sequence lag');
    assert.equal(inserted.id, 6);

    const adminGet = await call(adminHandler, {
      method: 'GET',
      query: { action: 'testers' },
      token: founderToken(),
    });
    assert.equal(adminGet.statusCode, 200);
    assert.equal(adminGet.body.stats.pending, 2);
    assert.ok(adminGet.body.testers.every((t: any) => t.status === t.status.toUpperCase()));
  });

  test('admin delete-rejected removes rejected rows cleanly and AdminDashboard excludes rejected from active total', async () => {
    db.rows('app_testers').push(
      { id: 1, email: 'active@gmail.com', status: 'APPROVED' },
      { id: 2, email: 'rej@gmail.com', status: 'REJECTED' },
    );
    const delRes = await call(adminHandler, {
      method: 'POST',
      query: { action: 'testers' },
      token: founderToken(),
      body: { subAction: 'delete-rejected' },
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.body.count, 1);
    assert.deepEqual(db.rows('app_testers').map((r) => r.email), ['active@gmail.com']);

    const { readFileSync } = await import('node:fs');
    const dash = readFileSync(new URL('../src/components/Admin/AdminDashboard.tsx', import.meta.url), 'utf8');
    assert.match(dash, /const activeTestersCount =\s*pendingTestersList\.length \+ approvedTestersList\.length \+ exportedTestersList\.length;/);
    assert.match(dash, /طلبات مرفوضة \/ ملغاة/);
  });
});
