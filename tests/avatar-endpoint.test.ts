/**
 * Preset profile pictures on the server: POST /api/player-register action=set-avatar and
 * attachAvatarIds (api/_lib/playerAvatar.ts). Only listed ids or null, only the player's own
 * picture, and a database without the "avatarId" column (09 SQL not run) answers 200.
 * Fully offline (in-memory fake DB):
 *   node --import tsx --experimental-test-module-mocks --test tests/avatar-endpoint.test.ts
 */
import { test, mock, before, beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

// ---------------------------------------------------------------------------
// In-memory fake of the Supabase query builder subset used by these endpoints
// ---------------------------------------------------------------------------
type Row = Record<string, any>;

/** Parses PostgREST or() strings: "a.eq.1,b.eq.2" and "and(a.eq.1,b.eq.2),and(...)". */
function orToPredicate(expr: string): (r: Row) => boolean {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  const cond = (c: string) => {
    const [col, op, ...rest] = c.split('.');
    const val = rest.join('.');
    return (r: Row) => op === 'eq' && String(r[col]) === val;
  };
  const preds = parts.map((p) => {
    const m = /^and\((.*)\)$/.exec(p.trim());
    if (m) {
      const cs = m[1].split(',').map(cond);
      return (r: Row) => cs.every((f) => f(r));
    }
    return cond(p.trim());
  });
  return (r: Row) => preds.some((f) => f(r));
}

class FakeDb {
  missingAvatar = false;
  tables: Record<string, Row[]> = {};
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  private cols = '';
  select(c?: string) { this.cols = c || ''; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => String(r[c]) > String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  lt(c: string, v: any) { this.filters.push((r) => String(r[c]) < String(v)); return this; }
  lte(c: string, v: any) { this.filters.push((r) => String(r[c]) <= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  or(expr: string) { this.filters.push(orToPredicate(expr)); return this; }
  not() { return this; }
  contains() { return this; }
  order() { return this; }
  range() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    if (this.db.missingAvatar && this.table === 'players' &&
        ((this.op === 'update' && this.payload && 'avatarId' in this.payload) || this.cols.includes('avatarId'))) {
      return { data: null, error: { code: '42703', message: 'column players.avatarId does not exist' } };
    }
    const all = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = items.map((item: Row) => {
        const id = this.table === 'player_sessions' ? `sess-${++this.db.seq}` : item.id ?? all.length + 100;
        const row = this.table === 'player_sessions' ? { id, revoked_at: null, revoked_reason: null, ...item } : { id, ...item };
        all.push(row);
        return { ...row };
      });
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}), subscribe: () => ({}) }), removeChannel: async () => ({}) };

function mockRes() {
  return {
    statusCode: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}


let S: typeof import('../api/_lib/playerSession.ts');
let PA: typeof import('../api/_lib/playerAvatar.ts');
let SEC: typeof import('../api/_lib/playerSecurity.ts');
let registerHandler: any;
let scoreHandler: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });
  S = await import('../api/_lib/playerSession.ts');
  PA = await import('../api/_lib/playerAvatar.ts');
  SEC = await import('../api/_lib/playerSecurity.ts');
  registerHandler = (await import('../api/player-register.ts')).default;
  scoreHandler = (await import('../api/player-score.ts')).default;
});

const ORIGINAL_FLAG = process.env.REQUIRE_PLAYER_TOKEN;
beforeEach(() => {
  db = new FakeDb();
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', password: bcrypt.hashSync('x', 4), isBlocked: false, avatarId: null },
    { id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', password: bcrypt.hashSync('x', 4), isBlocked: false, avatarId: 'avatar-05' },
  );
  PA.__resetAvatarLogForTests();
});
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.REQUIRE_PLAYER_TOKEN;
  else process.env.REQUIRE_PLAYER_TOKEN = ORIGINAL_FLAG;
});
const flag = (on: boolean) => { process.env.REQUIRE_PLAYER_TOKEN = on ? 'true' : 'false'; };
const tokenFor = async (id: number) => (await S.issuePlayerSession(id, { db: proxyDb, maxActiveSessions: 5 })).token;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const row = (id: number) => db.rows('players').find((r) => r.id === id)!;

async function setAvatar(body: any, headers: Record<string, string> = {}) {
  const res = mockRes();
  await registerHandler({ method: 'POST', body: { action: 'set-avatar', ...body }, query: {}, headers } as any, res);
  return res;
}
async function captureWarn<T>(fn: () => Promise<T>): Promise<{ out: T; warns: string[] }> {
  const orig = console.warn;
  const warns: string[] = [];
  console.warn = (...a: any[]) => { warns.push(a.join(' ')); };
  try { return { out: await fn(), warns }; } finally { console.warn = orig; }
}

