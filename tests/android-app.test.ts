/**
 * The Android app (1.0.5): the back button, a pressed notification, sharing and saving pictures.
 *   node --import tsx --experimental-test-module-mocks --test tests/android-app.test.ts
 */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { installAndroidShare, savePicture, watchNotificationOpens } from '../src/lib/androidApp.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const java = read('android/app/src/main/java/com/mateen/game/MainActivity.java');
const g = globalThis as any;
g.FileReader = class { result = ''; onload?: () => void; readAsDataURL(f: Blob) { void f.arrayBuffer().then((b) => { this.result = `data:image/png;base64,${Buffer.from(b).toString('base64')}`; this.onload?.(); }); } };
const setBridge = (AndroidBridge?: any) => { g.window = Object.assign(new EventTarget(), { AndroidBridge }); };
afterEach(() => { delete g.window; });

describe('the back button', () => {
  const script = java.match(/runInPage\("(\(function\(\)\{.*?\}\)\(\))"/)![1];
  const press = (state: any) => { let went = 0; const answer = runInNewContext(script, { history: { state, back: () => { went += 1; } } }); return [answer, went]; };
  test('a layer is taken off, and only the bare home screen leaves the app', () => {
    assert.deepEqual(press({ layer: 2 }), [1, 1]);
    assert.deepEqual(press({ layer: 1 }), [1, 1]);
    assert.deepEqual(press({ layer: 0 }), [0, 0]);
    assert.deepEqual(press(null), [0, 0]);
    assert.match(java, /if \(!"1"\.equals\(answer\)\) moveTaskToBack\(true\);/);
  });
});

describe('a pressed notification', () => {
  test('its place opens once, at the start and from the background', async () => {
    let route = '/chat/5';
    setBridge({ takeNotificationRoute: () => { const r = route; route = ''; return r; } });
    const opened: string[] = [];
    const stop = watchNotificationOpens((r) => opened.push(r));
    assert.deepEqual(opened, []); // the listeners of the addresses come first
    await new Promise((r) => setTimeout(r, 5));
    g.window.dispatchEvent(new Event('androidNotificationOpened'));
    assert.deepEqual(opened, ['/chat/5']);
    route = '/friends';
    g.window.dispatchEvent(new Event('androidNotificationOpened'));
    assert.deepEqual(opened, ['/chat/5', '/friends']);
    stop();
    route = '/week';
    g.window.dispatchEvent(new Event('androidNotificationOpened'));
    assert.equal(opened.length, 2);
  });
  test('the app before 1.0.5, and a browser', async () => {
    setBridge();
    const stop = watchNotificationOpens(() => assert.fail());
    await new Promise((r) => setTimeout(r, 5));
    stop();
  });
  test('the keys are those the server sends, and the recent apps list does not open it again', () => {
    assert.match(java, /"route", "target_url", "relative_url"/);
    assert.match(read('api/_lib/broadcastNotification.ts'), /route: String\(/);
    assert.match(java, /FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY/);
  });
});

describe('sharing', () => {
  test('a picture with its words, and a link that is not written twice', async () => {
    const calls: any[] = [];
    setBridge({ share: (...a: any[]) => { calls.push(a); return true; } });
    const nav: any = {};
    installAndroidShare(nav);
    const file = new File(['abc'], 'matin-week.png', { type: 'image/png' });
    assert.equal(nav.canShare({ files: [file] }), true);
    assert.equal(nav.canShare({ files: [new File(['a'], 'a.pdf', { type: 'application/pdf' })] }), false);
    await nav.share({ text: 'نص', files: [file] });
    await nav.share({ text: 'انظر https://a.b', url: 'https://a.b' });
    await nav.share({ text: 'انظر', url: 'https://a.b' });
    assert.deepEqual(calls, [['نص', 'YWJj', 'matin-week.png'], ['انظر https://a.b', '', ''], ['انظر\nhttps://a.b', '', '']]);
  });
  test('what the browser has stays as it is', () => {
    const own = () => {};
    setBridge({ share: () => true });
    const nav: any = { share: own };
    installAndroidShare(nav);
    assert.equal(nav.share, own);
    setBridge();
    const other: any = {};
    installAndroidShare(other);
    assert.equal(other.share, undefined);
  });
  test('saving: the gallery, else the share sheet, else a download', () => {
    setBridge({ saveImage: () => true });
    assert.equal(savePicture('data:image/png;base64,AA', 'a.png'), 'gallery');
    setBridge({ saveImage: () => false, share: () => true });
    assert.equal(savePicture('data:image/png;base64,AA', 'a.png'), 'shared');
    setBridge();
    let clicked = 0;
    g.document = { createElement: () => ({ click: () => { clicked += 1; } }) };
    assert.equal(savePicture('data:image/png;base64,AA', 'a.png'), 'downloaded');
    assert.equal(clicked, 1);
    delete g.document;
  });
});

test('the Android app never opens the window that asks for an email', () => {
  assert.match(read('src/routes/AppRouter.tsx'), /onOpenDownloadApp=\{app\.isNativeApp \? undefined :/);
  assert.match(read('src/components/common/GlobalOverlays.tsx'), /isOpen=\{app\.showGooglePlayModal && !app\.isNativeApp/);
  assert.match(read('src/pages/HomePage.tsx'), /\{!isNativeApp && \(\s*<div[^>]*>\s*<GooglePlayButton/);
});
