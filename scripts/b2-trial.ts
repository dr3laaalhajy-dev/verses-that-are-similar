/**
 * Stage 1 of the images of the chat, on the TRIAL bucket only: put, read a part, copy, delete, with a made-up picture.
 * It refuses a bucket whose name does not say "test", prints no key, and leaves nothing behind when it succeeds.
 *
 *   node --env-file=.env.test.local --env-file=.env.images.test.local --import tsx scripts/b2-trial.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, b2Ready, copyFile, deleteFile, getPart, putFile } from '../api/_lib/b2Storage.js';
import { openImagePart, partRange, sealImage } from '../api/_lib/chatImageCrypto.js';
import { chatKeyReady } from '../api/_lib/chatCrypto.js';

// @ts-ignore no types: a plain script
import { IMAGES_VARS, checkImagesEnv } from './dev-test/check-images-env.mjs';

const stop = (why: string): never => { console.error(`توقفت التجربة: ${why}`); process.exit(1); };
const bucket = checkImagesEnv(Object.fromEntries(IMAGES_VARS.map((name: string) => [name, process.env[name] ?? ''])));
if (!bucket.ok) stop(bucket.errors.join(' '));
if (!b2Ready()) stop('متغيرات B2 غير صحيحة في .env.images.test.local');
if (!chatKeyReady()) stop('CHAT_ENCRYPTION_KEY ناقص أو غير صحيح في .env.test.local');

const HINT: Record<string, string> = {
  refused: 'رفض B2 الطلب: راجع صلاحيات المفتاح والحاوية والسقوف اليومية', missing: 'الملف غير موجود', unavailable: 'B2 لا يستجيب كما يجب', not_ready: 'المتغيرات ناقصة',
};
const step = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  try {
    const result = await work();
    console.log(`نجح: ${name}`);
    return result;
  } catch (e: any) {
    return stop(`${name}. ${e instanceof B2Error ? `${HINT[e.kind]} (${e.status})` : e?.message}`);
  }
};
const same = (a: Buffer | null, b: Buffer) => { if (!a?.equals(b)) throw new Error('البايتات مختلفة'); };

const owner = { id: randomUUID(), senderId: 1 };
const [thumb, full] = [randomBytes(20_000), randomBytes(180_000)];
const { file, thumbBytes, fullBytes } = sealImage(thumb, full, owner);
const live = LIVE_PREFIX + owner.id;
const evidence = EVIDENCE_PREFIX + randomUUID();
const read = async (name: string, version: string, part: 'thumb' | 'full') => {
  const { start, length } = partRange(part, thumbBytes, fullBytes);
  return openImagePart(await getPart(name, version, start, length), owner, part);
};

const version = await step('الرفع', () => putFile(live, file));
await step('تنزيل المصغّرة وحدها وفتحها', async () => same(await read(live, version, 'thumb'), thumb));
await step('تنزيل الكاملة وفتحها', async () => same(await read(live, version, 'full'), full));
const copied = await step('النسخ إلى evidence', () => copyFile(live, version, evidence));
await step('حذف الأصل', () => deleteFile(live, version));
await step('الأصل لم يعد موجوداً', async () => {
  const gone = await getPart(live, version, 0, 1).then(() => false, (e) => e instanceof B2Error && e.kind === 'missing');
  if (!gone) throw new Error('ما زال يُقرأ بعد الحذف');
});
await step('نسخة البلاغ باقية وتُفتح', async () => same(await read(evidence, copied, 'full'), full));
await step('حذف نسخة البلاغ', () => deleteFile(evidence, copied));
console.log('اكتملت التجربة، ولم يبق ملف في الحاوية.');
