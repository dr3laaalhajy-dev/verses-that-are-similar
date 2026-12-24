/**
 * legal-text: the privacy and terms wording, the same in the in-app window
 * (PrivacyPolicy.tsx, TermsOfUse.tsx) and on the full page (public/privacy.html,
 * the Arabic privacy and terms tabs), and the deletion page (public/delete-account.html).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCOUNT_DELETION_GRACE_DAYS } from '../api/_lib/scheduledDeletion';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('public/privacy.html');
const pane = (id: string) => {
  const i = page.indexOf(`<div id="tab-${id}"`);
  return page.slice(i, page.indexOf('<!-- Tab', i + 10));
};
const SOURCES = {
  privacy: { window: read('src/components/PrivacyPolicy.tsx'), page: pane('ar-privacy') },
  terms: { window: read('src/components/TermsOfUse.tsx'), page: pane('ar-terms') },
};
const both = (kind: 'privacy' | 'terms') => Object.entries(SOURCES[kind]);
const AR = '٠١٢٣٤٥٦٧٨٩';
const arabic = (n: number) => String(n).split('').map((d) => AR[Number(d)]).join('');

describe('legal-text: privacy corrections', () => {
  const removed = [
    'مشفرة بالكامل', 'لحظياً ومحلياً', 'إرساله إلى أي خوادم خارجية', 'التطبيق آمن تماماً',
    'أي أطراف ثالثة', 'على الإطلاق', 'أحدث تقنيات التشفير', 'COPPA', 'إرشادات عائلات',
    'لا يحتوي على أي محتوى غير لائق',
  ];
  const added = [
    'تُخزَّن بصيغة مشفّرة لحماية حسابك',
    'نستخدم خدمة التعرف على الكلام المتوفرة في جهازك أو متصفحك، وقد تعالج هذه الخدمة الصوت عبر خوادم Google بحسب جهازك. نحن لا نسجّل صوتك ولا نخزّنه ولا يصل إلى خوادمنا.',
    'نحن لا نطلب ولا نصل بأي شكل من الأشكال إلى موقعك الجغرافي (GPS)',
    'المدينة التي تختارها لمواقيت الصلاة تختارها بنفسك من قائمة ولا نستخدم GPS.',
    'نحن لا نبيع ولا نؤجر بيانات المستخدمين، ولا نشاركها مع جهات تسويقية.',
    'لإرسال الإشعارات (FCM) وإحصائيات استخدام مجمّعة لتحسين التطبيق (Analytics).',
    'اسمك ونقاطك وكؤوسك تظهر للاعبين الآخرين في لوحة المتصدرين والغرف.',
    'نطبّق اتصالاً مشفّراً لضمان سرية البيانات',
    'ولجميع الفئات العمرية، وهو خالٍ من الإعلانات. لا توجد فيه دردشة عامة: المراسلة نصية وخاصة، بين الأصدقاء فقط وبين اللاعب والإدارة. وفي مراسلة الأصدقاء فلتر آلي ينبّه مرسل الكلمة المسيئة ويسجّل ذلك للإدارة، لكنه لا يمنع الرسالة وقد لا يلتقط كل كلمة. ويمكن الإبلاغ عن أي رسالة من صديق، أو إيقاف المراسلة معه، أو حظره. أما الغرف الجماعية فتظهر فيها للاعبين الآخرين الأسماء والإجابات وعبارات تفاعل جاهزة. لذلك نوصي الأهل بالإشراف على استخدام أبنائهم.',
  ];
  for (const [where, src] of both('privacy')) {
    test(`${where}: old claims gone, corrected wording in place`, () => {
      for (const t of removed) assert.ok(!src.includes(t), t);
      for (const t of added) assert.ok(src.includes(t), t);
    });
  }

  test('no trust badges in the window or the page', () => {
    for (const src of [read('src/components/PrivacyModal.tsx'), SOURCES.privacy.window, SOURCES.terms.window, pane('ar-privacy'), pane('ar-terms'), page.slice(0, page.indexOf('<div class="container">'))]) {
      for (const t of ['معتمد من Google Play', 'تشفير سحابي متقدم', 'آمن 100%', 'معتمد لجميع الأعمار']) assert.ok(!src.includes(t), t);
    }
  });
});

describe('legal-text: privacy additions', () => {
  const items = [
    'معرّف الجهاز:</strong> لمنع تعدد الحسابات وحماية الحساب.',
    'الأصدقاء والإشعارات:</strong> طلبات الصداقة وحالتها، والإشعارات الموجّهة إليك.',
    'رمز الإشعارات:</strong> لتحديد جهازك وإرسال التنبيهات إليه.',
    'إجابات وتفاعلات الغرف:</strong> ما تجيب به وتتفاعل داخل الغرف الجماعية.',
    'إحصائيات الاستخدام:</strong> إحصاءات مجمّعة عبر Firebase Analytics لتحسين التطبيق.',
    '<li>إرسال الإشعارات التي طلبتها.</li>',
    'يمكنك أيضاً طلب الحذف من خارج التطبيق عبر صفحة حذف الحساب (',
    '/delete-account</a>). نحتفظ ببياناتك ما دام حسابك قائماً.',
    'يحق لك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها، عبر الإعدادات أو بالتواصل معنا.',
    'قد نحدّث هذه السياسة، وسنبلغك بأي تغيير جوهري داخل التطبيق.',
    'آخر تحديث: 24 ديسمبر 2026',
  ];
  for (const [where, src] of both('privacy')) {
    test(`${where}: new items, rights, changes, last update`, () => {
      for (const t of items) assert.ok(src.includes(t), t);
      // As in api/_lib/scheduledDeletion.ts: three days, then the daily job.
      assert.ok(src.includes(`نمهلك ${ACCOUNT_DELETION_GRACE_DAYS} أيام`));
      assert.ok(!src.includes('يقوم النظام فوراً'));
    });
  }
});

describe('legal-text: friend chats and support', () => {
  const plain = (src: string) => src.replace(/<strong className=\{S\}>/g, '<strong>');
  /** The paragraphs of these titles, as they are written. */
  const items = (src: string) => [...plain(src).matchAll(/<strong>([^<]+):<\/strong> ([^<]+?)\s*<\/(?:p|li)>/g)].map((m) => `${m[1]}: ${m[2]}`)
    .filter((t) => /^(المحادثات بين|من يرى|الإبلاغ عن|فلتر|محادثات الدعم|مدة حفظ|حذف الرسائل)/.test(t));
  test('nine paragraphs, the same in the window and the page', () => {
    assert.equal(items(SOURCES.privacy.window).length, 9);
    assert.deepEqual(items(SOURCES.privacy.page), items(SOURCES.privacy.window));
  });
  test('the times are those of the code; never called end-to-end', async () => {
    const code = (p: string, re: RegExp) => Number(re.exec(read(p))![1]);
    for (const [, src] of both('privacy')) {
      assert.ok(src.includes(`بعد ${code('api/_lib/chat.ts', /CHAT_RETENTION_DAYS = (\d+)/)} يوماً`));
      assert.ok(src.includes(`${code('api/_lib/chatSafety.ts', /DELETED_KEEP_HOURS = (\d+)/)} ساعة`));
      assert.ok(src.includes(`بعد ${code('api/_lib/chatSafety.ts', /REPORT_COPY_MONTHS = (\d+)/)} أشهر من مراجعته`));
      assert.ok(src.includes(`سجلات فلتر الكلمات بعد ${code('api/_lib/chatSafety.ts', /WARNING_KEEP_MONTHS = (\d+)/)} أشهر`));
      assert.ok(src.includes(`وإذا أوقف المستلم المراسلة معك فإن رسائلك تُحفظ ولا تصل إليه، وتُحذف مع باقي الرسائل بعد ${code('api/_lib/chat.ts', /CHAT_RETENTION_DAYS = (\d+)/)} يوماً.`));
      assert.ok(src.includes('بعد سنة من إغلاقها'));
      assert.ok(src.includes('وليس مشفّراً من طرف إلى طرف'));
    }
    assert.equal(code('api/_lib/support.ts', /SUPPORT_KEEP_DAYS = (\d+)/), 365);
  });
});

