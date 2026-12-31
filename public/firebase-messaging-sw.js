// ==============================================================================
// Service Worker للإشعارات الخارجية في الخلفية (Background FCM Push Notifications)
// تطبيق متين - لعلوم ومتشابهات القرآن الكريم
// ==============================================================================

// ==============================================================================
// الضغط على الإشعار: يفتح المكان المطلوب داخل التطبيق.
// يجب أن يبقى قبل importScripts: مكتبة Firebase تسجّل مستمعها الخاص للضغط وتوقف ما بعده
// (stopImmediatePropagation)، ثم ترسل للصفحة رسالة لا تحمل المكان.
// ==============================================================================

/** مدة انتظار رد الصفحة المفتوحة قبل فتح العنوان فيها مباشرة */
const PAGE_ANSWER_MS = 3000;

/** المسار داخل التطبيق فقط. الرابط الخارجي يفتح الرئيسية (الجرس داخل التطبيق هو من يفتحه). */
function routeOfNotification(notification) {
  const all = notification.data || {};
  // الإشعار الذي عرضته Firebase يحمل بياناته داخل FCM_MSG
  const data = (all.FCM_MSG && all.FCM_MSG.data) || all;
  const inside = [data.route, data.target_url, data.relative_url].find((r) => typeof r === 'string' && r.trim());
  const asked = String(inside || data.url || data.link || '/').trim();
  try {
    const parsed = new URL(asked, self.location.origin);
    // الاسم في الرابط الكامل قد يكون اسم نسخة النشر لا اسم الموقع، فيؤخذ منه المسار إن لم يوجد غيره
    if (inside && parsed.origin !== self.location.origin) return '/';
    return parsed.pathname + parsed.search + parsed.hash;
  } catch (e) {
    return '/';
  }
}

function askPage(client, route) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), PAGE_ANSWER_MS);
    channel.port1.onmessage = () => { clearTimeout(timer); resolve(true); };
    client.postMessage({ type: 'DEEP_LINK_NAVIGATE', url: route, route, data: { route } }, [channel.port2]);
  });
}

async function openRoute(route) {
  const fullUrl = new URL(route, self.location.origin).href;
  const windows = (await clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter((c) => new URL(c.url).origin === self.location.origin);
  const page = windows.find((c) => c.focused) || windows.find((c) => c.visibilityState === 'visible') || windows[0];
  if (!page) return clients.openWindow(fullUrl);
  let shown = page;
  try { shown = (await page.focus()) || page; } catch (e) { /* تبقى الرسالة */ }
  // صفحة مجمّدة، أو لم تكتمل بعد، أو من نسخة قديمة: لا ترد، فيُفتح العنوان فيها
  if (await askPage(shown, route)) return;
  try { await shown.navigate(fullUrl); } catch (e) { await clients.openWindow(fullUrl); }
}

self.addEventListener('notificationclick', (event) => {
  event.stopImmediatePropagation();
  event.notification.close();
  event.waitUntil(openRoute(routeOfNotification(event.notification)));
});

// النسخة الجديدة من هذا الملف تعمل فوراً، ولا تنتظر إغلاق كل الصفحات
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-messaging-compat.js');

// إعدادات مشروع Firebase (mateen-229f8)
const firebaseConfig = {
  apiKey: "AIzaSyAux6Fg_GonGCh0OBoyGG7GAFNjXBc8NEk",
  authDomain: "mateen-229f8.firebaseapp.com",
  projectId: "mateen-229f8",
  storageBucket: "mateen-229f8.firebasestorage.app",
  messagingSenderId: "454602577030",
  appId: "1:454602577030:web:551f014003683a63e92d07",
  measurementId: "G-LWSXDD71TM"
};

// تهيئة تطبيق Firebase داخل الـ Service Worker
if (firebase.apps.length === 0) {
  firebase.initializeApp(firebaseConfig);
}

const messaging = firebase.messaging();

// التعامل مع الإشعار عند وصوله والتطبيق في الخلفية أو مغلق
messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message:', payload);

  // إذا كان الإشعار يحتوي على كائن notification، فالمتصفح/نظام التشغيل يقوم بعرضه تلقائياً!
  // استدعاء showNotification هنا سيؤدي حتماً لظهور إشعار ثانٍ مكرر على شاشة القفل.
  if (payload.notification) {
    console.log('[firebase-messaging-sw.js] Notification payload handled automatically by browser/OS. Skipping duplicate showNotification.');
    return;
  }

  // يتم العرض اليدوي فقط إذا كانت الرسالة عبارة عن بيانات خالصة (Data-only message)
  const rawUrl = payload.data?.url || payload.data?.target_url || payload.fcmOptions?.link || '/';
  const fullUrl = (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))
    ? rawUrl
    : new URL(rawUrl, self.location.origin).href;

  let relativePath = payload.data?.relative_url || '';
  if (!relativePath || relativePath.startsWith('http')) {
    try {
      const parsed = new URL(fullUrl, self.location.origin);
      relativePath = parsed.pathname + parsed.search + parsed.hash;
    } catch (e) {
      relativePath = rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl;
    }
  }

  const notificationTitle = payload.data?.title || 'تطبيق متين';
  const notificationTag = payload.data?.tag || 'mateen-notification';
  const notificationOptions = {
    body: payload.data?.body || 'لديك تنبيه جديد من تطبيق متين',
    icon: '/logo.webp',
    badge: '/logo-mark.webp',
    dir: 'rtl',
    lang: 'ar',
    tag: notificationTag,
    renotify: false,
    vibrate: [200, 100, 200],
    data: {
      url: fullUrl,
      fullUrl: fullUrl,
      relative_url: relativePath,
      ...payload.data
    },
    actions: [
      { action: 'open_app', title: 'فتح التطبيق' }
    ]
  };

  return self.registration.showNotification(notificationTitle, notificationOptions);
});
