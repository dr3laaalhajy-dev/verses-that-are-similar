/**
 * Back inside the chat, on the real stores: a conversation goes to the list, the list closes the chat.
 *   node --import tsx --experimental-test-module-mocks --test tests/chat-back.test.ts
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';

(globalThis as any).React = React;
(globalThis as any).fetch = async () => new Response('{}', { status: 503 });
let isWide = false;
const { chatDepth, chatBack } = await import('../src/components/chat/ChatWindow.tsx');
const { chatStore } = await import('../src/lib/chatStore.ts');
const { groupStore } = await import('../src/lib/groupStore.ts');

const friend: any = { id: 7, name: 'أحمد', username: 'ahmad', uniquePlayerId: 'A7', avatarId: null };
const depth = () => {
  const s = chatStore.getState();
  return s.isOpen ? chatDepth(s.panel, Boolean(s.openFriendId || groupStore.getState().openId), isWide) : 0;
};
const press = () => {
  const had = (globalThis as any).window;
  (globalThis as any).window = { matchMedia: () => ({ matches: isWide }) };
  try { chatBack(); } finally { (globalThis as any).window = had; }
};
beforeEach(() => { isWide = false; groupStore.close(); chatStore.close(); });

test('phone: from a conversation to the list of chats, then out of the chat', () => {
  chatStore.openList();
  assert.equal(depth(), 1);
  chatStore.openThread(friend);
  assert.equal(depth(), 2);
  press();
  assert.deepEqual([chatStore.getState().isOpen, chatStore.getState().openFriendId, depth()], [true, null, 1]);
  press();
  assert.deepEqual([chatStore.getState().isOpen, depth()], [false, 0]);
});

test('phone: a conversation opened from outside the list still goes to the list first', () => {
  chatStore.openThread(friend);
  assert.equal(depth(), 2);
  press();
  assert.deepEqual([chatStore.getState().isOpen, chatStore.getState().openFriendId], [true, null]);
});

test('a panel over the conversation closes alone', () => {
  chatStore.openThread(friend);
  chatStore.openPanel('info' as any);
  assert.equal(depth(), 3);
  press();
  assert.deepEqual([chatStore.getState().panel, chatStore.getState().openFriendId, depth()], [null, 7, 2]);
});

test('wide screen: the list is beside the conversation, one step closes both', () => {
  isWide = true;
  chatStore.openThread(friend);
  assert.equal(depth(), 1);
  press();
  assert.equal(chatStore.getState().isOpen, false);
});

test('the window declares these layers', () => {
  assert.match(readFileSync('src/components/chat/ChatWindow.tsx', 'utf8'), /useBackLayer\(isOpen \? chatDepth\(state\.panel, Boolean\(state\.openFriendId \|\| groups\.openId\), isWide\) : 0, chatBack\);/);
});
