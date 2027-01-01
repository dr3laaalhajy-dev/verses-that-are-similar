/**
 * Settings screen redesign: a grouped list (SettingsMenu) whose rows open inner pages
 * (SettingsSubPage) inside the same screen. SettingsMenu is presentational, so its element tree
 * is walked here and the rows' onClick handlers are called directly (no DOM needed).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  applyAppRating,
  applyDocumentPreferences,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_LABELS,
  FONT_WEIGHT_OPTIONS,
  normalizeUserPreferences,
  shouldAcceptIncomingInvite,
  shouldBroadcastPresence,
  shouldShowDailyAyah,
} from '../src/lib/userPreferences.ts';
import FontSettingsPage from '../src/components/Settings/FontSettingsPage.tsx';
import {
  SettingsMenu,
  SettingsSubPage,
  SettingsNotificationsRow,
  NotificationsSettingsPage,
  SETTINGS_APP_VERSION,
  SETTINGS_IPHONE_PUSH_HINT,
  SETTINGS_PAGE_TITLES,
  SETTINGS_PUSH_OFF_HINT,
  type SettingsMenuProps,
  type SettingsPageId,
} from '../src/components/Settings/SettingsMenu.tsx';

const read = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const VIEW = read('src/components/Settings/SettingsView.tsx');
const MENU = read('src/components/Settings/SettingsMenu.tsx');

/** Expands function components (all hook-free here) and returns every host element. */
function hostElements(node: any): any[] {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return [];
  if (Array.isArray(node)) return node.flatMap(hostElements);
  if (typeof node.type === 'function') return hostElements(node.type(node.props));
  return [node, ...hostElements(node.props?.children)];
}
const byAttr = (tree: any, attr: string, value?: string) =>
  hostElements(tree).filter((el) => el.props && el.props[attr] !== undefined && (value === undefined || el.props[attr] === value));

function makeProps(overrides: Partial<SettingsMenuProps> = {}) {
  const calls: string[] = [];
  const props: SettingsMenuProps = {
    avatarId: null,
    name: 'لاعب',
    username: 'player1',
    uniqueId: 'MT-ABCDE',
    idCopied: false,
    onCopyUniqueId: () => calls.push('copy-id'),
    darkMode: false,
    onToggleDarkMode: () => calls.push('toggle-dark'),
    fontSize: 'medium',
    onChangeFontSize: (s) => calls.push(`font:${s}`),
    showDailyAyah: true,
    onToggleDailyAyah: () => calls.push('toggle-ayah'),
    receiveInvites: true,
    onToggleReceiveInvites: () => calls.push('toggle-invites'),
    showOnlineStatus: true,
    onToggleShowOnlineStatus: () => calls.push('toggle-online'),
    installSub: undefined,
    onInstallApp: () => calls.push('install'),
    rateSub: undefined,
    onOpenRateApp: () => calls.push('rate'),
    pushGranted: false,
    pushLoading: false,
    pushHint: null,
    showAdminRow: false,
    onBack: () => calls.push('back'),
    onOpenPage: (page) => calls.push(`open:${page}`),
    onToggleNotifications: () => calls.push('toggle-push'),
    onOpenGuide: () => calls.push('guide'),
    onOpenAdmin: () => calls.push('admin'),
    onOpenPrivacy: () => calls.push('privacy'),
    onOpenTerms: () => calls.push('terms'),
    onLogout: () => calls.push('logout'),
    onDeleteAccount: () => calls.push('delete'),
    ...overrides,
  };
  return { props, calls };
}
const html = (p: SettingsMenuProps) => renderToStaticMarkup(React.createElement(SettingsMenu, p));
const rowIds = (p: SettingsMenuProps) => byAttr(SettingsMenu(p), 'data-settings-row').map((el) => el.props['data-settings-row']);

