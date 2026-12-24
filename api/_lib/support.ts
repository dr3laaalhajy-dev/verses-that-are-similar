/**
 * The support conversation between a player and the admins (SQL: supabase/hotfix/42-support-chat.sql).
 * This file: the player's side, served by api/friends.ts, and what both sides use. The admins: supportAdmin.ts.
 *   GET  support-state                                 my last request, and whether I may open one
 *   GET  support-messages { ticketId, after?, open? }  my messages after this number; open: it is in front of me
 *   POST support-open     { clientId, body }           the problem, written first
 *   POST support-send     { ticketId, clientId, body }
 *   POST support-switch   { ticketId }                 another admin: the database checks the five minutes
 *   POST support-close    { ticketId }
 *   POST support-rate     { ticketId, solved?, stars?, note? }
 *
 * Its own tables: no route here, or of the admins, reads the chat between friends, and the other way round.
 * Always with the player's session. A request of another player and one that does not exist get the same 404.
 * Texts are encrypted like the chat's (chatCrypto.ts). No text is ever logged or put in a notification.
 *
 * There is no quick timer. An admin who accepted and wrote nothing for 15 minutes loses the request when
 * somebody next looks: the player at their request, an admin with this permission at the dashboard, or the
 * daily job. Until then nothing moves, and nobody is told.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { extractBearerToken, requirePlayer } from './playerSession.js';
import { can, withPermissions } from './adminPermissions.js';
import { UNREADABLE_TEXT, chatKeyReady, openChat, sealChat } from './chatCrypto.js';
import { cleanChatBody } from './chat.js';
import { SUPPORT_SETTINGS_ROW_ID, isNotThereYet } from './chatSwitches.js';
import { quietly } from './chatLive.js';
import { broadcastNotification } from './broadcastNotification.js';
import { notifyInApp } from './inAppNotification.js';
import {
  REOPEN_AFTER_MS, REQUEUE_AFTER_MS, SUPPORT_ADMIN_URL, SUPPORT_BACK_TITLE, SUPPORT_NOTE_MAX, SUPPORT_PLAYER_URL, SUPPORT_REQUEST_TITLE,
  SUPPORT_TEXT_MAX, SUPPORT_TEXT_MIN, SWITCH_AFTER_MS,
} from './supportText.js';

export const SUPPORT_ACTIONS: ReadonlySet<string> = new Set([
  'support-state', 'support-messages', 'support-open', 'support-send', 'support-switch', 'support-close', 'support-rate',
]);
export { SUPPORT_SETTINGS_ROW_ID };
/** Messages in one answer; the app asks again while there are more. */
export const SUPPORT_PAGE = 200;
export const SUPPORT_KEEP_DAYS = 365;
/** An open conversation is asked for every 4 seconds. */
const OPEN_MS = 20_000;

