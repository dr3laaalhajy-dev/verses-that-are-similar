/**
 * Group Challenge global hide/show setting (`hideGroupChallenge`):
 *   - Persists natively if `system_settings.hideGroupChallenge` exists, or falls back to row id = 8
 *   - GET/POST /api/settings exposes & protects it (Founder only)
 *   - /api/1v1 blocks create / join / start / rematch / send-invite and hides list-rooms & check-active when enabled
 *   node --import tsx --experimental-test-module-mocks --test tests/group-visibility.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

type Row = Record<string, any>;

class FakeDb {
  rows: Record<string, Row[]> = {
    admins: [],
    system_settings: [],
    rooms: [],
    players: [],
  };
  missingHideColumn = false;

  from(table: string) {
    return new FakeQuery(this, table);
  }
}

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'upsert' | 'update' = 'select';
  private payload: any = null;
  private maxRows: number | null = null;
  private selfProxy: FakeQuery;

  constructor(private db: FakeDb, private table: string) {
    this.selfProxy = new Proxy(this, {
      get(target: any, prop) {
        if (prop in target) return target[prop];
        return () => target.selfProxy;
      },
    });
    return this.selfProxy;
  }

  select() { return this.selfProxy; }
  eq(col: string, val: any) {
    this.filters.push((r) => String(r[col]) === String(val));
    return this.selfProxy;
  }
  in(col: string, vals: any[]) {
    const set = new Set((vals || []).map(String));
    this.filters.push((r) => set.has(String(r[col])));
    return this.selfProxy;
  }
  gte(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? '') >= String(val));
    return this.selfProxy;
  }
  lt(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? '') < String(val));
    return this.selfProxy;
  }
  order() { return this.selfProxy; }
  limit(n: number) { this.maxRows = n; return this.selfProxy; }
  upsert(payload: Row) {
    this.op = 'upsert';
    this.payload = payload;
    return this.selfProxy;
  }
  update(payload: Row) {
    this.op = 'update';
    this.payload = payload;
    return this.selfProxy;
  }

  private exec(): { data: Row[] | null; error: any } {
    const tableRows = this.db.rows[this.table] || (this.db.rows[this.table] = []);

    if (this.op === 'upsert' && this.table === 'system_settings') {
      if (this.db.missingHideColumn && 'hideGroupChallenge' in this.payload) {
        return { data: null, error: { code: '42703', message: 'column "hideGroupChallenge" does not exist' } };
      }
      const idx = tableRows.findIndex((r) => String(r.id) === String(this.payload.id));
      const merged = idx >= 0 ? { ...tableRows[idx], ...this.payload } : { ...this.payload };
      if (idx >= 0) tableRows[idx] = merged;
      else tableRows.push(merged);
      return { data: [merged], error: null };
    }

    if (this.op === 'update') {
      const updated: Row[] = [];
      for (const r of tableRows) {
        if (this.filters.every((f) => f(r))) {
          Object.assign(r, this.payload);
          updated.push({ ...r });
        }
      }
      return { data: updated, error: null };
    }

    const matched = tableRows.filter((r) => this.filters.every((f) => f(r))).map((r) => ({ ...r }));
    return { data: matched, error: null };
  }

  async maybeSingle() {
    const r = this.exec();
    return { data: r.data?.[0] ?? null, error: r.error };
  }

  async single() {
    const r = this.exec();
    return r.data?.[0]
      ? { data: r.data[0], error: null }
      : { data: null, error: r.error ?? { message: 'no rows' } };
  }

  then(resolve: any, reject: any) {
    return Promise.resolve().then(() => this.exec()).then(resolve, reject);
  }
}

let db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({}) }),
};

let jwtLib: typeof import('../api/_lib/jwt.ts');
let visibility: typeof import('../api/_lib/groupChallengeVisibility.ts');
let settingsHandler: any;
let duelHandler: any;

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  jwtLib = await import('../api/_lib/jwt.ts');
  visibility = await import('../api/_lib/groupChallengeVisibility.ts');
  settingsHandler = (await import('../api/settings.ts')).default;
  duelHandler = (await import('../api/1v1.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  db.rows.admins.push(
    { id: 1, username: 'founder', name: 'Founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, player_id: 1, revoked_at: null, token_version: 1 },
    { id: 2, username: 'cofounder', name: 'CoFounder', role: 'CO_FOUNDER', isSuperAdmin: false, canManageUsers: true, player_id: 2, revoked_at: null, token_version: 1 }
  );
  db.rows.system_settings.push({
    id: 1,
    hideAudioChallenge: false,
    hideCompletionChallenge: false,
    hideSurahChallenge: false,
    hideIslamicVideos: false,
  });
  db.rows.players.push({ id: 10, name: 'Player 10', username: 'p10' });
  db.rows.rooms.push({
    id: 'room-1',
    code: 'ABC123',
    name: 'غرفة',
    status: 'WAITING',
    player1Id: 10,
    playersProgress: { '10': { name: 'Player 10', progress: 0 } },
    challengeIds: [],
    createdAt: new Date().toISOString(),
  });
});

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Row,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    send(b: any) { this.body = b; return this; },
    end() { return this; },
  };
}

async function call(handler: any, method: string, query: Row, token: string | null, body: Row = {}) {
  const res = mockRes();
  const headers: Row = { 'x-vercel-forwarded-for': '203.0.113.9', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  await handler({ method, query, body, headers } as any, res);
  return res;
}

const tok = (claims: Row) => jwtLib.signAdminToken(claims, '1h');

describe('groupChallengeVisibility helper', () => {
  test('reads false by default and persists via native column or row 8 fallback', async () => {
    assert.equal(await visibility.readHideGroupChallenge(proxyDb), false);

    // Fallback path when DB lacks hideGroupChallenge column
    db.missingHideColumn = true;
    await visibility.writeHideGroupChallenge(true, proxyDb);
    assert.equal(await visibility.readHideGroupChallenge(proxyDb), true);

    await visibility.writeHideGroupChallenge(false, proxyDb);
    assert.equal(await visibility.readHideGroupChallenge(proxyDb), false);
  });
});

describe('/api/settings hideGroupChallenge', () => {
  test('only founder can toggle hideGroupChallenge and GET reflects the change', async () => {
    db.missingHideColumn = true;

    const getInitial = await call(settingsHandler, 'GET', {}, null);
    assert.equal(getInitial.statusCode, 200);
    assert.equal(getInitial.body.hideGroupChallenge, false);

    const coFounderRes = await call(
      settingsHandler,
      'POST',
      {},
      tok({ adminId: 2, role: 'CO_FOUNDER', tv: 1 }),
      { hideGroupChallenge: true }
    );
    assert.equal(coFounderRes.statusCode, 403);

    const founderRes = await call(
      settingsHandler,
      'POST',
      {},
      tok({ adminId: 1, role: 'FOUNDER', tv: 1 }),
      { hideGroupChallenge: true }
    );
    assert.equal(founderRes.statusCode, 200);
    assert.equal(founderRes.body.settings.hideGroupChallenge, true);

    const getAfter = await call(settingsHandler, 'GET', {}, null);
    assert.equal(getAfter.statusCode, 200);
    assert.equal(getAfter.body.hideGroupChallenge, true);
  });
});

describe('/api/1v1 blocks group challenge actions when hidden', () => {
  test('blocks create/join/start/rematch/send-invite and hides list-rooms & check-active when hidden', async () => {
    db.missingHideColumn = true;
    await visibility.writeHideGroupChallenge(true, proxyDb);

    for (const action of ['create', 'join', 'start', 'rematch', 'play-again', 'send-invite']) {
      const r = await call(duelHandler, 'POST', {}, null, {
        action,
        roomId: 'room-1',
        player1Id: 10,
        player2Id: 10,
        senderId: 10,
        receiverId: 11,
      });
      assert.equal(r.statusCode, 403, `action ${action} should be blocked`);
      assert.equal(r.body.code, 'GROUP_CHALLENGE_HIDDEN');
    }

    const listRes = await call(duelHandler, 'GET', { action: 'list-rooms' }, null);
    assert.equal(listRes.statusCode, 200);
    assert.deepEqual(listRes.body, { rooms: [], hidden: true });

    const checkRes = await call(duelHandler, 'GET', { action: 'check-active', playerId: '10' }, null);
    assert.equal(checkRes.statusCode, 200);
    assert.equal(checkRes.body, null);

    // Re-enabling restores list-rooms
    await visibility.writeHideGroupChallenge(false, proxyDb);
    const listAfter = await call(duelHandler, 'GET', { action: 'list-rooms' }, null);
    assert.equal(listAfter.statusCode, 200);
    assert.equal(listAfter.body.rooms.length, 1);
  });
});
