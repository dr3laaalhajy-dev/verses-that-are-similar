/**
 * The polls of the groups in the app: what the store keeps and asks (src/lib/groupStore.ts), the card in the bubble,
 * the sheet that makes one, and where its button is. Offline. The server: group-polls.test.ts.
 * Run: npm test
 */
import { test, describe, before, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chatStore, createChatStore } from '../src/lib/chatStore.ts';
import { createGroupStore, groupStore } from '../src/lib/groupStore.ts';
import { pollLabel } from '../api/_lib/chatContent.ts';
import { answeredLabel, countdown, durationLabel } from '../src/components/chat/groupFormat.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_100_000;
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const tick = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const POLL = { question: 'متى نلتقي؟', options: ['بعد الفجر', 'بعد العصر', 'بعد العشاء'] };
const result = (over: any = {}) => ({ seq: 2, maxChoices: 1, closesAt: iso(3_600_000), closed: false, voters: 4, counts: [3, 1, 0], mine: [] as number[], ...over });
const message = (seq: number, over: any = {}): any => ({ seq, kind: 'poll', senderId: 2, mine: false, body: pollLabel(POLL), poll: POLL, createdAt: iso(-60_000), ...over });
const PLAYERS: any = { 1: { id: 1, name: 'أحمد' }, 2: { id: 2, name: 'سعد' } };
const stops: (() => void)[] = [];
beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW }));
afterEach(async () => { stops.splice(0).forEach((s) => s()); await tick(); mock.timers.reset(); });

async function setup() {
  const server = { messages: [message(2)], polls: { 2: result() } as Record<number, any>, calls: [] as any[], fail: {} as Record<string, any>, wait: null as null | Promise<void>, before: [] as any[] };
  const answer = (i: any): [number, any] => {
    if (server.fail[i.action]) return server.fail[i.action];
    switch (i.action) {
      case 'chat-list': return [200, { conversations: [], groupsVisible: true, ...(i.groups ? { groups: { groups: [{ groupId: 5, name: 'حلقة', icon: 1, color: 1, role: 'leader', members: 2, unread: 0, activeAt: iso(0), lastMessage: null }], players: PLAYERS, invites: 0 } } : {}) }];
      case 'group-info': return [200, { groupId: 5, name: 'حلقة', description: '', icon: 1, color: 1, role: 'leader', canWrite: true, canPoll: true, members: [] }];
      case 'group-messages': {
        const page = i.before ? server.before : server.messages;
        const seqs = [...page.filter((m) => m.poll).map((m) => m.seq), ...String(i.polls ?? '').split(',').filter(Boolean).map(Number)];
        return [200, { groupId: 5, messages: page, players: PLAYERS, hasMore: !i.before && server.before.length > 0, myReadSeq: 0, channel: 'k', extras: true, ...(i.before ? {} : { pinned: [] }), polls: [...new Set(seqs)].map((s) => server.polls[s]).filter(Boolean) }];
      }
      case 'group-vote': server.polls[i.seq] = { ...server.polls[i.seq], mine: i.choices }; return [200, { success: true, polls: [server.polls[i.seq]] }];
      case 'group-poll-close': server.polls[i.seq] = { ...server.polls[i.seq], closed: true }; return [200, { success: true, polls: [server.polls[i.seq]] }];
      case 'group-poll-create': { const m = message(9, { mine: true, senderId: 1 }); server.messages.push(m); server.polls[9] = result({ seq: 9, voters: 0, counts: [0, 0, 0] }); return [200, { groupId: 5, message: m, polls: [server.polls[9]], warning: 'x' }]; }
      default: return [200, { success: true }];
    }
  };
  const deps = {
    fetch: async (url: string, init?: RequestInit) => {
      const input = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
      server.calls.push(input);
      const [status, body] = structuredClone(answer(input));
      if (input.action === 'group-messages' && server.wait) await server.wait;
      return { ok: status < 400, status, json: async () => body } as any;
    },
    storage: () => null, hasToken: () => true, isActive: () => true, isOnline: () => true, random: () => 0,
  };
  const chat = createChatStore(deps); const store = createGroupStore(deps, chat);
  stops.push(() => { store.start(null); chat.start(null); });
  store.start(1); chat.allow(true); chat.start(1); await tick(); chat.openList(); store.open(5); await tick();
  const asked = () => server.calls.filter((c) => c.action === 'group-messages');
  return { store, server, asked, t: () => store.getState().threads[5] };
}

