/**
 * The privacy of the chat, phases 1 to 4 (SQL 60): online and last seen, "typing" and "read".
 * Offline: a database in memory. Its chat_presence and chat_privacy_set follow 60-chat-privacy.sql in plain JavaScript, so
 * these tests check the routes and the app; the SQL itself is tried on matin-test.
 */
import { test, describe, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeGroupsDb, type Row } from './helpers/groups-db.ts';

process.env.CHAT_ENCRYPTION_KEY = 'ab'.repeat(32); // made up
process.env.CRON_SECRET = 'cron-for-tests';
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

class Db extends FakeGroupsDb {
  calls: string[] = [];
  /** Tables whose reads fail. */
  failing = new Set<string>();
  before60 = false;
  constructor() {
    super();
    const { from, rpc } = this.client;
    this.client.from = (t: string) => {
      if (this.failing.has(t) || (this.before60 && t === 'player_presence')) return new Proxy({}, { get: (_x, k) => (k === 'then' ? (ok: any) => ok({ data: null, error: { code: this.failing.has(t) ? '57014' : 'PGRST205' } }) : () => this.client.from(t)) }) as any;
      return from(t);
    };
    this.client.rpc = async (name: string, a: any) => {
      this.calls.push(name);
      if (this.before60 && ['chat_presence', 'chat_privacy_set'].includes(name)) return { data: null, error: { code: 'PGRST202' } };
      return rpc(name, a);
    };
  }
  one(t: string, match: Row): Row | undefined { return this.rows(t).find((r) => Object.entries(match).every(([k, v]) => String(r[k]) === String(v))); }
  private may(p: number) { const x = this.one('players', { id: p }); return Boolean(x && !x.scheduledDeleteAt && !x.isBlocked && this.one('chat_age_confirmations', { player_id: p })?.confirmed_at); }
  private hides(p: number) { return this.one('player_notification_prefs', { player_id: p })?.presence_enabled === false; }
  chat_presence({ p_player: me }: any) {
    if (this.hides(me) || !this.may(me)) { this.tables.player_presence = this.rows('player_presence').filter((r) => r.player_id !== me); return { shown: !this.hides(me), online: [], seen: {} }; }
    const mine = this.one('player_presence', { player_id: me });
    if (!mine) this.rows('player_presence').push({ player_id: me, seen_at: ago(0) });
    else if (Date.parse(mine.seen_at) < Date.now() - 110_000) mine.seen_at = ago(0);
    const online: number[] = []; const seen: Row = {};
    for (const f of this.rows('friendships').filter((x) => x.status === 'ACCEPTED' && [x.user_id, x.friend_id].includes(String(me)))) {
      const id = Number(f.user_id === String(me) ? f.friend_id : f.user_id);
      const row = this.one('player_presence', { player_id: id });
      const age = row ? Date.now() - Date.parse(row.seen_at) : Infinity;
      const c = this.one('chat_conversations', { player_low: Math.min(me, id), player_high: Math.max(me, id) });
      const blocked = this.rows('player_blocks').some((b) => [me, id].includes(b.blocker_id) && [me, id].includes(b.blocked_id))
        || this.rows('chat_members').some((m) => c && m.conversation_id === c.id && m.chat_blocked);
      if (age >= 7 * DAY || blocked || this.hides(id) || !this.may(id)) continue;
      if (age < 3 * MIN) online.push(id); else seen[id] = age < DAY ? Math.floor(age / HOUR) : Math.floor(age / DAY) * 24;
    }
    return { shown: true, online: online.sort(), seen };
  }
  chat_privacy_set({ p_player, p_setting, p_shown }: any) {
    const settings = this.one('chat_settings', { player_id: p_player }) ?? this.add('chat_settings', { player_id: p_player, hide_read_receipts: false, hide_typing: null });
    if (p_setting === 'typing') settings.hide_typing = !p_shown;
    if (p_setting === 'read') settings.hide_read_receipts = !p_shown;
    if (p_setting === 'presence') {
      settings.hide_typing ??= this.hides(p_player);
      this.tables.player_notification_prefs = this.rows('player_notification_prefs').filter((r) => r.player_id !== p_player).concat({ player_id: p_player, presence_enabled: p_shown });
      if (!p_shown) this.tables.player_presence = this.rows('player_presence').filter((r) => r.player_id !== p_player);
    }
    return 'ok';
  }
  chat_list({ p_player: me }: any) {
    return this.rows('chat_members').filter((m) => m.player_id === me).flatMap((mine) => {
      const other = this.rows('chat_members').find((m) => m.conversation_id === mine.conversation_id && m.player_id !== me)!;
      const last = this.rows('chat_messages').filter((m) => m.conversation_id === mine.conversation_id).at(-1);
      return last ? [{ conversation_id: mine.conversation_id, other_id: other.player_id, seq: last.seq, sender_id: last.sender_id, body: last.body, created_at: last.created_at, unread: 0,
        delivered_seq: mine.delivered_seq, other_delivered_seq: other.delivered_seq, other_read_seq: other.read_seq }] : [];
    });
  }
}

