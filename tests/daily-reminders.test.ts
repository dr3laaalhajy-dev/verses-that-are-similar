/**
 * The automatic daily reminders end with their day in Makkah: the bell, its counter, the server's list and the
 * daily job. Personal and admin notifications never do.
 *   node --import tsx --experimental-test-module-mocks --test tests/daily-reminders.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EVENING_ADHKAR_TEMPLATES, FRIDAY_TEMPLATE, MORNING_ADHKAR_TEMPLATES, REMINDER_TITLE_FILTER, WIRD_TITLE,
  isDailyReminder, isExpiredReminder, wirdBody,
} from '../api/_lib/dailyReminders.ts';
import { formatOccasionReminderNotification } from '../api/_lib/islamicOccasions.ts';
import { NOTIFICATION_TEMPLATES } from '../src/components/Admin/NotificationAdmin.tsx';
import { shownInBell } from '../src/lib/bellNotifications.ts';
import { STREAK_GIFT_TITLE, streakGiftCopy } from '../api/_lib/streakGift.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const at = (iso: string) => Date.parse(iso);
/** Thursday 24 December 2026 in Makkah: from 21:00 UTC of the 23rd to 21:00 UTC of the 24th. */
const NOON = '2026-12-24T09:00:00+00:00';
const LAST = at('2026-12-24T20:59:59.999Z');
const MIDNIGHT = at('2026-12-24T21:00:00Z');

let formatStreak: (days: number) => { title: string; body: string };
let handler: any;
let purge: (db: any, now?: number) => Promise<{ deleted: number; failed: boolean }>;

class FakeDb {
  tables: Record<string, any[]> = {};
  failing: Record<string, string> = {};
  rows(t: string) { return (this.tables[t] ||= []); }
  from(t: string) { return new Query(this, t); }
  rpc() { return Promise.resolve({ data: 0, error: null }); }
  channel() { return { send: async () => ({}) }; }
}
class Query {
  private filters: ((r: any) => boolean)[] = [];
  private op = 'select';
  private from = 0; private to = Infinity; private single = false;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  delete() { this.op = 'delete'; return this; }
  update() { this.op = 'update'; return this; }
  upsert() { this.op = 'update'; return this; }
  insert() { this.op = 'update'; return this; }
  order() { return this; }
  limit(n: number) { this.to = n - 1; return this; }
  range(a: number, b: number) { this.from = a; this.to = b; return this; }
  not() { return this; }
  is(c: string, v: any) { return this.where((r) => (r[c] ?? null) === v); }
  eq(c: string, v: any) { return this.where((r) => String(r[c]) === String(v)); }
  in(c: string, vs: any[]) { return this.where((r) => vs.map(String).includes(String(r[c]))); }
  lt(c: string, v: string) { return this.where((r) => Date.parse(r[c]) < Date.parse(v)); }
  lte(c: string, v: string) { return this.where((r) => Date.parse(r[c]) <= Date.parse(v)); }
  gte(c: string, v: string) { return this.where((r) => Date.parse(r[c]) >= Date.parse(v)); }
  or(text: string) {
    const any = text.split(',').map((part) => {
      const [column, op, ...rest] = part.split('.');
      const value = rest.join('.');
      if (op === 'like') return (r: any) => String(r[column]).includes(value.replaceAll('*', ''));
      if (op === 'is') return (r: any) => r[column] == null;
      return (r: any) => String(r[column]) === value;
    });
    return this.where((r) => any.some((f) => f(r)));
  }
  maybeSingle() { this.single = true; return this; }
  private where(f: (r: any) => boolean) { this.filters.push(f); return this; }
  then(done: any, fail: any) {
    const code = this.db.failing[`${this.op} ${this.table}`];
    if (code) return Promise.resolve({ data: null, error: { code, message: code } }).then(done, fail);
    const all = this.db.rows(this.table);
    const found = all.filter((r) => this.filters.every((f) => f(r))).slice(this.from, this.to + 1);
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !found.includes(r));
    return Promise.resolve({ data: this.single ? found[0] ?? null : found, error: null }).then(done, fail);
  }
}

let db = new FakeDb();
let seq = 0;
const row = (over: any) => ({ id: `n${++seq}`, user_id: null, receiver_id: null, is_read: false, created_at: NOON, ...over });

