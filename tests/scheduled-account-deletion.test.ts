import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { readFileSync } from 'node:fs';
import bcrypt from 'bcryptjs';

type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
let missingDeleteColumns = false;

function resetTables(initial: Record<string, Row[]> = {}) {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, initial);
  for (const t of ['players', 'player_sessions', 'friendships', 'device_tokens', 'system_settings']) {
    if (!tables[t]) tables[t] = [];
  }
}

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op: 'select' | 'update' | 'upsert' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private max = Infinity;
  private selectedCols = '*';

  constructor(private table: string) {}

  select(cols = '*') {
    this.selectedCols = cols;
    return this;
  }
  eq(c: string, v: any) {
    this.filters.push((r) => r[c] === v || (r[c] != null && v != null && (typeof r[c] === 'number' || typeof v === 'number') && String(r[c]) === String(v)));
    return this;
  }
  neq(c: string, v: any) {
    this.filters.push((r) => r[c] !== v);
    return this;
  }
  in(c: string, vals: any[]) {
    this.filters.push((r) => vals.includes(r[c]));
    return this;
  }
  not(c: string, op: string, v: any) {
    if (missingDeleteColumns && (c === 'scheduledDeleteAt' || c === 'deletedAt')) {
      throw new Error(`column players.${c} does not exist`);
    }
    if (op === 'is' && v === null) {
      this.filters.push((r) => r[c] !== null && r[c] !== undefined);
    }
    return this;
  }
  lte(c: string, v: any) {
    this.filters.push((r) => r[c] != null && String(r[c]) <= String(v));
    return this;
  }
  ilike(c: string, p: string) {
    const clean = p.replace(/%/g, '');
    const exact = !p.startsWith('%') && !p.endsWith('%');
    this.filters.push((r) =>
      typeof r[c] === 'string' &&
      (exact ? r[c].toLowerCase() === clean.toLowerCase() : r[c].toLowerCase().includes(clean.toLowerCase()))
    );
    return this;
  }
  or(_expr: string) {
    // Minimal OR support for friendships query
    this.filters.push((r) => {
      const ids = Array.from(_expr.matchAll(/\.eq\.(\d+)/g)).map((m) => Number(m[1]));
      if (ids.length === 0) return true;
      return ids.includes(Number(r.user_id)) || ids.includes(Number(r.friend_id));
    });
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  upsert(d: any) { this.op = 'upsert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }

  private rows() {
    return (tables[this.table] ||= []);
  }

  private run(): { data: Row[]; error: any } {
    if (
      missingDeleteColumns &&
      this.table === 'players' &&
      ((this.op === 'update' && ('scheduledDeleteAt' in (this.payload || {}) || 'deletedAt' in (this.payload || {}))) ||
        this.selectedCols.includes('scheduledDeleteAt'))
    ) {
      return { data: [], error: { message: 'column "scheduledDeleteAt" of relation "players" does not exist' } };
    }

    const all = this.rows();
    if (this.op === 'insert') {
      const row = { id: all.length + 1, ...this.payload };
      all.push(row);
      return { data: [{ ...row }], error: null };
    }
    if (this.op === 'upsert') {
      const idx = all.findIndex((r) => r.id === this.payload?.id);
      if (idx >= 0) {
        Object.assign(all[idx], this.payload);
        return { data: [{ ...all[idx] }], error: null };
      }
      const row = { ...this.payload };
      all.push(row);
      return { data: [{ ...row }], error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }

  async maybeSingle() {
    const r = this.run();
    if (r.error) return { data: null, error: r.error };
    return { data: r.data[0] ?? null, error: null };
  }
  async single() {
    const r = this.run();
    if (r.error) return { data: null, error: r.error };
    return r.data[0] ? { data: r.data[0], error: null } : { data: null, error: { message: 'no rows' } };
  }
  then(resolve: any, reject: any) {
    return Promise.resolve(this.run()).then(resolve, reject);
  }
}

const fakeDb = { from: (t: string) => new Query(t) };

function call(handler: any, method: string, { body, query, headers }: { body?: any; query?: any; headers?: any } = {}) {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
    end() { return this; }
  };
  return handler({ method, body: body ?? {}, query: query ?? {}, headers: headers ?? {} }, res).then(() => res);
}

let registerHandler: any;
let scoreHandler: any;
let friendsHandler: any;
let scheduledLib: typeof import('../api/_lib/scheduledDeletion.ts');

before(async () => {
  process.env.REQUIRE_PLAYER_TOKEN = '';
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: fakeDb }, defaultExport: fakeDb });
  const uidUrl = new URL('../api/_lib/uniquePlayerId.ts', import.meta.url).href;
  mock.module(uidUrl, { namedExports: { getOrGenerateUniquePlayerId: async () => 'MT-TEST' } });

  scheduledLib = await import('../api/_lib/scheduledDeletion.ts');
  registerHandler = (await import('../api/player-register.ts')).default;
  scoreHandler = (await import('../api/player-score.ts')).default;
  friendsHandler = (await import('../api/friends.ts')).default;
});

