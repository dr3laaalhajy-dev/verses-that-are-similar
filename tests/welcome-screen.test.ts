/**
 * Welcome screen for a visitor, before the login / register form (welcome-screen).
 *   node --import tsx --experimental-test-module-mocks --test tests/welcome-screen.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_TOPICS, VISITOR_GUIDE_TOPIC_IDS } from '../src/content/guide/index.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const GATE = read('src/components/auth/WelcomeGate.tsx');
const LAYOUT = read('src/components/layout/MainLayout.tsx');

describe('the gate', () => {
  test('MainLayout renders WelcomeGate; the form is no longer in MainLayout', () => {
    assert.match(LAYOUT, /<WelcomeGate \/>/);
    assert.ok(!LAYOUT.includes('handlePlayerAuth'));
    assert.ok(!LAYOUT.includes('ليس لدي حساب، إنشاء حساب جديد'));
  });

  test('shown only while no player is logged in, never in the admin screen', () => {
    assert.match(GATE, /const isAuthModalOpen = !app\.playerName && app\.view !== 'admin';/);
    assert.match(GATE, /\{!app\.playerName && app\.view !== 'admin' && \(/);
  });

  test('starts on the welcome step each time it opens', () => {
    assert.match(GATE, /useState<'welcome' \| 'form'>\('welcome'\)/);
    assert.match(GATE, /if \(isAuthModalOpen\) \{\s*setStep\('welcome'\);/);
  });

  test('the form keeps its texts and the login handler', () => {
    for (const text of [
      'لدي حساب بالفعل؟ تسجيل الدخول',
      'ليس لدي حساب، إنشاء حساب جديد',
      'return app.handlePlayerAuth(e);',
      'الدخول كأدمن (Admin Auth)',
    ]) {
      assert.ok(GATE.includes(text), text);
    }
  });
});

describe('the welcome step', () => {
  test('buttons: login, create account, guide, privacy, terms, admin', () => {
    assert.match(GATE, /onClick=\{\(\) => openForm\('login'\)\}/);
    assert.match(GATE, /onClick=\{\(\) => openForm\('register'\)\}/);
    assert.match(GATE, /onClick=\{\(\) => setIsGuideOpen\(true\)\}/);
    assert.match(GATE, /openPolicy\('privacy'\)/);
    assert.match(GATE, /openPolicy\('terms'\)/);
    assert.match(GATE, /<span>دخول الإدارة<\/span>/);
    assert.match(GATE, /router\.push\('\/admin'\);\s*app\.setView\('admin'\);/);
  });

  test('openForm picks the mode and clears an old error', () => {
    assert.match(GATE, /const openForm = \(mode: 'login' \| 'register'\) => \{\s*app\.setPlayerAuthMode\(mode\);\s*app\.setRegistrationError\(null\);/);
  });

  test('a room invite opened before login is announced', () => {
    assert.match(GATE, /const hasRoomInvite = isAuthModalOpen && !!peekPendingRoomCode\(\);/);
    assert.match(GATE, /لديك دعوة إلى غرفة تحدٍّ/);
  });

  test('no emoji in the gate (lucide icons only)', () => {
    assert.doesNotMatch(GATE, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });
});

describe('back button', () => {
  test('opening the form adds one history entry with the same address and view', () => {
    assert.match(
      GATE,
      /window\.history\.pushState\(\{ \.\.\.\(window\.history\.state \|\| \{\}\), welcomeStep: 'form' \}, '', window\.location\.href\)/,
    );
  });

  test('back returns to the welcome step; the form back button uses history when it can', () => {
    assert.match(GATE, /const toForm = e\.state\?\.welcomeStep === 'form';[\s\S]*?setStep\(toForm \? 'form' : 'welcome'\);/);
    assert.match(GATE, /window\.addEventListener\('popstate', onPop\);/);
    assert.match(GATE, /if \(formEntryRef\.current\) \{\s*window\.history\.back\(\);/);
    assert.match(GATE, /aria-label="رجوع إلى شاشة الترحيب"/);
  });
});

describe('windows over the gate', () => {
  test('the page does not scroll behind the gate (inline style, put back on close)', () => {
    assert.ok(!GATE.includes("classList.add('overflow-hidden')"));
    assert.match(GATE, /const prevBody = document\.body\.style\.overflow;\s*document\.body\.style\.overflow = 'hidden';/);
  });

  test('privacy / terms open above the gate (z 1100 > 1000)', () => {
    const privacy = read('src/components/PrivacyModal.tsx');
    assert.match(privacy, /fixed inset-0 z-\[1100\]/);
    assert.match(GATE, /fixed inset-0 z-\[1000\]/);
  });

  test('the visitor guide lists the descriptive topics only', () => {
    const ids = GUIDE_TOPICS.map((t) => t.id);
    for (const id of VISITOR_GUIDE_TOPIC_IDS) assert.ok(ids.includes(id), id);
    assert.ok(!VISITOR_GUIDE_TOPIC_IDS.includes('friends'));
    assert.ok(!VISITOR_GUIDE_TOPIC_IDS.includes('account'));
    assert.equal(VISITOR_GUIDE_TOPIC_IDS.length, 9);
    assert.match(GATE, /topicIds=\{VISITOR_GUIDE_TOPIC_IDS\}/);
    const modal = read('src/components/guide/GuideModal.tsx');
    assert.match(modal, /const listedTopics = topicIds \? GUIDE_TOPICS\.filter\(\(t\) => topicIds\.includes\(t\.id\)\) : GUIDE_TOPICS;/);
  });
});

describe('the guide describes the welcome screen', () => {
  test('"البداية" names the buttons the visitor sees first', () => {
    const start = read('src/content/guide/start.ts');
    assert.ok(start.includes('في شاشة الترحيب اختر «إنشاء حساب جديد»'));
    assert.ok(start.includes('اختر «تسجيل الدخول»'));
    assert.ok(GATE.includes('<span>إنشاء حساب جديد</span>'));
    assert.ok(GATE.includes('<span>تسجيل الدخول</span>'));
  });
});