describe('settings main list', () => {
  test('the groups and rows, in order', () => {
    const { props } = makeProps();
    assert.deepEqual(rowIds(props), [
      'profile', 'password', 'blocked', 'myReports',
      'frames', 'certificates',
      'darkMode', 'fontSettings', 'dailyAyah',
      'receiveInvites', 'showOnlineStatus',
      'notifications', 'guide', 'install', 'rate', 'whatsNew',
      'privacy', 'terms',
      'logout', 'delete',
    ]);
    const out = html(props);
    let at = 0;
    for (const label of [
      'الحساب',
      'إنجازاتك',
      'المظهر والعرض',
      'الخصوصية واللعب',
      'التطبيق',
      'القانونية',
      `متين، الإصدار ${SETTINGS_APP_VERSION}`,
    ]) {
      const i = out.indexOf(label, at);
      assert.ok(i >= at, label);
      at = i;
    }
  });

  test('the version in the footer is the one the old screen showed (v2.5)', () => {
    assert.equal(SETTINGS_APP_VERSION, '2.5');
  });

  test('profile card: picture component, name, @username, MT id', () => {
    const { props } = makeProps();
    const out = html(props);
    for (const text of ['لاعب', '@player1', 'MT-ABCDE']) assert.ok(out.includes(text), text);
    assert.match(MENU, /<PlayerAvatar avatarId=\{avatarId\} name=\{name\} fallback="ع" \/>/);
  });

  test('the picture is a button: it opens the picture picker, with a small pencil badge', () => {
    const { props, calls } = makeProps();
    const tree = SettingsMenu(props);
    const avatar = byAttr(tree, 'data-settings-avatar');
    assert.equal(avatar.length, 1);
    assert.equal(avatar[0].type, 'button');
    assert.equal(avatar[0].props['aria-label'], 'تغيير صورة البروفايل');
    avatar[0].props.onClick();
    assert.deepEqual(calls, ['open:avatar']);
    // The badge: a 24px circle with a lucide Pencil, on the picture's edge.
    assert.match(MENU, /className="absolute -bottom-0\.5 -left-0\.5 w-6 h-6 rounded-full[^"]*"\s*>\s*<Pencil className="w-3 h-3" \/>/);
  });

  test('no avatar row and no pencil button beside the name', () => {
    const { props } = makeProps();
    const tree = SettingsMenu(props);
    assert.equal(byAttr(tree, 'data-settings-row', 'avatar').length, 0);
    assert.equal(byAttr(tree, 'data-settings-edit').length, 0);
    assert.ok(!html(props).includes('تعديل البيانات الشخصية'));
    // The personal page keeps its row.
    assert.equal(byAttr(tree, 'data-settings-row', 'profile').length, 1);
  });

  test('no green block of its own and no inner panel: it starts with the profile card', () => {
    const { props } = makeProps();
    const tree = SettingsMenu(props);
    assert.equal(byAttr(tree, 'data-settings-top').length, 0);
    assert.equal(byAttr(tree, 'data-settings-back').length, 0);
    assert.ok(html(props).startsWith('<div data-settings-menu="true"><div data-settings-profile-card='));
    assert.doesNotMatch(MENU, /#064e3b\]? text-white|pb-\[52px\]|-mt-\[38px\]/);
    assert.doesNotMatch(VIEW, /bg-\[#f7f3e8\]|max-w-\[420px\]/);
    assert.match(VIEW, /<div data-settings-screen className="text-\[#1c1917\]">/);
  });

  test('cards use the main area\'s 12px side margins (no extra side margin or padding)', () => {
    assert.doesNotMatch(MENU, /mx-3\.5|m-3\.5/);
    const layout = read('src/components/layout/MainLayout.tsx');
    assert.match(layout, /: app\.view === 'settings'\s*\/\/[^\n]*\n\s*\? 'max-w-6xl px-3 sm:px-6 pt-0 pb-20 min-h-screen overflow-y-auto'/);
  });
});

describe('every row opens its page, and the page goes back to the list', () => {
  // 'admin' opens from its own row, shown to admins only (tests/admin-stage4.test.ts).
  const pages = (Object.keys(SETTINGS_PAGE_TITLES) as Exclude<SettingsPageId, 'main'>[]).filter((p) => p !== 'admin');

  test('inner page bar: flat, edge to edge under the app bar, back arrow and title', () => {
    const tree = SettingsSubPage({ page: 'frames', onBack: () => {}, children: null });
    const bar = byAttr(tree, 'data-settings-top')[0];
    assert.match(bar.props.className, /-mx-3 sm:-mx-6 bg-white border-b/);
    assert.doesNotMatch(bar.props.className, /rounded|#064e3b/);
  });

  test('the inner pages', () => {
    assert.deepEqual(pages, ['profile', 'password', 'blocked', 'myReports', 'avatar', 'frames', 'certificates', 'fontSettings', 'notifications']);
  });

  for (const page of pages) {
    test(page, () => {
      // A tiny state like SettingsView's: the list, then the page, then back.
      let current: SettingsPageId = 'main';
      const { props } = makeProps({ onOpenPage: (next) => { current = next; } });
      // The picture page opens from the picture; every other page from its row.
      const opener = page === 'avatar'
        ? byAttr(SettingsMenu(props), 'data-settings-avatar')[0]
        : byAttr(SettingsMenu(props), 'data-settings-row', page)[0];
      opener.props.onClick();
      assert.equal(current, page);

      const sub = React.createElement(SettingsSubPage, { page, onBack: () => { current = 'main'; }, children: 'content' });
      const out = renderToStaticMarkup(sub);
      assert.ok(out.includes(SETTINGS_PAGE_TITLES[page]), 'title');
      assert.ok(out.includes('content'), 'content');
      byAttr(SettingsSubPage({ page, onBack: () => { current = 'main'; }, children: null }), 'data-settings-back')[0].props.onClick();
      assert.equal(current, 'main');

      // SettingsView shows that page only, with back to the list.
      assert.match(
        VIEW,
        new RegExp(`\\{page === '${page}' && \\(\\s*<SettingsSubPage[\\s\\S]{0,120}?page="${page}"[\\s\\S]{0,120}?onBack=\\{\\(\\) => openPage\\('main'\\)\\}`),
      );
    });
  }

  test('SettingsView wires the rows to its page state', () => {
    assert.match(VIEW, /const \[page, setPage\] = useState<SettingsPageId>\('main'\);/);
    assert.match(VIEW, /\{page === 'main' && \(\s*<SettingsMenu/);
    assert.match(VIEW, /onOpenPage=\{openPage\}/);
  });

  test('the pages hold the old sections, open (no folding)', () => {
    assert.doesNotMatch(VIEW, /openSections|toggleSection/);
    const section = (page: string) => VIEW.slice(VIEW.indexOf(`<SettingsSubPage page="${page}"`), VIEW.indexOf('</SettingsSubPage>', VIEW.indexOf(`<SettingsSubPage page="${page}"`)));
    assert.match(section('profile'), /<form onSubmit=\{handleSaveProfileClick\}/);
    assert.match(section('password'), /<form onSubmit=\{handleChangePassword\}/);
    assert.match(section('avatar'), /<AvatarPicker playerName=\{playerName\} embedded \/>/);
    for (const name of ['السيرة النبوية الذهبي', 'الأسئلة العامة الملكي', 'بدون إطار']) assert.ok(section('frames').includes(name), name);
    assert.match(section('certificates'), /<AchievementsMilestoneTracker/);
    // AvatarPicker embedded: the grid at once, no fold header.
    assert.match(read('src/components/Settings/AvatarPicker.tsx'), /if \(embedded\) return body;/);
  });
});

describe('administration', () => {
  test('no admin row for a player who is not an admin', () => {
    const { props } = makeProps({ showAdminRow: false });
    assert.ok(!rowIds(props).includes('admin'));
    const out = html(props);
    for (const word of ['لوحة الإدارة', 'الأدمن', 'إدارة النظام']) assert.ok(!out.includes(word), word);
  });

  test('the admin row for an admin session opens the admin screen', () => {
    const { props, calls } = makeProps({ showAdminRow: true });
    assert.deepEqual(rowIds(props).slice(11, 17), ['notifications', 'guide', 'install', 'rate', 'whatsNew', 'admin']);
    assert.ok(html(props).includes('لوحة الإدارة'));
    byAttr(SettingsMenu(props), 'data-settings-row', 'admin')[0].props.onClick();
    assert.deepEqual(calls, ['admin']);
  });

  test('SettingsView: the row follows the server status (stage 4), and no admin box for everyone', () => {
    assert.match(VIEW, /const hasAdminSession = adminStatus\?\.admin === true;/);
    assert.match(VIEW, /showAdminRow=\{hasAdminSession\}/);
    assert.match(VIEW, /onOpenAdmin=\{handleAdminAccessClick\}/);
    for (const word of ['إدارة النظام', 'الدخول لواجهة الأدمن', 'إصدار التطبيق v2.5']) assert.ok(!VIEW.includes(word), word);
  });
});

describe('logout and account deletion keep their handlers', () => {
  test('rows call them, with no arrow', () => {
    const { props, calls } = makeProps();
    const tree = SettingsMenu(props);
    byAttr(tree, 'data-settings-row', 'logout')[0].props.onClick();
    byAttr(tree, 'data-settings-row', 'delete')[0].props.onClick();
    assert.deepEqual(calls, ['logout', 'delete']);
    const out = html(props);
    assert.ok(out.includes('تسجيل الخروج') && out.includes('حذف الحساب نهائياً'));
  });

  test('SettingsView passes the logout handler and opens the password window for deletion', () => {
    assert.match(VIEW, /onLogout=\{handleLogoutClick\}/);
    assert.match(VIEW, /onDeleteAccount=\{openDeleteAccountModal\}/);
    assert.match(VIEW, /const openDeleteAccountModal = \(\) => \{\s*setDeletePasswordInput\(''\);\s*setDeleteAccountError\(null\);\s*setShowDeleteAccountModal\(true\);\s*\};/);
    assert.match(VIEW, /<form onSubmit=\{handleDeleteAccount\}/);
  });

  test('privacy and terms open the same window as before', () => {
    const { props, calls } = makeProps();
    const tree = SettingsMenu(props);
    byAttr(tree, 'data-settings-row', 'privacy')[0].props.onClick();
    byAttr(tree, 'data-settings-row', 'terms')[0].props.onClick();
    assert.deepEqual(calls, ['privacy', 'terms']);
    assert.match(VIEW, /onOpenPrivacy=\{\(\) => onOpenPrivacyPolicy\?\.\('privacy'\)\}/);
    assert.match(VIEW, /onOpenTerms=\{\(\) => onOpenPrivacyPolicy\?\.\('terms'\)\}/);
  });
});

describe('notifications page and switches', () => {
  test('notifications row in main settings opens the notifications inner page', () => {
    const { props, calls } = makeProps();
    const row = byAttr(SettingsMenu(props), 'data-settings-row', 'notifications')[0];
    row.props.onClick();
    assert.deepEqual(calls, ['open:notifications']);
  });

  test('on when granted, off otherwise; tapping calls the toggle inside the notifications page', () => {
    for (const granted of [true, false]) {
      let toggled = false;
      const pageEl = React.createElement(NotificationsSettingsPage, {
        granted,
        loading: false,
        hint: null,
        onToggle: () => { toggled = true; },
        adhkarEnabled: true,
        occasionsEnabled: true,
        onToggleAdhkar: () => {},
        onToggleOccasions: () => {},
      });
      const sw = byAttr(pageEl, 'data-settings-row', 'notifications')[0];
      assert.equal(sw.props.role, 'switch');
      assert.equal(sw.props['aria-checked'], granted);
      sw.props.onClick();
      assert.equal(toggled, true);
    }
  });

  test('disabled while loading', () => {
    const rowEl = SettingsNotificationsRow({ granted: false, loading: true, hint: null, onToggle: () => {} });
    const sw = byAttr(rowEl, 'data-settings-row', 'notifications')[0];
    assert.equal(sw.props.disabled, true);
    assert.ok(renderToStaticMarkup(rowEl).includes('جاري التحديث...'));
  });

  test('the small line under the row', () => {
    const withHint = renderToStaticMarkup(
      React.createElement(SettingsNotificationsRow, { granted: false, loading: false, hint: SETTINGS_IPHONE_PUSH_HINT, onToggle: () => {} })
    );
    assert.ok(withHint.includes('Add to Home Screen'));
    const noHint = renderToStaticMarkup(
      React.createElement(SettingsNotificationsRow, { granted: false, loading: false, hint: null, onToggle: () => {} })
    );
    assert.ok(!noHint.includes('data-settings-push-hint'));
  });

  test('SettingsView: turning off notifications disables and unregisters this device; turning on re-enables', () => {
    const block = VIEW.slice(VIEW.indexOf('const handleNotificationsToggle'), VIEW.indexOf('const openDeleteAccountModal'));
    assert.match(block, /if \(isPushGranted\) \{\s*await disablePushNotifications\(\);/);
    assert.match(block, /updatePreference\(\{ notificationsEnabled: false \}\);/);
    assert.match(block, /window\.AndroidBridge\?\.requestNotificationPermission\) \{\s*window\.AndroidBridge\.requestNotificationPermission\(\);\s*\} else \{\s*await requestPushPermission\(\);\s*\}/);
    assert.equal(SETTINGS_PUSH_OFF_HINT, 'تم إيقاف الإشعارات وإلغاء تسجيل هذا الجهاز');
    assert.match(VIEW, /const isPushGranted = pushPermission === 'granted' && notificationsEnabled && prefs\.notificationsEnabled !== false;/);
    assert.match(VIEW, /pushLoading=\{isPushLoading\}/);
    const notifHook = read('src/hooks/usePushNotifications.ts');
    assert.match(notifHook, /action=unregister-token/);
    assert.match(notifHook, /unregisterFCMToken/);
    const notifApi = read('api/notifications.ts');
    assert.match(notifApi, /action === 'unregister-token'/);
  });
});

describe('user preferences, one-tap copy, install, and rate controls', () => {
  test('one-tap copy uniqueId button triggers copy callback and reflects copied status', () => {
    const { props, calls } = makeProps({ idCopied: false });
    const tree = SettingsMenu(props);
    const copyBtn = byAttr(tree, 'data-settings-copy-id')[0];
    assert.equal(copyBtn.type, 'button');
    assert.equal(copyBtn.props['aria-label'], 'نسخ معرف اللاعب');
    copyBtn.props.onClick();
    assert.deepEqual(calls, ['copy-id']);

    const copiedHtml = html(makeProps({ idCopied: true }).props);
    assert.ok(copiedHtml.includes('تم النسخ'));
    assert.ok(copiedHtml.includes('تم نسخ معرف اللاعب'));
  });

  test('appearance and privacy switches toggle and update aria-checked state', () => {
    for (const [rowId, propKey, callName] of [
      ['darkMode', 'darkMode', 'toggle-dark'],
      ['dailyAyah', 'showDailyAyah', 'toggle-ayah'],
      ['receiveInvites', 'receiveInvites', 'toggle-invites'],
      ['showOnlineStatus', 'showOnlineStatus', 'toggle-online'],
    ] as const) {
      for (const flag of [true, false]) {
        const { props, calls } = makeProps({ [propKey]: flag });
        const sw = byAttr(SettingsMenu(props), 'data-settings-row', rowId)[0];
        assert.equal(sw.props.role, 'switch');
        assert.equal(sw.props['aria-checked'], flag);
        sw.props.onClick();
        assert.deepEqual(calls, [callName]);
      }
    }
  });

  test('font settings row opens fontSettings page and FontSettingsPage applies instantly with previews inside font rows and reset button in top bar', () => {
    assert.deepEqual(FONT_SIZE_LABELS.map((o) => o.label), ['صغير', 'متوسط', 'كبير']);
    assert.deepEqual(FONT_WEIGHT_OPTIONS.map((o) => o.label), ['عادي', 'غامق']);
    assert.deepEqual(
      FONT_FAMILY_OPTIONS.map((f) => f.name),
      ['Tajawal', 'Almarai', 'IBM Plex Sans Arabic', 'Cairo', 'Readex Pro', 'Alexandria'],
    );

    const { props, calls } = makeProps({ fontSize: 'large', fontFamily: 'cairo', fontWeight: 'bold' });
    const tree = SettingsMenu(props);
    const fontRow = byAttr(tree, 'data-settings-row', 'fontSettings')[0];
    fontRow.props.onClick();
    assert.deepEqual(calls, ['open:fontSettings']);

    const menuHtml = html(props);
    assert.ok(menuHtml.includes('Cairo · كبير · غامق'));

    const pageMarkup = renderToStaticMarkup(
      React.createElement(FontSettingsPage, {
        fontFamily: 'almarai',
        fontSize: 'medium',
        fontWeight: 'bold',
        onChange: () => {},
      }),
    );
    assert.doesNotMatch(pageMarkup, /data-font-preview-card/);
    assert.doesNotMatch(pageMarkup, /data-font-confirm-btn/);
    assert.match(pageMarkup, /حجم الخط/);
    assert.match(pageMarkup, /عرض الخط/);
    assert.match(pageMarkup, /نوع الخط/);
    assert.match(pageMarkup, /Almarai/);
    assert.match(pageMarkup, /IBM Plex Sans Arabic/);
    assert.match(pageMarkup, /Cairo/);
    assert.match(pageMarkup, /Readex Pro/);
    assert.match(pageMarkup, /Alexandria/);
    assert.match(pageMarkup, /سبحان الله وبحمده/);
    assert.match(VIEW, /data-font-reset-btn/);
    assert.doesNotMatch(
      read('src/components/Settings/FontSettingsPage.tsx'),
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u,
    );

    const indexHtml = read('index.html');
    const css = read('src/index.css');
    for (const familyQuery of ['Almarai', 'IBM+Plex+Sans+Arabic', 'Cairo', 'Readex+Pro', 'Alexandria']) {
      assert.ok(indexHtml.includes(familyQuery), `index.html loads ${familyQuery}`);
      assert.ok(css.includes(familyQuery), `index.css imports ${familyQuery}`);
    }
    for (const id of ['almarai', 'ibm-plex', 'cairo', 'readex-pro', 'alexandria']) {
      assert.ok(css.includes(`data-font-family='${id}'`), `index.css defines ${id}`);
    }
    assert.ok(css.includes("data-font-weight='bold'"), 'index.css supports bold fontWeight');
  });

  test('install and rate rows trigger their handlers', () => {
    const { props, calls } = makeProps();
    const tree = SettingsMenu(props);
    byAttr(tree, 'data-settings-row', 'install')[0].props.onClick();
    byAttr(tree, 'data-settings-row', 'rate')[0].props.onClick();
    assert.deepEqual(calls, ['install', 'rate']);
  });

  test('normalizeUserPreferences defaults and privacy/daily ayah predicates', () => {
    const def = normalizeUserPreferences(undefined);
    assert.equal(def.darkMode, false);
    assert.equal(def.fontSize, 'medium');
    assert.equal(def.fontFamily, 'tajawal');
    assert.equal(def.fontWeight, 'normal');
    assert.equal(shouldAcceptIncomingInvite(def), true);
    assert.equal(shouldBroadcastPresence(def), true);
    assert.equal(shouldShowDailyAyah(def), true);

    const custom = normalizeUserPreferences({
      darkMode: true,
      fontSize: 'large',
      fontFamily: 'ibm-plex',
      fontWeight: 'bold',
      receiveInvites: false,
      showOnlineStatus: false,
      showDailyAyah: false,
    });
    assert.equal(custom.darkMode, true);
    assert.equal(custom.fontSize, 'large');
    assert.equal(custom.fontFamily, 'ibm-plex');
    assert.equal(custom.fontWeight, 'bold');
    assert.equal(shouldAcceptIncomingInvite(custom), false);
    assert.equal(shouldBroadcastPresence(custom), false);
    assert.equal(shouldShowDailyAyah(custom), false);
    assert.equal(normalizeUserPreferences({ fontSize: 'giant', fontFamily: 'unknown', fontWeight: 'thin' }).fontSize, 'medium');
    assert.equal(normalizeUserPreferences({ fontFamily: 'unknown' }).fontFamily, 'tajawal');
    assert.equal(normalizeUserPreferences({ fontWeight: 'thin' }).fontWeight, 'normal');

    const fakeRoot = { dataset: {} as Record<string, string>, classList: { toggle: () => {} } } as any;
    applyDocumentPreferences(custom, fakeRoot, null);
    assert.equal(fakeRoot.dataset.fontSize, 'large');
    assert.equal(fakeRoot.dataset.fontFamily, 'ibm-plex');
    assert.equal(fakeRoot.dataset.fontWeight, 'bold');
  });
  test('install, rate, delete, logout, and username modals portal to document.body at foreground z-9999 centered in viewport', () => {
    assert.match(VIEW, /createPortal\([\s\S]*data-settings-username-modal[\s\S]*z-\[9999\][\s\S]*document\.body/);
    assert.match(VIEW, /createPortal\([\s\S]*data-settings-logout-modal[\s\S]*z-\[9999\][\s\S]*document\.body/);
    assert.match(VIEW, /createPortal\([\s\S]*data-settings-delete-modal[\s\S]*z-\[9999\][\s\S]*document\.body/);
    assert.match(VIEW, /createPortal\([\s\S]*data-settings-install-modal[\s\S]*z-\[9999\][\s\S]*document\.body/);
    assert.match(VIEW, /data-settings-rate-modal[\s\S]*z-\[9999\]/);
  });

  test('logout button opens confirmation modal before executing logout', () => {
    assert.match(VIEW, /const handleLogoutClick = \(\) => \{\s*setShowLogoutConfirmModal\(true\);\s*\};/);
    assert.match(VIEW, /هل أنت متأكد من تسجيل الخروج؟/);
    assert.match(VIEW, /data-settings-logout-confirm/);
    assert.match(VIEW, /onClick=\{executeLogout\}/);
  });

  test('StreakModal matches Settings design language, the daily gift its ticket, without emojis', () => {
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{2713}\u{2714}\u{FE0F}]/u;
    for (const file of ['src/components/StreakModal.tsx', 'src/components/DailyMysteryBox.tsx']) {
      const src = read(file);
      assert.doesNotMatch(src, EMOJI, file);
      assert.match(src, /createPortal\([\s\S]*z-\[9999\][\s\S]*document\.body/, file);
    }
    const streak = read('src/components/StreakModal.tsx');
    assert.match(streak, /bg-\[#faf8f2\]/);
    assert.match(streak, /border-\[#e7e0cc\]/);
    assert.match(streak, /bg-\[#064e3b\]/);
    assert.match(streak, /<StreakRing small/);
    assert.match(streak, /<StreakWeek streak=/);
    const gift = read('src/components/DailyMysteryBox.tsx');
    assert.match(gift, /<GiftTicket/);
    for (const f of ['GiftTicket', 'GiftCard']) assert.doesNotMatch(read(`src/components/home/${f}.tsx`), EMOJI, f);

    const gp = read('src/components/GooglePlayTesterModal.tsx');
    assert.doesNotMatch(gp, EMOJI, 'GooglePlayTesterModal');
    assert.match(gp, /createPortal\([\s\S]*data-google-play-modal[\s\S]*z-\[9999\][\s\S]*document\.body/);
    assert.match(gp, /data-google-play-button/);
    assert.match(gp, /bg-\[#faf8f2\]/);
    assert.match(gp, /border-\[#e7e0cc\]/);
    assert.match(gp, /bg-\[#064e3b\]/);
  });

  test('rate modal shows saved rating/note on reopen, resets only on "إعادة تقييم", and preserves old rating if closed', () => {
    assert.match(VIEW, /setRatingInput\(hasSavedRating \? prefs\.appRating! : 0\)/);
    assert.match(VIEW, /setRatingNote\(hasSavedRating \? \(prefs\.appRatingNote \?\? ''\) : ''\)/);
    assert.match(VIEW, /const handleStartReRate = \(\) => \{\s*setIsEditingRating\(true\);\s*setRatingInput\(0\);\s*setRatingNote\(''\);\s*setRatingError\(null\);\s*\};/);
    assert.match(VIEW, /data-settings-rate-reset/);
    assert.match(VIEW, /إعادة تقييم/);
    assert.match(VIEW, /prefs\.appRating \? 'تأكيد التقييم' : 'إرسال التقييم'/);
    assert.doesNotMatch(VIEW, /prefs\.appRating \?\? 5/);
    const submitBlock = VIEW.slice(VIEW.indexOf('const handleSubmitRating'), VIEW.indexOf('const installRowSub'));
    assert.match(submitBlock, /if \(ratingInput < 1\) return;/);
    assert.match(submitBlock, /applyAppRating\(prev, ratingInput, ratingNote\)/);
    assert.match(submitBlock, /setShowRateModal\(false\)/);
    assert.match(VIEW, /disabled=\{ratingInput < 1\}/);

    const first = applyAppRating(undefined, 5, 'ممتاز');
    assert.equal(first.appRating, 5);
    assert.equal(first.appRatingNote, 'ممتاز');

    // Re-rating replaces previous rating so only the last rating counts
    const updated = applyAppRating(first, 3, 'جيد بعد التحديث');
    assert.equal(updated.appRating, 3);
    assert.equal(updated.appRatingNote, 'جيد بعد التحديث');

    // Selecting 0 stars leaves previous rating intact
    const ignoredZero = applyAppRating(updated, 0, '');
    assert.equal(ignoredZero.appRating, 3);
  });
});

describe('no emoji in the settings screen', () => {
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{2713}\u{2714}\u{FE0F}]/u;
  for (const f of [
    'src/components/Settings/SettingsView.tsx',
    'src/components/Settings/SettingsMenu.tsx',
    'src/components/Settings/AvatarPicker.tsx',
    'src/components/AchievementsMilestoneTracker.tsx',
  ]) {
    test(f, () => {
      const lines = read(f).split('\n').filter((l) => EMOJI.test(l));
      assert.deepEqual(lines, []);
    });
  }

  test('achievements list: a lucide icon for every achievement, not the emoji field', () => {
    const tracker = read('src/components/AchievementsMilestoneTracker.tsx');
    assert.doesNotMatch(tracker, /\{milestone\.icon\}/);
    const ids = [...read('src/services/milestoneProgressService.ts').matchAll(/^\s{4}id: '([a-z0-9_]+)',/gm)].map((m) => m[1]);
    assert.equal(ids.length, 11);
    for (const id of ids) assert.match(tracker, new RegExp(`^  ${id}: \\{ Icon: [A-Z][A-Za-z]+, bg: '#[0-9a-f]{6}', fg: '#[0-9a-f]{6}' \\},$`, 'm'), id);
  });

  test('certificate window buttons (opened from the achievements page)', () => {
    for (const f of ['src/components/CertificateModal.tsx', 'src/components/ChallengeCertificate.tsx']) {
      const labels = [...read(f).matchAll(/<span>([^<]*)<\/span>|title="([^"]*)"/g)].map((m) => m[1] ?? m[2]).join('\n');
      assert.doesNotMatch(labels, EMOJI, f);
    }
  });

  test('the old emoji became lucide icons', () => {
    assert.match(VIEW, /<Award className="w-3\.5 h-3\.5 text-amber-500 shrink-0" \/>/);
    assert.match(VIEW, /<Gem className="w-3\.5 h-3\.5 text-blue-500 shrink-0" \/>/);
  });
});

describe('frames page: compact cards, same lock / unlock / choose logic', () => {
  const frames = VIEW.slice(VIEW.indexOf('<SettingsSubPage page="frames"'), VIEW.indexOf('</SettingsSubPage>', VIEW.indexOf('<SettingsSubPage page="frames"')));

  test('three compact cards: 64px picture, one-line title and description', () => {
    for (const id of ['seerah', 'general', 'none']) assert.ok(frames.includes(`data-frame-card="${id}"`), id);
    assert.equal(frames.split('w-16 h-16').length - 1, 3);
    assert.equal(frames.split('w-24 h-24').length - 1, 0);
    assert.equal((frames.match(/<p className="text-\[11px\] text-slate-500 font-medium mt-0\.5 truncate">/g) || []).length, 3);
    assert.ok(!frames.includes('لون الاسم'));
  });

  test('the same conditions and calls as before', () => {
    for (const rule of [
      "activeFrame === 'seerah' ?", 'isSeerahUnlocked ?', "onSelectFrame?.('seerah')", "onStartQuizCategory ? onStartQuizCategory('seerah') : onBackToHome()",
      "activeFrame === 'general' ?", 'isGeneralUnlocked ?', "onSelectFrame?.('general')", "onStartQuizCategory ? onStartQuizCategory('general') : onBackToHome()",
      "!activeFrame || activeFrame === 'none' ?", 'onSelectFrame?.(null)', '{!isSeerahUnlocked && (', '{!isGeneralUnlocked && (',
    ]) assert.ok(frames.includes(rule), rule);
  });
});

describe('achievements page: compact, display only', () => {
  const tracker = read('src/components/AchievementsMilestoneTracker.tsx');
  const certs = VIEW.slice(VIEW.indexOf('<SettingsSubPage page="certificates"'), VIEW.indexOf('</SettingsSubPage>', VIEW.indexOf('<SettingsSubPage page="certificates"')));

  test('same settings rules: flat bar, no inner panel, its own white cards', () => {
    assert.match(certs, /<SettingsSubPage page="certificates" onBack=\{\(\) => openPage\('main'\)\} bare>/);
    assert.doesNotMatch(certs, /bg-slate-50|p-4 sm:p-6/);
    const tree = SettingsSubPage({ page: 'certificates', onBack: () => {}, children: null, bare: true });
    assert.equal(byAttr(tree, 'data-settings-top').length, 1);
    assert.ok(!renderToStaticMarkup(React.createElement(SettingsSubPage, { page: 'certificates', onBack: () => {}, children: 'x', bare: true })).includes('bg-white rounded-2xl border-[0.5px]'));
    assert.doesNotMatch(tracker, /from-amber-500\/10|rounded-3xl|max-w-sm/);
  });

  test('no floating "دليل" chip: the topic is in the full guide of the «دليل متين» row', () => {
    assert.doesNotMatch(certs, /GuideButton/);
    assert.match(VIEW, /<GuideModal isOpen=\{isGuideOpen\} topicId=\{guideTopic\} onClose=\{\(\) => \{ setIsGuideOpen\(false\); setGuideTopic\(undefined\); \}\} \/>/);
  });

  test('summary: one row, the percent once, one thin bar', () => {
    const summary = tracker.slice(tracker.indexOf('data-achievements-summary'), tracker.indexOf('data-milestone-card'));
    for (const text of ['شهاداتي', 'توثيق رسمي', 'المكتملة', 'نسبة الختم']) assert.ok(summary.includes(text), text);
    assert.equal(summary.split('{completionPercent}%').length - 1, 2, 'once as text, once as the bar width');
    assert.equal(summary.split('h-1.5').length - 1, 1);
    assert.ok(!tracker.includes('التقدم نحو إتمام جميع المسابقات'));
  });

  test('cards: 44px icon circle, two-line title, small scope, small status, bar and count in one row', () => {
    for (const rule of [
      'w-11 h-11 rounded-full', 'line-clamp-2', '{milestone.scope}', '<span>مكتمل</span>', '<span>قيد القفل</span>',
      '{currentProgress}/{milestone.target}', 'const isUnlocked = milestone.isCompleted;', 'const percent = milestone.percent;',
    ]) assert.ok(tracker.includes(rule), rule);
  });

  test('a locked card has no grey button; a finished one keeps view and download', () => {
    assert.ok(!tracker.includes('يتطلب إكمال الإنجاز'));
    assert.match(tracker, /\{isUnlocked && \(\s*<button\s*type="button"\s*onClick=\{\(\) => handleOpenCertificate\(milestone\)\}/);
    assert.ok(tracker.includes('معاينة وتحميل الشهادة'));
  });

  test('the shown data (titles and scopes) has no emoji', () => {
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
    const service = read('src/services/milestoneProgressService.ts');
    const shown = [...service.matchAll(/^\s{4}(?:title|scope): '([^']*)',/gm)].map((m) => m[1]);
    assert.equal(shown.length, 22);
    for (const text of shown) assert.doesNotMatch(text, EMOJI, text);
  });
});