let db = new Db();
let pings = 0;
const proxyDb: any = {
  from: (t: string) => db.client.from(t), rpc: (n: string, a: any) => db.client.rpc(n, a),
  channel: () => ({ send: async () => { pings += 1; } }), removeChannel: async () => ({}),
};
let friends: any, notifications: any, settings: any;
let S: typeof import('../api/_lib/playerSession.ts');
let P: typeof import('../api/_lib/chatPrivacy.ts');
let N: typeof import('../api/_lib/notificationPrefs.ts');
let A: typeof import('../api/_lib/chatAge.ts');
let seal: (text: string, sender: number) => string;
const token: Record<number, string> = {};

before(async () => {
  mock.module(new URL('../api/_lib/supabaseAdmin.ts', import.meta.url).href, { namedExports: { supabaseAdmin: proxyDb }, defaultExport: proxyDb });
  mock.module(new URL('../api/_lib/broadcastNotification.ts', import.meta.url).href, { namedExports: { broadcastNotification: async () => ({}), resolveFullUrl: (u: string) => u } });
  S = await import('../api/_lib/playerSession.ts');
  P = await import('../api/_lib/chatPrivacy.ts');
  N = await import('../api/_lib/notificationPrefs.ts');
  A = await import('../api/_lib/chatAge.ts');
  seal = (await import('../api/_lib/chatCrypto.ts')).sealChat;
  friends = (await import('../api/friends.ts')).default;
  notifications = (await import('../api/notifications.ts')).default;
  settings = (await import('../api/settings.ts')).default;
});

const switchTo = (privacy: boolean, chat = true) => { db.tables.system_settings = [{ id: 12, version_control: { chatVisible: chat } }, { id: 18, version_control: { chatPrivacy: privacy } }]; };
/** 1 and 2 are friends with a conversation; 1 and 3 are friends without one; 4 is nobody's friend. All answered the age question. */
beforeEach(async () => {
  db = new Db(); pings = 0;
  S.__clearSessionCacheForTests();
  A.forgetAge();
  db.tables.chat_age_confirmations = [];
  for (const id of [1, 2, 3, 4]) {
    db.rows('players').push({ id, name: `P${id}`, username: `p${id}`, uniquePlayerId: `MT-000${id}`, isBlocked: false, scheduledDeleteAt: null });
    db.rows('chat_age_confirmations').push({ player_id: id, confirmed_at: ago(DAY), withdrawn_at: null, withdrawn_by: null });
    token[id] = (await S.issuePlayerSession(id)).token;
  }
  db.tables.friendships = [{ id: 1, user_id: '1', friend_id: '2', status: 'ACCEPTED' }, { id: 2, user_id: '3', friend_id: '1', status: 'ACCEPTED' }];
  db.tables.chat_conversations = [{ id: 1, player_low: 1, player_high: 2, last_seq: 3, live_key: 'k'.repeat(40) }];
  db.tables.chat_members = [1, 2].map((player_id) => ({ conversation_id: 1, player_id, delivered_seq: 0, read_seq: 0, read_shown_seq: 0, cleared_seq: 0, chat_blocked: false, muted_until: null, open_until: null }));
  db.tables.chat_messages = [1, 2, 3].map((seq) => ({ conversation_id: 1, seq, sender_id: 1, body: seal(`m${seq}`, 1), hidden_for_sender: false, hidden_for_recipient: false, silent_blocked: false, created_at: ago(MIN) }));
  switchTo(true);
});

async function call(handler: any, method: string, query: any, body: any, as?: number, headers: any = {}) {
  let status = 0, out: any;
  const res: any = { setHeader() {}, status(s: number) { status = s; return this; }, json(b: any) { out = b; return this; }, end() { return this; } };
  await handler({ method, query, body, headers: { ...(as ? { authorization: `Bearer ${token[as]}` } : {}), ...headers }, socket: {} } as any, res);
  return { status, body: out };
}
const get = (as: number | undefined, action: string, q: any = {}) => call(friends, 'GET', { action, ...q }, undefined, as);
const post = (as: number | undefined, action: string, b: any = {}) => call(friends, 'POST', {}, { action, ...b }, as);
const presence = async (as: number) => (await get(as, 'chat-list')).body.presence;
const messages = async (as: number) => (await get(as, 'chat-messages', { conversationId: '1' })).body;
const hide = (as: number, setting: string, shown = false) => post(as, 'chat-privacy-set', { setting, shown });
const sync = (as: number, showOnlineStatus: boolean) => call(notifications, 'POST', { action: 'sync-preferences' }, { playerId: as, showOnlineStatus }, as);
const seenAt = (player_id: number, ms: number) => { db.tables.player_presence = db.rows('player_presence').filter((r) => r.player_id !== player_id).concat({ player_id, seen_at: ago(ms) }); };

