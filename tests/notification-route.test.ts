/** The place a notification opens: kept as long as the database has its column, said when it has not, and known for a reply to a report. */
import { before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signAdminToken } from '../api/_lib/jwt.ts';
import { getNotificationTargetRoute } from '../src/lib/notificationRouting.ts';

let missing: string[] = [];
let saved: Record<string, any>[] = [];
let failure: any = null;
const ADMIN = { id: 1, username: 'founder', name: 'علاء', role: 'FOUNDER', player_id: 1, revoked_at: null, token_version: 0 };
const db: any = {
  from(table: string) {
    let write: any[] | null = null; let change: any = null;
    const answer = () => {
      if (table === 'admins') return { data: [ADMIN], error: null };
      if (table !== 'notifications') return { data: [], error: null };
      if (failure) return { data: null, error: failure };
      const lost = [...(write || []), ...(change ? [change] : [])].flatMap(Object.keys).find((c) => missing.includes(c));
      if (lost) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${lost}' column` } };
      if (write) { saved.push(...write); return { data: write.map((r, i) => ({ id: i + 1, ...r })), error: null }; }
      if (change) return { data: [{ receiver_id: null, ...change }], error: null };
      return { data: saved, error: null };
    };
    const q: any = new Proxy({}, { get: (_, name: string) => {
      if (name === 'then') return (ok: any, no: any) => Promise.resolve(answer()).then(ok, no);
      if (name === 'maybeSingle' || name === 'single') return async () => { const a: any = answer(); return { ...a, data: a.data?.[0] ?? null }; };
      return (value: any) => { if (name === 'insert') write = [value].flat(); if (name === 'update') change = value; return q; };
    } });
    return q;
  },
};
let send: any; let notifications: any; let replies: any; let inApp: any;
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: db }, defaultExport: db });
  mock.module(new URL('../api/_lib/notificationSignal.ts', import.meta.url).href, { namedExports: { signalNotifications: async () => {} } });
  send = (await import('../api/_lib/sendNotification.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
  replies = await import('../api/_lib/reportReplies.ts');
  inApp = await import('../api/_lib/inAppNotification.ts');
});
beforeEach(() => { missing = []; saved = []; failure = null; });
const call = async (handler: any, method: string, body: any) => {
  const res: any = { statusCode: 200, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, end() { return this; } };
  await handler({ method, query: {}, body, headers: { authorization: `Bearer ${signAdminToken({ adminId: 1, role: 'FOUNDER', tv: 0 }, '1h')}` } }, res);
  return res;
};
const message = { title: 'مسابقة', body: 'ابدأ الآن', target_url: '/challenges' };
const SENDER = ['sender_admin_id', 'sender_role', 'sender_name'];

describe('sent by an admin', () => {
  it('the place is saved, for everybody and for some', async () => {
    assert.equal((await call(send, 'POST', message)).body.routeSaved, true);
    await call(send, 'POST', { ...message, receiver_ids: [4, 5] });
    assert.deepEqual(saved.map((r) => [r.receiver_id, r.target_url, r.sender_name]), [[null, '/challenges', 'علاء'], ['4', '/challenges', 'علاء'], ['5', '/challenges', 'علاء']]);
  });
  it('after SQL 61 alone, without the columns of the sender: the place stays', async () => {
    missing = SENDER;
    assert.equal((await call(send, 'POST', message)).body.routeSaved, true);
    assert.deepEqual(saved, [{ title: 'مسابقة', body: 'ابدأ الآن', receiver_id: null, target_url: '/challenges' }]);
  });
  it('without its column: sent once, and the admin is told', async () => {
    missing = [...SENDER, 'target_url'];
    const r = await call(send, 'POST', message);
    assert.deepEqual([r.statusCode, r.body.routeSaved, saved.length], [200, false, 1]);
    assert.equal('routeSaved' in (await call(send, 'POST', { ...message, target_url: null })).body, false);
  });
  it('an edit keeps it without updated_at, and tells when it cannot', async () => {
    missing = ['updated_at'];
    assert.equal((await call(notifications, 'PUT', { id: '1', ...message })).body.routeSaved, true);
    missing = ['updated_at', 'target_url'];
    assert.equal((await call(notifications, 'PUT', { id: '1', ...message })).body.routeSaved, false);
  });
  it('any other error is not tried again', async () => {
    failure = { code: '57014', message: 'timeout' };
    assert.equal(await inApp.notifyInApp(3, message, '/x'), false);
    assert.equal(saved.length, 0);
  });
});

const ID = '11111111-1111-4111-8111-111111111111';
describe('the reply to a report opens it', () => {
  it('by the saved place, and by the title when there is no column', async () => {
    for (const none of [[], SENDER, [...SENDER, 'target_url']]) {
      missing = none; saved = [];
      await replies.notifyReporterOfReply({ reporterId: 9, reportId: ID, reportNumber: 12, replyText: 'راجعنا السورة، شكراً لك', db });
      assert.equal(saved.length, 1);
      assert.equal(getNotificationTargetRoute({ id: '1', created_at: '', ...saved[0] } as any), none.includes('target_url') ? '/settings?page=myReports' : `/settings/my-reports/${ID}`);
    }
  });
  it('the ones already received too, and no other title', () => {
    const route = (title: string) => getNotificationTargetRoute({ id: '1', title, body: 'نص', created_at: '' });
    assert.equal(route('رد الإدارة على بلاغك'), '/settings?page=myReports');
    assert.equal(route('رد الإدارة على بلاغك #7'), '/settings?page=myReports');
    assert.equal(route('رد الإدارة على بلاغك القديم'), null);
  });
});

it('a ready text sets its place, from the buttons as from the list; SQL 61 changes no row', () => {
  const src = readFileSync(new URL('../src/components/Admin/NotificationAdmin.tsx', import.meta.url), 'utf8');
  assert.match(src, /setBody\(tmpl\.body\);\s+setTargetUrl\(tmpl\.targetUrl/);
  assert.match(src, /ROUTE_NOT_SAVED = '[^']*61-notification-route\.sql/);
  const sql = readFileSync(new URL('../supabase/hotfix/61-notification-route.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS target_url text/);
  assert.doesNotMatch(sql, /UPDATE|DELETE|INSERT|DROP|GRANT/);
});
