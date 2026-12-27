#!/usr/bin/env node
/**
 * npm run dev:test  — runs the app and its /api locally on the matin-test Supabase project only.
 *
 * 1) Reads .env.test.local (never committed) and refuses to start if anything points to
 *    production (scripts/dev-test/check-env.mjs). Values are never printed.
 *    .env.images.test.local, when it is there, adds the trial bucket of the chat's images, and is
 *    checked too (scripts/dev-test/check-images-env.mjs). Without it the images do not work.
 * 2) Starts Vite on http://localhost:3002. vite.config.ts serves /api/* from the api/ handlers
 *    (no Vercel account needed). With MATIN_DEV_TEST=1 it loads no .env / .env.local file, so the
 *    only Supabase values are the checked ones from .env.test.local.
 *
 *   node scripts/dev-test.mjs               check, then run
 *   node scripts/dev-test.mjs --check-only  check only
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { checkTestEnv } from './dev-test/check-env.mjs';
import { IMAGES_ENV_FILE, checkImagesEnv } from './dev-test/check-images-env.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, '.env.test.local');
const PORT = 3002;
const checkOnly = process.argv.includes('--check-only');

const fail = (lines) => {
  console.error('\n⛔ لم يبدأ التشغيل المحلي على matin-test:\n');
  for (const l of lines) console.error(`  - ${l}`);
  console.error('\nراجع الدليل: docs/dev-test-local.md\n');
  process.exit(1);
};

if (!existsSync(ENV_FILE)) {
  fail([
    'الملف .env.test.local غير موجود.',
    'انسخ الملف .env.test.local.example باسم .env.test.local ثم الصق فيه قيم مشروع matin-test.',
  ]);
}

const vars = dotenv.parse(readFileSync(ENV_FILE));
const productionValues = [];
for (const f of ['.env', '.env.local']) {
  const p = join(ROOT, f);
  if (existsSync(p)) productionValues.push(...Object.values(dotenv.parse(readFileSync(p))));
}

const result = checkTestEnv(vars, { productionValues });
if (!result.ok) fail(result.errors);
const imagesFile = join(ROOT, IMAGES_ENV_FILE);
const imagesVars = existsSync(imagesFile) ? dotenv.parse(readFileSync(imagesFile)) : null;
if (imagesVars) {
  const images = checkImagesEnv(imagesVars, { productionValues });
  if (!images.ok) fail(images.errors);
}
for (const w of result.warnings) console.warn(`⚠️  ${w}`);

const url = String(vars.SUPABASE_URL).trim().replace(/\/+$/, '');

// Is matin-test awake? (free projects pause after a week without use)
try {
  const res = await fetch(`${url}/auth/v1/health`, {
    headers: { apikey: String(vars.VITE_SUPABASE_ANON_KEY).trim() },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(String(res.status));
  console.log('✅ مشروع matin-test يعمل ويرد.');
} catch {
  console.warn('⚠️  تعذّر الوصول إلى مشروع matin-test. قد يكون متوقفاً: افتح لوحة Supabase > matin-test واضغط Resume project، ثم أعد الأمر بعد دقيقتين.');
}

console.log(`✅ ملف البيئة سليم: المشروع matin-test (${result.ref}).`);
if (vars.CHAT_ENCRYPTION_KEY) console.log('✅ مفتاح تشفير المحادثات موجود وصيغته سليمة.');
console.log(imagesVars ? 'حاوية تجربة الصور: موجودة وسليمة.' : `صور الشات لا تعمل محلياً: الملف ${IMAGES_ENV_FILE} غير موجود. بقية التطبيق يعمل.`);
if (checkOnly) process.exit(0);

// A clean environment: nothing Supabase / Firebase / Vercel / secrets from the shell.
const env = {};
for (const [k, val] of Object.entries(process.env)) {
  if (/^(VITE_|NEXT_PUBLIC_|SUPABASE|FIREBASE|VERCEL|DATABASE_URL|DIRECT_URL|JWT_SECRET|CRON_SECRET|REQUIRE_PLAYER_TOKEN|CHAT_ENCRYPTION_KEY|B2_|MATIN_)/.test(k)) continue;
  env[k] = val;
}
for (const [k, val] of Object.entries({ ...vars, ...imagesVars })) {
  if (String(val).trim() !== '') env[k] = String(val).trim();
}
env.MATIN_DEV_TEST = '1';

console.log(`\n▶️  التطبيق والخادم على matin-test:  http://localhost:${PORT}\n   (للإيقاف: Ctrl + C)\n`);

const child = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort', '--host', 'localhost'], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
