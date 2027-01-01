/**
 * Admin stage 3, the dashboard side: the "الصلاحيات" section (src/components/Admin/AdminPermissionsPanel.tsx)
 * and what left AdminDashboard (invite codes, adding an admin directly).
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-stage3-ui.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AdminPermissionsPanel, {
  ActivationCodeView, LinkedAdminCard, CODE_ONCE_WARNING,
  adminStatus, cleanGrantUsername, formatRemaining, roleLabel, type LinkedAdmin
} from '../src/components/Admin/AdminPermissionsPanel.tsx';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const NOW = Date.parse('2026-12-12T10:00:00Z');

const linked = (over: Partial<LinkedAdmin> = {}): LinkedAdmin => ({
  adminId: 9, role: 'CO_FOUNDER', canManageUsers: true, playerUsername: 'test-player-2', playerName: 'لاعب اثنان',
  activated: false, revoked: false, ...over
});

describe('helpers', () => {
  test('username: @ and spaces dropped', () => {
    assert.equal(cleanGrantUsername('  @@Test-Player-2 '), 'Test-Player-2');
    assert.equal(cleanGrantUsername('@'), '');
  });
  test('role and status labels', () => {
    assert.equal(roleLabel('FOUNDER'), 'المؤسس');
    assert.equal(roleLabel('CO_FOUNDER'), 'مساعد مؤسس');
    assert.equal(roleLabel('ADMIN'), 'مشرف');
    assert.equal(adminStatus({ activated: true, revoked: true }), 'revoked');
    assert.equal(adminStatus({ activated: true, revoked: false }), 'active');
    assert.equal(adminStatus({ activated: false, revoked: false }), 'pending');
  });
  test('time left on a code', () => {
    assert.equal(formatRemaining(new Date(NOW + (23 * 60 + 5) * 60000).toISOString(), NOW), 'ينتهي خلال 23 ساعة و5 دقيقة');
    assert.equal(formatRemaining(new Date(NOW + 3 * 3600000).toISOString(), NOW), 'ينتهي خلال 3 ساعة');
    assert.equal(formatRemaining(new Date(NOW + 20000).toISOString(), NOW), 'ينتهي خلال أقل من دقيقة');
    assert.equal(formatRemaining(new Date(NOW - 1).toISOString(), NOW), null);
    assert.equal(formatRemaining(undefined, NOW), null);
  });
});

describe('linked admin card', () => {
  test('pending: name, @username, role, time left, three actions', () => {
    const h = html(React.createElement(LinkedAdminCard, { admin: linked({ activationExpiresAt: new Date(NOW + 2 * 3600000).toISOString() }), now: NOW }));
    const t = text(h);
    assert.match(t, /لاعب اثنان/);
    assert.match(t, /@test-player-2/);
    assert.match(t, /مساعد مؤسس/);
    assert.match(t, /بانتظار التفعيل · ينتهي خلال 2 ساعة/);
    assert.match(t, /إدارة المستخدمين/);
    for (const a of ['edit', 'revoke', 'reactivate', 'delete']) assert.match(h, new RegExp(`data-action="${a}"`));
  });
  test('pending with an expired code says so', () => {
    assert.match(text(html(React.createElement(LinkedAdminCard, { admin: linked(), now: NOW }))), /انتهى الرمز/);
  });
  test('active and revoked', () => {
    assert.match(html(React.createElement(LinkedAdminCard, { admin: linked({ activated: true }) })), /data-status="active"/);
    const revoked = html(React.createElement(LinkedAdminCard, { admin: linked({ activated: true, revoked: true }) }));
    assert.match(revoked, /data-status="revoked"/);
    assert.doesNotMatch(revoked, /data-action="edit"|data-action="revoke"/);
    assert.match(revoked, /data-action="reactivate"/);
    assert.match(revoked, /data-action="delete"/);
  });
  test('a new code is offered after a revoke, not to a working or a paused admin', () => {
    const card = (over: any) => html(React.createElement(LinkedAdminCard, { admin: linked({ activated: true, ...over }) }));
    const actions = (h: string) => [...h.matchAll(/data-action="([a-z]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(actions(card({})), ['delete', 'edit', 'pause', 'revoke']);
    assert.deepEqual(actions(card({ revoked: true, paused: true })), ['delete', 'resume', 'revoke']);
    assert.deepEqual(actions(card({ revoked: true })), ['delete', 'reactivate']);
    assert.match(card({ revoked: true, paused: true }), /data-status="paused"/);
  });
  test('the founder: no buttons, no status', () => {
    const h = html(React.createElement(LinkedAdminCard, { admin: linked({ role: 'FOUNDER', activated: true }) }));
    assert.doesNotMatch(h, /data-action=/);
    assert.doesNotMatch(h, /data-status=/);
    assert.match(text(h), /المؤسس/);
    const badgeH = html(React.createElement(LinkedAdminCard, { admin: linked({ canAddAdmins: true, activated: true }) }));
    assert.match(badgeH, /data-add-admins-badge/);
    const ro = html(React.createElement(LinkedAdminCard, { admin: linked({ role: 'ADMIN', activated: true }), readOnly: true }));
    assert.doesNotMatch(ro, /data-action=/);
  });
  test('delegated co-founder view locks role to ADMIN only', () => {
    const h = html(React.createElement(AdminPermissionsPanel, { token: 't', isFounder: false }));
    assert.match(h, /data-locked-role-admin/);
    assert.match(text(h), /مشرف فقط/);
    assert.doesNotMatch(text(h), /مساعد مؤسس/);
  });
});

describe('one-time code window', () => {
  const info = { title: 'تم منح الصلاحية', playerLabel: '@test-player-2 · مساعد مؤسس', code: 'ABCD-EFGH', expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  test('the code large and monospace, copy, expiry and the warning', () => {
    const h = html(React.createElement(ActivationCodeView, { info, copied: false, onCopy: () => {}, onClose: () => {} }));
    assert.match(h, /data-code[^>]*class="[^"]*font-mono[^"]*text-3xl/);
    assert.match(h, />ABCD-EFGH</);
    const t = text(h);
    assert.match(t, /نسخ الرمز/);
    assert.match(t, /ينتهي خلال 23 ساعة/);
    assert.ok(t.includes(CODE_ONCE_WARNING));
    assert.equal(CODE_ONCE_WARNING, 'يظهر هذا الرمز مرة واحدة فقط. أرسله لصاحب الحساب بطريقة خاصة.');
  });
  test('after copy', () => {
    assert.match(text(html(React.createElement(ActivationCodeView, { info, copied: true, onCopy: () => {}, onClose: () => {} }))), /تم النسخ/);
  });
});

describe('the panel', () => {
  test('first paint: the grant form and a loading list; the switch is hidden for a plain admin', () => {
    const t = text(html(React.createElement(AdminPermissionsPanel, { token: 't' })));
    assert.match(t, /منح صلاحية إدارة للاعب/);
    assert.match(t, /اسم المستخدم/);
    assert.match(t, /مشرف/);
    assert.match(t, /مساعد مؤسس/);
    assert.match(t, /منح/);
    assert.match(t, /جاري تحميل المشرفين/);
    assert.doesNotMatch(t, /تعديل اللاعبين وحظرهم/);
  });

  test('source rules: no browser alert/confirm, no emoji, lucide icons, the server routes it calls', () => {
    const src = read('../src/components/Admin/AdminPermissionsPanel.tsx');
    assert.doesNotMatch(src, /\balert\(|\bconfirm\(|window\.prompt/);
    assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.match(src, /from 'lucide-react'/);
    for (const a of ['grant-admin', 'set-admin-permissions', 'revoke-admin', 'reactivate-admin', 'linked-admins']) assert.ok(src.includes(`'${a}'`), a);
    // The server's own message is shown as it is.
    assert.match(src, /data\.message/);
    // The code lives only in the window's state and is cleared when it closes.
    assert.match(src, /const closeCode = \(\) => \{\s*setCodeInfo\(null\)/);
  });
});

describe('the dashboard', () => {
  const dash = read('../src/components/Admin/AdminDashboard.tsx');
  test('invite codes and the direct add-admin form are gone', () => {
    assert.doesNotMatch(dash, /action=invite|action: 'invite'|inviteCodes|أكواد الدعوة|isInviteCodesModalOpen/);
    assert.doesNotMatch(dash, /handleAddAdmin|isAddAdminModalOpen|إضافة مشرف جديد|action: 'manage',\s*name:/);
  });
  test('no emoji anywhere in the dashboard (lucide icons instead)', () => {
    assert.doesNotMatch(dash, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}]/u);
  });
  test('the permissions section shows for founder and delegated co-founder (add-admins), with founder flag', () => {
    assert.match(dash, /\{canSeeAdminsTab && <AdminPermissionsPanel token=\{token\} isFounder=\{isCurrentUserFounder\} granter=/);
    assert.match(dash, /const canManageTestersTab = isCurrentUserFounder;/);
    assert.match(dash, /const canManageAppUpdateTab = isCurrentUserFounder;/);
    assert.match(dash, /const canSeeSystemSection = isCurrentUserFounder \|\| isCurrentUserCoFounder;/);
  });
  test('stage 6: the old admin list is gone (only the permissions panel)', () => {
    assert.doesNotMatch(dash, /action=manage|toggle-user-permission|change-password|handleDeleteAdmin|fetchAdmins/);
  });
  test('stage 6: the invite-code routes are gone', () => {
    const api = read('../api/admin.ts');
    assert.doesNotMatch(api, /handleInvite|admin_codes/);
  });
});
