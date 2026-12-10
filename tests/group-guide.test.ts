/**
 * "دليل التحدي الجماعي" (src/content/groupGuide.ts): sections, numbers from the server rules,
 * no audio challenge, and the guide button on the three group screens.
 *   node --import tsx --experimental-test-module-mocks --test tests/group-guide.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP_GUIDE_SECTIONS, GROUP_GUIDE_TITLE } from '../src/content/groupGuide.ts';
import {
  ROOM_BONUS_MIN_PLAYERS,
  ROOM_CUP_MIN_PLAYERS,
  ROOM_MIN_ACCURACY_FOR_CUP,
  ROOM_MIN_QUESTIONS_FOR_REWARDS,
  ROOM_RANK_BONUS,
} from '../api/_lib/roomRanking.ts';
import { AWAY_NO_SCORE_MS } from '../api/_lib/roomRules.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const allText = () => [GROUP_GUIDE_TITLE, ...GROUP_GUIDE_SECTIONS.flatMap((s) => [s.title, ...s.items])].join('\n');
const section = (id: string) => {
  const s = GROUP_GUIDE_SECTIONS.find((x) => x.id === id);
  assert.ok(s, `section ${id}`);
  return s!.items.join('\n');
};

describe('group guide content', () => {
  test('every agreed section, in order, each with text', () => {
    assert.deepEqual(GROUP_GUIDE_SECTIONS.map((s) => s.id), [
      'idea', 'create', 'join', 'play', 'points', 'tie', 'cup',
      'connection', 'host-left', 'time-up', 'kicked', 'play-again', 'faq',
    ]);
    for (const s of GROUP_GUIDE_SECTIONS) {
      assert.ok(s.title.trim() && s.icon.trim(), s.id);
      assert.ok(s.items.length > 0 && s.items.every((i) => i.trim().length > 5), s.id);
    }
  });

  test('the reward numbers are the server constants', () => {
    const cup = section('cup');
    assert.ok(cup.includes(`${ROOM_MIN_QUESTIONS_FOR_REWARDS} أسئلة أو أكثر`));
    assert.ok(cup.includes(`${Math.round(ROOM_MIN_ACCURACY_FOR_CUP * 100)}%`));
    assert.ok(cup.includes(`عن ${ROOM_CUP_MIN_PLAYERS}`));
    assert.ok(cup.includes(`${ROOM_BONUS_MIN_PLAYERS} لاعبين أو أكثر`));
    for (const b of ROOM_RANK_BONUS) assert.ok(cup.includes(`+${b}`), `bonus ${b}`);
    assert.ok(section('create').includes(`أقل من ${ROOM_MIN_QUESTIONS_FOR_REWARDS}`));
    assert.ok(section('play').includes(`${AWAY_NO_SCORE_MS / 1000} ثوانٍ`));
  });

  test('the source imports the constants instead of writing them', () => {
    const src = read('src/content/groupGuide.ts');
    assert.match(src, /from '\.\.\/\.\.\/api\/_lib\/roomRanking'/);
    for (const name of ['ROOM_MIN_QUESTIONS_FOR_REWARDS', 'ROOM_MIN_ACCURACY_FOR_CUP', 'ROOM_RANK_BONUS', 'ROOM_BONUS_MIN_PLAYERS']) {
      assert.match(src, new RegExp(`\\b${name}\\b`));
    }
    const texts = src.slice(src.indexOf('GROUP_GUIDE_SECTIONS'));
    for (const literal of ['80%', '+30', '+20 ', 'أقل من 10', '10 أسئلة', '6 لاعبين']) {
      assert.ok(!texts.includes(literal), `hand-written "${literal}"`);
    }
  });

  test('no audio challenge, no join link, no late join, no "contains" line', () => {
    const text = allText();
    for (const word of ['الصوتي', 'التلاوة', 'صوت', 'تلاوة', 'رابط', 'بعد البدء', 'يحتوي الجواب']) {
      assert.ok(!text.includes(word), `mentions "${word}"`);
    }
  });

  test('speed bonus: the first correct answer only (as the server)', () => {
    assert.match(section('points'), /\+1 لأول لاعب يجيب إجابة صحيحة/);
    assert.doesNotMatch(allText(), /أول 4/);
  });
});

describe('group screens', () => {
  test('the guide button is on the create, waiting and results screens', () => {
    for (const page of ['src/pages/GroupCreatePage.tsx', 'src/pages/GroupWaitingPage.tsx', 'src/pages/GroupGameResultsPage.tsx']) {
      assert.match(read(page), /<GroupGuideButton\b/, page);
    }
    const modal = read('src/components/GroupGuideModal.tsx');
    assert.match(modal, /GROUP_GUIDE_SECTIONS/);
    assert.match(modal, /dir="rtl"/);
    assert.match(modal, /aria-expanded/);
  });

  test('screen texts match the server', () => {
    for (const page of ['src/pages/ChallengeGamePage.tsx', 'src/pages/SpeedChallengePage.tsx']) {
      assert.ok(!read(page).includes('أول 4 إجابات'), page);
    }
    const create = read('src/pages/GroupCreatePage.tsx');
    assert.ok(!create.includes('ينتظر الجميع نهاية وقت السؤال'));
    assert.ok(create.includes('عندما يجيب كل الحاضرين'));
  });
});
