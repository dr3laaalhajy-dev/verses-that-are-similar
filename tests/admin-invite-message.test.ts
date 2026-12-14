/**
 * Tests for automatic in-app inbox message when granting or reactivating an admin,
 * plus parsing, masking in NotificationAdmin, AdminInviteMessageModal rendering,
 * NotificationBell modal/redirect wiring, and zero-emoji checks.
 *
 *   node --import tsx --experimental-test-module-mocks --test tests/admin-invite-message.test.ts
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import bcrypt from 'bcryptjs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import {
  buildAdminInviteNotificationPayload,
  isAdminGrantNotificationText,
  maskAdminGrantCodeInBody,
  parseAdminGrantNotification,
} from '../src/lib/adminInviteMessage.ts';
import { getNotificationTargetRoute } from '../src/lib/notificationRouting.ts';
import { AdminInviteMessageModal } from '../src/components/AdminInviteMessageModal.tsx';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

type Row = Record<string, any>;

class FakeDb {
  tables: Record<string, Row[]> = {};
  nextId = 1000;
  dropOptionalNotifCols = false;
  from(t: string) {
    return new Query(this, t);
  }
  rows(t: string) {
    return (this.tables[t] ||= []);
  }
}

class Query {
  private filters: ((r: Row) => boolean)[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  private payload: any = null;
  private max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(c: string, v: any) { this.filters.push((r) => String(r[c]) === String(v)); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  not(c: string, _op: string, v: any) { this.filters.push((r) => (r[c] ?? null) !== v); return this; }
  in(c: string, vs: any[]) { const s = (vs || []).map(String); this.filters.push((r) => s.includes(String(r[c]))); return this; }
  ilike(c: string, p: string) {
    const re = new RegExp('^' + p.replace(/\\(.)/g, '$1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i');
    this.filters.push((r) => typeof r[c] === 'string' && re.test(r[c]));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.max = n; return this; }
  update(d: any) { this.op = 'update'; this.payload = d; return this; }
  insert(d: any) { this.op = 'insert'; this.payload = d; return this; }
  delete() { this.op = 'delete'; return this; }
  private run(): { data: Row[] | null; error: any } {
    const all = this.db.rows(this.table);
    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      if (this.table === 'notifications' && this.db.dropOptionalNotifCols) {
        for (const item of items) {
          if ('target_url' in item || 'sender_role' in item || 'sender_name' in item) {
            return { data: null, error: { code: 'PGRST204', message: 'column target_url does not exist' } };
          }
        }
      }
      const out: Row[] = [];
      for (const item of items) {
        const id = this.table === 'notifications' ? `n-${this.db.nextId++}` : this.db.nextId++;
        const row = { id, created_at: new Date().toISOString(), ...item };
        all.push(row);
        out.push({ ...row });
      }
      return { data: out, error: null };
    }
    const matched = all.filter((r) => this.filters.every((f) => f(r))).slice(0, this.max);
    if (this.op === 'update') matched.forEach((r) => Object.assign(r, this.payload));
    if (this.op === 'delete') this.db.tables[this.table] = all.filter((r) => !matched.includes(r));
    return { data: matched.map((r) => ({ ...r })), error: null };
  }
  async maybeSingle() { const r = this.run(); return { data: r.data?.[0] ?? null, error: r.error }; }
  async single() { const r = this.run(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: r.error ?? { message: 'no rows' } }; }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

let db = new FakeDb();
const proxyDb = { from: (t: string) => db.from(t) };
let adminHandler: any;

function mockRes() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; },
  };
}

before(async () => {
  const supaUrl = new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href;
  mock.module(supaUrl, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  adminHandler = (await import('../api/admin.ts')).default;
});

beforeEach(() => {
  db = new FakeDb();
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 86_400_000).toISOString();
  db.rows('players').push(
    { id: 53, username: 'alaa', name: 'Alaa', isBlocked: false },
    { id: 60, username: 'sara', name: 'سارة', isBlocked: false },
  );
  db.rows('player_sessions').push({
    id: 's1',
    player_id: 53,
    token_hash: sha('A'.repeat(43)),
    expires_at: later,
    revoked_at: null,
  });
  db.rows('admins').push({
    id: 5,
    username: 'alaa',
    name: 'Alaa',
    password: bcrypt.hashSync('founder-pin-1', 4),
    role: 'FOUNDER',
    isSuperAdmin: true,
    canManageUsers: true,
    player_id: 53,
    token_version: 0,
    activated_at: now,
    revoked_at: null,
  });
});

describe('admin invite message helpers', () => {
  test('builds Arabic message for ADMIN and CO_FOUNDER and parses code & role back', () => {
    const adminPayload = buildAdminInviteNotificationPayload({
      role: 'ADMIN',
      canManageUsers: false,
      activationCode: 'ABCD-EFGH',
      kind: 'grant',
    });
    assert.match(adminPayload.title, /تم منحك صلاحية مشرف/);
    assert.match(adminPayload.body, /من قبل الإدارة/);
    assert.match(adminPayload.body, /لوحة الإدارة/);
    assert.match(adminPayload.body, /رمز التفعيل: ABCD-EFGH/);
    assert.equal(adminPayload.target_url, '/settings?page=admin');

    const parsedAdmin = parseAdminGrantNotification(adminPayload);
    assert.deepEqual(parsedAdmin, {
      activationCode: 'ABCD-EFGH',
      roleTitle: 'مشرف',
      isReactivation: false,
      targetRoute: '/settings?page=admin',
    });

    const coPayload = buildAdminInviteNotificationPayload({
      role: 'CO_FOUNDER',
      canManageUsers: true,
      activationCode: 'WXYZ-2345',
      kind: 'grant',
    });
    assert.match(coPayload.title, /مساعد مؤسس/);
    const parsedCo = parseAdminGrantNotification(coPayload);
    assert.equal(parsedCo?.activationCode, 'WXYZ-2345');
    assert.equal(parsedCo?.roleTitle, 'مساعد مؤسس (مع صلاحية إدارة المستخدمين)');

    assert.equal(getNotificationTargetRoute({ id: 'n1', created_at: '', ...adminPayload }), '/settings?page=admin');
    assert.equal(isAdminGrantNotificationText({ title: 'إعلان عام', body: 'أهلا بكم' }), false);
    assert.equal(parseAdminGrantNotification({ title: 'إعلان عام', body: 'أهلا بكم' }), null);
  });

  test('masks activation codes when displayed in admin notification log', () => {
    const payload = buildAdminInviteNotificationPayload({
      role: 'ADMIN',
      activationCode: 'ABCD-EFGH',
      kind: 'grant',
    });
    const masked = maskAdminGrantCodeInBody(payload.body);
    assert.doesNotMatch(masked, /ABCD-EFGH/);
    assert.match(masked, /••••-••••/);
  });
});

describe('api/admin grant & reactivate sends inbox notification', () => {
  const founderToken = () => signAdminToken({ adminId: 5, role: 'FOUNDER', tv: 0 }, '1h');

  test('grant-admin inserts notification targeting granted player with code & role', async () => {
    const res = mockRes();
    await adminHandler({
      method: 'POST',
      query: { action: 'grant-admin' },
      headers: { authorization: `Bearer ${founderToken()}` },
      body: { username: '@sara', role: 'CO_FOUNDER', canManageUsers: true },
    } as any, res);

    assert.equal(res.statusCode, 201);
    const notifs = db.rows('notifications');
    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].receiver_id, '60');
    assert.equal(notifs[0].is_read, false);
    assert.equal(notifs[0].target_url, '/settings?page=admin');
    assert.match(notifs[0].title, /مساعد مؤسس/);
    assert.match(notifs[0].body, new RegExp(res.body.activationCode));
  });

  test('grant-admin falls back to core columns if target_url/sender columns do not exist in DB', async () => {
    db.dropOptionalNotifCols = true;
    const res = mockRes();
    await adminHandler({
      method: 'POST',
      query: { action: 'grant-admin' },
      headers: { authorization: `Bearer ${founderToken()}` },
      body: { username: 'sara', role: 'ADMIN', canManageUsers: false },
    } as any, res);

    assert.equal(res.statusCode, 201);
    const notifs = db.rows('notifications');
    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].receiver_id, '60');
    assert.equal(notifs[0].target_url, undefined);
    const parsed = parseAdminGrantNotification(notifs[0]);
    assert.equal(parsed?.activationCode, res.body.activationCode);
    assert.equal(parsed?.roleTitle, 'مشرف');
  });

  test('reactivate-admin sends a fresh reactivation code notification to the player', async () => {
    const grantRes = mockRes();
    await adminHandler({
      method: 'POST',
      query: { action: 'grant-admin' },
      headers: { authorization: `Bearer ${founderToken()}` },
      body: { username: 'sara', role: 'ADMIN', canManageUsers: false },
    } as any, grantRes);

    const reactivateRes = mockRes();
    await adminHandler({
      method: 'POST',
      query: { action: 'reactivate-admin' },
      headers: { authorization: `Bearer ${founderToken()}` },
      body: { adminId: grantRes.body.adminId },
    } as any, reactivateRes);

    assert.equal(reactivateRes.statusCode, 200);
    const notifs = db.rows('notifications');
    assert.equal(notifs.length, 2);
    assert.equal(notifs[1].receiver_id, '60');
    assert.match(notifs[1].title, /إعادة تفعيل صلاحية مشرف/);
    assert.match(notifs[1].body, new RegExp(reactivateRes.body.activationCode));
  });
});

describe('AdminInviteMessageModal and NotificationBell/Settings wiring', () => {
  test('AdminInviteMessageModal renders title, role, body, code, copy button, and admin link button', () => {
    const payload = buildAdminInviteNotificationPayload({
      role: 'ADMIN',
      activationCode: 'KLMN-7892',
      kind: 'grant',
    });
    const markup = renderToStaticMarkup(
      React.createElement(AdminInviteMessageModal, {
        isOpen: true,
        title: payload.title,
        body: payload.body,
        activationCode: 'KLMN-7892',
        roleTitle: 'مشرف',
        copied: false,
        onCopyCode: () => {},
        onGoToAdminPanel: () => {},
        onClose: () => {},
      })
    );
    const plain = text(markup);
    assert.match(markup, /data-admin-invite-modal/);
    assert.match(markup, /data-admin-invite-code[^>]*>KLMN-7892</);
    assert.match(markup, /data-admin-invite-copy/);
    assert.match(markup, /data-admin-invite-goto/);
    assert.match(plain, /تم منحك صلاحية مشرف/);
    assert.match(plain, /نسخ الرمز/);
    assert.match(plain, /التوجه إلى لوحة الإدارة/);

    const copiedMarkup = renderToStaticMarkup(
      React.createElement(AdminInviteMessageModal, {
        isOpen: true,
        title: payload.title,
        body: payload.body,
        activationCode: 'KLMN-7892',
        roleTitle: 'مشرف',
        copied: true,
        onCopyCode: () => {},
        onGoToAdminPanel: () => {},
        onClose: () => {},
      })
    );
    assert.match(text(copiedMarkup), /تم النسخ/);
  });

  test('NotificationBell opens modal on admin invite click and SettingsView handles page=admin deep link without emojis', () => {
    const bellSrc = read('../src/components/NotificationBell.tsx');
    const modalSrc = read('../src/components/AdminInviteMessageModal.tsx');
    const settingsSrc = read('../src/components/Settings/SettingsView.tsx');
    const permsSrc = read('../src/components/Admin/AdminPermissionsPanel.tsx');
    const emojiRe = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{2713}\u{2714}\u{FE0F}]/u;

    assert.match(bellSrc, /parseAdminGrantNotification/);
    assert.match(bellSrc, /AdminInviteMessageModal/);
    assert.match(bellSrc, /refreshPlayerAdminStatus/);
    assert.match(bellSrc, /matin:open-settings-page/);
    assert.match(settingsSrc, /matin:open-settings-page/);
    assert.match(settingsSrc, /pendingAdminPage/);
    assert.match(permsSrc, /تم إرسال رسالة بالصلاحية ورمز التفعيل إلى صندوق رسائل اللاعب/);

    for (const src of [modalSrc, settingsSrc, permsSrc]) {
      assert.doesNotMatch(src, emojiRe);
    }
  });
});
