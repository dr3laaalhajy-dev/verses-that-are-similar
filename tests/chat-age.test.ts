/**
 * "Are you 13 or older?" in the app, and SQL 55. The routes: chat-images-phase4.test.ts (chat, images, cards, administration) and
 * chat-images-phase7.test.ts (groups). Offline.
 * Run: node --import tsx --test tests/chat-age.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chatOffered, chatOpen, chatStore, createChatStore } from '../src/lib/chatStore.ts';
import { GROUP_LINK_KEY, createGroupStore } from '../src/lib/groupStore.ts';
import { AGE_TEXT, AgeActions } from '../src/components/chat/AgeGate.tsx';
import { MessageBubble } from '../src/components/chat/MessageBubble.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = (c: any, props: any) => renderToStaticMarkup(React.createElement(c, props));
const BOB = { id: 2, name: 'Bob', username: 'bob' };
const settle = async () => { for (let i = 0; i < 80; i += 1) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
type Age = 'ok' | 'required' | 'denied' | 'withdrawn';
const CODE = { required: 'AGE_REQUIRED', denied: 'AGE_DENIED', withdrawn: 'AGE_WITHDRAWN' };

/** The app of player 1, and a server that knows their age as api/_lib/chatAge.ts does. */
async function app(age: Age, { saved = new Map<string, string>(), start = true } = {}) {
  const tab = new Map<string, string>();
  const server = { age, down: false, calls: [] as string[] };
  const fetch = async (url: string, init?: RequestInit) => {
    const input: any = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
    server.calls.push(input.action);
    const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (server.down) return json({ code: 'AGE_UNAVAILABLE', error: 'تعذر تنفيذ الطلب، حاول مرة أخرى' }, 503);
    if (input.action === 'chat-age-confirm' && (server.age === 'required' || server.age === 'ok')) { server.age = 'ok'; return json({ success: true }); }
    if (input.action === 'chat-age-deny' && server.age !== 'withdrawn') { if (server.age === 'ok') return json({ success: true, confirmed: true }); server.age = 'denied'; return json({ success: true }); }
    if (server.age !== 'ok') return json({ code: CODE[server.age], error: 'x' }, 403);
    if (input.action === 'chat-list') return json({ conversations: [{ conversationId: 7, player: BOB, lastMessage: { seq: 3, mine: false, body: 'سلام', createdAt: new Date().toISOString() }, unread: 3, otherDeliveredSeq: 0, otherReadSeq: 0 }], images: true, groupsVisible: true, groupLinks: true, ...(input.groups === '1' ? { groups: { groups: [], players: {}, invites: 0 } } : {}) });
    if (input.action === 'chat-messages') return json({ conversationId: 7, messages: [], hasMore: false, myReadSeq: 0, otherDeliveredSeq: 0, otherReadSeq: 0, canSend: true });
    return json({ success: true, groups: [], players: {}, messages: [] });
  };
  const storage = (map: Map<string, string>) => () => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) }) as any;
  const deps: any = { fetch, storage: storage(saved), tab: storage(tab), hasToken: () => true, isActive: () => true, isOnline: () => true };
  const chat = createChatStore(deps); const groups = createGroupStore(deps, chat);
  const begin = async () => { groups.start(1); chat.allow(true); chat.start(1); await settle(); };
  if (start) await begin();
  return { chat, groups, server, saved, tab, begin, s: () => chat.getState(), end: () => { groups.start(null); chat.start(null); } };
}

