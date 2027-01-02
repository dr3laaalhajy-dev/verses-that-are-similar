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
    'في هذا التحدي نحن لا نسجّل صوتك ولا نخزّنه ولا يصل إلى خوادمنا.',
    'ولا يصل موقعك الجغرافي (GPS) إلى خوادمنا.',
    'نحفظ نتائج إجاباتك في كل سورة، وعدد أسئلتك وصفحاتك اليومية، لنعرض لك مستواك وملخص أسبوعك. نحتفظ بآخر 20 نتيجة في كل سورة، وبأعداد آخر 15 يوماً، ونحذف الأقدم منها حين تلعب أو تقرأ من جديد. لا نعرضها للاعبين الآخرين، وتُحذف مع حسابك.',
    'نطلبه فقط حين تفتح بوصلة القبلة وتختار تحديد موقعك، وهو اختياري.',
    'ولا نرسله إلى خوادمنا ولا نحفظه ولا نشاركه مع أحد.',
    'مواقيت الصلاة تُحسب من المدينة التي تختارها بنفسك من قائمة، ولا نستخدم GPS لها.',
    'نحن لا نبيع ولا نؤجر بيانات المستخدمين، ولا نشاركها مع جهات تسويقية.',
    'لإرسال الإشعارات (FCM) وإحصائيات استخدام مجمّعة لتحسين التطبيق (Analytics).',
    'اسمك ونقاطك وكؤوسك تظهر للاعبين الآخرين في لوحة المتصدرين والغرف.',
    'نطبّق اتصالاً مشفّراً لضمان سرية البيانات',
    'موجّه لمن عمره 13 سنة أو أكثر، وهو خالٍ من الإعلانات. وقبل استعمال الشات والمجموعات والصور والرسائل الصوتية نسأل اللاعب مرة واحدة: هل عمره 13 سنة أو أكثر، نعم أم لا. ولا نسأله عن تاريخ ميلاده، ونحفظ مع حسابه جوابه ووقته فقط، ويُحذفان مع الحساب. ومن أجاب "لا" تُقفل عنه ويخرج من مجموعاته، ولا يتغير الجواب بعد ذلك إلا من الإدارة إن راسلنا لتصحيح خطأ. وإذا تبيّن لنا أن صاحب الحساب أصغر من ذلك نوقف عنه الشات والمجموعات والصور والرسائل الصوتية، ويبقى له باقي التطبيق. لا توجد فيه دردشة عامة ولا قائمة عامة للمجموعات: المراسلة بين الأصدقاء، وداخل المجموعات، وبين اللاعب والإدارة. وهي نصية، ومعها الصور والرسائل الصوتية بين الأصدقاء وداخل المجموعات إذا كانت متاحة. وقد تضم المجموعة لاعبين ليسوا أصدقاء، فيقرأ كل منهم ما يكتبه الآخر. والاختيار الأول لكل لاعب أن يُطلب إذنه قبل إضافته إلى مجموعة، ويمكن تغييره إلى "لا أحد" من إعدادات الشات. وفي مراسلة الأصدقاء والمجموعات فلتر آلي ينبّه مرسل الكلمة المسيئة ويسجّل ذلك للإدارة، لكنه لا يمنع الرسالة وقد لا يلتقط كل كلمة، ولا يفحص الصور ولا الرسائل الصوتية. ويمكن الإبلاغ عن أي رسالة من صديق أو عضو في مجموعة، أو إيقاف المراسلة مع الصديق، أو حظر اللاعب، أو مغادرة المجموعة. أما الغرف الجماعية فتظهر فيها للاعبين الآخرين الأسماء والإجابات وعبارات تفاعل جاهزة. لذلك نوصي الأهل بالإشراف على استخدام أبنائهم. ونمنع منعاً تاماً كل ما يستغل الأطفال أو يعرّضهم للخطر، ويمكن الإبلاغ عنه من داخل التطبيق أو بمراسلتنا على البريد المذكور في آخر هذه السياسة.',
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
    'معرّف الجهاز وعنوان الإنترنت:</strong> لحماية الحسابات من محاولات الدخول المتكررة',
    'الأصدقاء والإشعارات:</strong> طلبات الصداقة وحالتها، والإشعارات الموجّهة إليك.',
    'رمز الإشعارات:</strong> لتحديد جهازك وإرسال التنبيهات إليه.',
    'إجابات وتفاعلات الغرف:</strong> ما تجيب به وتتفاعل داخل الغرف الجماعية.',
    'إحصائيات الاستخدام:</strong> إحصاءات مجمّعة عبر Firebase Analytics لتحسين التطبيق. وقد تستنتج Google منها موقعك التقريبي، مثل بلدك أو مدينتك، من عنوان الإنترنت.',
    '<li>إرسال الإشعارات التي طلبتها.</li>',
    'يمكنك أيضاً طلب الحذف من خارج التطبيق عبر صفحة حذف الحساب (',
    '/delete-account</a>). نحتفظ ببياناتك ما دام حسابك قائماً.',
    'يحق لك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها، عبر الإعدادات أو بالتواصل معنا.',
    'قد نحدّث هذه السياسة، وسنبلغك بأي تغيير جوهري داخل التطبيق.',
    'آخر تحديث: 2 يناير 2027',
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
    .filter((t) => /^(المحادثات بين|من ي|الإبلاغ|فلتر|محادثات الدعم|مدة حفظ|حذف الرسائل|المجموعات|رسائل المجموعات|رابط|القائد|الاستطلاعات|بطاقات|ما تراه|إشعارات المجموعات|الحظر في|صور الشات|إيقاف|الرسائل الصوتية|ما قد يبقى|بلاغات المجموعات|للأهل)/.test(t));
  test('41 paragraphs (nine of friends and support, 19 of the groups, five of the images, seven of the voice and what is reported, one for the parents), the same in the window and the page', () => {
    assert.equal(items(SOURCES.privacy.window).length, 41);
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
  test('groups: every number is that of the code and of the SQL that ran', () => {
    const sql = (file: string, from: string, re: RegExp) => { const s = read(`supabase/hotfix/${file}`); return Number(re.exec(s.slice(s.indexOf(from)))![1]); };
    const lib = (file: string, re: RegExp) => Number(re.exec(read(`api/_lib/${file}`))![1]);
    const days = sql('43-groups-core.sql', 'FUNCTION public.group_purge_old', /interval '(\d+) days'/);
    const erased = sql('43-groups-core.sql', 'FUNCTION public.group_purge_deleted', /interval '(\d+) hours'/);
    const window = sql('47-groups-safety.sql', 'me.ended_at', /interval '(\d+) hours'/);
    const copies = sql('47-groups-safety.sql', 'delete from public.group_report_messages', /interval '(\d+) months'/);
    const reports = sql('47-groups-safety.sql', 'delete from public.group_reports r', /interval '(\d+) months'/);
    const warnings = sql('47-groups-safety.sql', 'delete from public.group_word_warnings', /interval '(\d+) months'/);
    const around = sql('47-groups-safety.sql', 'order by x.seq desc', /limit (\d+)/);
    const kept = lib('groupSafety.ts', /GROUP_DELETED_TEXT_HOURS = (\d+)/);
    const ended = lib('groupSafety.ts', /GROUP_INVITE_KEEP_DAYS = (\d+)/);
    const log = lib('groupSafety.ts', /GROUP_EVENT_KEEP_DAYS = (\d+)/);
    const actions = lib('groupAdmin.ts', /EVENTS_MAX = (\d+)/);
    assert.deepEqual([around, reports, lib('dailyReminders.ts', /REMINDER_LIFE_MS = (\d+) \* 3600_000/)], [3, 12, 48]);
    assert.match(read('supabase/hotfix/46-groups-messages.sql'), /v_mine <> 'leader' and m\.created_at < clock_timestamp\(\) - interval '1 hour'/);
    assert.match(read('supabase/hotfix/49-groups-polls-cards.sql'), /delete from public\.room_cards c where c\.expires_at < now\(\) - interval '1 day'/);
    for (const [, src] of both('privacy')) {
      for (const t of [
        `لا تظهر الرسالة أو الاستطلاع بعد ${days} يوماً`, `مع رسائلها في التنظيف اليومي بعد ${erased} ساعة`, `وحتى ${window} ساعة بعد مغادرتك أو إزالتك أو حذف المجموعة`,
        `تُحذف نسخ الرسائل بعد ${copies} أشهر من مراجعة البلاغ، ويُحذف البلاغ نفسه بعد سنة من مراجعته`, `سجلات فلتر الكلمات في المجموعات بعد ${warnings} أشهر`,
        'حتى ثلاث رسائل قبلها وثلاث بعدها', `مشفّراً ومخفياً ${kept} ساعة`, `والروابط بعد ${ended} يوماً من انتهائها`, `من غادرها أو أُزيل منها، بعد ${log} يوماً`,
        `مباشرة خلال ${log} يوماً`, `وآخر ${actions} فعلاً`, 'وبطاقات التحدي بعد يومين', 'والبلاغ الذي لم يُراجع بعد لا يُحذف',
      ]) assert.ok(src.includes(t), t);
    }
  });
});