describe('switched off, or before SQL 60: as before', () => {
  for (const how of ['off', 'chat hidden', 'before 60'] as const) {
    test(how, async () => {
      if (how === 'off') switchTo(false);
      if (how === 'chat hidden') switchTo(true, false);
      if (how === 'before 60') { db.tables.system_settings = [{ id: 12, version_control: { chatVisible: true } }]; db.before60 = true; db.rows('chat_members').forEach((m) => { delete m.read_shown_seq; }); }
      for (const [a, m] of [['chat-privacy', get], ['friends-presence', get], ['chat-privacy-set', post]] as any) assert.deepEqual([(await m(1, a, { setting: 'read', shown: false })).body.code], ['CHAT_PRIVACY_OFF']);
      if (how !== 'chat hidden') {
        assert.equal((await post(2, 'chat-read', { conversationId: 1, seq: 2 })).status, 200);
        const list = (await get(1, 'chat-list')).body;
        assert.equal('presence' in list, false);
        assert.equal(list.conversations[0].otherReadSeq, 2);
        const page = await messages(1);
        assert.equal('typing' in page, false);
        assert.equal(page.otherReadSeq, 2);
        db.tables.chat_settings = [{ player_id: 2, hide_read_receipts: true }];
        assert.equal((await messages(1)).otherReadSeq, null);
      }
      assert.equal(db.calls.includes('chat_presence'), false);
      assert.equal(db.rows('player_presence').length, 0);
      // Both "hide" and "show" of the app are saved, and the flag goes out
      await sync(2, false);
      const flag = async () => (await get(1, 'list', { viewerId: '1' })).body.friends.find((f: Row) => f.id === 2).hideOnlineStatus;
      assert.equal(await flag(), true);
      await sync(2, true);
      assert.equal(await flag(), false);
      assert.equal((await call(settings, 'GET', {}, undefined)).body.chatPrivacy, false);
    });
  }
  test('the app is told of the switch, and null when it could not be read', async () => {
    assert.equal((await call(settings, 'GET', {}, undefined)).body.chatPrivacy, true);
    db.failing.add('system_settings');
    assert.equal((await call(settings, 'GET', {}, undefined)).body.chatPrivacy, null);
  });
});

