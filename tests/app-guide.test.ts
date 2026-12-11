/**
 * "دليل متين": the topics (src/content/guide/), the shared window
 * (src/components/guide/GuideModal.tsx) and the old import path of the group guide.
 *   node --import tsx --experimental-test-module-mocks --test tests/app-guide.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_GUIDE_TITLE, GUIDE_TOPICS, findGuideTopic } from '../src/content/guide/index.ts';
import { GROUP_GUIDE, GROUP_GUIDE_SECTIONS, GROUP_GUIDE_TITLE } from '../src/content/guide/group.ts';
import * as oldPath from '../src/content/groupGuide.ts';
import { START_GUIDE } from '../src/content/guide/start.ts';
import { ACCOUNT_GUIDE } from '../src/content/guide/account.ts';
import { FRIENDS_GUIDE } from '../src/content/guide/friends.ts';
import { AVATAR_COUNT } from '../api/_lib/avatars.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{FE0F}\u{200D}]/u;

describe('guide topics', () => {
  test('the group topic is listed, with its sections', () => {
    assert.equal(APP_GUIDE_TITLE, 'دليل متين');
    assert.ok(GUIDE_TOPICS.includes(GROUP_GUIDE));
    assert.equal(findGuideTopic('group'), GROUP_GUIDE);
    assert.equal(GROUP_GUIDE.title, GROUP_GUIDE_TITLE);
    assert.equal(GROUP_GUIDE.sections, GROUP_GUIDE_SECTIONS);
    assert.equal(findGuideTopic('nope'), null);
    assert.equal(findGuideTopic(undefined), null);
  });

  test('unique ids, text everywhere, no emoji', () => {
    const ids = GUIDE_TOPICS.map((t) => t.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const t of GUIDE_TOPICS) {
      assert.ok(t.title.trim() && t.subtitle.trim() && t.sections.length > 0, t.id);
      const sIds = t.sections.map((s) => s.id);
      assert.equal(new Set(sIds).size, sIds.length, t.id);
      const text = [t.title, t.subtitle, ...t.sections.flatMap((s) => [s.title, ...s.items])].join('\n');
      assert.doesNotMatch(text, emoji, t.id);
    }
  });

  test('every icon used has a lucide icon in the window', () => {
    const modal = read('src/components/guide/GuideModal.tsx');
    const used = new Set(GUIDE_TOPICS.flatMap((t) => [t.icon, ...t.sections.map((s) => s.icon)]));
    for (const icon of used) assert.match(modal, new RegExp(`\\b${icon}: [A-Z]`), icon);
    assert.match(modal, /from 'lucide-react'/);
    assert.doesNotMatch(modal, emoji);
  });

  test('the old import path still gives the group guide', () => {
    assert.equal(oldPath.GROUP_GUIDE_SECTIONS, GROUP_GUIDE_SECTIONS);
    assert.equal(oldPath.GROUP_GUIDE_TITLE, GROUP_GUIDE_TITLE);
  });
});

const topicText = (t: { sections: { items: string[] }[] }) => t.sections.flatMap((s) => s.items).join('\n');

describe('phase 2 topics: start, friends, account', () => {
  test('listed in reading order', () => {
    assert.deepEqual(GUIDE_TOPICS.map((t) => t.id), ['start', 'group', 'friends', 'account']);
    assert.deepEqual(START_GUIDE.sections.map((s) => s.id), ['register', 'navigation', 'device']);
    assert.deepEqual(FRIENDS_GUIDE.sections.map((s) => s.id), ['add', 'requests', 'list', 'invite']);
    assert.deepEqual(ACCOUNT_GUIDE.sections.map((s) => s.id), ['name', 'password', 'avatar', 'frames', 'notifications', 'privacy', 'delete']);
  });

  test('password length is the server rule', () => {
    const m = read('api/_lib/playerSecurity.ts').match(/export const MIN_NEW_PASSWORD_LENGTH = (\d+);/);
    assert.ok(m);
    for (const t of [START_GUIDE, ACCOUNT_GUIDE]) {
      assert.ok(topicText(t).includes(`${m![1]} أحرف على الأقل`), t.id);
    }
    // registration and the password change both use it
    const reg = read('api/player-register.ts');
    assert.match(reg, /userPass\.length < MIN_NEW_PASSWORD_LENGTH/);
    assert.match(reg, /newPass\.length < MIN_NEW_PASSWORD_LENGTH/);
  });

  test('one device per account is the server rule', () => {
    assert.match(read('api/_lib/playerSession.ts'), /export const MAX_ACTIVE_PLAYER_SESSIONS = 1;/);
    assert.match(topicText(START_GUIDE), /من جهاز آخر، يُسجَّل خروجك من الجهاز الأول/);
  });

  test('username change every 30 days, as the server', () => {
    const reg = read('api/player-register.ts');
    assert.match(reg, /const thirtyDaysMs = 30 \* 24 \* 60 \* 60 \* 1000;/);
    assert.match(topicText(ACCOUNT_GUIDE), /مرة كل 30 يوماً/);
  });

  test('pictures count comes from the server list', () => {
    assert.ok(topicText(ACCOUNT_GUIDE).includes(`من ${AVATAR_COUNT} صورة`));
    const src = read('src/content/guide/account.ts');
    assert.match(src, /import \{ AVATAR_COUNT \} from '\.\.\/\.\.\/\.\.\/api\/_lib\/avatars'/);
    assert.ok(!src.includes('24 صورة'));
  });

  test('the bottom bar in the guide is the real one', () => {
    const nav = START_GUIDE.sections.find((s) => s.id === 'navigation')!.items[0];
    const layout = read('src/components/layout/MainLayout.tsx');
    for (const tab of ['الرئيسية', 'التحديات', 'المتصدرين', 'المكتبة', 'الإعدادات']) {
      assert.ok(nav.includes(tab), tab);
      assert.ok(layout.includes(tab), tab);
    }
  });
});

describe('entry points', () => {
  test('home: a "دليل متين" button opening the full guide, under the greeting', () => {
    const home = read('src/pages/HomePage.tsx');
    assert.match(home, /import \{ GuideButton \} from '\.\.\/components\/guide\/GuideModal'/);
    const btn = home.match(/<GuideButton [^>]*\/>/g) ?? [];
    assert.equal(btn.length, 1);
    assert.match(btn[0], /text="دليل متين"/);
    assert.doesNotMatch(btn[0], /topicId/);
  });

  test('settings: a "دليل متين" card after the picture picker, before the frames', () => {
    const view = read('src/components/Settings/SettingsView.tsx');
    const picker = view.indexOf('<AvatarPicker');
    const card = view.indexOf('{APP_GUIDE_TITLE}');
    const frames = view.indexOf('SECTION 3: AVATAR FRAMES');
    assert.ok(picker > 0 && picker < card && card < frames);
    assert.match(view, /<GuideModal isOpen=\{isGuideOpen\} onClose=\{\(\) => setIsGuideOpen\(false\)\} \/>/);
  });
});

describe('guide window', () => {
  test('one topic directly, or the full guide with a way back to the list', () => {
    const modal = read('src/components/guide/GuideModal.tsx');
    assert.match(modal, /topicId\?: string/);
    assert.match(modal, /findGuideTopic\(topicId\)/);
    assert.match(modal, /GUIDE_TOPICS\.map/);
    assert.match(modal, /setPickedId\(null\)/);
    assert.match(modal, /aria-expanded/);
    assert.match(modal, /aria-modal="true"/);
  });
});
