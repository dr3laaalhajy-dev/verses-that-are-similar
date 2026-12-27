/**
 * Stage 6 of the images of the chat, for real: the report of an image, its copy in evidence/, the image for the admins, stopping
 * a player's images, and the end of the copy. Through api/friends.ts and api/admin.ts, on matin-test and the trial bucket.
 *
 * It can run while someone else tries the images there: the switch of the images (row 16) is only turned on when it was off, and
 * rows of others are not touched. It uses the accounts test-player-2, 4, 5 and 6, makes the conversations 4-5 and 2-4 (it stops if
 * one exists) and three admins of its own. Everything it made is deleted at the end, also after a failure.
 * What needs SQL 53 is left out, and said, when it has not run.
 *
 *   node --env-file=.env.test.local --env-file=.env.images.test.local --import tsx scripts/chat-images-report-trial.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
// @ts-ignore no types: a plain script
import { ALLOWED_VARS, CHAT_KEY_VAR, checkTestEnv } from './dev-test/check-env.mjs';
// @ts-ignore
import { IMAGES_VARS, checkImagesEnv } from './dev-test/check-images-env.mjs';

const stop = (why: string): never => { console.error(`توقفت التجربة: ${why}`); process.exit(1); };
const only = (names: string[]) => Object.fromEntries(names.map((name) => [name, process.env[name] ?? '']));
const checked = checkTestEnv(only([...ALLOWED_VARS, CHAT_KEY_VAR]));
if (!checked.ok) stop(checked.errors.join(' '));
if (checked.ref !== 'ywupipojfhjetkqwbfll') stop('هذا ليس مشروع matin-test');
const bucket = checkImagesEnv(only(IMAGES_VARS));
if (!bucket.ok) stop(bucket.errors.join(' '));
if (!process.env[CHAT_KEY_VAR]) stop('CHAT_ENCRYPTION_KEY ناقص');

const { supabaseAdmin: db } = await import('../api/_lib/supabaseAdmin.js');
const { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, deleteFile, getPart } = await import('../api/_lib/b2Storage.js');
const { hashSessionToken } = await import('../api/_lib/playerSession.js');
const { signAdminToken } = await import('../api/_lib/jwt.js');
const { purgeChatImages } = await import('../api/_lib/chatImageCleanup.js');
const friends = (await import('../api/friends.js')).default as any;
const { confirmAge } = await import('./dev-test/confirm-age.js');
const admin = (await import('../api/admin.js')).default as any;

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

const PLAYERS = [2, 4, 5, 6];
const PAIRS = [[4, 5], [2, 4]];
const players = await must(db.from('players').select('id, username').in('id', PLAYERS));
if (PLAYERS.some((id) => players.find((p: any) => p.id === id)?.username !== `test-player-${id}`)) stop('حسابات الاختبار ليست كما يجب');
for (const [low, high] of PAIRS) if ((await must(db.from('chat_conversations').select('id').eq('player_low', low).eq('player_high', high))).length) stop(`بين ${low} و${high} محادثة، والتجربة تحتاج مكاناً فارغاً`);
if ((await must(db.from('player_blocks').select('blocker_id').in('blocker_id', PLAYERS).in('blocked_id', PLAYERS))).length) stop('بين حسابات التجربة حظر');
if ((await must(db.from('chat_images').select('id').eq('sender_id', 4))).length || (await must(db.from('chat_image_usage').select('*').in('player_id', [2, 4]))).length) stop('للاعب 4 صور من قبل، أو للاعب 2 أو 4 عدّ');
const switchBefore = (await must(db.from('system_settings').select('version_control').eq('id', 16)))[0]?.version_control ?? stop('الصف 16 غير موجود');
const wasOff = switchBefore.chatImagesVisible !== true;
const setSwitch = (value: object) => must(db.from('system_settings').update({ version_control: value }).eq('id', 16));
const probe = await db.from('chat_image_stops').select('player_id').in('player_id', PLAYERS);
const has53 = !probe.error;
if (probe.error && probe.error.code !== 'PGRST205') stop(`تعذر فحص SQL 53 (${probe.error.code})`);
if (probe.data?.length) stop('أحد حسابات التجربة موقوف الصور');

/** Every file that went up or was copied: name -> version. */
const seen = new Map<string, string>();
const read: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (address: any, init: any) => {
  const answer = await realFetch(address, init);
  const name = /\/((?:live|evidence)\/[0-9a-f-]{36})(?:\?|$)/.exec(String(address))?.[1];
  const version = answer.headers.get('x-amz-version-id');
  if (init?.method === 'PUT' && name && version) seen.set(name, version);
  if (init?.method === 'GET' && name) read.push(name);
  return answer;
}) as typeof fetch;

