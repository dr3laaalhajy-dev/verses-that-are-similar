/**
 * npm run dev:test:https: the same checks as dev:test, https and a key for the other devices, and nothing changed without it.
 * No env file is read, and no service is asked.
 *   node --import tsx --test tests/dev-test-https.test.ts
 */
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gate, isPortBusy, lanAddress, makeCertificate, viteHttps } from '../scripts/dev-test/https.mjs';

const ROOT = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const ip = (address: string, internal = false) => [{ address, family: 'IPv4', internal }] as any;

describe('the address and the certificate', () => {
  test('the Wi-Fi before a VPN, and nothing without a network', () => {
    assert.equal(lanAddress({ lo0: ip('127.0.0.1', true), utun3: ip('10.8.0.2'), en0: ip('192.168.1.7') }), '192.168.1.7');
    assert.equal(lanAddress({ lo0: ip('127.0.0.1', true) }), undefined);
  });
  test('for this address and localhost, two days, and deleted after', () => {
    const c = makeCertificate('192.168.1.7'); const cert = new X509Certificate(readFileSync(join(c.dir, 'cert.pem')));
    assert.ok(cert.checkIP('192.168.1.7') && cert.checkHost('localhost')); assert.ok(Date.parse(cert.validTo) - Date.now() < 3 * 86_400_000); assert.match(c.key, /^[0-9a-f]{8}$/);
    assert.equal(viteHttps(c.dir, c.key).server.hmr, false); assert.throws(() => viteHttps(c.dir, undefined)); c.remove(); assert.equal(existsSync(c.dir), false);
  });
  test('a server that is already there is seen, on either localhost', async () => {
    for (const host of ['127.0.0.1', '::1']) {
      const s = createServer(); await new Promise<void>((r) => s.listen(0, host, r)); const { port } = s.address() as any;
      assert.equal(await isPortBusy(port), true); await new Promise((r) => s.close(r)); assert.equal(await isPortBusy(port), false);
    }
  });
});

test('another device enters with the key, once; this computer needs none', () => {
  const ask = (remoteAddress: string, url: string, cookie?: string) => {
    let out: any = 'in'; gate('ab12cd34')({ socket: { remoteAddress }, url, headers: { cookie } }, { writeHead: (status: number, headers: any) => { out = { status, headers }; }, end() {} }, () => { out = 'in'; }); return out;
  };
  for (const url of ['/', '/api/friends', '/src/main.tsx', '/ab12cd3', '/ab12cd34x', '/?ab12cd34']) assert.equal(ask('192.168.1.9', url).status, 403, url);
  const first = ask('192.168.1.9', '/ab12cd34'); assert.deepEqual([first.status, first.headers.Location], [302, '/']);
  const cookie = first.headers['Set-Cookie']; assert.match(cookie, /HttpOnly; Secure/);
  assert.equal(ask('192.168.1.9', '/api/friends', `a=b; ${cookie.split(';')[0]}`), 'in'); assert.equal(ask('192.168.1.9', '/', 'matin_trial=ab12cd35').status, 403);
  for (const here of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(ask(here, '/'), 'in');
});

describe('the same checks, and nothing changed without it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'matin-https-test-')); after(() => rmSync(dir, { recursive: true, force: true }));
  test('refused before any server or certificate: no env file, or one of production', () => {
    mkdirSync(join(dir, 'scripts')); copyFileSync(join(ROOT, 'scripts/dev-test.mjs'), join(dir, 'scripts/dev-test.mjs')); cpSync(join(ROOT, 'scripts/dev-test'), join(dir, 'scripts/dev-test'), { recursive: true }); symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    const run = () => spawnSync(process.execPath, [join(dir, 'scripts/dev-test.mjs'), '--https'], { encoding: 'utf8', timeout: 20_000 });
    const none = run(); assert.equal(none.status, 1); assert.match(none.stderr, /\.env\.test\.local غير موجود/);
    writeFileSync(join(dir, '.env.test.local'), 'MATIN_TEST_PROJECT_REF=hexxbopfvbuliakufejj\nSUPABASE_URL=https://hexxbopfvbuliakufejj.supabase.co\n');
    const production = run(); assert.equal(production.status, 1); assert.ok(!production.stdout.includes('https://'));
  });
  test('the certificate is only after the checks, and Vite asks for it only in this run', () => {
    const script = read('scripts/dev-test.mjs'); assert.ok(script.indexOf('checkTestEnv(vars') < script.indexOf('if (https) {') && script.indexOf('process.exit(0)') < script.indexOf('if (https) {'));
    assert.ok(script.includes("'--host', https ? '0.0.0.0' : 'localhost'"));
    assert.match(read('vite.config.ts'), /const HTTPS_DIR = DEV_TEST \? process\.env\.MATIN_DEV_HTTPS_DIR : undefined;/);
    assert.equal(JSON.parse(read('package.json')).scripts['dev:test'], 'node scripts/dev-test.mjs');
  });
});
