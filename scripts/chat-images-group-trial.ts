/**
 * Stage 7 of the images of the chat, for real: the images of the groups. The setting, sending, opening, the report with its copy,
 * the administration, stopping a player, the limit of the day, and the end of the files. Through api/friends.ts and api/admin.ts,
 * on matin-test and the trial bucket.
 *
 * It can run while someone else tries the images there. It uses the accounts test-player-2, 4, 5 and 6 and makes two groups and three
 * admins of its own. The switches (rows 14 and 16) are only turned on when they were off. Everything it made is deleted at the end,
 * also after a failure. Until SQL 54 has run it writes the setting into its own group itself, and says so.
 *
 *   node --env-file=.env.test.local --env-file=.env.images.test.local --import tsx scripts/chat-images-group-trial.ts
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
const players = await must(db.from('players').select('id, username').in('id', PLAYERS));
if (PLAYERS.some((id) => players.find((p: any) => p.id === id)?.username !== `test-player-${id}`)) stop('حسابات الاختبار ليست كما يجب');
if ((await must(db.from('player_blocks').select('blocker_id').in('blocker_id', PLAYERS).in('blocked_id', PLAYERS))).length) stop('بين حسابات التجربة حظر');
// 5 is never a sender or a reader here: someone may be trying with it
const COUNTED = [2, 4, 6];
if ((await must(db.from('chat_images').select('id').in('sender_id', COUNTED))).length || (await must(db.from('chat_image_usage').select('*').in('player_id', COUNTED))).length) stop('لحسابات التجربة صور من قبل');
if ((await must(db.from('chat_image_stops').select('player_id').in('player_id', PLAYERS))).length) stop('أحد حسابات التجربة موقوف الصور');
if ((await must(db.from('group_reports').select('id').in('reporter_id', PLAYERS).gt('created_at', ago(24 * HOUR)))).length) stop('لحسابات التجربة بلاغات مجموعات حديثة');
const rowsBefore = await must(db.from('system_settings').select('id, version_control').in('id', [14, 16]));
const was = (id: number) => rowsBefore.find((r: any) => r.id === id)?.version_control ?? stop(`الصف ${id} غير موجود`);
const SWITCH = [[14, 'groupsVisible'], [16, 'chatImagesVisible']] as const;

/** Every file that went up or was copied: name -> version. */
const seen = new Map<string, string>();
/** Runs once, after a file went up and before its answer. */
let onUpload: (() => Promise<unknown>) | undefined;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (address: any, init: any) => {
  const answer = await realFetch(address, init);
  const name = /\/((?:live|evidence)\/[0-9a-f-]{36})(?:\?|$)/.exec(String(address))?.[1];
  const version = answer.headers.get('x-amz-version-id');
  if (init?.method === 'PUT' && name && version) seen.set(name, version);
  if (init?.method === 'PUT' && name && onUpload) { const work = onUpload; onUpload = undefined; await work(); }
  return answer;
}) as typeof fetch;