describe('legal-text: what the app does beside the chat, and who is online', () => {
  const NEW = ['معرّف الجهاز وعنوان الإنترنت', 'ملفك الشخصي', 'الورد والختمة', 'تقييم التطبيق وبلاغات الأسئلة', 'طلب تجربة التطبيق من Google Play', 'متصل الآن', 'آخر ظهور', 'يكتب الآن وإشعار القراءة', 'خصوصية الشات'];
  /** Row 18: only while it is on. */
  const SWITCHED = ['آخر ظهور', 'خصوصية الشات', 'لأنه متصل', 'لاعب أن يخفي حالته'];
  const SWITCHED_EN = ['Last Seen', 'last seen', 'Chat Privacy'];
  /** It works for the players whether row 18 is on or off. */
  const ALWAYS = ['يعرض التطبيق لأصدقائك أنك متصل الآن', 'يكتب الآن وإشعار القراءة', 'قد يرى صديقك أنك تكتب الآن', 'لا تضايق لاعباً لأنه قرأ رسالتك ولم يرد', 'الوضع البطيء', 'وتُحذف كذلك ختمتك', 'فمحفوظة مع اسمك المعروض', 'من وقت إلى آخر، لا في موعد ثابت'];
  const of = (src: string, title: string) => new RegExp(`<strong(?: className=\\{S\\})?>${title}:</strong> ([^<]+?)\\s*</(?:p|li)>`).exec(src)?.[1];
  test('the same in the window and the page, and in English', () => {
    for (const title of NEW) { assert.ok(of(SOURCES.privacy.window, title), title); assert.equal(of(SOURCES.privacy.page, title), of(SOURCES.privacy.window, title), title); }
    const en = page.slice(page.indexOf('<div id="tab-en-policy"'));
    for (const title of ['Device ID and IP Address', 'Your Profile', 'Daily Reading and Khatma', 'App Rating and Question Reports', 'Asking to Test the App on Google Play', 'Online', 'Last Seen', 'Typing and Read Receipts', 'Chat Privacy']) assert.equal(en.split(`<strong>${title}:</strong>`).length, 2, title);
  });
  test('the times are those of the code', () => {
    const days = Number(/PRESENCE_KEEP_DAYS = (\d+)/.exec(read('api/_lib/chatPrivacy.ts'))![1]); const known = Number(/KNOWN_DEVICE_MS = (\d+) \* 24 \* 60/.exec(read('api/_lib/loginThrottle.ts'))![1]);
    for (const [, src] of both('privacy')) assert.ok(src.includes(`بعد ${days} أيام من عدم الاستعمال`) && src.includes(`بعد ${known} يوماً من آخر دخول`));
    assert.ok(page.includes(`after ${days} days without use`) && page.includes(`expires ${known} days after the last sign-in`));
  });
  test('every other site the app opens content from is named', () => {
    const app = ['src/services/AyahSelectionService.ts', 'src/services/IslamicOccasionsService.ts', 'src/components/DailyAyah.tsx', 'src/components/Encyclopedia.tsx', 'src/index.css'].map(read).join('');
    for (const [host, name] of [['everyayah.com', 'everyayah.com'], ['api.alquran.cloud', 'alquran.cloud'], ['quranpedia.net', 'quranpedia.net'], ['api.aladhan.com', 'aladhan.com'], ['fonts.googleapis.com', 'Google Fonts'], ['transparenttextures.com', 'transparenttextures.com']]) {
      assert.ok(app.includes(host), host); for (const src of [SOURCES.privacy.window, SOURCES.privacy.page, page.slice(page.indexOf('<div id="tab-en-policy"'))]) assert.ok(src.includes(name), name);
    }
  });
  test('YouTube is named only while the founder shows the Islamic videos', async () => {
    const { PrivacyPolicy } = await import('../src/components/PrivacyPolicy');
    // The sections are closed at first and draw nothing, so the elements are read before they are drawn
    const render = (videosShown?: boolean) => JSON.stringify(PrivacyPolicy({ videosShown }), (key, value) => (key.startsWith('_') ? undefined : value));
    assert.ok(render(true).includes('YouTube') && render().includes('YouTube'));
    assert.ok(!render(false).includes('YouTube'));
    assert.ok(read('src/components/common/GlobalOverlays.tsx').includes('videosShown={!app.systemSettings.hideIslamicVideos}'));

    // The page: every line that names it is marked, and its own script hides the marked lines
    const named = page.split('\n').filter((line) => line.includes('YouTube') && !line.trim().startsWith('//'));
    assert.equal(named.length, 2);
    for (const line of named) assert.ok(line.includes('<p data-videos>'), line);
    const script = page.slice(page.indexOf("if (window.fetch) fetch('/api/settings')"), page.lastIndexOf('</script>'));
    const run = async (answer: () => Promise<unknown>) => {
      const lines = [{ hidden: false }, { hidden: false }];
      const fetch = () => answer();
      new Function('window', 'fetch', 'document', script)({ fetch }, fetch, { querySelectorAll: (of: string) => (of === '[data-videos]' ? lines : []) });
      await new Promise((done) => setTimeout(done, 5));
      return lines.map((line) => line.hidden);
    };
    const says = (body: unknown, ok = true) => async () => ({ ok, json: async () => body });
    assert.deepEqual(await run(says({ hideIslamicVideos: true })), [true, true]);
    assert.deepEqual(await run(says({ hideIslamicVideos: false })), [false, false]);
    assert.deepEqual(await run(says({}, false)), [false, false]);
    assert.deepEqual(await run(async () => { throw new Error('offline'); }), [false, false]);
  });
  test('the last seen and the privacy of the chat are named only while row 18 is on: the window', async () => {
    const { PrivacyPolicy } = await import('../src/components/PrivacyPolicy');
    const { TermsOfUse } = await import('../src/components/TermsOfUse');
    const text = (element: unknown) => JSON.stringify(element, (key, value) => (key.startsWith('_') ? undefined : value));
    const [on, off, unread] = [true, false, undefined].map((chatPrivacyShown) => text(PrivacyPolicy({ chatPrivacyShown })) + text(TermsOfUse({ chatPrivacyShown })));
    assert.equal(unread, off, 'not read: hidden');
    for (const t of SWITCHED) { assert.ok(on.includes(t), t); assert.ok(!off.includes(t), t); }
    // What players have today stays in both
    for (const t of ALWAYS) for (const s of [on, off]) assert.ok(s.includes(t), t);
    const overlays = read('src/components/common/GlobalOverlays.tsx'); const modal = read('src/components/PrivacyModal.tsx');
    assert.ok(overlays.includes('const chatPrivacyShown = useChatPrivacyShown();') && overlays.includes('chatPrivacyShown={chatPrivacyShown}'));
    assert.equal(modal.split('chatPrivacyShown={chatPrivacyShown}').length, 3);
  });
  test('the same on the pages: hidden in the file, and shown by their script only when the settings say on', async () => {
    for (const [name, marks] of [['public/privacy.html', 7], ['public/delete-account.html', 2]] as const) {
      const src = read(name);
      const body = src.slice(0, src.indexOf('<script>', src.indexOf('<body')));
      assert.equal(body.split('data-chat-privacy hidden>').length - 1, marks, name);
      assert.equal(body.split('data-chat-privacy').length - 1, marks, 'each marked one starts hidden');
      const off = body.replace(/<(li|p|span) data-chat-privacy hidden>.*?<\/\1>/g, '');
      for (const t of [...SWITCHED, ...SWITCHED_EN]) assert.ok(!off.includes(t), `${name}: ${t}`);
      if (marks === 7) {
        for (const t of [...SWITCHED, ...SWITCHED_EN]) assert.ok(body.includes(t), t);
        for (const t of [...ALWAYS, 'Typing and Read Receipts', 'your friend may see that you are typing']) assert.ok(off.includes(t), t);
        assert.ok(off.includes('<p>لا تضايق لاعباً لأنه قرأ رسالتك ولم يرد.</p>'));
      }
      const script = src.slice(src.indexOf("if (window.fetch) fetch('/api/settings')"), src.lastIndexOf('</script>'));
      const run = async (answer: () => Promise<unknown>) => {
        const line = { hidden: true };
        new Function('window', 'fetch', 'document', script)({ fetch: answer }, answer, { querySelectorAll: (of: string) => (of === '[data-chat-privacy]' ? [line] : []) });
        await new Promise((done) => setTimeout(done, 5));
        return line.hidden;
      };
      const says = (settings: unknown, ok = true) => async () => ({ ok, json: async () => settings });
      assert.equal(await run(says({ chatPrivacy: true })), false);
      for (const settings of [{ chatPrivacy: false }, { chatPrivacy: null }, {}]) assert.equal(await run(says(settings)), true);
      assert.equal(await run(says({ chatPrivacy: true }, false)), true);
      assert.equal(await run(async () => { throw new Error('offline'); }), true);
    }
  });
  test('the guide: what is about it is in sections that need the switch, and they ask what the server said', async () => {
    const { GUIDE_TOPICS } = await import('../src/content/guide');
    const sections = GUIDE_TOPICS.flatMap((t) => t.sections.map((s) => ({ at: `${t.id}/${s.id}`, needs: s.needs, text: [s.title, ...s.items].join(' ') })));
    const about = sections.filter((s) => /آخر ظهور|خصوصية الشات|قسم «الخصوصية»/.test(s.text));
    assert.deepEqual(about.map((s) => [s.at, s.needs]), [['matin-chat/privacy', 'chat-privacy'], ['account/chat-privacy', 'chat-privacy']]);
    assert.ok(read('src/components/guide/GuideModal.tsx').includes('const privacy = useChatPrivacyShown();'));
    // Shown to every player today
    assert.ok(sections.some((s) => s.at === 'matin-chat/typing' && !s.needs && s.text.includes('يكتب الآن وإشعار القراءة')));
    assert.ok(sections.some((s) => s.at === 'matin-chat/group-settings' && s.needs === 'groups' && s.text.includes('الوضع البطيء')));
  });
  test('the deletion page says the same about what goes and what stays', () => {
    const del = read('public/delete-account.html');
    for (const text of ['ختمتك، ومحادثاتك مع أصدقائك بما فيها من صور ورسائل صوتية، ورسائلك في المجموعات وصورها ورسائلها الصوتية<span data-chat-privacy hidden>، ووقت آخر ظهورك</span>', 'وإعدادات الورد اليومي محفوظة مع اسمك المعروض', 'وبلاغاتك عن الأسئلة دون معرّفك', 'its reports about questions stay without its ID']) assert.ok(del.includes(text), text);
  });
  test('each promise about deleting is what the code does', () => {
    // The times of last seen: a daily job. The attempts to sign in: after some wrong ones only, so no hour is promised
    assert.ok((JSON.parse(read('vercel.json')).crons as { path: string; schedule: string }[]).some((c) => c.path.endsWith('job=cleanup-deleted') && c.schedule === '0 2 * * *'));
    assert.match(read('api/notifications.ts'), /purgeOldPresence\(supabaseAdmin\)/);
    assert.match(read('api/_lib/loginThrottle.ts'), /cleanupChance \?\? 0\.05/);
    // The daily reading is saved under the display name, and the deletion never goes by a name. If this changes, so do the texts
    assert.match(read('src/components/UserWirdModal.tsx'), /userId \|\| localStorage\.getItem\('player_name'\) \|\| localStorage\.getItem\('quran_player_name'\)/);
    assert.doesNotMatch(read('src/pages/MushafPage.tsx').split('<UserWirdModal')[1].split('/>')[0], /userId=/);
    for (const [, src] of both('privacy')) assert.ok(src.includes('إعدادات الورد اليومي فمحفوظة مع اسمك المعروض، فقد تبقى') && src.includes('من وقت إلى آخر، لا في موعد ثابت'));
  });
  test('the terms: the slow mode, and nobody is bothered for being online', () => {
    for (const [, src] of both('terms')) assert.ok(src.includes('"الوضع البطيء" فينتظر العضو مدة بين رسالة وأخرى') && src.includes('لا تضايق لاعباً لأنه قرأ رسالتك ولم يرد'));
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
      assert.ok(src.includes('آخر تحديث: 2 يناير 2027'));
      assert.ok(src.includes('يمكنك الإبلاغ عن أي لاعب أو حظره من ملفه الشخصي. تراجع الإدارة البلاغات، ويحق لها اتخاذ الإجراء المناسب على الحسابات المخالفة، من تعديل الاسم إلى حظر الحساب.'));
    });
  }
});

