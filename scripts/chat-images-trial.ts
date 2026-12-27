/**
 * Stages 2 and 3 of the images of the chat, for real: the functions of SQL 52 on matin-test, and the daily deletion with the
 * trial bucket. It refuses any other project or bucket, and stops if chat_images already holds a row: it deletes files.
 *
 * It uses the accounts test-player-1, 2, 5 and 6. Its messages are in a conversation and a group made for it, apart from those of
 * the accounts. Between players 1 and 5 it changes only the block and images_off, for seconds, and puts them back.
 * Everything it made is deleted at the end, also after a failure. It never runs the rest of cleanup-deleted.
 *
 *   node --env-file=.env.test.local --env-file=.env.images.test.local --import tsx scripts/chat-images-trial.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
// @ts-ignore no types: a plain script
import { ALLOWED_VARS, CHAT_KEY_VAR, checkTestEnv } from './dev-test/check-env.mjs';
// @ts-ignore
import { IMAGES_VARS, checkImagesEnv } from './dev-test/check-images-env.mjs';

const TEST_PROJECT = 'ywupipojfhjetkqwbfll';
const stop = (why: string): never => { console.error(`توقفت التجربة: ${why}`); process.exit(1); };
const only = (names: string[]) => Object.fromEntries(names.map((name) => [name, process.env[name] ?? '']));
const checked = checkTestEnv(only([...ALLOWED_VARS, CHAT_KEY_VAR]));
if (!checked.ok) stop(checked.errors.join(' '));
if (checked.ref !== TEST_PROJECT) stop('هذا ليس مشروع matin-test');
const bucket = checkImagesEnv(only(IMAGES_VARS));
if (!bucket.ok) stop(bucket.errors.join(' '));
if (!process.env[CHAT_KEY_VAR]) stop('CHAT_ENCRYPTION_KEY ناقص');

const { supabaseAdmin: db } = await import('../api/_lib/supabaseAdmin.js');
const { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, copyFile, deleteFile, getPart, putFile } = await import('../api/_lib/b2Storage.js');
const { openImagePart, partRange, sealImage } = await import('../api/_lib/chatImageCrypto.js');
const { purgeChatImages } = await import('../api/_lib/chatImageCleanup.js');
const { sealChat } = await import('../api/_lib/chatCrypto.js');

const must = async (query: PromiseLike<{ data: any; error: any }>): Promise<any> => {
  const { data, error } = await query;
  if (error) throw new Error(`${error.code} ${error.message}`);
  return data;
};
const rpc = (name: string, args: object) => must(db.rpc(name, args));
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const results: [string, boolean][] = [];
const check = async (name: string, work: () => Promise<void>) => {
  try { await work(); results.push([name, true]); console.log(`نجح: ${name}`); } catch (e: any) {
    results.push([name, false]); console.log(`فشل: ${name}. ${String(e?.message).slice(0, 300)}`);
  }
};

// The numbers of the design (section 5)
const LIMITS = { accountHours: 24, perMinute: 3, perHour: 10, perDay: 20, groupPerDay: 30, appPerDay: 200, readsPerDay: 400, appReadsPerDay: 2250, appReadBytesPerDay: 150_000_000 };
const LOOSE = { ...LIMITS, perMinute: 500, perHour: 500, perDay: 500 };
type Target = { friend?: number; group?: number };
const begin = async (sender: number, { friend, group }: Target, clientId = randomUUID(), limits: object = LOOSE) =>
  ({ clientId, ...(await rpc('chat_image_begin', { p_sender: sender, p_friend: friend ?? null, p_group: group ?? null, p_client_id: clientId, p_limits: limits })) });
const status = async (...a: Parameters<typeof begin>) => (await begin(...a)).status;
const used = async (player: number) => (await must(db.from('chat_image_usage').select('*').eq('player_id', player)))[0] ?? { sent: 0, reads: 0, read_bytes: 0 };
const patch = (id: string, change: object) => must(db.from('chat_images').update(change).eq('id', id));
const rowOf = async (id: string) => (await must(db.from('chat_images').select('*').eq('id', id)))[0] ?? null;

const files: { name: string; version: string }[] = [];
const thumb = randomBytes(300);
const full = randomBytes(3000);
const upload = async (id: string, sender: number) => {
  const { file, thumbBytes, fullBytes } = sealImage(thumb, full, { id, senderId: sender });
  const version = await putFile(LIVE_PREFIX + id, file);
  files.push({ name: LIVE_PREFIX + id, version });
  await patch(id, { version_id: version, thumb_bytes: thumbBytes, full_bytes: fullBytes });
};
const inB2 = async (id: string, prefix = LIVE_PREFIX) => {
  const file = files.find((f) => f.name === prefix + id);
  if (!file) throw new Error('ملف غير معروف');
  return getPart(file.name, file.version, 0, 1).then(() => true, (e) => { if (e instanceof B2Error && e.kind === 'missing') return false; throw e; });
};
const stays = async (id: string, prefix?: string) => { assert.ok(await rowOf(id), 'الصف حُذف'); assert.ok(await inB2(id, prefix), 'الملف حُذف'); };
const isGone = async (id: string, prefix?: string) => { assert.equal(await rowOf(id), null, 'الصف باق'); assert.equal(await inB2(id, prefix), false, 'الملف باق'); };

// Before anything: is it the right place, and is it empty?
const names = new Map((await must(db.from('players').select('id, username').in('id', [1, 2, 5, 6]))).map((p: any) => [p.id, p.username]));
if ([1, 2, 5, 6].some((id) => names.get(id) !== `test-player-${id}`)) stop('حسابات الاختبار ليست كما يجب');
if ((await must(db.from('chat_images').select('id').limit(1))).length || (await must(db.from('chat_image_usage').select('day').limit(1))).length) stop('الجدولان ليسا فارغين، وهذه التجربة تحذف');
const pair = (await must(db.from('chat_conversations').select('id').eq('player_low', 1).eq('player_high', 5)))[0] ?? stop('لا محادثة بين 1 و5');
if ((await must(db.from('chat_conversations').select('id').eq('player_low', 5).eq('player_high', 6))).length) stop('بين 5 و6 محادثة، والتجربة تحتاج مكاناً فارغاً');
const placesBefore = JSON.stringify(await must(db.from('chat_members').select('player_id, chat_blocked, images_off').eq('conversation_id', pair.id).order('player_id')));
if (placesBefore.includes('true')) stop('بين 1 و5 حظر أو خيار صور مفعّل');
if ((await must(db.from('player_blocks').select('blocker_id').in('blocker_id', [1, 5]).in('blocked_id', [1, 5]))).length) stop('بين 1 و5 حظر');

let conversation: number | null = null;
let group: number | null = null;
const reports: string[] = [];
let seq = 0;
/** A message in the conversation of the trial, or in its group, with the number of the image's request. */
const message = async (sender: number, clientId: string, where: 'chat' | 'group' = 'chat') => {
  seq += 1;
  const mine = seq; // several at once
  const row = { seq: mine, sender_id: sender, client_id: clientId, body: sealChat('تجربة صورة', sender) };
  await must(where === 'chat' ? db.from('chat_messages').insert({ conversation_id: conversation, ...row }) : db.from('group_messages').insert({ group_id: group, kind: 'text', ...row }));
  return mine;
};
/** An image that was sent two hours ago. */
const sent = async (sender: number, target: Target, withMessage = true) => {
  const image = await begin(sender, target);
  assert.equal(image.status, 'ok');
  await upload(image.id, sender);
  const at = withMessage ? await message(sender, image.clientId, target.group ? 'group' : 'chat') : 0;
  await patch(image.id, { created_at: ago(2 * HOUR), started_at: ago(2 * HOUR) });
  return { id: image.id as string, clientId: image.clientId as string, seq: at };
};
const ofMessage = (n: number) => (query: any) => query.eq('conversation_id', conversation).eq('seq', n);

