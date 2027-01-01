/**
 * Every place of the app has an address (lib/appPlaces.ts), a name the admin chooses (lib/routeTree.ts), and a
 * pressed notification that opens it (public/firebase-messaging-sw.js).
 *   node --import tsx --experimental-test-module-mocks --test tests/app-places.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { hasInnerPlace, readPlace } from '../src/lib/appPlaces.ts';
import { ROUTE_TREE, findRoute, routeProblem, routeTitle, routeTreeWith, suggestRoutes, type RouteNode } from '../src/lib/routeTree.ts';
import { settingsQuery } from '../src/lib/appRoute.ts';
import { settingsAddress, settingsPageOf } from '../src/lib/settingsPage.ts';
import { isSupportRoute } from '../src/lib/supportStore.ts';
import { ADMIN_PLACES, readAdminRoute } from '../api/_lib/adminPlaces.ts';
import { surahStartPages } from '../src/services/PageRepository.ts';

// A made-up database: every test gives its own
process.env.SUPABASE_URL ||= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { adminPlaceRefusal } = await import('../api/_lib/adminPlaceGuard.ts');

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const every = (tree: readonly RouteNode[], under = ''): Array<{ path: string; node: RouteNode }> =>
  tree.flatMap((node) => [{ path: `${under}/${node.seg}`, node }, ...every(node.inside?.() ?? [], `${under}/${node.seg}`)]);
const all = every(ROUTE_TREE);

describe('the addresses', () => {
  test('every place of the list is understood, and can be sent', () => {
    assert.ok(all.length > 1000);
    assert.equal(new Set(all.map((p) => p.path)).size, all.length);
    for (const { path, node } of all) {
      assert.ok(readPlace(path), path);
      assert.equal(routeProblem(path) === null, !node.isStep, path);
    }
  });

  test('a surah opens its first page, and every page has its own address', () => {
    for (let surah = 1; surah <= 114; surah += 1) assert.deepEqual(readPlace(`/mushaf/surah/${surah}`), { kind: 'mushaf', page: surahStartPages[surah] });
    assert.deepEqual(readPlace('/mushaf/surah/18'), { kind: 'mushaf', page: 293 });
    assert.deepEqual(readPlace('/mushaf/page/604'), { kind: 'mushaf', page: 604 });
    for (const wrong of ['/mushaf/page/605', '/mushaf/page/0', '/mushaf/surah/115', '/mushaf/surah/x']) assert.deepEqual(readPlace(wrong), { kind: 'mushaf', page: null }, wrong);
  });

  test('each hadith, each door of the adhkar, each part of a screen', () => {
    assert.deepEqual(readPlace('/library/hadith/5'), { kind: 'hadith', id: 5 });
    assert.ok(all.some((p) => p.path === '/library/hadith/42'));
    assert.deepEqual(readPlace('/library/adhkar/evening'), { kind: 'adhkar', category: 'evening' });
    assert.deepEqual(readPlace('/library/book/section2'), { kind: 'part', view: 'book', part: 'section2' });
    assert.deepEqual(readPlace('/library/videos/fiqh/vid-fq-1'), { kind: 'part', view: 'islamic_videos', part: 'vid-fq-1' });
    assert.deepEqual(readPlace('/challenges/quiz/seerah'), { kind: 'part', view: 'islamic_quiz', part: 'seerah' });
  });

  test('the addresses from before still open their place', () => {
    const before: Array<[string, unknown]> = [
      ['/', { kind: 'home' }], ['/home', { kind: 'home' }],
      ['/?streak=1', { kind: 'streak', open: false }], ['/?streak=1&gift=1', { kind: 'streak', open: true }],
      ['/mushaf?page=293', { kind: 'mushaf', page: 293 }], ['/library/mushaf', { kind: 'mushaf', page: null }],
      ['/adhkar/morning', { kind: 'adhkar', category: 'morning' }], ['/adhkar?type=evening', { kind: 'adhkar', category: 'evening' }],
      ['/occasions?occasion=thursday', { kind: 'occasions', id: 'thursday' }], ['/occasions?id=eid-fitr-1448', { kind: 'occasions', id: 'eid-fitr-1448' }],
      ['/friends', { kind: 'friends', requests: false }], ['/friends?tab=requests', { kind: 'friends', requests: true }],
      ['/friends?chat=12', { kind: 'chat', friend: 12 }],
      ['/leaderboard', { kind: 'view', view: 'scores' }], ['/scores', { kind: 'view', view: 'scores' }],
      ['/islamic_quiz', { kind: 'view', view: 'islamic_quiz' }], ['/challenges/fiqh', { kind: 'part', view: 'islamic_quiz', part: 'figh' }],
      ['/challenges/531', { kind: 'view', view: 'challenges' }], ['/library/islamic_videos', { kind: 'view', view: 'islamic_videos' }],
      ['/settings?page=admin&section=support', { kind: 'settings' }], ['/settings?page=myReports', { kind: 'settings' }],
      ['/group?open=7', { kind: 'group', route: '/group?open=7', own: true }],
    ];
    for (const [route, place] of before) assert.deepEqual(readPlace(route), place, route);
  });

  test('no address of the list starts a game or enters a room', () => {
    for (const route of ['/challenge', '/speed_challenge', '/group_waiting', '/group_game', '/room/ABC123', '/nothing', '/toString']) assert.equal(readPlace(route), null, route);
    const views = all.map((p) => readPlace(p.path)).flatMap((p) => (p && 'view' in p ? [p.view as string] : []));
    for (const game of ['challenge', 'speed_challenge', 'group_waiting', 'group_game']) assert.ok(!views.includes(game));
    assert.ok(routeProblem('/room/ABC123'));
  });

  test('a conversation is named by the code that never changes', () => {
    assert.deepEqual(readPlace('/chat'), { kind: 'chat', friend: null });
    assert.deepEqual(readPlace('/chat/mt-ab23'), { kind: 'chat', friend: 'MT-AB23' });
    assert.deepEqual(readPlace('/chat/some_username'), { kind: 'chat', friend: null });
    assert.deepEqual(readPlace('/chat/requests'), { kind: 'chat-screen', screen: 'requests' });
    assert.deepEqual(readPlace('/chat/group/9'), { kind: 'group', route: '/group?open=9', own: false });
  });

  test('an open page of the settings writes its address, which leads back to it', () => {
    const type = /export type SettingsPageId = ([^;]+);/.exec(readFileSync(new URL('../src/components/Settings/SettingsMenu.tsx', import.meta.url), 'utf8'))![1];
    const pages = [...type.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((p) => p !== 'main' && p !== 'admin');
    assert.equal(pages.length, 9);
    for (const page of pages) assert.equal(settingsPageOf(settingsAddress(page)), page);
    assert.deepEqual(['main', 'profile', 'myReports', 'admin'].map(settingsAddress), ['/settings', '/settings/profile', '/settings/my-reports', '/settings/admin']);
    assert.match(readFileSync(new URL('../src/components/Settings/SettingsView.tsx', import.meta.url), 'utf8'), /setAddress\(page === 'myReports' && openReportId \? myReportUrl\(openReportId\) : settingsAddress\(page\), 'settings'\)/);
  });
  test('the pages of the settings, by both forms', () => {
    assert.equal(settingsPageOf('/settings/my-reports'), 'myReports');
    assert.equal(settingsPageOf('/settings?page=myReports'), 'myReports');
    assert.equal(settingsPageOf('/settings/guide/group'), 'guide:group');
    const report = '11111111-1111-4111-8111-11111111111a';
    assert.equal(settingsPageOf(`/settings/my-reports/${report}`), `myReports:${report}`);
    assert.equal(settingsPageOf('/settings/my-reports/12'), 'myReports');
    assert.equal(routeProblem(`/settings/my-reports/${report}`), null);
    for (const route of ['/settings', '/settings/support', '/settings/admin/reports', '/settings/toString', '/library']) assert.equal(settingsPageOf(route), null, route);
    assert.ok(isSupportRoute('/settings/support') && isSupportRoute('/settings?page=support'));
    assert.equal(settingsQuery('/settings/admin/support')?.get('section'), 'support');
    assert.ok(hasInnerPlace('/settings/fonts') && hasInnerPlace('/chat') && !hasInnerPlace('/settings') && !hasInnerPlace('/settings?page=admin'));
  });

  test('AppContext: the first address is the one read before the page rewrote it, and it waits for the login', () => {
    const src = read('src/contexts/AppContext.tsx');
    assert.match(src, /const route = urlOrParams \?\? startAddress;/);
    assert.match(src, /if \(!playerNameRef\.current && keepRouteForLogin\(route\)\) return;/);
    assert.match(src, /next === 'city' && switches\.hideCity/);
    assert.match(src, /GROUP_ONLY_VIEWS\.has\(next\) && switches\.hideGroupChallenge/);
  });
});

describe('the chat opened by an address', () => {
  const chatWith = async (asked: number | string) => {
    const { createChatStore } = await import('../src/lib/chatStore.ts');
    const conversations = [{ conversationId: 7, player: { id: 2, name: 'سعد', uniquePlayerId: 'MT-AB23' }, unread: 0, otherDeliveredSeq: 0, otherReadSeq: 0, lastMessage: { seq: 1, mine: false, body: 'سلام', createdAt: '2027-01-01T00:00:00.000Z' } }];
    const chat = createChatStore({
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ conversations, messages: [], hasMore: false, myReadSeq: 0 }) }) as any,
      storage: () => null, hasToken: () => true, isActive: () => true, isOnline: () => true,
    });
    chat.openFromLink(asked); chat.allow(true); chat.start(1);
    for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 5));
    const { isOpen, openFriendId, panel } = chat.getState();
    chat.start(null);
    return [isOpen, openFriendId, panel];
  };
  test('by the code: that conversation. A code of somebody else: only the list', async () => {
    assert.deepEqual(await chatWith('MT-AB23'), [true, 2, null]);
    assert.deepEqual(await chatWith('MT-ZZ99'), [true, null, null]);
    assert.deepEqual(await chatWith('list'), [true, null, null]);
    assert.deepEqual(await chatWith('requests'), [true, null, 'requests']);
  });
});

describe('the list the admin chooses from', () => {
  const paths = (text: string, tree = ROUTE_TREE) => suggestRoutes(text, tree).map((c) => c.path);
  test('"s" shows the settings, and "/" what is inside, to the last place', () => {
    assert.ok(paths('s').includes('/settings'));
    assert.deepEqual(paths('set'), ['/settings']);
    assert.ok(paths('settings/').includes('/settings/notifications'));
    assert.deepEqual(paths('/settings/gu'), ['/settings/guide']);
    assert.ok(paths('settings/guide/').includes('/settings/guide/group'));
    assert.deepEqual(paths('settings/guide/group/'), []);
    assert.equal(paths('').length, ROUTE_TREE.length);
  });
  test('an Arabic name finds its place, everywhere or inside the part written', () => {
    assert.equal(paths('الإعدادات')[0], '/settings');
    assert.ok(paths('الكهف').includes('/mushaf/surah/18'));
    assert.deepEqual(paths('mushaf/surah/الكهف'), ['/mushaf/surah/18']);
    assert.ok(paths('mushaf/page/٢٩٣').includes('/mushaf/page/293'));
    assert.deepEqual(paths('كلمة لا توجد'), []);
  });
  test('the players are inside the chat, by their code', () => {
    const tree = routeTreeWith([{ name: 'سالم', uniquePlayerId: 'MT-AB23' }, { name: 'بلا رمز' }]);
    assert.ok(paths('chat/سالم', tree).includes('/chat/MT-AB23'));
    assert.equal(routeTitle('/chat/MT-AB23', tree), 'متين شات، محادثة مع سالم');
    assert.equal(routeProblem('/chat/MT-AB23', tree), null);
  });
  test('a wrong address is not sent; an older one, or another site, is as before', () => {
    for (const wrong of ['/settings/notificatons', '/nothing', '/mushaf/surah', '/library/hadith/77/x']) assert.ok(routeProblem(wrong), wrong);
    for (const good of ['', '/occasions?occasion=friday', '/mushaf?page=5', '/adhkar/morning', '/islamic_quiz', 'https://example.com/a']) assert.equal(routeProblem(good), null, good);
    assert.equal(findRoute('/library/hadith/1')?.label, 'الحديث الأول');
  });
});

describe('a section of the dashboard goes only to who has it', () => {
  const admins = [
    { id: 1, player_id: 10, role: 'FOUNDER', canManageUsers: true, permissions: null },
    { id: 2, player_id: 20, role: 'CO_FOUNDER', canManageUsers: false, permissions: { reports: [] } },
    { id: 3, player_id: 30, role: 'ADMIN', canManageUsers: false, permissions: { support: ['view'] } },
  ];
  const players = [{ id: 20, name: 'مساعد' }, { id: 30, name: 'مشرف' }, { id: 40, name: 'لاعب' }];
  const db = (failing = false) => ({
    from: (table: string) => {
      let rows: any[] = table === 'admins' ? admins : players;
      const q: any = {
        select: () => q, is: () => q, in: (c: string, ids: number[]) => { rows = rows.filter((r) => ids.includes(r[c])); return q; },
        then: (ok: any) => Promise.resolve(failing ? { data: null, error: { code: 'X' } } : { data: rows, error: null }).then(ok),
      };
      return q;
    },
  });
  test('the founder has all, the others what was given', async () => {
    for (const p of ADMIN_PLACES) assert.equal(await adminPlaceRefusal(`/settings/admin/${p.slug}`, ['10'], db()), null, p.slug);
    assert.equal(await adminPlaceRefusal('/settings/admin/ratings', ['10', '20'], db()), null);
    assert.equal(await adminPlaceRefusal('/settings?page=admin&section=support', ['30'], db()), null);
    assert.match((await adminPlaceRefusal('/settings/admin/reports', ['10', '20'], db()))!, /«بلاغات اللاعبين» غير مفتوح لـ: مساعد\./);
    // A plain admin has no reports, whatever is written for them
    assert.match((await adminPlaceRefusal('/settings/admin/reports', ['30'], db()))!, /مشرف/);
    assert.match((await adminPlaceRefusal('/settings/admin/activity', ['20'], db()))!, /مساعد/);
  });
  test('a player, everybody, or a database that does not answer: refused', async () => {
    assert.match((await adminPlaceRefusal('/settings/admin', ['40'], db()))!, /لاعب/);
    assert.match((await adminPlaceRefusal('https://site.example/settings/admin/stats', [], db()))!, /لا يُرسل للجميع/);
    assert.match((await adminPlaceRefusal('/settings/admin/stats', ['10'], db(true)))!, /تعذر التحقق/);
    assert.equal(await adminPlaceRefusal('/settings/notifications', [], db()), null);
  });
  test('the server asks before it saves or sends', () => {
    const src = read('api/_lib/sendNotification.ts');
    assert.ok(src.indexOf('adminPlaceRefusal(cleanTargetUrl') > 0 && src.indexOf('adminPlaceRefusal(cleanTargetUrl') < src.indexOf('await saveNotifications('));
    assert.match(src, /adminPlaceRefusal\(typeof metadata\?\.route/);
    assert.match(read('api/notifications.ts'), /adminPlaceRefusal\(cleanTargetUrl, sent\?\.receiver_id/);
    assert.equal(readAdminRoute('/settings/admin/lost-streaks')?.place?.tab, 'stats');
    assert.equal(readAdminRoute('/settings?page=admin&section=lost-streaks')?.place?.slug, 'lost-streaks');
  });
});

describe('a notification pressed outside the app (service worker)', () => {
  /** Runs the real file with Firebase as it is: its own listener comes with importScripts and stops the ones after it. */
  function worker(pages: any[]) {
    const handlers: Record<string, any[]> = {};
    const opened: string[] = [];
    let firebaseHeard = 0;
    const self: any = {
      location: { origin: 'https://site.example' },
      addEventListener: (type: string, run: any) => { (handlers[type] ??= []).push(run); },
      registration: {}, skipWaiting() {}, clients: {},
    };
    const clients = { matchAll: async () => pages, openWindow: async (url: string) => { opened.push(url); } };
    let isAdded = false;
    vm.runInNewContext(read('public/firebase-messaging-sw.js'), {
      self, clients, URL, MessageChannel, console: { log() {} }, setTimeout: (run: any) => setTimeout(run, 20), clearTimeout,
      importScripts: () => { if (!isAdded) { isAdded = true; self.addEventListener('notificationclick', () => { firebaseHeard += 1; }); } },
      firebase: { apps: [], initializeApp() {}, messaging: () => ({ onBackgroundMessage() {} }) },
    });
    return {
      opened,
      get firebaseHeard() { return firebaseHeard; },
      async press(data: any) {
        let stopped = false; const waits: any[] = [];
        const event = { notification: { data, close() {} }, stopImmediatePropagation() { stopped = true; }, waitUntil: (p: any) => waits.push(p) };
        for (const run of handlers.notificationclick) if (!stopped) run(event);
        await Promise.all(waits);
      },
    };
  }
  const page = (answers: boolean) => {
    const p: any = {
      url: 'https://site.example/settings', routes: [], loaded: [], focused: false, focus: async () => p, navigate: async (u: string) => { p.loaded.push(u); },
      postMessage: (m: any, [port]: any[]) => { p.routes.push(m.data.route); if (answers) port.postMessage('opened'); setTimeout(() => port.close(), 60); },
    };
    return p;
  };
  const shownByFirebase = (route: string) => ({ FCM_MSG: { data: { route, url: `https://deploy-1.vercel.app${route}` }, notification: {} } });

  test('closed: a window with the place itself, on the site of the player', async () => {
    const sw = worker([]);
    await sw.press(shownByFirebase('/library/hadith/5'));
    assert.deepEqual(sw.opened, ['https://site.example/library/hadith/5']);
    assert.equal(sw.firebaseHeard, 0);
  });
  test('open or in the background: the same page moves, without loading again', async () => {
    const p = page(true); const sw = worker([p]);
    await sw.press(shownByFirebase('/occasions/friday'));
    assert.deepEqual([p.routes, p.loaded, sw.opened], [['/occasions/friday'], [], []]);
  });
  test('a page that does not answer loads the address', async () => {
    const p = page(false); const sw = worker([p]);
    await sw.press(shownByFirebase('/chat'));
    assert.deepEqual(p.loaded, ['https://site.example/chat']);
  });
  test('another site is never opened from here; no place is the home screen', async () => {
    const sw = worker([]);
    await sw.press({ FCM_MSG: { data: { route: 'https://evil.example/x' } } });
    await sw.press({ FCM_MSG: { data: { route: '//evil.example/x' } } });
    await sw.press({});
    assert.deepEqual(sw.opened, Array(3).fill('https://site.example/'));
  });
});
