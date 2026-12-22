/**
 * Global modals & imperative dialog redesign tests.
 *   node --import tsx --test tests/global-modals-redesign.test.ts
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appAlert,
  appConfirm,
  resolveActiveAppDialog,
  subscribeAppDialogs,
  type AppDialogRequest,
} from '../src/lib/appDialog.ts';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('no native browser/Android alert or confirm in src', () => {
  test('zero alert(), confirm(), or prompt() calls remain under src/', () => {
    const srcRoot = fileURLToPath(new URL('../src', import.meta.url));
    const offenders: string[] = [];
    for (const file of walkTsFiles(srcRoot)) {
      const text = readFileSync(file, 'utf8');
      if (/(?:^|[^\w.])(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(text)) {
        offenders.push(file);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe('Settings-aligned modal & dialog UI', () => {
  test('GlobalModalWrapper drops old gradient header / pill and uses Settings palette without emoji', () => {
    const wrapper = read('../src/components/common/GlobalModalWrapper.tsx');
    assert.doesNotMatch(wrapper, /from-emerald-800 via-teal-800 to-amber-600/);
    assert.doesNotMatch(wrapper, />متين</);
    assert.doesNotMatch(wrapper, /-mt-9/);
    assert.doesNotMatch(wrapper, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u);
    assert.match(wrapper, /#181D21/);
    assert.match(wrapper, /#e7e0cc/);
    assert.match(wrapper, /#064e3b/);
    assert.match(wrapper, /#b91c1c/);
  });

  test('AppDialogHost mounts GlobalModalWrapper with zIndex < 100050 and zero emoji', () => {
    const host = read('../src/components/common/AppDialogHost.tsx');
    assert.match(host, /GlobalModalWrapper/);
    assert.match(host, /zIndex=\{100020\}/);
    assert.doesNotMatch(host, /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u);
  });

  test('GlobalOverlays aligns private room, tafsir, reconnection, and toast to Settings style', () => {
    const overlays = read('../src/components/common/GlobalOverlays.tsx');
    assert.doesNotMatch(overlays, /bg-orange-500 text-white/);
    assert.doesNotMatch(overlays, /bg-emerald-600\/95/);
    assert.doesNotMatch(overlays, /bg-red-600\/95/);
    assert.match(overlays, /dark:bg-\[#181D21\]/);
  });

  test('App.tsx mounts AppDialogHost at application root', () => {
    const appSrc = read('../src/App.tsx');
    assert.match(appSrc, /<AppDialogHost\s*\/>/);
  });
});

describe('appDialog queue behavior', () => {
  test('returns safely without hanging when no host / DOM is mounted', async () => {
    const confirmed = await appConfirm('تأكيد تجريبي');
    assert.equal(confirmed, false);
    await appAlert('تنبيه تجريبي');
  });

  test('queues requests in FIFO order and resolves each with user choice when host is subscribed', async () => {
    const fakeDoc = { createElement: () => ({}) };
    (globalThis as any).document = fakeDoc;

    const observed: Array<AppDialogRequest | null> = [];
    const unsubscribe = subscribeAppDialogs((req) => observed.push(req));

    try {
      const firstPromise = appConfirm('هل تريد المتابعة؟', { title: 'سؤال أول', tone: 'warning' });
      const secondPromise = appAlert('تم الحفظ', { tone: 'success' });

      assert.equal(observed.at(-1)?.message, 'هل تريد المتابعة؟');
      assert.equal(observed.at(-1)?.mode, 'confirm');

      resolveActiveAppDialog(true);
      assert.equal(await firstPromise, true);

      assert.equal(observed.at(-1)?.message, 'تم الحفظ');
      assert.equal(observed.at(-1)?.mode, 'alert');

      resolveActiveAppDialog(false);
      await secondPromise;
      assert.equal(observed.at(-1), null);
    } finally {
      unsubscribe();
      delete (globalThis as any).document;
    }
  });
});