describe('legal-text: the groups in the other texts', () => {
  test('the prohibited content is the same list in the window and the page', () => {
    const list = (src: string, from: string) => { const s = src.slice(src.indexOf(from)); return [...s.slice(0, s.indexOf('</ul>')).matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]); };
    const [win, pg] = [list(SOURCES.terms.window, 'title="المحتوى المحظور"'), list(SOURCES.terms.page, '٦. المحتوى المحظور')];
    assert.equal(win.length, 7);
    assert.deepEqual(pg, win);
  });
  test('a link lets in at once or after approval, in every text, and who was removed needs approval for 90 days', () => {
    const guide = read('src/components/chat/GroupGuide.tsx');
    for (const src of [SOURCES.privacy.window, SOURCES.privacy.page, SOURCES.terms.window, SOURCES.terms.page, guide]) {
      assert.ok(src.includes('ينضم فوراً، أو يرسل طلباً ينتظر موافقة القائد أو أحد المشرفين، بحسب ما اختارته المجموعة. ومن أُزيل من المجموعة يحتاج موافقة في كل الأحوال خلال 90 يوماً من إزالته.'));
    }
    assert.match(page, /join at once, or send a request[^<]*for 90 days after the removal/);
    // Who left or was removed is forgotten after 90 days, so nothing here is for always
    for (const f of ['GroupLinks', 'ChatSettings']) assert.doesNotMatch(read(`src/components/chat/${f}.tsx`), /دائماً/);
  });
  test('the English tab has the 18 paragraphs of the groups', () => {
    const en = page.slice(page.indexOf('<div id="tab-en-policy"'));
    for (const t of ['Groups', 'Group Messages', 'Who Can Add You to a Group', 'Group Invitation Link', 'Who Sees Groups and Their Messages', 'The Leader and Admins of a Group', 'Polls in Groups', 'Challenge Cards',
      'Reporting in Groups', 'What the Admins of Mateen See of Groups', 'Word Filter in Groups', 'Group Notifications', 'Blocking in Chats and Groups', 'Groups When an Account Is Deleted',
      'How Long Group Messages Are Kept', 'Deleting Messages in Groups', 'How Long Group Reports Are Kept', 'How Long Other Group Data Is Kept']) assert.equal(en.split(`<li><strong>${t}:</strong>`).length, 2, t);
  });
});

