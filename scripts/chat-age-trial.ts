/**
 * "Are you 13 or older?" (SQL 55), for real on matin-test, through api/friends.ts and api/admin.ts. Account test-player-6 and two admins of
 * its own; everything it made is deleted at the end. Before SQL 55 it checks that nobody is asked, and says so; after it, every case.
 *
 *   node --env-file=.env.test.local --import tsx scripts/chat-age-trial.ts
 */
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
// @ts-ignore no types: a plain script
import { ALLOWED_VARS, CHAT_KEY_VAR, checkTestEnv } from './dev-test/check-env.mjs';

const stop = (why: string): never => { console.error(`توقفت التجربة: ${why}`); process.exit(1); };
const checked = checkTestEnv(Object.fromEntries([...ALLOWED_VARS, CHAT_KEY_VAR].map((name) => [name, process.env[name] ?? ''])));
if (!checked.ok) stop(checked.errors.join(' '));
if (checked.ref !== 'ywupipojfhjetkqwbfll') stop('هذا ليس مشروع matin-test');

const { supabaseAdmin: db } = await import('../api/_lib/supabaseAdmin.js');
const { hashSessionToken } = await import('../api/_lib/playerSession.js');
const { signAdminToken } = await import('../api/_lib/jwt.js');
const { forgetAge } = await import('../api/_lib/chatAge.js');
const friends = (await import('../api/friends.js')).default as any;
const admin = (await import('../api/admin.js')).default as any;

const must = async (query: PromiseLike<{ data: any; error: any }>): Promise<any> => {
  const { data, error } = await query;
  if (error) throw new Error(`${error.code} ${error.message}`);
  return data;
};
const results: boolean[] = [];
const check = async (name: string, work: () => Promise<unknown>) => {
  try { await work(); results.push(true); console.log(`نجح: ${name}`); } catch (e: any) { results.push(false); console.log(`فشل: ${name}. ${String(e?.message).slice(0, 300)}`); }
};
const ME = 6;
const [player] = await must(db.from('players').select('username').eq('id', ME));
if (player?.username !== `test-player-${ME}`) stop('حساب الاختبار ليس كما يجب');
const [chat] = await must(db.from('system_settings').select('version_control').eq('id', 12));
if (chat?.version_control?.chatVisible !== true) stop('الشات مخفي على matin-test (الصف 12)');
const probe = await db.from('chat_age_confirmations').select('*').eq('player_id', ME);
if (probe.error && probe.error.code !== 'PGRST205') stop(`تعذر فحص SQL 55 (${probe.error.code})`);
const has55 = !probe.error;
const before = probe.data?.[0];
// SQL 56 would take the account out of them
const places = (await must(db.from('group_members').select('group_id').eq('player_id', ME).eq('status', 'active'))).map((m: any) => m.group_id);
if (has55 && places.length && (await must(db.from('groups').select('id').in('id', places).is('deleted_at', null))).length) stop('حساب الاختبار عضو في مجموعة، والتجربة تُخرجه منها');
let group: number | undefined;
// What closing takes from the account besides: put back at the end
const GROUP_TITLES = [...(await import('../api/_lib/groupNotificationText.js')).GROUP_TITLES];
const bell = await must(db.from('notifications').select('*').eq('receiver_id', String(ME)).in('title', GROUP_TITLES));
const waiting = { group_invites: 'inviter_id', group_join_requests: 'player_id' } as const;
const pending = await Promise.all((['group_invites', 'group_join_requests'] as const).map(async (table) => [table, await must(db.from(table).select('*').eq('status', 'pending').or(`player_id.eq.${ME},${waiting[table]}.eq.${ME}`))] as const));
let has56 = true;

