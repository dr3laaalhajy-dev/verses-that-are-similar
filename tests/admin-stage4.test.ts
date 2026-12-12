/**
 * Admin stage 4: admin access from the player's own settings.
 *  - src/lib/adminAccess.ts (status, saved token check, code format, form checks, storage cleanup)
 *  - src/components/Settings/AdminAccessScreen.tsx (PIN / activation page)
 *  - the "لوحة الإدارة" row in SettingsMenu, and no admin link for everyone else.
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage4.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ADMIN_FORGOT_PIN, ADMIN_PIN_NOTE, ADMIN_STORAGE_KEYS, NOT_ADMIN,
  activationFormError, adminRowSubtitle, canUseSavedAdminToken, changePinFormError,
  clearStoredAdminSession, fetchPlayerAdminStatus, formatActivationCodeInput, isPlayerAdminToken, readTokenClaims
} from '../src/lib/adminAccess.ts';
import { AdminAccessScreen } from '../src/components/Settings/AdminAccessScreen.tsx';
import { SettingsMenu, SETTINGS_PAGE_TITLES } from '../src/components/Settings/SettingsMenu.tsx';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const NOW = Date.parse('2026-12-12T10:00:00Z');

/** An unsigned JWT-shaped token with these claims (only the claims are read on the client). */
function fakeToken(claims: Record<string, unknown>): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
}

function memoryStorage(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function menuProps(over: Record<string, unknown> = {}) {
  const noop = () => {};
  return {
    avatarId: null, name: 'لاعب', username: 'player', uniqueId: null,
    pushGranted: false, pushLoading: false, pushHint: null, showAdminRow: false,
    onOpenPage: noop, onToggleNotifications: noop, onOpenGuide: noop, onOpenAdmin: noop,
    onOpenPrivacy: noop, onOpenTerms: noop, onLogout: noop, onDeleteAccount: noop,
    ...over,
  } as any;
}

describe('the server status', () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  test('an admin: admin, role, activated', async () => {
    assert.deepEqual(await fetchPlayerAdminStatus(answer(200, { admin: true, role: 'CO_FOUNDER', activated: false })), { admin: true, role: 'CO_FOUNDER', activated: false });
  });
  test('quietly not an admin: 401, a server error, a network failure, an odd body', async () => {
    assert.deepEqual(await fetchPlayerAdminStatus(answer(401, { code: 'SESSION_INVALID' })), NOT_ADMIN);
    assert.deepEqual(await fetchPlayerAdminStatus(answer(500, {})), NOT_ADMIN);
    assert.deepEqual(await fetchPlayerAdminStatus((async () => { throw new TypeError('offline'); }) as any), NOT_ADMIN);
    assert.deepEqual(await fetchPlayerAdminStatus(answer(200, { admin: 'yes' })), NOT_ADMIN);
  });
  test('the request carries no Authorization of its own (the /api wrapper adds the player session)', async () => {
    let seen: any = 'unset';
    await fetchPlayerAdminStatus((async (_url: string, init?: RequestInit) => { seen = init; return new Response('{}'); }) as any);
    assert.equal(seen, undefined);
  });
});

describe('the "لوحة الإدارة" row', () => {
  test('shown only when the server says admin', () => {
    assert.doesNotMatch(renderToStaticMarkup(SettingsMenu(menuProps())), /data-settings-row="admin"/);
    const h = renderToStaticMarkup(SettingsMenu(menuProps({ showAdminRow: true, adminRowSub: adminRowSubtitle({ admin: true, activated: true }) })));
    assert.match(h, /data-settings-row="admin"/);
    assert.match(text(h), /لوحة الإدارة ادخل برمزك السري/);
  });
  test('the two subtitles', () => {
    assert.equal(adminRowSubtitle({ admin: true, activated: true }), 'ادخل برمزك السري');
    assert.equal(adminRowSubtitle({ admin: true, activated: false }), 'فعّل حسابك برمز التفعيل');
    assert.equal(SETTINGS_PAGE_TITLES.admin, 'لوحة الإدارة');
  });
  test('SettingsView: the row follows status.admin only, with the subtitle; asked again on opening', () => {
    const view = read('../src/components/Settings/SettingsView.tsx');
    assert.match(view, /const hasAdminSession = adminStatus\?\.admin === true;/);
    assert.match(view, /showAdminRow=\{hasAdminSession\}\s*adminRowSub=\{adminRowSubtitle\(adminStatus\)\}/);
    assert.match(view, /app\.refreshPlayerAdminStatus\?\.\(\);/);
    assert.doesNotMatch(view, /app\.adminToken && \(app\.adminRole \|\| app\.isSuperAdmin\)/);
  });
});