describe('legal-text: the images of the chat', () => {
  const en = page.slice(page.indexOf('<div id="tab-en-policy"'));
  const num = (p: string, re: RegExp) => Number(re.exec(read(p))![1]);
  test('the times are those of SQL 52 and of the code, in both languages and in the guides', async () => {
    const sql = read('supabase/hotfix/52-chat-images.sql');
    const days = Number(/i\.created_at < now\(\) - interval '(\d+) days'/.exec(sql)![1]);
    const hours = Number(/m\.deleted_at < now\(\) - interval '(\d+) hours'/.exec(sql)![1]);
    const months = num('api/_lib/chatSafety.ts', /REPORT_COPY_MONTHS = (\d+)/);
    const usage = num('api/_lib/chatImageCleanup.ts', /USAGE_KEEP_DAYS = (\d+)/);
    for (const [, src] of both('privacy')) {
      for (const t of [`لا تظهر الصورة بعد ${days} يوماً`, `ملفها في التنظيف اليومي بعد ${hours} ساعة`, `تُحذف النسخة بعد ${months} أشهر من مراجعة البلاغ`, `عدد الصور اليومي بعد ${usage} يوماً`]) assert.ok(src.includes(t), t);
    }
    for (const t of [`no longer shown ${days} days after`, `daily cleanup after ${hours} hours`, `deleted ${months} months after`, `number of images is deleted after ${usage} days`]) assert.ok(en.includes(t), t);
    const { FRIENDS_GUIDE } = await import('../src/content/guide/friends.ts');
    const section = FRIENDS_GUIDE.sections.find((s) => s.id === 'images')!;
    assert.equal(section.needs, 'chat-images');
    const guides = [section.items.join(' '), read('src/components/chat/GroupGuide.tsx')];
    for (const g of guides) { assert.ok(g.includes(`بعد ${days} يوماً من إرسالها`)); assert.ok(g.includes(`ملفها بعد ${hours} ساعة`)); }
    assert.ok(guides[0].includes(`${num('api/_lib/chatImages.ts', /perDay: (\d+), groupPerDay/)} صورة في اليوم`));
  });
  test('who stores them is named; never called end-to-end; no text says that messaging is text only', () => {
    for (const src of [SOURCES.privacy.window, SOURCES.privacy.page, en]) { assert.ok(src.includes('Backblaze B2')); assert.doesNotMatch(src, /المراسلة نصية|text only/); }
    for (const [, src] of both('privacy')) assert.ok(src.includes('وهي ليست مشفّرة من طرف إلى طرف'));
    for (const t of ['Chat Images', 'Who Sees Chat Images', 'Stopping Images', 'Reporting an Image', 'How Long Images Are Kept']) assert.equal(en.split(`<li><strong>${t}:</strong>`).length, 2, t);
  });
  test('the app for 13 and over, the chat by one question whose "no" only the administration changes, in the policy and the terms; the exploitation of children', async () => {
    for (const src of [...both('privacy'), ...both('terms')].map(([, x]) => x)) { for (const t of ['موجّه لمن عمره 13 سنة أو أكثر', 'المُبلَّغ عنها', 'إلا من الإدارة']) assert.ok(src.includes(t), t); assert.doesNotMatch(src, /لكل الأعمار|لا يسأل التطبيق عن عمر/); assert.match(src, /استغلال لطفل|يستغل الأطفال/); }
    for (const t of ['for those aged 13 or older', 'asked once whether they are 13 or older', 'If a child under 13 created an account', 'your approximate location', 'We do not ask for a date of birth', 'only the admins can change the answer', 'turn off the chat, the groups, the images and the voice messages', 'recommend that parents supervise']) assert.ok(en.includes(t), t); assert.ok(!en.includes('aged 13 and over'));
    for (const [, src] of both('privacy')) assert.ok(src.includes('لذلك نوصي الأهل بالإشراف على استخدام أبنائهم'));
    const { FRIENDS_GUIDE } = await import('../src/content/guide/friends.ts');
    for (const g of [FRIENDS_GUIDE.sections.find((s) => s.id === 'images')!.items.join(' '), read('src/components/chat/GroupGuide.tsx')]) { assert.match(g, /لمن عمره 13 سنة أو أكثر/); assert.match(g, /«تم حذف الصورة»|"تم حذف الصورة"/); }
  });
});

