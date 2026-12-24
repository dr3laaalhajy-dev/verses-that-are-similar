/**
 * The floating "متين شات" button over the streak button (src/components/chat/ChatButton.tsx). Offline.
 * Run: npm test
 */
import { test, describe, mock, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chatStore, createChatStore } from '../src/lib/chatStore.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MAIN = ['home', 'challenges', 'scores', 'library', 'settings'];
const OTHERS = [
  'mushaf', 'list', 'adhkar', 'hadith', 'book', 'encyclopedia', 'islamic_videos', 'challenge', 'speed_challenge', 'speed_menu', 'skills_menu', 'skills_count_selection',
  'skills_results', 'islamic_quiz', 'daily_chest_challenge', 'group_menu', 'group_create', 'group_join', 'group_waiting', 'group_game', 'city', 'admin',
];
/** Before the server has answered. */
const atFirst = chatStore.getState();
const app = { view: 'home', streakInfo: { streak: 3 } as object | null };
let ui: typeof import('../src/components/chat/ChatButton.tsx');

before(async () => {
  mock.module('../src/contexts/AppContext', { namedExports: { useApp: () => app, toast: {} } });
  ui = await import('../src/components/chat/ChatButton.tsx');
});
afterEach(() => { mock.restoreAll(); Object.assign(app, { view: 'home', streakInfo: { streak: 3 } }); });

/** The button on a page, with the chat shown or not and this many unread in each conversation. */
function show(view: string, visible = true, unread: number[] = []) {
  app.view = view;
  const state = { ...atFirst, visible, conversations: unread.map((n) => ({ unread: n })) } as any;
  mock.restoreAll(); // the page shown before
  mock.method(chatStore, 'getState', () => state);
  return renderToStaticMarkup(React.createElement(ui.ChatButton)) + renderToStaticMarkup(React.createElement(ui.ChatButtonRoom, { view }));
}

describe('the floating chat button', () => {
  test('on the five main pages and nowhere else', () => {
    for (const view of MAIN) assert.match(show(view), /<button[^>]*data-chat-button[^>]*aria-label="متين شات"[\s\S]*<svg[\s\S]*>متين شات<\/b>/, view);
    for (const view of OTHERS) assert.equal(show(view), '', view);
  });

  test('without the switch there is no button, and it asks for nothing', () => {
    assert.equal(atFirst.visible, false, 'nor before the server has answered, or when it could not');
    let asked = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async () => { asked += 1; throw new Error('no request'); }) as any;
    try {
      for (const view of MAIN) assert.equal(show(view, false, [4]), '', view);
      show('home');
    } finally { globalThis.fetch = real; }
    assert.equal(asked, 0);
    assert.doesNotMatch(read('src/components/chat/ChatButton.tsx'), /fetch\(|setInterval|\.poll\(|\.allow\(|\.start\(/);
  });

  test('the unread of all conversations together, to 9+', () => {
    const count = (unread: number[]) => show('home', true, unread).match(/data-chat-unread[^>]*>([^<]*)</)?.[1];
    assert.deepEqual([count([]), count([0, 0]), count([1]), count([4, 5]), count([4, 6]), count([200])], [undefined, undefined, '1', '9', '9+', '9+']);
  });

  test('over the streak button, and in its place where that one is not shown', () => {
    assert.match(show('home'), /\[--under:72px\] sm:\[--under:61px\]/);
    assert.match(show('scores'), /\[--under:0px\]/);
    app.streakInfo = null;
    assert.match(show('home'), /\[--under:0px\]/);
    // The same card and the same edge
    const [badge, button] = [read('src/components/StreakBadge.tsx'), read('src/components/chat/ChatButton.tsx')];
    assert.ok(badge.includes('${FLOATING_CARD}`') && button.includes('${FLOATING_CARD}`'));
    for (const part of ['[--gap:8px] sm:[--gap:12px] lg:[--gap:20px]', 'right-[var(--gap)]', 'text-[#1c1917] dark:text-regalGold-100']) {
      assert.ok(badge.includes(part) && button.includes(part), part);
    }
    assert.doesNotMatch(button, /shadow-/);
    assert.match(badge, /min-w-\[70px\] h-\[64px\]/, '72px is its height and the 8px between them');
  });

  test('it opens the chats alone, so that closing them gives back the page', () => {
    const button = read('src/components/chat/ChatButton.tsx');
    assert.match(button, /onClick=\{chatStore\.openList\}/);
    assert.doesNotMatch(button, /setIsFriendsModalOpen/);
    const store = createChatStore();
    store.openList();
    assert.deepEqual([store.getState().isOpen, store.getState().openFriendId], [true, null]);
    store.close();
    assert.equal(store.getState().isOpen, false);
  });

  test('gone under a window and while the keyboard is up; the end of a page is not left under it', () => {
    assert.match(read('src/index.css'), /html\[data-page-locked\] \[data-chat-button\] \{\s*visibility: hidden;/);
    assert.match(read('src/components/chat/ChatButton.tsx'), /chat\.visible\) \|\| keyboardUp\) return null/);
    assert.match(read('src/components/common/GlobalOverlays.tsx'), /<ChatButton \/>[\s\S]{0,200}<StreakBadge /);
    assert.match(show('settings'), /data-chat-button-room/);
    assert.match(read('src/components/layout/MainLayout.tsx'), /\{children\}\s*<ChatButtonRoom view=\{app\.view\} \/>\s*<\/main>/);
  });
});
