/** The inner pages of the settings by their address: asked by a notification, kept until the settings show, taken once. */
import { before, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let R: typeof import('../src/lib/settingsRoute.ts');
const target = new EventTarget();
const go = (route: string) => target.dispatchEvent(Object.assign(new Event('app_navigate'), { detail: { route } }));
before(async () => {
  const g = globalThis as any;
  g.window = Object.assign(target, { location: { pathname: '/settings', search: '?page=profile' } });
  g.document = {};
  R = await import('../src/lib/settingsRoute.ts');
});

it('a reload stays on the page of the address', () => {
  assert.equal(R.takeSettingsPage(), 'profile');
  assert.equal(R.takeSettingsPage(), null);
});
it('"بلاغاتي" outlives the "/settings" that opening the settings writes, and is taken once', () => {
  go('/settings?page=myReports');
  go('/settings');
  assert.equal(R.takeSettingsPage(), 'myReports');
  assert.equal(R.takeSettingsPage(), null);
});
it('settings already open are told; another place forgets the page', () => {
  let told = 0;
  const stop = R.onSettingsPageAsked(() => { told += 1; });
  go('/settings?page=admin&section=lost-streaks');
  stop();
  assert.deepEqual([told, R.takeSettingsPage()], [1, 'admin']);
  go('/settings?page=avatar');
  go('/leaderboard');
  assert.equal(R.takeSettingsPage(), null);
});
it('every inner page has an address that leads back to it, and no other does', () => {
  for (const page of R.SETTINGS_ROUTE_PAGES) assert.equal(R.settingsPageOf(R.settingsAddress(page)), page);
  assert.deepEqual(['/settings', '/settings?page=support', '/settings?page=x', '/mushaf?page=2'].map(R.settingsPageOf), [null, null, null, null]);
  const type = /export type SettingsPageId = ([^;]+);/.exec(read('src/components/Settings/SettingsMenu.tsx'))![1];
  assert.deepEqual([...type.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((p) => p !== 'main').sort(), [...R.SETTINGS_ROUTE_PAGES].sort());
});
it('the list of the admin offers only pages that exist', () => {
  const offered = [...read('src/components/Admin/NotificationAdmin.tsx').matchAll(/value: '(\/settings\?[^']+)'/g)].map((m) => m[1]);
  assert.equal(offered.length, 9);
  for (const route of offered) assert.ok(R.settingsPageOf(route), route);
});