/** The title and the virtue of every occasion, as they are written in the file the job reads. */
const occasions = (() => {
  const source = read('api/_lib/islamicOccasions.ts').split("id: 'default-dhikr'")[0];
  const values = (name: string) => [...source.matchAll(new RegExp(`^ +${name}: '([^']+)',$`, 'gm'))].map((m) => m[1]);
  const virtues = values('virtue');
  return values('title').map((title, i) => ({ title, virtue: virtues[i] }));
})();

const reminders = (): [string, any][] => [
  ...MORNING_ADHKAR_TEMPLATES.map((t, i): [string, any] => [`morning ${i}`, row(t)]),
  ...EVENING_ADHKAR_TEMPLATES.map((t, i): [string, any] => [`evening ${i}`, row(t)]),
  ['friday', row(FRIDAY_TEMPLATE)],
  ['wird', row({ title: WIRD_TITLE, body: wirdBody(601, 4) })],
  ...[1, 2, 7, 45].map((d): [string, any] => [`streak ${d}`, row({ ...formatStreak(d), receiver_id: 5 })]),
  ...occasions.map((o): [string, any] => {
    const p = formatOccasionReminderNotification({ id: 'x-1', title: o.title, virtue: o.virtue, daysRemaining: 1 } as any);
    return [`occasion ${o.title}`, row({ title: p.title, body: p.body })];
  }),
  // As they were saved before the pictures were taken out of the texts
  ['with a picture', row({ ...MORNING_ADHKAR_TEMPLATES[0], title: `\u2600\uFE0F ${MORNING_ADHKAR_TEMPLATES[0].title}` })],
];

const personal = (): [string, any][] => [
  ['friend request', row({ title: 'طلب صداقة جديد', body: 'أرسل لك خالد طلب صداقة في متين', receiver_id: 5 })],
  ['a friend named as a reminder', row({ title: 'طلب صداقة جديد', body: `أرسل لك ${WIRD_TITLE} طلب صداقة في متين`, receiver_id: 5 })],
  ['friend accepted', row({ title: 'تم قبول طلب الصداقة', body: 'قبل خالد طلب صداقتك', receiver_id: 5 })],
  ['invitation', row({ title: 'دعوة إلى تحدٍّ', body: 'يدعوك خالد إلى غرفة', receiver_id: 5 })],
  ['reply to a report', row({ title: 'رد على بلاغك', body: 'شكراً لك', receiver_id: 5 })],
  ['streak given back', row({ ...streakGiftCopy(9), receiver_id: 5 })],
  ['lost streaks, for admins', row({ title: 'لاعبون فقدوا سلسلتهم', body: 'ثلاثة لاعبين', receiver_id: 5 })],
  ['admin invite', row({ title: 'تمت إضافتك مشرفاً', body: 'رمز التفعيل', receiver_id: 5 })],
  ['reminder text sent to one player', row({ ...MORNING_ADHKAR_TEMPLATES[0], receiver_id: 5 })],
  ['reminder title, other text', row({ title: FRIDAY_TEMPLATE.title, body: 'ندعوكم إلى مسابقة الجمعة' })],
  ['reminder text by an admin (role)', row({ ...EVENING_ADHKAR_TEMPLATES[0], sender_role: 'CO_FOUNDER' })],
  ['reminder text by an admin (number)', row({ ...EVENING_ADHKAR_TEMPLATES[0], sender_admin_id: 2 })],
  ...NOTIFICATION_TEMPLATES.map((t): [string, any] => [`admin template: ${t.title}`, row({ title: t.title, body: t.body })]),
];

before(async () => {
  process.env.CRON_SECRET = 'test-secret';
  const proxy = { from: (t: string) => db.from(t), rpc: () => db.rpc(), channel: () => db.channel() };
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxy }, defaultExport: proxy });
  mock.module(new URL('../api/_lib/firebaseAdmin.ts', import.meta.url).href, { namedExports: { getFirebaseMessaging: () => null } });
  formatStreak = (await import('../api/_lib/cronStreak.ts')).formatStreakReminderCopy;
  purge = (await import('../api/_lib/reminderCleanup.ts')).purgeExpiredReminders;
  handler = (await import('../api/notifications.ts')).default;
});
beforeEach(() => { db = new FakeDb(); });

