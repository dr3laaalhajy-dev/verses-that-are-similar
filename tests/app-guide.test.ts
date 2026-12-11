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
