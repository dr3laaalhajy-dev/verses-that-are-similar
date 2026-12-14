/**
 * Islamic Occasions redesign, 1-day-before notifications cron, Adhkar & Occasions scheduling,
 * Settings sub-toggles, and deep-link navigation tests.
 * Offline run:
 *   node --import tsx --experimental-test-module-mocks --test tests/occasions-notifications.test.ts
 */
import { test, describe, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

class FakeDb {
  tables: Record<string, any[]> = {};
  seq = 0;
  from(t: string) { return new Query(this, t); }
  rows(t: string) { return (this.tables[t] ||= []); }
}

class Query {
  private filters: ((r: any) => boolean)[] = [];
  private op: 'select' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  gte(c: string, v: any) { this.filters.push((r) => String(r[c]) >= String(v)); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run() {
    const all = this.db.rows(this.table);
    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const out = items.map((item) => {
        const row = {
          id: `00000000-0000-4000-8000-${String(++this.db.seq).padStart(12, '0')}`,
          created_at: new Date().toISOString(),
          ...item,
        };
        all.push(row);
        return { ...row };
      });
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
}

let db = new FakeDb();
const proxyDb = {
  from: (t: string) => db.from(t),
  channel: () => ({ send: async () => ({}) }),
};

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

let notificationsHandler: any;

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, {
    namedExports: { supabaseAdmin: proxyDb },
    defaultExport: proxyDb,
  });
  mock.module(new URL('../api/_lib/firebaseAdmin.ts', import.meta.url).href, {
    namedExports: { getFirebaseMessaging: () => null },
  });
  notificationsHandler = (await import('../api/notifications.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
});

describe('occasions engine and 1-day-before reminders', () => {
  test('Wednesday evening finds Thursday fasting (daysRemaining=1) with exact virtue & route', async () => {
    const {
      getOccasionsForReminder,
      formatOccasionReminderNotification,
      findOccasionByIdOrKey,
      getUpcomingOccasions,
    } = await import('../api/_lib/islamicOccasions.ts');

    // Wednesday 2026-12-16 16:00 UTC (19:00 Makkah)
    const wedEvening = new Date('2026-12-16T16:00:00Z');
    const tomorrow = getOccasionsForReminder(1, wedEvening);
    const thursday = tomorrow.find((o) => o.id.startsWith('thursday-'));
    assert.ok(thursday, 'expected Thursday fasting 1 day ahead on Wednesday evening');
    assert.equal(thursday.daysRemaining, 1);

    const payload = formatOccasionReminderNotification(thursday);
    assert.equal(payload.title, 'غداً: صيام يوم الخميس');
    assert.ok(payload.body.includes('ترفع فيه') || payload.body.includes('تُرفع فيه'));
    assert.equal(payload.targetUrl, `/occasions?id=${thursday.id}`);

    // Prefix lookup resolves the right card even without date suffix
    const list = getUpcomingOccasions(15, new Date(2026, 11, 16));
    const matched = findOccasionByIdOrKey(list, 'thursday');
    assert.ok(matched && matched.id.startsWith('thursday-'));
    assert.equal(list.length, 15);
  });

  test('formatOccasionShareMessage formats all sections in exact order with app URL for every occasion', async () => {
    const {
      getUpcomingOccasions,
      formatOccasionShareMessage,
    } = await import('../api/_lib/islamicOccasions.ts');

    const occasions = getUpcomingOccasions(15, new Date(2026, 11, 14));
    const laylatQadr = occasions.find((o) => o.id.startsWith('laylat-qadr-'));
    assert.ok(laylatQadr);

    const qadrMsg = formatOccasionShareMessage(laylatQadr, 'https://mateen-quran.vercel.app');
    const orderedSections = [
      laylatQadr.title,
      laylatQadr.shortDescription,
      'الدليل من السنة',
      laylatQadr.hadith,
      'فضل هذه المناسبة وثوابها:',
      laylatQadr.virtue,
      'كيف تغتنم هذا اليوم؟',
      laylatQadr.recommendedActs[0],
      `https://mateen-quran.vercel.app/occasions?id=${encodeURIComponent(laylatQadr.id)}`,
    ];
    let pos = 0;
    for (const part of orderedSections) {
      const idx = qadrMsg.indexOf(part, pos);
      assert.ok(idx >= pos, `expected section "${part}" in order`);
      pos = idx + part.length;
    }

    // Verify all 15 occasions produce complete messages ending with the app link
    for (const occ of occasions) {
      const msg = formatOccasionShareMessage(occ);
      assert.ok(msg.includes(occ.title), occ.id);
      assert.ok(msg.includes(occ.shortDescription), occ.id);
      assert.ok(msg.includes('الدليل من السنة'), occ.id);
      assert.ok(msg.includes('فضل هذه المناسبة وثوابها:'), occ.id);
      assert.ok(msg.includes('كيف تغتنم هذا اليوم؟'), occ.id);
      assert.ok(msg.includes(`https://mateen-quran.vercel.app/occasions?id=${encodeURIComponent(occ.id)}`), occ.id);
    }
  });

  test('Thursday evening finds Friday sunan (daysRemaining=1)', async () => {
    const { getOccasionsForReminder, formatOccasionReminderNotification } = await import('../api/_lib/islamicOccasions.ts');
    const thuEvening = new Date('2026-12-17T16:00:00Z');
    const tomorrow = getOccasionsForReminder(1, thuEvening);
    const friday = tomorrow.find((o) => o.id.startsWith('friday-'));
    assert.ok(friday);
    assert.equal(formatOccasionReminderNotification(friday).title, 'غداً: سُنن وفضائل يوم الجمعة');
  });
});

describe('server cron for occasions (api/notifications.ts?job=occasions)', () => {
  test('rejects invalid method and unauthorized secret; sends & deduplicates tomorrow reminders', async (t) => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-cron-secret';
    t.after(() => {
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    });

    const badMethod = mockRes();
    await notificationsHandler({ method: 'DELETE', query: { job: 'occasions' }, headers: {} } as any, badMethod);
    assert.equal(badMethod.statusCode, 405);

    const unauth = mockRes();
    await notificationsHandler({ method: 'GET', query: { job: 'occasions' }, headers: {} } as any, unauth);
    assert.equal(unauth.statusCode, 401);

    // Mock Wednesday 2026-12-16 16:00 UTC so Thursday fasting triggers
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-16T16:00:00Z') });

    const res1 = mockRes();
    await notificationsHandler(
      { method: 'GET', query: { job: 'occasions' }, headers: { authorization: 'Bearer test-cron-secret' } } as any,
      res1
    );
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.success, true);
    assert.ok(res1.body.sentCount >= 1);
    assert.ok(db.rows('notifications').some((n) => n.title === 'غداً: صيام يوم الخميس' && String(n.target_url).startsWith('/occasions?id=thursday-')));

    const countAfterFirst = db.rows('notifications').length;
    // Running again the same evening deduplicates
    const res2 = mockRes();
    await notificationsHandler(
      { method: 'GET', query: { job: 'occasions' }, headers: { authorization: 'Bearer test-cron-secret' } } as any,
      res2
    );
    assert.equal(res2.statusCode, 200);
    assert.equal(db.rows('notifications').length, countAfterFirst);
    assert.ok(res2.body.skippedCount >= 1);
  });

  test('vercel.json schedules morning/evening Adhkar and evening Occasions crons', () => {
    const vc = JSON.parse(read('vercel.json'));
    const paths = (vc.crons || []).map((c: any) => c.path);
    assert.ok(paths.includes('/api/notifications?job=adhkar&type=morning'));
    assert.ok(paths.includes('/api/notifications?job=adhkar&type=evening'));
    assert.ok(paths.includes('/api/notifications?job=occasions'));
  });
});

