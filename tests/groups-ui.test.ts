/**
 * The groups of the chat, phase 2: the state of the app (src/lib/groupStore.ts) beside the real chat store,
 * against a small fake server, and what the screens show. Offline.
 * Run: npm test
 */
import { test, describe, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LIST_POLL_MS, THREAD_POLL_MS, chatStore, createChatStore } from '../src/lib/chatStore.ts';
import { GROUP_SIGNAL_GAP_MS, createGroupStore, groupChannels, groupStore, groupsWaiting } from '../src/lib/groupStore.ts';
import { membersLabel, runsOf, systemText } from '../src/components/chat/groupFormat.ts';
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

/** Player 1 in one group (5) with 2 and 3. */
function setup() {
  const saved = new Map<string, string>();
  const server = {
    visible: true, member: true, channel: KEY, messages: [system(1, 'created', null, 1), text(2, 2)] as any[], myReadSeq: 0, invites: [] as any[], who: 'ask',
    role: 'leader', canWrite: true, members: [1, 2, 3], ids: new Map<string, any>(), calls: [] as { action: string; input: any }[], fail: {} as Record<string, () => any>, prefs: {} as any,
  };
  const env = { active: true, online: true };
  const gone: [number, any] = [404, { code: 'GROUP_NOT_FOUND', error: 'المجموعة غير موجودة' }];
  const list = () => ({
    groups: server.member ? [{
      groupId: 5, name: 'حلقة الفجر', icon: 1, color: 2, role: server.role, members: server.members.length, activeAt: server.messages.at(-1).createdAt, lastMessage: server.messages.at(-1),
      unread: server.messages.filter((m) => m.kind === 'text' && !m.mine && m.seq > server.myReadSeq).length, ...server.prefs,
    }] : [], players: PLAYERS, invites: server.invites.length,
  });
  const answer = (action: string, i: any): [number, any] => {
    if (action === 'chat-list') return [200, { conversations: [], ...(server.visible ? { groupsVisible: true, ...(i.groups === '1' ? { groups: list() } : {}) } : {}) }];
    if (action.startsWith('group-') && !server.visible) return [403, { code: 'GROUPS_HIDDEN' }];
    if (!server.member && /messages|info|send|read|prefs|leave$|transfer/.test(action)) return gone;
    switch (action) {
      case 'group-list': return [200, list()];
      case 'group-info': return [200, {
        groupId: 5, name: 'حلقة الفجر', description: 'وصف', icon: 1, color: 2, createdAt: at(1), role: server.role, canWrite: server.canWrite, canAdd: true, maxMembers: 30,
        members: server.members.map((id) => ({ player: PLAYERS[id], role: id === 1 ? server.role : 'member', joinedAt: at(id) })),
      }];
      case 'group-messages': {
        const all = server.messages.filter((m) => !i.before || m.seq < Number(i.before)).map((m) => (m.fromBlocked && i.reveal === '1' ? { ...m, fromBlocked: undefined, body: 'نص مخفي' } : m));
        return [200, { groupId: 5, messages: all.slice(-30), players: PLAYERS, hasMore: all.length > 30, myReadSeq: server.myReadSeq, channel: server.channel }];
      }
      case 'group-send': {
        const duplicate = server.ids.has(i.clientId);
        if (!duplicate) { const m = text(server.messages.at(-1).seq + 1, 1, i.body); server.ids.set(i.clientId, m); server.messages.push(m); }
        return [200, { groupId: 5, message: server.ids.get(i.clientId), duplicate }];
      }
      case 'group-read': server.myReadSeq = i.seq; return [200, { success: true }];
      case 'group-prefs': { const { action: _a, groupId: _g, mute, ...rest } = i; Object.assign(server.prefs, rest, mute ? { mutedUntil: '9999-12-31T00:00:00.000Z' } : {}); return [200, { success: true, ...(mute ? { mutedUntil: '9999-12-31T00:00:00.000Z' } : {}) }]; }
      case 'group-leave': server.member = false; return [200, { success: true }];
      case 'group-transfer': server.role = 'admin'; return [200, { success: true }];
      case 'group-create': return [200, { success: true, groupId: 5 }];
      case 'group-invites': return [200, { whoCanAdd: server.who, invites: server.invites }];
      case 'group-invite-answer': server.invites = []; if (i.accept) server.member = true; return [200, { success: true, ...(i.accept ? { groupId: 5 } : {}) }];
      case 'group-add-setting': server.who = i.whoCanAdd; return [200, { success: true }];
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
  };
  const chat = createChatStore(deps);
  const store = createGroupStore(deps, chat);
  stops.push(() => { store.start(null); chat.start(null); });
  const count = (action: string) => server.calls.filter((c) => c.action === action).length;
  const begin = async () => { store.start(1); chat.allow(true); chat.start(1); await tick(); };
  return { chat, store, server, env, saved, count, begin, s: () => store.getState(), t: () => store.getState().threads[5] };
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
    assert.deepEqual([1, 2, 3, 10, 11].map(membersLabel), ['عضو واحد', 'عضوان', '3 أعضاء', '10 أعضاء', '11 عضواً']);
  });
});

