/**
 * Before the chat and the support are shown (system_settings rows 12 and 13), and before their SQL files
 * have run: the app sends no request of theirs, and the daily job passes over them in silence.
 */
import { afterEach, before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createChatStore, liveChannels } from '../src/lib/chatStore';
import { createSupportStore } from '../src/lib/supportStore';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

/** The rows of system_settings, or an error, and what else was asked. */
const db: { settings: any; missing: string | null; touched: string[] } = { settings: [], missing: null, touched: [] };
function table(name: string) {
  const answer = (one: boolean) => {
    if (name === 'system_settings') {
      if (db.settings instanceof Error) throw db.settings;
      if (!Array.isArray(db.settings)) return { data: null, error: db.settings };
      return { data: one ? db.settings.find((r: any) => r.id === 1) ?? null : db.settings, error: null };
    }
    if (/^(chat_|support_)/.test(name) || name === 'player_reports') {
      db.touched.push(name);
      return db.missing ? { data: null, error: { code: name === 'player_reports' ? 'PGRST204' : db.missing } } : { data: [], error: null };
    }
    return { data: one ? null : [], error: null, count: 0 };
  };
  const q: any = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'then') return (ok: any, no: any) => new Promise((done) => done(answer(false))).then(ok, no);
      if (key === 'maybeSingle' || key === 'single') return async () => answer(true);
      return () => q;
    },
  });
  return q;
}
const supabaseAdmin: any = {
  from: table,
  rpc: async (name: string) => { db.touched.push(name); return db.missing ? { data: null, error: { code: 'PGRST202' } } : { data: null, error: null }; },
};

let settings: any;
let notifications: any;
before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin }, defaultExport: supabaseAdmin });
  settings = (await import('../api/settings')).default;
  notifications = (await import('../api/notifications')).default;
});
async function call(handler: any, query: Record<string, string> = {}) {
  const res: any = { code: 200, setHeader() {}, status(c: number) { res.code = c; return res; }, json(b: any) { res.body = b; return res; }, end() { return res; } };
  await handler({ method: 'GET', query, headers: {} }, res);
  return res;
}
const row = (id: number, value: any) => ({ id, version_control: value });
const SHOWN = [row(12, { chatVisible: true }), row(13, { supportVisible: true })];

describe('the settings the app reads when it opens', () => {
  const switches = async () => { const { code, body } = await call(settings); return [code, body.chatVisible, body.supportVisible]; };
  test('shown only by a clear true, each by its own row', async () => {
    db.settings = SHOWN; assert.deepEqual(await switches(), [200, true, true]);
    db.settings = [SHOWN[0]]; assert.deepEqual(await switches(), [200, true, false]);
    db.settings = [SHOWN[1]]; assert.deepEqual(await switches(), [200, false, true]);
    for (const hidden of [[], [row(12, null), row(13, null)], [row(12, { chatVisible: false }), row(13, { supportVisible: 'true' })]]) {
      db.settings = hidden; assert.deepEqual(await switches(), [200, false, false]);
    }
  });
  test('a failed read hides both, and the settings still answer', async () => {
    db.settings = { code: '57014' }; assert.deepEqual(await switches(), [200, false, false]);
    db.settings = new Error('network');
    const { code, body } = await call(settings);
    assert.deepEqual([code, body.chatVisible === true, body.supportVisible === true], [200, false, false]);
  });
});