const sessions: string[] = [];
const token: Record<number, string> = {};
const conversations: number[] = [];
const admins: Record<string, { id: number; token: string }> = {};
const call = async (handler: any, bearer: string, action: string, input: Record<string, any>, isGet: boolean) => {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200, body: undefined, setHeader(k: string, v: string) { headers[k.toLowerCase()] = v; }, status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; },
  };
  const query = isGet ? { action, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) } : { action };
  await handler({ method: isGet ? 'GET' : 'POST', headers: { authorization: `Bearer ${bearer}` }, query, body: isGet ? undefined : { action, ...input } }, res);
  return { status: res.statusCode as number, body: res.body, headers };
};
const ask = (as: number, action: string, input: Record<string, any>) => call(friends, token[as], action, input, false);
const asAdmin = (who: string, input: Record<string, any>, isGet = true) => call(admin, admins[who].token, 'reports', input, isGet);
const see = (who: string, reportId: string) => asAdmin(who, { view: 'image', reportId });
const draw = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } }).jpeg().toBuffer();
const [picture, small] = await Promise.all([draw(900, 600), draw(240, 160)]);
const send = (from: number, to: number) => ask(from, 'chat-image-send', { friendId: to, clientId: randomUUID(), image: picture.toString('base64'), thumb: small.toString('base64') });
const report = (as: number, conversation: number, seq: number, reason: string) => ask(as, 'chat-report', { conversationId: conversations[conversation], seq, reason, note: 'تجربة آلية' });
const reportOf = async (as: number, conversation: number, seq: number) => (await must(db.from('player_reports').select('*').eq('reporter_id', as).eq('chat_conversation_id', conversations[conversation]).eq('chat_seq', seq)))[0];
const copyOf = async (id: string) => (await must(db.from('chat_images').select('*').eq('kind', 'evidence').eq('report_id', id)))[0];
const inB2 = (name: string) => getPart(name, seen.get(name)!, 0, 1).then(() => true, (e) => { if (e instanceof B2Error && e.kind === 'missing') return false; throw e; });
const mine = () => must(db.from('player_reports').select('id').in('reporter_id', PLAYERS).in('chat_conversation_id', conversations));
const rest = () => must(db.from('chat_images').update({ created_at: ago(2 * HOUR) }).eq('sender_id', 4).eq('kind', 'live'));