describe('IslamicOccasionsModal Settings-aligned redesign', () => {
  test('renders Settings-style warm cards, timeline pills, Hadith/Virtue/Sunan, and matches initialSelectedId', async () => {
    const { default: IslamicOccasionsModal } = await import('../src/components/IslamicOccasionsModal.tsx');
    const { getUpcomingOccasions, getHijriDate } = await import('../api/_lib/islamicOccasions.ts');
    const occasions = getUpcomingOccasions(10, new Date(2026, 11, 14));
    const thursday = occasions.find((o) => o.id.startsWith('thursday-'))!;

    const html = renderToStaticMarkup(
      React.createElement(IslamicOccasionsModal, {
        isOpen: true,
        onClose: () => {},
        occasions,
        hijriDate: getHijriDate(new Date(2026, 11, 14)),
        initialSelectedId: 'thursday',
      })
    );

    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes('aria-modal="true"'));
    assert.ok(html.includes('مواسم الطاعات وسُنن الأيام'));
    assert.ok(html.includes('الحديث النبوي الشريف'));
    assert.ok(html.includes('فضل هذه المناسبة وثوابها'));
    assert.ok(html.includes('كيف تغتنم هذا اليوم؟'));
    assert.ok(html.includes('bg-[#faf8f2]'));
    assert.ok(html.includes('border-[#e7e0cc]'));
    assert.ok(html.includes(`data-occasion-pill="${thursday.id}"`));
    assert.ok(html.includes('aria-pressed="true"'));
    assert.ok(html.includes('data-occasion-share'));
    assert.ok(html.includes('data-occasion-copy'));

    const fridayHtml = renderToStaticMarkup(
      React.createElement(IslamicOccasionsModal, {
        isOpen: true,
        onClose: () => {},
        occasions,
        hijriDate: getHijriDate(new Date(2026, 11, 14)),
        initialSelectedId: 'friday',
        onOpenMushafPage: () => {},
      })
    );
    assert.ok(fridayHtml.includes('data-occasion-quick-action="kahf"'));
    assert.ok(fridayHtml.includes('قراءة سورة الكهف في المصحف'));
  });
});