async function call(query: any, headers: any = {}) {
  const res: any = { code: 200, setHeader() {}, status(c: number) { this.code = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  await handler({ method: 'GET', query, headers, body: {} }, res);
  return { status: res.code, body: res.body };
}
async function quietly<T>(work: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const saved = console.error;
  console.error = (...a: any[]) => { lines.push(a.join(' ')); };
  try { return { result: await work(), lines }; } finally { console.error = saved; }
}

describe('which ones, and until when', () => {
  test('every reminder: shown to the last moment of its day in Makkah, over at midnight', () => {
    assert.equal(occasions.length, 15);
    for (const [name, r] of reminders()) {
      assert.equal(isDailyReminder(r), true, name);
      assert.equal(isExpiredReminder(r, LAST), false, name);
      assert.equal(isExpiredReminder(r, MIDNIGHT), true, name);
    }
  });
  test('the day is the one of Makkah, not of UTC', () => {
    const sent = (created_at: string) => row({ ...FRIDAY_TEMPLATE, created_at });
    // 23:59 and 00:00 in Makkah, one minute apart, on the same day of UTC
    assert.equal(isExpiredReminder(sent('2026-12-24T20:59:00Z'), MIDNIGHT), true);
    assert.equal(isExpiredReminder(sent('2026-12-24T21:00:00Z'), MIDNIGHT), false);
    // The day of UTC changes at 03:00 in Makkah: nothing happens then
    assert.equal(isExpiredReminder(sent('2026-12-24T21:00:00Z'), at('2026-12-25T00:00:01Z')), false);
    assert.equal(isExpiredReminder(sent('2026-12-24T21:00:00Z'), at('2026-12-25T21:00:00Z')), true);
    // The hour of another time zone, and no date at all
    assert.equal(isExpiredReminder(sent('2026-12-25T00:00:00+03:00'), MIDNIGHT), false);
    for (const bad of [null, undefined, '', 'x']) assert.equal(isExpiredReminder({ ...sent(''), created_at: bad }, MIDNIGHT), false);
  });
  test('personal and admin ones never, a year later too', () => {
    for (const [name, r] of personal()) assert.equal(isExpiredReminder(r, at('2027-12-24T00:00:00Z')), false, name);
    assert.ok(personal().some(([, r]) => r.title === STREAK_GIFT_TITLE));
  });
  test('the streak text of any length is known', () => {
    for (let d = 1; d <= 400; d++) assert.ok(isDailyReminder(row({ ...formatStreak(d), receiver_id: 1 })), String(d));
  });
  test('the jobs send the shared texts', () => {
    assert.match(read('api/_lib/cronAdhkar.ts'), /import \{ EVENING_ADHKAR_TEMPLATES, MORNING_ADHKAR_TEMPLATES \} from '\.\/dailyReminders\.js'/);
    assert.match(read('api/_lib/cronFriday.ts'), /import \{ FRIDAY_TEMPLATE \} from '\.\/dailyReminders\.js'/);
    assert.match(read('api/_lib/cronWird.ts'), /notificationBody = wirdBody\(startPage, pagesCount\)/);
  });
});

describe('the bell', () => {
  test('list and counter: yesterday\'s reminders are out, everything else stays', () => {
    const old = reminders().map(([, r]) => r); const mine = personal().map(([, r]) => r);
    assert.deepEqual(shownInBell([...old, ...mine], {}, MIDNIGHT).map((r) => r.id), mine.map((r) => r.id));
    assert.equal(shownInBell([...old, ...mine], {}, LAST).length, old.length + mine.length);
  });
  test('the badge counts only what is listed, and both follow midnight', () => {
    const bell = read('src/components/NotificationBell.tsx');
    assert.match(bell, /visibleNotifications = useMemo\(\s*\(\) => shownInBell\(notifications, app\?\.librarySettings\),\s*\[[^\]]*\bday\]/);
    assert.match(bell, /visibleUnreadCount = useMemo\(\s*\(\) => visibleNotifications\.filter/);
    assert.match(bell, /setDay\(streakDayOf\(\)\)/);
  });
  test('the server leaves them out too, for an app installed before this', async () => {
    const yesterday = new Date(Date.now() - 24 * 3600_000).toISOString();
    db.tables.notifications = [
      row({ ...FRIDAY_TEMPLATE, created_at: yesterday }),
      row({ ...FRIDAY_TEMPLATE, id: 'today', created_at: new Date().toISOString() }),
      row({ title: 'طلب صداقة جديد', body: 'x', id: 'friend', receiver_id: 5, created_at: yesterday }),
    ];
    const { hashSessionToken } = await import('../api/_lib/playerSession.ts');
    const token = 'a'.repeat(43);
    db.tables.players = [{ id: 5, name: 'خالد', username: 'khaled' }];
    db.tables.player_sessions = [{ id: 's', player_id: 5, token_hash: hashSessionToken(token), last_used_at: new Date().toISOString(), expires_at: '2999-01-01T00:00:00Z', revoked_at: null }];
    const { body } = await call({ receiverId: '5', includeGlobal: '1' }, { authorization: `Bearer ${token}` });
    assert.deepEqual(body.notifications.map((n: any) => n.id).sort(), ['friend', 'today']);
  });
});

describe('the daily job', () => {
  test('deletes every reminder after its day, none before, and nothing else', async () => {
    const all = [...reminders(), ...personal()].map(([, r]) => r);
    db.tables.notifications = [...all];
    assert.deepEqual(await purge(db, LAST), { deleted: 0, failed: false });
    assert.equal(db.rows('notifications').length, all.length);
    assert.deepEqual(await purge(db, MIDNIGHT), { deleted: reminders().length, failed: false });
    assert.deepEqual(db.rows('notifications').map((r) => r.id), all.slice(reminders().length).map((r) => r.id));
  });
  test('one an admin sent word for word stays: the log of the admins knows it', async () => {
    db.tables.notifications = [row({ ...FRIDAY_TEMPLATE, id: 'by-admin' }), row({ ...FRIDAY_TEMPLATE, id: 'by-job' })];
    db.tables.admin_activity_logs = [{ action: 'send_notification', target_id: 'by-admin' }, { action: 'other', target_id: 'by-job' }];
    assert.equal((await purge(db, MIDNIGHT)).deleted, 1);
    assert.deepEqual(db.rows('notifications').map((r) => r.id), ['by-admin']);
  });
  test('more than one batch, with rows that stay in between', async () => {
    db.tables.notifications = Array.from({ length: 1000 }, (_, i) => i % 3 ? row({ ...formatStreak(3), receiver_id: i }) : row({ title: FRIDAY_TEMPLATE.title, body: 'مسابقة' }));
    assert.deepEqual(await purge(db, MIDNIGHT), { deleted: 666, failed: false });
    assert.equal(db.rows('notifications').length, 334);
  });
  test('a failure is told, deletes nothing, and the rest of cleanup-deleted goes on', async () => {
    const auth = { authorization: 'Bearer test-secret' };
    for (const what of ['select notifications', 'delete notifications', 'select admin_activity_logs']) {
      db = new FakeDb();
      db.failing[what] = '57014';
      db.tables.notifications = [row(FRIDAY_TEMPLATE)];
      const { result, lines } = await quietly(() => call({ job: 'cleanup-deleted' }, auth));
      assert.deepEqual([result.status, result.body.success, result.body.reminders], [200, true, { deleted: 0, failed: true }], what);
      assert.equal(db.rows('notifications').length, 1);
      assert.deepEqual(lines.filter((l) => l.includes('[reminders]')), ['[reminders] not cleaned (code 57014)']);
    }
    db = new FakeDb(); db.tables.notifications = [row({ ...FRIDAY_TEMPLATE, created_at: '2020-01-01T00:00:00Z' })];
    assert.deepEqual((await call({ job: 'cleanup-deleted' }, auth)).body.reminders, { deleted: 1, failed: false });
  });
  test('the database filter has no character that would break it, and finds every title', () => {
    const parts = REMINDER_TITLE_FILTER.split(',').map((p) => p.replace(/^title\.like\./, ''));
    for (const p of parts) assert.match(p, /^\*[^.:()"\\*]+\*$/);
    for (const [name, r] of reminders()) assert.ok(parts.some((p) => r.title.includes(p.replaceAll('*', ''))), name);
  });
});