const call = async (handler: any, bearer: string, action: string, input: Record<string, any>, method = 'POST') => {
  const res: any = { statusCode: 200, body: undefined, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; }, send(b: any) { this.body = b; return this; }, end() { return this; } };
  await handler({ method, headers: { authorization: `Bearer ${bearer}` }, query: { action, ...(method === 'GET' ? input : {}) }, body: method === 'GET' ? undefined : { action, ...input } }, res);
  return [res.statusCode as number, res.body?.code, res.body] as const;
};
const token = randomBytes(32).toString('base64url');
const sessions: string[] = [];
const admins: Record<string, { id: number; token: string }> = {};
const list = () => call(friends, token, 'chat-list', {}, 'GET');
const confirm = () => call(friends, token, 'chat-age-confirm', { confirm: true });
const deny = () => call(friends, token, 'chat-age-deny', { deny: true });
const withdraw = (who: string, withdrawn: boolean) => call(admin, admins[who].token, 'reports', { op: 'age-withdraw', username: player.username, withdrawn });
const code = async (r: Promise<readonly [number, any, any]>, status: number, name?: string) => { const [s, c, b] = await r; assert.deepEqual([s, c], [status, name], JSON.stringify(b)?.slice(0, 200)); return b; };

try {
  const at = new Date().toISOString();
  sessions.push((await must(db.from('player_sessions').insert({ player_id: ME, token_hash: hashSessionToken(token), created_at: at, last_used_at: at, expires_at: new Date(Date.now() + 3600_000).toISOString() }).select('id')))[0].id);
  for (const [who, permissions] of [['handles', null], ['reads', { reports: ['view'] }]] as const) {
    const [{ id, token_version }] = await must(db.from('admins').insert({ username: `trial-${who}-${randomBytes(4).toString('hex')}`, name: 'تجربة آلية', role: 'CO_FOUNDER', permissions, password: randomBytes(24).toString('hex') }).select('id, token_version'));
    admins[who] = { id, token: signAdminToken({ adminId: id, tv: token_version ?? 0 }, '10m') };
  }
  if (!has55) {
    await check('قبل SQL 55: لا يُسأل أحد، والشات يعمل', async () => { await code(list(), 200); await code(confirm(), 200); await code(list(), 200); });
    await check('قبل SQL 55: زر السحب يذكر الملف المطلوب، ولوحة البلاغات تعمل', async () => { assert.match((await code(withdraw('handles', true), 503)).message, /55-chat-age/); await code(call(admin, admins.handles.token, 'reports', {}, 'GET'), 200); });
  } else {
    await must(db.from('chat_age_confirmations').delete().eq('player_id', ME)); forgetAge();
    await check('لم يجب: الشات والمجموعات والصور والبطاقات مرفوضة، والأصدقاء يعملون', async () => {
      await code(list(), 403, 'AGE_REQUIRED'); await code(call(friends, token, 'chat-send', { friendId: 5, body: 'x' }), 403, 'AGE_REQUIRED'); await code(call(friends, token, 'card-state', {}, 'GET'), 403, 'AGE_REQUIRED');
      for (const [action, method] of [['group-list', 'GET'], ['chat-image', 'GET']]) assert.notEqual((await call(friends, token, action, {}, method))[0], 200);
      assert.ok(!String((await call(friends, token, 'list', {}, 'GET'))[1]).startsWith('AGE'));
    });
    await check('"لا": يُقفل، ولا يتحول إلى "نعم"، ولوحة الإدارة تعرفه. بعد الرفع يُسأل من جديد', async () => {
      await code(deny(), 200); await code(list(), 403, 'AGE_DENIED'); await code(confirm(), 403, 'AGE_DENIED'); await code(deny(), 200); await code(list(), 403, 'AGE_DENIED');
      assert.equal((await code(call(admin, admins.handles.token, 'reports', {}, 'GET'), 200)).withdrawnAges.find((p: any) => p.id === ME)?.ageWithdrawn, 'player');
      await code(withdraw('handles', false), 200); await code(list(), 403, 'AGE_REQUIRED');
    });
    await check('"نعم": يُفتح، ومرة ثانية لا تغيّر شيئاً، و"لا" بعدها لا تقفله', async () => { await code(confirm(), 200); await code(list(), 200); await code(confirm(), 200); assert.equal((await code(deny(), 200)).confirmed, true); await code(list(), 200); });
    await check('يخرج من مجموعته عند القفل، ولا يُدعى إليها، ولا يُراسل. الرد عام', async () => {
      const LEADER = 1; const leader = randomBytes(32).toString('base64url');
      sessions.push((await must(db.from('player_sessions').insert({ player_id: LEADER, token_hash: hashSessionToken(leader), created_at: at, last_used_at: at, expires_at: new Date(Date.now() + 3600_000).toISOString() }).select('id')))[0].id);
      group = (await must(db.from('groups').insert({ name: 'تجربة آلية', created_by: LEADER, client_id: randomUUID() }).select('id')))[0].id;
      await must(db.from('group_members').insert([{ group_id: group, player_id: LEADER, role: 'leader' }, { group_id: group, player_id: ME, role: 'member' }]));
      await code(withdraw('handles', true), 200);
      const [mine] = await must(db.from('group_members').select('status').eq('group_id', group).eq('player_id', ME));
      const invite = await call(friends, leader, 'group-invite', { groupId: group, playerId: ME }); assert.deepEqual([invite[0], invite[1]], [403, 'GROUP_NOT_ALLOWED']);
      const said = await call(friends, leader, 'chat-send', { friendId: ME, clientId: randomUUID(), body: 'x' }); assert.equal(said[0], 403); assert.doesNotMatch(JSON.stringify([invite[2], said[2]]), /AGE_WITHDRAWN|AGE_DENIED|عمر/);
      await code(withdraw('handles', false), 200); await code(confirm(), 200);
      has56 = mine.status === 'left'; if (!has56) console.log('  الخروج من المجموعة ينتظر تشغيل SQL 56 هنا');
    });
    await check('من يقرأ البلاغات فقط لا يسحب', async () => { assert.equal((await withdraw('reads', true))[0], 403); await code(list(), 200); });
    await check('سُحب: مرفوض فوراً ولا يفتحه بنفسه. بعد الرفع يُسأل من جديد. والاثنان في السجل', async () => {
      await code(withdraw('handles', true), 200); await code(list(), 403, 'AGE_WITHDRAWN'); await code(confirm(), 403, 'AGE_WITHDRAWN'); await code(deny(), 403, 'AGE_WITHDRAWN');
      await code(withdraw('handles', false), 200); await code(list(), 403, 'AGE_REQUIRED'); await code(confirm(), 200); await code(list(), 200);
      assert.deepEqual((await must(db.from('admin_activity_logs').select('action').eq('actor_admin_id', admins.handles.id))).map((l: any) => l.action).sort(), ['restore_chat_age', 'restore_chat_age', 'restore_chat_age', 'withdraw_chat_age', 'withdraw_chat_age']);
    });
  }
} catch (e: any) {
  results.push(false); console.log(`توقفت التجربة قبل آخرها: ${e?.message}`);
} finally {
  await check('التنظيف', async () => {
    if (has55) { await must(db.from('chat_age_confirmations').delete().eq('player_id', ME)); if (before) await must(db.from('chat_age_confirmations').insert(before)); }
    for (const [table, rows] of pending) for (const { id, status, answered_at } of rows) await must(db.from(table).update({ status, answered_at }).eq('id', id));
    if (bell.length) await must(db.from('notifications').upsert(bell));
    if (group) { await must(db.from('group_events').delete().eq('group_id', group)); await must(db.from('groups').delete().eq('id', group)); }
    const ids = Object.values(admins).map((a) => a.id);
    if (ids.length) { await must(db.from('admin_activity_logs').delete().in('actor_admin_id', ids)); await must(db.from('admins').delete().in('id', ids)); }
    if (sessions.length) await must(db.from('player_sessions').delete().in('id', sessions));
  });
}
console.log(`\nنجح ${results.filter(Boolean).length} من ${results.length}${has55 ? '' : '. SQL 55 لم يُشغَّل هنا، وحالات الرفض تنتظره'}`);
process.exit(results.every(Boolean) ? 0 : 1);