describe('online and last seen', () => {
  test('friends see each other, with a conversation or without; nobody else is in it', async () => {
    seenAt(2, MIN); seenAt(3, 5 * HOUR + 40 * MIN); seenAt(4, MIN);
    const one = await presence(1);
    assert.deepEqual(one, { online: [2], seen: { 3: 5 } });
    assert.deepEqual((await get(1, 'friends-presence')).body, { presence: one });
    assert.deepEqual((await presence(4)), { online: [], seen: {} });
    assert.doesNotMatch(JSON.stringify(one), /\d{4}-\d\d|:\d\d|shown/, 'no exact time, no reason');
  });
  test('the answer is the same whatever the reason', async () => {
    const reasons: Record<string, () => unknown> = {
      hides: () => hide(2, 'presence'),
      'I hide': () => hide(1, 'presence'),
      'blocked by them': () => db.tables.player_blocks = [{ blocker_id: 2, blocked_id: 1 }],
      'blocked by me': () => db.tables.player_blocks = [{ blocker_id: 1, blocked_id: 2 }],
      'blocked in the chat': () => { db.rows('chat_members')[1].chat_blocked = true; },
      away: () => seenAt(2, 8 * DAY),
      'no answer about the age': () => { db.tables.chat_age_confirmations = db.rows('chat_age_confirmations').filter((r) => r.player_id !== 2); },
      closed: () => Object.assign(db.one('chat_age_confirmations', { player_id: 2 })!, { confirmed_at: null, withdrawn_at: ago(0) }),
      leaving: () => { db.one('players', { id: 2 })!.scheduledDeleteAt = ago(-DAY); },
      'not friends': () => { db.tables.friendships = []; },
    };
    for (const [why, make] of Object.entries(reasons)) {
      const kept = structuredClone(db.tables);
      seenAt(2, MIN);
      await make();
      assert.deepEqual((await get(1, 'friends-presence')).body, { presence: { online: [], seen: {} } }, why);
      db.tables = kept;
    }
  });
  test('a failure shows nobody and does not stop the list', async () => {
    db.before60 = true;
    const { status, body } = await get(1, 'chat-list');
    assert.equal(status, 200);
    assert.equal(body.conversations.length, 1);
    assert.deepEqual(body.presence, { online: [], seen: {} });
  });
  test('the time is written once in two minutes, and only with a token', async () => {
    await presence(1);
    const first = db.one('player_presence', { player_id: 1 })!.seen_at;
    await presence(1);
    assert.equal(db.one('player_presence', { player_id: 1 })!.seen_at, first);
    assert.equal(db.rows('player_presence').length, 1);
    for (const a of ['chat-privacy', 'friends-presence']) assert.equal((await get(undefined, a, { playerId: '2' })).status, 401);
    assert.equal((await post(undefined, 'chat-privacy-set', { playerId: 2, setting: 'read', shown: false })).status, 401);
  });
  test('the friends list and the search do not say who hides', async () => {
    await hide(2, 'presence');
    for (const r of [(await get(1, 'list', { viewerId: '1' })).body.friends, (await get(1, 'search', { q: 'MT-0002', viewerId: '1' })).body.results]) {
      assert.ok(r.length > 0);
      assert.ok(r.every((f: Row) => !('hideOnlineStatus' in f)));
    }
  });
  test('an app from before: "hide" is taken and deletes the time, "show" changes nothing', async () => {
    await presence(2);
    await sync(2, false);
    assert.equal(db.one('player_presence', { player_id: 2 }), undefined);
    await sync(2, true);
    assert.equal((await get(2, 'chat-privacy')).body.presence, false);
    assert.equal((await hide(2, 'presence', true)).body.presence, true);
  });
  test('the switch not read: "show" from an old app changes nothing', async () => {
    await sync(2, false);
    db.failing.add('system_settings');
    await P.presenceFromOldApp(2, true);
    assert.equal(db.one('player_notification_prefs', { player_id: 2 })!.presence_enabled, false);
  });
  test('who hides is asked by player: one after 1000 others is hidden too, and a failure throws', async () => {
    db.tables.player_notification_prefs = Array.from({ length: 1500 }, (_, i) => ({ player_id: i + 10, presence_enabled: false }));
    assert.deepEqual([...(await N.hiddenPresenceAmong([1, 1509]))], [1509]);
    db.failing.add('player_notification_prefs');
    await assert.rejects(N.hiddenPresenceAmong([1]));
  });
  test('the daily cleanup deletes the times after 7 days', async () => {
    seenAt(1, 6 * DAY); seenAt(2, 8 * DAY);
    assert.equal(await P.purgeOldPresence(proxyDb), true);
    assert.deepEqual(db.rows('player_presence').map((r) => r.player_id), [1]);
    db.before60 = true;
    assert.equal(await P.purgeOldPresence(proxyDb), false);
    assert.match(read('api/notifications.ts'), /purgeOldPresence\(supabaseAdmin\)/);
    assert.match(read('api/_lib/chatAgeAdmin.ts'), /if \(withdrawn\) await forgetPresence\(id\);/);
  });
});

describe('typing', () => {
  const typing = async () => [(await messages(1)).typing, (await messages(2)).typing];
  test('both ways, and by its own setting alone', async () => {
    assert.deepEqual(await typing(), [true, true]);
    await hide(2, 'presence');
    assert.deepEqual(await typing(), [true, true], 'chosen in the new way, each setting is its own');
    await hide(2, 'typing');
    assert.deepEqual(await typing(), [false, false]);
    assert.equal((await messages(1)).otherReadSeq, 0);
    assert.deepEqual((await get(2, 'chat-privacy')).body, { presence: false, typing: false, read: true });
  });
  test('who hid being online before keeps "typing" hidden until they choose', async () => {
    db.tables.player_notification_prefs = [{ player_id: 2, presence_enabled: false }];
    assert.deepEqual(await typing(), [false, false]);
    await hide(2, 'presence', true);
    assert.deepEqual(await typing(), [false, false]);
    await hide(2, 'typing', true);
    assert.deepEqual(await typing(), [true, true]);
  });
  test('not after the friendship, not without the age, not when a setting cannot be read; a block in the chat is not told', async () => {
    db.rows('chat_members')[1].chat_blocked = true;
    assert.deepEqual(await typing(), [true, false]);
    db.rows('chat_members')[1].chat_blocked = false;
    db.failing.add('chat_settings');
    assert.equal(await P.typingAllowed(1, 2), false);
    db.failing.clear();
    db.failing.add('player_notification_prefs');
    assert.equal((await messages(1)).typing, false);
    db.failing.clear();
    db.one('players', { id: 2 })!.scheduledDeleteAt = ago(-DAY);
    assert.equal((await messages(1)).typing, false);
    db.one('players', { id: 2 })!.scheduledDeleteAt = null;
    db.tables.chat_age_confirmations = db.rows('chat_age_confirmations').filter((r) => r.player_id !== 2);
    A.forgetAge();
    assert.equal((await messages(1)).typing, false);
    db.tables.friendships = [];
    assert.equal((await messages(1)).typing, false);
  });
});

