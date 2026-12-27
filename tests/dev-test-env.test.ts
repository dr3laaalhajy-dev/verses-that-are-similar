/**
 * Local matin-test run (npm run dev:test): the safety check refuses anything that points to
 * production and accepts a test project. All keys here are made-up test values.
 *   node --import tsx --experimental-test-module-mocks --test tests/dev-test-env.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkTestEnv, PROD_PROJECT_REF, ALLOWED_VARS } from '../scripts/dev-test/check-env.mjs';
import { IMAGES_ENV_FILE, IMAGES_VARS, checkImagesEnv } from '../scripts/dev-test/check-images-env.mjs';

const ROOT = join(import.meta.dirname, '..');
const TEST_REF = 'testprojectrefabcdef'; // made-up, 20 characters
const OTHER_REF = 'otherprojectrefxyz12';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = (payload: object) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.fake-signature-for-tests`;

function good(over: Record<string, string> = {}) {
  return {
    MATIN_TEST_PROJECT_REF: TEST_REF,
    SUPABASE_URL: `https://${TEST_REF}.supabase.co`,
    VITE_SUPABASE_URL: `https://${TEST_REF}.supabase.co/`,
    VITE_SUPABASE_ANON_KEY: fakeJwt({ iss: 'supabase', ref: TEST_REF, role: 'anon' }),
    SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ iss: 'supabase', ref: TEST_REF, role: 'service_role' }),
    JWT_SECRET: 'a-long-random-local-test-secret-0123456789',
    REQUIRE_PLAYER_TOKEN: '',
    CHAT_ENCRYPTION_KEY: 'ab'.repeat(32),
    ...over,
  };
}
const errorsOf = (vars: any, opts?: any) => checkTestEnv(vars, opts).errors.join('\n');

describe('accepts a test project', () => {
  test('a complete file for a made-up test ref is ok, no warnings', () => {
    const r = checkTestEnv(good());
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.ok, true);
    assert.equal(r.ref, TEST_REF);
  });
  test('new-format keys are accepted with a warning (their project cannot be read)', () => {
    const r = checkTestEnv(good({ VITE_SUPABASE_ANON_KEY: 'sb_publishable_testvalue', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_testvalue' }));
    assert.equal(r.ok, true);
    assert.equal(r.warnings.length, 2);
  });
  test('the chat key: missing is a warning, malformed or the production one is refused, and it is never shown', () => {
    assert.match(checkTestEnv(good({ CHAT_ENCRYPTION_KEY: '' })).warnings.join(), /CHAT_ENCRYPTION_KEY/);
    assert.equal(checkTestEnv(good({ CHAT_ENCRYPTION_KEY: '' })).ok, true);
    for (const [value, opts] of [['cd'.repeat(31), {}], ['ab'.repeat(32), { productionValues: ['ab'.repeat(32)] }]] as const) {
      const errors = errorsOf(good({ CHAT_ENCRYPTION_KEY: value }), opts);
      assert.match(errors, /CHAT_ENCRYPTION_KEY/);
      assert.ok(!errors.includes(value));
    }
  });
  test('JWT_SECRET empty is only a warning', () => {
    const r = checkTestEnv(good({ JWT_SECRET: '' }));
    assert.equal(r.ok, true);
    assert.match(r.warnings.join(), /JWT_SECRET/);
  });
});

describe('refuses production', () => {
  test('the production ref anywhere', () => {
    for (const [name, value] of [
      ['SUPABASE_URL', `https://${PROD_PROJECT_REF}.supabase.co`],
      ['VITE_SUPABASE_URL', `https://${PROD_PROJECT_REF}.supabase.co`],
      ['MATIN_TEST_PROJECT_REF', PROD_PROJECT_REF],
      ['JWT_SECRET', `x-${PROD_PROJECT_REF}-x`],
    ]) {
      const r = checkTestEnv(good({ [name]: value }));
      assert.equal(r.ok, false, name);
      assert.match(r.errors.join('\n'), new RegExp(PROD_PROJECT_REF), name);
    }
  });
  test('a production key (its JWT names the production project)', () => {
    const e = errorsOf(good({ SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ ref: PROD_PROJECT_REF, role: 'service_role' }) }));
    assert.match(e, /مفتاح مشروع الإنتاج/);
  });
  test('a key equal to one in the production env files on this computer', () => {
    const vars = good();
    const e = errorsOf(vars, { productionValues: [vars.SUPABASE_SERVICE_ROLE_KEY] });
    assert.match(e, /SUPABASE_SERVICE_ROLE_KEY هي نفسها/);
    const e2 = errorsOf(vars, { productionValues: [vars.JWT_SECRET] });
    assert.match(e2, /JWT_SECRET/);
  });
  test('the messages never contain a value', () => {
    const vars = good({ SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ ref: PROD_PROJECT_REF, role: 'service_role' }) });
    const r = checkTestEnv(vars, { productionValues: [vars.VITE_SUPABASE_ANON_KEY, vars.JWT_SECRET] });
    const text = [...r.errors, ...r.warnings].join('\n');
    for (const v of [vars.VITE_SUPABASE_ANON_KEY, vars.SUPABASE_SERVICE_ROLE_KEY, vars.JWT_SECRET]) assert.ok(!text.includes(v));
  });
});

describe('refuses anything that is not matin-test', () => {
  test('a URL of another project', () => {
    assert.match(errorsOf(good({ SUPABASE_URL: `https://${OTHER_REF}.supabase.co` })), /SUPABASE_URL لا يطابق/);
    assert.match(errorsOf(good({ VITE_SUPABASE_URL: 'https://example.com' })), /VITE_SUPABASE_URL لا يطابق/);
  });
  test('a key of another project', () => {
    assert.match(errorsOf(good({ VITE_SUPABASE_ANON_KEY: fakeJwt({ ref: OTHER_REF, role: 'anon' }) })), /ليس من مشروع matin-test/);
  });
  test('service_role in the browser variable, anon in the server variable', () => {
    assert.match(errorsOf(good({ VITE_SUPABASE_ANON_KEY: fakeJwt({ ref: TEST_REF, role: 'service_role' }) })), /ليس مفتاح anon/);
    assert.match(errorsOf(good({ VITE_SUPABASE_ANON_KEY: 'sb_secret_testvalue' })), /ليس مفتاح anon/);
    assert.match(errorsOf(good({ SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ ref: TEST_REF, role: 'anon' }) })), /ليس مفتاح service_role/);
  });
  test('missing values, a bad ref, an unknown key format, an extra variable', () => {
    assert.match(errorsOf(good({ SUPABASE_URL: '' })), /SUPABASE_URL فارغ/);
    assert.match(errorsOf(good({ MATIN_TEST_PROJECT_REF: 'Short' })), /20 حرفاً/);
    assert.match(errorsOf(good({ SUPABASE_SERVICE_ROLE_KEY: 'not-a-key' })), /صيغة مفتاح/);
    assert.match(errorsOf(good({ FIREBASE_PRIVATE_KEY: 'x' } as any)), /FIREBASE_PRIVATE_KEY غير مسموح/);
    assert.match(errorsOf(good({ DATABASE_URL: `postgresql://postgres.${OTHER_REF}:pw@host/db` } as any)), /مشروع Supabase آخر/);
  });
  test('an empty file is refused', () => {
    assert.equal(checkTestEnv({}).ok, false);
  });
});

describe('the trial bucket of the images, in its own file', () => {
  const b2 = { B2_S3_ENDPOINT: 's3.eu-central-003.backblazeb2.com', B2_BUCKET: 'made-up-test-1', B2_KEY_ID: 'made-up-key-id-0001', B2_APPLICATION_KEY: 'made-up-secret-0001' };
  const refused = (over: Record<string, string>, opts?: any) => checkImagesEnv({ ...b2, ...over }, opts).errors.join();
  test('the four variables and a bucket named test are ok', () => assert.deepEqual(checkImagesEnv(b2), { ok: true, errors: [] }));
  test('a bucket not named test is refused, also when test is only a part of a word', () => {
    for (const name of ['made-up-images', 'latest-images', 'testimages', 'made-up-production']) assert.match(refused({ B2_BUCKET: name }), /B2_BUCKET ليس حاوية تجربة/, name);
  });
  test('a missing variable, another variable, and a value of production are refused, and no value is shown', () => {
    for (const name of IMAGES_VARS) assert.match(refused({ [name]: ' ' }), new RegExp(`${name} فارغ`));
    assert.match(refused({ SUPABASE_URL: 'x' }), /SUPABASE_URL/);
    for (const name of ['B2_BUCKET', 'B2_KEY_ID', 'B2_APPLICATION_KEY'] as const) {
      const errors = refused({}, { productionValues: [b2[name]] });
      assert.match(errors, new RegExp(name));
      assert.ok(!errors.includes(b2[name]));
    }
  });
  test('.env.test.local does not hold them: it is shared with branches that refuse them', () => {
    for (const name of IMAGES_VARS) assert.match(errorsOf(good({ [name]: 'x' })), new RegExp(`${name} غير مسموح`));
  });
});

describe('files around it', () => {
  test('the example lists exactly the allowed variables, all empty', () => {
    const example = readFileSync(join(ROOT, '.env.test.local.example'), 'utf8');
    const lines = example.split('\n').filter((l) => /^[A-Z_]+=/.test(l));
    assert.deepEqual(lines.map((l) => l.split('=')[0]).sort(), [...ALLOWED_VARS].sort());
    for (const l of lines) assert.equal(l.split('=').slice(1).join('='), '', l);
    assert.doesNotMatch(example, /eyJ|sb_secret_|sb_publishable_[a-z0-9]/i);
  });
  test('git ignores the real files and tracks the example', () => {
    const ignored = (f: string) => {
      try { execFileSync('git', ['check-ignore', '-q', f], { cwd: ROOT }); return true; } catch { return false; }
    };
    assert.equal(ignored('.env.test.local'), true);
    assert.equal(ignored('.env.local'), true);
    assert.equal(ignored(IMAGES_ENV_FILE), true);
    assert.equal(ignored('.env.test.local.example'), false);
  });
  test('vite.config.ts reads no .env file in dev:test mode', () => {
    const cfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    assert.match(cfg, /const DEV_TEST = process\.env\.MATIN_DEV_TEST === '1';\nif \(!DEV_TEST\) \{\n  dotenv\.config\(\{ path: '\.env\.local'/);
    assert.match(cfg, /DEV_TEST \? \{ envDir: /);
  });
});
