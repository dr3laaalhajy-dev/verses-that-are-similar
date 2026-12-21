/** "عدم استقبال دعوات من هذا اللاعب لمدة 5 دقائق": the copies on the two devices. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dndRemaining, refuseInviteDuringDnd, rememberDnd } from '../src/lib/inviteDnd.ts';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
});

test('lasts the five minutes, for that pair and side only', () => {
  const t = 1_000_000;
  rememberDnd('from', 2, 1, 300, t);
  assert.equal(dndRemaining('from', '2', '1', t), 300);
  assert.equal(dndRemaining('from', 2, 1, t + 299_000), 1);
  assert.equal(dndRemaining('from', 2, 1, t + 300_000), 0);
  assert.equal(dndRemaining('from', 2, 3, t), 0);
  assert.equal(dndRemaining('to', 2, 1, t), 0);
  assert.equal(dndRemaining('from', null, 1, t), 0);
});

test('an invite during the five minutes is not shown, and the sender gets the time left', () => {
  const sent: any[] = [];
  const respond = async (...a: any[]) => { sent.push(a); };
  const invite = { roomId: 'r', senderId: 1, senderTarget: 'MT-AAAA' };
  assert.equal(refuseInviteDuringDnd(invite, 2, respond), false);
  rememberDnd('from', 2, 1, 120);
  assert.equal(refuseInviteDuringDnd(invite, 2, respond), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'MT-AAAA');
  assert.equal(sent[0][2].doNotDisturb, true);
  assert.ok(sent[0][2].cooldownRemaining > 110 && sent[0][2].cooldownRemaining <= 120);
});

test('wired in: both invite listeners, the modal, and one clearing per leave', () => {
  const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
  assert.equal(src('contexts/AppContext.tsx').match(/if \(refuseInviteDuringDnd\(/g)?.length, 2);
  assert.match(src('components/friends/RoomInviteModal.tsx'), /rememberDnd\('from', receiverId, inviteSender\(invite\)\)/);
  assert.match(src('pages/GroupWaitingPage.tsx'), /targetKey && isNewLeave/);
});