describe('read', () => {
  const ticks = async (as = 1) => [(await messages(as)).otherReadSeq, (await get(as, 'chat-list')).body.conversations[0].otherReadSeq];
  const reads = (seq: number) => post(2, 'chat-read', { conversationId: 1, seq });
  test('what was read while hidden is not shown afterwards, and the answer is 0 as if not read', async () => {
    assert.deepEqual(await ticks(), [0, 0]);
    await reads(1);
    assert.deepEqual(await ticks(), [1, 1]);
    const told = pings;
    await hide(2, 'read');
    await reads(2);
    assert.equal(pings, told, 'no signal');
    assert.deepEqual(await ticks(), [0, 0]);
    assert.equal((await messages(2)).myReadSeq, 2, 'the count of the unread is still right');
    await hide(2, 'read', true);
    assert.deepEqual(await ticks(), [1, 1]);
    await reads(3);
    assert.deepEqual(await ticks(), [3, 3]);
  });
  test('it works both ways: the sender who hides it does not see it, now or later', async () => {
    await hide(1, 'read');
    await reads(2);
    assert.deepEqual(await ticks(), [0, 0]);
    await hide(1, 'read', true);
    assert.deepEqual(await ticks(), [0, 0]);
  });
  test('settings that cannot be read: nothing is shown', async () => {
    db.failing.add('chat_settings');
    assert.equal((await reads(2)).status, 200);
    db.failing.clear();
    assert.deepEqual(await ticks(), [0, 0]);
  });
});

test('chat-privacy-set refuses what it does not know', async () => {
  for (const b of [{}, { setting: 'read' }, { setting: 'read', shown: 'false' }, { setting: 'x', shown: true }, { setting: ['read'], shown: true }]) assert.equal((await post(1, 'chat-privacy-set', b)).status, 400);
  db.before60 = true;
  assert.equal((await hide(1, 'read')).status, 503);
});

test('SQL 60: off at first, for the server only, with the numbers of the code', () => {
  const sql = read('supabase/hotfix/60-chat-privacy.sql');
  assert.match(sql, /VALUES \(18, '\{"chatPrivacy":false\}'::jsonb\)\nON CONFLICT \(id\) DO NOTHING/);
  assert.match(sql, /REVOKE ALL ON public\.player_presence FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /interval '7 days'/);
  assert.equal(P.PRESENCE_KEEP_DAYS, 7);
  assert.doesNotMatch(read('supabase/hotfix/60-check.sql').replace(/--.*/g, ''), /\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE)\b/i);
});

