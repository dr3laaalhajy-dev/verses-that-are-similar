/**
 * Shared results card (src/components/GroupResultsBoard.tsx): Settings-aligned "النتائج النهائية"
 * card, shared by group challenges and "من أنا؟" ("من أنا؟" shows winner medal only).
 * Run with:
 *   node --import tsx --experimental-test-module-mocks --test tests/group-results-board.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import GroupResultsBoard from '../src/components/GroupResultsBoard.tsx';
import { scoreWhoAmI } from '../src/lib/whoAmI.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const racePlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `لاعب${i + 1}`,
    score: 100 - i * 10,
    correctCount: 9 - i,
    accuracy: 95 - i * 10,
    bonusPoints: i === 0 ? 4 : 0,
    speedBonusCount: i === 0 ? 2 : 0,
    completionBonus: 0,
    accuracyBonus: 0,
    isAbandoned: false,
    // saved by the server (api/1v1.ts): cup to the top score, 30/20/10 with 6+ finishers
    earnedTrophies: i === 0 ? 1 : 0,
    rankBonus: n >= 6 ? ([30, 20, 10][i] || 0) : 0,
  }));

const render = (props: any) =>
  text(renderToStaticMarkup(React.createElement(GroupResultsBoard, props, React.createElement('button', null, 'زر-التحكم'))));

describe('group challenges: the card is unchanged', () => {
  test('6+ players: cup, rank bonus 30/20/10 (saved by the server), accuracy, base points, speed badge', () => {
    const t = render({ mode: 'race', players: racePlayers(6), questionCount: 10, isEligibleForBonus: true, isMe: (p: any) => p.id === 2 });
    assert.match(t, /النتائج النهائية/);
    assert.match(t, /\+1 كأس الفوز/);
    assert.match(t, /🥇 \+30 نقطة بونص المركز الأول/);
    assert.match(t, /🥈 \+20 نقطة بونص المركز الثاني/);
    assert.match(t, /🥉 \+10 نقطة بونص المركز الثالث/);
    assert.doesNotMatch(t, /\+50|\+15 نقطة/);
    assert.match(t, /130 نقطة/); // 100 + 30
    assert.match(t, /110 نقطة/); // 90 + 20
    assert.match(t, /الأساسية: 100/);
    assert.match(t, /9\/10 صحيحة/);
    assert.match(t, /دقة 95%/);
    assert.match(t, /\+2 بونص سرعة/);
    assert.match(t, /🎁 \+4 بونص سور إضافية/);
    assert.match(t, /لاعب2 \(أنت\)/);
    assert.doesNotMatch(t, /التحديات التي تضم أكثر من 5 لاعبين/);
    assert.match(t, /زر-التحكم/); // play again / home buttons still rendered under the ranking
    // Bare typographic rank numbers (no surrounding boxes): 1 gold, 2 silver, 3 bronze, 4+ uniform smaller neutral
    const rawHtml = renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'race', players: racePlayers(6), questionCount: 10, isEligibleForBonus: true, isMe: () => false } as any));
    assert.match(rawHtml, /data-rank="1"[^>]*text-3xl[^>]*text-amber-500[^>]*>1</);
    assert.match(rawHtml, /data-rank="2"[^>]*text-xl[^>]*text-slate-400[^>]*>2</);
    assert.match(rawHtml, /data-rank="3"[^>]*text-base[^>]*text-amber-700[^>]*>3</);
    assert.match(rawHtml, /data-rank="4"[^>]*text-xs[^>]*>4</);
    assert.match(rawHtml, /data-rank="5"[^>]*text-xs[^>]*>5</);
    assert.match(rawHtml, /data-rank="6"[^>]*text-xs[^>]*>6</);
    assert.doesNotMatch(rawHtml, /data-rank="1"[^>]*bg-gradient-to-br/);
    assert.doesNotMatch(rawHtml, /data-rank="2"[^>]*rounded-xl/);

    // Rematch UI: no rocket/fire emojis, callout box has "انضم الآن" + "انضم للتحدي الجديد" + capped player names
    const resultsPage = read('../src/pages/GroupGameResultsPage.tsx');
    assert.doesNotMatch(resultsPage, /🚀|🔄|🔥/);
    assert.match(resultsPage, /انضم الآن/);
    assert.match(resultsPage, /انضم للتحدي الجديد/);
    assert.match(resultsPage, /مستعد للعب مرة أخرى/);
    assert.match(resultsPage, /وآخرون مستعدون للعب مرة أخرى/);

    // Waiting room invites limited to host
    const waitingPage = read('../src/pages/GroupWaitingPage.tsx');
    assert.match(waitingPage, /\{isCreator && \(\s*<button\s+type="button"\s+data-waiting-action="invite"/);
  });

  test('5 players or fewer: cup only, no bonus, the anti-farming notice', () => {
    const t = render({ mode: 'race', players: racePlayers(3), questionCount: 10, isEligibleForBonus: false, isMe: () => false });
    assert.match(t, /\+1 كأس الفوز/);
    assert.doesNotMatch(t, /بونص المركز/);
    assert.match(t, /100 نقطة/);
    assert.match(t, /التحديات التي تضم أكثر من 5 لاعبين/);
  });

  test('two tied at the top: both show the cup; a tie below shows none', () => {
    const players = racePlayers(4).map((p, i) => ({ ...p, score: [50, 50, 20, 20][i], earnedTrophies: i < 2 ? 1 : 0 }));
    const html = renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'race', players, questionCount: 10, isMe: () => false } as any));
    assert.equal((text(html).match(/\+1 كأس الفوز/g) || []).length, 2);
    assert.equal((html.match(/title="الفائز بالمركز الأول"/g) || []).length, 2);
  });

  test('no cup on the card unless the server gave it', () => {
    const players = racePlayers(2).map((p) => ({ ...p, earnedTrophies: 0, rankBonus: 0 }));
    const t = render({ mode: 'race', players, questionCount: 10, isEligibleForBonus: false, isMe: () => false });
    assert.doesNotMatch(t, /\+1 كأس الفوز/);
  });

  test('a player who withdrew is excluded with no reward', () => {
    const players = racePlayers(2);
    players[1] = { ...players[1], isAbandoned: true };
    const t = render({ mode: 'race', players, questionCount: 10, isEligibleForBonus: false, isMe: () => false });
    assert.match(t, /مستبعد \(انسحب من التحدي\)/);
    assert.match(t, /حرمان تام من الجوائز/);
  });

  test('the results page passes the same data as before (sortedPlayers, bonus rule, profile)', () => {
    const page = read('../src/pages/GroupGameResultsPage.tsx');
    assert.match(page, /<GroupResultsBoard\s+mode="race"\s+players=\{sortedPlayers\}\s+questionCount=\{room\?\.questionCount \|\| 0\}\s+isEligibleForBonus=\{isEligibleForBonus\}/);
    assert.match(page, /isMe=\{\(p: any\) => p\.name === playerName \|\| \(p\.username && p\.username === playerUsername\)\}/);
    assert.match(page, /onOpenProfile=\{\(p: any\) => app\.handleOpenPlayerProfile\(p\)\}/);
    assert.match(page, /const isEligibleForBonus = sortedPlayers\.some\(\(p: any\) => p\.isEligibleForBonus === true\);/);
    assert.match(page, /sortRoomResultPlayers\(/);
    assert.match(page, /savedRoomRewards\(sortedPlayers\[myIndex\]\)/);
    assert.doesNotMatch(page, /bonusPoints = 50|finishTime \|\| Infinity\) - \(b\.finishTime/);
    // play again / home stay in the page, under the card
    assert.match(page, /onClick=\{handlePlayAgain\}/);
    assert.match(page, /العودة للرئيسية/);
  });
});

describe('"من أنا؟" results', () => {
  const players = [
    { id: 'a', name: 'علي', score: 5, correctCount: 3, firstHint: 2, secondHint: 1, approved: 1 },
    { id: 'b', name: 'سارة', score: 2, correctCount: 1, firstHint: 1, secondHint: 0, approved: 0 },
  ];
  const t = render({ mode: 'who_am_i', title: '🏆 النتيجة النهائية', players, questionCount: 4, isMe: (p: any) => p.id === 'b' });

  test('ranking with names and points, correct answers, hints, leader approvals', () => {
    assert.match(t, /🏆 النتيجة النهائية/);
    assert.ok(t.indexOf('علي') < t.indexOf('سارة'));
    assert.match(t, /5 نقطة/);
    assert.match(t, /2 نقطة/);
    assert.match(t, /3\/4 صحيحة/);
    assert.match(t, /التلميح الأول: 2/);
    assert.match(t, /التلميح الثاني: 1/);
    assert.match(t, /معتمدة من القائد: 1/);
    assert.match(t, /سارة \(أنت\)/);
  });

  test('the winner gets a medal only: no cup, no bonus, no accuracy, no anti-farming notice', () => {
    const html = renderToStaticMarkup(React.createElement(GroupResultsBoard, { mode: 'who_am_i', players, questionCount: 4, isMe: () => false }));
    assert.equal((html.match(/data-testid="who-am-i-winner"/g) || []).length, 1);
    assert.match(t, /الفائز 🥇/);
    assert.doesNotMatch(t, /كأس/);
    assert.doesNotMatch(t, /بونص/);
    assert.doesNotMatch(t, /دقة/);
    assert.doesNotMatch(t, /الأساسية/);
    assert.doesNotMatch(t, /التحديات التي تضم أكثر من 5 لاعبين/);
  });

  test('scoreWhoAmI gives the counts the card shows (score itself unchanged)', () => {
    const rounds = [{ id: 'r1', status: 'revealed' }, { id: 'r2', status: 'revealed' }, { id: 'r3', status: 'active' }];
    const answers = [
      { round_id: 'r1', user_id: 'a', phase: 1, is_correct: true, points: 2 },
      { round_id: 'r2', user_id: 'a', phase: 2, is_correct: true, overridden: true, points: 1 },
      { round_id: 'r1', user_id: 'b', phase: 1, is_correct: false, points: 0 },
      { round_id: 'r3', user_id: 'b', phase: 1, is_correct: true, points: 2 }, // not revealed
    ];
    const [a, b] = scoreWhoAmI(answers, rounds, [{ id: 'a' }, { id: 'b' }]);
    assert.deepEqual(
      { score: a.score, correct: a.correct, firstHint: a.firstHint, secondHint: a.secondHint, approved: a.approved },
      { score: 3, correct: 2, firstHint: 1, secondHint: 1, approved: 1 }
    );
    assert.deepEqual({ score: b.score, correct: b.correct }, { score: 0, correct: 0 });
  });

  test('the game shows this card when the room is finished', () => {
    const game = read('../src/components/WhoAmIGame.tsx');
    assert.match(game, /<GroupResultsBoard\s+mode="who_am_i"/);
    assert.match(game, /players=\{scores\.map\(\(p\) => \(\{ \.\.\.p, correctCount: p\.correct \}\)\)\}/);
  });
});

describe('"من أنا؟" question screen design', () => {
  const game = read('../src/components/WhoAmIGame.tsx');
  const layout = read('../src/components/layout/MainLayout.tsx');
  const screen = game.slice(game.indexOf('function WhoAmIScreen'), game.indexOf('function Scoreboard'));

  test('green pattern background filling the screen, white card, brand colors', () => {
    assert.match(screen, /from-teal-800 via-emerald-700 to-green-900/);
    assert.match(screen, /bg-\[url\('\/islamic_pattern\.webp'\)\]/);
    assert.match(screen, /fixed inset-0 z-40/);
    assert.match(game, /const CARD =\s*'w-full rounded-3xl border border-white\/80 bg-white/);
    assert.match(game, /brand-gold/);
    assert.match(game, /brand-emerald/);
    assert.doesNotMatch(game, /function WhoAmIFrame/); // no inner green frame any more
  });

  test('its own CSS file is gone', () => {
    assert.doesNotMatch(game, /WhoAmIGame\.css/);
    assert.equal(existsSync(new URL('../src/components/WhoAmIGame.css', import.meta.url)), false);
    assert.doesNotMatch(game, /className="wai/);
  });

  test('mobile: dvh, safe areas, and only the middle scrolls (send button reachable with the keyboard)', () => {
    assert.match(screen, /h-\[100dvh\] max-h-\[100dvh\]/);
    const m = screen.match(/<div data-testid="who-am-i-scroll" className="([^"]+)">/);
    assert.ok(m, 'scroll area present');
    for (const c of ['flex-1', 'min-h-0', 'overflow-y-auto']) assert.ok(m![1].split(/\s+/).includes(c), c);
    assert.match(screen, /min-h-full flex flex-col justify-center/);
    assert.doesNotMatch(screen, /\bh-screen\b|h-\[\d+px\]/);
    assert.match(game, /pt-\[env\(safe-area-inset-top,0px\)\]/);
    assert.match(read('../src/components/room/RoomGameChrome.tsx'), /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);
    assert.match(game, /break-words/);
  });

  test('RTL and dark-mode classes', () => {
    assert.match(screen, /dir="rtl"/);
    assert.match(game, /dark:bg-amber-500\/10/);
    assert.match(game, /dark:bg-emerald-500\/10/);
  });

  test('the full-screen game is not trapped by a transform on its page wrapper', () => {
    const page = read('../src/pages/GroupGameResultsPage.tsx');
    const branch = page.slice(page.indexOf('key="group_who_am_i"'), page.indexOf('<WhoAmIGame'));
    assert.doesNotMatch(branch, /scale/);
  });

  test('the layout uses one rule for full-screen games', () => {
    assert.match(layout, /const isImmersive = isImmersiveRoomView\(app\.view, app\.room\);/);
    assert.equal((layout.match(/!isImmersive/g) || []).length, 2); // top bar + bottom nav
    assert.match(layout, /<main className=\{`w-full \$\{isImmersive\s*\? 'h-\[100dvh\] max-h-\[100dvh\] overflow-hidden p-0 m-0'/);
    assert.doesNotMatch(layout, /app\.room && app\.view === 'challenge'/);
  });
});
