/**
 * The "متين شات" button of the top bar (src/components/chat/ChatButton.tsx). Offline.
 * Run: npm test
 */
import { test, describe, mock, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chatStore } from '../src/lib/chatStore.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
/** Before the server has answered. */
const atFirst = chatStore.getState();
const app = { pendingFriendRequestsCount: 0 };
let ui: typeof import('../src/components/chat/ChatButton.tsx');

before(async () => {
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
  ui = await import('../src/components/chat/ChatButton.tsx');
});

function show(visible: boolean, unread: number[] = [], requests = 0) {
  app.pendingFriendRequestsCount = requests;
  const state = { ...atFirst, visible, conversations: unread.map((n) => ({ unread: n })) } as any;
  const m = mock.method(chatStore, 'getState', () => state);
  try { return renderToStaticMarkup(React.createElement(ui.ChatButton)); } finally { m.mock.restore(); }
}

describe('the chat button of the top bar', () => {
  test('by the answer about the age: there until it and after a "yes", at every width; not after a "no" or a withdrawal', () => {
    for (const [age, there] of [['ok', true], ['required', true], ['denied', false], ['withdrawn', false]] as const) {
      const m = mock.method(chatStore, 'getState', () => ({ ...atFirst, visible: true, age }) as any);
      try { const html = renderToStaticMarkup(React.createElement(ui.ChatButton)); assert.equal(html.includes('data-chat-button'), there, age); assert.ok(!html.includes('hidden ') || !/max-lg:hidden/.test(html)); } finally { m.mock.restore(); }
    }
    // The friends button by the opposite of the same rule: never both, never neither
    const layout = read('src/components/layout/MainLayout.tsx'); assert.match(layout, /isChatVisible = chatOffered\(chat\)/); assert.doesNotMatch(layout, /max-lg:hidden/); assert.match(read('src/components/chat/ChatButton.tsx'), /if \(!chatOffered\(chat\)\) return null/);
    const friends = read('src/components/friends/FriendsModal.tsx'); assert.doesNotMatch(friends, /chat\.visible/); assert.match(read('src/pages/GroupWaitingPage.tsx'), /useChatOffered\(\)/);
  });

  test('only once the chat is known to be shown, and it asks for nothing itself', () => {
    assert.equal(atFirst.visible, false);
    assert.equal(show(false, [4], 2), '');
    assert.match(show(true), /<button[^>]*aria-label="متين شات"[\s\S]*<svg/);
    assert.doesNotMatch(read('src/components/chat/ChatButton.tsx'), /fetch\(|setInterval|\.poll\(/);
  });

  test('unread messages and friend requests together, to 9+', () => {
    const count = (unread: number[], requests = 0) => show(true, unread, requests).match(/data-chat-unread[^>]*>([^<]*)</)?.[1];
    assert.deepEqual([count([]), count([1]), count([], 1), count([4, 4], 1), count([9], 1)], [undefined, '1', '1', '9', '9+']);
  });

  test('it opens the chats alone, in the place of the friends button', () => {
    const button = read('src/components/chat/ChatButton.tsx');
    assert.match(button, /onClick=\{chatStore\.openList\}/);
    assert.doesNotMatch(button, /setIsFriendsModalOpen/);
    assert.match(read('src/components/layout/MainLayout.tsx'), /<ChatButton \/>[\s\S]{0,200}app\.playerName && !isChatVisible && \(/);
    assert.doesNotMatch(read('src/components/common/GlobalOverlays.tsx'), /ChatButton/);
  });
});
