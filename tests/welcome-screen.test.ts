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
const BG = read('src/constants/brandBackground.ts');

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
      'await app.handlePlayerAuth(e);',
    ]) {
      assert.ok(GATE.includes(text), text);
    }
  });
});

describe('the welcome step', () => {
  test('buttons: login, create account, guide, privacy, terms (no admin link since stage 4)', () => {
    assert.match(GATE, /onClick=\{\(\) => openForm\('login'\)\}/);
    assert.match(GATE, /onClick=\{\(\) => openForm\('register'\)\}/);
    assert.match(GATE, /onClick=\{\(\) => setIsGuideOpen\(true\)\}/);
    assert.match(GATE, /openPolicy\('privacy'\)/);
    assert.match(GATE, /openPolicy\('terms'\)/);
    assert.ok(!GATE.includes('دخول الإدارة'));
    assert.doesNotMatch(GATE, /setView\('admin'\)|'\/admin'/);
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
    assert.ok(VISITOR_GUIDE_TOPIC_IDS.includes('google-play'));
    assert.equal(VISITOR_GUIDE_TOPIC_IDS.length, 11);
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

describe('welcome-fullscreen', () => {
  test('the gate is a full screen with the design background, not a floating card', () => {
    assert.match(GATE, /className="fixed inset-0 z-\[1000\] overflow-y-auto overscroll-contain text-white"\s*style=\{GATE_BACKGROUND\}/);
    assert.ok(!GATE.includes('backdrop-blur-xl'), 'no dimmed backdrop behind a card');
    for (const part of [
      "radial-gradient(circle at 50% 18%, rgba(52,211,153,0.28), transparent 55%)",
      "repeating-linear-gradient(45deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 30px)",
      "repeating-linear-gradient(-45deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 30px)",
      "linear-gradient(180deg, #065f46 0%, #022c22 100%)",
    ]) assert.ok(BG.includes(part), part);
    assert.match(BG, /backgroundColor: '#064e3b'/);
    assert.match(GATE, /const GATE_BACKGROUND = BRAND_BACKGROUND;/);
  });

  test('full height with the safe areas; both steps scroll on a short screen', () => {
    assert.match(GATE, /minHeight: '100dvh'/);
    assert.match(GATE, /env\(safe-area-inset-top, 0px\)/);
    assert.match(GATE, /env\(safe-area-inset-bottom, 0px\)/);
    assert.equal((GATE.match(/className="min-h-screen w-full max-w-md mx-auto flex flex-col/g) || []).length, 2);
    assert.ok(!/height:\s*844|h-\[844px\]/.test(GATE));
  });

  test('the real logo and title images, lucide icons, no Cairo font', () => {
    assert.match(GATE, /<img src="\/logo\.webp" className="w-16 h-16 object-contain" alt="شعار متين" \/>/);
    assert.match(GATE, /w-24 h-24 rounded-\[26px\] bg-white/);
    assert.match(GATE, /<img src="\/matin-title-light\.webp"/);
    assert.ok(!GATE.includes('<svg'));
    assert.ok(!/Cairo/.test(GATE));
    for (const icon of ['LogIn', 'UserPlus', 'BookOpen', 'MessageCircle']) {
      assert.match(GATE, new RegExp(`<${icon} size=\\{\\d+\\} />`), icon);
    }
  });

  test('"تواصل معنا" only with a contact link; otherwise the guide takes the whole row', () => {
    assert.match(GATE, /\{CONTACT_LINKS\.length > 0 && \(\s*<button[\s\S]*?<span>تواصل معنا<\/span>/);
    assert.match(GATE, /className="flex-1 min-w-0 h-12 rounded-\[14px\][^"]*"\s*>\s*<BookOpen size=\{20\} \/>/);
  });

  test('the form step is full screen too, with the back button at the top', () => {
    const form = GATE.slice(GATE.indexOf('key="form"'));
    assert.ok(form.indexOf('aria-label="رجوع إلى شاشة الترحيب"') < form.indexOf('<form'));
    assert.match(form, /style=\{screenStyle\('16px', '24px'\)\}/);
  });
});

describe('auth-polish', () => {
  const PRIVACY = read('src/components/PrivacyModal.tsx');
  const form = GATE.slice(GATE.indexOf('key="form"'));

  test('privacy / terms window: cream body, thin green header, logo, title, close button', () => {
    assert.match(PRIVACY, /bg-\[#f7f3e8\] rounded-\[24px\]/);
    assert.match(PRIVACY, /dir="rtl"/);
    assert.match(PRIVACY, /bg-\[#064e3b\] text-white shrink-0 px-4 pt-\[13px\] pb-\[34px\]/);
    assert.match(PRIVACY, /w-\[38px\] h-\[38px\] rounded-\[11px\] bg-white[\s\S]{0,120}<img src="\/logo\.webp"/);
    assert.match(PRIVACY, />الشروط والخصوصية<\/h3>/);
    assert.match(PRIVACY, /w-\[34px\] h-\[34px\] rounded-full bg-white\/\[0\.14\][^"]*"[\s\S]{0,80}aria-label="إغلاق"/);
  });

  test('pill switch: two options, a sliding indicator with the springy easing, keyboard and swipe', () => {
    assert.match(PRIVACY, /-mt-\[22px\]/);
    assert.match(PRIVACY, /h-\[46px\] p-1 rounded-full bg-white/);
    assert.match(PRIVACY, /\{ id: 'terms', label: 'شروط الاستخدام', Icon: FileText \}/);
    assert.match(PRIVACY, /\{ id: 'privacy', label: 'سياسة الخصوصية', Icon: ShieldCheck \}/);
    assert.match(PRIVACY, /transition: 'transform 280ms cubic-bezier\(\.3,1\.3,\.5,1\)'/);
    assert.match(PRIVACY, /translateX\(\$\{indexOfActive === 0 \? '0%' : '-100%'\}\)/);
    assert.match(PRIVACY, /role="tab"[\s\S]*?aria-selected=\{selected\}[\s\S]*?onKeyDown=\{onTabKeyDown\}/);
    assert.match(PRIVACY, /e\.key === 'ArrowLeft'[\s\S]*?selectTab\('privacy', true\)/);
    assert.match(PRIVACY, /onTouchEnd=\{onTouchEnd\}/);
    assert.match(PRIVACY, /Math\.abs\(dx\) < Math\.abs\(dy\) \* 1\.5\) return;/);
    assert.ok(!PRIVACY.includes('BRAND_BACKGROUND'));
  });

  test('body: two small badges only; no Google Play / encryption badges, no big intro card', () => {
    assert.match(PRIVACY, /bg-\[#d1fae5\] text-\[#064e3b\]">مجاني</);
    assert.match(PRIVACY, /bg-\[#d1fae5\] text-\[#064e3b\]">بلا إعلانات</);
    const policy = read('src/components/PrivacyPolicy.tsx');
    const terms = read('src/components/TermsOfUse.tsx');
    for (const src of [PRIVACY, policy, terms]) {
      assert.ok(!src.includes('معتمد من Google Play'));
      assert.ok(!src.includes('تشفير سحابي متقدم'));
      assert.ok(!src.includes('from-amber-50') && !src.includes('from-emerald-50'), 'no big intro card');
    }
  });

  test('every item is a card that opens; only the first is open at start', () => {
    const section = read('src/components/policy/PolicySection.tsx');
    assert.match(section, /bg-white rounded-2xl border-\[0\.5px\] border-\[#e7e0cc\]/);
    assert.match(section, /aria-expanded=\{open\}/);
    assert.match(section, /w-7 h-7 rounded-full bg-\[#d1fae5\]/);
    assert.match(section, /text-\[15px\]/);
    assert.match(section, /<ChevronDown[\s\S]*?\$\{open \? 'rotate-180' : ''\}/);
    assert.match(section, /text-sm leading-\[1\.8\] text-\[#44403c\]/);
    const policy = read('src/components/PrivacyPolicy.tsx');
    const terms = read('src/components/TermsOfUse.tsx');
    assert.equal((policy.match(/<PolicySection /g) || []).length, 12);
    assert.equal((terms.match(/<PolicySection /g) || []).length, 11);
    for (const src of [policy, terms]) {
      assert.equal((src.match(/defaultOpen/g) || []).length, 1);
      assert.match(src, /<PolicySection num="١" title="[^"]+" defaultOpen>/);
    }
  });

  test('fixed footer: 50px agree button that closes, then the full page link', () => {
    assert.match(PRIVACY, /onClick=\{onClose\}\s*className="w-full h-\[50px\] rounded-2xl bg-\[#064e3b\] text-white/);
    assert.match(PRIVACY, /<span>فهمت وموافق<\/span>/);
    assert.match(PRIVACY, /href=\{activeTab === 'terms' \? '\/privacy\.html#terms' : '\/privacy\.html#privacy'\}[\s\S]*?text-xs[\s\S]*?<span>فتح الصفحة الكاملة في المتصفح<\/span>/);
  });

  test('no star icon in the policy / terms; no emoji', () => {
    for (const f of ['src/components/PrivacyPolicy.tsx', 'src/components/TermsOfUse.tsx', 'src/components/PrivacyModal.tsx', 'src/components/policy/PolicySection.tsx']) {
      const src = read(f);
      assert.ok(!src.includes('Sparkles') && !/\bStar\b/.test(src), f);
      assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src), f);
    }
  });

  test('login and register: the logo above the title, roomy white panel', () => {
    assert.match(form, /<img src="\/logo\.webp" className="w-14 h-14 object-contain" alt="شعار متين" \/>/);
    assert.ok(!/<Key\b/.test(GATE), 'no key icon');
    assert.match(form, /bg-white text-slate-800 rounded-3xl px-5 pt-7 pb-7/);
  });

  test('no admin link in the forms nor in the welcome step (admins enter from their settings)', () => {
    assert.ok(!GATE.includes('Admin Auth'));
    assert.ok(!form.includes("router.push('/admin')"));
    const welcome = GATE.slice(GATE.indexOf('key="welcome"'), GATE.indexOf('key="form"'));
    assert.ok(!welcome.includes('دخول الإدارة'));
    assert.ok(!welcome.includes("router.push('/admin')"));
  });
});