const sessions: string[] = [];
const token: Record<number, string> = {};
const groups: number[] = [];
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
const ask = (as: number, action: string, input: Record<string, any>, isGet = false) => call(friends, token[as], action, input, isGet);
const asAdmin = (who: string, input: Record<string, any>, isGet = true) => call(admin, admins[who].token, 'groups', input, isGet);
const draw = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#0a6' } }).jpeg().toBuffer();
const [picture, small] = await Promise.all([draw(900, 600), draw(240, 160)]);
/** Not one after the other in the same minute, as far as the limits see. */
const rest = () => must(db.from('chat_images').update({ created_at: ago(2 * HOUR), started_at: null }).in('sender_id', COUNTED).eq('kind', 'live'));
const send = async (from: number, more: Record<string, any> = {}) => { await rest(); return ask(from, 'chat-image-send', { groupId: groups[0], clientId: randomUUID(), image: picture.toString('base64'), thumb: small.toString('base64'), ...more }); };
const sent = async (from: number, more = {}): Promise<number> => { const r = await send(from, more); assert.equal(r.status, 200, JSON.stringify(r.body)); return Number(r.body.message.seq); };
const open = (as: number, seq: number, more = {}) => ask(as, 'chat-image', { groupId: groups[0], seq, part: 'full', ...more }, true);
const refused = (r: { status: number; body: any }, status: number, code: string) => assert.deepEqual([r.status, r.body?.code], [status, code]);
const notThere = async (as: number, seq: number, more = {}) => { const r = await open(as, seq, more); assert.deepEqual([r.status, r.body], [404, { code: 'IMAGE_NOT_FOUND', error: 'الصورة غير موجودة' }]); };
const setting = (settings: object) => must(db.from('groups').update({ settings }).eq('id', groups[0]));
const seat = (player_id: number, patch: object) => must(db.from('group_members').update(patch).eq('group_id', groups[0]).eq('player_id', player_id));
const suspend = (on: boolean) => must(db.from('groups').update({ suspended_at: on ? ago(0) : null }).eq('id', groups[0]));
const rowOf = async (seq: number) => { const [m] = await must(db.from('group_messages').select('sender_id, client_id').eq('group_id', groups[0]).eq('seq', seq)); return (await must(db.from('chat_images').select('*').eq('kind', 'live').eq('sender_id', m.sender_id).eq('client_id', m.client_id)))[0]; };
const texts = async () => (await must(db.from('group_messages').select('seq').eq('group_id', groups[0]).eq('kind', 'text'))).length;
const report = (as: number, seq: number, reason: string, more = {}) => ask(as, 'group-report', { groupId: groups[0], kind: 'message', seq, reason, note: 'تجربة آلية', ...more });
const reportOf = async (as: number, seq: number) => (await must(db.from('group_reports').select('*').eq('reporter_id', as).eq('group_id', groups[0]).eq('seq', seq)))[0];
const copyOf = async (id: string) => (await must(db.from('chat_images').select('*').eq('kind', 'evidence').eq('report_kind', 'group').eq('report_id', id)))[0];
const inB2 = (name: string) => getPart(name, seen.get(name)!, 0, 1).then(() => true, (e) => { if (e instanceof B2Error && e.kind === 'missing') return false; throw e; });
const reports: string[] = [];
let has54 = false;