describe('the store', () => {
  test('how a poll stands comes with the messages; a signal brings the new numbers, and the same numbers are the same object', async () => {
    const { store, server, asked, t } = await setup();
    assert.deepEqual(t().polls![2], result());
    const first = t().polls![2];
    mock.timers.tick(3000); store.changed('k'); mock.timers.tick(3000); await tick();
    assert.equal(asked().length >= 2, true); assert.equal(t().polls![2], first);
    server.polls[2] = result({ voters: 5, counts: [3, 2, 0] }); mock.timers.tick(3000); store.changed('k'); mock.timers.tick(3000); await tick();
    assert.deepEqual(t().polls![2].counts, [3, 2, 0]);
  });
  test('an open one above the newest page is asked about too; a closed one no more', async () => {
    const { store, server, asked, t } = await setup();
    server.before = [message(1)]; server.polls[1] = result({ seq: 1 });
    await store.poll(); await store.loadOlder(5); await tick();
    assert.deepEqual(t().messages.map((m) => m.seq), [1, 2]); assert.equal(t().polls![1].voters, 4);
    server.polls[1] = result({ seq: 1, voters: 7, closed: true });
    await store.poll(); assert.equal(asked().at(-1).polls, '1,2'); assert.deepEqual([t().polls![1].voters, t().polls![1].closed], [7, true]);
    await store.poll(); assert.equal(asked().at(-1).polls, '2');
  });
  test('a vote, a change and taking it back: only the number of the message and my choices go', async () => {
    const { store, server, t } = await setup();
    for (const choices of [[1], [3], []]) { assert.equal(await store.vote(5, 2, choices), null); assert.deepEqual(t().polls![2].mine, choices); }
    assert.deepEqual(server.calls.filter((c) => c.action === 'group-vote')[0], { action: 'group-vote', groupId: 5, seq: 2, choices: [1] });
  });
  test('an answer asked for before the vote does not bring the old numbers back', async () => {
    const { store, server, t } = await setup();
    let go = () => {}; server.wait = new Promise((r) => { go = r; });
    const running = store.poll(); await tick(); server.wait = null;
    await store.vote(5, 2, [2]); go(); await running; await tick();
    assert.deepEqual(t().polls![2].mine, [2]);
  });
  test('a question: when its time ends the right answer is asked for then, also with live signals; once', async () => {
    const { store, server, asked, t } = await setup();
    const quiz = { seq: 2, maxChoices: 1, closesAt: iso(20_000), closed: false, voters: 1, mine: [], quiz: true };
    server.polls[2] = quiz; store.setLive('k', true); await tick();
    assert.deepEqual([t().polls![2].quiz, t().polls![2].answer], [true, undefined]);
    const n = asked().length;
    mock.timers.tick(20_500); await tick(); assert.equal(asked().length, n, 'not before its end');
    server.polls[2] = { ...quiz, closed: true, answer: 2, counts: [0, 1, 0] };
    mock.timers.tick(600); await tick();
    assert.deepEqual([asked().length, t().polls![2].answer], [n + 1, 2]);
    mock.timers.tick(30_000); await tick(); assert.equal(asked().length, n + 1);
  });
  test('refused: the words of the server, and the poll is read again', async () => {
    const { store, server, asked, t } = await setup();
    server.fail['group-vote'] = [409, { code: 'GROUP_POLL_CLOSED', error: 'انتهى التصويت في هذا الاستطلاع' }]; server.polls[2] = result({ closed: true });
    const n = asked().length;
    assert.equal(await store.vote(5, 2, [1]), 'انتهى التصويت في هذا الاستطلاع'); await tick();
    assert.deepEqual([asked().length, t().polls![2].closed], [n + 1, true]);
  });
  test('making and closing', async () => {
    const { store, server, t } = await setup();
    const poll = { ...POLL, seconds: 45, maxChoices: 1, clientId: 'c1' };
    assert.equal(await store.createPoll(5, poll), null);
    assert.deepEqual([t().messages.at(-1)!.seq, t().polls![9].voters, t().warned, store.getState().groups[0].lastMessage!.seq], [9, 0, true, 9]);
    assert.deepEqual(server.calls.find((c) => c.action === 'group-poll-create'), { action: 'group-poll-create', groupId: 5, ...poll });
    assert.equal(await store.closePoll(5, 9), null); assert.equal(t().polls![9].closed, true);
    server.fail['group-poll-create'] = [409, { code: 'GROUP_POLLS_FULL', error: 'كثيرة' }]; assert.equal(await store.createPoll(5, poll), 'كثيرة');
  });
  test('deleted: the words of the poll go with it', async () => {
    const { store, t } = await setup();
    await store.deleteForAll(5, 2); assert.deepEqual([t().messages[0].deleted, t().messages[0].poll], [true, undefined]);
  });
});

