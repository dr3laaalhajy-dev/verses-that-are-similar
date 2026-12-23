/**
 * Regression test for targeted FCM push notifications outside the app:
 * Production `device_tokens.user_id` is a `uuid REFERENCES auth.users(id)` column,
 * which previously caused integer player IDs (e.g. "12") to fail with 22P02 and leave
 * `device_tokens.user_id` NULL, breaking targeted pushes ("مستخدمون محددون") while
 * global broadcasts ("للجميع") still worked.
 */
import { describe, it, before, beforeEach, mock } from 'node:test';
import { __setPlayerTokenModeForTests as setTokenMode } from '../api/_lib/playerTokenMode.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signAdminToken } from '../api/_lib/jwt.ts';

type Row = Record<string, any>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, Row[]> = {};
  missingPlayerDeviceTokensTable = false;
  nextId = 100;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' | 'upsert' = 'select';
  private payload: any = null;
  private conflict = 'id';
  private max = Infinity;
  private head = false;
  private invalidUuidError: any = null;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, o?: any) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: any) {
    if (this.table === 'device_tokens' && c === 'user_id' && v != null && !UUID_RE.test(String(v))) {
      this.invalidUuidError = { code: '22P02', message: `invalid input syntax for type uuid: "${v}"` };
    }
    this.filters.push((r) => String(r[c]) === String(v));
    return this;
  }
  neq(c: string, v: any) { this.filters.push((r) => String(r[c]) !== String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  in(c: string, vs: any[]) {
    if (this.table === 'device_tokens' && c === 'user_id') {
      const bad = (vs || []).find((v) => v != null && !UUID_RE.test(String(v)));
      if (bad !== undefined) {
        this.invalidUuidError = { code: '22P02', message: `invalid input syntax for type uuid: "${bad}"` };
      }
    }
    const s = (vs || []).map(String);
    this.filters.push((r) => s.includes(String(r[c])));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any, o?: { onConflict?: string }) { this.op = 'upsert'; this.payload = d; this.conflict = o?.onConflict || 'id'; return this; }
  delete() { this.op = 'delete'; return this; }

  private run() {
    if (this.table === 'player_device_tokens' && this.db.missingPlayerDeviceTokensTable) {
      return { data: null, error: { code: '42P01', message: 'relation "public.player_device_tokens" does not exist' } };
    }
    if (this.invalidUuidError) {
      return { data: null, error: this.invalidUuidError };
    }
    if ((this.op === 'insert' || this.op === 'upsert') && this.table === 'device_tokens') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of items) {
        if (item.user_id != null && !UUID_RE.test(String(item.user_id))) {
          return { data: null, error: { code: '22P02', message: `invalid input syntax for type uuid: "${item.user_id}"` } };
        }
      }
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
          const row = { id: item.id ?? `id-${this.db.nextId++}`, created_at: new Date().toISOString(), ...item };
          all.push(row);
          out.push({ ...row });
        }
      }
      return { data: out, error: null };
    }

    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return {
      data: this.head ? null : matched.map((r) => ({ ...r })),
      error: null,
      count: matched.length,
    };
  }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
  single() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.data?.[0] ? null : (r.error || { message: 'none' }) }); }
}

const db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({ status: 'ok' }) }),
};

const multicastCalls: Array<{ tokens: string[]; title: string; body: string }> = [];
const mockMessaging = {
  async sendEachForMulticast(msg: any) {
    multicastCalls.push({
      tokens: msg.tokens || [],
      title: msg.notification?.title || '',
      body: msg.notification?.body || '',
    });
    return {
      successCount: (msg.tokens || []).length,
      failureCount: 0,
      responses: (msg.tokens || []).map(() => ({ success: true })),
    };
  },
};

let notificationsHandler: any;
let sessionLib: typeof import('../api/_lib/playerSession.ts');

before(async () => {
  setTokenMode('enforce');
  await mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  await mock.module(new URL('../api/_lib/firebaseAdmin.ts', import.meta.url).href, {
    namedExports: { getFirebaseMessaging: () => mockMessaging },
  });
  sessionLib = await import('../api/_lib/playerSession.ts');
  notificationsHandler = (await import('../api/notifications.ts')).default;
});

beforeEach(() => {
  db.tables = {};
  db.missingPlayerDeviceTokensTable = false;
  multicastCalls.length = 0;

  db.rows('players').push(
    { id: 1, name: 'لاعب أول', username: 'p1', uniquePlayerId: 'MT-0001' },
    { id: 2, name: 'لاعب ثاني', username: 'p2', uniquePlayerId: 'MT-0002' },
  );
  db.rows('admins').push(
    { id: 1, player_id: 1, name: 'المؤسس', username: 'founder', role: 'FOUNDER', isSuperAdmin: true, canManageUsers: true, revoked_at: null, token_version: 0 },
  );
});