describe('the app: presenceStore', () => {
  type Rig = Awaited<ReturnType<typeof rig>>;
  async function rig({ kept = {} as Record<string, string>, shown = true, server = { presence: true, typing: true, read: true } as any, tok = true } = {}) {
    const { createPresenceStore } = await import('../src/lib/presenceStore.ts');
    const r: any = { asked: [] as string[], now: 1_000_000, local: shown, server, kept, failing: false, errors: [] as string[], states: { online: [2], seen: { 3: 5 } } };
    r.store = createPresenceStore({
      now: () => r.now, isActive: () => true, hasToken: () => tok,
      storage: () => ({ getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } }),
      fetch: async (url, init) => {
        const b = init?.body ? JSON.parse(String(init.body)) : { action: new URLSearchParams(url.split('?')[1]).get('action') };
        r.asked.push(b.setting ? `${b.setting}=${b.shown}` : b.action);
        if (r.failing) return new Response('{"error":"تعذر"}', { status: 503 });
        if (b.setting) r.server[b.setting] = b.shown;
        return Response.json(b.action === 'friends-presence' ? { presence: r.states } : r.server);
      },
    });
    r.store.connect({ shown: () => r.local, apply: (v: boolean) => { r.local = v; r.store.changed(v); }, failed: (m: string) => r.errors.push(m) });
    r.store.setPlayer(1);
    r.press = (v: boolean) => { r.local = v; r.store.changed(v); };
    return r;
  }
  const settle = () => new Promise((done) => setTimeout(done, 5));

  test('the switch off: nothing is asked, and the app works it out as before', async () => {
    const r = await rig();
    assert.equal(r.store.getMode(), 'unknown');
    r.store.settingsRead(false);
    r.press(false);
    await r.store.refresh();
    r.store.heard(undefined);
    await settle();
    assert.equal(r.store.getMode(), 'old');
    assert.deepEqual(r.asked, []);
  });
  test('the settings not read: as last time', async () => {
    const fresh = await rig(); fresh.store.settingsRead(null);
    assert.equal(fresh.store.getMode(), 'old');
    const before = await rig({ kept: { matin_presence_server: '1' } }); before.store.settingsRead(null);
    assert.equal(before.store.getMode(), 'server');
    before.store.heard(undefined);
    assert.equal(before.store.getMode(), 'old', 'the list came without it: switched off');
  });
  test('the texts about it: only once the server has said that it is on', async () => {
    const r = await rig({ kept: { matin_presence_server: '1' } });
    assert.deepEqual([r.store.getMode(), r.store.isConfirmed()], ['server', false], 'remembered on the device is not enough');
    r.store.settingsRead(null); assert.equal(r.store.isConfirmed(), false, 'not read');
    r.store.settingsRead(true); assert.equal(r.store.isConfirmed(), true);
    r.store.settingsRead(null); assert.equal(r.store.isConfirmed(), true, 'the limit of 10 seconds after a good answer');
    r.store.settingsRead(false); assert.equal(r.store.isConfirmed(), false);
    r.store.heard(r.states); assert.equal(r.store.isConfirmed(), true);
    r.store.heard(undefined); assert.equal(r.store.isConfirmed(), false);
  });
  test('the states: online, hours, or nothing; not shown when they are old', async () => {
    const r = await rig(); r.store.settingsRead(true);
    r.store.heard(r.states);
    assert.deepEqual([2, '3', 4].map((id) => r.store.stateOf(id)), ['online', 5, null]);
    await settle();
    await r.store.refresh();
    assert.equal(r.asked.includes('friends-presence'), false, 'the list brought them a moment ago');
    r.now += 60_000; await r.store.refresh();
    assert.equal(r.asked.filter((a: string) => a === 'friends-presence').length, 1);
    r.failing = true; r.now += 181_000; await r.store.refresh();
    assert.equal(r.store.stateOf(2), null);
  });
  test('the first time: hidden on the device wins, once; then the server is followed', async () => {
    const r = await rig({ shown: false }); r.store.settingsRead(true); await settle();
    assert.deepEqual(r.asked, ['chat-privacy', 'typing=false', 'presence=false']);
    assert.equal(r.local, false);
    const later = await rig({ shown: false, kept: r.kept }); later.store.settingsRead(true); await settle();
    assert.equal(later.local, true);
    assert.deepEqual(later.asked.filter((a: string) => a.includes('=')), []);
  });
  test('the first time without a connection: stays hidden here, and is tried again', async () => {
    const r = await rig({ shown: false }); r.failing = true; r.store.settingsRead(true); await settle();
    assert.equal(r.local, false); assert.deepEqual(r.errors, []);
    r.failing = false; r.store.heard(r.states); await settle();
    assert.equal(r.server.presence, false); assert.equal(r.local, false);
  });
  test('hidden on the server: a new device follows it', async () => {
    const r = await rig({ server: { presence: false, typing: true, read: true } }); r.store.settingsRead(true); await settle();
    assert.equal(r.local, false);
    assert.deepEqual(r.asked, ['chat-privacy']);
  });
  test('a change is saved once; a failure puts it back and says so', async () => {
    const r: Rig = await rig(); r.store.settingsRead(true); await settle();
    r.store.heard(r.states); r.press(false); await settle();
    assert.equal(r.server.presence, false); assert.equal(r.store.stateOf(2), null);
    r.press(true); await settle();
    assert.equal(r.server.presence, true); assert.equal(r.store.stateOf(2), 'online');
    r.failing = true; r.press(false); await settle();
    assert.equal(r.local, true); assert.equal(r.errors.length, 1);
    r.failing = false; r.press(false); r.press(true); r.press(false); await settle();
    assert.equal(r.server.presence, false); assert.equal(r.local, false);
  });
  test('the three settings: each changes alone, after the server has saved it', async () => {
    const r = await rig(); r.store.settingsRead(true); await settle();
    assert.deepEqual([r.store.getOwn(), r.store.getOwnStatus()], [{ presence: true, typing: true, read: true }, 'ready']);
    assert.equal(await r.store.set('typing', false), null);
    assert.equal(await r.store.set('read', false), null);
    assert.deepEqual(r.store.getOwn(), { presence: true, typing: false, read: false });
    assert.equal(r.local, true, 'the online setting is not touched');
    r.store.heard(r.states);
    assert.equal(await r.store.set('presence', false), null); await settle();
    assert.deepEqual([r.local, r.store.stateOf(2), r.server.presence], [false, null, false]);
    assert.deepEqual(r.asked.filter((a: string) => a.includes('=')), ['typing=false', 'read=false', 'presence=false'], 'saved once, not again by the app');
    r.failing = true;
    assert.equal(await r.store.set('presence', true), 'تعذر');
    assert.deepEqual([r.store.getOwn().presence, r.local], [false, false], 'not saved: nothing moves');
    r.failing = false;
    await Promise.all([r.store.set('read', true), r.store.set('typing', true)]);
    assert.deepEqual(r.store.getOwn(), { presence: false, typing: true, read: true });
  });
  test('the three settings: not read, read again, another player, and the switch off', async () => {
    const r = await rig(); r.failing = true; r.store.settingsRead(true);
    assert.equal(r.store.getOwnStatus(), 'loading'); await settle();
    assert.equal(r.store.getOwnStatus(), 'error');
    assert.ok(await r.store.set('read', false), 'nothing is saved blindly');
    r.failing = false; await r.store.loadOwn();
    assert.equal(r.store.getOwnStatus(), 'ready');
    r.server.read = false; r.server.presence = false; await r.store.loadOwn();
    assert.deepEqual([r.store.getOwn().read, r.local], [false, false], 'changed on another device');
    r.store.setPlayer(7); assert.equal(r.store.getOwn(), null); await settle();
    r.store.settingsRead(false);
    assert.equal(r.store.getOwn(), null);
    assert.ok(await r.store.set('read', true));
  });
  test('the first time: what was hidden on the device is hidden in the new settings', async () => {
    const r = await rig({ shown: false }); r.store.settingsRead(true); await settle();
    assert.deepEqual(r.store.getOwn(), { presence: false, typing: false, read: true });
  });
  test('the words of the last seen', async () => {
    const { lastSeenText } = await import('../src/lib/presenceStore.ts');
    assert.deepEqual([0, 1, 2, 3, 11, 24, 48, 72].map((h) => lastSeenText(h).replace('آخر ظهور قبل ', '')), ['أقل من ساعة', 'ساعة', 'ساعتين', '3 ساعات', '11 ساعة', 'يوم', 'يومين', '3 أيام']);
  });
});