beforeEach(() => {
  missingDeleteColumns = false;
  resetTables();
});

describe('3-day scheduled account deletion flow', () => {
  it('schedules deletion for 3 days, preserves data, and supports restore within 3 days', async () => {
    const pwHash = await bcrypt.hash('secret123', 4);
    tables.players.push(
      {
        id: 1,
        name: 'أحمد',
        username: 'ahmed',
        uniquePlayerId: 'MT-1111',
        password: pwHash,
        points: 250,
        cups: 4,
        streak: 9,
        isBlocked: false
      },
      {
        id: 2,
        name: 'سعيد',
        username: 'saeed',
        uniquePlayerId: 'MT-2222',
        password: pwHash,
        points: 100,
        cups: 1,
        streak: 2,
        isBlocked: false
      }
    );
    tables.friendships.push({ id: 10, user_id: 1, friend_id: 2, status: 'ACCEPTED' });
    tables.device_tokens.push({ id: 1, token: 'tok-ahmed', user_id: 'ahmed' });

    // 1. Delete account -> scheduled, not wiped; deviceToken cleaned; row preserved
    const delRes = await call(registerHandler, 'POST', {
      body: { action: 'delete-account', username: 'ahmed', password: 'secret123', deviceToken: 'tok-ahmed' }
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.body.scheduled, true);
    assert.equal(delRes.body.graceDays, 3);
    assert.equal(tables.players.length, 2);
    assert.ok(tables.players[0].scheduledDeleteAt);
    assert.equal(tables.device_tokens.length, 0);
    assert.equal(tables.friendships.length, 1);

    // 2. Hidden from leaderboard & friends list during 3-day window without deleting friendship row
    const lbRes = await call(scoreHandler, 'GET', { query: { action: 'leaderboard' } });
    assert.equal(lbRes.statusCode, 200);
    assert.equal(lbRes.body.leaderboard.some((u: any) => u.username === 'ahmed'), false);

    const frRes = await call(friendsHandler, 'GET', { query: { action: 'list', viewerId: '2' } });
    assert.equal(frRes.statusCode, 200);
    assert.equal(frRes.body.friends.length, 0);
    assert.equal(tables.friendships.length, 1); // preserved for restore

    // 3. Wrong password login reveals nothing about pending deletion
    const badLogin = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'ahmed', password: 'wrong' }
    });
    assert.equal(badLogin.statusCode, 401);
    assert.equal(badLogin.body.requiresRestoreConfirmation, undefined);

    // 4. Correct password login within 3 days returns exact confirmation prompt & no session
    const promptLogin = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'ahmed', password: 'secret123' }
    });
    assert.equal(promptLogin.statusCode, 200);
    assert.equal(promptLogin.body.success, false);
    assert.equal(promptLogin.body.requiresRestoreConfirmation, true);
    assert.equal(promptLogin.body.message, 'طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟');
    assert.doesNotMatch(promptLogin.body.message, /نهائي/); // not deleted yet
    assert.equal(promptLogin.body.sessionToken, undefined);

    // 5. Confirm restore -> clears schedule, logs in with full data, returns friends & leaderboard presence
    const restoreRes = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'ahmed', password: 'secret123', confirmRestore: true }
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(restoreRes.body.success, true);
    assert.equal(restoreRes.body.restored, true);
    assert.equal(restoreRes.body.player.points, 250);
    assert.equal(restoreRes.body.player.cups, 4);
    assert.equal(tables.players[0].scheduledDeleteAt, null);

    const frAfter = await call(friendsHandler, 'GET', { query: { action: 'list', viewerId: '2' } });
    assert.equal(frAfter.body.friends.length, 1);
    assert.equal(frAfter.body.friends[0].username, 'ahmed');

    const lbAfter = await call(scoreHandler, 'GET', { query: { action: 'leaderboard' } });
    assert.equal(lbAfter.body.leaderboard.some((u: any) => u.username === 'ahmed'), true);
  });

  it('permanently deletes account on login after 3 days have elapsed', async () => {
    const pwHash = await bcrypt.hash('secret123', 4);
    const expiredIso = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000 - 1000).toISOString();
    tables.players.push({
      id: 5,
      name: 'خالد',
      username: 'khaled',
      uniquePlayerId: 'MT-5555',
      password: pwHash,
      points: 99,
      deletedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
      scheduledDeleteAt: expiredIso
    });
    tables.friendships.push({ id: 20, user_id: 5, friend_id: 9, status: 'ACCEPTED' });

    const loginRes = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'khaled', password: 'secret123' }
    });
    assert.equal(loginRes.statusCode, 401);
    assert.equal(loginRes.body.permanentlyDeleted, true);
    assert.equal(tables.players.length, 0);
    assert.equal(tables.friendships.length, 0);

    // Subsequent attempt finds no player
    const retryRes = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'khaled', password: 'secret123' }
    });
    assert.equal(retryRes.statusCode, 401);
  });

  it('with an open report of a file: closed for good, not deleted yet, and the reason is not told', async () => {
    tables.players.push({ id: 5, name: 'خالد', username: 'khaled', uniquePlayerId: 'MT-5555', password: await bcrypt.hash('secret123', 4), deletedAt: new Date(Date.now() - 5 * 86400_000).toISOString(), scheduledDeleteAt: new Date(Date.now() - 86400_000).toISOString() });
    (tables as any).chat_images = [{ id: 'e', kind: 'evidence', sender_id: 5, report_kind: 'chat', report_id: 'r' }]; (tables as any).player_reports = [{ id: 'r', reported_id: 5, status: 'new' }];
    const login = () => call(registerHandler, 'POST', { body: { action: 'login', username: 'khaled', password: 'secret123', confirmRestore: true } });
    const r = await login(); assert.deepEqual([r.statusCode, r.body.permanentlyDeleted, tables.players.length], [401, true, 1]); assert.ok(!/بلاغ|حُذف|تم حذف/.test(r.body.error)); assert.ok(r.body.error.includes('قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة')); assert.equal(r.body.token, undefined);
    (tables as any).player_reports[0].status = 'reviewed'; assert.equal((await login()).statusCode, 401); assert.equal(tables.players.length, 0);
    delete (tables as any).chat_images; delete (tables as any).player_reports;
  });

  it('the delay is said to everybody who asks for the deletion, in the same words, without a report', () => {
    const file = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'); const note = scheduledLib.DELETION_DELAY_NOTE; assert.ok(!note.includes('بلاغ'));
    assert.ok(file('src/lib/deletionTimeLeft.ts').includes(note)); assert.equal(file('public/delete-account.html').split(note).length - 1, 4); assert.ok(file('src/content/guide/account.ts').includes(note));
    for (const p of ['src/components/Settings/SettingsView.tsx', 'src/components/auth/RestoreAccountDialog.tsx']) assert.ok(file(p).includes('{DELETION_DELAY_NOTE}'), p); assert.ok(file('api/player-register.ts').includes('انتهاء المدة. ${DELETION_DELAY_NOTE}'));
  });

  it('works cleanly with system_settings fallback when SQL 16 columns do not exist', async () => {
    missingDeleteColumns = true;
    const pwHash = await bcrypt.hash('pw9999', 4);
    tables.players.push({
      id: 7,
      name: 'يوسف',
      username: 'yusuf',
      uniquePlayerId: 'MT-7777',
      password: pwHash,
      points: 40
    });

    const delRes = await call(registerHandler, 'POST', {
      body: { action: 'delete-account', username: 'yusuf', password: 'pw9999' }
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.body.scheduled, true);

    const promptLogin = await call(registerHandler, 'POST', {
      body: { action: 'login', username: 'yusuf', password: 'pw9999' }
    });
    assert.equal(promptLogin.statusCode, 200);
    assert.equal(promptLogin.body.requiresRestoreConfirmation, true);

    // Simulate >3 days later using purgeExpiredPendingDeletions
    const fourDaysLater = Date.now() + 4 * 24 * 60 * 60 * 1000;
    const purge = await scheduledLib.purgeExpiredPendingDeletions(fakeDb, fourDaysLater);
    assert.equal(purge.purgedCount, 1);
    assert.deepEqual(purge.purgedIds, [7]);
    assert.equal(tables.players.length, 0);
  });
});

