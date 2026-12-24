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
