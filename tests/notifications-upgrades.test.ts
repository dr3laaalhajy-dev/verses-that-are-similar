/**
 * Notification upgrades verification:
 *   1) Per-user read isolation on broadcast notifications + mark-all-read auth
 *   2) Push small monochrome icon assets (web + Android)
 *   3) Server-side filtering for Adhkar & Occasions preferences
 *   4) Friend request & accept notifications + deep-link routing
 *   5) 10:00 PM Daily Streak reminder cron & local Capacitor scheduling
 *
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/notifications-upgrades.test.ts
 */
import { describe, test, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

class FakeDb {
  tables: Record<string, any[]> = {};
  seq = 0;
  from(t: string) {
    return new FakeQuery(this, t);
  }
  rows(t: string) {
    return (this.tables[t] ||= []);
  }
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of expr) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function evalSimpleCond(r: any, cond: string): boolean {
  const c = cond.trim();
  if (c.startsWith('and(') && c.endsWith(')')) {
    return splitTopLevelCommas(c.slice(4, -1)).every((sub) => evalSimpleCond(r, sub));
  }
  const mEq = /^([^.]+)\.eq\.(.+)$/.exec(c);
  if (mEq) return String(r[mEq[1]]) === String(mEq[2]);
  const mIs = /^([^.]+)\.is\.null$/.exec(c);
  if (mIs) return r[mIs[1]] == null;
  return true;
}

class FakeQuery {
  private filters: ((r: any) => boolean)[] = [];
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: any = null;
  private conflictCols: string[] = [];
  private max = Infinity;
  private singleMode: 'none' | 'single' | 'maybe' = 'none';

  constructor(private db: FakeDb, private table: string) {}
  select(_cols?: string, _opts?: any) {
    return this;
  }
  eq(c: string, v: any) {
    this.filters.push((r) => String(r[c]) === String(v));
    return this;
  }
  neq(c: string, v: any) {
    this.filters.push((r) => String(r[c]) !== String(v));
    return this;
  }
  gt(c: string, v: any) {
    this.filters.push((r) => {
      const rv = r[c];
      if (typeof v === 'number') return Number(rv) > v;
      return String(rv ?? '') > String(v);
    });
    return this;
  }
  gte(c: string, v: any) {
    this.filters.push((r) => String(r[c] ?? '') >= String(v));
    return this;
  }
  lte(c: string, v: any) {
    this.filters.push((r) => String(r[c] ?? '') <= String(v));
    return this;
  }
  is(c: string, v: any) {
    this.filters.push((r) => (v === null ? r[c] == null : r[c] === v));
    return this;
  }
  in(c: string, vs: any[]) {
    const s = (vs || []).map(String);
    this.filters.push((r) => s.includes(String(r[c])));
    return this;
  }
  or(expr: string) {
    const branches = splitTopLevelCommas(expr);
    this.filters.push((r) => branches.some((b) => evalSimpleCond(r, b)));
    return this;
  }
  order() {
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  single() {
    this.singleMode = 'single';
    return this;
  }
  maybeSingle() {
    this.singleMode = 'maybe';
    return this;
  }
  insert(d: any) {
    this.op = 'insert';
    this.payload = d;
    return this;
  }
  upsert(d: any, opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = d;
    this.conflictCols = opts?.onConflict ? opts.onConflict.split(',').map((s) => s.trim()) : ['id'];
    return this;
  }
  update(d: any) {
    this.op = 'update';
    this.payload = d;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }

  private run() {
    const all = this.db.rows(this.table);
    let dataOut: any[] = [];
    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      dataOut = items.map((item) => {
        const row = {
          id: `00000000-0000-4000-8000-${String(++this.db.seq).padStart(12, '0')}`,
          created_at: new Date().toISOString(),
          is_read: false,
          ...item,
        };
        all.push(row);
        return { ...row };
      });
    } else if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      dataOut = items.map((item) => {
        const idx = all.findIndex((existing) =>
          this.conflictCols.every((col) => String(existing[col]) === String(item[col]))
        );
        if (idx >= 0) {
          all[idx] = { ...all[idx], ...item };
          return { ...all[idx] };
        }
        const row = {
          id: `00000000-0000-4000-8000-${String(++this.db.seq).padStart(12, '0')}`,
          created_at: new Date().toISOString(),
          ...item,
        };
        all.push(row);
        return { ...row };
      });
    } else {
      const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
      if (this.op === 'update') {
        for (const r of matched) Object.assign(r, this.payload);
      } else if (this.op === 'delete') {
        this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
      }
      dataOut = matched.map((r) => ({ ...r }));
    }

    if (this.singleMode === 'maybe') {
      return { data: dataOut[0] ?? null, error: null };
    }
    if (this.singleMode === 'single') {
      return { data: dataOut[0] ?? null, error: null };
    }
    return { data: dataOut, error: null };
  }

  then(res: any, rej: any) {
    return Promise.resolve(this.run()).then(res, rej);
  }
}