describe('the saved admin token', () => {
  const tok = (playerId: unknown, expSecondsFromNow: number) => fakeToken({ adminId: 5, playerId, role: 'FOUNDER', exp: Math.floor(NOW / 1000) + expSecondsFromNow });
  test('used directly only for the same player and before it expires', () => {
    assert.equal(canUseSavedAdminToken(tok(53, 3600), 53, NOW), true);
    assert.equal(canUseSavedAdminToken(tok(53, 3600), '53', NOW), true);
    assert.equal(canUseSavedAdminToken(tok(53, 3600), 60, NOW), false);
    assert.equal(canUseSavedAdminToken(tok(53, -1), 53, NOW), false);
    assert.equal(canUseSavedAdminToken(fakeToken({ adminId: 17, role: 'CO_FOUNDER', exp: NOW / 1000 + 99 }), 53, NOW), false, 'old admin token, no player');
    assert.equal(canUseSavedAdminToken('not-a-token', 53, NOW), false);
    assert.equal(canUseSavedAdminToken(tok(53, 3600), null, NOW), false);
  });
  test('claims, and "issued to a player"', () => {
    assert.equal(readTokenClaims(tok(53, 10))?.adminId, 5);
    assert.equal(isPlayerAdminToken(tok(53, 10)), true);
    assert.equal(isPlayerAdminToken(fakeToken({ adminId: 17 })), false);
    assert.equal(readTokenClaims(null), null);
  });
  test('cleared from storage: every admin key, nothing else (the login device id stays)', () => {
    const store = memoryStorage({ quran_player_name: 'x', matin_login_device: 'd' });
    for (const k of ADMIN_STORAGE_KEYS) store.setItem(k, '1');
    clearStoredAdminSession(store);
    for (const k of ADMIN_STORAGE_KEYS) assert.equal(store.getItem(k), null, k);
    assert.equal(store.getItem('quran_player_name'), 'x');
    assert.equal(store.getItem('matin_login_device'), 'd');
  });
  test('cleared on logout, deleted account, ended session, another player, and status admin:false', () => {
    const ctx = read('../src/contexts/AppContext.tsx');
    const reset = ctx.slice(ctx.indexOf('const resetPlayerState = useCallback('), ctx.indexOf('const handlePlayerLogout = useCallback('));
    assert.match(reset, /setPlayerAdminStatus\(null\);\s*clearAdminSession\(\);/);
    assert.match(ctx, /if \(!status\.admin && isPlayerAdminToken\(localStorage\.getItem\('quran_admin_token'\)\)\) clearAdminSession\(\);/);
    assert.match(ctx, /if \(claims\?\.playerId != null && String\(claims\.playerId\) !== String\(playerId\)\) clearAdminSession\(\);/);
    // Logout itself still wipes localStorage (keeping the login device id).
    assert.match(ctx, /resetPlayerState\(\);[\s\S]{0,600}clearLocalStorageKeepingLoginDevice\(\);/);
  });
});

describe('activation form', () => {
  test('the code is typed as XXXX-XXXX: capitals, dash added, nothing else kept', () => {
    assert.equal(formatActivationCodeInput('ab'), 'AB');
    assert.equal(formatActivationCodeInput('abcd'), 'ABCD');
    assert.equal(formatActivationCodeInput('abcde'), 'ABCD-E');
    assert.equal(formatActivationCodeInput('ab cd-ef/gh'), 'ABCD-EFGH');
    assert.equal(formatActivationCodeInput('ABCD-EFGH-XYZ'), 'ABCD-EFGH');
    assert.equal(formatActivationCodeInput('سلام12'), '12');
  });
  test('checks: full code, PIN of 6 or more, both PINs the same', () => {
    assert.equal(activationFormError('ABCD-EF', '123456', '123456'), 'اكتب رمز التفعيل كاملاً (8 خانات)');
    assert.equal(activationFormError('ABCD-EFGH', '12345', '12345'), 'الرمز السري يجب ألا يقل عن 6 خانات');
    assert.equal(activationFormError('ABCD-EFGH', '123456', '123457'), 'الرمزان السريان غير متطابقين');
    assert.equal(activationFormError('ABCD-EFGH', '123456', '123456'), null);
  });
  test('change PIN checks', () => {
    assert.equal(changePinFormError('', '123456', '123456'), 'اكتب الرمز السري الحالي');
    assert.equal(changePinFormError('old', '123', '123'), 'الرمز السري الجديد يجب ألا يقل عن 6 خانات');
    assert.equal(changePinFormError('old', '123456', '654321'), 'الرمزان السريان الجديدان غير متطابقين');
    assert.equal(changePinFormError('old', '123456', '123456'), null);
  });
});

