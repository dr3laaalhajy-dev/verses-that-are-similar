/**
 * Starting a conversation from the chats: the corner button leads to the friends and the search,
 * and each player found there can be added, is waiting, or can be written to. Offline.
 * Run: npm test
 */
import { test, describe, mock, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chatStore } from '../src/lib/chatStore.ts';
import { SearchResultAction } from '../src/components/friends/SearchResultAction.tsx';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const props = { name: 'سعد', isFriend: false, isSent: false, chatVisible: true, isBusy: false, onAdd() {}, onChat() {} };
const html = (over: object) => renderToStaticMarkup(React.createElement(SearchResultAction, { ...props, ...over }));

describe('a player found by the search', () => {
  test('not a friend: a green button that adds', () => {
    const add = html({});
    assert.match(add, /<button[^>]*bg-\[#064e3b\][\s\S]*lucide-user-plus[\s\S]*إضافة صديق/);
    assert.doesNotMatch(add, /محادثة/);
    assert.match(html({ isBusy: true }), /<button[^>]*disabled/, 'not sent twice');
  });

  test('a request sent: only the state', () => {
    assert.match(html({ isSent: true }), /تم الإرسال/);
    assert.doesNotMatch(html({ isSent: true }), /<button/);
  });

  test('a friend: a button to the conversation, and nothing of the chat while it is hidden', () => {
    assert.match(html({ isFriend: true }), /<button[^>]*aria-label="محادثة مع سعد"/);
    assert.match(html({ isFriend: true, isSent: true }), /محادثة/, 'accepted since the search');
    const hidden = html({ isFriend: true, chatVisible: false });
    assert.match(hidden, /صديق/);
    assert.doesNotMatch(hidden, /<button|محادثة/);
  });

  test('each button does its own thing', () => {
    const done: string[] = [];
    const click = (over: object) => (SearchResultAction as any)({ ...props, onAdd: () => done.push('add'), onChat: () => done.push('chat'), ...over }).props.onClick?.();
    click({}); click({ isFriend: true }); click({ isSent: true }); click({ isFriend: true, chatVisible: false });
    assert.deepEqual(done, ['add', 'chat']);
    const modal = read('src/components/friends/FriendsModal.tsx');
    assert.match(modal, /chatVisible=\{chatOffered\(chat\)\}/);
    assert.match(modal, /onAdd=\{\(\) => handleSendRequest\(player\)\}/, 'the request of before');
    assert.match(modal, /onChat=\{\(\) => \{ chatStore\.openThread\(player\); handleSearch\(''\); onClose\(\); \}\}/);
  });
});

describe('the new conversation button of the chats', () => {
  let ui: typeof import('../src/components/chat/ChatWindow.tsx');
  const app: any = { view: 'home' };
  before(async () => {
    mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
    ui = await import('../src/components/chat/ChatWindow.tsx');
  });
  after(() => mock.restoreAll());
  const atFirst = chatStore.getState();
  const show = (over: object) => {
    const state = { ...atFirst, visible: true, isOpen: true, listStatus: 'ready', ...over } as any;
    const m = mock.method(chatStore, 'getState', () => state);
    try { return renderToStaticMarkup(React.createElement(ui.ChatWindow)); } finally { m.mock.restore(); }
  };

  test('over the conversations, and when there are none', () => {
    const one = { conversationId: 7, player: { id: 2, name: 'سعد' }, unread: 0, lastMessage: { seq: 1, mine: false, body: 'سلام', createdAt: new Date(0).toISOString() } };
    assert.match(show({ conversations: [one] }), /aria-label="محادثة جديدة أو إضافة صديق"[\s\S]*سعد/);
    assert.match(show({ conversations: [] }), /aria-label="محادثة جديدة أو إضافة صديق"[\s\S]*لا توجد محادثات بعد/);
    assert.equal(show({ visible: false }), '', 'not while the chat is hidden');
  });
});
