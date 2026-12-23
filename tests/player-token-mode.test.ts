/**
 * playerTokenMode: off | warn | enforce, the counter of `warn`, 503 on a database failure, and the
 * name kept on a device from before a rename. Offline: a fake database.
 * Run: npm test
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type Row = Record<string, any>;
const NO_TABLE = { code: '42P01', message: 'relation does not exist' };

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private payload: any; private slice: [number, number] | null = null; private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any) { this.op = 'update'; this.payload = p; return this; }
  upsert(p: any) { this.op = 'upsert'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }
  private on(f: (r: Row) => boolean) { this.filters.push(f); return this; }
  eq(c: string, v: any) { return this.on((r) => String(r[c]) === String(v)); }
  neq(c: string, v: any) { return this.on((r) => String(r[c]) !== String(v)); }
  is(c: string, v: any) { return this.on((r) => (r[c] ?? null) === v); }
  in(c: string, v: any[]) { return this.on((r) => v.map(String).includes(String(r[c]))); }
  ilike(c: string, v: string) { return this.on((r) => String(r[c] ?? '').toLowerCase() === v.replace(/\\(.)/g, '$1').toLowerCase()); }
  gt(c: string, v: any) { return this.on((r) => r[c] > v); }
  gte(c: string, v: any) { return this.on((r) => r[c] >= v); }
  lt(c: string, v: any) { return this.on((r) => r[c] < v); }
  lte(c: string, v: any) { return this.on((r) => r[c] <= v); }
  or() { return this; }
  not() { return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  range(a: number, b: number) { this.slice = [a, b]; return this; }
  private run(): { data: any; error: any } {
    this.db.log.push(`${this.op} ${this.table}`);
    const failure = this.db.fail[this.table];
    if (failure) { if (failure === 'throw') throw new Error('network'); return { data: null, error: failure }; }
    const rows = this.db.rows(this.table);
    if (this.op === 'insert' || this.op === 'upsert') {
      const added = [this.payload].flat().map((p: Row) => ({ id: rows.length + 1, ...p }));
      if (this.op === 'upsert' && this.table === 'player_token_warnings') {
        const key = (r: Row) => [r.day, r.result, r.platform, r.player_key].join('|');
        if (rows.some((r) => key(r) === key(this.payload))) return { data: [], error: null };
      }
      rows.push(...added);
      return { data: structuredClone(added), error: null };
    }
    let found = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') found.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = rows.filter((r) => !found.includes(r));
    if (this.slice) found = found.slice(this.slice[0], this.slice[1] + 1);
    return { data: structuredClone(found.slice(0, this.max)), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { return this.maybeSingle(); }
  then(ok: any, no: any) { return new Promise((resolve) => resolve(this.run())).then(ok, no); }
}
class FakeDb {
  tables: Record<string, Row[]> = {}; fail: Record<string, any> = {}; log: string[] = [];
  rows(t: string) { return (this.tables[t] ??= []); }
  from(t: string) { return new Query(this, t); }
}
let db = new FakeDb();
const proxyDb: any = { from: (t: string) => db.from(t), channel: () => ({ send: async () => ({}), subscribe: () => ({}) }), removeChannel: async () => ({}) };

let M: typeof import('../api/_lib/playerTokenMode.ts');
let W: typeof import('../api/_lib/playerTokenWarnings.ts');
let A: typeof import('../api/_lib/playerAuth.ts');
let S: typeof import('../api/_lib/playerSession.ts');
let duel: any; let friends: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  M = await import('../api/_lib/playerTokenMode.ts');
  W = await import('../api/_lib/playerTokenWarnings.ts');
  A = await import('../api/_lib/playerAuth.ts');
  S = await import('../api/_lib/playerSession.ts');
  duel = (await import('../api/1v1.ts')).default;
  friends = (await import('../api/friends.ts')).default;
});

const tokens: Record<number, string> = {};
beforeEach(async () => {
  db = new FakeDb();
  M.__setPlayerTokenModeForTests(null);
  W.__forgetTokenWarningsForTests();
  S.__clearSessionCacheForTests();
  process.env.REQUIRE_PLAYER_TOKEN = 'true'; // the old variable: read by nothing
  db.rows('players').push(
    { id: 1, name: 'Alice', username: 'alice', uniquePlayerId: 'MT-AAAA', isBlocked: false },
    { id: 2, name: 'Bob', username: 'bob', uniquePlayerId: 'MT-BBBB', isBlocked: false },
  );
  for (const id of [1, 2]) tokens[id] = (await S.issuePlayerSession(id)).token;
  db.log = [];
});

const saveMode = (mode: any) => {
  db.tables.system_settings = [{ id: 11, version_control: { playerTokenMode: mode } }];
  M.__setPlayerTokenModeForTests(null);
};
const bearer = (t?: string) => (t ? { authorization: `Bearer ${t}` } : {});
function mockRes(): any {
  return { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
}
const quiet = async <T>(fn: () => Promise<T>) => {
  const saved = { error: console.error, warn: console.warn, log: console.log }; const lines: string[] = [];
  console.error = console.warn = console.log = (...a: any[]) => { lines.push(a.join(' ')); };
  try { return { out: await fn(), lines }; } finally { Object.assign(console, saved); }
};
const spec = { fields: { playerId: 'id', name: 'name' } } as const;
const gate = async (body: Row, headers: Row = {}) => {
  const req: any = { method: 'POST', body: { ...body }, query: {}, headers: { 'user-agent': 'Mozilla/5.0', ...headers } };
  const res = mockRes();
  const { out } = await quiet(() => A.enforcePlayerActor(req, res, spec as any));
  return { out, req, res };
};
const warnings = () => db.rows('player_token_warnings');
const results = () => warnings().map((w) => w.result);

describe('reading the switch', () => {
  test('not set, unknown value, and the old environment variable: off', async () => {
    assert.equal(await M.readPlayerTokenMode(proxyDb), 'off');
    for (const value of ['ENFORCE', true, null, 'on']) { saveMode(value); assert.equal(await M.readPlayerTokenMode(proxyDb), 'off'); }
  });
  test('each mode, from either JSON column', async () => {
    for (const mode of M.PLAYER_TOKEN_MODES) { saveMode(mode); assert.equal(await M.readPlayerTokenMode(proxyDb), mode); }
    db.tables.system_settings = [{ id: 11, versionControl: { playerTokenMode: 'warn' } }];
    M.__setPlayerTokenModeForTests(null);
    assert.equal(await M.readPlayerTokenMode(proxyDb), 'warn');
  });
  test('one read for 30 seconds, also for requests that arrive together', async () => {
    saveMode('warn'); db.log = [];
    let t = 1_000_000; const now = () => t;
    await Promise.all([1, 2, 3].map(() => M.readPlayerTokenMode(proxyDb, now)));
    t += 29_000; db.tables.system_settings[0].version_control.playerTokenMode = 'enforce';
    assert.equal(await M.readPlayerTokenMode(proxyDb, now), 'warn');
    assert.equal(db.log.length, 1);
    t += 1_000;
    assert.equal(await M.readPlayerTokenMode(proxyDb, now), 'enforce');
  });
  test('a failed read: off when nothing is known, else the last known mode', async () => {
    let t = 1_000_000; const now = () => t;
    await quiet(async () => {
      for (const failure of [{ code: '500' }, 'throw']) {
        saveMode('enforce'); db.fail.system_settings = failure;
        assert.equal(await M.readPlayerTokenMode(proxyDb, now), 'off');
        t += M.MODE_RETRY_MS; db.fail = {};
        assert.equal(await M.readPlayerTokenMode(proxyDb, now), 'enforce');
        t += M.MODE_CACHE_MS; db.fail.system_settings = failure;
        assert.equal(await M.readPlayerTokenMode(proxyDb, now), 'enforce');
        db.fail = {};
      }
    });
  });
  test('the switch unreadable: a request without a token passes', async () => {
    saveMode('enforce'); db.fail.system_settings = 'throw';
    const r = await gate({ playerId: 1 });
    assert.deepEqual([r.out, r.res.body], [{ enforced: false }, undefined]);
  });
});

describe('off', () => {
  test('nothing is checked, changed or counted', async () => {
    saveMode('off');
    for (const headers of [{}, bearer('x'.repeat(43)), bearer(tokens[2])]) {
      const r = await gate({ playerId: 1, name: 'Alice' }, headers);
      assert.deepEqual([r.out, r.res.body, r.req.body], [{ enforced: false }, undefined, { playerId: 1, name: 'Alice' }]);
    }
    assert.deepEqual(db.log, ['select system_settings']);
  });
});

describe('enforce', () => {
  beforeEach(() => saveMode('enforce'));
  test('no token: 401 tokenRequired; a bad or ended token: 401', async () => {
    assert.deepEqual([(await gate({ playerId: 1 })).res].map((r) => [r.statusCode, r.body]), [[401, { code: 'SESSION_INVALID', tokenRequired: true }]]);
    const bad = await gate({ playerId: 1 }, bearer('x'.repeat(43)));
    assert.deepEqual([bad.res.statusCode, bad.res.body], [401, { code: 'SESSION_INVALID' }]);
    await S.issuePlayerSession(1); S.__clearSessionCacheForTests();
    assert.deepEqual((await gate({ playerId: 1 }, bearer(tokens[1]))).res.body, { code: 'SESSION_REPLACED' });
  });
  test('another player: 403, by id, player code, username or name', async () => {
    for (const claim of [2, '2', 'MT-BBBB', 'mt-gone', 'bob', '@BOB', 'Bob', '999']) {
      const r = await gate({ playerId: claim }, bearer(tokens[1]));
      assert.deepEqual([r.out, r.res.statusCode, r.res.body], [null, 403, { code: 'FORBIDDEN' }], String(claim));
    }
  });
  test('own token: the request acts as that player, and nothing is counted', async () => {
    const r: any = await gate({ playerId: 'alice', name: 'Alice' }, bearer(tokens[1]));
    assert.equal(r.out.actor.id, 1);
    assert.deepEqual(r.req.body, { playerId: '1', name: 'Alice' });
    assert.equal(warnings().length, 0);
  });
  test('an unlisted action: 400; with the switch in off or warn it is not', async () => {
    const ask = async () => { const res = mockRes(); const { out } = await quiet(() => A.rejectUnlistedAction({ headers: {}, body: {} } as any, 'nope', {}, new Set(['ok']), res)); return [out, res.statusCode]; };
    assert.deepEqual(await ask(), [true, 400]);
    for (const mode of ['off', 'warn']) { saveMode(mode); assert.deepEqual(await ask(), [false, 200]); }
  });
});

describe('a database failure is 503, never 401 or 403', () => {
  beforeEach(() => saveMode('enforce'));
  test('while the session is read, and while its player is read', async () => {
    for (const failure of [{ code: '57014' }, 'throw']) {
      db.fail = { player_sessions: failure };
      let r = await gate({ playerId: 1 }, bearer(tokens[1]));
      assert.deepEqual([r.out, r.res.statusCode, r.res.body], [null, 503, { code: 'SESSION_UNAVAILABLE' }]);
      db.fail = {}; assert.ok((await gate({ playerId: 1 }, bearer(tokens[1]))).out, 'the session is remembered');
      db.fail = { players: failure };
      r = await gate({ playerId: 1 }, bearer(tokens[1]));
      assert.deepEqual([r.out, r.res.statusCode, r.res.body], [null, 503, { code: 'SESSION_UNAVAILABLE' }]);
      db.fail = {}; S.__clearSessionCacheForTests();
    }
  });
  test('a player who no longer exists is still 401', async () => {
    await gate({ playerId: 1 }, bearer(tokens[1]));
    db.tables.players = [];
    assert.equal((await gate({ playerId: 1 }, bearer(tokens[1]))).res.statusCode, 401);
  });
  test('the owner of a room: 503 on a failure, 403 for someone else', async () => {
    db.rows('rooms').push({ id: 'r1', player1Id: 1 });
    const ask = async (id: number) => { const res = mockRes(); return [await A.enforceRoomOwner('r1', { id } as any, res), res.statusCode]; };
    assert.deepEqual([await ask(1), await ask(2)], [[true, 200], [false, 403]]);
    db.fail.rooms = { code: '57014' };
    assert.deepEqual(await ask(1), [false, 503]);
  });
});

describe('the name from before a rename', () => {
  beforeEach(() => { saveMode('enforce'); Object.assign(db.rows('players')[0], { name: 'Alice New', username: 'alice_new' }); });
  test('accepted with the token of its player, under the names of today', async () => {
    const r: any = await gate({ playerId: 'alice', name: 'Alice' }, bearer(tokens[1]));
    assert.equal(r.out?.actor.id, 1);
    assert.deepEqual(r.req.body, { playerId: '1', name: 'Alice New' });
  });
  test('refused once another player took it, and without a token', async () => {
    db.rows('players').push({ id: 3, name: 'Alice', username: 'alice', isBlocked: false });
    assert.equal((await gate({ playerId: 'alice' }, bearer(tokens[1]))).res.statusCode, 403);
    assert.equal((await gate({ playerId: 'nobody' })).res.statusCode, 401);
  });
});

describe('warn: counted only', () => {
  beforeEach(() => saveMode('warn'));
  test('each result; the request and the answer are never touched', async () => {
    const cases: Array<[Row, Row, string[]]> = [
      [{ playerId: 1 }, {}, ['no_token']],
      [{ playerId: 1 }, bearer('x'.repeat(43)), ['invalid_token']],
      [{ playerId: 1 }, bearer('an.admin.jwt'), ['invalid_token']],
      [{ playerId: 2 }, bearer(tokens[1]), ['identity_mismatch']],
      [{ playerId: 1, name: 'Alice' }, bearer(tokens[1]), []],
    ];
    for (const [body, headers, expected] of cases) {
      db.tables.player_token_warnings = []; W.__forgetTokenWarningsForTests();
      const r: any = await gate(body, headers);
      assert.equal(r.out.enforced, false);
      assert.deepEqual([r.res.statusCode, r.res.body, r.req.body], [200, undefined, body]);
      assert.deepEqual(results(), expected, JSON.stringify(headers));
    }
  });
  test('a player counts once a day for each result, whatever name the request uses', async () => {
    for (const claim of [1, '1', 'alice', '@Alice', 'MT-AAAA', 1]) await gate({ playerId: claim });
    assert.equal(warnings().length, 1);
    await gate({ playerId: 2 });
    assert.equal(warnings().length, 2);
    const counts: any = await W.countTokenWarnings(proxyDb);
    assert.deepEqual([counts.today.no_token, counts.week.no_token, counts.unknown], [2, 2, false]);
  });
  test('invented names add one row in all, outside the numbers', async () => {
    for (let i = 0; i < 20; i++) await gate({ playerId: `ghost${i}` });
    assert.deepEqual(warnings().map((w) => w.player_key), ['unknown']);
    const counts: any = await W.countTokenWarnings(proxyDb);
    assert.deepEqual([counts.today.no_token, counts.unknown], [0, true]);
  });
  test('nothing personal is stored or logged', async () => {
    const { lines } = await quiet(async () => {
      await gate({ playerId: 'alice', password: 'top-secret' }, bearer('y'.repeat(43)));
      await gate({ playerId: 2, name: 'Bob' }, bearer(tokens[1]));
    });
    assert.deepEqual(Object.keys(warnings()[0]).sort(), ['day', 'id', 'platform', 'player_key', 'result']);
    assert.ok(warnings().every((w) => /^[0-9a-f]{64}$/.test(w.player_key)));
    const all = JSON.stringify(warnings()) + lines.join('\n');
    for (const secret of ['alice', 'Bob', 'top-secret', 'y'.repeat(43), tokens[1]]) assert.ok(!all.includes(secret), secret);
  });
  test('the table missing, or any database failure: the request goes on and nothing is counted', async () => {
    db.fail.player_token_warnings = NO_TABLE;
    assert.deepEqual((await gate({ playerId: 1 })).out, { enforced: false });
    db.log = []; await gate({ playerId: 2 });
    assert.ok(!db.log.includes('upsert player_token_warnings'), 'not tried again at once');
    for (const table of ['players', 'player_sessions', 'player_token_warnings']) {
      W.__forgetTokenWarningsForTests(); S.__clearSessionCacheForTests();
      db.fail = { [table]: 'throw' };
      assert.deepEqual((await gate({ playerId: 1 }, bearer(tokens[1]))).res.body, undefined);
    }
    assert.equal(warnings().length, 0);
  });
  test('the endpoints: a room settings change by someone else, and an unlisted action', async () => {
    db.rows('rooms').push({ id: 'r1', player1Id: 1, status: 'WAITING', playersProgress: {} });
    const ask = (handler: any, body: Row, headers: Row) => quiet(() => handler({ method: 'POST', body, query: {}, headers }, mockRes()));
    await ask(duel, { action: 'update-settings', roomId: 'r1' }, bearer(tokens[2]));
    assert.deepEqual(results(), ['identity_mismatch']);
    await ask(duel, { action: 'update-settings', roomId: 'r1' }, bearer(tokens[1]));
    assert.equal(warnings().length, 1);
    await ask(friends, { action: 'no-such-action' }, bearer(tokens[1]));
    assert.deepEqual(results(), ['identity_mismatch', 'unlisted_action']);
  });
});

describe('the counter', () => {
  test('platforms', () => {
    const of = (agent: string, origin = '') => W.platformOf({ headers: { 'user-agent': agent, origin } } as any);
    assert.equal(of('Mozilla/5.0 (Linux; Android 14; wv) Mobile'), 'app');
    assert.equal(of('Mozilla/5.0 (Linux; Android 14) Mobile', 'https://localhost'), 'app');
    assert.equal(of('Dalvik/2.1.0 (Linux; U; Android 14)'), 'app');
    assert.equal(of('Mozilla/5.0 (iPhone) Mobile'), 'mobile_web');
    assert.equal(of('Mozilla/5.0 (Macintosh)', 'http://localhost:3002'), 'desktop_web');
    assert.deepEqual([of(''), of('curl/8')], ['unknown', 'unknown']);
  });
  test('7 days are counted, a player once; rows older than 30 days are deleted', async () => {
    const now = Date.parse('2026-12-23T12:00:00Z'); const key = (c: string) => c.repeat(64);
    const row = (day: string, player_key: string, result = 'no_token', platform = 'desktop_web') => ({ day, player_key, result, platform });
    db.tables.player_token_warnings = [
      row('2026-12-23', key('a')), row('2026-12-20', key('a')), row('2026-12-17', key('b'), 'no_token', 'app'),
      row('2026-12-16', key('c')), row('2026-11-23', key('d')), row('2026-11-22', key('e')),
    ];
    const counts: any = await W.countTokenWarnings(proxyDb, now);
    assert.deepEqual([counts.today.no_token, counts.week.no_token, counts.app.no_token], [1, 2, 1]);
    assert.equal(await W.purgeTokenWarnings(proxyDb, now), true);
    assert.deepEqual(warnings().map((w) => w.day).at(-1), '2026-11-23');
    db.fail.player_token_warnings = NO_TABLE;
    assert.deepEqual(await W.countTokenWarnings(proxyDb, now), { available: false });
    assert.equal(await W.purgeTokenWarnings(proxyDb, now), false);
  });
});

describe('on the device', () => {
  const storage = (saved: Record<string, string>) => ({ getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => { saved[k] = v; }, removeItem: (k: string) => { delete saved[k]; } });
  test('check-session replaces the old names, for the same player only', async () => {
    const C = await import('../src/lib/playerSession.ts');
    const me = { id: 1, name: 'Alice New', username: 'alice_new', uniquePlayerId: 'MT-AAAA' };
    const saved: Record<string, string> = { quran_player_id: '1', quran_player_name: 'Alice', quran_player_username: 'alice' };
    assert.equal(C.savePlayerIdentity(me, storage(saved)), true);
    assert.deepEqual(saved, { quran_player_id: '1', quran_player_name: 'Alice New', quran_player_username: 'alice_new' });
    assert.equal(C.savePlayerIdentity(me, storage(saved)), false, 'nothing left to change');
    const other = { quran_player_id: '2', quran_player_name: 'Bob' };
    assert.equal(C.savePlayerIdentity(me, storage(other)), false);
    assert.equal(other.quran_player_name, 'Bob');
    assert.equal(C.savePlayerIdentity(undefined, storage(saved)), false);
  });
  test('a 403 FORBIDDEN asks for the names of today', async () => {
    const C = await import('../src/lib/playerSession.ts');
    const saved: Record<string, string> = { [C.PLAYER_TOKEN_KEY]: 'z'.repeat(43), quran_player_id: '1', quran_player_name: 'Alice' };
    const calls: string[] = [];
    const target: any = { location: { origin: 'https://x' }, fetch: async (_: string, init: any) => {
      const { action } = JSON.parse(init.body); calls.push(action);
      return action === 'check-session' ? Response.json({ ok: true, player: { id: 1, name: 'Alice New', username: 'a' } }) : Response.json({ code: 'FORBIDDEN' }, { status: 403 });
    } };
    C.installApiFetch(target, { storage: storage(saved) as any });
    const res = await target.fetch('/api/friends', { method: 'POST', body: JSON.stringify({ action: 'list' }) });
    assert.equal(res.status, 403, 'the caller still sees its answer');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(calls, ['list', 'check-session']);
    assert.equal(saved.quran_player_name, 'Alice New');
  });
  test('accepting an invite never sends an admin token', () => {
    const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.ok(!read('components/friends/RoomInviteModal.tsx').includes('Bearer'));
    const ctx = read('contexts/AppContext.tsx');
    const accept = ctx.slice(ctx.indexOf('const roomId = roomOrInvite.roomId'), ctx.indexOf('Error accepting room invite'));
    assert.ok(accept.includes("action: 'join'") && !accept.includes('quran_admin_token') && !accept.includes('Bearer'));
  });
});

test('the founder card: the mode, both periods, and "غير متاح" before the SQL', async () => {
  const React = (await import('react')).default; const { renderToStaticMarkup } = await import('react-dom/server');
  const { StatsView } = await import('../src/components/Admin/StatsPanel.tsx');
  const stats: any = { players: null, daily: null, streaks: null, rooms: null, openReports: { players: null, questions: null }, topQuestions: [] };
  const view = (tokens: any, isFounder = true) => renderToStaticMarkup(React.createElement(StatsView, { stats, details: { tokens } as any, tab: 'players', isFounder } as any));
  const counts = { no_token: 3, invalid_token: 0, identity_mismatch: 1, unlisted_action: 0 };
  const TITLE = 'لاعبون بلا توكن صالح';
  const full = view({ mode: 'warn', warnings: { available: true, today: counts, week: { ...counts, no_token: 7 }, app: counts, unknown: true } });
  for (const t of [TITLE, 'مراقبة فقط (warn)', 'آخر 7 أيام', 'هوية مخالفة', '٧', 'غير محسوبة']) assert.ok(full.includes(t), t);
  const none = view({ mode: null, warnings: { available: false } });
  assert.equal(none.split('غير متاح').length - 1, 9);
  assert.ok(!view({ mode: 'warn', warnings: { available: false } }, false).includes(TITLE), 'founder only');
});

test('SQL 32 and 33: one transaction each, no other row or table is touched', () => {
  const sql = (f: string) => readFileSync(new URL(`../supabase/hotfix/${f}`, import.meta.url), 'utf8').replace(/--.*$/gm, '');
  for (const f of ['32-player-token-mode.sql', '32-rollback.sql', '33-token-warnings.sql', '33-rollback.sql']) {
    assert.deepEqual([sql(f).match(/^BEGIN;$/gm)?.length, sql(f).match(/^COMMIT;$/gm)?.length], [1, 1], f);
  }
  assert.doesNotMatch(sql('32-player-token-mode.sql'), /\bALTER\b|\bUPDATE public|\bDELETE FROM/);
  assert.match(sql('32-rollback.sql'), /DELETE FROM public\.system_settings WHERE id = 11 AND/);
  assert.match(sql('33-token-warnings.sql'), /ENABLE ROW LEVEL SECURITY/);
  for (const r of W.WARNING_RESULTS) assert.ok(sql('33-token-warnings.sql').includes(`'${r}'`));
});