describe('what the screens show', () => {
  const app: any = { view: 'home', playerId: 1, pendingFriendRequestsCount: 0, blockedPlayers: [], handleOpenPlayerProfile() {} };
  let W: any; let B: any; let T: any; let I: any; let V: any; let L: any; let N: any; let G: any; let R: any;
  before(async () => {
    mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
    [W, B, T, I, V, L, N, G, R] = await Promise.all([
      import('../src/components/chat/ChatWindow.tsx'), import('../src/components/chat/ChatButton.tsx'), import('../src/components/chat/GroupThread.tsx'),
      import('../src/components/chat/GroupInfo.tsx'), import('../src/components/chat/GroupInvites.tsx'), import('../src/components/chat/ChatList.tsx'),
      import('../src/components/chat/NewGroup.tsx'), import('../src/components/chat/GroupIcon.tsx'), import('../src/components/chat/ChatSettings.tsx'),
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
  const thread = (over: any = {}): any => ({ groupId: 5, status: 'ready', info: info(), messages: [], hasMore: false, loadingOlder: false, myReadSeq: 0, newFrom: 0, channel: KEY, warned: false, ...over });
  const c = (name: string, s: number, over: any = {}) => ({ conversationId: s, player: { id: s + 100, name }, unread: 0, lastMessage: { seq: 1, mine: false, body: 'x', createdAt: at(s) }, ...over });

  test('hidden: the window and the button are what they were, without a word of the groups', () => {
    const html = show(W.ChatWindow, {}, { on: false }, { conversations: [c('سعد', 1)] });
    assert.doesNotMatch(html, /مجموعة|المجموعات|إعدادات الشات/);
    assert.match(html, /<span>طلبات الصداقة<\/span>/);
    assert.doesNotMatch(show(B.ChatButton, {}, { on: false, inviteCount: 3, groups: [group()] }), /data-chat-unread/);
    for (const panel of ['new-group', 'settings']) assert.match(show(W.ChatWindow, {}, { on: false }, { panel }), /متين شات|شات/);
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
    assert.doesNotMatch(html, /إرسال آية/, 'not in this phase');
  });
  test('gone, suspended, muted, for the admins only: told, without a field', () => {
    const html = (over: any) => show(T.GroupThread, { thread: thread(over), outgoing: [], onBack() {} }, { on: true });
    assert.match(html({ status: 'gone', info: null }), /لم تعد في هذه المجموعة[\s\S]*رجوع إلى المحادثات/);
    for (const [more, words] of [[{ suspended: true }, /أوقفت الإدارة/], [{ writeMutedUntil: at(9999) }, /كتمك أحد المشرفين حتى/], [{}, /المشرفون فقط يكتبون/]] as const) {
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
  test('a new group: 12 shapes and 8 colours, no pictures; the settings: three choices, one chosen', () => {
    assert.deepEqual([G.GROUP_SHAPES.length, G.GROUP_TINTS.length], [GROUP_ICONS, GROUP_COLORS]);
    const html = show(N.NewGroup, {}, { on: true });
    assert.equal((html.match(/role="radio"/g) || []).length, 20);
    assert.doesNotMatch(html, /type="file"/);
    assert.deepEqual([N.nameProblem('أ'), N.nameProblem('أب'), N.nameProblem('أ'.repeat(40)), N.nameProblem('أ'.repeat(41))].map(Boolean), [true, false, false, true]);
    assert.match(show(R.ChatSettings, {}, { on: true, whoCanAdd: 'ask' }), /aria-checked="true"[\s\S]*اطلب إذني[\s\S]*aria-checked="false"[\s\S]*أصدقائي مباشرة[\s\S]*لا أحد/);
  });
  test('the channel of a group goes to its own store, and the window joins both kinds', () => {
    assert.match(read('src/components/chat/useChatLive.ts'), /name\.startsWith\('group-'\) \? groupStore : chatStore/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /useChatChannels\(\[\.\.\.liveChannels\(state\), \.\.\.groupChannels\(groups\)\]\)/);
    assert.match(read('src/components/chat/ChatWindow.tsx'), /groupStore\.start\(app\.playerId\); chatStore\.start\(app\.playerId\)/);
  });
});
