/**
 * The groups of the chat, phases 2 and 3: the state of the app (src/lib/groupStore.ts) beside the real chat store,
 * against a small fake server, and what the screens show. Offline.
 * Run: npm test
 */
import { test, describe, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { untilLabel } from '../src/components/chat/chatFormat.ts';
import { LIST_POLL_MS, THREAD_POLL_MS, chatStore, createChatStore, panelBefore } from '../src/lib/chatStore.ts';
import { GROUP_LINK_KEY, GROUP_SIGNAL_GAP_MS, createGroupStore, groupChannels, groupLinkIn, groupLinkUrl, groupStore, groupsWaiting, readGroupLink, withReaction } from '../src/lib/groupStore.ts';
import { membersLabel, requestsLabel, runsOf, systemText } from '../src/components/chat/groupFormat.ts';
import { GROUP_COLORS, GROUP_ICONS } from '../api/_lib/groupLimits.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_100_000;
const at = (s: number) => new Date(NOW - 100_000 + s * 1000).toISOString();
const P = (id: number, name: string) => ({ id, name, username: `p${id}`, uniquePlayerId: `MT-${id}`, avatarId: null });
const PLAYERS: Record<number, any> = { 1: P(1, 'أحمد'), 2: P(2, 'سعد'), 3: P(3, 'خالد') };
const text = (seq: number, senderId: number, body = `m${seq}`): any => ({ seq, kind: 'text', senderId, mine: senderId === 1, body, createdAt: at(seq) });
const system = (seq: number, event: string, targetId: number | null, actorId: number | null = null): any => ({ seq, kind: 'system', event, actorId, targetId, createdAt: at(seq) });
const tick = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const KEY = 'group-one';
const stops: (() => void)[] = [];

/** A connection that waits until it is let go. */
const held = (answer: [number, any]) => { let go = () => {}; const wait = new Promise<void>((r) => { go = r; }); return { fail: async () => { await wait; return answer; }, go: () => go() }; };

/** Player 1 in one group (5) with 2 and 3. */
function setup() {
  const saved = new Map<string, string>();
  const tab = new Map<string, string>();
  const server = {
    links: false, requests: 0, visible: true, member: true, channel: KEY, messages: [system(1, 'created', null, 1), text(2, 2)] as any[], myReadSeq: 0, invites: [] as any[], who: 'ask', notify: undefined as boolean | undefined,
    role: 'leader', canWrite: true, extras: false, pinned: [] as number[], gone: [] as any[], members: [1, 2, 3], ids: new Map<string, any>(), calls: [] as { action: string; input: any }[], fail: {} as Record<string, () => any>, prefs: {} as any,
  };
  const env = { active: true, online: true };
  const gone: [number, any] = [404, { code: 'GROUP_NOT_FOUND', error: 'المجموعة غير موجودة' }];
  const list = () => ({
    groups: server.member ? [{
      groupId: 5, name: 'حلقة الفجر', icon: 1, color: 2, role: server.role, members: server.members.length, activeAt: server.messages.at(-1).createdAt, lastMessage: server.messages.at(-1),
      ...(server.links && server.requests ? { requests: server.requests } : {}), unread: server.messages.filter((m) => m.kind === 'text' && !m.mine && m.seq > server.myReadSeq).length, ...server.prefs,
    }] : [], players: PLAYERS, invites: server.invites.length,
  });
  const answer = (action: string, i: any): [number, any] => {
    if (action === 'chat-list') return [200, { conversations: [], ...(server.visible ? { groupsVisible: true, ...(server.links ? { groupLinks: true } : {}), ...(i.groups === '1' ? { groups: list() } : {}) } : {}) }];
    if (action.startsWith('group-') && !server.visible) return [403, { code: 'GROUPS_HIDDEN' }];
    if (!server.member && /messages|info|send|read|prefs|leave$|transfer|react|pin|delete-for|forward/.test(action)) return gone;
    switch (action) {
      case 'group-list': return [200, list()];
      case 'group-info': return [200, {
        groupId: 5, name: 'حلقة الفجر', description: 'وصف', icon: 1, color: 2, createdAt: at(1), role: server.role, canWrite: server.canWrite, canAdd: true, canEdit: true, maxMembers: 30, ...(server.links ? { canLink: true, requests: server.requests } : {}),
        members: server.members.map((id) => ({ player: PLAYERS[id], role: id === 1 ? server.role : 'member', joinedAt: at(id) })),
      }];
      case 'group-messages': {
        const all = server.messages.filter((m) => (!i.before || m.seq < Number(i.before)) && (!i.until || m.seq >= Number(i.until))).map((m) => (m.fromBlocked && i.reveal === '1' ? { ...m, fromBlocked: undefined, body: 'نص مخفي' } : m));
        return [200, { groupId: 5, messages: i.until ? all : all.slice(-30), players: PLAYERS, hasMore: Boolean(i.until) || all.length > 30, myReadSeq: server.myReadSeq, channel: server.channel,
          ...(server.extras ? { extras: true } : {}), ...(i.before ? {} : { pinned: server.messages.filter((m) => server.pinned.includes(m.seq)), gone: server.gone }) }];
      }
      case 'group-send': {
        const duplicate = server.ids.has(i.clientId);
        if (!duplicate) { const m = { ...text(server.messages.at(-1).seq + 1, 1, i.body), ...(i.ayah ? { body: 'آية', ayah: i.ayah } : {}), ...(i.replyTo ? { replyTo: { seq: i.replyTo, senderId: 2, mine: false, body: 'x' } } : {}) }; server.ids.set(i.clientId, m); server.messages.push(m); }
        return [200, { groupId: 5, message: server.ids.get(i.clientId), duplicate }];
      }
      case 'group-read': server.myReadSeq = i.seq; return [200, { success: true }];
      case 'group-prefs': { const { action: _a, groupId: _g, mute, ...rest } = i; Object.assign(server.prefs, rest, mute ? { mutedUntil: '9999-12-31T00:00:00.000Z' } : {}); return [200, { success: true, ...(mute ? { mutedUntil: '9999-12-31T00:00:00.000Z' } : {}) }]; }
      case 'group-leave': server.member = false; return [200, { success: true }];
      case 'group-transfer': server.role = 'admin'; return [200, { success: true }];
      case 'group-create': return [200, { success: true, groupId: 5 }];
      case 'group-invites': return [200, { whoCanAdd: server.who, ...(server.notify === undefined ? {} : { notify: server.notify }), invites: server.invites }];
      case 'group-invite-answer': server.invites = []; if (i.accept) server.member = true; return [200, { success: true, ...(i.accept ? { groupId: 5 } : {}) }];
      case 'group-add-setting': if (i.whoCanAdd) server.who = i.whoCanAdd; if (i.notify !== undefined) server.notify = i.notify; return [200, { success: true }];
      default: return [200, { success: true, invited: true }];
    }
  };
  const deps = {
    fetch: async (url: string, init?: RequestInit) => {
      const input = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
      server.calls.push({ action: input.action, input });
      const [status, body] = (await server.fail[input.action]?.()) ?? answer(input.action, input);
      return { ok: status < 400, status, json: async () => structuredClone(body) } as any;
    },
    storage: () => ({ getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) }),
    hasToken: () => true, isActive: () => env.active, isOnline: () => env.online, random: () => 0,
    tab: () => ({ getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v), removeItem: (k: string) => void tab.delete(k) }),
  };
  const chat = createChatStore(deps);
  const store = createGroupStore(deps, chat);
  stops.push(() => { store.start(null); chat.start(null); });
  const count = (action: string) => server.calls.filter((c) => c.action === action).length;
  const begin = async () => { store.start(1); chat.allow(true); chat.start(1); await tick(); };
  return { chat, store, server, env, saved, tab, count, begin, s: () => store.getState(), t: () => store.getState().threads[5] };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW }));
// Signed out before the real clock is back: a store that still waits would go on asking for ever
afterEach(async () => { stops.splice(0).forEach((stop) => stop()); await tick(); mock.timers.reset(); });

describe('the switch', () => {
  test('hidden: an hour of use asks nothing of the groups, and the requests of the chat are as they were', async () => {
    const { store, chat, server, s, begin, saved } = setup();
    server.visible = false;
    saved.set('matin_group_outbox_1', JSON.stringify({ 5: [{ clientId: 'x', body: 'y', createdAt: '' }] }));
    await begin();
    chat.openList(); store.open(5); void store.send(5, 'سلام'); void store.loadInvites(); void store.setPrefs(5, { pinned: true }); store.changed(KEY); store.setOnline(); await store.poll();
    for (let i = 0; i < 60; i++) { mock.timers.tick(60_000); await tick(); }
    assert.deepEqual([...new Set(server.calls.map((c) => JSON.stringify(c.input)))], ['{"action":"chat-list"}']);
    assert.deepEqual([s().on, s().groups, s().openId, groupsWaiting(s()), groupChannels(s())], [false, [], null, 0, []]);
  });
  test('the chat itself hidden: nothing, and what was open goes with it', async () => {
    const off = setup(); off.store.start(1); off.chat.allow(false); off.chat.start(1); off.store.open(5); await tick();
    mock.timers.tick(600_000); await tick();
    assert.equal(off.server.calls.length, 0);
    const { chat, store, s, begin } = setup();
    await begin(); chat.openList(); store.open(5); await tick();
    chat.allow(false);
    assert.deepEqual([s().on, s().openId, s().groups, groupChannels(s())], [false, null, [], []]);
  });
  test('hidden while the app is open: by the next list, or by any route', async () => {
    const a = setup(); await a.begin(); assert.equal(a.s().on, true);
    a.server.visible = false; mock.timers.tick(LIST_POLL_MS); await tick();
    assert.equal(a.s().on, false);
    const b = setup(); await b.begin(); b.chat.openList(); b.store.open(5); await tick();
    b.server.visible = false; await b.store.poll();
    assert.deepEqual([b.s().on, b.chat.getState().visible], [false, true], 'the private chat stays');
  });
});

describe('the list', () => {
  test('one request a minute for both, after the first', async () => {
    const { server, count, begin, s } = setup();
    await begin();
    assert.deepEqual(server.calls.map((c) => c.action), ['chat-list', 'group-list']);
    assert.deepEqual([s().groups[0].name, groupsWaiting(s())], ['حلقة الفجر', 1]);
    server.messages.push(text(3, 2)); server.invites = [{ inviteId: 9 }];
    mock.timers.tick(LIST_POLL_MS); await tick();
    assert.deepEqual([count('chat-list'), count('group-list'), server.calls.at(-1)!.input.groups], [2, 1, '1']);
    assert.equal(groupsWaiting(s()), 3, 'two unread and one invitation');
  });
  test('pinned, muted and hidden: at once, and a hidden one is not counted', async () => {
    const { store, begin, s } = setup(); await begin();
    assert.equal(await store.setPrefs(5, { pinned: true, mute: 'always' }), null);
    assert.deepEqual([s().groups[0].pinned, Boolean(s().groups[0].mutedUntil), groupsWaiting(s())], [true, true, 1]);
    await store.setPrefs(5, { hidden: true });
    assert.equal(groupsWaiting(s()), 0);
  });
  test('an answer older than a change made here does not undo it', async () => {
    const { store, server, begin, s } = setup(); await begin();
    const old = { groupsVisible: true, conversations: [], groups: { groups: [{ ...s().groups[0], pinned: undefined }], players: {}, invites: 0 } };
    let give!: (v: any) => void;
    server.fail['chat-list'] = () => new Promise((r) => { give = r; });
    mock.timers.tick(LIST_POLL_MS); await tick();
    await store.setPrefs(5, { pinned: true });
    delete server.fail['chat-list'];
    give([200, old]); await tick();
    assert.equal(s().groups[0].pinned, true);
  });
});