describe('set-avatar: token switch on (enforced)', () => {
  beforeEach(() => flag(true));

  test('own token + listed id -> saved', async () => {
    const res = await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-12' }, auth(await tokenFor(1)));
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { success: true, saved: true, avatarId: 'avatar-12' });
    assert.equal(row(1).avatarId, 'avatar-12');
  });

  test('null (or empty) removes the picture', async () => {
    const t = await tokenFor(2);
    for (const v of [null, '']) {
      row(2).avatarId = 'avatar-05';
      const res = await setAvatar({ currentUsername: 'bob', avatarId: v }, auth(t));
      assert.equal(res.statusCode, 200);
      assert.equal(row(2).avatarId, null);
    }
  });

  test('an id not in the list -> 400 INVALID_AVATAR, nothing saved', async () => {
    const t = await tokenFor(1);
    for (const bad of ['avatar-25', 'avatar-00', 'avatar-1', '../avatar-01', 'https://x.test/a.png', 7, { id: 'avatar-01' }, ['avatar-01']]) {
      const res = await setAvatar({ currentUsername: 'alice', avatarId: bad }, auth(t));
      assert.equal(res.statusCode, 400, JSON.stringify(bad));
      assert.equal(res.body.code, 'INVALID_AVATAR');
    }
    assert.equal(row(1).avatarId, null);
  });

  test("another player's picture: claim names bob with alice's token -> 403, bob unchanged", async () => {
    const t = await tokenFor(1);
    for (const body of [{ currentUsername: 'bob' }, { username: 'bob' }, { name: 'Bob' }, { playerId: 2 }]) {
      const res = await setAvatar({ ...body, avatarId: 'avatar-01' }, auth(t));
      assert.equal(res.statusCode, 403, JSON.stringify(body));
    }
    assert.equal(row(2).avatarId, 'avatar-05');
    assert.equal(row(1).avatarId, null);
  });

  test('no token -> 401, nothing saved', async () => {
    const res = await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-01' });
    assert.equal(res.statusCode, 401);
    assert.equal(row(1).avatarId, null);
  });
});

describe('set-avatar: token switch off (production today)', () => {
  beforeEach(() => flag(false));

  test('finds the player by the claimed name and saves', async () => {
    const res = await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-03' });
    assert.equal(res.statusCode, 200);
    assert.equal(row(1).avatarId, 'avatar-03');
  });

  test("a valid token of another player still blocks changing bob's picture -> 403", async () => {
    const res = await setAvatar({ currentUsername: 'bob', avatarId: 'avatar-01' }, auth(await tokenFor(1)));
    assert.equal(res.statusCode, 403);
    assert.equal(row(2).avatarId, 'avatar-05');
  });

  test('unknown player -> 404; no identity -> 400; bad id -> 400', async () => {
    assert.equal((await setAvatar({ currentUsername: 'nobody', avatarId: 'avatar-01' })).statusCode, 404);
    assert.equal((await setAvatar({ avatarId: 'avatar-01' })).statusCode, 400);
    assert.equal((await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-99' })).statusCode, 400);
  });
});

describe('the "avatarId" column does not exist yet (09 SQL not run)', () => {
  test('set-avatar answers 200 saved:false and logs once', async () => {
    flag(true);
    db.missingAvatar = true;
    const t = await tokenFor(1);
    const { out, warns } = await captureWarn(async () => [
      await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-02' }, auth(t)),
      await setAvatar({ currentUsername: 'alice', avatarId: 'avatar-03' }, auth(t)),
    ]);
    for (const res of out) {
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.saved, false);
    }
    assert.equal(warns.filter((w) => w.includes('avatarId')).length, 1);
  });

  test('attachAvatarIds leaves the rows unchanged', async () => {
    db.missingAvatar = true;
    const rows = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
    const { out } = await captureWarn(() => PA.attachAvatarIds(proxyDb, rows));
    assert.deepEqual(out, rows);
  });

  test('isMissingAvatarColumn: only errors about avatarId', () => {
    assert.equal(PA.isMissingAvatarColumn({ code: '42703', message: 'column players.avatarId does not exist' }), true);
    assert.equal(PA.isMissingAvatarColumn({ code: 'PGRST204', message: "Could not find the 'avatarId' column" }), true);
    assert.equal(PA.isMissingAvatarColumn({ code: '42703', message: 'column players.bestStreak does not exist' }), false);
    assert.equal(PA.isMissingAvatarColumn({ code: '23514', message: 'violates check constraint' }), false);
    assert.equal(PA.isMissingAvatarColumn(null), false);
  });
});

describe('attachAvatarIds and toSafePlayer', () => {
  test('adds listed ids, null for none or an unknown value', async () => {
    db.rows('players').push({ id: 3, name: 'Carol', avatarId: 'javascript:x' });
    const out = await PA.attachAvatarIds(proxyDb, [{ id: 1 }, { id: 2 }, { id: 3 }]);
    assert.deepEqual(out.map((r: any) => r.avatarId), [null, 'avatar-05', null]);
  });
  test('no rows / rows without id: no query, same list', async () => {
    assert.deepEqual(await PA.attachAvatarIds(proxyDb, []), []);
    assert.deepEqual(await PA.attachAvatarIds(proxyDb, null), []);
    assert.deepEqual(await PA.attachAvatarIds(proxyDb, [{ name: 'x' } as any]), [{ name: 'x' }]);
  });
  test('toSafePlayer keeps avatarId (login, profile replies)', () => {
    assert.equal(SEC.toSafePlayer({ id: 1, avatarId: 'avatar-04', password: 'h' }).avatarId, 'avatar-04');
    assert.equal('password' in SEC.toSafePlayer({ id: 1, avatarId: 'avatar-04', password: 'h' }), false);
  });
});

describe('leaderboard replies carry avatarId', () => {
  const board = async () => {
    const res = mockRes();
    await scoreHandler({ method: 'GET', query: { action: 'leaderboard' }, body: {}, headers: {} } as any, res);
    assert.equal(res.statusCode, 200);
    const list = Array.isArray(res.body) ? res.body : res.body.leaderboard || res.body.players || res.body.data;
    return new Map((list as any[]).map((u) => [u.name, u]));
  };
  test('the chosen picture, null for none', async () => {
    const m = await board();
    assert.equal(m.get('Bob').avatarId, 'avatar-05');
    assert.equal(m.get('Alice').avatarId, null);
  });
  test('column missing: the leaderboard still works (first letters)', async () => {
    db.missingAvatar = true;
    for (const r of db.rows('players')) delete r.avatarId; // the rows have no such column
    const { out: m } = await captureWarn(board);
    assert.equal(m.size, 2);
    assert.equal(m.get('Bob').avatarId ?? null, null);
  });
});