const createFakeDb = () => new FakeDb();

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', rel), 'utf8');

let db = createFakeDb();
const proxyDb: any = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({}) }),
};

const pushedMessages: any[] = [];
const mockMessaging = {
  sendEachForMulticast: async (msg: any) => {
    pushedMessages.push(msg);
    return {
      successCount: Array.isArray(msg.tokens) ? msg.tokens.length : 0,
      failureCount: 0,
      responses: (msg.tokens || []).map(() => ({ success: true })),
    };
  },
};

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    setHeader() {},
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(b: any) {
      this.body = b;
      return this;
    },
    end() {
      return this;
    },
  };
}

let notificationsHandler: any;
let friendsHandler: any;
let playerSession: typeof import('../api/_lib/playerSession.ts');

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  mock.module(new URL('../api/_lib/firebaseAdmin.ts', import.meta.url).href, {
    namedExports: { getFirebaseMessaging: () => mockMessaging },
  });
  notificationsHandler = (await import('../api/notifications.ts')).default;
  friendsHandler = (await import('../api/friends.ts')).default;
  playerSession = await import('../api/_lib/playerSession.ts');
});

beforeEach(() => {
  db = createFakeDb();
  pushedMessages.length = 0;
  db.rows('players').push(
    { id: 1, name: 'أحمد', username: 'ahmed', streak: 5, lastStreakDay: '2026-12-19', isBlocked: false },
    { id: 2, name: 'سارة', username: 'sara', streak: 3, lastStreakDay: '2026-12-20', isBlocked: false },
    { id: 3, name: 'خالد', username: 'khaled', streak: 0, lastStreakDay: null, isBlocked: false },
  );
});

async function loginPlayer(playerId: number): Promise<string> {
  const issued = await playerSession.issuePlayerSession(playerId, { db: proxyDb });
  return issued.token;
}

describe('1. per-player read state on shared broadcast notifications', () => {
  test('marking a broadcast read for Player 1 keeps it unread for Player 2', async () => {
    const t1 = await loginPlayer(1);
    db.rows('notifications').push({
      id: '11111111-1111-4111-8111-111111111111',
      title: 'تنبيه عام',
      body: 'نص التنبيه العام للجميع',
      receiver_id: null,
      user_id: null,
      is_read: false,
      created_at: '2026-12-20T10:00:00Z',
    });

    const markRes = mockRes();
    await notificationsHandler(
      {
        method: 'POST',
        query: { action: 'mark-read' },
        headers: { authorization: `Bearer ${t1}` },
        body: { id: '11111111-1111-4111-8111-111111111111' },
      } as any,
      markRes
    );
    assert.equal(markRes.statusCode, 200);

    // Underlying shared notification row remains is_read: false!
    assert.equal(db.rows('notifications')[0].is_read, false);

    // GET for Player 1 shows is_read: true
    const get1 = mockRes();
    await notificationsHandler(
      { method: 'GET', query: { receiverId: '1', includeGlobal: '1' }, headers: { authorization: `Bearer ${t1}` } } as any,
      get1
    );
    assert.equal(get1.body.notifications[0].is_read, true);

    // GET for Player 2 STILL shows is_read: false
    const get2 = mockRes();
    await notificationsHandler(
      { method: 'GET', query: { receiverId: '2', includeGlobal: '1' }, headers: { authorization: `Bearer ${await loginPlayer(2)}` } } as any,
      get2
    );
    assert.equal(get2.body.notifications[0].is_read, false);
  });

  test('mark-all-read enforces player token and rejects missing/spoofed tokens', async () => {
    const unauth = mockRes();
    await notificationsHandler(
      { method: 'POST', query: { action: 'mark-all-read' }, headers: {}, body: { ids: ['1'], userId: '1' } } as any,
      unauth
    );
    assert.equal(unauth.statusCode, 401);

    const t1 = await loginPlayer(1);
    const spoofed = mockRes();
    await notificationsHandler(
      {
        method: 'POST',
        query: { action: 'mark-all-read' },
        headers: { authorization: `Bearer ${t1}` },
        body: { ids: [], userId: '2' },
      } as any,
      spoofed
    );
    assert.equal(spoofed.statusCode, 403);
  });

  test('NotificationBell marks as read through the API only', () => {
    const bell = read('src/components/NotificationBell.tsx');
    assert.match(bell, /\/api\/notifications\?action=mark-read/);
    assert.match(bell, /\/api\/notifications\?action=mark-all-read/);
    assert.doesNotMatch(bell, /from\('notifications'\)/);
  });
});