describe('the requests of the app', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_100_000 }));
  afterEach(() => mock.timers.reset());
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const BOB = { id: 2, name: 'Bob', username: 'bob' } as any;

  function app(saved: Record<string, string> = {}) {
    const asked: string[] = [];
    const deps = {
      fetch: async (url: string, init?: RequestInit) => {
        const action = init?.body ? JSON.parse(String(init.body)).action : new URL(url, 'http://x').searchParams.get('action');
        asked.push(action);
        const body = action === 'chat-list' ? { conversations: [], blockedIds: [] } : { ticket: null };
        return new Response(JSON.stringify(body), { status: 200 });
      },
      storage: () => ({ getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => { saved[k] = v; }, removeItem: (k: string) => { delete saved[k]; } }),
      hasToken: () => true, isActive: () => true, isOnline: () => true,
    };
    return { asked, chat: createChatStore(deps), support: createSupportStore(deps) };
  }
  /** Everything a player can cause: opening, the settings, notifications, coming back, an hour of waiting. */
  async function use({ chat, support }: ReturnType<typeof app>) {
    chat.openFromLink(2); support.look();
    chat.start(1); support.start(1); await settle();
    support.look(); support.open(); chat.openFromLink(2); chat.openList(); chat.openThread(BOB); await settle();
    void chat.send(2, 'سلام'); chat.setOnline();
    for (let i = 0; i < 60; i++) { mock.timers.tick(60_000); await settle(); await chat.poll(); await support.poll(); }
    chat.close(); support.close(); await settle();
  }

  // undefined: the settings were never read
  for (const [name, value] of [['hidden', false], ['not read', undefined]] as const) {
    test(`${name}: none at all, no channel, and nothing on the screen`, async () => {
      // This device remembers an open request and an unsent message
      const a = app({ matin_support_1: '1', matin_chat_outbox_1: JSON.stringify({ 2: [{ clientId: 'x', body: 'y', createdAt: '' }] }) });
      if (value !== undefined) { a.chat.allow(value); a.support.allow(value); }
      await use(a);
      assert.deepEqual(a.asked, []);
      assert.deepEqual(liveChannels(a.chat.getState()), []);
      assert.deepEqual([a.chat.getState().visible, a.support.getState().visible, a.support.getState().isOpen], [false, false, false]);
    });
  }

  test('shown: both ask as usual, whether the player or the switch is known first', async () => {
    for (const first of ['switch', 'player']) {
      const a = app();
      const steps = [() => { a.chat.allow(true); a.support.allow(true); }, () => { a.support.look(); a.chat.start(1); a.support.start(1); }];
      for (const step of first === 'switch' ? steps : steps.reverse()) { step(); await settle(); }
      assert.deepEqual([...a.asked].sort(), ['chat-list', 'support-state'], first);
      assert.deepEqual([a.chat.getState().visible, a.support.getState().visible], [true, true]);
      mock.timers.tick(60_000); await settle();
      assert.equal(a.asked.filter((x) => x === 'chat-list').length, 2);
      // Turned off while the app is open: it stops
      a.chat.allow(false); a.support.allow(false);
      const before = a.asked.length;
      mock.timers.tick(3_600_000); await settle(); await a.chat.poll(); await a.support.poll();
      assert.equal(a.asked.length, before);
      assert.deepEqual([a.chat.getState().visible, a.support.getState().visible], [false, false]);
      a.chat.start(null); a.support.start(null);
    }
  });
  test('one hidden does not hold the other', async () => {
    const a = app(); a.chat.allow(true); a.support.allow(false);
    a.chat.start(1); a.support.start(1); a.support.look(); await settle();
    assert.deepEqual(a.asked, ['chat-list']);
    a.chat.start(null);
  });

  test('the app passes the switches on, and the dashboard asks about support only when it is shown', () => {
    const context = read('src/contexts/AppContext.tsx');
    assert.match(context, /chatStore\.allow\(data\.chatVisible === true\);\s+supportStore\.allow\(data\.supportVisible === true\);/);
    const dashboard = read('src/components/Admin/AdminDashboard.tsx');
    assert.match(dashboard, /const canSeeSupportTab = supportOn && allows\('support', 'view'\);/);
    assert.match(dashboard, /if \(!token \|\| !canSeeSupportTab\) return;[\s\S]{0,300}view=count/);
    assert.match(read('src/components/Admin/ReportsPanel.tsx'), /\{chatOn && <ChatWarnings/);
  });
});

describe('the daily job', () => {
  async function daily() {
    const lines: string[] = [];
    const saved = [console.error, console.warn];
    console.error = console.warn = (...a: any[]) => { lines.push(a.join(' ')); };
    db.touched = [];
    try { return { ...(await call(notifications, { job: 'cleanup-deleted' })), lines, touched: db.touched }; } finally { [console.error, console.warn] = saved; }
  }
  test('before the SQL files: passed over in silence, and the rest of the job runs', async () => {
    for (const code of ['PGRST205', '42P01']) {
      db.missing = code;
      const { code: status, body, lines } = await daily();
      assert.deepEqual([status, body.success, body.chat, body.support, body.images, lines], [200, true, { messages: 0, failed: [] }, { failed: [] }, { deleted: 0, left: 0, copied: 0, failed: [] }, []], code);
    }
  });
  test('after them: every step runs', async () => {
    db.missing = null;
    const { body, touched } = await daily();
    assert.equal(body.success, true);
    for (const name of ['player_reports', 'chat_word_warnings', 'chat_deleted_texts', 'chat_purge_old', 'support_tickets', 'support_ratings', 'support_requeue', 'chat_images_take', 'chat_image_usage']) assert.ok(touched.includes(name), name);
  });
  test('any other failure is still told', async () => {
    db.missing = '57014';
    const { body, lines } = await daily();
    assert.deepEqual([body.success, body.chat.failed, body.support.failed], [true, ['warnings', 'deleted'], ['closed', 'open', 'ratings']]);
    assert.ok(lines.length >= 5);
  });
});