export const SUPPORT_MSG = {
  hidden: 'خدمة الدعم غير متاحة حالياً',
  auth: 'سجّل الدخول من جديد أو حدّث التطبيق للتواصل مع الإدارة',
  stopped: 'خدمة الدعم متوقفة مؤقتاً، حاول لاحقاً',
  notFound: 'المحادثة غير موجودة',
  badRequest: 'طلب غير صالح',
  tooShort: `اشرح مشكلتك في ${SUPPORT_TEXT_MIN} أحرف على الأقل`,
  empty: 'اكتب رسالة أولاً',
  tooLong: `النص يجب ألا يزيد على ${SUPPORT_TEXT_MAX} حرف`,
  exists: 'لديك طلب مفتوح مع الإدارة',
  blocked: 'خدمة الدعم غير متاحة لحسابك',
  cooldown: 'انتظر دقائق قليلة قبل فتح طلب جديد',
  rate: 'أرسلت رسائل كثيرة، انتظر قليلاً ثم حاول مرة أخرى',
  notActive: 'المحادثة غير مفتوحة الآن',
  tooEarly: 'يمكنك طلب مشرف آخر إذا لم يرد عليك المشرف خلال 5 دقائق',
  rateEmpty: 'اختر تقييماً أو اكتب ملاحظة',
  noteTooLong: `الملاحظة يجب ألا تزيد على ${SUPPORT_NOTE_MAX} حرف`,
  rated: 'أرسلت تقييمك من قبل',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const cleanUuid = (value: unknown): string | null => (typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null);
export function positive(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** The data, or a throw: every database failure ends as "try again", never as an empty answer. */
export async function must<T = any>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw Object.assign(new Error(String(error.code || 'db')), { code: String(error.code || 'db') });
  return data;
}

/** Hidden unless the switch says otherwise: a missing row or a failed read hides it too. */
export async function readSupportVisible(db: any = supabaseAdmin): Promise<boolean> {
  try {
    const { data, error } = await db.from('system_settings').select('*').eq('id', SUPPORT_SETTINGS_ROW_ID).maybeSingle();
    return !error && data?.version_control?.supportVisible === true;
  } catch {
    return false;
  }
}

export type Side = 'player' | 'admin';
/** What a text is tied to: it opens only as this player's support conversation, on this side of it. */
const owner = (playerId: number, side: Side) => `support:${playerId}:${side}`;
export const sealSupport = (text: string, playerId: number, side: Side): string => sealChat(text, owner(playerId, side));
export const openSupport = (body: string, playerId: number, side: Side): string | null => openChat(body, owner(playerId, side));

/** The messages after this number, oldest first. When none of them opens the key is the wrong one, and it throws. */
export async function readTicketMessages(ticket: any, after: number) {
  const rows = await must<any[]>(
    supabaseAdmin.from('support_messages').select('*').eq('ticket_id', ticket.id).gt('seq', after).order('seq', { ascending: true }).limit(SUPPORT_PAGE + 1)
  ) || [];
  const page = rows.slice(0, SUPPORT_PAGE);
  const texts = page.map((r) => openSupport(r.body, Number(ticket.player_id), r.sender));
  if (page.length && texts.every((t) => t === null)) throw new Error('the key does not open the support messages');
  return {
    messages: page.map((r, i) => ({
      seq: Number(r.seq), from: r.sender as Side, ...(r.sender === 'admin' ? { name: r.admin_name || 'الإدارة' } : {}),
      body: texts[i] ?? UNREADABLE_TEXT, createdAt: r.created_at,
    })),
    more: rows.length > SUPPORT_PAGE,
  };
}

/** Marks it read by this side, and in front of them now. Written only when something changes. */
export async function markOpen(ticket: any, side: Side): Promise<void> {
  const [read, until] = side === 'player' ? ['player_read_seq', 'player_open_until'] : ['admin_read_seq', 'admin_open_until'];
  const seen = Number(ticket[read]) >= Number(ticket.last_seq);
  const fresh = Date.parse(ticket[until]) > Date.now() + OPEN_MS / 2;
  if (seen && (fresh || ticket.status === 'closed')) return;
  await must(supabaseAdmin.from('support_tickets')
    .update({ [read]: Number(ticket.last_seq), [until]: new Date(Date.now() + OPEN_MS).toISOString() })
    .eq('id', ticket.id).lte(read, Number(ticket.last_seq)));
}
const openNow = (until: any): boolean => Boolean(until) && Date.parse(until) > Date.now();

// --- telling the two sides ------------------------------------------------

/** To the player's phone only: no text of the conversation, and nothing kept in the table of notifications. */
export const pushPlayer = (ticket: any, body: string): Promise<void> => (openNow(ticket.player_open_until) ? Promise.resolve() : push([Number(ticket.player_id)], body, SUPPORT_PLAYER_URL));
const push = (playerIds: number[], body: string, route: string): Promise<void> => quietly('support notification', async () => {
  if (!playerIds.length) return;
  await broadcastNotification({
    title: 'متين', body, targetUrl: route, receiverIds: playerIds.map(String),
    metadata: { type: 'SUPPORT', route }, savedNotification: { transient: true }, tag: 'support',
  });
});

export interface SupportAdmin { id: number; role: string; playerId: number | null; handles: boolean }
/** The admins who have the support now: not revoked, not paused, and with the founder's tick. */
export const supportAdmins = async (): Promise<SupportAdmin[]> => (await readSupportAdmins()).admins;
/** Throws unless the admins were read. ready: with their permissions too, so that an empty list means nobody. */
async function readSupportAdmins(): Promise<{ admins: SupportAdmin[]; ready: boolean }> {
  const { data, error, ready } = await withPermissions<{ data: any; error: any }>('id, role, canManageUsers, player_id', (columns) => (
    supabaseAdmin.from('admins').select(columns).is('revoked_at', null)
  ));
  if (error || !Array.isArray(data)) throw new Error('admins');
  const admins = data.filter((a: any) => can({ ...a, canManageUsers: false }, 'support', 'view')).map((a: any) => ({
    id: Number(a.id), role: a.role, playerId: Number(a.player_id) || null, handles: can({ ...a, canManageUsers: false }, 'support', 'handle'),
  }));
  return { admins, ready };
}

/** "طلب دعم جديد" in the bell of the admins who can accept it, and on their phones. Says nothing of the problem or the player. */
export async function announce(admins: SupportAdmin[], again: boolean, exceptAdmin: number | null, ownerId: number): Promise<void> {
  const body = again ? 'طلب دعم عاد إلى القائمة وينتظر مشرفاً. اضغط لفتح الطلبات.' : 'لاعب ينتظر الرد. اضغط لفتح طلبات الدعم.';
  const ids = admins.filter((a) => a.handles && a.playerId && a.id !== exceptAdmin && a.playerId !== ownerId).map((a) => a.playerId!);
  await quietly('support notice', async () => {
    await Promise.all(ids.map((id) => notifyInApp(id, { title: SUPPORT_REQUEST_TITLE, body }, SUPPORT_ADMIN_URL)));
  });
  await push(ids, SUPPORT_REQUEST_TITLE, SUPPORT_ADMIN_URL);
}

/**
 * Gives back to the list what its admin left (see the top of the file). Each request is told about once.
 * An admin who is not in the list loses their conversations, so without a sure list of who has the permission
 * nothing is asked of the database: false, and the next look tries again.
 */
export async function requeueStale(): Promise<boolean> {
  const { admins, ready } = await readSupportAdmins().catch(() => ({ admins: [] as SupportAdmin[], ready: false }));
  if (!ready) {
    console.warn('[support] permissions not read: no request was given back');
    return false;
  }
  const back = await must<any[]>(supabaseAdmin.rpc('support_requeue', { p_allowed: admins.filter((a) => a.handles).map((a) => a.id) })) || [];
  await Promise.all(back.map(async (row) => {
    const adminId = Number(row.admin_id) || null;
    const before = row.reason === 'silent' ? admins.find((a) => a.id === adminId)?.playerId : null;
    await Promise.all([
      push([Number(row.player_id)], 'نبحث لك عن مشرف آخر', SUPPORT_PLAYER_URL),
      announce(admins, true, adminId, Number(row.player_id)),
      before ? notifyInApp(before, { title: SUPPORT_BACK_TITLE, body: 'قبلت طلب دعم ولم ترسل رسالة خلال 15 دقيقة، فعاد إلى قائمة الطلبات.' }, SUPPORT_ADMIN_URL) : null,
      before ? push([before], 'عاد طلب الدعم إلى القائمة لأنك لم ترد خلال 15 دقيقة', SUPPORT_ADMIN_URL) : null,
    ]);
  }));
  return true;
}
const isStale = (t: any): boolean => t.status === 'active'
  && (t.admin_id == null || (!t.admin_first_at && Date.parse(t.accepted_at) <= Date.now() - REQUEUE_AFTER_MS));

export const ticketById = (id: number): Promise<any | null> => must(supabaseAdmin.from('support_tickets').select('*').eq('id', id).maybeSingle());
/** Also when the other side closed it a moment before: null then. byAdmin: only while it is this admin's. */
export const closeTicket = (id: number, by: Side, byAdmin?: number): Promise<any | null> => {
  let query = supabaseAdmin.from('support_tickets').update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: by }).eq('id', id).neq('status', 'closed');
  if (byAdmin) query = query.eq('admin_id', byAdmin);
  return must(query.select('id, player_id, player_open_until').maybeSingle());
};