async function call(opts: { method?: string; query?: any; body?: any; token?: string }) {
  let statusCode = 200;
  let body: any = null;
  const req: any = {
    method: opts.method ?? 'POST',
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

describe('Targeted FCM push delivery under production uuid device_tokens schema', () => {
  for (const missingTable of [false, true]) {
    it(`binds tokens and delivers targeted & global pushes cleanly (missingTable=${missingTable})`, async () => {
      db.missingPlayerDeviceTokensTable = missingTable;

      const p1Tok = (await sessionLib.issuePlayerSession(1, { db: proxyDb, maxActiveSessions: 5 })).token;
      const p2Tok = (await sessionLib.issuePlayerSession(2, { db: proxyDb, maxActiveSessions: 5 })).token;
      const adminTok = signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h');

      const fcm1 = 'fcm-token-device-one-1234567890-abcdef';
      const fcm2 = 'fcm-token-device-two-1234567890-abcdef';

      // Players register their device tokens (even with UUID-strict device_tokens.user_id)
      const r1 = await call({
        query: { action: 'register-token' },
        body: { userId: '1', fcmToken: fcm1, platform: 'android' },
        token: p1Tok,
      });
      assert.equal(r1.statusCode, 200);

      const r2 = await call({
        query: { action: 'register-token' },
        body: { userId: '2', fcmToken: fcm2, platform: 'web' },
        token: p2Tok,
      });
      assert.equal(r2.statusCode, 200);

      // Both tokens saved into device_tokens (with user_id: null due to 22P02 fallback)
      assert.equal(db.rows('device_tokens').length, 2);

      // 1. Targeted send to player 2 ONLY -> must deliver push to fcm2 ONLY!
      const targetedRes = await call({
        query: { action: 'send' },
        body: {
          title: 'تنبيه خاص لك',
          body: 'رسالة موجهة للاعب الثاني',
          receiver_ids: ['2'],
        },
        token: adminTok,
      });
      assert.equal(targetedRes.statusCode, 200);
      assert.equal(targetedRes.body.stats.totalTokens, 1);
      assert.equal(targetedRes.body.stats.pushSuccessCount, 1);
      assert.equal(multicastCalls.length, 1);
      assert.deepEqual(multicastCalls[0].tokens, [fcm2]);

      // 2. Global send ("للجميع") -> must deliver push to BOTH devices!
      multicastCalls.length = 0;
      const globalRes = await call({
        query: { action: 'send' },
        body: {
          title: 'تنبيه عام للجميع',
          body: 'إعلان لجميع المستخدمين',
          receiver_ids: null,
        },
        token: adminTok,
      });
      assert.equal(globalRes.statusCode, 200);
      assert.equal(globalRes.body.stats.totalTokens, 2);
      assert.equal(globalRes.body.stats.pushSuccessCount, 2);
      assert.deepEqual(multicastCalls[0].tokens.sort(), [fcm1, fcm2].sort());

      // 3. Unregister fcm2 -> subsequent targeted send to player 2 has 0 tokens
      const unregRes = await call({
        query: { action: 'unregister-token' },
        body: { fcmToken: fcm2 },
        token: p2Tok,
      });
      assert.equal(unregRes.statusCode, 200);

      multicastCalls.length = 0;
      const afterUnregRes = await call({
        query: { action: 'send' },
        body: {
          title: 'اختبار بعد الإلغاء',
          body: 'لن يصل لأن التوكن أُلغي',
          receiver_ids: ['2'],
        },
        token: adminTok,
      });
      assert.equal(afterUnregRes.statusCode, 200);
      assert.equal(afterUnregRes.body.stats.totalTokens, 0);
      assert.equal(multicastCalls.length, 0);
    });
  }

  it('client hooks pass numeric playerId and auto-bind existing tokens without emojis', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    assert.ok(!view.includes('usePushNotifications(playerUsername || playerName)'));
    assert.match(view, /usePushNotifications\(\s*app\?\.playerId/);

    const bell = read('src/components/NotificationBell.tsx');
    assert.match(bell, /usePushNotifications\(currentUser\?\.id \|\| userId\)/);

    const hook = read('src/hooks/usePushNotifications.ts');
    assert.match(hook, /syncedPlayerTokenKeys/);
    assert.match(hook, /resolveNumericPlayerId/);

    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
    for (const f of [
      'api/_lib/playerDeviceTokens.ts',
      'supabase/hotfix/20-player-device-tokens.sql',
      'tests/targeted-push-notifications.test.ts',
    ]) {
      assert.doesNotMatch(read(f), EMOJI, f);
    }
  });
});
