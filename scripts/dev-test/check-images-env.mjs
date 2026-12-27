/**
 * Safety check for .env.images.test.local: the trial bucket of the chat's images (docs/chat-images-design.md). Pure: no
 * files, no network. A file of its own, so that .env.test.local stays as every other branch knows it.
 * Never the real bucket: the daily cleanup deletes files. Never puts a value in a message: only variable names.
 */

export const IMAGES_ENV_FILE = '.env.images.test.local';

/** The only variables this file may hold, all of them needed. */
export const IMAGES_VARS = ['B2_S3_ENDPOINT', 'B2_BUCKET', 'B2_KEY_ID', 'B2_APPLICATION_KEY'];

/**
 * @param {Record<string,string>} vars  the parsed .env.images.test.local
 * @param {{ productionValues?: string[] }} [opts]  values found in .env and .env.local: one equal to them is refused.
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkImagesEnv(vars, opts = {}) {
  const errors = [];
  const v = (name) => String(vars?.[name] ?? '').trim();
  const prodValues = new Set((opts.productionValues || []).map((x) => String(x).trim()).filter(Boolean));

  for (const name of Object.keys(vars || {})) {
    if (!IMAGES_VARS.includes(name)) errors.push(`المتغير ${name} مكانه ليس ${IMAGES_ENV_FILE} (المسموح فيه فقط: ${IMAGES_VARS.join('، ')}).`);
  }
  for (const name of IMAGES_VARS) {
    if (!v(name)) errors.push(`المتغير ${name} فارغ أو غير موجود في ${IMAGES_ENV_FILE}.`);
  }
  if (v('B2_BUCKET') && !/(^|-)test(-|$)/i.test(v('B2_BUCKET'))) {
    errors.push('B2_BUCKET ليس حاوية تجربة: يجب أن يحوي اسمه كلمة test. لا تضع حاوية صور اللاعبين هنا أبداً.');
  }
  // The address of the region can be the same for both
  for (const name of ['B2_BUCKET', 'B2_KEY_ID', 'B2_APPLICATION_KEY']) {
    if (v(name) && prodValues.has(v(name))) errors.push(`قيمة ${name} هي نفسها الموجودة في ملف الإنتاج (.env أو .env.local) على هذا الجهاز. ضع قيمة حاوية التجربة.`);
  }
  return { ok: errors.length === 0, errors };
}
