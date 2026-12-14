/**
 * Tie-breaker ranking tests for Leaderboard & Admin Users Management:
 *  - When two players tie on cups and points, the player who reached that score FIRST
 *    stays ranked higher until the other player strictly surpasses them (even if the
 *    second player's account id/createdAt is older).
 *  - Works both with SQL 21 (`scoreUpdatedAt`) and without it (`updatedAt`/`createdAt` fallback).
 */
import { describe, it, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { compareLeaderboardUsers as serverCompare, compareAdminUsersList } from '../api/_lib/ranking.ts';
import { compareLeaderboardUsers as clientCompare } from '../src/utils/leaderboardRanking.ts';

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  missingScoreUpdatedCol = false;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private cols = '*';
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select(c = '*') { this.cols = c; return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private run() {
    if (
      this.db.missingScoreUpdatedCol &&
      this.table === 'players' &&
      ((this.op === 'select' && this.cols.includes('scoreUpdatedAt')) ||
        (this.op === 'update' && this.payload && 'scoreUpdatedAt' in this.payload))
    ) {
      return { data: null, error: { code: '42703', message: 'column "scoreUpdatedAt" does not exist' } };
    }
    const all = this.db.rows(this.table);
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
  single() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
}

const db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };

let scoreHandler: any;
let adminHandler: any;

before(async () => {
  process.env.REQUIRE_PLAYER_TOKEN = 'false';
  await mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  scoreHandler = (await import('../api/player-score.ts')).default;
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db.tables = {};
  db.missingScoreUpdatedCol = false;
  // Player B (id: 5, older account created Jan 1) caught up from 105 -> 106 on Dec 14.
  // Player A (id: 50, newer account created Feb 1) already reached 106 FIRST on Dec 1.
  db.rows('players').push(
    {
      id: 5,
      name: 'اللاعب المتأخر بالنقاط',
      username: 'player_b',
      uniquePlayerId: 'MT-0005',
      points: 105,
      cups: 7,
      streak: 0,
      isBlocked: false,
      createdAt: '2026-01-01T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
      scoreUpdatedAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 50,
      name: 'الأسبق للـ 106',
      username: 'player_a',
      uniquePlayerId: 'MT-0050',
      points: 106,
      cups: 7,
      streak: 0,
      isBlocked: false,
      createdAt: '2026-02-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
      scoreUpdatedAt: '2026-12-01T10:00:00Z',
    }
  );
  db.rows('admins').push({
    id: 1,
    player_id: 1,
    name: 'المؤسس',
    username: 'founder',
    role: 'FOUNDER',
    isSuperAdmin: true,
    canManageUsers: true,
    revoked_at: null,
    token_version: 0,
  });
});

async function call(handler: any, opts: { method?: string; query?: any; body?: any; token?: string }) {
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
  await handler(req, res);
  return { statusCode, body };
}

describe('Leaderboard & Admin Users tie-breaker ordering', () => {
  it('comparators keep earliest score holder ahead until strictly surpassed (server & client)', () => {
    const olderScoreHolder = {
      id: 50,
      name: 'Player A',
      totalPoints: 106,
      trophiesCount: 7,
      streakCount: 0,
      scoreUpdatedAt: '2026-12-01T10:00:00Z',
    };
    const caughtUpPlayer = {
      id: 5,
      name: 'Player B',
      totalPoints: 106,
      trophiesCount: 7,
      streakCount: 0,
      scoreUpdatedAt: '2026-12-14T23:00:00Z',
    };
    assert.ok(serverCompare(olderScoreHolder, caughtUpPlayer) < 0);
    assert.ok(clientCompare(olderScoreHolder, caughtUpPlayer) < 0);
    assert.ok(compareAdminUsersList(
      { id: 50, cups: 7, points: 106, scoreUpdatedAt: '2026-12-01T10:00:00Z' },
      { id: 5, cups: 7, points: 106, scoreUpdatedAt: '2026-12-14T23:00:00Z' }
    ) < 0);

    // Surpassing by +1 point flips the order
    const surpassedPlayer = { ...caughtUpPlayer, totalPoints: 107 };
    assert.ok(serverCompare(surpassedPlayer, olderScoreHolder) < 0);
    assert.ok(clientCompare(surpassedPlayer, olderScoreHolder) < 0);
    assert.ok(compareAdminUsersList(
      { id: 5, cups: 7, points: 107, scoreUpdatedAt: '2026-12-14T23:00:00Z' },
      { id: 50, cups: 7, points: 106, scoreUpdatedAt: '2026-12-01T10:00:00Z' }
    ) < 0);
  });

  for (const missingCol of [false, true]) {
    it(`when Player B catches up 105 -> 106, Player A remains #1 in Leaderboard and Admin Users until B reaches 107 (missingCol=${missingCol})`, async () => {
      db.missingScoreUpdatedCol = missingCol;
      const adminTok = signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');

      // Player B earns +1 -> reaches 106 points, 7 cups NOW
      const scoreUp = await call(scoreHandler, {
        method: 'POST',
        body: { playerId: 5, points: 1 },
      });
      assert.equal(scoreUp.statusCode, 200);
      assert.equal(scoreUp.body.points, 106);

      // 1. Leaderboard: Player A (id=50) must still be ranked 1st, Player B (id=5) 2nd!
      const lb1 = await call(scoreHandler, { method: 'GET', query: { action: 'leaderboard' } });
      assert.equal(lb1.statusCode, 200);
      assert.deepEqual(lb1.body.leaderboard.map((u: any) => u.id), [50, 5]);

      // 2. Admin Users: Player A (id=50) must still be ranked 1st, Player B (id=5) 2nd!
      const adm1 = await call(adminHandler, { method: 'GET', query: { action: 'users' }, token: adminTok });
      assert.equal(adm1.statusCode, 200);
      assert.deepEqual(adm1.body.map((u: any) => u.id), [50, 5]);

      // Now Player B earns another +1 -> 107 points! Must overtake Player A immediately in both!
      const scorePass = await call(scoreHandler, {
        method: 'POST',
        body: { playerId: 5, points: 1 },
      });
      assert.equal(scorePass.statusCode, 200);
      assert.equal(scorePass.body.points, 107);

      const lb2 = await call(scoreHandler, { method: 'GET', query: { action: 'leaderboard' } });
      assert.deepEqual(lb2.body.leaderboard.map((u: any) => u.id), [5, 50]);

      const adm2 = await call(adminHandler, { method: 'GET', query: { action: 'users' }, token: adminTok });
      assert.deepEqual(adm2.body.map((u: any) => u.id), [5, 50]);
    });
  }

  it('SQL 21 has idempotent ALTER TABLE and no emojis', () => {
    const sql = readFileSync(new URL('../supabase/hotfix/21-player-score-reached-at.sql', import.meta.url), 'utf8');
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "scoreUpdatedAt"/);
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
    assert.doesNotMatch(sql, EMOJI);
  });
});