describe('2. monochrome small push notification icons', () => {
  test('web badge logo-mark.webp and Android ic_stat_notification icons exist across all densities', () => {
    assert.ok(existsSync(join(import.meta.dirname, '..', 'public/logo-mark.webp')));
    for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      assert.ok(
        existsSync(join(import.meta.dirname, '..', `android/app/src/main/res/drawable-${density}/ic_stat_notification.png`)),
        `missing ${density} ic_stat_notification.png`
      );
    }
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    assert.match(manifest, /default_notification_icon/);
    assert.match(manifest, /@drawable\/ic_stat_notification/);
    assert.match(manifest, /default_notification_channel_id/);
    const msgSvc = read('android/app/src/main/java/com/mateen/game/MyFirebaseMessagingService.java');
    assert.match(msgSvc, /R\.drawable\.ic_stat_notification/);
  });
});

describe('3. server preference sync filters Adhkar and Occasions cron pushes', () => {
  test('sync-preferences excludes opted-out tokens per category', async () => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'cron-test';
    try {
      const tok1 = 'token-player-1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const tok2 = 'token-player-2-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      db.rows('player_device_tokens').push(
        { id: 'u1', player_id: 1, token: tok1, platform: 'web', updated_at: '2026-12-20T00:00:00Z' },
        { id: 'u2', player_id: 2, token: tok2, platform: 'web', updated_at: '2026-12-20T00:00:00Z' }
      );
      db.rows('device_tokens').push(
        { id: 'd1', token: tok1, fcm_token: tok1, platform: 'web', created_at: '2026-12-20T00:00:00Z' },
        { id: 'd2', token: tok2, fcm_token: tok2, platform: 'web', created_at: '2026-12-20T00:00:00Z' }
      );

      // Player 1 disables adhkar only; Player 2 keeps everything enabled
      const t1 = await loginPlayer(1);
      const prefRes = mockRes();
      await notificationsHandler(
        {
          method: 'POST',
          query: { action: 'sync-preferences' },
          headers: { authorization: `Bearer ${t1}` },
          body: { playerId: 1, notificationsEnabled: true, adhkarNotifications: false, occasionsNotifications: true },
        } as any,
        prefRes
      );
      assert.equal(prefRes.statusCode, 200);

      // Trigger Adhkar cron -> only tok2 receives FCM push!
      const adhkarRes = mockRes();
      await notificationsHandler(
        { method: 'GET', query: { job: 'adhkar', type: 'morning' }, headers: { authorization: 'Bearer cron-test' } } as any,
        adhkarRes
      );
      assert.equal(adhkarRes.statusCode, 200);
      assert.deepEqual(pushedMessages[0]?.tokens, [tok2]);

      // Trigger Occasions cron on Wednesday -> Player 1 still opted in for occasions, receives push!
      pushedMessages.length = 0;
      const prevNow = Date.now;
      const fakeDate = new Date('2026-12-16T16:00:00Z');
      // Use direct handler with real Wednesday mock timers cleanly
      const RealDate = Date;
      (globalThis as any).Date = class extends RealDate {
        constructor(...args: any[]) {
          if (args.length === 0) super(fakeDate.getTime());
          else super(...(args as [any]));
        }
        static now() {
          return fakeDate.getTime();
        }
      };
      try {
        const occRes = mockRes();
        await notificationsHandler(
          { method: 'GET', query: { job: 'occasions' }, headers: { authorization: 'Bearer cron-test' } } as any,
          occRes
        );
        assert.equal(occRes.statusCode, 200);
        assert.ok(pushedMessages.length >= 1);
        assert.ok(pushedMessages[0].tokens.includes(tok1));
        assert.ok(pushedMessages[0].tokens.includes(tok2));
      } finally {
        (globalThis as any).Date = RealDate;
        Date.now = prevNow;
      }
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });
});

