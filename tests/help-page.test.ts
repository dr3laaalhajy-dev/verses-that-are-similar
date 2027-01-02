/**
 * "المساعدة": the questions, the videos, the search over them and the guide, its address and its buttons.
 *   node --import tsx --experimental-test-module-mocks --test tests/help-page.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { GUIDE_TOPICS } from '../src/content/guide/index.ts';
import { HELP_QUESTIONS } from '../src/content/help/questions.ts';
import { clock, HELP_VIDEOS, nextSpeed, videoFile, videoPicture } from '../src/content/help/videos.ts';
import { helpWords, searchHelp } from '../src/lib/helpSearch.ts';
import { HELP_PARTS, helpPath, helpStore } from '../src/lib/helpStore.ts';
import { hasInnerPlace, readPlace } from '../src/lib/appPlaces.ts';
import { routeProblem, routeTitle } from '../src/lib/routeTree.ts';
import { STREAK_RESTORE_COST } from '../api/_lib/streakDay.ts';
import { ROOM_MIN_QUESTIONS_FOR_REWARDS } from '../api/_lib/roomRanking.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const all = { questions: HELP_QUESTIONS, videos: HELP_VIDEOS, topics: GUIDE_TOPICS };
const first = (asked: string) => searchHelp(asked, all)?.answers[0]?.id;

describe('the content', () => {
  test('every question has its own name, a question mark and a short answer', () => {
    assert.equal(new Set(HELP_QUESTIONS.map((q) => q.id)).size, HELP_QUESTIONS.length);
    for (const q of HELP_QUESTIONS) {
      assert.ok(q.question.endsWith('؟'), q.id);
      assert.ok(q.answer.length > 20 && q.answer.length < 260, q.id);
      assert.doesNotMatch(q.question + q.answer, /\p{Extended_Pictographic}|undefined|NaN/u);
    }
  });
  test('the numbers are those of the rules', () => {
    const answer = (id: string) => HELP_QUESTIONS.find((q) => q.id === id)!.answer;
    assert.ok(answer('streak-back').includes(`${STREAK_RESTORE_COST} نقطة`));
    assert.ok(answer('no-cup').includes(`${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة`));
  });
  test('who was closed out of the chat for the age still finds why', () => {
    assert.equal(HELP_QUESTIONS.find((q) => q.id === 'chat-closed')!.needs, 'chat-switch');
  });
  test('every video has its file and its picture, small enough for a phone', () => {
    for (const v of HELP_VIDEOS) {
      const size = (path: string) => statSync(new URL(`../public${path}`, import.meta.url)).size;
      assert.ok(size(videoFile(v)) > 500_000 && size(videoFile(v)) < 9_000_000, v.id);
      assert.ok(size(videoPicture(v)) > 3_000 && size(videoPicture(v)) < 60_000, v.id);
      const file = readFileSync(new URL(`../public${videoFile(v)}`, import.meta.url));
      // Starts before all of it arrives: the index is before the pictures. And the length shown is its own.
      assert.ok(file.indexOf('moov') < file.indexOf('mdat'), v.id);
      const mvhd = file.indexOf('mvhd') + 4;
      assert.ok(Math.abs(file.readUInt32BE(mvhd + 16) / file.readUInt32BE(mvhd + 12) - v.seconds) < 1, v.id);
    }
  });
  test('the time and the speed of the player', () => {
    assert.deepEqual([0, 9.9, 65, 121, NaN, -3].map(clock), ['0:00', '0:09', '1:05', '2:01', '0:00', '0:00']);
    assert.deepEqual([1, 1.25, 1.5, 2, 0.75].map(nextSpeed), [1.25, 1.5, 2, 0.75, 1]);
  });
  test('no other site is asked for a video', () => {
    for (const path of ['src/components/help/HelpWindow.tsx', 'src/components/help/HelpPlayer.tsx', 'src/content/help/videos.ts']) assert.doesNotMatch(read(path), /youtube|iframe|https?:/i);
  });
});

describe('the search', () => {
  test('nothing asked, and nothing found', () => {
    assert.equal(searchHelp('  ؟ ', all), null);
    assert.deepEqual(searchHelp('زرافة', all), { videos: [], answers: [] });
  });
  test('the words of a player, with or without the article and the endings', () => {
    assert.ok(searchHelp('حذف رسالة', all)!.answers.some((a) => a.id === 'delete-message'));
    assert.equal(first('رسالتي لم ترسل'), 'message-not-sent');
    assert.equal(first('كلمه المرور'), 'password');
    assert.equal(first('كيف اضيف صديق'), 'add-friend');
    assert.deepEqual(helpWords('كيف'), ['كيف']);
  });
  test('the videos and the guide are searched too, and the guide says its topic', () => {
    assert.deepEqual(searchHelp('تحدي جماعي', all)!.videos.map((v) => v.id), ['group-challenge']);
    assert.ok(searchHelp('وسام', all)!.answers.some((a) => a.from === 'التحدي اليومي والسلسلة'));
  });
});

describe('the way to it', () => {
  test('/help and its parts', () => {
    assert.deepEqual(readPlace('/help'), { kind: 'help', part: 'questions' });
    assert.deepEqual(readPlace('/help/nothing'), { kind: 'help', part: 'questions' });
    for (const part of HELP_PARTS) {
      assert.deepEqual(readPlace(`/help/${part}`), { kind: 'help', part });
      assert.ok(routeTitle(`/help/${part}`)?.startsWith('المساعدة، '));
    }
    assert.ok(hasInnerPlace('/help'));
    assert.match(read('src/contexts/AppContext.tsx'), /case 'help':\s+setIsMushafFullscreen\(false\);\s+helpStore\.open\(place\.part, place\.video\);\s+keepPageAddress\(\);/);
  });
  test('each video has an address, in the list of places too, and the window shows its address', () => {
    assert.equal(helpPath({ part: 'questions', video: null }), '/help');
    assert.equal(helpPath({ part: 'guide', video: null }), '/help/guide');
    for (const v of HELP_VIDEOS) {
      const path = helpPath({ part: 'questions', video: v.id });
      assert.deepEqual(readPlace(path), { kind: 'help', part: 'videos', video: v.id });
      assert.equal(routeTitle(path), `المساعدة، فيديوهات الشرح، ${v.title}`);
      assert.equal(routeProblem(path), null);
    }
    assert.ok(routeProblem('/help/videos/nothing'));
    assert.match(read('src/components/help/HelpWindow.tsx'), /useWindowAddress\(helpPath\(/);
  });
  test('opened on a part, moved, closed', () => {
    helpStore.open('videos');
    assert.deepEqual(helpStore.getState(), { isOpen: true, part: 'videos', video: null });
    helpStore.play('new-group');
    assert.equal(helpStore.getState().video, 'new-group');
    helpStore.show('guide'); helpStore.close();
    assert.deepEqual(helpStore.getState(), { isOpen: false, part: 'guide', video: null });
    helpStore.open();
    assert.equal(helpStore.getState().part, 'questions');
    helpStore.close();
  });
  test('the button is in the place of "عن التطبيق", which moved inside, and the support window opens over it', () => {
    const bar = read('src/components/layout/MainLayout.tsx');
    assert.ok(bar.includes('aria-label="المساعدة"') && !bar.includes('عن التطبيق'));
    const help = read('src/components/help/HelpWindow.tsx');
    assert.match(help, /<Row title="عن التطبيق" onClick=\{\(\) => app\.setShowAboutModal\(true\)\} \/>/);
    const overlays = read('src/components/common/GlobalOverlays.tsx');
    assert.ok(overlays.indexOf('<HelpWindow />') > 0 && overlays.indexOf('<HelpWindow />') < overlays.indexOf('<SupportWindow />'));
  });
});