describe('the open group', () => {
  const opened = async () => { const x = setup(); await x.begin(); x.chat.openList(); await tick(); x.store.open(5); await tick(); return x; };
  test('its messages and members; every 10 seconds, or 60 while its channel is up; not in the background', async () => {
    const { t, s, count, store, env, chat } = await opened();
    assert.deepEqual([t().status, t().messages.length, t().info!.members.length, t().newFrom, groupChannels(s())], ['ready', 2, 3, 2, [KEY]]);
    const n = count('group-messages');
    mock.timers.tick(THREAD_POLL_MS); await tick();
    assert.equal(count('group-messages'), n + 1);
    store.setLive(KEY, true); await tick();
    const m = count('group-messages');
    mock.timers.tick(THREAD_POLL_MS * 3); await tick();
    assert.equal(count('group-messages'), m);
    mock.timers.tick(LIST_POLL_MS); await tick();
    assert.equal(count('group-messages'), m + 1);
    env.active = false; mock.timers.tick(LIST_POLL_MS * 5); await tick();
    assert.equal(count('group-messages'), m + 1);
    env.active = true; chat.close();
    assert.equal(s().openId, null);
    mock.timers.tick(THREAD_POLL_MS * 6); await tick();
    assert.equal(count('group-messages'), m + 1, 'closed with the window');
  });
  test('many signals are one request, and never two in two seconds', async () => {
    const { store, server, count, t } = await opened();
    store.setLive(KEY, true); await tick();
    const n = count('group-messages');
    server.messages.push(text(3, 3));
    for (let i = 0; i < 50; i++) store.changed(KEY);
    store.changed('group-another'); await tick();
    assert.equal(count('group-messages'), n);
    mock.timers.tick(GROUP_SIGNAL_GAP_MS); await tick();
    assert.deepEqual([count('group-messages'), t().messages.at(-1)!.body], [n + 1, 'm3']);
  });
  test('what the others write shows while a message of mine is on its way, and mine is not twice', async () => {
    const { store, server, s, t } = await opened();
    const mine = text(3, 1, 'x');
    let go!: () => void;
    server.fail['group-send'] = () => new Promise((r) => { go = () => r([200, { groupId: 5, message: mine }] as any); });
    const work = store.send(5, 'x'); await tick();
    assert.equal(s().outbox[5][0].state, 'sending');
    server.messages.push(mine, text(4, 3));
    store.changed(KEY); mock.timers.tick(GROUP_SIGNAL_GAP_MS); await tick();
    assert.deepEqual([t().messages.map((m) => m.seq), s().outbox[5].length], [[1, 2, 4], 1]);
    go(); await work; await tick();
    assert.deepEqual([t().messages.map((m) => m.seq), s().outbox[5]], [[1, 2, 3, 4], undefined]);
  });
  test('somebody left: the signal comes on the old channel, and the answer brings the new one and the members of now', async () => {
    const { store, server, s, t, count } = await opened();
    const infos = count('group-info');
    server.channel = 'group-two'; server.members = [1, 2]; server.messages.push(system(3, 'left', 3));
    store.changed(KEY); mock.timers.tick(GROUP_SIGNAL_GAP_MS); await tick();
    assert.deepEqual([groupChannels(s()), t().info!.members.length, s().groups[0].members, count('group-info')], [['group-two'], 2, 2, infos + 1]);
    store.changed(KEY); mock.timers.tick(GROUP_SIGNAL_GAP_MS); await tick();
    assert.equal(t().messages.length, 3, 'the old name is nobody\'s now');
  });
  test('removed, or the group was deleted: closed here, with what was not sent and the draft', async () => {
    const { store, server, s, t, saved, count } = await opened();
    store.setDraft(5, 'مسودة');
    server.fail['group-send'] = () => [500, null];
    await store.send(5, 'لم تصل'); await tick();
    assert.equal(s().outbox[5][0].state, 'failed');
    server.member = false; await store.poll();
    assert.deepEqual([t().status, t().messages, s().groups, s().outbox, groupChannels(s())], ['gone', [], [], {}, []]);
    assert.deepEqual([...saved.keys()].filter((k) => k.startsWith('matin_group')), []);
    const n = count('group-messages');
    mock.timers.tick(THREAD_POLL_MS * 3); await tick();
    assert.equal(count('group-messages'), n, 'not asked for again');
    store.close(); assert.deepEqual(s().threads, {});
  });
  test('a private conversation and a group are never open together', async () => {
    const { chat, store, s } = await opened();
    chat.openThread({ id: 2, name: 'سعد' });
    assert.deepEqual([s().openId, chat.getState().openFriendId], [null, 2]);
    store.open(5);
    assert.deepEqual([s().openId, chat.getState().openFriendId], [5, null]);
  });
  test('older pages, and back to the newest without a gap', async () => {
    const x = setup(); x.server.messages = Array.from({ length: 75 }, (_, i) => text(i + 1, 2)); x.server.myReadSeq = 75;
    await x.begin(); x.chat.openList(); x.store.open(5); await tick();
    await x.store.loadOlder(5); await x.store.loadOlder(5);
    assert.deepEqual([x.t().messages.map((m) => m.seq), x.t().hasMore], [Array.from({ length: 75 }, (_, i) => i + 1), false]);
  });
  test('a player the leader blocked: their text only when asked for, and it stays shown', async () => {
    const { store, server, t } = await opened();
    server.messages.push({ ...text(3, 3, ''), fromBlocked: true }); await store.poll();
    assert.equal(t().messages.at(-1)!.fromBlocked, true);
    assert.equal(await store.reveal(5, 3), null);
    await store.poll();
    assert.equal(t().messages.at(-1)!.body, 'نص مخفي');
  });
});

describe('sending and reading', () => {
  test('in order, one at a time; tried again with the same number, once on the server', async () => {
    const { store, chat, server, begin, t, s } = setup(); await begin(); chat.openList(); store.open(5); await tick();
    let lose = true;
    server.fail['group-send'] = () => { if (!lose) return undefined; lose = false; const i = server.calls.at(-1)!.input; const m = text(3, 1, i.body); server.ids.set(i.clientId, m); server.messages.push(m); throw new Error('lost'); };
    await store.send(5, 'أولى'); await tick();
    const [failed] = s().outbox[5];
    assert.equal(failed.state, 'failed');
    void store.retry(5, failed.clientId); void store.send(5, 'ثانية'); await tick();
    assert.deepEqual(server.messages.slice(2).map((m) => m.body), ['أولى', 'ثانية']);
    assert.deepEqual([t().messages.map((m) => m.seq), s().outbox], [[1, 2, 3, 4], {}]);
  });
  test('without a connection it waits, and goes by itself after', async () => {
    const { store, chat, server, env, begin, s } = setup(); await begin(); chat.openList(); store.open(5); await tick();
    env.online = false; await store.send(5, 'لاحقاً');
    assert.equal(s().outbox[5][0].state, 'waiting');
    env.online = true; store.setOnline(); await tick();
    assert.equal(server.messages.at(-1).body, 'لاحقاً');
  });
  test('1000 characters, by character; muted meanwhile: the words of the server, and the field goes', async () => {
    const { store, chat, server, count, begin, s, t } = setup(); await begin(); chat.openList(); store.open(5); await tick();
    await store.send(5, 'أ'.repeat(1001)); await store.send(5, '   ');
    assert.equal(count('group-send'), 0);
    server.canWrite = false; server.fail['group-send'] = () => [403, { code: 'GROUP_MUTED', error: 'كتمك أحد المشرفين، ولا يمكنك الكتابة الآن' }];
    await store.send(5, 'سلام'); await tick();
    assert.deepEqual([s().outbox[5][0].error, t().info!.canWrite], ['كتمك أحد المشرفين، ولا يمكنك الكتابة الآن', false]);
  });
  test('read once, to the last message of the others; the count goes at once', async () => {
    const { store, chat, server, count, begin, s } = setup(); await begin(); chat.openList(); store.open(5); await tick();
    await store.markRead(5); await store.markRead(5);
    assert.deepEqual([server.myReadSeq, count('group-read'), s().groups[0].unread], [2, 1, 0]);
  });
});

