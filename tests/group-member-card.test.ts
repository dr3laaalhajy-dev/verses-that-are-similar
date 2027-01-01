/**
 * The card of a player pressed in a group (src/components/chat/GroupMemberCard.tsx).
 * Run: node --import tsx --experimental-test-module-mocks --test tests/group-member-card.test.ts
 */
import { test, describe, mock, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app: any = { playerId: 1, blockedPlayers: [], systemSettings: {}, handleOpenPlayerProfile() {} };
let M: any; let S: any;
before(async () => {
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
  M = await import('../src/components/chat/GroupMemberCard.tsx');
  S = await import('../src/components/friends/usePlayerSearch.ts');
});
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; app.systemSettings = {}; });

const facts = (over = {}) => ({ friendship: 'ACCEPTED', points: 1250, cups: 8, streak: 12, mutual: 4, ...over });
const show = (over: any = {}) => renderToStaticMarkup(React.createElement(M.GroupMemberCard, {
  player: { id: 2, name: 'سعد', uniquePlayerId: 'MT-2048', avatarId: null }, role: 'admin', blocked: false, known: facts(), onReport() {}, onBlock() {}, onClose() {}, ...over,
}));
const circles = (html: string) => [...html.matchAll(/data-member-circle="(\w+)"( disabled="")?/g)].map((m) => m[1] + (m[2] ? '-' : ''));

describe('the card of a member', () => {
  test('a friend: a conversation and a challenge, and no word about friends only', () => {
    const html = show();
    assert.deepEqual(circles(html), ['chat', 'challenge', 'profile', 'report', 'block']);
    assert.doesNotMatch(html, /data-member-note/);
    for (const t of ['سعد', 'مشرف، 4 أصدقاء مشتركين، ', 'MT-2048', '1250', 'محادثة', 'بروفايله']) assert.ok(html.includes(t), t);
  });
  test('not a friend: add, and the conversation is locked and says why', () => {
    const html = show({ known: facts({ friendship: 'NONE', mutual: 0 }), role: 'member' });
    assert.deepEqual(circles(html), ['add', 'locked-', 'profile', 'report', 'block']);
    assert.match(html, /data-member-note[\s\S]*المحادثة متاحة للأصدقاء فقط/);
    assert.doesNotMatch(html, /مشترك/);
  });
  test('a request on its way, or theirs to accept', () => {
    assert.deepEqual(circles(show({ known: facts({ friendship: 'PENDING_SENT' }) })).slice(0, 2), ['sent-', 'locked-']);
    assert.deepEqual(circles(show({ known: facts({ friendship: 'PENDING_RECEIVED' }) })).slice(0, 2), ['accept', 'locked-']);
  });
  test('blocked, gone from the group, challenges closed, and before the answer of the server', () => {
    assert.deepEqual(circles(show({ blocked: true })), ['profile', 'report', 'unblock']);
    assert.deepEqual(circles(show({ role: undefined })), ['chat', 'challenge', 'profile', 'block']);
    app.systemSettings = { hideGroupChallenge: true };
    assert.deepEqual(circles(show()), ['chat', 'profile', 'report', 'block']);
    const waiting = show({ known: undefined });
    assert.deepEqual(circles(waiting), ['profile', 'report', 'block']);
    assert.match(waiting, /جاري التحميل/); assert.doesNotMatch(waiting, /data-member-note/);
  });
  test('what is read: the friendship and the numbers; without the shared friends it still opens', async () => {
    const asked: string[] = []; let shared = true; let profile = true;
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      const ok = url.includes('friend-mutual') ? shared : profile;
      return { ok, json: async () => (url.includes('friend-mutual') ? { mutual: 3 } : { player: { points: 5, cups: 1, streak: 2 }, friendshipStatus: 'NONE' }) };
    }) as any;
    assert.deepEqual(await M.readMember(1, 2), { friendship: 'NONE', points: 5, cups: 1, streak: 2, mutual: 3 });
    assert.deepEqual(asked.sort(), ['/api/friends?action=friend-mutual&targetId=2', '/api/friends?action=profile&targetId=2&viewerId=1']);
    shared = false; assert.equal((await M.readMember(1, 2)).mutual, 0);
    profile = false; assert.equal(await M.readMember(1, 2), null);
  });
  test('asking to be friends: what became of it, or the words of the server', async () => {
    let answer: any = [true, { status: 'ACCEPTED' }]; let sent: any;
    globalThis.fetch = (async (_: string, init: any) => { sent = JSON.parse(init.body); if (!answer) throw new Error('offline'); return { ok: answer[0], json: async () => answer[1] }; }) as any;
    const ask = () => S.sendFriendRequest({ id: 1, uniquePlayerId: 'MT-1' }, { id: 2, uniquePlayerId: 'MT-2' });
    assert.deepEqual([await ask(), sent], [{ status: 'ACCEPTED' }, { action: 'send-request', requesterId: 'MT-1', targetId: 'MT-2' }]);
    answer = [false, { error: 'لا' }]; assert.deepEqual(await ask(), { error: 'لا' });
    const quiet = mock.method(console, 'error', () => {});
    answer = null; assert.deepEqual(await ask(), { error: 'تعذر إرسال طلب الصداقة' });
    quiet.mock.restore();
  });
  test('a member, a picture or a name pressed opens it; the profile of the game stays without a message button', () => {
    assert.match(read('src/components/chat/GroupInfo.tsx'), /onClick=\{\(\) => onMember\(m\.player\.id\)\}/);
    const thread = read('src/components/chat/GroupThread.tsx');
    assert.match(thread, /onMember=\{setPressed\}/); assert.match(thread, /players\[id\]\) setPressed\(id\)/);
    assert.doesNotMatch(thread, /handleOpenPlayerProfile/);
    assert.doesNotMatch(read('src/components/profile/PublicProfileModal.tsx'), /chatStore/);
    assert.doesNotMatch(read('src/components/chat/GroupMemberCard.tsx'), /\p{Extended_Pictographic}/u);
  });
});
