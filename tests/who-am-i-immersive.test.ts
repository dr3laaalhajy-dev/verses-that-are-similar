/**
 * "من أنا؟" full screen (like the room challenge): no app bars while it is played, withdraw from
 * the settings menu, and the bottom bar's "أجاب" badges follow the current round's answers.
 * Shared pieces: src/components/room/RoomGameChrome.tsx (also used by ChallengeGamePage).
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/who-am-i-immersive.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isImmersiveRoomView } from '../src/lib/immersiveView.ts';
import { whoAnswered } from '../src/lib/whoAmI.ts';
import { RoomSettingsMenu, RoomPlayerAvatar } from '../src/components/room/RoomGameChrome.tsx';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const GAME = read('../src/components/WhoAmIGame.tsx');
const LAYOUT = read('../src/components/layout/MainLayout.tsx');
const CHALLENGE = read('../src/pages/ChallengeGamePage.tsx');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('no app bars while "من أنا؟" is played', () => {
  const who = (status: string) => ({ id: 'r', gameMode: 'WHO_AM_I', status });

  test('full screen: the room challenge (as before) and "من أنا؟" while playing', () => {
    assert.equal(isImmersiveRoomView('challenge', { id: 'r' }), true);
    assert.equal(isImmersiveRoomView('group_game', who('PLAYING')), true);
    assert.equal(isImmersiveRoomView('group_game', who('playing')), true);
  });

  test('app bars stay: results, other group_game rooms, other views, no room', () => {
    assert.equal(isImmersiveRoomView('group_game', who('completed')), false);
    assert.equal(isImmersiveRoomView('group_game', who('FINISHED')), false);
    assert.equal(isImmersiveRoomView('group_game', { id: 'r', gameMode: 'SKILLS', status: 'PLAYING' }), false);
    assert.equal(isImmersiveRoomView('group_waiting', who('PLAYING')), false);
    assert.equal(isImmersiveRoomView('challenge', null), false);
    assert.equal(isImmersiveRoomView('home', who('PLAYING')), false);
  });

  test('MainLayout hides its bottom navigation (and top bar) by that rule', () => {
    assert.match(LAYOUT, /\{app\.view !== 'mushaf' && !isImmersive && \(\s*<nav className="fixed bottom-0/);
    assert.match(LAYOUT, /\{\(!app\.isMushafFullscreen && app\.view !== 'mushaf' && !isImmersive\) && \(\s*<header/);
  });
});

describe('withdraw from the settings menu', () => {
  test('the menu offers "الانسحاب من التحدي"; cancel room only for the host', () => {
    const host = text(renderToStaticMarkup(React.createElement(RoomSettingsMenu, { isHost: true, onResign: () => {}, onCancelRoom: () => {}, defaultOpen: true })));
    assert.match(host, /الانسحاب من التحدي/);
    assert.match(host, /إلغاء الغرفة وإنهاؤها/);
    const player = text(renderToStaticMarkup(React.createElement(RoomSettingsMenu, { isHost: false, onResign: () => {}, onCancelRoom: () => {}, defaultOpen: true })));
    assert.match(player, /الانسحاب من التحدي/);
    assert.doesNotMatch(player, /إلغاء الغرفة/);
    const closed = renderToStaticMarkup(React.createElement(RoomSettingsMenu, { isHost: true, onResign: () => {} }));
    assert.match(closed, /aria-label="خيارات وإعدادات الغرفة"/);
    assert.doesNotMatch(text(closed), /الانسحاب/);
  });

  test('"من أنا؟" wires it to the same resign modal as the room challenge', () => {
    assert.match(GAME, /<RoomSettingsMenu isHost=\{isRoomHost\} onResign=\{\(\) => onWithdraw\?\.\(\)\} onCancelRoom=\{onCancelRoom\} \/>/);
    assert.match(read('../src/pages/GroupGameResultsPage.tsx'), /onWithdraw=\{onWithdraw\}/);
    assert.match(read('../src/routes/AppRouter.tsx'), /onWithdraw=\{\(\) => app\.setIsResignModalOpen\(true\)\}/);
    assert.match(CHALLENGE, /<RoomSettingsMenu\s+isHost=\{isHost\}\s+onResign=\{\(\) => app\.setIsResignModalOpen\(true\)\}/);
    // the menu is in the top bar of every non-finished screen (waiting for round 1 included)
    assert.match(GAME, /const topBar = \(/);
    assert.equal((GAME.match(/<WhoAmIScreen\s+topBar=\{topBar\}/g) || []).length, 2);
  });
});

describe('"أجاب" badges follow the current answers', () => {
  const subs = [{ round_id: 'r2', user_id: 'sara' }];
  const answers = [
    { round_id: 'r1', user_id: 'ali' }, // previous round: not counted
    { round_id: 'r2', user_id: 'omar' },
    { round_id: 'r2', user_id: 'sara' }, // both tables: counted once
  ];

  test('only this round, answers and submissions, each player once', () => {
    assert.deepEqual([...whoAnswered(subs, answers, 'r2')].sort(), ['omar', 'sara']);
    assert.deepEqual([...whoAnswered(subs, answers, 'r1')], ['ali']);
    assert.equal(whoAnswered(subs, answers, undefined).size, 0);
    // a new answer arriving: the set (and the badge) changes with the data
    assert.equal(whoAnswered(subs, [...answers, { round_id: 'r2', user_id: 'ali' }], 'r2').has('ali'), true);
  });

  test('the game builds the bottom bar and the counter from it', () => {
    assert.match(GAME, /const answeredIds = whoAnswered\(subs, answers, roundId\);/);
    assert.match(GAME, /const hasAns = answeredIds\.has\(pIdStr\);/);
    assert.match(GAME, /resultHidden=\{!revealed\}/);
    assert.match(GAME, /isAnsCorrect=\{Boolean\(revealed && ans\?\.is_correct\)\}/);
  });

  test('before the reveal: a neutral "أجاب" ✓ (never ✓/✕ of the result); after it: ✓ or ✕', () => {
    const answered = renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'سارة', isMe: false, isWithdrawn: false, hasAns: true, isAnsCorrect: false, isAway: false, resultHidden: true }));
    assert.match(answered, /data-answered="true"/);
    assert.match(answered, /bg-sky-600/);
    assert.match(answered, /\(أجاب\)/);
    assert.doesNotMatch(answered, /bg-rose-600/);
    const waiting = renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'علي', isMe: true, isWithdrawn: false, hasAns: false, isAnsCorrect: false, isAway: false, resultHidden: true }));
    assert.match(waiting, /data-answered="false"/);
    assert.match(waiting, /lucide-clock/);
    assert.match(waiting, /ring-2 ring-emerald-400/); // me
    const wrong = renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'عمر', isMe: false, isWithdrawn: false, hasAns: true, isAnsCorrect: false, isAway: false, resultHidden: false }));
    assert.match(wrong, /bg-rose-600/);
    assert.match(text(wrong), /✕/);
  });
});

describe('the room challenge keeps its look (shared pieces, same output)', () => {
  test('avatar without resultHidden = the old colors and badges', () => {
    const correct = renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'أحمد', isMe: false, isWithdrawn: false, hasAns: true, isAnsCorrect: true, isAway: false }));
    assert.match(correct, /bg-emerald-600 text-white shadow-xs/);
    assert.match(correct, /bg-emerald-400 text-slate-900/);
    assert.match(correct, /title="أحمد"/);
    const away = text(renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'خالد', isMe: false, isWithdrawn: false, hasAns: false, isAnsCorrect: false, isAway: true })));
    assert.match(away, /غائب/);
    const out = renderToStaticMarkup(React.createElement(RoomPlayerAvatar, { name: 'منسحب', isMe: false, isWithdrawn: true, hasAns: false, isAnsCorrect: false, isAway: false }));
    assert.match(out, /bg-slate-800 text-slate-500 opacity-60/);
  });

  // Plus avatarId (preset profile picture) and resultHidden during SYNC QUESTION phase (revealed in RoundRevealCard).
  test('ChallengeGamePage keeps its avatar values and hides results only before reveal', () => {
    assert.match(CHALLENGE, /<RoomPlayerAvatar\s+key=\{pId\}\s+name=\{p\.name \|\| p\.username\}\s+avatarId=\{p\.avatarId\}\s+isMe=\{isMe\}\s+isWithdrawn=\{isWithdrawn\}\s+hasAns=\{hasAns\}\s+isAnsCorrect=\{isAnsCorrect\}\s+isAway=\{isAway\}\s+resultHidden=\{usesRevealMode && !isSyncRevealPhase\}\s+\/>/);
    assert.match(CHALLENGE, /<RoomBottomBar\s+roomId=\{room\.id\}\s+playerId=\{playerUsername \|\| playerName \|\| undefined\}/);
    assert.doesNotMatch(CHALLENGE, /isSettingsMenuOpen/);
  });
});