describe('the access page', () => {
  const render = (props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(AdminAccessScreen, { onSignedIn: () => {}, ...props } as any));

  test('activated: PIN with an eye, "دخول", change PIN link, forgot line', () => {
    const h = render({ activated: true });
    assert.match(h, /data-admin-access="login"/);
    assert.match(h, /id="admin-pin" type="password"/);
    assert.match(h, /aria-label="إظهار الرمز"/);
    const t = text(h);
    assert.match(t, /دخول/);
    assert.match(t, /تغيير الرمز السري/);
    assert.ok(t.includes(ADMIN_FORGOT_PIN));
    assert.doesNotMatch(h, /admin-code/);
  });
  test('not activated: the code (LTR, XXXX-XXXX), new PIN and its confirmation, the note, "تفعيل"', () => {
    const h = render({ activated: false });
    assert.match(h, /data-admin-access="activate"/);
    assert.match(h, /id="admin-code"[^>]*dir="ltr"[^>]*placeholder="XXXX-XXXX"/);
    assert.match(h, /id="admin-new-pin"/);
    assert.match(h, /id="admin-confirm-pin"/);
    const t = text(h);
    assert.ok(t.includes(ADMIN_PIN_NOTE));
    assert.equal(ADMIN_PIN_NOTE, 'هذا الرمز السري خاص بلوحة الإدارة وليس كلمة مرور حسابك. احفظه جيداً.');
    assert.match(t, /تفعيل/);
  });
  test('after 429: the mm:ss countdown and the button disabled', () => {
    const h = render({ activated: true, initialLockedUntil: Date.now() + 9 * 60_000 + 41_000 });
    assert.match(h, /data-admin-locked/);
    assert.match(text(h), /محاولات كثيرة\. يمكنك المحاولة بعد 09:4[01]/);
    assert.match(h, /<button type="submit" disabled=""/);
  });
  test('wiring: the right actions, the device id, the shared countdown, no admin token sent', () => {
    const src = read('../src/components/Settings/AdminAccessScreen.tsx');
    for (const a of ["post('player-login'", "post('activate'", "post('change-pin'"]) assert.ok(src.includes(a), a);
    assert.match(src, /\.\.\.loginDeviceField\(\)/);
    assert.match(src, /from '\.\.\/\.\.\/lib\/loginCountdown'/);
    assert.doesNotMatch(src, /Authorization/);
    assert.doesNotMatch(src, /\balert\(|\bconfirm\(/);
  });
  test('success saves the token with the dashboard\'s own keys and opens it', () => {
    const view = read('../src/components/Settings/SettingsView.tsx');
    assert.match(view, /app\.handleAdminLogin\(\s*result\.token,/);
    assert.match(view, /if \(canUseSavedAdminToken\(saved, app\.playerId\)\) \{\s*openAdminDashboard\(\);/);
    assert.match(view, /openPage\('admin'\);/);
  });
});

describe('no admin link for everyone', () => {
  test('welcome, login and register: no admin button or link', () => {
    const gate = read('../src/components/auth/WelcomeGate.tsx');
    assert.ok(!gate.includes('دخول الإدارة'));
    assert.doesNotMatch(gate, /setView\('admin'\)|'\/admin'/);
  });
  test('the dead name check is gone from the router', () => {
    const r = read('../src/routes/AppRouter.tsx');
    assert.doesNotMatch(r, /canAccessAdmin|\['alaa', 'علاء'/);
  });
  test('stage 6: the old /admin login screen is gone', () => {
    assert.doesNotMatch(read('../src/App.tsx'), /<AdminLogin|AdminLogin'/);
  });
});

test('no emoji in the new files', () => {
  for (const f of ['../src/lib/adminAccess.ts', '../src/components/Settings/AdminAccessScreen.tsx', './admin-stage4.test.ts']) {
    assert.doesNotMatch(read(f), /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u, f);
  }
});
