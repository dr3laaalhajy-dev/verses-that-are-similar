/**
 * Stages 4 and 5 of the images of the chat, for real: the routes of api/_lib/chatImages.ts through api/friends.ts, then the
 * state of the app (src/lib/chatStore.ts) over the same routes, on matin-test and the trial bucket. It refuses any other project or bucket, and stops if chat_images already holds a row.
 *
 * It uses the accounts test-player-2, 4, 5 and 6. The conversations 4-5 and 2-4 are made for it, muted (no notification), and it
 * stops if one of them exists. Its sessions are rows of their own: nobody is signed out. The switch of the images (row 16) is on
 * for the time of the trial, then as it was. Everything it made is deleted at the end, also after a failure.
 *
 *   node --env-file=.env.test.local --env-file=.env.images.test.local --import tsx scripts/chat-images-send-trial.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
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
const { B2Error, LIVE_PREFIX, deleteFile, getPart } = await import('../api/_lib/b2Storage.js');
const { hashSessionToken } = await import('../api/_lib/playerSession.js');
const { IMAGE_LIMITS } = await import('../api/_lib/chatImages.js');
const { sealChat } = await import('../api/_lib/chatCrypto.js');
const friends = (await import('../api/friends.js')).default as any;
const { confirmAge } = await import('./dev-test/confirm-age.js');
const { createChatStore } = await import('../src/lib/chatStore.js');
const { prepareImage } = await import('../src/lib/chatImage.js');

const must = async (query: PromiseLike<{ data: any; error: any }>): Promise<any> => {
  const { data, error } = await query;
  if (error) throw new Error(`${error.code} ${error.message}`);
  return data;
};
const HOUR = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const results: [string, boolean][] = [];
const check = async (name: string, work: () => Promise<unknown>) => {
  try { await work(); results.push([name, true]); console.log(`نجح: ${name}`); } catch (e: any) {
    results.push([name, false]); console.log(`فشل: ${name}. ${String(e?.message).slice(0, 300)}`);
  }
};

// Before anything: is it the right place, and is it empty?
const PLAYERS = [2, 4, 5, 6];
const names = new Map((await must(db.from('players').select('id, username').in('id', PLAYERS))).map((p: any) => [p.id, p.username]));
if (PLAYERS.some((id) => names.get(id) !== `test-player-${id}`)) stop('حسابات الاختبار ليست كما يجب');
const PAIRS = [[4, 5], [2, 4]];
for (const table of ['chat_images', 'chat_image_usage']) if ((await must(db.from(table).select('*').limit(1))).length) stop('الجدولان ليسا فارغين');
for (const [low, high] of PAIRS) if ((await must(db.from('chat_conversations').select('id').eq('player_low', low).eq('player_high', high))).length) stop(`بين ${low} و${high} محادثة، والتجربة تحتاج مكاناً فارغاً`);
if ((await must(db.from('player_blocks').select('blocker_id').in('blocker_id', PLAYERS).in('blocked_id', PLAYERS))).length) stop('بين حسابات التجربة حظر');
const switchBefore = (await must(db.from('system_settings').select('version_control').eq('id', 16)))[0]?.version_control ?? stop('الصف 16 غير موجود');
const setSwitch = (value: object) => must(db.from('system_settings').update({ version_control: value }).eq('id', 16));

const sessions: string[] = [];
const token: Record<number, string> = {};
const conversations: number[] = [];
/** Every file that went up, by its name: also one whose row is gone. */
const seen = new Map<string, string>();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (address: any, init: any) => {
  const answer = await realFetch(address, init);
  const name = /\/live\/([0-9a-f-]{36})$/.exec(String(address))?.[1];
  const version = answer.headers.get('x-amz-version-id');
  if (init?.method === 'PUT' && name && version) seen.set(name, version);
  return answer;
}) as typeof fetch;