describe('the question', () => {
  test('starting the app asks nothing: the chat button is there, and nothing of the chat is', async () => {
    const a = await app('required');
    assert.deepEqual([a.s().visible, a.s().age, a.s().ageAsk, a.s().isOpen, a.s().conversations.length, a.groups.getState().on, chatOpen(a.s())], [true, 'required', false, false, 0, false, false]); a.end();
  });
  test('any way in asks first, opens nothing and sends nothing', async () => {
    const ways: ((a: Awaited<ReturnType<typeof app>>) => unknown)[] = [(a) => a.chat.openList(), (a) => a.chat.openThread(BOB), (a) => a.chat.openMessage(BOB, 1), (a) => a.chat.openScreen('new'), (a) => a.chat.askAge()];
    for (const way of ways) {
      const a = await app('required'); const before = a.server.calls.length; await way(a); await settle();
      assert.deepEqual([a.s().ageAsk, a.s().isOpen, a.s().openFriendId, a.server.calls.length - before], [true, false, null, 0], String(way)); a.end();
    }
  });
  test('"yes": opens what was pressed, once, and it is not asked again', async () => {
    const a = await app('required'); a.chat.openThread(BOB); assert.equal(await a.chat.confirmAge(), null); await settle();
    assert.deepEqual([a.s().age, a.s().ageAsk, a.s().isOpen, a.s().openFriendId, a.s().conversations.length, a.s().images, a.groups.getState().on], ['ok', false, true, 2, 1, true, true]);
    assert.equal(a.server.calls.filter((c) => c === 'chat-age-confirm').length, 1); a.end();
    const again = await app('ok', { saved: a.saved }); again.chat.openList(); assert.deepEqual([again.s().ageAsk, again.s().isOpen], [false, true]); again.end();
  });
  test('pressed before the server answered, as on the first day of an old player: closed, asked, and opened after', async () => {
    const saved = new Map<string, string>(); const first = await app('ok', { saved }); first.end();
    const a = await app('required', { saved, start: false }); a.groups.start(1); a.chat.allow(true); a.chat.start(1); a.chat.openThread(BOB); assert.equal(a.s().isOpen, true, 'the app remembers that the chat is shown');
    await settle(); assert.deepEqual([a.s().isOpen, a.s().ageAsk], [false, true]); await a.chat.confirmAge(); await settle(); assert.deepEqual([a.s().isOpen, a.s().openFriendId], [true, 2]); a.end();
  });
  test('closed without an answer: where the player was, nothing is sent or kept, and nothing opens later by itself. Pressing the chat asks again', async () => {
    const a = await app('required'); a.chat.openThread(BOB); const [sent, kept] = [a.server.calls.length, JSON.stringify([...a.saved])]; a.chat.leaveAge(); await settle(); assert.deepEqual([a.server.calls.length, JSON.stringify([...a.saved]), a.server.age], [sent, kept, 'required']);
    assert.deepEqual([a.s().ageAsk, a.s().isOpen, a.s().age, chatOffered(a.s())], [false, false, 'required', true]);
    const next = await app('required', { saved: a.saved }); assert.deepEqual([next.s().age, next.s().ageAsk, chatOffered(next.s())], ['required', false, true], 'its button is still there'); next.end();
    a.chat.openList(); assert.equal(a.s().ageAsk, true); assert.equal(await a.chat.confirmAge(), null); await settle(); assert.deepEqual([a.s().openFriendId, a.s().isOpen], [null, true]); a.end();
  });
  test('"no": the chat stays closed and says so, nothing opens, and it is not asked again, on this device or another', async () => {
    const a = await app('required'); a.chat.openThread(BOB); assert.equal(await a.chat.denyAge(), null); await settle();
    assert.deepEqual([a.server.age, a.s().age, a.s().ageAsk, a.s().isOpen, a.groups.getState().on, chatOpen(a.s())], ['denied', 'denied', true, false, false, false]); a.chat.leaveAge(); assert.equal(a.s().ageAsk, false);
    a.chat.openList(); assert.deepEqual([a.s().age, a.s().ageAsk, a.s().isOpen], ['denied', true, false], 'pressed again: the words, not the question');
    await a.chat.confirmAge(); await settle(); assert.deepEqual([a.s().age, a.s().isOpen], ['denied', false], 'no way to a "yes" from here'); a.end();
    const other = await app('denied'); assert.deepEqual([other.s().age, other.s().ageAsk], ['denied', false]); other.server.age = 'required'; await other.chat.poll(); await settle(); other.chat.openList(); assert.deepEqual([other.s().age, other.s().ageAsk], ['required', true], 'lifted by the administration: asked again'); other.end();
  });
  test('"no" not saved: told, and still asked. "No" after a "yes" on another device: the "yes" stays, and nothing opens', async () => {
    const a = await app('required'); a.chat.openList(); a.server.down = true; assert.match(String(await a.chat.denyAge()), /حاول مرة أخرى/); assert.deepEqual([a.s().age, a.s().ageAsk], ['required', true]);
    a.server.down = false; a.server.age = 'ok'; assert.equal(await a.chat.denyAge(), null); await settle(); assert.deepEqual([a.s().age, a.s().ageAsk, a.s().isOpen, a.s().conversations.length], ['ok', false, false, 1]); a.end();
  });
  test('one button of the two in the top bar: the chat until the answer and after a "yes", the friends after a "no" or a withdrawal, also at the next start before the server answers; lifted: the chat again', async () => {
    for (const [age, offered] of [['required', true], ['ok', true], ['denied', false], ['withdrawn', false]] as const) {
      const a = await app(age); assert.equal(chatOffered(a.s()), offered, age); a.end();
      const next = await app(age, { saved: a.saved, start: false }); next.server.down = true; next.groups.start(1); next.chat.allow(true); next.chat.start(1); assert.equal(chatOffered(next.s()), offered, `${age}, at once`); next.end();
    }
    const a = await app('required'); a.chat.openList(); await a.chat.denyAge(); assert.equal(chatOffered(a.s()), false); a.chat.leaveAge(); a.server.age = 'required'; await a.chat.poll(); await settle(); assert.deepEqual([chatOffered(a.s()), a.s().ageAsk], [true, false]); a.chat.openList(); assert.equal(a.s().ageAsk, true); a.end();
  });
  test('it was not saved: told in words, and still asked', async () => {
    const a = await app('required'); a.chat.openList(); a.server.down = true; assert.match(String(await a.chat.confirmAge()), /حاول مرة أخرى/); assert.deepEqual([a.s().ageAsk, a.s().age, a.s().isOpen], [true, 'required', false]);
    a.server.down = false; assert.equal(await a.chat.confirmAge(), null); await settle(); assert.equal(a.s().isOpen, true); a.end();
  });
  test('the link of a group waits for the answer', async () => {
    const a = await app('required', { start: false }); a.tab.set(GROUP_LINK_KEY, 'A'.repeat(32)); await a.begin();
    assert.deepEqual([a.s().ageAsk, a.groups.getState().on], [true, false]); a.chat.leaveAge(); assert.equal(a.tab.get(GROUP_LINK_KEY), undefined, 'closed: forgotten'); a.end();
  });
  test('withdrawn while the chat is open: everything of it leaves the screen, it says so, and confirming does nothing', async () => {
    const a = await app('ok'); a.chat.openThread(BOB); await settle(); a.server.age = 'withdrawn'; await a.chat.poll(); await settle();
    assert.deepEqual([a.s().age, a.s().ageAsk, a.s().isOpen, a.s().conversations.length, Object.keys(a.s().threads).length, a.groups.getState().on], ['withdrawn', true, false, 0, 0, false]);
    await a.chat.confirmAge(); assert.equal(a.s().age, 'withdrawn'); a.chat.leaveAge(); assert.equal(a.s().ageAsk, false);
    a.server.age = 'ok'; await a.chat.poll(); await settle(); assert.equal(a.s().age, 'ok', 'lifted and confirmed on another device'); a.end();
  });
  test('the next player on the device starts clean', async () => {
    const a = await app('withdrawn'); a.chat.openList(); a.chat.start(null); assert.deepEqual([a.s().age, a.s().ageAsk], ['ok', false]); a.end();
  });
});