// --- the player -------------------------------------------------------------

export async function handleSupportAction(action: string, req: VercelRequest, res: VercelResponse) {
  const isRead = action === 'support-state' || action === 'support-messages';
  if (req.method !== (isRead ? 'GET' : 'POST')) return res.status(405).json({ error: 'Method not allowed' });
  if (!(await readSupportVisible())) return res.status(403).json({ code: 'SUPPORT_HIDDEN', error: SUPPORT_MSG.hidden });
  if (!extractBearerToken(req)) return res.status(401).json({ code: 'SUPPORT_AUTH_REQUIRED', error: SUPPORT_MSG.auth });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;
  if (!chatKeyReady()) {
    console.error('[support] stopped: CHAT_ENCRYPTION_KEY is missing or is not 64 hex characters');
    return res.status(503).json({ code: 'SUPPORT_STOPPED', error: SUPPORT_MSG.stopped });
  }
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (action === 'support-state') return await readState(me, res);
    if (action === 'support-open') return await openTicket(me, req.body, res);

    const input: any = isRead ? req.query : req.body;
    const ticketId = positive(input?.ticketId);
    let ticket = ticketId ? await ticketById(ticketId) : null;
    if (!ticket || Number(ticket.player_id) !== me) return res.status(404).json({ error: SUPPORT_MSG.notFound });
    if (isStale(ticket) && action !== 'support-close') {
      await requeueStale();
      ticket = await ticketById(ticketId!);
      if (!ticket) return res.status(404).json({ error: SUPPORT_MSG.notFound });
    }

    if (action === 'support-messages') {
      const page = await readTicketMessages(ticket, positive(input.after) ?? 0);
      if (input.open === '1') await markOpen(ticket, 'player');
      return res.status(200).json({ ticket: await shownTicket(ticket), ...page });
    }
    if (action === 'support-send') return await sendAsPlayer(me, ticket, input, res);
    if (action === 'support-switch') return await switchAdmin(me, ticket, res);
    if (action === 'support-close') {
      await closeTicket(ticketId!, 'player');
      return res.status(200).json({ success: true });
    }
    return await rate(ticket, input, res);
  } catch (e: any) {
    console.error(`[support] ${action} failed: ${e?.message}`);
    return res.status(503).json({ code: 'SUPPORT_UNAVAILABLE', error: SUPPORT_MSG.failed });
  }
}