const ask = async (as: number, action: string, input: Record<string, any> = {}) => {
  const isGet = ['chat-image', 'chat-messages', 'chat-list'].includes(action);
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200, body: undefined, setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; }, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
  await friends({
    method: isGet ? 'GET' : 'POST', headers: { authorization: `Bearer ${token[as]}` },
    query: isGet ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : {}, body: isGet ? undefined : { action, ...input },
  }, res);
  return { status: res.statusCode as number, body: res.body, headers };
};
const draw = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } }).jpeg().toBuffer();
const [picture, small] = await Promise.all([draw(900, 600), draw(240, 160)]);
const files = { image: picture.toString('base64'), thumb: small.toString('base64') };
const send = (from: number, to: number, clientId = randomUUID()) => ask(from, 'chat-image-send', { friendId: to, clientId, ...files });
const open = (as: number, seq: number, part = 'full', conversationId = conversations[0]) => ask(as, 'chat-image', { conversationId, seq, part });
const refused = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.body?.code], [status, code]);
const closed = async (as: number, seq: number, conversationId?: number) => { const r = await open(as, seq, 'full', conversationId); refused(r, 404, 'IMAGE_NOT_FOUND'); assert.equal(r.body.error, 'الصورة غير موجودة'); };
const row = async (clientId: string) => (await must(db.from('chat_images').select('*').eq('client_id', clientId)))[0] ?? null;
const inB2 = (id: string) => getPart(LIVE_PREFIX + id, seen.get(id)!, 0, 1).then(() => true, (e) => { if (e instanceof B2Error && e.kind === 'missing') return false; throw e; });
const count = async (table: string) => (await must(db.from(table).select('*').in(table === 'chat_images' ? 'sender_id' : 'conversation_id', table === 'chat_images' ? PLAYERS : conversations))).length;
/** The limits by the minute and the hour do not stop the next check. */
const rest = () => must(db.from('chat_images').update({ created_at: ago(2 * HOUR) }).in('sender_id', PLAYERS));
const usage = (player: number, change: object) => must(db.from('chat_image_usage').update(change).eq('player_id', player));
const used = async (player: number) => (await must(db.from('chat_image_usage').select('*').eq('player_id', player)))[0];
const place = (conversation: number, player: number, change: object) => must(db.from('chat_members').update(change).eq('conversation_id', conversation).eq('player_id', player));
/** With this changed for the time of the work. */
const during = async (change: () => Promise<unknown>, back: () => Promise<unknown>, work: () => Promise<unknown>) => { await change(); try { await work(); } finally { await back(); } };