describe('scheduled deletion SQL, UI & guide consistency', () => {
  it('SQL hotfix 16 adds deletedAt and scheduledDeleteAt idempotently', () => {
    const sql = readFileSync(new URL('../supabase/hotfix/16-scheduled-account-deletion.sql', import.meta.url), 'utf8');
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "scheduledDeleteAt" timestamptz/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_players_scheduled_delete_at/);
  });

  it('WelcomeGate displays the exact restore confirmation message without emojis', () => {
    const gate = readFileSync(new URL('../src/components/auth/WelcomeGate.tsx', import.meta.url), 'utf8');
    assert.match(gate, /pendingDeletionRestore/);
    assert.match(gate, /confirmRestoreAccount/);
    assert.match(gate, /<RestoreAccountDialog/);
  });

  it('the restore dialog: the time left, restore, or let the deletion go on', async () => {
    const React = (await import('react')).default;
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { RestoreAccountDialog } = await import('../src/components/auth/RestoreAccountDialog');
    const show = (scheduledDeleteAt?: string) => renderToStaticMarkup(React.createElement(RestoreAccountDialog, {
      message: 'كلام الخادم', scheduledDeleteAt, isSending: false, onRestore() {}, onCancel() {},
    }));
    const html = show(new Date(Date.now() + 50.5 * 3600_000).toISOString());
    for (const t of ['حسابك مجدول للحذف', 'يومان', 'وساعتان', 'استعادة حسابي', 'متابعة الحذف']) assert.ok(html.includes(t), t);
    assert.ok(html.includes(scheduledLib.DELETION_DELAY_NOTE) && !html.replace(scheduledLib.DELETION_DELAY_NOTE, '').includes('نهائي'));
    const noDate = show();
    assert.ok(noDate.includes('كلام الخادم'));
    assert.ok(!noDate.includes('باقي'));
  });

  it('after the deletion request the streak is emptied, never null (it crashed the app)', async () => {
    const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(ctx, /setStreakInfo\(\s*(null|undefined)/);
    const start = ctx.indexOf('const handleDeletePlayerAccount');
    assert.ok(start > 0);
    assert.match(ctx.slice(start, start + 3000), /setStreakInfo\(calculateStreakInfo\(0, ''\)\)/);
    const { calculateStreakInfo } = await import('../src/utils/streakManager');
    const empty = calculateStreakInfo(0, '');
    assert.equal(empty.streak, 0);
    assert.notEqual(empty.status, 'warning');
    assert.equal(Boolean(empty.doneToday), false);
  });

  it('the time left, in words', async () => {
    const { deletionTimeLeft, DELETION_GRACE_DAYS } = await import('../src/lib/deletionTimeLeft');
    const { ACCOUNT_DELETION_GRACE_DAYS } = await import('../api/_lib/scheduledDeletion');
    assert.equal(DELETION_GRACE_DAYS, ACCOUNT_DELETION_GRACE_DAYS);
    const now = Date.UTC(2026, 11, 24);
    const words = (h: number) => { const l = deletionTimeLeft(new Date(now + h * 3600_000).toISOString(), now)!; return `${l.main} ${l.more}`.trim(); };
    assert.equal(words(72), '3 أيام');
    assert.equal(words(71.9), 'يومان و23 ساعة');
    assert.equal(words(48), 'يومان');
    assert.equal(words(25), 'يوم وساعة');
    assert.equal(words(5), '5 ساعات');
    assert.equal(words(0.5), 'أقل من ساعة');
    assert.equal(words(-1), 'أقل من ساعة');
    assert.equal(deletionTimeLeft(new Date(now + 36 * 3600_000).toISOString(), now)!.part, 0.5);
    for (const bad of [undefined, null, '', 'x']) assert.equal(deletionTimeLeft(bad, now), null);
  });

  it('AppContext exposes pendingDeletionRestore and sends confirmRestore: true', () => {
    const ctx = readFileSync(new URL('../src/contexts/AppContext.tsx', import.meta.url), 'utf8');
    assert.match(ctx, /requiresRestoreConfirmation/);
    assert.match(ctx, /confirmRestore: true/);
    assert.equal(ctx.split('طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟').length, 3); // the server's words, in both ways in
  });

  it('Account guide and SettingsView explain the 3-day grace window', () => {
    const guide = readFileSync(new URL('../src/content/guide/account.ts', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../src/components/Settings/SettingsView.tsx', import.meta.url), 'utf8');
    assert.match(guide, /3 أيام/);
    assert.match(settings, /3 أيام/);
  });
});