describe('Notification routing, preferences, Settings sub-toggles, and Admin templates', () => {
  test('NotificationBell routes /occasions and infers occasion & adhkar routes', async () => {
    const { getNotificationTargetRoute, isNotificationAllowedByPreferences } = await import('../src/lib/notificationRouting.ts');

    assert.equal(
      getNotificationTargetRoute({
        id: '1',
        title: 'غداً: صيام يوم الخميس',
        body: 'يوم مبارك',
        target_url: '/occasions?id=thursday-2026-12-17',
        created_at: '2026-12-16T16:00:00Z',
      }),
      '/occasions?id=thursday-2026-12-17'
    );

    assert.equal(
      getNotificationTargetRoute({
        id: '2',
        title: 'تذكير صيام يوم الخميس',
        body: 'ترفع فيه الأعمال',
        created_at: '2026-12-16T16:00:00Z',
      }),
      '/occasions?occasion=thursday'
    );

    assert.equal(
      getNotificationTargetRoute({
        id: '3',
        title: 'أذكار الصباح',
        body: 'ابدأ يومك بحفظ الله',
        created_at: '2026-12-16T03:00:00Z',
      }),
      '/library/adhkar/morning'
    );

    const adhkarItem = { id: 'a', title: 'أذكار الصباح', body: '...', target_url: '/adhkar/morning', created_at: '' };
    const occItem = { id: 'o', title: 'غداً: صيام يوم الخميس', body: '...', target_url: '/occasions?id=thursday-2026-12-17', created_at: '' };
    assert.equal(isNotificationAllowedByPreferences(adhkarItem, { notificationsEnabled: true, adhkarNotifications: true }), true);
    assert.equal(isNotificationAllowedByPreferences(adhkarItem, { notificationsEnabled: true, adhkarNotifications: false }), false);
    assert.equal(isNotificationAllowedByPreferences(occItem, { notificationsEnabled: true, occasionsNotifications: false }), false);

    // Ensure isItemUnread is declared before visibleUnreadCount useMemo (no TDZ ReferenceError)
    const bellSrc = read('src/components/NotificationBell.tsx');
    assert.ok(bellSrc.indexOf('const isItemUnread') < bellSrc.indexOf('const visibleUnreadCount'));
  });

  test('userPreferences and SettingsMenu support Adhkar & Occasions toggles', async () => {
    const prefs = await import('../src/lib/userPreferences.ts');
    const def = prefs.normalizeUserPreferences(undefined);
    assert.equal(prefs.shouldSendAdhkarNotifications(def), true);
    assert.equal(prefs.shouldSendOccasionsNotifications(def), true);
    assert.equal(prefs.shouldSendAdhkarNotifications({ notificationsEnabled: true, adhkarNotifications: false }), false);
    assert.equal(prefs.shouldSendOccasionsNotifications({ notificationsEnabled: true, occasionsNotifications: false }), false);

    const { NotificationsSettingsPage } = await import('../src/components/Settings/SettingsMenu.tsx');
    const rowHtml = renderToStaticMarkup(
      React.createElement(NotificationsSettingsPage, {
        granted: true,
        loading: false,
        hint: null,
        onToggle: () => {},
        adhkarEnabled: true,
        occasionsEnabled: false,
        onToggleAdhkar: () => {},
        onToggleOccasions: () => {},
      })
    );
    assert.ok(rowHtml.includes('data-notifications-settings-page'));
    assert.ok(rowHtml.includes('تفعيل الإشعارات'));
    assert.ok(rowHtml.includes('data-settings-row="adhkarNotifications"'));
    assert.ok(rowHtml.includes('data-settings-row="occasionsNotifications"'));
    assert.ok(rowHtml.includes('إشعارات أذكار الصباح والمساء'));
    assert.ok(rowHtml.includes('إشعارات مواسم الطاعات'));
  });

  test('adhkarNotificationService computes 1-day-before schedule and schedules Adhkar & Occasions', async () => {
    const svc = await import('../src/services/adhkarNotificationService.ts');
    const wed = new Date(2026, 11, 16, 10, 0, 0);
    const sched = svc.getOccasionReminderScheduleDate(1, wed, 19, 0);
    assert.ok(sched);
    assert.equal(sched.getDate(), 16);
    assert.equal(sched.getHours(), 19);
  });

  test('NotificationAdmin includes Adhkar & Occasions templates and routes', () => {
    const src = read('src/components/Admin/NotificationAdmin.tsx');
    assert.ok(src.includes('/occasions'));
    assert.ok(src.includes('/adhkar/morning'));
    assert.ok(src.includes('/adhkar/evening'));
    assert.ok(src.includes('غداً: صيام يوم الخميس'));
  });
});

test('no emoji in redesigned modal, service, cron, and settings files', () => {
  const files = [
    'src/components/IslamicOccasionsModal.tsx',
    'src/services/adhkarNotificationService.ts',
    'api/_lib/cronOccasions.ts',
    'src/components/Settings/SettingsMenu.tsx',
    'src/components/Settings/SettingsView.tsx',
  ];
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u;
  for (const f of files) {
    assert.doesNotMatch(read(f), EMOJI, f);
  }
});