describe('on the screen', () => {
  const show = (props: any) => html(AgeActions, { busy: null, error: null, onAnswer() {}, onLeave() {}, onFriends() {}, ...props });
  test('"yes" and "no", alike; one button alone for an account that is closed, with calm words', () => {
    assert.deepEqual([AGE_TEXT.title, AGE_TEXT.yes, AGE_TEXT.no], ['هل عمرك 13 سنة أو أكثر؟', 'نعم', 'لا']);
    const asks = show({ age: 'required' }); const buttons = [...asks.matchAll(/<button[^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/g)]; assert.deepEqual(buttons.map((b) => b[2]), ['نعم', 'لا', 'فتح الأصدقاء']); assert.equal(buttons[0][1], buttons[1][1], 'neither is pushed'); const plain = asks.replace(/&quot;/g, '"'); assert.ok(plain.includes(AGE_TEXT.ifNo) && plain.indexOf(AGE_TEXT.ifNo) < plain.indexOf('<button'), 'what "no" does is said before the buttons'); assert.match(AGE_TEXT.ifNo, /ستخرج من مجموعاتك.*إلا بعد مراجعة الإدارة/); assert.ok(!asks.includes('ليس الآن')); assert.ok(show({ age: 'required', error: 'خطأ' }).includes('role="alert"'));
    for (const age of ['denied', 'withdrawn'] as const) { const closed = show({ age }); assert.ok(closed.includes(AGE_TEXT.close) && !closed.includes('نعم') && !closed.includes('data-chat-age-if-no')); assert.equal(closed.match(/<button/g)?.length, 1); assert.match(AGE_TEXT[age], /غير متاحة لحسابك/); }
    assert.match(AGE_TEXT.body, /والصور والرسائل الصوتية إن كانت متاحة/); assert.match(AGE_TEXT.body, /ولا نطلب تاريخ ميلادك/); assert.match(AGE_TEXT.body, /اللعب والأصدقاء/);
  });
  test('over the app, and nothing until asked', () => {
    const overlays = read('src/components/common/GlobalOverlays.tsx'); assert.ok(overlays.includes('<AgeGate />')); assert.equal(chatStore.getState().ageAsk, false);
    assert.match(read('src/components/chat/AgeGate.tsx'), /if \(!ageAsk \|\| age === 'ok'\) return null/);
  });
  test('the friends stay reachable: their button when the chat is closed for the account, a way from the question, and their own window', () => {
    assert.match(read('src/components/layout/MainLayout.tsx'), /isChatVisible = chatOffered\(chat\)/); assert.match(read('src/lib/openFriends.ts'), /if \(chatOpen\(chatStore\.getState\(\)\)\)/);
  });
  test('the card of a challenge from the waiting room asks too', () => assert.match(read('src/pages/GroupWaitingPage.tsx'), /if \(!chatStore\.askAge\(open\)\) open\(\)/));
  test('an image an admin deleted: calm words, for both sides, and no picture', () => {
    for (const mine of [true, false]) { const out = html(MessageBubble, { id: '1', body: 'تم حذف الصورة', mine, time: '1', imageRemoved: true, onMenu() {}, onRetry() {} }); assert.ok(out.includes('data-image-removed') && out.includes('تم حذف الصورة') && !out.includes('<img')); }
  });
  test('the administration: both buttons only for who handles; none to delete once it is gone', async () => {
    const { ReportCard } = await import('../src/components/Admin/ReportsPanel.tsx');
    const report = (more: any = {}, reported: any = {}) => ({ id: 'r', reason: 'indecent_image', note: null, status: 'new', createdAt: '', reviewedAt: null, reporter: null, reported: { ...BOB, ...reported }, message: { body: 'صورة', sentAt: null, image: { width: 6, height: 4, ...more } } });
    const card = (r: any, more: any = {}) => html(ReportCard, { report: r, canManageUsers: false, busy: false, onReply() {}, onBlock() {}, onImagesStop() {}, onImageDelete() {}, onAge() {}, token: 't', ...more });
    const out = card(report()); assert.ok(out.includes('حذف الصورة') && out.includes('سحب تأكيد العمر')); const only = card(report(), { canHandle: false }); assert.ok(!only.includes('image-delete') && !only.includes('age-withdraw'));
    const gone = card(report({ removed: true }, { ageWithdrawn: 'admin' })); assert.ok(!gone.includes('data-report-action="image-delete"') && gone.includes('data-image-gone') && gone.includes('رفع سحب التأكيد') && gone.includes('data-age-withdrawn="admin"') && gone.includes('سحبت الإدارة'));
    const own = card(report({}, { ageWithdrawn: 'player' })); assert.ok(own.includes('data-age-withdrawn="player"') && own.includes('أجاب اللاعب') && own.includes('رفع قفل جواب') && !own.includes('رفع سحب التأكيد'));
    const groups = read('src/components/Admin/GroupReportsPanel.tsx'); for (const part of ['canHandle && onImageDelete && ofImage && !imageGone', 'canHandle && onAge && report.reported', "op: 'image-delete'", "op: 'age-withdraw'"]) assert.ok(groups.includes(part), part);
  });
});

test('SQL 55: a table for the server alone, no birth date, nothing that exists is changed; the rollback takes back only its own', () => {
  const code = read('supabase/hotfix/55-chat-age.sql').replace(/--.*$/gm, ''); const back = read('supabase/hotfix/55-rollback.sql').replace(/--.*$/gm, '');
  assert.match(code, /ENABLE ROW LEVEL SECURITY/i); assert.doesNotMatch(code, /CREATE POLICY|SECURITY DEFINER|birth|INSERT INTO public\.(?!chat_age_confirmations)|DROP (TABLE|FUNCTION|CONSTRAINT)/i); assert.match(code, /md5\(/i); assert.match(code, /REVOKE ALL/i);
  for (const [, table] of code.matchAll(/ALTER TABLE (?:ONLY )?(?:IF EXISTS )?public\.(\w+)/gi)) assert.equal(table, 'chat_age_confirmations');
  assert.ok([...back.matchAll(/DROP \w+ (?:IF EXISTS )?public\.(\w+)/gi)].every(([, name]) => /^chat_age_/.test(name)));
  // The empty withdrawn_by means the player's own "no": no link may empty it, and an admin's needs a number
  assert.match(code, /withdrawn_by integer,/); assert.match(code, /p_withdrawn and p_admin is null\) then return 'invalid'/); for (const f of ['confirm', 'deny', 'withdraw']) assert.match(back, new RegExp(`DROP FUNCTION IF EXISTS public\\.chat_age_${f}\\(`));
});