test('the line under the friend in a private conversation: typing, then online, then the last seen, or nothing', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { presenceStore } = await import('../src/lib/presenceStore.ts');
  const { FriendStatus } = await import('../src/components/chat/FriendStatus.tsx');
  const html = (friendId: number, typing = false, shown = true) => renderToStaticMarkup(React.createElement(FriendStatus, { friendId, typing, shown }));
  const text = (...a: Parameters<typeof html>) => html(...a).replace(/<[^>]+>/g, '').trim();
  try {
    presenceStore.settingsRead(false);
    assert.deepEqual([text(2), text(2, true)], ['', 'يكتب الآن'], 'the switch off: as before');
    presenceStore.heard({ shown: true, online: [2], seen: { 3: 0, 4: 5, 5: 48, 6: 72 } });
    assert.deepEqual([2, 3, 4, 5, 6].map((id) => text(id)), ['متصل الآن', 'آخر ظهور قبل أقل من ساعة', 'آخر ظهور قبل 5 ساعات', 'آخر ظهور قبل يومين', 'آخر ظهور قبل 3 أيام']);
    assert.deepEqual([2, 3, 9].map((id) => text(id, true)), ['يكتب الآن', 'يكتب الآن', 'يكتب الآن'], 'typing comes first');
    assert.match(html(2), /<svg[^>]*aria-hidden="true"/);
    for (const id of [3, 9]) assert.doesNotMatch(html(id), /<svg/);
    assert.equal(text(9), '', 'no state: empty, and no reason');
    assert.deepEqual([text(2, false, false), text(3, false, false)], ['', ''], 'I hide mine, or cannot write to this friend');
    presenceStore.heard({ shown: false, online: [], seen: {} });
    assert.equal(text(2), '');
  } finally { presenceStore.settingsRead(false); }
  const screen = read('src/components/chat/ChatThread.tsx');
  assert.match(screen, /<FriendStatus friendId=\{friendId\} typing=\{typing\} shown=\{!readOnly && shouldBroadcastPresence\(app\.librarySettings\)\} \/>/);
  assert.doesNotMatch(read('src/components/chat/GroupThread.tsx'), /FriendStatus|presenceStore/, 'not in the groups');
});