describe('4. friendship request & accept notifications + routing', () => {
  test('send-request notifies target and respond-request ACCEPT notifies requester', async () => {
    const t1 = await loginPlayer(1);
    const t2 = await loginPlayer(2);

    const sendRes = mockRes();
    await friendsHandler(
      {
        method: 'POST',
        query: {},
        headers: { authorization: `Bearer ${t1}` },
        body: { action: 'send-request', requesterId: 1, targetId: 2 },
      } as any,
      sendRes
    );
    assert.equal(sendRes.statusCode, 200);

    const reqNotif = db.rows('notifications').find((n) => n.receiver_id === '2');
    assert.ok(reqNotif, 'expected notification for target player 2');
    assert.equal(reqNotif.title, 'طلب صداقة جديد');
    assert.match(reqNotif.body, /أحمد/);
    assert.equal(reqNotif.target_url, '/friends?tab=requests');

    const friendshipId = sendRes.body.friendship.id;
    const acceptRes = mockRes();
    await friendsHandler(
      {
        method: 'POST',
        query: {},
        headers: { authorization: `Bearer ${t2}` },
        body: { action: 'respond-request', viewerId: 2, friendshipId, response: 'ACCEPT' },
      } as any,
      acceptRes
    );
    assert.equal(acceptRes.statusCode, 200);

    const accNotif = db.rows('notifications').find((n) => n.receiver_id === '1');
    assert.ok(accNotif, 'expected accept notification for requester player 1');
    assert.equal(accNotif.title, 'تم قبول طلب الصداقة');
    assert.match(accNotif.body, /سارة/);
    assert.equal(accNotif.target_url, '/friends');
  });

  test('notificationRouting maps friendship and streak notifications cleanly', async () => {
    const { getNotificationTargetRoute } = await import('../src/lib/notificationRouting.ts');
    assert.equal(
      getNotificationTargetRoute({ id: 'a', title: 'طلب صداقة جديد', body: '...', created_at: '' }),
      '/friends?tab=requests'
    );
    assert.equal(
      getNotificationTargetRoute({ id: 'b', title: 'تم قبول طلب الصداقة', body: '...', created_at: '' }),
      '/friends'
    );
    assert.equal(
      getNotificationTargetRoute({ id: 'c', title: 'لا تدع سلسلتك اليومية تنقطع', body: '...', created_at: '' }),
      '/?streak=1'
    );
  });
});