/** The request as its player sees it: never the admin's number or real name. */
async function shownTicket(t: any) {
  const answeredAt = t.admin_first_at ? Date.parse(t.admin_first_at) : Date.now();
  const canRate = t.status === 'closed' && t.admin_id != null
    && !(await must<any>(supabaseAdmin.from('support_ratings').select('id').eq('ticket_id', t.id).maybeSingle()));
  return {
    id: Number(t.id), status: t.status, createdAt: t.created_at, lastSeq: Number(t.last_seq),
    ...(t.status !== 'waiting' && t.admin_name ? { adminName: t.admin_name } : {}),
    unread: Number(t.last_seq) > Number(t.player_read_seq),
    /** It was with an admin before. */
    requeued: t.status === 'waiting' && Boolean(t.requeued_at),
    canSwitch: t.status === 'active' && answeredAt - Date.parse(t.accepted_at) >= SWITCH_AFTER_MS,
    canRate,
    ...(t.closed_at ? { closedAt: t.closed_at, closedBy: t.closed_by } : {}),
  };
}

const lastTicket = async (me: number): Promise<any | null> => (await must<any[]>(
  supabaseAdmin.from('support_tickets').select('*').eq('player_id', me).order('id', { ascending: false }).limit(1)
))?.[0] ?? null;