test('the settings screen of the chat: three buttons with the switch on, nothing of them with it off', async () => {
  const toast = { error() {}, success() {}, info() {} };
  const app = mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => ({ playerId: 1, librarySettings: {} }), toast } });
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { presenceStore } = await import('../src/lib/presenceStore.ts');
  const { groupStore } = await import('../src/lib/groupStore.ts');
  const { ChatSettings } = await import('../src/components/chat/ChatSettings.tsx');
  const { HiddenStateNote } = await import('../src/components/chat/ChatPrivacy.tsx');
  const { SettingsMenu } = await import('../src/components/Settings/SettingsMenu.tsx');
  const show = (own: any, groups = false, status = own ? 'ready' : 'error') => {
    const groupState = { ...groupStore.getState(), on: groups, whoCanAdd: 'ask' as const, notify: true };
    const mocks = [mock.method(presenceStore, 'getOwn', () => own), mock.method(presenceStore, 'getOwnStatus', () => status), mock.method(groupStore, 'getState', () => groupState)];
    try { return [renderToStaticMarkup(React.createElement(ChatSettings)), renderToStaticMarkup(React.createElement(HiddenStateNote))]; } finally { mocks.forEach((m: any) => m.mock.restore()); }
  };
  const states = (html: string) => [...html.matchAll(/data-privacy-setting="(\w+)"[^>]*role="switch" aria-checked="(true|false)"/g)].map((m) => `${m[1]}=${m[2]}`);
  const all = { presence: true, typing: true, read: true };
  try {
    presenceStore.settingsRead(false);
    assert.doesNotMatch(show(all, true)[0], /data-privacy-setting/);
    assert.match(show(all, true)[0], /إشعارات المجموعات/);
    presenceStore.settingsRead(true);
    const [html, note] = show(all);
    assert.deepEqual(states(html), ['presence=true', 'typing=true', 'read=true']);
    for (const t of ['متصل الآن وآخر ظهور', 'يكتب الآن', 'إشعار القراءة', 'لا يظهر أي من هذه في المجموعات']) assert.ok(html.includes(t), t);
    assert.doesNotMatch(html, /من يستطيع إضافتي/, 'the groups hidden: only the privacy');
    assert.equal(note, '');
    const [both, hidden] = show({ presence: false, typing: true, read: false }, true);
    assert.deepEqual(states(both), ['presence=false', 'typing=true', 'read=false']);
    assert.ok(both.indexOf('data-privacy-setting') < both.indexOf('من يستطيع إضافتي'));
    assert.match(both, /لا يراها أحد، ولا ترى حالة أصدقائك/);
    assert.doesNotMatch(both, /role="radio"/, 'the choices of who may add are closed');
    assert.match(hidden, /أخفيت حالتك، فلا تظهر لك حالة أصدقائك/);
    assert.match(show(null)[0], /تعذر تحميل إعدادات الخصوصية/);
    assert.match(show(null, false, 'loading')[0], /جاري تحميل إعدادات الخصوصية/);
  } finally { presenceStore.settingsRead(false); app.restore(); }
  const menu = (chatPrivacy?: 'row' | 'none') => renderToStaticMarkup(React.createElement(SettingsMenu, { name: 'لاعب', username: 'x', uniqueId: 'MT-1', avatarId: null, showOnlineStatus: true, chatPrivacy } as any));
  const rows = (html: string) => ['showOnlineStatus', 'chatPrivacy'].filter((id) => html.includes(`data-settings-row="${id}"`) || html.includes(`data-settings-switch="${id}"`));
  assert.deepEqual([rows(menu()), rows(menu('row')), rows(menu('none'))], [['showOnlineStatus'], ['chatPrivacy'], []]);
  assert.match(read('src/components/Settings/SettingsView.tsx'), /chatPrivacy=\{presenceMode !== 'server' \? undefined : chatOffered\(chat\) \? 'row' : 'none'\}/);
  assert.match(read('src/components/chat/ChatThread.tsx'), /&& ownPrivacy\?\.typing !== false/);
});

test('the screens take the states from one place, and the old way runs only when the server says it is off', () => {
  const app = read('src/contexts/AppContext.tsx');
  assert.match(app, /if \(presenceMode !== 'old'\) return;\s+\/\/ Start Presence tracking/);
  assert.match(app, /presenceMode === 'server' \? \{\} : \{ showOnlineStatus: presenceEnabled \}/);
  assert.match(read('src/services/friendsRealtimeService.ts'), /presenceStore\.getMode\(\) === 'server'\) return presenceStore\.stateOf\(player\.id\) === 'online'/);
  for (const p of ['src/components/friends/useFriends.ts', 'src/components/friends/FriendsModal.tsx', 'src/pages/GroupWaitingPage.tsx']) assert.match(read(p), /useFriendsPresence\(/);
  assert.match(read('src/pages/GroupWaitingPage.tsx'), /const isOnline = byServer \|\| friendsRealtimeService\.isPlayerOnline\(f\)/);
  assert.match(read('src/components/chat/ChatThread.tsx'), /thread\.typing \?\? shouldBroadcastPresence/);
});
