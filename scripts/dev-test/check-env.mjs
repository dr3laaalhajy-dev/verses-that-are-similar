/**
 * Safety check for the local matin-test run (npm run dev:test). Pure: no files, no network.
 * Given the variables of .env.test.local, says whether they are safe to run with, in Arabic.
 * Never puts a value (key, secret, URL) in a message: only variable names.
 */

/** Production Supabase project reference: nothing in the local test file may point to it. */
export const PROD_PROJECT_REF = 'hexxbopfvbuliakufejj';

/** The only variables the local test file may hold. */
export const ALLOWED_VARS = [
  'MATIN_TEST_PROJECT_REF',
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'JWT_SECRET',
  'REQUIRE_PLAYER_TOKEN',
];

/** Allowed too: the key of the chat's encryption, 64 hex characters. Without it the chat stops. */
export const CHAT_KEY_VAR = 'CHAT_ENCRYPTION_KEY';

/** Allowed too: the trial bucket of the chat's images (docs/chat-images-design.md). Never the real one: the daily cleanup deletes files. */
export const B2_VARS = ['B2_S3_ENDPOINT', 'B2_BUCKET', 'B2_KEY_ID', 'B2_APPLICATION_KEY'];

export const REQUIRED_VARS = [
  'MATIN_TEST_PROJECT_REF',
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
];

const REF_RE = /^[a-z0-9]{20}$/;

/** Payload of a Supabase legacy JWT key ({ ref, role, ... }), or null. */
export function jwtPayload(key) {
  const parts = String(key || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const p = JSON.parse(json);
    return p && typeof p === 'object' ? p : null;
  } catch {
    return null;
  }
}

/** Project refs named inside a value: <ref>.supabase.co / .supabase.in, postgres.<ref>, db.<ref>. */
function refsIn(value) {
  const out = new Set();
  for (const m of String(value).matchAll(/(?:^|[^a-z0-9])([a-z0-9]{20})\.supabase\.(?:co|in)\b/gi)) out.add(m[1].toLowerCase());
  for (const m of String(value).matchAll(/\bpostgres\.([a-z0-9]{20})\b/gi)) out.add(m[1].toLowerCase());
  return out;
}

/**
 * @param {Record<string,string>} vars  the parsed .env.test.local
 * @param {{ productionValues?: string[] }} [opts]  values found in the production env files
 *        (.env, .env.local); a key or secret equal to one of them is refused.
 * @returns {{ ok: boolean, errors: string[], warnings: string[], ref: string | null }}
 */