let undoAge = async () => {};
try {
  undoAge = await confirmAge(db, PLAYERS);
  for (const [id, name] of SWITCH) if (was(id)[name] !== true) await must(db.from('system_settings').update({ version_control: { ...was(id), [name]: true } }).eq('id', id));
  await Promise.all(PLAYERS.map(async (player) => {
    token[player] = randomBytes(32).toString('base64url');
    const at = ago(0);
    sessions.push((await must(db.from('player_sessions').insert({ player_id: player, token_hash: hashSessionToken(token[player]), created_at: at, last_used_at: at, expires_at: ago(-HOUR) }).select('id')))[0].id);
  }));
  for (const [who, role, permissions] of [['handles', 'CO_FOUNDER', { groups: ['view', 'handle'] }], ['reads', 'CO_FOUNDER', { groups: ['view'] }], ['none', 'CO_FOUNDER', null]] as const) {
    const username = `trial-${who}-${randomBytes(4).toString('hex')}`;
    const [{ id, token_version }] = await must(db.from('admins').insert({ username, name: 'تجربة آلية', role, permissions, password: randomBytes(24).toString('hex') }).select('id, token_version'));
    admins[who] = { id, token: signAdminToken({ adminId: id, tv: token_version ?? 0 }, '10m') };
  }
  // 4 leads both. In the first: 2 an admin, 6 a member. In the second: 6. Muted: no phone hears of it
  for (const members of [[[2, 'admin'], [6, 'member']], [[6, 'member']]] as const) {
    const made = await ask(4, 'group-create', { clientId: randomUUID(), name: 'تجربة آلية' }); assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = Number(made.body.groupId); groups.push(id);
    await must(db.from('group_members').insert(members.map(([player_id, role]) => ({ group_id: id, player_id, role }))));
    await must(db.from('group_members').update({ muted_until: ago(-24 * HOUR) }).eq('group_id', id));
  }

  console.log('\n-- الإعداد');
  await check('مجموعة جديدة: الصور مغلقة حتى على القائد', async () => { refused(await send(4), 403, 'IMAGES_CLOSED'); assert.equal((await ask(4, 'group-info', { groupId: groups[0] }, true)).body.settings.images, 'none'); });
  await check('العضو والمشرف لا يغيّران الإعداد', async () => { if (!has54) { const probe = await ask(4, 'group-settings', { groupId: groups[0], images: 'all' }); has54 = probe.status === 200; if (!has54) refused(probe, 503, 'IMAGES_UNAVAILABLE'); } for (const id of [2, 6]) assert.notEqual((await ask(id, 'group-settings', { groupId: groups[0], images: 'none' })).status, 200); });
  await check(has54 ? 'القائد يختار: المشرفون فقط' : 'قبل SQL 54 الإعداد غير متاح للقائد، فكتبته التجربة في مجموعتها', async () => { if (has54) assert.equal((await ask(4, 'group-settings', { groupId: groups[0], images: 'admins' })).body.settings.images, 'admins'); else await setting({ images: 'admins' }); });
  await check('المشرفون فقط: المشرف يرسل والعضو مرفوض', async () => { refused(await send(6), 403, 'IMAGES_ADMINS_ONLY'); await sent(2); });

  await setting({ images: 'all' }); await must(db.from('groups').update({ settings: { images: 'all' } }).eq('id', groups[1]));
  console.log('\n-- الإرسال والفتح');
  let seq = 0;
  await check('العضو يرسل، والملف مشفّر، والأعضاء يفتحونها، ورقمها لا يظهر', async () => {
    const r = await send(6); assert.equal(r.status, 200); seq = Number(r.body.message.seq);
    const row = await rowOf(seq); assert.equal(Number(row.group_id), groups[0]);
    const start = await getPart(LIVE_PREFIX + row.id, row.version_id, 0, 200); assert.ok(!Buffer.from(start).includes(Buffer.from('JFIF')));
    for (const as of [2, 4, 6]) { const got = await open(as, seq); assert.equal(got.status, 200); assert.equal((await sharp(got.body).metadata()).width, 900); }
    const page = await ask(2, 'group-messages', { groupId: groups[0] }, true); assert.deepEqual(page.body.messages.at(-1).image, { width: 900, height: 600 }); assert.ok(!JSON.stringify([r.body, page.body]).includes(row.id));
  });
  await check('من ليس عضواً: لا يرسل ولا يفتح', async () => { refused(await send(5), 404, 'GROUP_NOT_FOUND'); await notThere(5, seq); });
  await check('صورة مجموعة لا تُفتح من مجموعة أخرى، ولا إن كان صفها لغير مجموعتها أو مرسلها', async () => {
    await notThere(6, seq, { groupId: groups[1] }); const row = await rowOf(seq);
    for (const [bad, good] of [[{ group_id: groups[1] }, { group_id: groups[0] }], [{ sender_id: 2 }, { sender_id: 6 }]]) { await must(db.from('chat_images').update(bad).eq('id', row.id)); try { await notThere(2, seq); } finally { await must(db.from('chat_images').update(good).eq('id', row.id)); } }
  });
  await check('عضو جديد لا يفتح ما قبل انضمامه، والمحظور والمغادر لا يفتحان ولا يرسلان', async () => {
    await must(db.from('group_members').insert({ group_id: groups[0], player_id: 5, role: 'member', from_seq: seq, muted_until: ago(-24 * HOUR) })); await notThere(5, seq);
    for (const status of ['banned', 'left']) { await seat(5, { status, until_seq: seq + 50, ended_at: ago(0), from_seq: 0 }); await notThere(5, seq); refused(await send(5), 404, 'GROUP_NOT_FOUND'); }
    await must(db.from('group_members').delete().eq('group_id', groups[0]).eq('player_id', 5));
  });
  await check('العضو المكتوم لا يرسل، والمجموعة الموقوفة لا يرسل فيها أحد ولا يفتح', async () => {
    await seat(6, { write_muted_until: ago(-HOUR) }); refused(await send(6), 403, 'GROUP_MUTED'); await seat(6, { write_muted_until: null });
    await suspend(true); try { refused(await send(4), 403, 'GROUP_SUSPENDED'); refused(await open(2, seq), 403, 'GROUP_SUSPENDED'); } finally { await suspend(false); }
  });
  await check('أُغلقت الصور أو أُوقفت المجموعة أثناء الرفع: لا رسالة، والملف يُحذف', async () => {
    const count = await texts();
    for (const [change, back, code] of [[() => setting({ images: 'none' }), () => setting({ images: 'all' }), 'IMAGES_CLOSED'], [() => suspend(true), () => suspend(false), 'GROUP_SUSPENDED']] as const) {
      onUpload = change; try { refused(await send(6), 403, code); } finally { onUpload = undefined; await back(); }
      assert.equal(await inB2([...seen.keys()].at(-1)!), false);
    }
    assert.equal(await texts(), count);
  });
  await check('إغلاق الصور لا يخفي السابقة، ولا إعادة توجيه', async () => {
    await setting({ images: 'none' }); assert.equal((await open(2, seq)).status, 200); await setting({ images: 'all' });
    const r = await ask(6, 'group-forward', { groupId: groups[0], seq, to: [{ groupId: groups[1], clientId: randomUUID() }] }); assert.notEqual(r.status, 200); assert.match(r.body.code, /IMAGE/);
  });
  await check('الحد اليومي للمجموعة: الصورة 31 مرفوضة، ومجموعة أخرى تقبل', async () => {
    const [{ length }] = [await must(db.from('chat_images').select('id').eq('group_id', groups[0]))];
    const fill = Array.from({ length: 30 - length }, () => ({ sender_id: 2, client_id: randomUUID(), group_id: groups[0], created_at: ago(2 * HOUR) }));
    const added = await must(db.from('chat_images').insert(fill).select('id'));
    try { refused(await send(6), 429, 'IMAGE_GROUP_FULL'); await sent(6, { groupId: groups[1] }); } finally { await must(db.from('chat_images').delete().in('id', added.map((x: any) => x.id))); }
  });

  console.log('\n-- البلاغ والإدارة');
  await check('سببا الصور لرسالة نصية أو لعضو: مرفوضان', async () => {
    const t = await ask(6, 'group-send', { groupId: groups[0], clientId: randomUUID(), body: 'سلام' }); assert.equal(t.status, 200);
    assert.equal((await report(2, Number(t.body.message.seq), 'child_danger')).status, 400); assert.equal((await ask(2, 'group-report', { groupId: groups[0], kind: 'member', playerId: 6, reason: 'child_danger' })).status, 400);
  });
  let first: any; let copy: any;
  await check('بلاغ عن صورة: يُحفظ وتُنسخ مشفّرة إلى evidence/', async () => {
    const r = await report(2, seq, 'indecent_image'); assert.equal(r.status, 200, JSON.stringify(r.body)); first = await reportOf(2, seq); reports.push(first.id);
    copy = await copyOf(first.id); assert.ok(copy?.version_id); assert.ok(await inB2(EVIDENCE_PREFIX + copy.id));
  });
  await check('المشرف المخوّل يفتحها ويُسجَّل الفتح، وغير المخوّل مرفوض', async () => {
    for (const who of ['handles', 'reads']) { const r = await asAdmin(who, { view: 'image', reportId: first.id }); assert.equal(r.status, 200); assert.equal((await sharp(r.body).metadata()).width, 900); }
    assert.equal((await asAdmin('none', { view: 'image', reportId: first.id })).status, 403); assert.equal((await call(admin, token[4], 'groups', { view: 'image', reportId: first.id }, true)).status, 401);
    assert.equal((await must(db.from('admin_activity_logs').select('id').eq('action', 'open_report_image').eq('target_id', first.id))).length, 2);
    const page = await asAdmin('reads', { view: 'report', reportId: first.id }); assert.deepEqual(page.body.messages.find((m: any) => m.reported).image, { width: 900, height: 600 }); assert.ok(!page.body.messages.some((m: any) => !m.reported && m.image)); assert.ok(!JSON.stringify(page.body).includes(copy.id) && !JSON.stringify(page.body).includes(copy.source_id));
  });
  const stopping = (who: string, stopped: boolean) => asAdmin(who, { op: 'images-stop', playerId: 6, stopped }, false);
  await check('إيقاف صور لاعب: لا يرسل في المجموعات ونصوصه تصل، وبعد الرفع يرسل. من يقرأ فقط لا يوقف', async () => {
    assert.equal((await stopping('reads', true)).status, 403); assert.equal((await stopping('handles', true)).status, 200); refused(await send(6), 403, 'IMAGES_STOPPED');
    assert.equal((await ask(6, 'group-send', { groupId: groups[0], clientId: randomUUID(), body: 'سلام' })).status, 200); assert.equal((await stopping('handles', false)).status, 200); await sent(6);
  });
  await check('بلاغا "خطر على طفل" من عضوين: يتوقف وحده', async () => {
    const [a, b] = [await sent(6), await sent(6)];
    assert.equal((await report(2, a, 'child_danger')).status, 200); await sent(6); assert.equal((await report(4, b, 'child_danger')).status, 200); refused(await send(6), 403, 'IMAGES_STOPPED');
  });

  await check('حذف الصورة من الإدارة: تختفي عن كل الأعضاء، وتبقى نسخة الدليل، ويُسجَّل. من يقرأ فقط لا يحذف', async () => {
    const at = await sent(2); assert.equal((await report(6, at, 'indecent_image')).status, 200); const { id } = await reportOf(6, at); reports.push(id);
    const row = await rowOf(at); const kept = await copyOf(id); const removing = (who: string) => asAdmin(who, { op: 'image-delete', reportId: id }, false);
    for (const who of ['reads', 'none']) assert.equal((await removing(who)).status, 403); assert.equal((await open(6, at)).status, 200);
    assert.deepEqual((await removing('handles')).body, { success: true, removed: true }); assert.equal(await inB2(LIVE_PREFIX + row.id), false); assert.ok(await inB2(EVIDENCE_PREFIX + kept.id));
    for (const as of [2, 4, 6]) { await notThere(as, at); const m = (await ask(as, 'group-messages', { groupId: groups[0] }, true)).body.messages.find((x: any) => x.seq === at); assert.deepEqual([m.body, m.imageRemoved, m.image], ['تم حذف الصورة', true, undefined]); }
    assert.equal((await asAdmin('handles', { view: 'image', reportId: id })).status, 200); assert.equal((await must(db.from('admin_activity_logs').select('id').eq('action', 'delete_report_image').eq('target_id', id))).length, 1);
  });

  console.log('\n-- الحذف');
  // The cleaning looks at every row: only when, by its own rules (chat_images_take), it would leave those of others
  const others = await must(db.from('chat_images').select('*').not('sender_id', 'in', `(${COUNTED.join(',')})`));
  const some = async (query: any) => (await must(query)).length > 0;
  const stays = async (i: any): Promise<boolean> => {
    if (i.dropped) return false;
    if (i.kind === 'evidence') return i.report_kind === 'chat' ? some(db.from('player_reports').select('id').eq('id', i.report_id).not('chat_body', 'is', null)) : some(db.from('group_report_messages').select('seq').eq('report_id', i.report_id).eq('is_reported', true));
    if (i.created_at < ago(50 * 24 * HOUR)) return false;
    if (await some(db.from('group_messages').select('seq').eq('sender_id', i.sender_id).eq('client_id', i.client_id).or(`deleted_at.is.null,deleted_at.gt.${ago(70 * HOUR)}`))) return true;
    const [m] = await must(db.from('chat_messages').select('*').eq('sender_id', i.sender_id).eq('client_id', i.client_id));
    if (!m) return false;
    if (m.body === 'v0:deleted') return some(db.from('chat_deleted_texts').select('seq').eq('conversation_id', m.conversation_id).eq('seq', m.seq).gt('deleted_at', ago(70 * HOUR)));
    return !m.hidden_for_sender && !m.hidden_for_recipient && some(db.from('chat_members').select('player_id').eq('conversation_id', m.conversation_id).lt('cleared_seq', m.seq));
  };
  const safe = (await Promise.all(others.map(stays))).every(Boolean);
  if (!safe) console.log('تُرك الحذف: في الجدول صورة لغير التجربة قد يحذفها التنظيف'); else {
    await check('حُذفت الرسالة للجميع: لا يفتحها أحد فوراً، وملفها يُحذف بعد 72 ساعة لا قبلها', async () => {
      await rest(); const row = await rowOf(seq); const name = LIVE_PREFIX + row.id;
      assert.equal((await ask(4, 'group-delete-for-all', { groupId: groups[0], seq })).status, 200); for (const as of [2, 4, 6]) await notThere(as, seq);
      await purgeChatImages(db); assert.ok(await inB2(name));
      await must(db.from('group_messages').update({ deleted_at: ago(73 * HOUR) }).eq('group_id', groups[0]).eq('seq', seq)); await purgeChatImages(db); assert.equal(await inB2(name), false);
    });
    await check('مُحيت المجموعة: تُحذف كل ملفات صورها، ويبقى دليل البلاغ', async () => {
      const files = (await must(db.from('chat_images').select('id').eq('kind', 'live').eq('group_id', groups[0]).not('version_id', 'is', null))).map((r: any) => LIVE_PREFIX + r.id); assert.ok(files.length > 3);
      reports.push(...(await must(db.from('group_reports').select('id').eq('group_id', groups[0]))).map((r: any) => r.id).filter((id: string) => !reports.includes(id)));
      // With the group they lose its number, and could not be found at the end
      await must(db.from('group_events').delete().eq('group_id', groups[0]));
      // The cleaning leaves an upload its first hour
      await rest(); await must(db.from('groups').delete().eq('id', groups[0])); const done = await purgeChatImages(db); assert.deepEqual(done.failed, []);
      for (const name of files) assert.equal(await inB2(name), false); assert.equal((await asAdmin('handles', { view: 'image', reportId: first.id })).status, 200);
    });
  }
} catch (e: any) {
  results.push(['التجربة', false]);
  console.log(`توقفت التجربة قبل آخرها: ${e?.message}`);
} finally {
  console.log('\n-- التنظيف');
  await check('تأكيد العمر كما كان', () => undoAge());
  await check('الصفان 14 و16 كما كانا', async () => {
    for (const [id, name] of SWITCH) if (was(id)[name] !== true) await must(db.from('system_settings').update({ version_control: was(id) }).eq('id', id));
    for (const r of await must(db.from('system_settings').select('id, version_control').in('id', [14, 16]))) assert.deepEqual(r.version_control, was(r.id));
  });
  await check('ملفات الحاوية', () => Promise.all([...seen].map(async ([name, version]) => { await deleteFile(name, version); assert.equal(await inB2(name), false); })));
  await check('المجموعتان والبلاغات والصور والعدّ والمشرفون والسجل والجلسات', async () => {
    if (groups.length) reports.push(...(await must(db.from('group_reports').select('id').in('group_id', groups))).map((r: any) => r.id));
    if (reports.length) await must(db.from('group_reports').delete().in('id', reports));
    await must(db.from('chat_image_stops').delete().eq('player_id', 6)); await must(db.from('chat_images').delete().in('sender_id', COUNTED));
    // The count of the whole app is shared: only what this trial added is taken off
    for (const used of await must(db.from('chat_image_usage').select('*').in('player_id', COUNTED))) {
      const [all] = await must(db.from('chat_image_usage').select('*').eq('player_id', 0).eq('day', used.day));
      await must(db.from('chat_image_usage').update(Object.fromEntries(['sent', 'reads', 'read_bytes'].map((k) => [k, Math.max(0, all[k] - used[k])]))).eq('player_id', 0).eq('day', used.day));
      await must(db.from('chat_image_usage').delete().eq('player_id', used.player_id).eq('day', used.day));
    }
    if (groups.length) { await must(db.from('group_events').delete().in('group_id', groups)); await must(db.from('groups').delete().in('id', groups)); }
    const ids = Object.values(admins).map((a) => a.id);
    if (ids.length) { await must(db.from('admin_activity_logs').delete().in('actor_admin_id', ids)); await must(db.from('admins').delete().in('id', ids)); }
    if (sessions.length) await must(db.from('player_sessions').delete().in('id', sessions));
    assert.equal((await must(db.from('chat_images').select('id').in('sender_id', COUNTED))).length, 0); assert.equal((await must(db.from('admins').select('id').like('username', 'trial-%'))).length, 0);
    if (groups.length) assert.equal((await must(db.from('groups').select('id').in('id', groups))).length, 0);
    if (reports.length) assert.equal((await must(db.from('group_report_messages').select('seq').in('report_id', reports))).length, 0);
  });
}
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\nنجح ${results.length - failed} من ${results.length}${has54 ? '' : '، وتغيير القائد للإعداد ينتظر SQL 54'}`);
process.exit(failed ? 1 : 0);