describe('legal-text: the voice messages', () => {
  const en = page.slice(page.indexOf('<div id="tab-en-policy"'));
  const num = (p: string, re: RegExp) => Number(re.exec(read(p))![1]);
  const days = num('api/_lib/chat.ts', /CHAT_RETENTION_DAYS = (\d+)/);
  const hours = num('api/_lib/chatSafety.ts', /DELETED_KEEP_HOURS = (\d+)/);
  const months = num('api/_lib/chatSafety.ts', /REPORT_COPY_MONTHS = (\d+)/);
  const usage = num('api/_lib/chatImageCleanup.ts', /USAGE_KEEP_DAYS = (\d+)/);
  const late = num('api/_lib/scheduledDeletion.ts', /DELETION_DELAY_MAX_DAYS = (\d+)/);
  const seconds = Number(/VOICE_MAX_MS = ([\d_]+)/.exec(read('src/lib/chatVoice.ts'))![1].replace('_', ''));
  const line = (src: string, title: string) => { const s = src.slice(src.indexOf(title)); return s.slice(0, s.indexOf('</')+ s.slice(s.indexOf('</') + 2).search(/<\/(p|li)>/) + 2); };
  test('the times are those of the code and of the SQL, in both languages', () => {
    assert.equal(num('api/_lib/chatSafety.ts', /CHILD_COPY_MONTHS = (\d+)/), 12);
    const purge = read('supabase/hotfix/63-child-year.sql');
    assert.match(purge, /'child_danger' and r\.status = 'reviewed'\s+then r\.created_at < now\(\) - interval '1 year'\s+else r\.reviewed_at < now\(\) - interval '6 months'/);
    assert.match(purge, /delete from public\.group_reports r where r\.reviewed_at < now\(\) - interval '12 months'/);
    for (const [, src] of both('privacy')) {
      const kept = line(src, 'مدة حفظ الرسائل الصوتية وحذفها:'); const copies = line(src, 'مدة حفظ نسخ الصور والرسائل الصوتية'); const group = line(src, 'بلاغات المجموعات بعد حذف الحساب:');
      for (const t of [`بعد ${days} يوماً من إرسالها`, `بعد ${hours} ساعة`, `العدد اليومي بعد ${usage} يوماً`]) assert.ok(kept.includes(t), t);
      for (const t of [`بعد ${months} أشهر من مراجعة البلاغ`, 'سنة من تاريخ البلاغ', '400 يوم']) assert.ok(copies.includes(t), t);
      for (const t of ['دون معرّفك', `بعد ${months} أشهر من مراجعة البلاغ`, 'بعد سنة من مراجعته', 'حتى يُراجع']) assert.ok(group.includes(t), t);
      assert.ok(src.includes(`حتى ${late} يوماً`) && src.includes('سنة على الأكثر من تاريخ البلاغ') && src.includes('نوقف الاثنتين معاً'));
    }
    for (const t of [`no longer shown ${days} days`, `after ${hours} hours`, `daily count is deleted after ${usage} days`, `up to ${late} days`, `deleted ${months} months after the report is reviewed`, 'one year from the date of the report', 'one year at most', 'about 400 days', 'we stop both together']) assert.ok(en.includes(t), t);
    assert.equal(seconds, 60000);
    for (const t of ['حتى 60 ثانية', 'up to 60 seconds']) assert.ok(page.includes(t), t);
  });
  test('a report of a group stays without the number of a deleted account, and the copies of its messages go with it: SQL 47', () => {
    const sql = read('supabase/hotfix/47-groups-safety.sql');
    for (const c of ['reporter_id ', 'reported_id ']) assert.match(sql, new RegExp(`${c}\\s*integer\\s+REFERENCES public\\.players\\(id\\) ON DELETE SET NULL`));
    assert.match(sql, /report_id\s+uuid[^\n]+\n[^\n]+\n\s+sender_id\s+integer\s+NOT NULL REFERENCES public\.players\(id\) ON DELETE CASCADE/);
  });
  test('the deletion page says what stays, in both languages', () => {
    const del = read('public/delete-account.html');
    for (const t of ['ما قد يبقى لسلامة الأطفال:', 'بلاغات المجموعات:', `حتى ${late} يوماً`, 'What May Stay to Protect Children:', 'Group Reports:', `up to ${late} days`]) assert.ok(del.includes(t), t);
  });
  test('the guide: its numbers are those of the code, and nothing tells of the voice while it is hidden', async () => {
    const { GUIDE_TOPICS } = await import('../src/content/guide');
    const limit = (name: string) => num('api/_lib/chatVoice.ts', new RegExp(`VOICE_SEND_LIMITS = [^\\n]*\\b${name}: (\\d+)`));
    const about = GUIDE_TOPICS.flatMap((t) => t.sections.map((s) => ({ at: `${t.id}/${s.id}`, needs: s.needs, text: [s.title, ...s.items].join(' ') }))).filter((s) => /رسال(?:ة|تك|ئل) صوتية|الرسائل الصوتية|الميكروفون بجانب/.test(s.text));
    assert.deepEqual(about.map((s) => [s.at, s.needs]), [['matin-chat/voice', 'chat-voice'], ['matin-chat/group-voice', 'group-voice']]);
    for (const s of about) assert.ok(s.text.includes('قد يتوقف إرسال الرسائل الصوتية مؤقتاً إذا وصل التطبيق إلى حده اليومي.'), s.at);
    assert.ok(limit('appPerDay') > 0); assert.equal(limit('accountHours'), 24);
    for (const t of [`${limit('perDay')} رسالة صوتية في اليوم`, `بعد ${days} يوماً من إرسالها`]) assert.ok(about[0].text.includes(t), t);
    assert.ok(about[1].text.includes(`للمجموعة ${limit('groupPerDay')} رسالة`));
    const modal = read('src/components/guide/GuideModal.tsx');
    for (const t of ['const voice = useChatVoice();', "'chat-voice': voice", "'group-voice': groups && voice"]) assert.ok(modal.includes(t), t);
  });
  test('the age question and the terms name the voice with the images, "if available": they are read before the server says what is shown', () => {
    const shown = 'والصور والرسائل الصوتية إن كانت متاحة';
    for (const p of ['src/components/chat/AgeGate.tsx', 'api/_lib/chatAge.ts']) assert.ok(read(p).includes(shown), p);
    assert.match(read('src/components/chat/AgeGate.tsx'), /نسألك مرة واحدة/);
    for (const [, src] of both('terms')) {
      for (const t of [shown, 'وعن الصور والرسائل الصوتية التي ترسلها', 'ما يحق لك إرساله من صورة أو رسالة صوتية', 'ومنه الصور والرسائل الصوتية:', 'ولا يفحص الصور ولا الرسائل الصوتية', 'وحذف الصورة أو الرسالة الصوتية المُبلَّغ عنها، وإيقاف إرسال الصور والرسائل الصوتية', 'صورة أو رسالة صوتية فيها استغلال لطفل']) assert.ok(src.includes(t), t);
    }
  });
});