export function checkTestEnv(vars, opts = {}) {
  const errors = [];
  const warnings = [];
  const v = (name) => String(vars?.[name] ?? '').trim();
  const prodValues = new Set((opts.productionValues || []).map((x) => String(x).trim()).filter((x) => x.length >= 16));

  for (const name of Object.keys(vars || {})) {
    if (!ALLOWED_VARS.includes(name) && name !== CHAT_KEY_VAR && !B2_VARS.includes(name)) {
      errors.push(`المتغير ${name} غير مسموح في ملف الاختبار المحلي. احذفه (المسموح فقط: ${ALLOWED_VARS.join('، ')}).`);
    }
  }
  for (const name of REQUIRED_VARS) {
    if (!v(name)) errors.push(`المتغير ${name} فارغ أو غير موجود. انسخه من لوحة Supabase لمشروع matin-test.`);
  }

  // Anything that mentions production stops everything.
  for (const name of Object.keys(vars || {})) {
    const value = v(name);
    if (value.toLowerCase().includes(PROD_PROJECT_REF)) {
      errors.push(`المتغير ${name} يحوي مرجع مشروع الإنتاج (${PROD_PROJECT_REF}). هذا ملف اختبار: ضع قيمة matin-test.`);
    }
    const p = jwtPayload(value);
    if (p && String(p.ref || '').toLowerCase() === PROD_PROJECT_REF) {
      errors.push(`المفتاح في ${name} مفتاح مشروع الإنتاج. خذ المفتاح من مشروع matin-test.`);
    }
  }

  const ref = v('MATIN_TEST_PROJECT_REF').toLowerCase();
  const refOk = REF_RE.test(ref);
  if (ref && !refOk) errors.push('MATIN_TEST_PROJECT_REF يجب أن يكون 20 حرفاً صغيراً وأرقاماً (Project ID لمشروع matin-test).');
  if (ref === PROD_PROJECT_REF) errors.push('MATIN_TEST_PROJECT_REF هو مرجع مشروع الإنتاج نفسه. ضع Project ID لمشروع matin-test.');

  if (refOk && ref !== PROD_PROJECT_REF) {
    const expected = `https://${ref}.supabase.co`;
    for (const name of ['SUPABASE_URL', 'VITE_SUPABASE_URL']) {
      const url = v(name).replace(/\/+$/, '');
      if (url && url.toLowerCase() !== expected) {
        errors.push(`${name} لا يطابق مشروع matin-test (المتوقع https://<MATIN_TEST_PROJECT_REF>.supabase.co).`);
      }
    }
    for (const name of Object.keys(vars || {})) {
      for (const other of refsIn(v(name))) {
        if (other !== ref) errors.push(`المتغير ${name} يشير إلى مشروع Supabase آخر غير matin-test.`);
      }
    }
  }

  // Keys: right kind, right project.
  const keyRules = [
    { name: 'VITE_SUPABASE_ANON_KEY', role: 'anon', newPrefix: 'sb_publishable_', badPrefix: 'sb_secret_',
      wrongRole: 'VITE_SUPABASE_ANON_KEY ليس مفتاح anon. هذا المفتاح يصل للمتصفح: ضع مفتاح anon (public) فقط، ولا تضع service_role أبداً.' },
    { name: 'SUPABASE_SERVICE_ROLE_KEY', role: 'service_role', newPrefix: 'sb_secret_', badPrefix: 'sb_publishable_',
      wrongRole: 'SUPABASE_SERVICE_ROLE_KEY ليس مفتاح service_role. خذ مفتاح service_role (secret) من مشروع matin-test.' },
  ];
  for (const rule of keyRules) {
    const key = v(rule.name);
    if (!key) continue;
    const p = jwtPayload(key);
    if (p) {
      if (p.role !== rule.role) errors.push(rule.wrongRole);
      if (refOk && String(p.ref || '').toLowerCase() !== ref) {
        errors.push(`المفتاح في ${rule.name} ليس من مشروع matin-test (مرجعه مختلف عن MATIN_TEST_PROJECT_REF).`);
      }
    } else if (key.startsWith(rule.badPrefix)) {
      errors.push(rule.wrongRole);
    } else if (key.startsWith(rule.newPrefix)) {
      warnings.push(`${rule.name} من النوع الجديد (${rule.newPrefix}...) ولا يمكن التأكد من مشروعه من المفتاح نفسه. تأكد بنفسك أنه من matin-test.`);
    } else {
      errors.push(`${rule.name} ليس بصيغة مفتاح Supabase معروفة. انسخه كاملاً من Project Settings > API.`);
    }
  }

  // Same value as the production env files on this computer.
  for (const name of ['VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'JWT_SECRET', CHAT_KEY_VAR, 'B2_KEY_ID', 'B2_APPLICATION_KEY']) {
    const value = v(name);
    if (value && prodValues.has(value)) {
      errors.push(`قيمة ${name} هي نفسها الموجودة في ملف الإنتاج (.env أو .env.local) على هذا الجهاز. ضع قيمة matin-test (أو نصاً جديداً لـ JWT_SECRET).`);
    }
  }

  const secret = v('JWT_SECRET');
  if (!secret) warnings.push('JWT_SECRET فارغ: دخول الأدمن محلياً سيستعمل مفتاح تطوير ثابتاً. يكفي للتجربة على جهازك فقط.');
  else if (secret.length < 32) warnings.push('JWT_SECRET قصير (أقل من 32 حرفاً). يُستحسن نص عشوائي أطول.');

  const chatKey = v(CHAT_KEY_VAR);
  if (!chatKey) warnings.push(`${CHAT_KEY_VAR} غير موجود: المحادثات متوقفة. بقية التطبيق يعمل.`);
  else if (!/^[0-9a-f]{64}$/i.test(chatKey)) errors.push(`${CHAT_KEY_VAR} غير صحيح: يجب أن يكون 64 خانة (أرقام وحروف من a إلى f) بلا مسافات.`);

  if (v('B2_BUCKET') && !/(^|-)test(-|$)/i.test(v('B2_BUCKET'))) errors.push('B2_BUCKET ليس حاوية تجربة: يجب أن يحوي اسمه كلمة test. لا تضع حاوية صور اللاعبين هنا.');
  const missingB2 = B2_VARS.filter((name) => !v(name));
  if (missingB2.length > 0 && missingB2.length < B2_VARS.length) warnings.push(`متغيرات صور الشات ناقصة (${missingB2.join('، ')}): لا تعمل الصور. بقية التطبيق يعمل.`);

  const rpt = v('REQUIRE_PLAYER_TOKEN');
  if (rpt && rpt !== 'true' && rpt !== 'false') warnings.push('REQUIRE_PLAYER_TOKEN يقبل true أو false فقط (أو فارغ).');

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings, ref: refOk ? ref : null };
}
