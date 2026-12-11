/**
 * "دليل التحدي الجماعي" (src/content/guide/group.ts, the group topic of "دليل متين"): sections,
 * numbers from the server rules, no audio challenge, and the guide button on the group screens.
 * The shared window (src/components/guide/GuideModal.tsx) is checked in tests/app-guide.test.ts.
 *   node --import tsx --experimental-test-module-mocks --test tests/group-guide.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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
    const icons = ['users', 'settings', 'invite', 'play', 'points', 'tie', 'cup', 'connection', 'host', 'timer', 'kicked', 'again', 'faq'];
    for (const s of GROUP_GUIDE_SECTIONS) {
      assert.ok(s.title.trim() && icons.includes(s.icon), s.id);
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
    const src = read('src/content/guide/group.ts');
    assert.match(src, /from '\.\.\/\.\.\/\.\.\/api\/_lib\/roomRanking'/);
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

  test('no emoji anywhere in the guide (text, component, button)', () => {
    const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}]/u;
    assert.doesNotMatch(allText(), emoji);
    for (const s of GROUP_GUIDE_SECTIONS) assert.doesNotMatch(s.icon, emoji, s.id);
    assert.doesNotMatch(read('src/components/GroupGuideModal.tsx'), emoji);
    assert.doesNotMatch(read('src/components/guide/GuideModal.tsx'), emoji);
  });

  test('speed bonus: the first correct answer only (as the server)', () => {
    assert.match(section('points'), /\+1 لأول لاعب يجيب إجابة صحيحة/);
    assert.doesNotMatch(allText(), /أول 4/);
  });
});

describe('group screens', () => {
  test('the guide button is on the rooms list, create, waiting and results screens', () => {
    const list = read('src/pages/GroupJoinPage.tsx');
    // rooms list: in the header row, between the title and "تحديث", before the rooms list
    const btn = list.indexOf('<GroupGuideHeaderButton');
    const header = list.slice(list.indexOf('{/* Header with Back and Refresh */}'), list.indexOf('{isRefreshing ?'));
    assert.ok(header.includes('<GroupGuideHeaderButton />'), 'in the header row');
    assert.ok(btn > list.indexOf('>التحدي الجماعي</h2>'), 'after the title');
    assert.ok(btn < list.indexOf('fetchAvailableRooms(true)'), 'next to "تحديث"');
    assert.ok(!list.includes('<GroupGuideButton') && !list.includes('GroupGuideBanner'), 'only the header button on the list page');
    const guideSrc = read('src/components/GroupGuideModal.tsx');
    const btnSrc = guideSrc.slice(guideSrc.indexOf('export const GroupGuideHeaderButton'), guideSrc.indexOf('export default'));
    // same size and corners as the header buttons, solid brand emerald, white text, no motion
    assert.match(btnSrc, /p-2 sm:p-2\.5 rounded-xl/);
    assert.match(btnSrc, /bg-brand-emerald text-white/);
    assert.match(btnSrc, /hover:bg-emerald-800/);
    assert.match(btnSrc, /active:bg-emerald-950/);
    assert.doesNotMatch(btnSrc, /bg-gradient|animate-|whileHover|scale-/);
    assert.match(btnSrc, /<BookOpen/);
    assert.match(btnSrc, /<span>دليل<\/span>/);
    assert.match(btnSrc, /aria-label=\{GROUP_GUIDE_TITLE\}/);
    assert.match(btnSrc, /<GroupGuideModal /);
    for (const page of ['src/pages/GroupCreatePage.tsx', 'src/pages/GroupWaitingPage.tsx', 'src/pages/GroupGameResultsPage.tsx']) {
      assert.match(read(page), /<GroupGuideButton\b/, page);
    }
    // the group window is the shared guide window on the group topic
    assert.match(guideSrc, /<GuideModal isOpen=\{isOpen\} onClose=\{onClose\} topicId="group" \/>/);
    assert.match(guideSrc, /<GuideButton topicId="group"/);
    const modal = read('src/components/guide/GuideModal.tsx');
    assert.match(modal, /dir="rtl"/);
    assert.match(modal, /aria-expanded/);
  });

  test('a centered dialog above every layer, with an icon per section', () => {
    const modal = read('src/components/guide/GuideModal.tsx');
    assert.match(modal, /fixed inset-0 z-\[100050\] flex items-center justify-center/);
    assert.doesNotMatch(modal, /items-end|rounded-t-3xl|bg-gradient/);
    assert.match(modal, /max-h-\[85vh\]/);
    assert.match(modal, /overflow-y-auto/);
    assert.match(modal, /aria-modal="true"/);
    assert.match(modal, /e\.key === 'Escape'/);
    assert.match(modal, /style\.overflow = 'hidden'/);
    assert.match(modal, /from 'lucide-react'/);
    // higher than every other z-index in the app (header, floating buttons, banners)
    const files = (readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[])
      .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith('GuideModal.tsx'));
    const zs = files.flatMap((f) => [...read(`src/${f}`).matchAll(/z-\[(\d+)\]|zIndex: ?(\d+)/g)].map((m) => Number(m[1] || m[2])));
    assert.ok(zs.length > 0);
    assert.ok(zs.every((z) => z < 100050), String(Math.max(...zs)));
    for (const icon of ['users', 'settings', 'invite', 'play', 'points', 'tie', 'cup', 'connection', 'host', 'timer', 'kicked', 'again', 'faq']) {
      assert.match(modal, new RegExp(`\\b${icon}: [A-Z]`), icon);
    }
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