describe('5. 10:00 PM daily streak reminder cron & local schedule', () => {
  test('vercel.json schedules streak cron at 19:00 UTC (22:00 / 10:00 PM Makkah)', () => {
    const vc = JSON.parse(read('vercel.json'));
    const streakCron = (vc.crons || []).find((c: any) => c.path === '/api/notifications?job=streak');
    assert.ok(streakCron, 'expected streak cron entry in vercel.json');
    assert.equal(streakCron.schedule, '0 19 * * *');
  });

  test('cronStreak notifies only at_risk players once per day', async () => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'cron-streak-secret';
    const RealDate = Date;
    const nowMs = Date.parse('2026-12-20T19:00:00Z');
    (globalThis as any).Date = class extends RealDate {
      constructor(...args: any[]) {
        if (args.length === 0) super(nowMs);
        else super(...(args as [any]));
      }
      static now() {
        return nowMs;
      }
    };

    try {
      const res1 = mockRes();
      await notificationsHandler(
        { method: 'GET', query: { job: 'streak' }, headers: { authorization: 'Bearer cron-streak-secret' } } as any,
        res1
      );
      assert.equal(res1.statusCode, 200);
      assert.equal(res1.body.sentCount, 1);

      // Player 1 (lastStreakDay 2026-12-19) notified; Player 2 (active today) & Player 3 (0) NOT notified
      const streakNotifs = db.rows('notifications').filter((n) => n.target_url === '/?streak=1');
      assert.equal(streakNotifs.length, 1);
      assert.equal(streakNotifs[0].receiver_id, '1');
      assert.match(streakNotifs[0].body, /5 أيام/);

      // Running again the same evening deduplicates
      const res2 = mockRes();
      await notificationsHandler(
        { method: 'GET', query: { job: 'streak' }, headers: { authorization: 'Bearer cron-streak-secret' } } as any,
        res2
      );
      assert.equal(res2.statusCode, 200);
      assert.equal(res2.body.sentCount, 0);
      assert.equal(res2.body.skippedCount, 1);
    } finally {
      (globalThis as any).Date = RealDate;
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });

  test('adhkarNotificationService includes 22:00 local streak scheduling helpers', async () => {
    const svc = read('src/services/adhkarNotificationService.ts');
    assert.match(svc, /STREAK_NOTIFICATION_ID = 1003/);
    assert.match(svc, /scheduleStreakReminderNotification/);
    assert.match(svc, /hour\?\? 22|hour \?\? 22/);
    assert.match(svc, /cancelStreakReminderNotification/);
  });

  test('NotificationsSettingsPage renders streakNotifications and friendNotifications toggles and disabling stops both push and bell rows', async () => {
    const React = (await import('react')).default;
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { NotificationsSettingsPage } = await import('../src/components/Settings/SettingsMenu.tsx');
    const { isNotificationAllowedByPreferences } = await import('../src/lib/notificationRouting.ts');

    const html = renderToStaticMarkup(
      React.createElement(NotificationsSettingsPage, {
        granted: true,
        loading: false,
        hint: null,
        onToggle: () => {},
        adhkarEnabled: true,
        occasionsEnabled: true,
        streakEnabled: false,
        friendsEnabled: false,
      })
    );
    assert.ok(html.includes('data-settings-row="streakNotifications"'));
    assert.ok(html.includes('data-settings-row="friendNotifications"'));
    assert.ok(html.includes('إشعارات السلسلة اليومية (الستريك)'));
    assert.ok(html.includes('إشعارات الصداقة'));

    const streakItem = { id: 's', title: 'لا تدع سلسلتك اليومية تنقطع', body: '...', target_url: '/?streak=1', created_at: '' };
    const friendItem = { id: 'f', title: 'طلب صداقة جديد', body: '...', target_url: '/friends?tab=requests', created_at: '' };
    assert.equal(isNotificationAllowedByPreferences(streakItem, { notificationsEnabled: true, streakNotifications: false }), false);
    assert.equal(isNotificationAllowedByPreferences(friendItem, { notificationsEnabled: true, friendNotifications: false }), false);

    // Server-side opt-out blocks targeted streak and friend notifications
    const t1 = await loginPlayer(1);
    const t2 = await loginPlayer(2);
    await notificationsHandler(
      {
        method: 'POST',
        query: { action: 'sync-preferences' },
        headers: { authorization: `Bearer ${t2}` },
        body: { playerId: 2, notificationsEnabled: true, friendNotifications: false, streakNotifications: false },
      } as any,
      mockRes()
    );

    const beforeCount = db.rows('notifications').length;
    await friendsHandler(
      {
        method: 'POST',
        query: {},
        headers: { authorization: `Bearer ${t1}` },
        body: { action: 'send-request', requesterId: 1, targetId: 2 },
      } as any,
      mockRes()
    );
    // Target player 2 opted out of friendNotifications -> no notification saved or pushed
    assert.equal(db.rows('notifications').length, beforeCount);
  });
});