describe('joining and leaving', () => {
  const INVITE = { inviteId: 9, createdAt: at(1), inviter: PLAYERS[2], group: { name: 'حلقة الفجر', description: '', icon: 1, color: 1, members: 2 } };
  test('accepted: in the list. Full: the invitation stays. Ended: it goes, with the reason', async () => {
    const { store, server, begin, s } = setup(); server.member = false; server.invites = [INVITE]; await begin();
    await store.loadInvites();
    assert.deepEqual([s().invites.length, s().whoCanAdd], [1, 'ask']);
    server.fail['group-invite-answer'] = () => [409, { code: 'GROUP_FULL', error: 'المجموعة ممتلئة' }];
    assert.deepEqual(await store.answerInvite(9, true), { error: 'المجموعة ممتلئة' });
    assert.equal(s().invites.length, 1);
    delete server.fail['group-invite-answer'];
    assert.deepEqual(await store.answerInvite(9, true), { groupId: 5 });
    assert.deepEqual([s().invites, s().inviteCount, s().groups.length], [[], 0, 1]);
    server.invites = [INVITE]; await store.loadInvites();
    server.fail['group-invite-answer'] = () => [410, { code: 'GROUP_INVITE_GONE', error: 'الدعوة لم تعد صالحة' }];
    assert.deepEqual(await store.answerInvite(9, true), { error: 'الدعوة لم تعد صالحة' });
    assert.equal(s().invites.length, 0);
  });
  test('the leader gives the lead, then leaves; a refusal to leave keeps the group', async () => {
    const { store, chat, server, begin, s, t } = setup(); await begin(); chat.openList(); store.open(5); await tick();
    assert.equal(await store.transfer(5, 2), null);
    assert.equal(t().info!.role, 'admin');
    server.fail['group-leave'] = () => [503, { error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' }];
    assert.match((await store.leave(5))!, /تعذر/);
    assert.deepEqual([s().openId, s().groups.length], [5, 1]);
    delete server.fail['group-leave'];
    assert.equal(await store.leave(5), null);
    assert.deepEqual([s().openId, s().groups, s().threads], [null, [], {}]);
  });
  test('making one: the words of the limit, and the same number when it is tried again', async () => {
    const { store, server, begin } = setup(); await begin();
    const group = { clientId: 'c', name: 'حلقة', description: '', icon: 1, color: 1 };
    server.fail['group-create'] = () => [429, { error: 'يمكنك إنشاء 3 مجموعات في اليوم على الأكثر، حاول غداً' }];
    assert.deepEqual(await store.create(group), { error: 'يمكنك إنشاء 3 مجموعات في اليوم على الأكثر، حاول غداً' });
    delete server.fail['group-create'];
    assert.deepEqual(await store.create(group), { groupId: 5 });
    assert.match(read('src/components/chat/NewGroup.tsx'), /const clientId = useRef\(newClientId\(\)\)/);
  });
  test('who may add me: shown at once, taken back when it is not saved', async () => {
    const { store, server, begin, s } = setup(); await begin(); await store.loadInvites();
    await store.setWhoCanAdd('nobody'); assert.deepEqual([s().whoCanAdd, server.who], ['nobody', 'nobody']);
    server.fail['group-add-setting'] = () => [503, null];
    assert.ok(await store.setWhoCanAdd('friends')); assert.equal(s().whoCanAdd, 'nobody');
  });
});

describe('the words and the runs', () => {
  test('a run ends with another sender, a system message, a day, five minutes, or one not sent', () => {
    const runs = (items: any[]) => runsOf(items).map((r) => `${r.newDay ? 'd' : ''}${r.first ? 'f' : ''}${r.last ? 'l' : ''}`);
    assert.deepEqual(runs([text(1, 2), text(2, 2), text(3, 2), text(4, 3), text(5, 2)]), ['df', '', 'l', 'fl', 'fl']);
    assert.deepEqual(runs([text(1, 2), system(2, 'left', 3), text(3, 2)]), ['dfl', 'fl', 'fl']);
    assert.deepEqual(runs([text(1, 2), { ...text(2, 2), createdAt: at(400) }]), ['dfl', 'fl']);
    assert.deepEqual(runs([text(1, 2), { ...text(2, 2), createdAt: at(200_000) }]), ['dfl', 'dfl']);
    assert.deepEqual(runs([{ ...text(1, 1), status: 'failed' }, text(2, 1)]), ['dfl', 'fl']);
  });
  test('system messages, to others and to me; a deleted account; one from a newer server', () => {
    const say = (event: string, actorId: number | null, targetId: number | null, me = 9) => systemText({ event, actorId, targetId }, PLAYERS, me);
    assert.deepEqual([say('created', 1, null), say('created', 1, null, 1), say('joined', null, 2), say('added', 1, 2), say('added', 1, 2, 2), say('left', null, 3), say('removed', 1, 3), say('leader', null, 2), say('leader', 1, 2, 2)], [
      'أنشأ أحمد المجموعة', 'أنشأت المجموعة', 'انضم سعد إلى المجموعة', 'أضاف أحمد سعد إلى المجموعة', 'أضافك أحمد إلى المجموعة', 'غادر خالد المجموعة',
      'أُزيل خالد من المجموعة', 'انتقلت قيادة المجموعة إلى سعد', 'انتقلت إليك قيادة المجموعة']);
    assert.equal(say('left', null, null), 'غادر لاعب محذوف المجموعة');
    assert.ok(say('poll_closed', null, null));
    assert.deepEqual([say('renamed', 1, null), say('edited', 1, null, 1), say('admin_on', 1, 2), say('admin_off', 1, 2, 2), say('write_admins', 1, null)],
      ['غيّر أحمد اسم المجموعة', 'عدّلت بيانات المجموعة', 'أصبح سعد مشرفاً', 'لم تعد مشرفاً في المجموعة', 'الكتابة الآن للمشرفين فقط']);
    assert.deepEqual([1, 2, 3, 10, 11].map(membersLabel), ['عضو واحد', 'عضوان', '3 أعضاء', '10 أعضاء', '11 عضواً']);
  });
});

describe('looking after a group, and its link (phase 3)', () => {
  const TOKEN = 'Ab_-'.repeat(8);
  test('a link, a text around it, or the token alone; nothing else', () => {
    const url = groupLinkUrl(TOKEN, 'https://site.example');
    assert.equal(url, `https://site.example/group#${TOKEN}`);
    for (const good of [url, ` ${TOKEN} `, `انضم إلينا: ${url}\nأهلاً`, `https://site.example/group/#${TOKEN}`]) assert.equal(readGroupLink(good), TOKEN, good);
    for (const bad of ['', 'https://site.example/group', `${url}x`, TOKEN.slice(1), `https://site.example/room#${TOKEN}`, `كلام ${TOKEN}`]) assert.equal(readGroupLink(bad), null, bad);
  });
  test('opened by a link: kept until the switch is known, then the screen of joining, once; forgotten while the links are off', async () => {
    const a = setup(); a.server.links = true; a.store.openFromLink(TOKEN);
    assert.equal(a.tab.get(GROUP_LINK_KEY), TOKEN);
    await a.begin();
    assert.deepEqual([a.s().links, a.s().linkAsked, a.chat.getState().isOpen, a.chat.getState().panel, a.tab.size], [true, TOKEN, true, 'group-join', 0]);
    assert.equal(a.count('group-join') + a.count('group-link-preview'), 0, 'joining is never by itself');
    assert.deepEqual([a.store.linkTaken(), a.store.linkTaken()], [TOKEN, null], 'once: twice would be two tries'); a.chat.close();
    mock.timers.tick(LIST_POLL_MS); await tick();
    assert.deepEqual([a.s().linkAsked, a.chat.getState().isOpen], [null, false]);
    const b = setup(); b.store.openFromLink(TOKEN); await b.begin();
    assert.deepEqual([b.s().links, b.s().linkAsked, b.chat.getState().isOpen, b.tab.size], [false, null, false, 0]);
  });
  test('the links turned off meanwhile: by the next list, or by any route of theirs', async () => {
    const a = setup(); a.server.links = true; await a.begin(); a.chat.openList(); a.store.open(5); await tick();
    a.server.fail['group-link'] = () => [403, { code: 'GROUP_LINKS_OFF', error: 'روابط الدعوة غير متاحة حالياً' }];
    assert.deepEqual(await a.store.loadLink(5), { error: 'روابط الدعوة غير متاحة حالياً' });
    assert.deepEqual([a.s().links, a.s().on], [false, true]);
    const b = setup(); b.server.links = true; await b.begin(); b.server.links = false; mock.timers.tick(LIST_POLL_MS); await tick();
    assert.equal(b.s().links, false);
  });
  test('waiting requests are counted, and the count follows the answer', async () => {
    const { store, chat, server, s, t, begin } = setup();
    server.links = true; server.requests = 2; await begin(); chat.openList(); await tick();
    assert.equal(groupsWaiting(s()), 1 + 2);
    store.open(5); await tick();
    server.requests = 0;
    assert.equal(await store.answerRequest(5, 9, true), null);
    assert.deepEqual([server.calls.find((c) => c.action === 'group-request-answer')!.input.requestId, t().info!.requests, s().groups[0].requests], [9, 0, undefined]);
  });
  test('every change asks for the information again; a refusal gives the words of the server and asks too', async () => {
    const { store, chat, server, count, begin } = setup();
    await begin(); chat.openList(); store.open(5); await tick();
    const sent: [string, any, () => Promise<any>][] = [
      ['group-update', { name: 'اسم' }, () => store.update(5, { name: 'اسم' })], ['group-settings', { write: 'admins' }, () => store.saveSettings(5, { write: 'admins' })],
      ['group-role', { playerId: 2, role: 'admin' }, () => store.setRole(5, 2, 'admin')], ['group-mute-member', { playerId: 2, hours: 8 }, () => store.muteMember(5, 2, 8)],
      ['group-remove', { playerId: 2 }, () => store.remove(5, 2)], ['group-ban', { playerId: 2 }, () => store.remove(5, 2, true)], ['group-unban', { playerId: 2 }, () => store.unban(5, 2)],
      ['group-link-stop', {}, () => store.stopLink(5)],
    ];
    for (const [action, input, run] of sent) {
      const before = count('group-info');
      assert.equal(await run(), null, action);
      assert.deepEqual(server.calls.find((c) => c.action === action)!.input, { action, groupId: 5, ...input });
      assert.ok(count('group-info') > before, action);
    }
    server.fail['group-role'] = () => [403, { code: 'GROUP_FORBIDDEN', error: 'ليس لديك صلاحية' }];
    const before = count('group-info');
    assert.equal(await store.setRole(5, 2, 'member'), 'ليس لديك صلاحية'); await tick();
    assert.ok(count('group-info') > before);
  });
  test('a link pressed in a message opens its group in the app, from a private chat or a group; nothing while the links are off', async () => {
    assert.equal(groupLinkIn(TOKEN), null, 'a word of a message is not a link');
    const { store, chat, server, s, begin } = setup();
    server.links = true; await begin(); chat.openList(); store.open(5); await tick();
    store.openLink(TOKEN); await tick();
    assert.deepEqual([s().linkAsked, s().openId, chat.getState().openFriendId, chat.getState().panel, chat.getState().isOpen], [TOKEN, null, null, 'group-join', true]);
    const off = setup(); await off.begin(); off.chat.openList(); off.store.openLink(TOKEN); await tick();
    assert.deepEqual([off.s().linkAsked, off.chat.getState().panel], [null, null]);
  });
  test('let in by a link: in the list at once, and it opens', async () => {
    const { store, chat, server, s, begin } = setup();
    server.links = true; server.member = false; await begin(); chat.openList(); await tick();
    assert.equal(s().groups.length, 0);
    server.fail['group-join'] = () => { server.member = true; return [200, { status: 'member', groupId: 5 }]; };
    assert.deepEqual(await store.followLink(TOKEN, true), { status: 'member', groupId: 5 });
    assert.equal(s().groups[0].groupId, 5);
  });
  test('deleted by the leader: gone from here at once; refused: it stays', async () => {
    const { store, chat, server, s, begin } = setup();
    await begin(); chat.openList(); store.open(5); await tick();
    server.fail['group-delete'] = () => [403, { code: 'GROUP_FORBIDDEN', error: 'لا' }];
    assert.equal(await store.destroy(5), 'لا');
    assert.deepEqual([s().openId, s().groups.length], [5, 1]);
    delete server.fail['group-delete'];
    server.member = false;
    assert.equal(await store.destroy(5), null);
    assert.deepEqual([s().openId, s().groups.length], [null, 0]);
  });
  test('back from a screen of the information goes to it; the end of a time is today, tomorrow or a date', () => {
    assert.deepEqual([panelBefore('group-link'), panelBefore('group-info'), panelBefore('group-join'), panelBefore(null)], ['group-info', null, null, null]);
    const now = new Date(2026, 11, 25, 12);
    const words = (d: number) => untilLabel(new Date(2026, 11, 25 + d, 13).toISOString(), now);
    assert.match(words(0), /^اليوم /); assert.match(words(1), /^غداً /); assert.doesNotMatch(words(7), /اليوم|غداً|أمس/);
    assert.deepEqual([1, 2, 3, 11].map(requestsLabel), ['طلب انضمام واحد', 'طلبا انضمام', '3 طلبات انضمام', '11 طلب انضمام']);
  });
});

describe('one message', () => {
  const openGroup = async (messages: any[] = [system(1, 'created', null, 1), text(2, 2), text(3, 1)]) => {
    const all = setup();
    // A long one was read: it opens at its end
    Object.assign(all.server, { extras: true, messages, ...(messages.length > 30 ? { myReadSeq: messages.at(-1).seq } : {}) });
    await all.begin(); all.chat.openList(); all.store.open(5); await tick();
    all.server.calls.length = 0;
    return { ...all, last: (action: string) => all.server.calls.filter((c) => c.action === action).at(-1)?.input, seqs: () => all.t().messages.map((m) => m.seq), one: (seq: number) => all.t().messages.find((m) => m.seq === seq)! };
  };
  const refused = (status: number, code: string) => () => [status, { code, error: 'مرفوض' }];

  test('an answer and a verse: only their numbers go; kept with what was not sent, on this device', async () => {
    const { store, server, saved, last, s, t } = await openGroup();
    await store.send(5, 'نعم', { seq: 2, mine: false, body: 'm2', senderId: 2 }); await tick();
    assert.deepEqual([last('group-send').body, last('group-send').replyTo, t().messages.at(-1)!.replyTo!.seq], ['نعم', 2, 2]);
    await store.sendAyah(5, { surah: 2, ayah: 255 }); await tick();
    assert.deepEqual([last('group-send').ayah, last('group-send').body, 'replyTo' in last('group-send')], [{ surah: 2, ayah: 255 }, undefined, false]);
    await store.sendPage(5, 604); await tick();
    assert.deepEqual([last('group-send').page, last('group-send').body, last('group-send').ayah], [604, undefined, undefined]);
    const n = server.calls.length;
    await store.sendPage(5, 605); await store.sendAyah(5, { surah: 2, ayah: 999 });
    assert.equal(server.calls.length, n, 'no such verse');
    server.fail['group-send'] = refused(429, 'RATE_LIMITED');
    await store.sendAyah(5, { surah: 1, ayah: 1 }, { seq: 2, mine: false, body: 'm2', senderId: 2 }); await tick();
    assert.equal(s().outbox[5][0].state, 'failed');
    const again = setup(); saved.forEach((v, k) => again.saved.set(k, v)); await again.begin();
    assert.deepEqual([again.s().outbox[5][0].ayah, again.s().outbox[5][0].replyTo], [{ surah: 1, ayah: 1 }, { seq: 2, mine: false, body: 'm2', senderId: 2 }]);
  });

  test('a reaction is counted at once, changed, and taken back when it is refused', async () => {
    const counted = { ...text(2, 2), reaction: 1, reactions: [{ n: 1, count: 2 }] };
    assert.deepEqual(withReaction(counted, 3).reactions, [{ n: 1, count: 1 }, { n: 3, count: 1 }]);
    assert.deepEqual([withReaction(counted, 0).reactions, withReaction({ ...text(2, 2), reaction: 1, reactions: [{ n: 1, count: 1 }] }, 0).reactions], [[{ n: 1, count: 1 }], undefined]);
    const { store, server, last, one } = await openGroup([counted, text(3, 1)]);
    const slow = held([200, { success: true }]);
    server.fail['group-react'] = slow.fail;
    const work = store.react(5, 2, 4); await tick();
    assert.deepEqual([one(2).reaction, one(2).reactions], [4, [{ n: 1, count: 1 }, { n: 4, count: 1 }]]);
    slow.go(); assert.equal(await work, null);
    assert.deepEqual(last('group-react'), { action: 'group-react', groupId: 5, seq: 2, reaction: 4 });
    server.fail['group-react'] = refused(403, 'GROUP_SUSPENDED');
    server.fail['group-messages'] = refused(503, 'X');
    assert.equal(await store.react(5, 2, 2), 'مرفوض');
    assert.equal(one(2).reaction, 4);
    assert.ok(last('group-info'), 'the screen learns that it was suspended');
  });

  test('deleted for me: gone here; for all: a mark in its place. The answers to it lose its text', async () => {
    const quoting = (seq: number, to: number) => ({ ...text(seq, 2), replyTo: { seq: to, senderId: 1, mine: true, body: 'سر' } });
    const { store, server, seqs, one, t } = await openGroup([text(2, 2), text(3, 1), text(4, 2), quoting(5, 3), quoting(6, 2)]);
    server.fail['group-messages'] = refused(503, 'X');
    assert.equal(await store.deleteForMe(5, 2), null);
    assert.deepEqual([seqs(), one(6).replyTo!.missing, one(6).replyTo!.body], [[3, 4, 5, 6], true, '']);
    assert.equal(await store.deleteForAll(5, 3), null); assert.equal(await store.deleteForAll(5, 4), null);
    assert.deepEqual([one(3).deleted, one(3).deletedByAdmin, one(3).body, one(4).deletedByAdmin, one(5).replyTo!.missing], [true, undefined, '', true, true]);
    server.fail['group-delete-for-all'] = refused(403, 'GROUP_TOO_LATE');
    assert.equal(await store.deleteForAll(5, 5), 'مرفوض'); assert.ok(!one(5).deleted);
    // The message is not there any more: only it, not the whole group
    server.fail['group-delete-for-me'] = refused(404, 'GROUP_NO_MESSAGE');
    assert.equal(await store.deleteForMe(5, 5), 'مرفوض'); await tick(); assert.equal(t().status, 'ready');
    server.fail['group-delete-for-me'] = refused(404, 'GROUP_NOT_FOUND');
    await store.deleteForMe(5, 5); assert.equal(t().status, 'gone');
  });

  test('pinned: brought by the newest page, and by the signal to the others', async () => {
    const { store, server, t, last } = await openGroup();
    server.pinned = [2];
    assert.equal(await store.pin(5, 2, true), null);
    assert.deepEqual([last('group-pin-message').pinned, t().pinned.map((m) => m.seq), t().extras], [true, [2], true]);
    server.pinned = [];
    store.changed(KEY); mock.timers.tick(GROUP_SIGNAL_GAP_MS + 1000); await tick();
    assert.deepEqual(t().pinned, []);
    server.fail['group-pin-message'] = refused(409, 'GROUP_PINS_FULL');
    assert.equal(await store.pin(5, 3, true), 'مرفوض');
  });

  test('back to an older message in one request; one deleted since it was loaded goes', async () => {
    const { store, server, seqs, one, last, count } = await openGroup(Array.from({ length: 90 }, (_, i) => text(i + 1, 2)));
    assert.equal(seqs()[0], 61);
    assert.equal(await store.loadUntil(5, 10), true);
    assert.deepEqual([seqs()[0], seqs().length, last('group-messages').until, count('group-messages')], [10, 81, '10', 1]);
    assert.equal(await store.loadUntil(5, 500), false);
    server.gone = [{ seq: 12, byAdmin: true }, { seq: 13 }];
    store.changed(KEY); mock.timers.tick(GROUP_SIGNAL_GAP_MS + 1000); await tick();
    assert.deepEqual([one(12).deletedByAdmin, one(12).body, one(13).deleted, one(13).deletedByAdmin, one(14).deleted, seqs()[0]], [true, '', true, undefined, undefined, 10]);
  });

  test('forwarding: friends and groups together, five at most; each has its answer', async () => {
    const { store, server, last } = await openGroup();
    const to: any[] = [{ friendId: 2, clientId: 'a' }, { groupId: 2, clientId: 'b' }, { groupId: 9, clientId: 'c' }];
    server.fail['group-forward'] = () => [200, { results: [{ friendId: 2, ok: true, warning: 'x' }, { groupId: 2, ok: false, code: 'GROUP_MUTED', error: 'كتمك أحد المشرفين' }, { groupId: 9, ok: true }] }];
    const r = await store.forward(5, 2, to);
    assert.deepEqual([[...r.failed], r.warned], [[[-2, 'كتمك أحد المشرفين']], true], 'the friend 2 and the group 2 are not mixed');
    assert.deepEqual(last('group-forward'), { action: 'group-forward', groupId: 5, seq: 2, to });
    const n = server.calls.filter((c) => c.action === 'group-forward').length;
    assert.equal((await store.forward(5, 2, Array.from({ length: 6 }, (_, i) => ({ groupId: i + 1, clientId: `${i}` })))).failed.size, 6);
    assert.equal(server.calls.filter((c) => c.action === 'group-forward').length, n);
  });
});

describe('reports and blocks (phase 5)', () => {
  test('a report: only what it is about goes; the answer is for the form, and nothing here changes', async () => {
    const { store, chat, server, s, t, begin } = setup();
    await begin(); chat.openList(); store.open(5); await tick();
    const before = [t().messages.length, server.calls.length];
    assert.deepEqual(await store.report(5, { kind: 'message', seq: 2 }, 'other', 'ملاحظة'), { ok: true, message: '' });
    assert.deepEqual(server.calls.at(-1), { action: 'group-report', input: { action: 'group-report', groupId: 5, kind: 'message', seq: 2, reason: 'other', note: 'ملاحظة' } });
    server.fail['group-report'] = () => [409, { code: 'GROUP_REPORT_REPEATED', error: 'أبلغت عن هذا من قبل' }];
    assert.deepEqual(await store.report(5, { kind: 'group' }, 'other', ''), { ok: false, message: 'أبلغت عن هذا من قبل' });
    await tick();
    assert.deepEqual([t().messages.length, server.calls.length, s().openId, t().status], [before[0], before[1] + 2, 5, 'ready']);
  });
  test('the groups of before: the list and one of them, and the words of the server when it refuses', async () => {
    const { store, server, begin } = setup(); await begin();
    server.fail['group-past'] = () => [200, server.calls.at(-1)!.input.groupId ? { groupId: 9, messages: [], players: {} } : { past: [{ groupId: 9 }] }];
    assert.deepEqual(await store.loadPast(), { found: [{ groupId: 9 }] });
    assert.deepEqual(await store.loadPastGroup(9), { found: { groupId: 9, messages: [], players: {} } });
    server.fail['group-past'] = () => [404, { code: 'GROUP_NOT_FOUND', error: 'المجموعة غير موجودة' }];
    assert.deepEqual(await store.loadPastGroup(9), { error: 'المجموعة غير موجودة' });
  });
  test('somebody was blocked: the open group is read again, and what was read before does not come back', async () => {
    const { store, chat, server, t, begin } = setup();
    server.messages.push(text(3, 3), text(4, 2));
    await begin(); chat.openList(); store.open(5); await tick();
    assert.equal(t().messages.length, 4);
    const slow = held([200, { groupId: 5, messages: [...server.messages], players: PLAYERS, hasMore: false, myReadSeq: 0, channel: KEY }]);
    server.fail['group-messages'] = slow.fail;
    void store.poll();
    delete server.fail['group-messages'];
    await tick();
    server.messages = server.messages.filter((m) => m.senderId !== 2);
    store.blocksChanged();
    assert.deepEqual([t().messages.length, t().status], [0, 'loading']);
    slow.go(); await tick();
    assert.deepEqual([t().messages.map((m: any) => m.seq), t().status], [[1, 3], 'ready']);
  });
});

describe('what the screens show', () => {
  const app: any = { view: 'home', playerId: 1, pendingFriendRequestsCount: 0, blockedPlayers: [], handleOpenPlayerProfile() {} };
  let W: any; let B: any; let T: any; let I: any; let V: any; let L: any; let N: any; let G: any; let R: any; let M: any; let K: any;
  let X: any; let A: any; let Y: any; let E: any;
  before(async () => {
    mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
    [W, B, T, I, V, L, N, G, R, M, K] = await Promise.all([
      import('../src/components/chat/ChatWindow.tsx'), import('../src/components/chat/ChatButton.tsx'), import('../src/components/chat/GroupThread.tsx'),
      import('../src/components/chat/GroupInfo.tsx'), import('../src/components/chat/GroupInvites.tsx'), import('../src/components/chat/ChatList.tsx'),
      import('../src/components/chat/NewGroup.tsx'), import('../src/components/chat/GroupIcon.tsx'), import('../src/components/chat/ChatSettings.tsx'),
      import('../src/components/chat/GroupManage.tsx'), import('../src/components/chat/GroupLinks.tsx'),
    ]);
    [X, A, Y, E] = await Promise.all([
      import('../src/components/chat/GroupReports.tsx'), import('../src/components/Admin/GroupReportsPanel.tsx'), import('../src/components/Settings/MyReportsPage.tsx'), import('../src/components/Admin/PermissionEditor.tsx'),
    ]);
  });
  const chat0 = chatStore.getState(); const group0 = groupStore.getState();
  const show = (C: any, props: any, groups: any = {}, chat: any = {}) => {
    const a = mock.method(chatStore, 'getState', () => ({ ...chat0, visible: true, isOpen: true, listStatus: 'ready', ...chat }));
    const b = mock.method(groupStore, 'getState', () => ({ ...group0, listStatus: 'ready', players: PLAYERS, ...groups }));
    try { return renderToStaticMarkup(React.createElement(C, props)); } finally { a.mock.restore(); b.mock.restore(); }
  };
  const group = (over: any = {}) => ({ groupId: 5, name: 'حلقة الفجر', icon: 1, color: 2, role: 'member', members: 3, unread: 2, activeAt: at(3), lastMessage: text(3, 2, 'سلام'), ...over });
  const info = (over: any = {}): any => ({
    groupId: 5, name: 'حلقة الفجر', description: 'وصف الحلقة', icon: 1, color: 2, createdAt: at(1), role: 'leader', canWrite: true, canAdd: true, maxMembers: 30,
    members: [{ player: PLAYERS[1], role: 'leader', joinedAt: at(1) }, { player: PLAYERS[2], role: 'admin', joinedAt: at(2) }, { player: PLAYERS[3], role: 'member', joinedAt: at(3) }], ...over,
  });
  const thread = (over: any = {}): any => ({ groupId: 5, status: 'ready', info: info(), messages: [], hasMore: false, loadingOlder: false, myReadSeq: 0, newFrom: 0, channel: KEY, warned: false, pinned: [], extras: true, ...over });
  const c = (name: string, s: number, over: any = {}) => ({ conversationId: s, player: { id: s + 100, name }, unread: 0, lastMessage: { seq: 1, mine: false, body: 'x', createdAt: at(s) }, ...over });

  test('hidden: the window and the button are what they were, without a word of the groups', () => {
    const html = show(W.ChatWindow, {}, { on: false }, { conversations: [c('سعد', 1)] });
    assert.doesNotMatch(html, /مجموعة|المجموعات|إعدادات الشات/);
    assert.match(html, /<span>طلبات الصداقة<\/span>/);
    assert.doesNotMatch(show(B.ChatButton, {}, { on: false, inviteCount: 3, groups: [group()] }), /data-chat-unread/);
    for (const panel of ['new-group', 'settings']) assert.match(show(W.ChatWindow, {}, { on: false }, { panel }), /متين شات|شات/);
  });
  test('the information shows six members, and the rest behind a button; no button for six', () => {
    const page = (n: number) => show(I.GroupInfo, { info: info({ members: Array.from({ length: n }, (_, i) => ({ player: P(i + 1, `لاعب ${i + 1}`), role: i ? 'member' : 'leader', joinedAt: at(i) })) }), group: group(), me: 1, onMute() {}, onReport() {}, onBlock() {} }, { on: true });
    const rows = (html: string) => html.match(/data-group-role=/g)!.length;
    assert.equal(rows(page(10)), 6);
    assert.match(page(10), /data-more-members[^>]*aria-expanded="false"[\s\S]*إظهار المزيد \(4\)/);
    assert.match(page(10), /10 أعضاء/);
    assert.equal(rows(page(6)), 6);
    assert.doesNotMatch(page(6), /data-more-members/);
  });
  test('a new group begins in the new conversation, over the friends; not while the groups are hidden', () => {
    const page = (on: boolean) => show(W.ChatWindow, {}, { on }, { panel: 'new' });
    assert.match(page(true), /محادثة جديدة<\/h2>[\s\S]*data-new-group[\s\S]*data-plus[\s\S]*إنشاء مجموعة جديدة/);
    assert.doesNotMatch(page(false), /data-new-group/);
    const src = read('src/components/chat/NewChat.tsx');
    assert.ok(src.indexOf('<NewGroupRow />') < src.indexOf('<GroupTitle>أصدقاء لم تراسلهم بعد'));
    assert.equal(src.split("openPanel('new-group')").length, 2, 'one place only');
    assert.doesNotMatch(src, /group-join|الانضمام برابط/, 'a link is pressed, not pasted from the menu');
  });
  test('shown: one list with the private chats, pinned first and then the newest; the count on the button', () => {
    const order = L.listTogether([c('أ', 9), c('ب', 2, { pinned: true })], [group({ groupId: 7, activeAt: at(5) }), group({ pinned: true })]).map((e: any) => e.chat?.player.name ?? e.group.groupId);
    assert.deepEqual(order, [5, 'ب', 'أ', 7]);
    const html = show(W.ChatWindow, {}, { on: true, inviteCount: 1, groups: [group(), group({ groupId: 6, name: 'مخفية', hidden: true })] }, { conversations: [c('سعد', 1)] });
    assert.match(html, /حلقة الفجر[\s\S]*<bdi>سعد<\/bdi>: <bdi>سلام<\/bdi>[\s\S]*2 غير مقروءة/);
    assert.match(html, /aria-label="إعدادات الشات"/);
    assert.match(html, /المجموعات المخفية \(1\)/);
    assert.doesNotMatch(html, /خيارات مجموعة مخفية/, 'folded');
    assert.match(show(B.ChatButton, {}, { on: true, inviteCount: 1, groups: [group()] }), /data-chat-unread[^>]*>3</);
  });
  test('the name once over a run and the picture beside its last message; mine without either; system in the middle', () => {
    const messages = [system(1, 'created', null, 1), text(2, 2), text(3, 2), text(4, 2), text(5, 3), text(6, 1), text(7, 2), system(8, 'left', 3)];
    const html = show(T.GroupThread, { thread: thread({ messages }), outgoing: [], onBack() {} }, { on: true });
    const parts = [...html.matchAll(/data-group-sender[^>]*><bdi>([^<]+)|data-group-avatar[^>]*aria-label="بروفايل ([^"]+)"|data-message="(\w+)" data-id="(\d+)"|data-group-system="(\w+)"/g)]
      .map((m) => (m[1] ? `name ${m[1]}` : m[2] ? `picture ${m[2]}` : m[3] ? `${m[3]} ${m[4]}` : m[5]));
    // The picture comes first in its line: before the message it is beside
    assert.deepEqual(parts, ['created', 'theirs 2', 'name سعد', 'theirs 3', 'picture سعد', 'theirs 4', 'picture خالد', 'theirs 5', 'name خالد', 'mine 6', 'picture سعد', 'theirs 7', 'name سعد', 'left']);
    assert.match(html, /3 أعضاء/);
    assert.match(html, /اليوم|أمس|\d/);
    assert.match(html, /<textarea/);
    assert.match(html, /aria-label="إرسال آية أو صفحة"/);
  });
  test('gone, suspended, muted, for the admins only: told, without a field', () => {
    const html = (over: any) => show(T.GroupThread, { thread: thread(over), outgoing: [], onBack() {} }, { on: true });
    assert.match(html({ status: 'gone', info: null }), /لم تعد في هذه المجموعة[\s\S]*رجوع إلى المحادثات/);
    for (const [more, words] of [[{ suspended: true }, /موقوفة من الإدارة/], [{ writeMutedUntil: at(9999) }, /كتمك أحد المشرفين حتى/], [{}, /المشرفون فقط يكتبون/]] as const) {
      const page = html({ info: info({ canWrite: false, ...more }) });
      assert.match(page, words); assert.doesNotMatch(page, /<textarea/);
    }
  });
  test('the information: the roles, the description, adding only for who may', () => {
    const page = (over: any = {}) => show(I.GroupInfo, { info: info(over), group: group(), me: 1, onMute() {} }, { on: true });
    assert.deepEqual([...page().matchAll(/data-group-role="(\w+)"/g)].map((m) => m[1]), ['leader', 'admin', 'member']);
    assert.match(page(), /وصف الحلقة[\s\S]*قائد[\s\S]*مشرف[\s\S]*عضو[\s\S]*مغادرة المجموعة/);
    assert.match(page(), /إضافة/); assert.doesNotMatch(page({ canAdd: false }), /<span[^>]*>إضافة</);
    const leader = show(I.LeaderLeaves, { others: info().members.slice(1), busy: false, onLeave() {}, onGive() {}, onClose() {} });
    assert.match(leader, /تنتقل القيادة تلقائياً[\s\S]*اختيار القائد ثم المغادرة[\s\S]*المغادرة الآن/);
  });
  test('the invitation, and a refusal that says no more than the server did', () => {
    const invite = { inviteId: 9, createdAt: at(1), inviter: PLAYERS[2], group: { name: 'حلقة الفجر', description: 'وصف', icon: 1, color: 1, members: 2 } };
    const html = show(V.InviteCard, { invite, busy: false, onAnswer() {}, error: 'المجموعة ممتلئة' });
    assert.match(html.replace(/<[^>]+>/g, ''), /سعد أضافك إلى مجموعة حلقة الفجر، هل تقبل؟/);
    assert.match(html, /role="alert"[^>]*>المجموعة ممتلئة[\s\S]*قبول[\s\S]*رفض/);
  });
  test('a new group: 12 shapes and 8 colours, no pictures; the settings: four choices, one chosen', () => {
    assert.deepEqual([G.GROUP_SHAPES.length, G.GROUP_TINTS.length], [GROUP_ICONS, GROUP_COLORS]);
    for (let i = 1; i <= GROUP_ICONS; i++) assert.ok(readFileSync(new URL(`../public/group-icons/${i}.webp`, import.meta.url)).length < 30_000, `picture ${i}`);
    assert.match(show(G.GroupIcon, { icon: 12, color: 1 }), /src="\/group-icons\/12\.webp"/);
    assert.match(show(G.GroupIcon, { icon: 99, color: 99 }), /src="\/group-icons\/1\.webp"/, 'unknown: the first');
    const html = show(N.NewGroup, {}, { on: true });
    assert.equal((html.match(/role="radio"/g) || []).length, 20);
    assert.doesNotMatch(html, /type="file"/);
    assert.deepEqual([N.nameProblem('أ'), N.nameProblem('أب'), N.nameProblem('أ'.repeat(40)), N.nameProblem('أ'.repeat(41))].map(Boolean), [true, false, false, true]);
    assert.match(show(R.ChatSettings, {}, { on: true, whoCanAdd: 'ask' }), /من يستطيع إضافتي إلى مجموعة[\s\S]*اطلب إذني/);
    assert.match(show(M.SettingSheet, { choice: R.ADD_CHOICE, value: 'ask', busy: null, onPick() {}, onClose() {} }), /aria-checked="true"[\s\S]*اطلب إذني[\s\S]*aria-checked="false"[\s\S]*أصدقائي مباشرة[\s\S]*أي أحد مباشرة[\s\S]*لا أحد/);
  });
  test('the messages: a quote, the counted reactions, deleted by an admin, a verse, forwarded, and the pinned one above', () => {
    const messages = [
      { ...text(2, 2), reaction: 1, reactions: [{ n: 1, count: 3 }, { n: 5, count: 1 }] },
      { ...text(3, 1), replyTo: { seq: 2, senderId: 2, mine: false, body: 'سؤال' } }, { ...text(4, 3), replyTo: { seq: 1, mine: false, body: '', missing: true } },
      { ...text(5, 3, ''), deleted: true, deletedByAdmin: true }, { ...text(6, 3, ''), deleted: true },
      { ...text(7, 2, 'آية سورة البقرة رقم 255'), ayah: { surah: 2, ayah: 255 }, forwarded: true },
    ];
    const page = (over: any = {}) => show(T.GroupThread, { thread: thread({ messages, pinned: [text(3, 1), text(2, 2)], ...over }), outgoing: [], onBack() {} }, { on: true });
    const html = page();
    assert.match(html, /التفاعلات: قلب 3 \(منها تفاعلك\)، دعاء 1/);
    assert.match(html, />سعد<\/span><span[^>]*>سؤال</); assert.match(html, /رد على رسالة[\s\S]*الرسالة غير متاحة/);
    assert.deepEqual([(html.match(/حذف أحد المشرفين هذه الرسالة/g) || []).length, (html.match(/حُذفت هذه الرسالة/g) || []).length], [1, 1]);
    assert.match(html, /معاد توجيهها[\s\S]*data-chat-ayah/);
    assert.match(html, /data-group-pinned="3"[\s\S]*رسالة مثبّتة[\s\S]*1 من 2/);
    assert.doesNotMatch(page({ pinned: [] }), /data-group-pinned/);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
  });
  test('who is offered to delete for everyone: the same rule as the server', () => {
    const now = Date.parse(at(0)) + 10_000_000;
    const m = (senderId: number, ago = 0) => ({ mine: senderId === 1, senderId, createdAt: new Date(now - ago).toISOString() });
    const may = (role: string, message: any, over: any = {}) => T.mayDeleteForAll(info({ role, ...over }), message, now);
    const HOUR = 3_600_000;
    assert.deepEqual([may('member', m(1)), may('member', m(1, HOUR)), may('member', m(3))], [true, false, false]);
    assert.deepEqual([may('admin', m(1, HOUR)), may('admin', m(3, 9 * HOUR)), may('admin', m(2)), may('admin', m(99))], [false, true, false, true], 'the player 2 is an admin; 99 left');
    assert.deepEqual([may('leader', m(1, 9 * HOUR)), may('leader', m(2)), may('leader', m(2), { suspended: true }), T.mayDeleteForAll(null, m(1), now)], [true, true, false, false]);
  });
  test('forwarding: my groups over my friends, without the suspended and the hidden; no word of groups while there are none', async () => {
    const { ForwardSheet } = await import('../src/components/chat/ForwardSheet.tsx');
    const sheet = (groups: any[]) => show(ForwardSheet, { text: 'نص', forward: async () => ({ failed: new Map(), warned: false }), groups, viewerId: '1', blocked: [], chatBlockedIds: [], onClose() {}, friends: [PLAYERS[2]] });
    const html = sheet([group(), group({ groupId: 6, name: 'موقوفة', suspended: true }), group({ groupId: 7, name: 'مخفية', hidden: true })]);
    assert.match(html, /المجموعات[\s\S]*حلقة الفجر[\s\S]*الأصدقاء[\s\S]*سعد/); assert.doesNotMatch(html, /موقوفة|مخفية/);
    assert.doesNotMatch(sheet([]), /مجموعة|المجموعات/);
  });
  const SETTINGS = { write: 'all', add: 'admins', slow: 0, join: 'direct', edit: 'admins', link: 'admins' };
  test('what each may do to each member', () => {
    const m = (id: number, role: string, over: any = {}) => ({ player: PLAYERS[id], role, joinedAt: at(1), ...over });
    const may = M.memberActions;
    assert.deepEqual(may('leader', m(2, 'member'), 1), ['admin-on', 'mute', 'lead', 'remove', 'ban']);
    assert.deepEqual(may('leader', m(2, 'admin', { mutedUntil: at(9999) }), 1), ['admin-off', 'unmute', 'lead', 'remove', 'ban']);
    assert.deepEqual(may('admin', m(2, 'member'), 1), ['mute', 'remove', 'ban']);
    assert.deepEqual(may('leader', m(2, 'admin'), 1, true), ['remove', 'ban'], 'stopped by the app');
    // SQL 64: the first leader makes another instead of passing the lead on; who was made has no say over a leader
    const [first, second] = [{ owner: true, canCoLead: true }, { owner: false }];
    assert.deepEqual(may('leader', m(2, 'member'), 1, false, first), ['admin-on', 'mute', 'co-lead-on', 'remove', 'ban']);
    assert.deepEqual(may('leader', m(2, 'leader'), 1, false, first), ['mute', 'co-lead-off', 'remove', 'ban']);
    assert.deepEqual(may('leader', m(3, 'admin'), 2, false, second), ['admin-off', 'mute', 'remove', 'ban']);
    assert.deepEqual(may('leader', m(1, 'leader'), 2, false, second), []);
    for (const none of [may('admin', m(2, 'admin'), 1), may('admin', m(2, 'leader'), 1), may('member', m(2, 'member'), 1), may('leader', m(1, 'leader'), 1), may('admin', m(1, 'admin'), 1)]) assert.deepEqual(none, []);
  });
  test('a leader who was made by the first one: no deleting of the group, and the two events are said', () => {
    const page = (over: any) => show(I.GroupInfo, { info: info({ canEdit: true, settings: SETTINGS, ...over }), group: group(), me: 1, onMute() {} }, { on: true });
    assert.match(page({ role: 'leader', owner: true }), /حذف المجموعة/);
    assert.doesNotMatch(page({ role: 'leader', owner: false }), /حذف المجموعة/);
  });
  test('the information by role: the leader, an admin, a member; the link only while it is on', () => {
    const page = (over: any, me = 1) => show(I.GroupInfo, { info: info({ canEdit: true, settings: SETTINGS, ...over }), group: group(), me, onMute() {} }, { on: true });
    const leader = page({ canLink: true, requests: 3 });
    assert.match(leader, /تعديل المجموعة[\s\S]*إعدادات المجموعة[\s\S]*رابط الدعوة[\s\S]*3 طلبات انضمام بانتظار الرد[\s\S]*المحظورون[\s\S]*حذف المجموعة/);
    const options = (html: string) => [...html.matchAll(/aria-label="خيارات ([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(options(leader), ['سعد', 'خالد']);
    assert.doesNotMatch(page({}), /رابط الدعوة|طلبات الانضمام/);
    const admin = page({ role: 'admin' }, 2);
    assert.deepEqual(options(admin), ['أحمد', 'خالد'], 'everyone but me: a report and a block are for all');
    assert.doesNotMatch(admin, /حذف المجموعة/);
    assert.doesNotMatch(page({ role: 'admin', canEdit: false }, 2), /تعديل المجموعة|إعدادات المجموعة/);
    assert.doesNotMatch(page({ role: 'member', canEdit: false, settings: undefined }, 3), /إدارة |حذف المجموعة|المحظورون|تعديل المجموعة/);
  });
  test('the settings: the two of the leader are his alone, and the one of the links needs them on', () => {
    const page = (over: any) => [...show(M.GroupSettingsScreen, { info: info({ canEdit: true, settings: SETTINGS, ...over }) }).matchAll(/data-group-setting="(\w+)"/g)].map((x) => x[1]);
    assert.deepEqual(page({ canLink: true }), ['write', 'add', 'slow', 'edit', 'link']);
    assert.deepEqual(page({}), ['write', 'add', 'slow', 'edit']);
    assert.deepEqual(page({ role: 'admin', canLink: true }), ['write', 'add', 'slow']);
    const names = Object.fromEntries(M.SETTING_CHOICES.map((c: any) => [c.name, c.options.map((o: any) => o.value).sort()]));
    assert.deepEqual(names, { write: ['admins', 'all'], add: ['admins', 'all'], slow: [0, 10, 30, 60], edit: ['admins', 'leader'], link: ['admins', 'leader'], images: ['admins', 'all', 'none'], voice: ['admins', 'all', 'none'] });
    assert.deepEqual(page({ settings: { ...SETTINGS, images: 'none', voice: 'none' } }), ['write', 'add', 'slow', 'edit', 'images', 'voice']); assert.deepEqual(page({ role: 'admin', settings: { ...SETTINGS, voice: 'all' } }), ['write', 'add', 'slow']);
    assert.deepEqual(page({ settings: { ...SETTINGS, images: 'none' } }), ['write', 'add', 'slow', 'edit', 'images'], 'while the server tells of it');
    assert.deepEqual(page({ role: 'admin', settings: { ...SETTINGS, images: 'none' } }), ['write', 'add', 'slow']);
    const list = show(M.GroupSettingsScreen, { info: info({ canEdit: true, canLink: true, settings: { ...SETTINGS, write: 'admins', slow: 30 } }) });
    assert.match(list, /الأعضاء<\/h3>[\s\S]*من يكتب في المجموعة[\s\S]*المشرفون فقط[\s\S]*الوضع البطيء[\s\S]*30 ثانية[\s\S]*للقائد فقط<\/h3>/, 'what each is now, on its line');
    assert.doesNotMatch(list, /role="radio"/, 'the choices are closed');
    const sheet = show(M.SettingSheet, { choice: M.SETTING_CHOICES.find((c: any) => c.name === 'slow'), value: 30, busy: null, onPick() {}, onClose() {} });
    assert.equal(sheet.match(/role="radio"/g)!.length, 4);
    assert.match(sheet, /لا يشمل المشرفين[\s\S]*aria-checked="true"[^>]*><span>30 ثانية/);
    assert.match(show(M.GroupEdit, { info: info() }), /value="حلقة الفجر"[\s\S]*وصف الحلقة[\s\S]*disabled=""[^>]*>[\s\S]*حفظ/);
  });
  test('a panel this player may not see any more gives its place to the information', () => {
    const staff = info({ canEdit: true, settings: SETTINGS, canLink: true });
    for (const p of ['group-edit', 'group-settings', 'group-link', 'group-requests', 'group-banned', 'group-info', 'group-invite', null]) assert.equal(T.panelFor(p, staff), p);
    for (const p of ['group-edit', 'group-settings', 'group-link', 'group-requests', 'group-banned']) assert.equal(T.panelFor(p, info({ role: 'member', canEdit: false })), 'group-info');
  });
  test('joining by a link: pasted, looked at, asked for; nothing of it while the links are off', () => {
    assert.match(show(W.ChatWindow, {}, { on: true, links: true }, { panel: 'group-join' }), /الصق رابط الدعوة/);
    assert.doesNotMatch(show(W.ChatWindow, {}, { on: true, links: false }, { panel: 'group-join' }), /الصق رابط الدعوة/);
    const shape = { name: 'حلقة الفجر', description: 'وصف', icon: 1, color: 1, members: 4 };
    const look = (over: any) => show(K.LinkPreview, { look: { status: 'open', group: shape, ...over }, busy: false, onJoin() {}, onOpen() {} });
    assert.match(look({}), /حلقة الفجر[\s\S]*4 أعضاء[\s\S]*موافقة أحد المشرفين[\s\S]*طلب الانضمام/);
    const direct = look({ direct: true });
    assert.match(direct, /<span>انضمام<\/span>/); assert.doesNotMatch(direct, /موافقة|طلب/);
    const mode = (value: string) => show(K.JoinMode, { value, busy: null, onPick() {} });
    assert.match(mode('direct'), /aria-checked="true"[\s\S]*فوراً[\s\S]*aria-checked="false"[\s\S]*بعد الموافقة/); assert.match(mode('approve'), /حتى يقبله أحد المشرفين/);
    assert.match(look({ status: 'requested' }), /وصل طلبك/); assert.doesNotMatch(look({ status: 'requested' }), /<button/);
    assert.match(look({ status: 'member', group: undefined, groupId: 5 }), /فتح المجموعة/);
    const said = (links: boolean) => show(T.GroupThread, { thread: thread({ messages: [text(2, 2, `انضم: https://s.example/group#${'A'.repeat(32)}`), text(3, 2, 'سلام')] }), outgoing: [], onBack() {} }, { on: true, links });
    assert.equal((said(true).match(/data-chat-group-link/g) || []).length, 1); assert.doesNotMatch(said(false), /data-chat-group-link/);
    // Opened by a link: never the field, but the group, a wait or the reason
    const join = show(W.ChatWindow, {}, { on: true, links: true, linkAsked: 'A'.repeat(32) }, { panel: 'group-join' });
    assert.match(join, /جاري فتح رابط الدعوة/); assert.doesNotMatch(join, /الصق رابط الدعوة/);
    assert.match(show(K.OpenedLink, { error: 'الرابط غير صالح', onRetry() {}, onPaste() {} }), /الرابط غير صالح[\s\S]*لصق رابط آخر/);
    const card = show(K.LinkCard, { link: { token: 'x', expiresAt: null }, url: 'https://s/group#x', busy: false, onCopy() {}, onStop() {} });
    assert.match(card, /dir="ltr"[\s\S]*https:\/\/s\/group#x[\s\S]*يعمل حتى توقفه[\s\S]*نسخ[\s\S]*إيقاف/);
    const row = show(K.RequestRow, { request: { requestId: 1, createdAt: at(1), player: PLAYERS[3], wasRemoved: true }, busy: false, onOpen() {}, onAnswer() {} });
    assert.match(row, /قبول طلب خالد[\s\S]*رفض طلب خالد[\s\S]*سبق أن أُزيل خالد/);
    const html = (canLink: any) => show(T.GroupThread, { thread: thread({ info: info({ canLink, requests: 2 }) }), outgoing: [], onBack() {} }, { on: true });
    assert.match(html(true), /طلبا انضمام بانتظار الرد/); assert.doesNotMatch(html(undefined), /بانتظار الرد/);
  });
  test('a member: what may be done to him, and a report and a block for everybody', () => {
    const sheet = (role: string, target: number, me: number, blocked = false) => {
      const i = info({ role });
      return show(M.MemberSheet, { info: i, member: i.members.find((m: any) => m.player.id === target), me, blocked, onReport() {}, onBlock() {}, onClose() {} });
    };
    const actions = (html: string) => [...html.matchAll(/data-member-action="([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(actions(sheet('member', 1, 3)), ['report', 'block'], 'also the leader can be reported');
    assert.deepEqual(actions(sheet('leader', 3, 1)).slice(-2), ['report', 'block']);
    assert.ok(actions(sheet('leader', 3, 1)).includes('ban'));
    assert.match(sheet('member', 2, 3), /حظره عندي/); assert.match(sheet('member', 2, 3, true), /إلغاء حظره عندي/);
  });
  test('the sheet of a report: what is sent is said first, for each of the three; the reporter stays unknown', () => {
    const sheet = (about: any, text?: string) => show(X.GroupReportSheet, { groupId: 5, target: { about, name: 'سعد', text }, onClose() {} });
    const message = sheet({ kind: 'message', seq: 2 }, 'كلام مؤذ');
    assert.match(message, /كلام مؤذ[\s\S]*ثلاث رسائل قبلها وثلاث بعدها/); assert.doesNotMatch(message, /وحدها/);
    for (const html of [message, sheet({ kind: 'member', playerId: 2 }), sheet({ kind: 'group' })]) assert.match(html, /لا يعرف أحد في المجموعة أنك أبلغت[\s\S]*ملاحظة \(اختيارية\)[\s\S]*إرسال البلاغ/);
    assert.match(sheet({ kind: 'group' }), /اسم أو وصف مسيء/);
    assert.match(I.GROUP_PRIVACY, /إدارة متين نسخة منها وحتى ثلاث/);
  });
  test('stopped by the administration: said in the list and in the information, and the leader is not offered to delete it', () => {
    const page = (over: any) => show(I.GroupInfo, { info: info(over), group: group(), me: 1, onMute() {}, onReport() {}, onBlock() {} }, { on: true });
    assert.match(page({ suspended: true, canWrite: false, canAdd: false }), /موقوفة من الإدارة[\s\S]*إبلاغ عن المجموعة[\s\S]*مغادرة المجموعة/);
    assert.doesNotMatch(page({ suspended: true }), /حذف المجموعة/); assert.match(page({}), /حذف المجموعة/); assert.doesNotMatch(page({}), /موقوفة/);
    const list = show(W.ChatWindow, {}, { on: true, groups: [group({ suspended: true })] });
    assert.match(list, /data-group-row-suspended/);
  });
  test('the guide: opened from the settings and the information; its numbers are those of the server; the link only while links are on', async () => {
    const { GroupGuide, GROUP_GUIDE_PARTS } = await import('../src/components/chat/GroupGuide.tsx');
    assert.match(show(R.ChatSettings, {}, { on: true, whoCanAdd: 'ask' }), /دليل المجموعات/);
    assert.match(show(I.GroupInfo, { info: info(), group: group(), me: 1, onMute() {}, onReport() {}, onBlock() {} }, { on: true }), /دليل المجموعات/);
    const [on, off] = [true, false].map((links) => show(GroupGuide, { onClose() {} }, { on: true, links }));
    assert.match(on, /رابط الدعوة/); assert.doesNotMatch(off, /رابط الدعوة/);
    assert.match(on, /role="dialog"[\s\S]*الأدوار[\s\S]*من يضيفك[\s\S]*من يرى ماذا[\s\S]*ما يراه المشرف وما لا يراه[\s\S]*الإبلاغ والحظر والمغادرة/);
    assert.match(on, /dark:text-regalGold-200/);
    // The images only while they are shown
    assert.doesNotMatch(on, /aria-label="الصور"/); assert.match(show(GroupGuide, { onClose() {} }, { on: true, links: true }, { images: true }), /aria-label="الصور"/);
    // And the voice
    assert.doesNotMatch(on, /الرسائل الصوتية/); assert.match(show(GroupGuide, { onClose() {} }, { on: true, links: true }, { voice: true }), /aria-label="الرسائل الصوتية"[\s\S]*حده اليومي/);
    const text = GROUP_GUIDE_PARTS.flatMap((p: any) => p.lines).join(' ');
    assert.doesNotMatch(text, /\p{Extended_Pictographic}|طرف إلى طرف/u);
    assert.ok(text.includes(`بعد ${/CHAT_RETENTION_DAYS = (\d+)/.exec(read('api/_lib/chat.ts'))![1]} يوماً`));
    assert.ok(text.includes(`${/GROUP_DELETED_TEXT_HOURS = (\d+)/.exec(read('api/_lib/groupSafety.ts'))![1]} ساعة بعد خروجك`));
  });
  test('out of the group: a way to report it; the settings lead to the blocked players and to the groups of before', () => {
    assert.match(show(T.GroupThread, { thread: thread({ status: 'gone', info: null }), outgoing: [], onBack() {} }, { on: true }), /إبلاغ عمّا حدث فيها/);
    assert.match(show(W.ChatWindow, {}, { on: true, whoCanAdd: 'ask' }, { panel: 'settings' }), /اللاعبون المحظورون[\s\S]*إبلاغ عن مجموعة سابقة/);
    assert.deepEqual([panelBefore('blocked'), panelBefore('group-past'), panelBefore('settings'), panelBefore('new-group')], ['settings', 'settings', null, 'new']);
    for (const panel of ['blocked', 'group-past']) assert.doesNotMatch(show(W.ChatWindow, {}, { on: false }, { panel }), /المحظور|مجموعة/, panel);
  });
  test('the blocked players: everywhere, and those of the private chat only, each once', () => {
    app.blockedPlayers = [{ id: 2, name: 'سعد', username: 'p2', uniquePlayerId: null }];
    try {
      const html = show(X.BlockedInChat, {}, { on: true }, { blockedIds: [2, 103], conversations: [c('خالد', 3)] });
      assert.deepEqual([...html.matchAll(/data-chat-blocked-row="(\d+)"/g)].map((m) => m[1]), ['2', '103']);
      assert.match(html, /محظورون تماماً[\s\S]*سعد[\s\S]*محظورون من الشات الخاص فقط[\s\S]*خالد/);
    } finally { app.blockedPlayers = []; }
  });
  test('my reports: one from a group among the others, with the reply; the filter only for who has one', () => {
    const one = (over: any) => ({ id: 'a', reason: 'other', note: null, status: 'new', createdAt: at(1), reviewedAt: null, adminReply: null, adminRepliedAt: null, reported: null, ...over });
    const list = (...reports: any[]) => renderToStaticMarkup(React.createElement(Y.MyReportsList, { reports, loading: false, error: null }));
    const html = list(one({ type: 'group', about: 'message', groupName: 'حلقة الفجر', reported: { id: 2, name: 'سعد', username: 'p2' }, adminReply: 'شكراً لك' }), one({ id: 'b', type: 'group', about: 'group', groupName: 'حلقة العصر' }));
    assert.match(html, /رسالة من:[\s\S]*p2[\s\S]*في مجموعة حلقة الفجر[\s\S]*وصل رد[\s\S]*المجموعة: [\s\S]*حلقة العصر/); assert.match(html, /data-my-reports-filter="group"/);
    assert.doesNotMatch(list(one({ type: 'player' })), /مجموعة|المجموعات/);
  });
  test('the dashboard: the evidence and each act only for who may; the founder alone deletes; a closed report has no box', () => {
    const report = (over: any = {}) => ({
      id: 'r', reportNumber: 4, kind: 'message', reason: 'other', note: null, status: 'new', createdAt: at(1), reviewedAt: null, adminReply: null, adminRepliedAt: null, reporter: PLAYERS[3], reported: PLAYERS[2], leader: PLAYERS[1],
      group: { groupId: 5, name: 'حلقة الفجر', description: '', icon: 1, color: 2, state: 'active' }, ...over,
    });
    const details = (over: any = {}, now: any = {}) => ({
      report: report(over), reports: { open: 1, total: 2 },
      messages: [{ seq: 1, sentAt: at(1), sender: PLAYERS[1], reported: false, wasDeleted: false, body: 'قبلها' }, { seq: 2, sentAt: at(2), sender: null, reported: true, wasDeleted: true, body: null }],
      now: now && { name: 'اسم جديد', description: '', icon: 1, color: 2, createdAt: at(1), suspendedAt: null, members: [{ player: PLAYERS[1], role: 'leader', warnings: 0 }, { player: PLAYERS[2], role: 'member', warnings: 3 }], events: [{ kind: 'banned', at: at(3), actor: PLAYERS[1], target: null }, { kind: 'link_try', at: at(3), actor: PLAYERS[2], target: null }], ...now },
    });
    const body = (d: any, over: any = {}) => renderToStaticMarkup(React.createElement(A.GroupReportBody, { details: d, canHandle: true, canBlock: true, isFounder: true, busy: false, onSuspend() {}, onDelete() {}, onBlock() {}, onReply() {}, ...over }));
    const acts = (html: string) => [...html.matchAll(/data-group-action="(\w+)"/g)].map((m) => m[1]);
    const all = body(details());
    assert.match(all, /قبلها[\s\S]*حساب محذوف[\s\S]*المبلَّغ عنها[\s\S]*حُذفت قبل البلاغ[\s\S]*تعذر فك تشفير[\s\S]*اسم جديد[\s\S]*تنبيهات الكلمات: 3[\s\S]*أزال أحمد حساب محذوف وحظره/);
    assert.deepEqual(acts(all), ['suspend', 'delete', 'block', 'block']); assert.match(all, /<textarea/);
    assert.deepEqual(acts(body(details(), { isFounder: false, canBlock: false })), ['suspend']);
    const readOnly = body(details(), { isFounder: false, canBlock: false, canHandle: false });
    assert.deepEqual(acts(readOnly), []); assert.doesNotMatch(readOnly, /<textarea/);
    assert.deepEqual(acts(body(details({ group: { ...report().group, state: 'suspended' } }), { canBlock: false })), ['resume', 'delete']);
    const erased = body(details({ status: 'reviewed', group: { ...report().group, state: 'erased' } }, null), { canBlock: false });
    assert.deepEqual(acts(erased), []); assert.doesNotMatch(erased, /<textarea/); assert.match(erased, /مُحيت المجموعة/);
  });
  test('the permission: in the editor of a co-founder, not ticked by itself, and not there for a plain admin', () => {
    const editor = (role: string, value: any) => renderToStaticMarkup(React.createElement(E.default, { role, manageUsers: false, value, onChange() {} }));
    const ticks = (html: string) => [...html.matchAll(/aria-checked="(true|false)" data-permission="groups\.(\w+)"/g)].map((m) => [m[2], m[1]]);
    assert.deepEqual(ticks(editor('CO_FOUNDER', {})), [['view', 'false'], ['handle', 'false']]);
    assert.deepEqual(ticks(editor('CO_FOUNDER', { groups: ['view'] })), [['view', 'true'], ['handle', 'false']]);
    assert.deepEqual(ticks(editor('ADMIN', {})), []);
    const dash = read('src/components/Admin/AdminDashboard.tsx');
    assert.match(dash, /const canSeeGroupsTab = mayReadGroups && groupReportsCount !== null;/); assert.match(dash, /case 'groups': return canSeeGroupsTab;/);
  });
  test('no pictures of faces or signs in the new texts, and nothing native', () => {
    for (const f of ['GroupPinned.tsx', 'GroupThread.tsx', 'ForwardSheet.tsx', 'GroupManage.tsx', 'GroupLinks.tsx', 'GroupInfo.tsx', 'groupFormat.ts', 'GroupReports.tsx', '../Admin/GroupReportsPanel.tsx']) assert.doesNotMatch(read(`src/components/chat/${f}`), /\p{Extended_Pictographic}/u, f);
    assert.doesNotMatch(read('src/components/chat/GroupLinks.tsx') + read('src/lib/groupStore.ts'), /@capacitor\/(?!core)/);
  });
  test('the channel of a group goes to its own store, and the window joins both kinds', () => {
    assert.match(read('src/components/chat/useChatLive.ts'), /name\.startsWith\('group-'\) \? groupStore : chatStore/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /useChatChannels\(\[\.\.\.liveChannels\(state\), \.\.\.groupChannels\(groups\)\]\)/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /groupStore\.start\(app\.playerId\); chatStore\.start\(app\.playerId\)/);
  });
});

describe('the notifications (phase 6)', () => {
  const item = (title: string, body: string, more: any = {}): any => ({ id: 'n1', title, body, created_at: at(1), receiver_id: 1, ...more });
  test('the server hears that a group is open, and that it was left: closed, another one, or the app in the background', async () => {
    const { chat, store, server, env, count, begin } = setup();
    await begin(); chat.openList(); store.open(5); await tick();
    const pages = () => server.calls.filter((c) => c.action === 'group-messages');
    const left = () => server.calls.filter((c) => c.action === 'group-prefs').map((c) => c.input);
    assert.deepEqual([pages().at(-1)!.input.open, left()], ['1', []]);
    void store.loadOlder(5); await tick();
    assert.ok(pages().filter((c) => c.input.before).every((c) => c.input.open === undefined));
    store.close(); await tick();
    assert.deepEqual(left(), [{ action: 'group-prefs', groupId: 5, open: false }]);
    store.close(); await store.poll();
    assert.equal(count('group-prefs'), 1, 'once');
    store.open(5); await tick();
    env.active = false; await store.poll(); await tick();
    assert.equal(count('group-prefs'), 2);
    env.active = true; await store.poll(); await tick();
    assert.equal(pages().at(-1)!.input.open, '1');
    await store.leave(5); await tick();
    assert.equal(count('group-prefs'), 2, 'nothing to say of a group the player is out of');
  });
  test('pressed: the group opens; one the player is out of, the list; an invitation, the requests', async () => {
    const { chat, store, s, begin, server } = setup();
    await begin();
    store.openRoute('/group?open=5'); await tick();
    assert.deepEqual([chat.getState().isOpen, s().openId], [true, 5]);
    store.openRoute(`https://x.example/group?${new URLSearchParams({ named: 'حلقة الفجر' })}`); await tick();
    assert.equal(s().openId, 5, 'by its name, when the address was not saved');
    for (const route of ['/group?open=6', '/group?named=x', '/group?open=list']) { store.openRoute(route); await tick(); assert.deepEqual([chat.getState().isOpen, s().openId, chat.getState().panel], [true, null, null], route); }
    store.openRoute('/group?open=invites'); await tick();
    assert.equal(chat.getState().panel, 'requests');
    chat.close(); const n = server.calls.length;
    for (const route of ['/group#abc', '/group', '/friends?chat=5', '/group?open=0', '/group?open=x', '/groups?open=5']) store.openRoute(route);
    await tick();
    assert.deepEqual([chat.getState().isOpen, server.calls.length], [false, n]);
  });
  test('pressed before the app knows the switch: opened with the first list; never while the groups are hidden', async () => {
    const a = setup(); a.store.openRoute('/group?open=5'); await a.begin(); await tick();
    assert.equal(a.s().openId, 5);
    const b = setup(); b.server.visible = false; b.store.openRoute('/group?open=5'); await b.begin();
    assert.deepEqual([b.s().openId, b.chat.getState().isOpen, b.server.calls.every((c) => c.action === 'chat-list')], [null, false, true]);
    b.server.visible = true; mock.timers.tick(LIST_POLL_MS); await tick();
    assert.equal(b.s().openId, null, 'forgotten, not opened later');
  });
  test('the switch in the settings: only when the server has it, kept, and taken back when it is refused', async () => {
    const { store, server, s, begin } = setup();
    await begin(); await store.loadInvites();
    assert.equal(s().notify, null);
    server.notify = true; await store.loadInvites();
    assert.equal(s().notify, true);
    assert.equal(await store.setNotify(false), null);
    assert.deepEqual([s().notify, server.notify, server.who, s().whoCanAdd], [false, false, 'ask', 'ask']);
    server.fail['group-add-setting'] = () => [503, { code: 'X' }];
    assert.ok(await store.setNotify(true));
    assert.equal(s().notify, false);
    const { ChatSettings } = await import('../src/components/chat/ChatSettings.tsx');
    const shown = (notify: boolean | null) => {
      const real = groupStore.getState;
      const state = { ...real(), on: true, whoCanAdd: 'ask' as const, notify };
      groupStore.getState = () => state;
      try { return renderToStaticMarkup(React.createElement(ChatSettings)); } finally { groupStore.getState = real; }
    };
    assert.ok(!shown(null).includes('إشعارات المجموعات'));
    assert.match(shown(true), /data-chat-setting="notify"[^>]*role="switch" aria-checked="true"/);
    assert.match(shown(false), /data-chat-setting="notify"[^>]*role="switch" aria-checked="false"/);
  });
  test('in the bell: where each leads with and without its address, and the switch of the friends hides them', async () => {
    const { getNotificationTargetRoute, isNotificationAllowedByPreferences } = await import('../src/lib/notificationRouting.ts');
    const T = await import('../api/_lib/groupNotificationText.ts');
    const name = 'أذكار الصباح & سورة';
    const texts: [any, any][] = [
      [T.groupMessagesText(name), { name }], [T.groupRequestsText(name), { name }], [T.groupInviteText('خالد', name), 'invites'],
      [T.groupAddedText('خالد', name), 'list'], [T.groupRemovedText(name), 'list'], [T.groupSuspendedText(name), 'list'],
    ];
    for (const [text, place] of texts) {
      const n = item(text.title, text.body);
      assert.deepEqual(T.readGroupRoute(getNotificationTargetRoute(n)!), place, text.title);
      assert.equal(getNotificationTargetRoute({ ...n, target_url: '/group?open=5' }), '/group?open=5');
      assert.deepEqual([isNotificationAllowedByPreferences(n, {}), isNotificationAllowedByPreferences(n, { friendNotifications: false })], [true, false]);
    }
    const bell = read('src/components/NotificationBell.tsx');
    assert.ok(bell.indexOf('groupStore.openRoute(groupTarget)') < bell.indexOf('const adminInvite = parseAdminGrantNotification(item)'), 'before the words of its name are read');
  });
});