let undoAge = async () => {};
try {
  undoAge = await confirmAge(db, PLAYERS);
  for (const player of PLAYERS) {
    token[player] = randomBytes(32).toString('base64url');
    const at = ago(0);
    const [made] = await must(db.from('player_sessions').insert({ player_id: player, token_hash: hashSessionToken(token[player]), created_at: at, last_used_at: at, expires_at: ago(-HOUR) }).select('id'));
    sessions.push(made.id);
  }
  for (const [low, high] of PAIRS) {
    const [{ id }] = await must(db.from('chat_conversations').insert({ player_low: low, player_high: high, last_seq: 0 }).select('id'));
    conversations.push(id);
    await must(db.from('chat_members').insert([low, high].map((player_id) => ({ conversation_id: id, player_id, muted_until: ago(-24 * HOUR) }))));
  }

  console.log('\n-- المفتاحان');
  await check('الصف 16 مطفأ: الإرسال والفتح مرفوضان بهدوء، ولا صف ولا عدّ', async () => {
    await setSwitch({ ...switchBefore, chatImagesVisible: false });
    refused(await send(4, 5), 403, 'CHAT_IMAGES_HIDDEN'); refused(await open(5, 1), 403, 'CHAT_IMAGES_HIDDEN'); assert.equal(await count('chat_images'), 0);
  });
  await setSwitch({ ...switchBefore, chatImagesVisible: true });

  console.log('\n-- الإرسال والفتح');
  const first = randomUUID();
  let id = '';
  await check('صديق إلى صديق: تصل، والصفحة فيها القياس وكلمة "صورة" بلا رقم الصورة', async () => {
    const r = await send(4, 5, first);
    assert.equal(r.status, 200); assert.equal(r.body.message.seq, 1);
    const image = await row(first); id = image.id;
    assert.deepEqual([image.sender_id, image.friend_id, image.dropped], [4, 5, false]); assert.ok(await inB2(id));
    const page = await ask(5, 'chat-messages', { conversationId: conversations[0] });
    assert.deepEqual([page.body.messages[0].body, page.body.messages[0].image], ['صورة', { width: 900, height: 600 }]); assert.ok(!JSON.stringify([r.body, page.body]).includes(id));
  });
  await check('الطرفان يفتحان المصغّرة والصورة، ويُعدّ كل فتح', async () => {
    for (const as of [4, 5]) for (const [part, width] of [['thumb', 240], ['full', 900]] as const) {
      const r = await open(as, 1, part);
      assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.equal((await sharp(r.body).metadata()).width, width);
    }
    assert.deepEqual([(await used(5)).reads, (await used(0)).reads], [2, 4]);
  });
  await check('الطلب نفسه ثانية: الرسالة نفسها، ولا يُحسب', async () => { const r = await send(4, 5, first); assert.deepEqual([r.status, r.body.message.seq], [200, 1]); assert.equal((await used(4)).sent, 1); assert.equal(await count('chat_messages'), 1); });
  await check('الرقم نفسه إلى صديق آخر: مرفوض، ولا رسالة', async () => { assert.equal((await send(4, 2, first)).status, 400); assert.equal(await count('chat_messages'), 1); });
  await check('طلبان معاً بالرقم نفسه: رسالة واحدة وملف واحد', async () => {
    const clientId = randomUUID();
    const both = (await Promise.all([send(5, 4, clientId), send(5, 4, clientId)])).map((r) => r.status).sort();
    assert.deepEqual(both, [200, 409]); assert.equal(await count('chat_messages'), 2);
  });
  const sent = await count('chat_images');
  const untouched = async () => { assert.equal(await count('chat_images'), sent, 'بقي صف'); assert.equal(await count('chat_messages'), 2, 'حُفظت رسالة'); };

  console.log('\n-- رفض الإرسال');
  await rest();
  await check('غير صديق', async () => { refused(await send(4, 6), 403, 'CHAT_NOT_ALLOWED'); await untouched(); });
  await check('المستقبل أوقف صور هذا الصديق', async () => {
    const set = (off: boolean) => must(db.rpc('chat_set_images', { p_player: 5, p_other: 4, p_off: off }));
    await during(() => set(true), () => set(false), async () => { refused(await send(4, 5), 403, 'IMAGES_OFF'); await untouched(); });
  });
  await check('حظرته أنا في الشات', () => during(() => place(conversations[0], 4, { chat_blocked: true }), () => place(conversations[0], 4, { chat_blocked: false }), async () => { refused(await send(4, 5), 403, 'CHAT_BLOCKED_BY_ME'); await untouched(); }));
  await check('حظرني من ملفه: كأي غير صديق', () => during(() => must(db.from('player_blocks').insert({ blocker_id: 5, blocked_id: 4 })), () => must(db.from('player_blocks').delete().eq('blocker_id', 5).eq('blocked_id', 4)), async () => {
    refused(await send(4, 5), 403, 'CHAT_NOT_ALLOWED'); await untouched(); await closed(4, 2);
  }));
  await check('ملف ليس صورة', async () => { refused(await ask(4, 'chat-image-send', { friendId: 5, clientId: randomUUID(), ...files, image: Buffer.from('not an image').toString('base64') }), 400, 'IMAGE_BAD_FILE'); await untouched(); });
  await check('الحد اليومي للاعب، وللتطبيق', async () => {
    const mine = (await used(4)).sent; const all = (await used(0)).sent;
    await usage(4, { sent: IMAGE_LIMITS.perDay }); refused(await send(4, 5), 429, 'IMAGE_DAY_FULL'); await usage(4, { sent: mine });
    await usage(0, { sent: IMAGE_LIMITS.appPerDay }); refused(await send(4, 5), 429, 'IMAGE_APP_FULL'); await usage(0, { sent: all }); await untouched();
  });
  await check('الشات رفض الرسالة بعد رفع الصورة (معدل الرسائل): حُذف الملف والصف فوراً', async () => {
    const texts = Array.from({ length: 20 }, (_, n) => ({ conversation_id: conversations[1], seq: n + 1, sender_id: 4, client_id: randomUUID(), body: sealChat('تجربة', 4) }));
    await must(db.from('chat_messages').insert(texts));
    try {
      const clientId = randomUUID(); const before = new Set(seen.keys());
      const r = await send(4, 5, clientId);
      assert.equal(r.status, 429); assert.equal(await row(clientId), null); const up = [...seen.keys()].filter((name) => !before.has(name)); assert.equal(up.length, 1, 'لم تُرفع'); assert.equal(await inB2(up[0]), false, 'الملف باق');
    } finally { await must(db.from('chat_messages').delete().eq('conversation_id', conversations[1])); }
    await untouched();
  });
  await check('B2 مقطوع عمداً: "غير متاحة الآن"، ثم تُرسل بالرقم نفسه', async () => {
    await rest();
    const clientId = randomUUID(); const real = process.env.B2_APPLICATION_KEY;
    process.env.B2_APPLICATION_KEY = 'wrong-on-purpose';
    const saved = console.error; console.error = () => {};
    try { refused(await send(4, 5, clientId), 503, 'IMAGES_UNAVAILABLE'); } finally { process.env.B2_APPLICATION_KEY = real; console.error = saved; }
    assert.equal(await count('chat_messages'), 2);
    const r = await send(4, 5, clientId); assert.deepEqual([r.status, r.body.message.seq], [200, 3]);
  });
  await check('أكثر من 3 في الدقيقة', async () => { await rest(); for (let n = 0; n < 3; n += 1) assert.equal((await send(4, 2)).status, 200); refused(await send(4, 2), 429, 'IMAGE_RATE_LIMIT'); });

  console.log('\n-- رفض الفتح');
  const patch = (change: object) => must(db.from('chat_images').update(change).eq('id', id));
  await check('ليس طرفاً في المحادثة، ورسالة غير موجودة', async () => { await closed(6, 1); await closed(2, 1); await closed(5, 99); });
  await check('الصورة للاعب آخر، أو لصديق آخر، أو لطلب آخر، أو معلَّمة للحذف', async () => {
    for (const [change, back] of [[{ sender_id: 6 }, { sender_id: 4 }], [{ friend_id: 2 }, { friend_id: 5 }], [{ client_id: randomUUID() }, { client_id: first }], [{ dropped: true }, { dropped: false }]]) {
      await during(() => patch(change), () => patch(back), () => closed(5, 1));
    }
    assert.equal((await open(5, 1)).status, 200);
  });
  await check('رسالة لا تشير إلى الصورة، أو تشير إلى صورة رسالة أخرى', async () => {
    const at = (seq: number) => db.from('chat_messages').select('body').eq('conversation_id', conversations[0]).eq('seq', seq);
    const [{ body }] = await must(at(1)); const [{ body: other }] = await must(at(3));
    const write = (text: string) => must(db.from('chat_messages').update({ body: text }).eq('conversation_id', conversations[0]).eq('seq', 1));
    for (const text of [sealChat('صورة', 4), other]) await during(() => write(text), () => write(body), () => closed(5, 1));
  });
  await check('المرسل حظر هذا اللاعب: لا تُفتح له، وتبقى مفتوحة لمرسلها', () => during(() => place(conversations[0], 4, { chat_blocked: true }), () => place(conversations[0], 4, { chat_blocked: false }), async () => { await closed(5, 1); assert.equal((await open(4, 1)).status, 200); }));
  await check('حد الفتح اليومي', async () => { const { reads } = await used(5); await usage(5, { reads: IMAGE_LIMITS.readsPerDay }); refused(await open(5, 1), 429, 'IMAGE_READS_FULL'); await usage(5, { reads }); });
  await check('محظور في الشات يرسل: جوابه عادي، ولا تصل الصورة ولو أُلغي الحظر', async () => {
    await rest();
    let seq = 0;
    await during(() => place(conversations[0], 5, { chat_blocked: true }), () => place(conversations[0], 5, { chat_blocked: false }), async () => { const r = await send(4, 5); assert.equal(r.status, 200); seq = r.body.message.seq; });
    await closed(5, seq); assert.equal((await open(4, seq)).status, 200);
  });
  await check('إعادة توجيه الصورة مرفوضة', async () => { refused(await ask(4, 'chat-forward', { conversationId: conversations[0], seq: 1, to: [{ friendId: 2, clientId: randomUUID() }] }), 403, 'IMAGE_NOT_FORWARDED'); });

  console.log('\n-- كود التطبيق نفسه مع الخادم');
  const isGet = (action: string) => ['chat-list', 'chat-messages', 'chat-image'].includes(action);
  /** The chat of the app as this player, without a screen. */
  const app = (as: number) => {
    const store = createChatStore({
      fetch: async (url, init) => {
        const { action, ...input } = init?.body ? JSON.parse(String(init.body)) : Object.fromEntries(new URL(url, 'http://x').searchParams);
        assert.equal(!init?.body, isGet(action), action);
        const r = await ask(as, action, input);
        return Buffer.isBuffer(r.body) ? new Response(new Uint8Array(r.body), { status: r.status, headers: r.headers }) : new Response(JSON.stringify(r.body), { status: r.status });
      },
      storage: () => null, hasToken: () => true, isActive: () => true, isOnline: () => true,
    });
    store.allow(true); store.start(as);
    return store;
  };
  const until = async (what: string, ok: () => unknown) => { for (let n = 0; n < 100; n += 1) { if (ok()) return; await new Promise((done) => setTimeout(done, 100)); } throw new Error(`لم يحدث: ${what}`); };
  const player = (id: number) => ({ id, name: names.get(id)! });
  const opened = async (as: number, friend: number) => { const store = app(as); await until('القائمة', () => store.getState().visible); store.openThread(player(friend)); await until('المحادثة', () => store.getState().threads[friend]?.status === 'ready'); return store; };
  await check('من التطبيق: صورة كبيرة تُصغَّر وتُرسل، ويفتحها الصديق بكود التطبيق', async () => {
    await rest();
    const photo = await sharp(randomBytes(2000 * 1500 * 3), { raw: { width: 2000, height: 1500, channels: 3 } }).blur(3).withExif({ IFD3: { GPSLatitude: '31/1 57/1 0/1' } }).jpeg().toBuffer();
    const small = await prepareImage(new Blob([new Uint8Array(photo)]), async () => ({
      width: 2000, height: 1500, close() {}, draw: async (size, quality) => new Blob([new Uint8Array(await sharp(photo).resize(size.width, size.height).jpeg({ quality: Math.round(quality * 100) }).toBuffer())], { type: 'image/jpeg' }),
    }));
    const [from, to] = [await opened(4, 5), await opened(5, 4)];
    try {
      assert.ok(from.getState().images); await from.sendImage(5, small); assert.deepEqual(from.getState().outbox, {});
      const sentSeq = from.getState().threads[5].messages.at(-1)!.seq;
      await to.poll(); const got = to.getState().threads[4].messages.at(-1)!; assert.deepEqual([got.seq, got.mine, got.image], [sentSeq, false, { width: 1280, height: 960 }]);
      for (const [part, width] of [['thumb', 320], ['full', 1280]] as const) {
        const { blob, error } = await to.openImage(4, sentSeq, part); assert.ok(blob, error);
        const { width: w, exif } = await sharp(Buffer.from(await blob.arrayBuffer())).metadata(); assert.deepEqual([w, exif], [width, undefined]);
      }
      assert.equal(await to.setImagesOff(4, true), null);
      const { openFriendId } = from.getState(); assert.equal(openFriendId, 5); await from.poll(); assert.equal(from.getState().threads[5].imagesOff, true, 'يعرف قبل اختيار صورة');
      await from.sendImage(5, small); assert.equal(from.getState().outbox[5][0].error, 'هذا الصديق لا يستقبل الصور');
      assert.equal(await to.setImagesOff(4, false), null); await from.retry(5, from.getState().outbox[5][0].clientId); assert.deepEqual(from.getState().outbox, {});
      await setSwitch({ ...switchBefore, chatImagesVisible: false });
      try { await from.poll(); from.openList(); await until('إخفاء الصور', () => !from.getState().images); assert.equal(from.getState().visible, true, 'الشات باق'); } finally { await setSwitch({ ...switchBefore, chatImagesVisible: true }); }
    } finally { from.start(null); to.start(null); }
  });
  await check('حُذفت عند الطرفين: لا تُفتح لأحد', async () => {
    await must(db.from('chat_messages').update({ created_at: ago(60_000) }).eq('conversation_id', conversations[0]).eq('seq', 1));
    assert.equal((await ask(4, 'chat-delete-for-all', { conversationId: conversations[0], seq: 1 })).status, 200); await closed(4, 1); await closed(5, 1);
  });
} catch (e: any) {
  results.push(['التجربة', false]);
  console.log(`توقفت التجربة قبل آخرها: ${e?.message}`);
} finally {
  console.log('\n-- التنظيف');
  await check('تأكيد العمر كما كان', () => undoAge());
  await check('الصف 16 كما كان', async () => { await setSwitch(switchBefore); assert.deepEqual((await must(db.from('system_settings').select('version_control').eq('id', 16)))[0].version_control, switchBefore); });
  await check('ملفات الحاوية', async () => {
    await Promise.all([...seen].map(async ([name, version]) => { await deleteFile(LIVE_PREFIX + name, version); assert.equal(await inB2(name), false); }));
  });
  await check('الصور والعدّ والمحادثتان والحظر والجلسات', async () => {
    await must(db.from('chat_images').delete().in('sender_id', PLAYERS)); await must(db.from('chat_image_usage').delete().in('player_id', [0, ...PLAYERS]));
    if (conversations.length) await must(db.from('chat_conversations').delete().in('id', conversations));
    await must(db.from('player_blocks').delete().in('blocker_id', PLAYERS).in('blocked_id', PLAYERS));
    if (sessions.length) await must(db.from('player_sessions').delete().in('id', sessions));
    for (const table of ['chat_images', 'chat_image_usage']) assert.equal((await must(db.from(table).select('*').limit(1))).length, 0);
    for (const table of ['chat_messages', 'chat_members', 'chat_deleted_texts']) assert.equal((await must(db.from(table).select('conversation_id').in('conversation_id', conversations))).length, 0);
    assert.equal((await must(db.from('player_sessions').select('id').in('id', sessions))).length, 0);
  });
}
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\nنجح ${results.length - failed} من ${results.length}`);
process.exit(failed ? 1 : 0);