describe('legal-text: deletion page', () => {
  const del = read('public/delete-account.html');
  test('nothing says the deletion is immediate', () => {
    for (const t of ['فوري', 'فوراً', 'Instant', 'لا يمكن التراجع', 'تم حذف الحساب بنجاح']) assert.ok(!del.includes(t), t);
  });
  test('sign-out everywhere, the grace of the code, then the daily cleanup: Arabic, English and the messages', () => {
    const days = ACCOUNT_DELETION_GRACE_DAYS;
    for (const t of [
      `عند الطلب نسجّل خروجك من كل أجهزتك ونمهلك ${days} أيام، ويمكنك خلالها التراجع بتسجيل الدخول`,
      'نهائياً في التنظيف اليومي، ولا يمكن استرجاعها.',
      `بعد مهلة ${days} أيام ولا يمكن الاسترجاع بعده.`,
      `ويمكنك التراجع خلال ${days} أيام بتسجيل الدخول.`,
      `يمكنك التراجع خلال ${days} أيام بتسجيل الدخول في التطبيق، وبعدها`,
      `signs the account out of every device and gives it ${days} days, during which it can be restored by signing in`,
      `After the ${days} days,`, 'in the daily cleanup and cannot be recovered',
    ]) assert.ok(del.includes(t), t);
  });
  test('the app comes first, under the name of its settings row; the form stays', () => {
    const row = /id="delete"[\s\S]*?text="([^"]+)"/.exec(read('src/components/Settings/SettingsMenu.tsx'))![1];
    const inApp = del.indexOf(`اضغط "${row}"`);
    assert.ok(inApp > 0 && inApp < del.indexOf('<form id="deletionForm"'));
    assert.ok(del.includes(`open Settings, tap Delete Account ("${row}")`));
    assert.ok(read('vercel.json').includes('"source": "/delete-account", "destination": "/delete-account.html"'));
  });
  test('email: one line in each language, without a time; no emoji', () => {
    for (const t of ['إذا لم تستطع الدخول إلى حسابك فراسلنا على البريد:', 'If you cannot sign in to your account, email us at']) assert.equal(del.split(t).length, 2, t);
    for (const t of ['ساعة', 'hours', 'يدوياً', 'manual']) assert.ok(!del.includes(t), t);
    assert.doesNotMatch(del, /\p{Extended_Pictographic}(?<!©)/u);
  });
});