let undoAge = async () => {};
try {
  undoAge = await confirmAge(db, PLAYERS);
  if (wasOff) await setSwitch({ ...switchBefore, chatImagesVisible: true });
  for (const player of PLAYERS) {
    token[player] = randomBytes(32).toString('base64url');
    const at = ago(0);
    sessions.push((await must(db.from('player_sessions').insert({ player_id: player, token_hash: hashSessionToken(token[player]), created_at: at, last_used_at: at, expires_at: ago(-HOUR) }).select('id')))[0].id);
  }
  for (const [low, high] of PAIRS) {
    const [{ id }] = await must(db.from('chat_conversations').insert({ player_low: low, player_high: high, last_seq: 0 }).select('id'));
    conversations.push(id);
    await must(db.from('chat_members').insert([low, high].map((player_id) => ({ conversation_id: id, player_id, muted_until: ago(-24 * HOUR) }))));
  }
  for (const [who, role, permissions] of [['handles', 'CO_FOUNDER', null], ['reads', 'CO_FOUNDER', { reports: ['view'] }], ['none', 'CO_FOUNDER', { reports: [] }], ['plain', 'ADMIN', null]] as const) {
    const username = `trial-${who}-${randomBytes(4).toString('hex')}`;
    const [{ id, token_version }] = await must(db.from('admins').insert({ username, name: 'تجربة آلية', role, permissions, password: randomBytes(24).toString('hex') }).select('id, token_version'));
    admins[who] = { id, token: signAdminToken({ adminId: id, tv: token_version ?? 0 }, '10m') };
  }

  console.log('\n-- البلاغ ونسخة الدليل');
  for (const to of [5, 5, 2]) assert.equal((await send(4, to)).status, 200);
  await check('بلاغ عن صورة موجودة: يُحفظ، وتُنسخ إلى evidence/ مشفّرة، ورقمها لا يظهر', async () => {
    const r = await report(5, 0, 1, 'other'); assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = await reportOf(5, 0, 1); const copy = await copyOf(row.id);
    assert.ok(copy.version_id); assert.ok(await inB2(EVIDENCE_PREFIX + copy.id)); assert.ok(!JSON.stringify([r.body, row]).includes(copy.source_id));
    const [{ hold_until }] = await must(db.from('chat_images').select('hold_until').eq('id', copy.source_id)); assert.equal(hold_until, null, 'الأصل ما زال محجوزاً');
  });
  await check('البلاغ نفسه ثانية: مرفوض، ولا نسخة ثانية', async () => { assert.equal((await report(5, 0, 1, 'other')).status, 409); assert.equal([...seen.keys()].filter((n) => n.startsWith(EVIDENCE_PREFIX)).length, 1); });
  await check('سبب "خطر على طفل" لرسالة نصية، ومن ليس في المحادثة، وصاحب الصورة: مرفوض', async () => {
    const text = await ask(4, 'chat-send', { friendId: 5, clientId: randomUUID(), body: 'سلام' }); assert.equal(text.status, 200);
    assert.equal((await report(5, 0, text.body.message.seq, 'child_danger')).status, 400); assert.equal((await report(6, 0, 1, 'other')).status, 404); assert.equal((await report(4, 0, 1, 'other')).status, 400);
    assert.equal((await mine()).length, 1);
  });
  await check('بلاغ عن صورة حُذفت عند الطرفين (خلال 72 ساعة): تُنسخ', async () => {
    assert.equal((await ask(4, 'chat-delete-for-all', { conversationId: conversations[0], seq: 2 })).status, 200); assert.equal((await report(5, 0, 2, 'other')).status, 200);
    assert.ok((await copyOf((await reportOf(5, 0, 2)).id)).version_id);
  });
  await check('B2 مقطوع عمداً: البلاغ محفوظ، والنسخة تُصنع عندما يفتحها المشرف', async () => {
    const real = process.env.B2_APPLICATION_KEY; const saved = console.error; console.error = () => {}; process.env.B2_APPLICATION_KEY = 'wrong-on-purpose';
    try { assert.equal((await report(2, 1, 1, 'other')).status, 200); } finally { process.env.B2_APPLICATION_KEY = real; console.error = saved; }
    const { id } = await reportOf(2, 1, 1); assert.equal((await copyOf(id)).version_id, null); assert.equal((await see('handles', id)).status, 200); assert.ok((await copyOf(id)).version_id);
  });

  console.log('\n-- المشرف');
  const first = await reportOf(5, 0, 1); const copy = await copyOf(first.id);
  await check('الصورة تُفتح من الدليل بعد حذف ملف الأصل نفسه، ويُسجَّل الفتح', async () => {
    const live = LIVE_PREFIX + copy.source_id; await deleteFile(live, seen.get(live)!); read.length = 0;
    for (const who of ['handles', 'reads']) { const r = await see(who, first.id); assert.equal(r.status, 200); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.equal((await sharp(r.body).metadata()).width, 900); }
    assert.ok(read.length === 2 && read.every((n) => n === EVIDENCE_PREFIX + copy.id));
    const lines = await must(db.from('admin_activity_logs').select('*').eq('action', 'open_report_image').eq('target_id', first.id)); assert.equal(lines.length, 2);
  });
  await check('مشرف بلا صلاحية البلاغات، ومشرف أسئلة، ولاعب: مرفوض', async () => {
    for (const who of ['none', 'plain']) assert.equal((await see(who, first.id)).status, 403);
    assert.equal((await call(admin, token[5], 'reports', { view: 'image', reportId: first.id }, true)).status, 401);
  });
  await check('القائمة: "صورة" وقياسها، بلا رقمها', async () => {
    const { body } = await asAdmin('handles', {}); const r = body.reports.find((x: any) => x.id === first.id);
    assert.deepEqual([r.message.body, r.message.image], ['صورة', { width: 900, height: 600 }]); assert.ok(!JSON.stringify(body).includes(copy.source_id) && !JSON.stringify(body).includes(copy.id));
  });

  console.log('\n-- إيقاف الصور');
  const stopping = (who: string, stopped: boolean) => asAdmin(who, { op: 'images-stop', playerId: 4, stopped }, false);
  if (!has53) {
    await check('قبل SQL 53: زر الإيقاف يذكر الملف المطلوب، والإرسال يعمل', async () => { const r = await stopping('handles', true); assert.equal(r.status, 503); assert.match(r.body.message, /53-chat-images-safety/); await rest(); assert.equal((await send(4, 5)).status, 200); });
  } else {
    await check('من يقرأ فقط لا يوقف', async () => { for (const who of ['reads', 'none', 'plain']) assert.equal((await stopping(who, true)).status, 403); });
    await check('موقوف: صوره مرفوضة ونصوصه تصل، وصوره السابقة تُفتح. بعد الرفع تُرسل. والاثنان في السجل', async () => {
      await rest(); assert.equal((await stopping('handles', true)).status, 200); const r = await send(4, 5); assert.deepEqual([r.status, r.body.code], [403, 'IMAGES_STOPPED']);
      assert.equal((await ask(4, 'chat-send', { friendId: 5, clientId: randomUUID(), body: 'سلام' })).status, 200); assert.equal((await call(friends, token[2], 'chat-image', { conversationId: conversations[1], seq: 1, part: 'full' }, true)).status, 200);
      assert.ok((await asAdmin('handles', {})).body.stoppedImages.some((p: any) => p.id === 4));
      assert.equal((await stopping('handles', false)).status, 200); assert.equal((await send(4, 5)).status, 200);
      const lines = await must(db.from('admin_activity_logs').select('action').eq('actor_admin_id', admins.handles.id).like('action', '%_player_images')); assert.deepEqual(lines.map((l: any) => l.action).sort(), ['resume_player_images', 'stop_player_images']);
    });
    await check('بلاغان من لاعبين بسبب "خطر على طفل": يتوقف وحده، وينتهي عند مراجعة أحدهما', async () => {
      await rest(); const [a, b] = [await send(4, 5), await send(4, 2)]; assert.deepEqual([a.status, b.status], [200, 200]); await rest();
      assert.equal((await report(5, 0, a.body.message.seq, 'child_danger')).status, 200); assert.equal((await send(4, 5)).status, 200, 'واحد لا يكفي');
      assert.equal((await report(2, 1, b.body.message.seq, 'child_danger')).status, 200); assert.equal((await send(4, 5)).body.code, 'IMAGES_STOPPED');
      const { id } = await reportOf(2, 1, b.body.message.seq); assert.equal((await asAdmin('handles', { reportId: id, status: 'dismissed' }, false)).status, 200); await rest(); assert.equal((await send(4, 5)).status, 200);
    });
  }

  console.log('\n-- حذف الصورة من الإدارة');
  const target = await reportOf(2, 1, 1); const evidence = await copyOf(target.id); const original = LIVE_PREFIX + evidence.source_id;
  const removing = (who: string) => asAdmin(who, { op: 'image-delete', reportId: target.id }, false);
  const look = (as: number) => call(friends, token[as], 'chat-image', { conversationId: conversations[1], seq: 1, part: 'full' }, true);
  await check('من لا يعالج البلاغات لا يحذف، ولا اللاعب', async () => {
    for (const who of ['reads', 'none', 'plain']) assert.equal((await removing(who)).status, 403);
    assert.equal((await call(admin, token[2], 'reports', { op: 'image-delete', reportId: target.id }, false)).status, 401); assert.ok(await inB2(original)); assert.equal((await look(2)).status, 200);
  });
  await check('B2 مقطوع عمداً: تختفي من المحادثة، وملفها يبقى للتنظيف. الضغط ثانية يكمل حذفه', async () => {
    const real = process.env.B2_APPLICATION_KEY; const saved = console.error; console.error = () => {}; process.env.B2_APPLICATION_KEY = 'wrong-on-purpose';
    try { const r = await removing('handles'); assert.deepEqual([r.status, r.body.fileLeft], [200, true], JSON.stringify(r.body)); } finally { process.env.B2_APPLICATION_KEY = real; console.error = saved; }
    assert.equal((await look(2)).status, 404); assert.ok(await inB2(original)); assert.deepEqual((await removing('handles')).body, { success: true, removed: true }); assert.equal(await inB2(original), false);
  });
  await check('عند الطرفين "تم حذف الصورة"، ولا تُفتح، ونسخة الدليل تُفتح، والحذف في السجل', async () => {
    for (const [as, friendId] of [[2, 4], [4, 2]]) {
      const page = await call(friends, token[as], 'chat-messages', { conversationId: conversations[1], friendId }, true); const m = page.body.messages.find((x: any) => x.seq === 1);
      assert.deepEqual([m.body, m.imageRemoved, m.image], ['تم حذف الصورة', true, undefined]); assert.equal((await look(as)).status, 404);
    }
    assert.equal((await must(db.from('chat_images').select('id').eq('id', evidence.source_id))).length, 0); assert.equal((await see('handles', target.id)).status, 200);
    assert.ok((await must(db.from('admin_activity_logs').select('id').eq('action', 'delete_report_image').eq('target_id', target.id))).length >= 1);
    assert.equal((await asAdmin('handles', {})).body.reports.find((x: any) => x.id === target.id).message.image.removed, true);
  });

  console.log('\n-- نهاية النسخة');
  // chat_images_take looks at every row: only when those of others all have their message
  const others = await must(db.from('chat_images').select('kind, sender_id, client_id, created_at').neq('sender_id', 4));
  const safe = (await Promise.all(others.map(async (i: any) => i.kind === 'live' && i.created_at > ago(50 * 24 * HOUR)
    && (await must(db.from('chat_messages').select('seq').eq('sender_id', i.sender_id).eq('client_id', i.client_id).neq('body', 'v0:deleted'))).length === 1))).every(Boolean);
  if (!safe) console.log('تُرك: في الجدول صورة لغير التجربة قد يحذفها التنظيف'); else {
    await check('نسخة البلاغ تبقى ما دام نصه محفوظاً، وتُحذف من B2 بعد حذف النص (6 أشهر بعد المراجعة)', async () => {
      const name = EVIDENCE_PREFIX + copy.id;
      await purgeChatImages(db); assert.ok(await inB2(name)); assert.ok(await copyOf(first.id));
      await must(db.from('player_reports').update({ chat_body: null }).eq('id', first.id)); const done = await purgeChatImages(db); assert.deepEqual(done.failed, []);
      assert.equal(await copyOf(first.id), undefined); assert.equal(await inB2(name), false); assert.equal((await see('handles', first.id)).status, 410);
    });
  }
} catch (e: any) {
  results.push(['التجربة', false]);
  console.log(`توقفت التجربة قبل آخرها: ${e?.message}`);
} finally {
  console.log('\n-- التنظيف');
  await check('تأكيد العمر كما كان', () => undoAge());
  await check('الصف 16 كما كان', async () => { if (wasOff) await setSwitch(switchBefore); assert.deepEqual((await must(db.from('system_settings').select('version_control').eq('id', 16)))[0].version_control, switchBefore); });
  await check('ملفات الحاوية', () => Promise.all([...seen].map(async ([name, version]) => { await deleteFile(name, version); assert.equal(await inB2(name), false); })));
  await check('البلاغات والصور والعدّ والمحادثتان والمشرفون والسجل والجلسات', async () => {
    if (conversations.length) await must(db.from('player_reports').delete().in('chat_conversation_id', conversations));
    if (has53) await must(db.from('chat_image_stops').delete().eq('player_id', 4));
    await must(db.from('chat_images').delete().eq('sender_id', 4));
    // The count of the whole app is shared: only what this trial added is taken off
    for (const used of await must(db.from('chat_image_usage').select('*').in('player_id', [2, 4]))) {
      const [all] = await must(db.from('chat_image_usage').select('*').eq('player_id', 0).eq('day', used.day));
      await must(db.from('chat_image_usage').update(Object.fromEntries(['sent', 'reads', 'read_bytes'].map((k) => [k, Math.max(0, all[k] - used[k])]))).eq('player_id', 0).eq('day', used.day));
    }
    await must(db.from('chat_image_usage').delete().in('player_id', [2, 4]));
    if (conversations.length) await must(db.from('chat_conversations').delete().in('id', conversations));
    const ids = Object.values(admins).map((a) => a.id);
    if (ids.length) { await must(db.from('admin_activity_logs').delete().in('actor_admin_id', ids)); await must(db.from('admins').delete().in('id', ids)); }
    if (sessions.length) await must(db.from('player_sessions').delete().in('id', sessions));
    assert.equal((await must(db.from('chat_images').select('id').eq('sender_id', 4))).length, 0); assert.equal((await mine()).length, 0);
    assert.equal((await must(db.from('admins').select('id').like('username', 'trial-%'))).length, 0); assert.equal((await must(db.from('chat_messages').select('seq').in('conversation_id', conversations))).length, 0);
  });
}
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\nنجح ${results.length - failed} من ${results.length}${has53 ? '' : '، وحالات SQL 53 تنتظر تشغيله'}`);
process.exit(failed ? 1 : 0);
