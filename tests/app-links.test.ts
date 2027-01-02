/**
 * Links that leave the app, and what the Android app lacks.
 *   node --import tsx --experimental-test-module-mocks --test tests/app-links.test.ts
 */
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let native = false;
mock.module('@capacitor/core', { namedExports: { Capacitor: { isNativePlatform: () => native } } });
(globalThis as any).window = { location: { origin: 'https://localhost' } };
const { publicOrigin } = await import('../src/lib/publicOrigin.ts');
const { NATIVE_API_ORIGIN } = await import('../src/lib/playerSession.ts');
const { HELP_VIDEOS, videoFile } = await import('../src/content/help/videos.ts');
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a shared link names the site from the Android app, and the page\'s own site elsewhere', () => {
  native = true;
  assert.equal(publicOrigin(), NATIVE_API_ORIGIN);
  native = false;
  assert.equal(publicOrigin(), 'https://localhost');
});
test('no placeholder address, and no certificate shares the address of the page', () => {
  for (const file of ['src/pages/HomePage.tsx', 'src/components/CertificateModal.tsx', 'src/components/ChallengeCertificate.tsx']) {
    assert.ok(read(file).includes('url: publicOrigin()'), file);
    assert.doesNotMatch(read(file), /your-app-url|url: window\.location\.href/, file);
  }
});
test('the Android app plays the help videos from the site, and does not pack them', () => {
  native = true;
  assert.equal(videoFile(HELP_VIDEOS[0]), `${NATIVE_API_ORIGIN}/help-videos/${HELP_VIDEOS[0].id}.mp4`);
  native = false;
  assert.equal(videoFile(HELP_VIDEOS[0]), `/help-videos/${HELP_VIDEOS[0].id}.mp4`);
  assert.match(JSON.parse(read('package.json')).scripts['android:sync'], /assets\/public\/help-videos\/\*\.mp4/);
});
test('the microphone button says so where speech is not recognized', () => {
  assert.match(read('src/hooks/useSpeechRecognition.ts'), /onStoppedRef\.current\?\.\('unavailable'\)/);
});