describe('legal-text: deletion in the privacy page', () => {
  const tab = pane('deletion');
  test('the deletion tab: the app first, the same times as the deletion page, email without a time', () => {
    assert.ok(tab.includes('الطريقة الأساسية: من داخل التطبيق'));
    const terms = /عند الطلب نسجّل خروجك[^<]+ولا يمكن استرجاعها\./.exec(tab)?.[0];
    assert.ok(terms?.includes(`نمهلك ${ACCOUNT_DELETION_GRACE_DAYS} أيام`));
    assert.ok(read('public/delete-account.html').includes(terms!));
    assert.ok(tab.includes('إذا لم تستطع الدخول إلى حسابك فراسلنا على البريد:'));
    assert.ok(page.includes('If you cannot sign in to your account, email us at'));
  });
  test('no hours are promised for a deletion, and none is called immediate', () => {
    for (const t of ['ساعة', 'فوري', 'فوراً']) assert.ok(!tab.includes(t), t);
    for (const t of ['48', 'or by emailing', 'immediately', 'Instant']) assert.ok(!page.replace(/<style>[\s\S]*?<\/style>/g, '').includes(t), t);
  });
});

describe('legal-text: terms', () => {
  const IP = 'كافة محتويات التطبيق، نصوص التحديات، قواعد بيانات المتشابهات، والبرمجيات الخاصة بتطبيق "متين" محفوظة للمطور';
  for (const [where, src] of both('terms')) {
    test(`${where}: conduct, account ending, disclaimer limit, IP untouched, last update`, () => {
      assert.ok(src.includes('الأسماء والإجابات والتفاعلات داخل الغرف تظهر للاعبين الآخرين. يُمنع استخدام التطبيق للإساءة لأي لاعب أو مضايقته أو نشر ما يخالف الأخلاق أو الأحكام الشرعية أو القانون.'));
      assert.ok(src.includes('يحق لك حذف حسابك في أي وقت من الإعدادات. ويحق للإدارة إيقاف أي حساب يخالف هذه الشروط.'));
      assert.ok(src.includes('عن أي فقدان مؤقت أو دائم للبيانات في الحدود التي يسمح بها القانون.'));
      assert.ok(src.includes(IP));
      assert.ok(src.includes('تُتاح هذه المحتويات مجاناً كوقف رقمي لنفع أمة الإسلام، ويُمنع نسخها أو إعادة استخدامها لأغراض تجارية.'));
      assert.ok(src.includes('آخر تحديث: 12 ديسمبر 2026'));
      assert.ok(src.includes('يمكنك الإبلاغ عن أي لاعب أو حظره من ملفه الشخصي. تراجع الإدارة البلاغات، ويحق لها اتخاذ الإجراء المناسب على الحسابات المخالفة، من تعديل الاسم إلى حظر الحساب.'));
    });
  }
});