describe('legal-text: numbering', () => {
  const PRIVACY = ['مقدمة ونبذة عن التطبيق', 'المعلومات والبيانات التي نجمعها', 'أذونات الجهاز المطلوبة',
    'ما لا نطلبه ولا نصل إليه مطلقاً', 'كيف نستخدم المعلومات؟', 'مشاركة البيانات والإعلانات', 'حذف الحساب والبيانات',
    'أمان وحماية البيانات', 'خصوصية الأطفال وسياسة العائلة', 'حقوقك', 'تغييرات السياسة', 'التواصل مع المطور'];
  const TERMS = ['قدسية المحتوى', 'الحسابات والأسماء اللائقة', 'اللعب النزيه وقواعد التنافس (Fair Play)',
    'السلوك داخل الغرف', 'المراسلة والمجموعات', 'المحتوى المحظور', 'الإبلاغ والحظر والإيقاف', 'حقوق الملكية الفكرية', 'إخلاء المسؤولية وتوافر الخدمة', 'إنهاء الحساب', 'تحديث الشروط'];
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
  test('terms: 11 sections, numbered in order, same in window and page', () => check('terms', TERMS));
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
      '<strong>Last Updated:</strong> January 2, 2027',
      'Stored in encrypted form to protect your account',
      'may process the audio through Google servers depending on your device. In this challenge we do not record or store your voice, and it does not reach our servers.',
      'We do not sell or rent user data, and we do not share it with marketing parties.',
      '<strong>Google Firebase:</strong> Sending notifications (FCM) and aggregated usage statistics to improve the app (Analytics).',
      'Your name, points, and cups are visible to other players on the leaderboard and in rooms.',
      '<strong>Device ID and IP Address:</strong>', '<strong>Friends & Notifications:</strong>', '<strong>Notification Token:</strong>',
      '<strong>Room Answers & Interactions:</strong>', '<strong>Usage Statistics:</strong>',
      'Prayer times are worked out from the city you choose yourself from a list; we do not use GPS for them.',
      'We do not send it to our servers, keep it or share it with anyone',
      'We keep the last 20 results in each surah and the numbers of the last 15 days, and delete older ones when you next play or read.',
      '<li>Send the notifications you asked for.</li>',
      'We keep your data as long as your account exists.',
      'We therefore recommend that parents supervise their children\'s use of the app.',
      'If the recipient has stopped messaging with you, your messages are saved but do not reach them, and they are deleted with the other messages after 60 days.',
      'It has no public chat and no public list of groups: messaging is between friends, inside groups, and between the player and the admins. It is text, with images and voice messages between friends and inside groups if they are available.',
      'it does not stop the message, may not catch every word and does not check images',
      '7. Your Rights</h3>', '8. Changes to This Policy</h3>', '9. Developer Contact</h3>',
    ]) assert.ok(en.includes(t), t);
  });

  test('section 8 of the Arabic privacy reads correctly', () => {
    for (const [, src] of both('privacy')) assert.ok(src.includes('نطبّق اتصالاً مشفّراً لضمان سرية البيانات'));
  });
});