async function readState(me: number, res: VercelResponse) {
  const [found, block] = await Promise.all([
    lastTicket(me), must<any>(supabaseAdmin.from('support_blocks').select('player_id').eq('player_id', me).maybeSingle()),
  ]);
  let ticket = found;
  if (ticket && isStale(ticket)) {
    await requeueStale();
    ticket = await lastTicket(me);
  }
  const retryAt = ticket?.closed_at ? Date.parse(ticket.closed_at) + REOPEN_AFTER_MS : 0;
  return res.status(200).json({
    ticket: ticket ? await shownTicket(ticket) : null,
    ...(block ? { blocked: true } : {}),
    ...(retryAt > Date.now() ? { retryAt: new Date(retryAt).toISOString() } : {}),
  });
}

async function openTicket(me: number, body: any, res: VercelResponse) {
  const clientId = cleanUuid(body?.clientId);
  if (!clientId) return res.status(400).json({ error: SUPPORT_MSG.badRequest });
  const text = cleanChatBody(body?.body);
  const length = [...text].length;
  if (length < SUPPORT_TEXT_MIN) return res.status(400).json({ error: SUPPORT_MSG.tooShort });
  if (length > SUPPORT_TEXT_MAX) return res.status(400).json({ error: SUPPORT_MSG.tooLong });
  const result = await must<any>(supabaseAdmin.rpc('support_open', { p_player: me, p_client_id: clientId, p_body: sealSupport(text, me, 'player') }));
  switch (result?.status) {
    case 'opened':
      await supportAdmins().then((admins) => announce(admins, false, null, me), () => console.warn('[support] nobody was told of a new request'));
      return res.status(200).json({ ticketId: Number(result.ticket_id) });
    case 'exists': return res.status(409).json({ code: 'SUPPORT_EXISTS', error: SUPPORT_MSG.exists });
    case 'blocked': return res.status(403).json({ code: 'SUPPORT_BLOCKED', error: SUPPORT_MSG.blocked });
    case 'cooldown': return res.status(429).json({ code: 'SUPPORT_COOLDOWN', error: SUPPORT_MSG.cooldown, retryAt: result.retry_at });
    default: throw new Error('support_open');
  }
}

/** One text of a conversation, checked: the clean text, or why not. */
export function messageText(input: any): { text: string; clientId: string } | { error: string } {
  const clientId = cleanUuid(input?.clientId);
  if (!clientId) return { error: SUPPORT_MSG.badRequest };
  const text = cleanChatBody(input?.body);
  if (!text) return { error: SUPPORT_MSG.empty };
  return [...text].length > SUPPORT_TEXT_MAX ? { error: SUPPORT_MSG.tooLong } : { text, clientId };
}

async function sendAsPlayer(me: number, ticket: any, input: any, res: VercelResponse) {
  const message = messageText(input);
  if ('error' in message) return res.status(400).json({ error: message.error });
  const result = await must<any>(supabaseAdmin.rpc('support_send', {
    p_ticket: Number(ticket.id), p_side: 'player', p_actor: me, p_client_id: message.clientId, p_body: sealSupport(message.text, me, 'player'),
  }));
  switch (result?.status) {
    case 'sent':
      // The admin is told that something came, not what
      if (!openNow(ticket.admin_open_until)) {
        const admin = await supportAdmins().then((all) => all.find((a) => a.id === Number(ticket.admin_id)), () => undefined);
        if (admin?.playerId) await push([admin.playerId], 'رسالة جديدة في محادثة الدعم', SUPPORT_ADMIN_URL);
      }
    // falls through
    case 'duplicate': return res.status(200).json({ seq: Number(result.seq), createdAt: result.created_at });
    case 'not_active': return res.status(409).json({ code: 'SUPPORT_NOT_ACTIVE', error: SUPPORT_MSG.notActive });
    case 'rate_limited': return res.status(429).json({ code: 'SUPPORT_RATE_LIMIT', error: SUPPORT_MSG.rate });
    case 'not_found': return res.status(404).json({ error: SUPPORT_MSG.notFound });
    default: throw new Error('support_send');
  }
}