try {
  conversation = (await must(db.from('chat_conversations').insert({ player_low: 5, player_high: 6, last_seq: 100 }).select('id')))[0].id;
  await must(db.from('chat_members').insert([{ conversation_id: conversation, player_id: 5 }, { conversation_id: conversation, player_id: 6 }]));
  group = (await must(db.from('groups').insert({ name: 'تجربة الصور', icon: 1, color: 1, created_by: 5, client_id: randomUUID(), last_seq: 100 }).select('id')))[0].id;
  await must(db.from('group_members').insert([{ group_id: group, player_id: 5, role: 'leader' }, { group_id: group, player_id: 1, role: 'member' }]));

  console.log('\n-- chat_image_begin: من يحق له');
  await check('صديقان (1 إلى 5، و5 إلى 1): مقبول', async () => { assert.equal(await status(1, { friend: 5 }), 'ok'); assert.equal(await status(5, { friend: 1 }), 'ok'); });
  await check('غير صديق (5 إلى 6): not_friends', async () => assert.equal(await status(5, { friend: 6 }), 'not_friends'));
  await check('إلى نفسه، وبلا هدف، وبهدفين: invalid', async () => {
    for (const target of [{ friend: 1 }, {}, { friend: 5, group: group! }]) assert.equal(await status(1, target), 'invalid');
  });
  await check('حظرته أنا في الشات: blocked_by_me. ومن حُظر لا يُخبَر (ok)', async () => {
    assert.equal(await rpc('chat_set_block', { p_player: 5, p_other: 1, p_blocked: true }), 'ok');
    try { assert.equal(await status(5, { friend: 1 }), 'blocked_by_me'); assert.equal(await status(1, { friend: 5 }), 'ok'); } finally { await rpc('chat_set_block', { p_player: 5, p_other: 1, p_blocked: false }); }
  });
  await check('حظر من الملف الشخصي: blocked_by_me للحاظر و not_friends للمحظور', async () => {
    await must(db.from('player_blocks').insert({ blocker_id: 5, blocked_id: 1 }));
    try { assert.equal(await status(5, { friend: 1 }), 'blocked_by_me'); assert.equal(await status(1, { friend: 5 }), 'not_friends'); } finally { await must(db.from('player_blocks').delete().eq('blocker_id', 5).eq('blocked_id', 1)); }
  });
  await check('chat_set_images: إيقاف صور صديق يرفضه وحده (images_off)، والاتجاه الآخر يعمل، والإلغاء يعيده', async () => {
    const set = (off: boolean) => rpc('chat_set_images', { p_player: 5, p_other: 1, p_off: off });
    assert.equal(await set(true), 'ok');
    try { assert.equal(await status(1, { friend: 5 }), 'images_off'); assert.equal(await status(5, { friend: 1 }), 'ok'); } finally { await set(false); }
    assert.equal(await status(1, { friend: 5 }), 'ok');
  });
  await check('chat_set_images لغير صديق بلا محادثة: not_allowed، ولا تُنشأ محادثة', async () => {
    assert.equal(await rpc('chat_set_images', { p_player: 2, p_other: 6, p_off: true }), 'not_allowed');
    assert.equal((await must(db.from('chat_conversations').select('id').eq('player_low', 2).eq('player_high', 6))).length, 0);
  });
  await check('مجموعة بلا إعداد صور: images_closed حتى للقائد. وغير العضو: not_found', async () => {
    assert.equal(await status(5, { group: group! }), 'images_closed'); assert.equal(await status(1, { group: group! }), 'images_closed'); assert.equal(await status(6, { group: group! }), 'not_found');
  });
  const setImages = (settings: object) => must(db.from('groups').update({ settings }).eq('id', group));
  await check('مجموعة للمشرفين: العضو images_admins والقائد ok. وللجميع: العضو ok. والمكتوم: muted', async () => {
    await setImages({ images: 'admins' });
    assert.equal(await status(1, { group: group! }), 'images_admins'); assert.equal(await status(5, { group: group! }), 'ok');
    await setImages({ images: 'all' });
    assert.equal(await status(1, { group: group! }), 'ok');
    const mute = (until: string | null) => must(db.from('group_members').update({ write_muted_until: until }).eq('group_id', group).eq('player_id', 1));
    await mute(new Date(Date.now() + HOUR).toISOString());
    try { assert.equal(await status(1, { group: group! }), 'muted'); } finally { await mute(null); }
  });

  console.log('\n-- إعادة المحاولة والحدود');
  await check('الطلب نفسه ثانية: busy أثناء الرفع، ثم الرقم نفسه بعد الفشل، ولا يُحسب مرتين. وبعد الرسالة: sent', async () => {
    const first = await begin(1, { friend: 5 });
    const [mine, all] = [(await used(1)).sent, (await used(0)).sent];
    assert.equal(await status(1, { friend: 5 }, first.clientId), 'busy');
    await patch(first.id, { started_at: null });
    const again = await begin(1, { friend: 5 }, first.clientId);
    assert.deepEqual([again.status, again.id], ['ok', first.id]);
    assert.deepEqual([(await used(1)).sent, (await used(0)).sent], [mine, all]);
    assert.equal(await status(1, { group: group! }, first.clientId), 'invalid');
    await message(1, first.clientId);
    assert.equal(await status(1, { friend: 5 }, first.clientId), 'sent');
  });
  await check('طلبان معاً بالرقم نفسه: واحد ok والآخر busy، وصف واحد', async () => {
    const clientId = randomUUID();
    const before = (await used(1)).sent;
    assert.deepEqual((await Promise.all([status(1, { friend: 5 }, clientId), status(1, { friend: 5 }, clientId)])).sort(), ['busy', 'ok']);
    assert.equal((await used(1)).sent, before + 1);
  });
  const age = (hours: number) => must(db.from('chat_images').update({ created_at: ago(hours * HOUR), started_at: null }).gte('created_at', ago(25 * HOUR)).eq('kind', 'live'));
  await check('3 في الدقيقة ثم rate_limited، و10 في الساعة ثم rate_limited', async () => {
    await age(2);
    for (let i = 0; i < 3; i += 1) assert.equal(await status(1, { friend: 5 }, undefined, { ...LIMITS, perDay: 500 }), 'ok');
    assert.equal(await status(1, { friend: 5 }, undefined, { ...LIMITS, perDay: 500 }), 'rate_limited');
    await must(db.from('chat_images').update({ created_at: ago(HOUR / 2) }).gte('created_at', ago(HOUR)));
    for (let i = 0; i < 7; i += 1) assert.equal(await status(1, { friend: 5 }, undefined, { ...LIMITS, perMinute: 500, perDay: 500 }), 'ok');
    assert.equal(await status(1, { friend: 5 }, undefined, { ...LIMITS, perMinute: 500, perDay: 500 }), 'rate_limited');
  });
  await check('20 في اليوم للاعب ثم day_full (بالعدّ الحقيقي)', async () => {
    await must(db.from('chat_image_usage').update({ sent: 0 }).eq('player_id', 1));
    const wide = { ...LIMITS, perMinute: 500, perHour: 500 };
    for (let i = 0; i < 20; i += 1) assert.equal(await status(1, { friend: 5 }, undefined, wide), 'ok');
    assert.equal(await status(1, { friend: 5 }, undefined, wide), 'day_full');
    assert.equal((await used(1)).sent, 20);
  });
  await check('حد التطبيق في اليوم: app_full. وحد المجموعة: group_full', async () => {
    assert.equal(await status(5, { friend: 1 }, undefined, { ...LOOSE, appPerDay: (await used(0)).sent }), 'app_full');
    const inGroup = (await must(db.from('chat_images').select('id').eq('group_id', group))).length;
    assert.equal(await status(5, { group: group! }, undefined, { ...LOOSE, groupPerDay: inGroup }), 'group_full');
  });
  await check('حد غائب يوقف العملية بخطأ، لا "بلا حد"', async () => { await assert.rejects(begin(5, { friend: 1 }, undefined, { ...LOOSE, perDay: undefined }), /chat_image_limit/); });
  await check('chat_image_count_read: يعدّ، ثم day_full للاعب، و app_full بالعدد وبالحجم، والمرفوض لا يُحسب', async () => {
    const read = (bytes: number, limits: object = LIMITS) => rpc('chat_image_count_read', { p_player: 5, p_bytes: bytes, p_limits: limits });
    assert.equal(await read(1000), 'ok'); assert.equal(await read(500), 'ok');
    assert.equal(await read(1, { ...LIMITS, readsPerDay: 2 }), 'day_full'); assert.equal(await read(1, { ...LIMITS, appReadsPerDay: 2 }), 'app_full');
    assert.equal(await read(501, { ...LIMITS, appReadBytesPerDay: 2000 }), 'app_full'); assert.equal(await read(500, { ...LIMITS, appReadBytesPerDay: 2000 }), 'ok');
    for (const player of [0, 5]) { const { reads, read_bytes } = await used(player); assert.deepEqual([reads, read_bytes], [3, 2000]); }
  });

  // The rows so far have no file: gone before the part with files
  await must(db.from('chat_images').delete().eq('kind', 'live'));

  console.log('\n-- الحذف اليومي، بملفات حقيقية في حاوية التجربة');
  const toFriend = { friend: 1 };
  const toGroup = { group: group! };
  const [kept, both, hidden, day59, day61, chatReported, unfinished, refused, uploading, inGroup, ofGroup, groupReported] = await Promise.all([
    ...Array.from({ length: 6 }, () => sent(5, toFriend)), ...Array.from({ length: 3 }, () => sent(5, toFriend, false)), ...Array.from({ length: 3 }, () => sent(5, toGroup)),
  ]);

  await must(db.from('chat_deleted_texts').insert({ conversation_id: conversation, seq: both.seq, body: sealChat('تجربة صورة', 5), deleted_at: ago(71 * HOUR) }));
  await must(ofMessage(both.seq)(db.from('chat_messages').update({ body: 'v0:deleted' })));
  await must(ofMessage(hidden.seq)(db.from('chat_messages').update({ hidden_for_sender: true })));
  await patch(day59.id, { created_at: ago(59 * DAY) }); await patch(day61.id, { created_at: ago(61 * DAY) });
  await patch(refused.id, { dropped: true, started_at: ago(0) }); await patch(uploading.id, { started_at: ago(0) });
  await rpc('group_delete_message', { p_group: group, p_actor: 5, p_seq: inGroup.seq });
  await must(db.from('group_messages').update({ deleted_at: ago(71 * HOUR) }).eq('group_id', group).eq('seq', inGroup.seq));

  let [chatCopy, groupCopy] = ['', ''];
  await check('chat_image_keep: تحجز نسخة لبلاغ الخاص، والإعادة تعيد الرقم نفسه', async () => {
    const report = (await must(db.from('player_reports').insert({
      reporter_id: 6, reported_id: 5, reason: 'other', chat_conversation_id: conversation, chat_seq: chatReported.seq, chat_body: sealChat('تجربة صورة', 5), chat_sent_at: ago(2 * HOUR),
    }).select('id')))[0].id;
    reports.push(report);
    const keep = () => rpc('chat_image_keep', { p_image: chatReported.id, p_report_kind: 'chat', p_report: report });
    const one = await keep();
    assert.equal(one.status, 'ok'); assert.equal(one.version, files.find((f) => f.name === LIVE_PREFIX + chatReported.id)!.version); assert.equal((await keep()).id, one.id);
    assert.ok((await rowOf(chatReported.id)).hold_until);
    chatCopy = one.id;
  });
  await check('chat_image_keep ثم النسخ ثم chat_image_kept لبلاغ مجموعة: النسخة تُفتح برقم الصورة الأصلي وحده، والإعادة done', async () => {
    const report = (await must(db.from('group_reports').insert({ group_id: group, group_name: 'تجربة الصور', group_icon: 1, group_color: 1, kind: 'message', seq: groupReported.seq, reporter_id: 1, reported_id: 5, reason: 'other' }).select('id')))[0].id;
    reports.push(report);
    await must(db.from('group_report_messages').insert({ report_id: report, seq: groupReported.seq, sender_id: 5, body: sealChat('تجربة صورة', 5), sent_at: ago(2 * HOUR), is_reported: true }));
    const keep = () => rpc('chat_image_keep', { p_image: groupReported.id, p_report_kind: 'group', p_report: report });
    const { id, version } = await keep();
    groupCopy = id;
    const copied = await copyFile(LIVE_PREFIX + groupReported.id, version, EVIDENCE_PREFIX + id);
    files.push({ name: EVIDENCE_PREFIX + id, version: copied });
    assert.equal(await rpc('chat_image_kept', { p_evidence: id, p_version: copied }), true);
    assert.equal((await rowOf(groupReported.id)).hold_until, null); assert.equal((await keep()).status, 'done');
    const row = await rowOf(id);
    const { start, length } = partRange('full', row.thumb_bytes, row.full_bytes);
    const sealed = await getPart(EVIDENCE_PREFIX + id, copied, start, length);
    assert.ok(openImagePart(sealed, { id: row.source_id, senderId: row.sender_id }, 'full')?.equals(full)); assert.equal(openImagePart(sealed, { id, senderId: row.sender_id }, 'full'), null);
  });
  await check('chat_image_keep لصورة غير موجودة: gone', async () => assert.equal((await rpc('chat_image_keep', { p_image: randomUUID(), p_report_kind: 'chat', p_report: randomUUID() })).status, 'gone'));

  await check('B2 مقطوع عمداً (مفتاح خاطئ): لا يضيع صف ولا ملف، ويُعدّ الفشل', async () => {
    const real = process.env.B2_APPLICATION_KEY;
    process.env.B2_APPLICATION_KEY = 'wrong-on-purpose';
    let done;
    const saved = console.error; console.error = () => {};
    try { done = await purgeChatImages(db); } finally { process.env.B2_APPLICATION_KEY = real; console.error = saved; }
    assert.deepEqual([done.deleted, done.left, done.copied, done.failed], [0, 3, 0, ['report copies', 'files']]);
    for (const image of [day61, unfinished, refused]) { await stays(image.id); const row = await rowOf(image.id); assert.deepEqual([row.dropped, row.delete_tries], [true, 1]); }
  });
  await check('لا تُعطى للحذف مرتين في الليلة نفسها', async () => assert.deepEqual(await rpc('chat_images_take', { p_limit: 100 }), []));

  // The next night. The reported message of the private chat is gone meanwhile
  await must(db.from('chat_images').update({ taken_at: ago(24 * HOUR) }).eq('dropped', true));
  await must(ofMessage(chatReported.seq)(db.from('chat_messages').delete()));
  let night: any;
  await check('الليلة التالية: يُحذف ما فشل، وتُنسخ صورة البلاغ التي لم تُنسخ', async () => {
    night = await purgeChatImages(db);
    const copy = await rowOf(chatCopy);
    if (copy?.version_id) files.push({ name: EVIDENCE_PREFIX + chatCopy, version: copy.version_id });
    assert.deepEqual(night, { deleted: 4, left: 0, copied: 1, failed: [] });
  });
  await check('أقدم من 60 يوماً: حُذفت (الصف والملف). وعمرها 59: باقية', async () => { await isGone(day61.id); await stays(day59.id); });
  await check('رفع لم يكتمل، ورسالة رُفضت: حُذفتا. ورفع يعمل الآن: باق', async () => { await isGone(unfinished.id); await isGone(refused.id); await stays(uploading.id); });
  await check('صورة لها رسالتها: باقية', () => stays(kept.id));
  await check('محذوفة عند الطرفين منذ 71 ساعة، وعند الجميع في مجموعة منذ 71: باقيتان', async () => { await stays(both.id); await stays(inGroup.id); });
  await check('أخفاها طرف واحد: باقية', () => stays(hidden.id));
  await check('مُبلَّغ عنها وحُذفت رسالتها: ذهب الأصل بعد نسخه، وبقيت نسخة البلاغ', async () => { await isGone(chatReported.id); await stays(chatCopy, EVIDENCE_PREFIX); });

  await must(db.from('chat_deleted_texts').update({ deleted_at: ago(73 * HOUR) }).eq('conversation_id', conversation));
  await must(db.from('group_messages').update({ deleted_at: ago(73 * HOUR) }).eq('group_id', group).eq('seq', inGroup.seq));
  await must(ofMessage(hidden.seq)(db.from('chat_messages').update({ hidden_for_recipient: true })));
  await must(db.from('player_reports').update({ chat_body: null }).eq('id', reports[0]));
  await check('بعد 73 ساعة، وبعد أن أخفاها الطرفان: حُذفت الثلاث. ونسخة البلاغ ذهبت مع نصه', async () => {
    assert.equal((await purgeChatImages(db)).deleted, 4);
    for (const image of [both, inGroup, hidden]) await isGone(image.id);
    await isGone(chatCopy, EVIDENCE_PREFIX); await stays(groupCopy, EVIDENCE_PREFIX); await stays(ofGroup.id);
  });
  await must(db.from('group_messages').delete().eq('group_id', group));
  await must(db.from('group_report_messages').delete().eq('report_id', reports[1] ?? randomUUID()));
  await check('حذف رسائل المجموعة كلها: ذهبت صورها ونسخة بلاغها. وبقيت صور الخاص', async () => {
    assert.equal((await purgeChatImages(db)).deleted, 3);
    await isGone(ofGroup.id); await isGone(groupReported.id); await isGone(groupCopy, EVIDENCE_PREFIX); await stays(kept.id); await stays(day59.id);
  });
} catch (e: any) {
  results.push(['التجربة', false]);
  console.log(`توقفت التجربة قبل آخرها: ${e?.message}`);
} finally {
  console.log('\n-- التنظيف');
  const clean = async (name: string, work: () => Promise<unknown>) => { await check(name, async () => { await work(); }); };
  await clean('ملفات الحاوية', async () => {
    for (const row of await must(db.from('chat_images').select('id, kind, version_id').not('version_id', 'is', null))) {
      const name = (row.kind === 'live' ? LIVE_PREFIX : EVIDENCE_PREFIX) + row.id;
      if (!files.some((f) => f.name === name && f.version === row.version_id)) files.push({ name, version: row.version_id });
    }
    await Promise.all(files.map(async ({ name, version }) => {
      await deleteFile(name, version);
      await assert.rejects(getPart(name, version, 0, 1), (e: any) => e.kind === 'missing');
    }));
  });
  await clean('الجدولان فارغان كما كانا', async () => {
    await must(db.from('chat_images').delete().in('sender_id', [1, 5])); await must(db.from('chat_image_usage').delete().in('player_id', [0, 1, 5]));
    for (const table of ['chat_images', 'chat_image_usage']) assert.equal((await must(db.from(table).select('*').limit(1))).length, 0);
  });
  await clean('البلاغات والمحادثة والمجموعة', async () => {
    if (reports.length) { await must(db.from('player_reports').delete().in('id', reports)); await must(db.from('group_reports').delete().in('id', reports)); }
    if (conversation) await must(db.from('chat_conversations').delete().eq('id', conversation));
    if (group) await must(db.from('groups').delete().eq('id', group));
    if (conversation) assert.equal((await must(db.from('chat_messages').select('seq').eq('conversation_id', conversation))).length, 0);
    if (group) assert.equal((await must(db.from('group_members').select('player_id').eq('group_id', group))).length, 0);
  });
  await clean('الحظر وخيار الصور بين 1 و5 كما كانا', async () => {
    assert.equal(JSON.stringify(await must(db.from('chat_members').select('player_id, chat_blocked, images_off').eq('conversation_id', pair.id).order('player_id'))), placesBefore);
    assert.equal((await must(db.from('player_blocks').select('blocker_id').in('blocker_id', [1, 5]).in('blocked_id', [1, 5]))).length, 0);
  });
}
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\nنجح ${results.length - failed} من ${results.length}`);
process.exit(failed ? 1 : 0);