describe('legal-text: numbering', () => {
  const PRIVACY = ['مقدمة ونبذة عن التطبيق', 'المعلومات والبيانات التي نجمعها', 'أذونات الجهاز المطلوبة',
    'ما لا نطلبه ولا نصل إليه مطلقاً', 'كيف نستخدم المعلومات؟', 'مشاركة البيانات والإعلانات', 'حذف الحساب والبيانات',
    'أمان وحماية البيانات', 'خصوصية الأطفال وسياسة العائلة', 'حقوقك', 'تغييرات السياسة', 'التواصل مع المطور'];
  const TERMS = ['قدسية المحتوى', 'الحسابات والأسماء اللائقة', 'اللعب النزيه وقواعد التنافس (Fair Play)',
    'السلوك داخل الغرف', 'حقوق الملكية الفكرية', 'إخلاء المسؤولية وتوافر الخدمة', 'إنهاء الحساب', 'تحديث الشروط'];
  const check = (kind: 'privacy' | 'terms', titles: string[]) => {
    const [, win] = both(kind)[0];
    const [, pg] = both(kind)[1];
    const winList = [...win.matchAll(/<PolicySection num="([^"]+)" title="([^"]+)"/g)].map((m) => `${m[1]}. ${m[2]}`);
    const pgList = [...pg.matchAll(/<span>([٠-٩]+\. [^<]+)<\/span>/g)].map((m) => m[1]);
    const want = titles.map((t, i) => `${arabic(i + 1)}. ${t}`);
    assert.deepEqual(winList, want);
    assert.deepEqual(pgList, want);
  };
  test('privacy: 12 sections, numbered in order, same in window and page', () => check('privacy', PRIVACY));
  test('terms: 8 sections, numbered in order, same in window and page', () => check('terms', TERMS));
});

describe('legal-text: English tab', () => {
  const en = (() => {
    const i = page.indexOf('<div id="tab-en-policy"');
    return page.slice(i, page.indexOf('<footer', i));
  })();

  test('old claims gone', () => {
    for (const t of ['Google Play Compliant', 'COPPA', 'Google Play Families Policy', 'locally', 'on-the-fly',
      'never shared with any third party', 'trade your personal data', 'November 2026']) {
      assert.ok(!en.includes(t), t);
    }
  });

  test('same corrections and additions as the Arabic text', () => {
    for (const t of [
      '<strong>Last Updated:</strong> December 24, 2026',
      'Stored in encrypted form to protect your account',
      'may process the audio through Google servers depending on your device. We do not record or store your voice, and it does not reach our servers.',
      'We do not sell or rent user data, and we do not share it with marketing parties.',
      '<strong>Google Firebase:</strong> Sending notifications (FCM) and aggregated usage statistics to improve the app (Analytics).',
      'Your name, points, and cups are visible to other players on the leaderboard and in rooms.',
      '<strong>Device ID:</strong>', '<strong>Friends & Notifications:</strong>', '<strong>Notification Token:</strong>',
      '<strong>Room Answers & Interactions:</strong>', '<strong>Usage Statistics:</strong>',
      'You choose the city for prayer times yourself from a list; we do not use GPS.',
      '<li>Send the notifications you asked for.</li>',
      'We keep your data as long as your account exists.',
      'We therefore recommend that parents supervise their children\'s use of the app.',
      'If the recipient has stopped messaging with you, your messages are saved but do not reach them, and they are deleted with the other messages after 60 days.',
      'It has no public chat: messaging is text only and private, between friends only and between the player and the admins.',
      'it does not stop the message and may not catch every word',
      '7. Your Rights</h3>', '8. Changes to This Policy</h3>', '9. Developer Contact</h3>',
    ]) assert.ok(en.includes(t), t);
  });

  test('section 8 of the Arabic privacy reads correctly', () => {
    for (const [, src] of both('privacy')) assert.ok(src.includes('نطبّق اتصالاً مشفّراً لضمان سرية البيانات'));
  });
});