describe('the screens', () => {
  const app: any = { view: 'home', playerId: 1, blockedPlayers: [], systemSettings: {}, librarySettings: {}, handleOpenPlayerProfile() {} };
  let T: any; let C: any; let S: any; let B: any;
  before(async () => {
    mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: { error() {}, success() {}, info() {} } } });
    mock.module('../src/pages/GroupCreatePage', { namedExports: { GroupCreatePage: () => null } });
    mock.module('../src/services/supabase', { namedExports: { supabase: {} }, defaultExport: {} });
    [T, C, S, B] = await Promise.all([import('../src/components/chat/GroupThread.tsx'), import('../src/components/chat/PollCard.tsx'), import('../src/components/chat/PollSheet.tsx'), import('../src/components/chat/MessageBubble.tsx')]);
  });
  const chat0 = chatStore.getState(); const group0 = groupStore.getState();
  const draw = (Comp: any, props: any) => renderToStaticMarkup(React.createElement(Comp, props));
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const vote = async () => true;
  const card = (r: any, over: any = {}) => draw(C.PollCard, { id: '2', poll: POLL, result: r, onVote: vote, ...over });
  /** Those with words: not the mark of the notes. */
  const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => plain(m[1]).trim()).filter((words) => words && words !== '!');

  test('not voted yet: the choices as fields, the numbers and their bars, until when, and one button that waits for a choice', () => {
    const html = card(result());
    assert.equal(html.match(/type="radio"/g)!.length, 3);
    assert.deepEqual([...html.matchAll(/data-poll-bar="(\d)" style="width:(\d+)%"/g)].map((m) => [m[1], m[2]]), [['1', '75'], ['2', '25'], ['3', '0']]);
    for (const words of ['متى نلتقي؟', 'بعد العصر', '3 (75%)', 'صوّت 4 لاعبين']) assert.ok(plain(html).includes(words), words);
    assert.deepEqual(buttons(html), ['تصويت']); assert.match(html, /<button[^>]* disabled=""/);
    assert.equal(card(result({ maxChoices: 3 })).match(/type="checkbox"/g)!.length, 3);
  });
  test('voted: my choice is marked, with the buttons that change it and take it back', () => {
    const html = card(result({ mine: [2] }));
    assert.doesNotMatch(html, /<input/); assert.match(html, /data-poll-mine="2"/); assert.equal(html.match(/data-poll-mine/g)!.length, 1);
    assert.ok(plain(html).includes('خيارك')); assert.deepEqual(buttons(html), ['تغيير الصوت', 'سحب الصوت']);
  });
  test('closed, or past its date with no answer from the server: the result alone', () => {
    for (const r of [result({ closed: true, mine: [1] }), result({ closesAt: iso(-1000), mine: [1] })]) {
      const html = card(r, { onClose: vote });
      assert.deepEqual(buttons(html), []); assert.doesNotMatch(html, /<input/); assert.match(html, /data-poll="closed"/); assert.match(plain(html), /مغلق/); assert.match(html, /data-poll-mine="1"/);
    }
    assert.match(plain(card(result({ closesAt: null }))), /صوّت 4/);
    assert.match(plain(card(result({ closesAt: null, closed: true, voters: 0, counts: [0, 0, 0] }))), /مغلق [\s\S]*لم يصوّت أحد/);
  });
  test('who may not vote, and no numbers from the server: read only', () => {
    assert.deepEqual(buttons(card(result(), { onVote: undefined })), []);
    const none = card(undefined, { onClose: vote });
    assert.deepEqual(buttons(none), []); assert.ok(plain(none).includes('بعد العشاء') && plain(none).includes('تعذر عرض النتيجة')); assert.doesNotMatch(none, /%/);
  });
  test('the shares, the voters, and words that are only text', () => {
    assert.deepEqual([C.pollShare(0, 0), C.pollShare(1, 3), C.pollShare(3, 3)], [0, 33, 100]);
    assert.doesNotMatch(card(result(), { poll: { question: '<img src=x>', options: ['<b>', 'ب', 'ج'] } }), /<img|<b><\/|<b> </);
  });

  const thread = (over: any = {}) => ({ groupId: 5, status: 'ready', info: null, messages: [message(2)], polls: { 2: result() }, hasMore: false, loadingOlder: false, myReadSeq: 0, newFrom: 0, channel: 'k', warned: false, pinned: [], extras: true, ...over });
  const info = (over: any = {}) => ({ groupId: 5, name: 'حلقة', description: '', icon: 1, color: 1, createdAt: iso(0), role: 'member', canWrite: true, canAdd: false, canEdit: false, maxMembers: 30, members: [], ...over });
  const page = (over: any) => {
    const mocks = [mock.method(chatStore, 'getState', () => ({ ...chat0, visible: true, isOpen: true })), mock.method(groupStore, 'getState', () => ({ ...group0, on: true, listStatus: 'ready', players: PLAYERS }))];
    try { return draw(T.GroupThread, { thread: thread(over), outgoing: [], onBack() {} }); } finally { mocks.forEach((m) => m.mock.restore()); }
  };
  test('in the group: who may close it, and the button that makes one', () => {
    const has = (over: any, m: any = {}) => { const html = page({ info: info(over), messages: [message(2, m)] }); return [html.includes('إغلاق الاستطلاع'), html.includes('aria-label="استطلاع أو سؤال"'), html.includes('>تصويت<')]; };
    assert.deepEqual(has({}), [false, false, true]);
    assert.deepEqual(has({}, { mine: true, senderId: 1 }), [true, false, true], 'made while an admin');
    assert.deepEqual(has({ role: 'admin', canPoll: true }), [true, true, true]);
    assert.deepEqual(has({ role: 'leader' }), [true, false, true], 'a server without polls');
    assert.deepEqual(has({ canWrite: false, writeMutedUntil: iso(3_600_000) }), [false, false, true], 'muted: may vote');
    assert.deepEqual(has({ role: 'leader', canWrite: false, suspended: true }), [false, false, false]);
  });
  test('deleted: nothing of it. An app that does not know polls shows the words', () => {
    const bubble = (over: any) => draw(B.MessageBubble, { id: '2', body: pollLabel(POLL), mine: false, time: '1', joined: false, onMenu() {}, poll: POLL, pollResult: result(), ...over });
    assert.match(bubble({}), /data-poll="open"/); assert.doesNotMatch(bubble({ deleted: true, body: '' }), /data-poll/);
    assert.match(plain(bubble({ poll: undefined })), /استطلاع: متى نلتقي؟ 1\. بعد الفجر/);
  });
  test('no forwarding in the menu; answering, pinning, reporting and deleting do not ask what it is', () => {
    const src = read('src/components/chat/GroupThread.tsx');
    assert.match(src, /!item\.card && canReact && !item\.poll[^\n]*label: 'إعادة توجيه'/); assert.equal(src.slice(src.indexOf('const menuItems'), src.indexOf("thread.status === 'gone' ||")).match(/item\.poll/g)!.length, 1);
  });

  test('the notes are behind a mark in the corner, closed at first: until when, what may be chosen, no names', () => {
    for (const [html, name] of [[card(result()), 'معلومات عن الاستطلاع'], [card(result(), { poll: { ...POLL, quiz: true } }), 'معلومات عن السؤال']]) {
      assert.match(html, new RegExp(`aria-expanded="false"[^>]*aria-label="${name}"`)); assert.doesNotMatch(html, /data-poll-notes|لا تظهر أسماء|مفتوح|لا يمكن تغييره/);
    }
    assert.doesNotMatch(card(undefined), /aria-expanded/);
    const notes = (over: any, quiz = false, ended = false) => C.pollNotes(result(over), ended, quiz);
    assert.deepEqual(notes({ closesAt: null }), ['مفتوح بلا موعد', 'لك خيار واحد', 'يمكنك تغيير صوتك أو سحبه قبل الإغلاق', 'لا تظهر أسماء المصوّتين']);
    assert.deepEqual([2, 3].map((maxChoices) => notes({ maxChoices })[1]), ['يمكنك اختيار خيارين على الأكثر', 'يمكنك اختيار 3 خيارات على الأكثر']);
    assert.deepEqual(notes({ closesAt: null }, true), ['مفتوح بلا موعد', 'لك جواب واحد، ولا يمكن تغييره بعد إرساله', 'لا تظهر أسماء من أجابوا']);
    assert.deepEqual(notes({ closesAt: null, closed: true }, true), ['مغلق', 'لا تظهر أسماء من أجابوا']); assert.match(notes({})[0], /^مفتوح حتى /); assert.match(notes({ closesAt: iso(-1000) }, false, true)[0], /^مغلق، وموعد انتهائه /);
  });
  test('several choices: how many is said on the card', () => {
    assert.match(plain(card(result({ maxChoices: 2 }))), /استطلاع، اختر حتى 2/); assert.match(plain(card(result({ maxChoices: 3 }))), /يمكن اختيار أكثر من خيار/);
  });
  const QUIZ = { question: 'كم آية في سورة الكوثر؟', options: ['آيتان', 'ثلاث', 'أربع'], quiz: true };
  const asked = (over: any = {}, props: any = {}) => card({ seq: 2, maxChoices: 1, closesAt: iso(3_600_000), closed: false, voters: 10, mine: [], quiz: true, ...over }, { poll: QUIZ, ...props });
  test('a question not answered yet: no numbers and no hint, one answer, and it says it is for good', () => {
    const html = asked();
    assert.equal(html.match(/type="radio"/g)!.length, 3); assert.deepEqual(buttons(html), ['إرسال الجواب']);
    assert.doesNotMatch(html, /%|data-poll-bar|data-quiz-verdict|الجواب الصحيح/);
  });
  test('answered: right or wrong, the right one is marked, and nothing to change', () => {
    const wrong = asked({ mine: [3], answer: 2, counts: [1, 7, 2] });
    assert.match(wrong, /data-quiz-verdict="wrong"/); assert.deepEqual(buttons(wrong), []); assert.doesNotMatch(wrong, /<input/);
    for (const words of ['جوابك غير صحيح. الصحيح: ثلاث', 'أجاب 10 لاعبين، والإجابات الصحيحة 7', '7 (70%)']) assert.ok(plain(wrong).includes(words), words);
    const good = asked({ mine: [2], answer: 2, counts: [1, 7, 2] });
    assert.match(good, /data-quiz-verdict="right"/); assert.match(plain(good), /جوابك صحيح/);
  });
  test('who wrote it: the answer and the numbers, no field; closed: the right one for who did not answer; past its time and nothing from the server yet', () => {
    const author = asked({ answer: 2, counts: [1, 7, 2] }, { onClose: vote });
    assert.deepEqual(buttons(author), ['إغلاق السؤال']); assert.doesNotMatch(author, /<input|data-quiz-verdict/);
    const closed = asked({ closed: true, answer: 2, counts: [0, 0, 0], voters: 0 });
    assert.deepEqual(buttons(closed), []); assert.match(plain(closed), /ثلاث ، الجواب الصحيح[\s\S]*لم يجب أحد/);
    assert.match(plain(asked({ closesAt: iso(-1000) })), /يظهر الجواب الصحيح بعد لحظات/);
  });

  test('the sheet: written inside the card; a poll of one choice and an hour, or a question whose right answer is pressed', () => {
    const sheet = (props: any = {}) => draw(S.PollSheet, { create: async () => null, onClose() {}, onDone() {}, ...props });
    const html = sheet();
    assert.equal(html.match(/placeholder="الخيار \d"/g)!.length, 2); assert.doesNotMatch(html, /حذف الخيار|هو الجواب الصحيح/);
    assert.match(html, /data-poll-draft/); assert.match(html, /data-max-choices[^>]*>1</); assert.match(html, /id="poll-time"[^>]*value="60"/);
    assert.deepEqual([...html.matchAll(/aria-checked="true"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => plain(m[1]).trim()), ['استطلاع رأي', 'دقائق']);
    for (const words of ['سؤال وجواب', 'اختر خياراً واحداً · ينتهي بعد ساعة', 'المدة', 'ثوانٍ', 'دقائق', 'بلا موعد', 'إضافة خيار', 'إرسال الاستطلاع']) assert.ok(plain(html).includes(words), words);
    const quiz = sheet({ startQuiz: true });
    assert.equal(quiz.match(/هو الجواب الصحيح"/g)!.length, 2); assert.doesNotMatch(quiz, /data-max-choices/); assert.match(plain(quiz), /سؤال جديد[\s\S]*يجيب اللاعب مرة واحدة[\s\S]*إرسال السؤال/);
    assert.doesNotMatch(read('src/components/chat/ChatThread.tsx'), /onPoll|PollSheet/);
  });
  test('the time: seconds or minutes, up to a week, in both digits; in words, and as a countdown', () => {
    assert.deepEqual(['45', ' ٤٥ ', '۹۰', '10080', '0', '10081', '', '0.5', '-3', 'ساعة'].map((x) => S.secondsOf(x, 'minutes')), [2700, 2700, 5400, 604800, null, null, null, null, null, null]);
    assert.deepEqual(['5', '٣٠', '604800', '4', '604801'].map((x) => S.secondsOf(x, 'seconds')), [5, 30, 604800, null, null]);
    assert.deepEqual([5, 30, 60, 90, 120, 3600, 5400, 86400, 172800, 604800].map(durationLabel), ['5 ثوانٍ', '30 ثانية', 'دقيقة', 'دقيقة و30 ثانية', 'دقيقتين', 'ساعة', 'ساعة و30 دقيقة', 'يوم', 'يومين', '7 أيام']);
    assert.deepEqual([0, 9, 299, 3723, 176_409].map((n) => countdown(n)), [{ days: '', clock: '0:00' }, { days: '', clock: '0:09' }, { days: '', clock: '4:59' }, { days: '', clock: '1:02:03' }, { days: 'يومان', clock: '1:00:09' }]);
  });
  test('the countdown is before the number of votes; none without a date or when it is over; red in its last seconds', () => {
    const html = card(result({ closesAt: iso(299_000) }));
    assert.match(html, /role="timer"[^>]*data-poll-left="299"/); assert.match(plain(html), /4:59\s+صوّت 4 لاعبين/); assert.doesNotMatch(html, /#b91c1c/);
    assert.match(card(result({ closesAt: iso(9000) })), /data-poll-left="9" class="[^"]*#b91c1c/);
    for (const over of [{ closesAt: null }, { closesAt: iso(-1) }, { closed: true }]) assert.doesNotMatch(card(result(over)), /role="timer"/);
    assert.match(plain(asked()), /1:00:00\s+أجاب 10 لاعبين/, 'how many answered is told, not how many were right');
    assert.match(card(result(), {}), /data-poll-logo="poll"/); assert.match(asked(), /data-poll-logo="quiz"/);
  });
  test('a phone whose clock is wrong counts by the clock of the server', async () => {
    const { keepServerTime } = await import('../src/lib/serverClock.ts');
    try {
      keepServerTime(NOW - 60_000);
      assert.match(card(result({ closesAt: iso(-60_000 + 30_000) })), /data-poll-left="30"/);
      assert.match(card(result({ closesAt: iso(-60_001) })), /data-poll="closed"/);
    } finally { keepServerTime(NOW); }
  });
  test('of a question, in words', () => {
    assert.deepEqual([1, 5].map((n) => answeredLabel(n, null)), ['أجاب لاعب واحد', 'أجاب 5 لاعبين']);
    assert.deepEqual([[0, 0], [1, 1], [2, 0], [3, 3], [12, 5]].map(([n, r]) => answeredLabel(n, r)), ['لم يجب أحد بعد', 'أجاب لاعب واحد إجابة صحيحة', 'أجاب لاعبان، ولا إجابة صحيحة', 'أجاب 3 لاعبين، وكلها إجابات صحيحة', 'أجاب 12 لاعباً، والإجابات الصحيحة 5']);
  });
  test('what is to be put right, in words; the same rules as the server', () => {
    const says = (question: string, options: string[]) => S.pollProblem({ question, options });
    assert.equal(says('س', ['أ', 'ب', ' ']), null, 'an empty row is left out');
    assert.match(says('  ', ['أ', 'ب']), /السؤال أولاً/); assert.match(says('س', ['أ', '']), /خيارين/); assert.match(says('س', ['أ', ' أ ']), /مرتين/);
    assert.match(says('𝟙'.repeat(201), ['أ', 'ب']), /السؤال أطول/); assert.equal(says('𝟙'.repeat(200), ['𝟙'.repeat(80), 'ب']), null); assert.match(says('س', ['𝟙'.repeat(81), 'ب']), /الخيارات أطول/);
  });
  test('no faces, stars or six-sided shapes; both colours of the app', () => {
    for (const f of ['PollCard.tsx', 'PollSheet.tsx']) {
      const src = read(`src/components/chat/${f}`);
      assert.doesNotMatch(src, /\p{Extended_Pictographic}/u, f); assert.doesNotMatch(src, /Hexagon|Star\b|Sparkle|Triangle|<svg|polygon|clip-path|@capacitor/i, f); assert.match(src, /dark:/);
    }
  });
});