async function switchAdmin(me: number, ticket: any, res: VercelResponse) {
  const result = await must<any>(supabaseAdmin.rpc('support_switch', { p_ticket: Number(ticket.id), p_player: me }));
  switch (result?.status) {
    case 'released':
      await supportAdmins().then((admins) => announce(admins, true, Number(result.admin_id) || null, me), () => undefined);
      return res.status(200).json({ success: true });
    case 'too_early': return res.status(409).json({ code: 'SUPPORT_TOO_EARLY', error: SUPPORT_MSG.tooEarly });
    case 'not_active': return res.status(409).json({ code: 'SUPPORT_NOT_ACTIVE', error: SUPPORT_MSG.notActive });
    case 'not_found': return res.status(404).json({ error: SUPPORT_MSG.notFound });
    default: throw new Error('support_switch');
  }
}

/** Every part is optional, but not all of them. The numbers are kept without the player; the note with the request. */
async function rate(ticket: any, input: any, res: VercelResponse) {
  const { solved, stars } = input;
  if ((solved !== undefined && typeof solved !== 'boolean') || (stars !== undefined && !(Number.isInteger(stars) && stars >= 1 && stars <= 5))) {
    return res.status(400).json({ error: SUPPORT_MSG.badRequest });
  }
  const note = cleanChatBody(input.note);
  if ([...note].length > SUPPORT_NOTE_MAX) return res.status(400).json({ error: SUPPORT_MSG.noteTooLong });
  if (solved === undefined && stars === undefined && !note) return res.status(400).json({ error: SUPPORT_MSG.rateEmpty });
  if (ticket.status !== 'closed' || ticket.admin_id == null) return res.status(409).json({ error: SUPPORT_MSG.notActive });
  if (await must(supabaseAdmin.from('support_ratings').select('id').eq('ticket_id', ticket.id).maybeSingle())) {
    return res.status(409).json({ error: SUPPORT_MSG.rated });
  }
  // The note first: if the second step fails the app can send all of it again
  if (note) {
    await must(supabaseAdmin.from('support_tickets').update({ rating_note: sealSupport(note, Number(ticket.player_id), 'player') }).eq('id', ticket.id));
  }
  const { error } = await supabaseAdmin.from('support_ratings').insert({ ticket_id: ticket.id, admin_id: ticket.admin_id, solved: solved ?? null, stars: stars ?? null });
  if (error?.code === '23505') return res.status(409).json({ error: SUPPORT_MSG.rated });
  if (error) throw new Error(String(error.code || 'db'));
  return res.status(200).json({ success: true });
}

/**
 * The daily job: deletes what is a year old, then gives back what was left. Never throws. Before SQL 42 the
 * first step finds no table, and all of it is passed over in silence.
 */
export async function purgeOldSupport(db: any, now = Date.now()): Promise<{ failed: string[] }> {
  const before = new Date(now - SUPPORT_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const failed: string[] = [];
  const steps: [string, () => Promise<unknown>][] = [
    ['closed', () => must(db.from('support_tickets').delete().lt('closed_at', before))],
    // Left open by both sides
    ['open', () => must(db.from('support_tickets').delete().neq('status', 'closed').lt('last_message_at', before))],
    ['ratings', () => must(db.from('support_ratings').delete().lt('created_at', before))],
    ['requeue', async () => { if (!(await requeueStale())) throw new Error('permissions'); }],
  ];
  for (const [name, work] of steps) {
    try {
      await work();
    } catch (e: any) {
      if (isNotThereYet(e?.message)) return { failed };
      failed.push(name);
      console.error(`[support] ${name} not cleaned (code ${String(e?.message || 'unknown').slice(0, 16)})`);
    }
  }
  return { failed };
}
