/**
 * "المساعدة": the questions, the videos, the search over them and the guide, its address and its buttons.
 *   node --import tsx --experimental-test-module-mocks --test tests/help-page.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_TOPICS } from '../src/content/guide/index.ts';
import { HELP_QUESTIONS } from '../src/content/help/questions.ts';
import { HELP_VIDEOS, readyVideos } from '../src/content/help/videos.ts';
import { helpWords, searchHelp } from '../src/lib/helpSearch.ts';
import { HELP_PARTS, helpStore } from '../src/lib/helpStore.ts';
import { hasInnerPlace, readPlace } from '../src/lib/appPlaces.ts';
import { routeTitle } from '../src/lib/routeTree.ts';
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
  test('the three videos are ready, and one without an id is not shown', () => {
    assert.deepEqual(readyVideos().map((v) => v.youtubeId), ['CRMR7r1K5aU', '8Pa83GvTh-A', '2_-N4dFn7Hk']);
    assert.deepEqual(readyVideos([{ id: 'x', title: 'x', length: '', youtubeId: '' }, { id: 'y', title: 'y', length: '', youtubeId: 'https://youtu.be/CRMR7r1K5aU' }]), []);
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
    assert.match(read('src/contexts/AppContext.tsx'), /case 'help':\s+setIsMushafFullscreen\(false\);\s+helpStore\.open\(place\.part\);\s+keepPageAddress\(\);/);
  });
  test('opened on a part, moved, closed', () => {
    helpStore.open('videos');
    assert.deepEqual(helpStore.getState(), { isOpen: true, part: 'videos' });
    helpStore.show('guide'); helpStore.close();
    assert.equal(helpStore.getState().isOpen, false);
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
