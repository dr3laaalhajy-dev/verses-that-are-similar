/**
 * The support conversations as the admins see them: /api/admin?action=support (SQL 42, rules in support.ts).
 * api/admin.ts has checked the admin's token and the permission: 'view' for a GET, 'handle' for a POST.
 *   GET  view=count                               waiting requests, and unread ones of mine
 *   GET  view=list     &before                    waiting, open and closed; before: older closed ones
 *   GET  view=messages &ticketId &after &open
 *   GET  view=team                                the founder: each admin's numbers, the notes, who is refused
 *   POST op: accept | send | close | name, and for the founder: delete | block
 *
 * Who reads what: a request that waits, everybody with 'view'. Once accepted, only its admin and the
 * founder, as the player was told. For anybody else it does not exist (404).
 */
import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { NOT_ALLOWED } from './adminPermissions.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { UNREADABLE_TEXT, chatKeyReady } from './chatCrypto.js';
import { cleanChatBody } from './chat.js';
import { normalizeArabicText } from './arabicText.js';
import type { CurrentAdmin } from './adminAuth.js';
import {
  SUPPORT_MSG, closeTicket, markOpen, messageText, must, openSupport, positive, pushPlayer, readSupportVisible,
  readTicketMessages, requeueStale, sealSupport, ticketById,
} from './support.js';
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, greeting, shownAdminName } from './supportText.js';

const LIST_MAX = 100;
const CLOSED_PAGE = 50;
const NOTES_MAX = 100;
/** The tables or the functions of SQL 42 are not there. */
const NO_SQL = new Set(['42P01', 'PGRST205', 'PGRST202', '42883']);

export const SUPPORT_ADMIN_MSG = {
  needsSql: 'محادثات الدعم تحتاج تشغيل ملف 42-support-chat.sql أولاً',
  taken: 'قبله مشرف آخر',
  closed: 'أُغلق هذا الطلب',
  barred: 'طلب اللاعب مشرفاً آخر غيرك، فلا يمكنك قبوله الآن',
  own: 'هذا طلبك أنت، يقبله مشرف آخر',
  needsName: 'اكتب اسمك الذي يظهر للاعبين أولاً',
  badName: `الاسم من ${DISPLAY_NAME_MIN} إلى ${DISPLAY_NAME_MAX} حرفاً، بلا لقب المؤسس أو المشرف`,
  expired: 'مضت 15 دقيقة بلا رسالة منك، فعاد الطلب إلى القائمة',
  notYours: 'هذه المحادثة ليست معك الآن',
} as const;

const refuse = (res: VercelResponse, status: number, message: string, code?: string) => res.status(status).json({ message, ...(code ? { code } : {}) });

export async function handleAdminSupport(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  if (req.method !== 'GET' && req.method !== 'POST') return refuse(res, 405, 'Method not allowed');
  res.setHeader('Cache-Control', 'no-store');
  if (!chatKeyReady()) return refuse(res, 503, 'محادثات الدعم متوقفة: مفتاح التشفير CHAT_ENCRYPTION_KEY غير مضبوط على الخادم', 'SUPPORT_STOPPED');
  const isFounder = admin.role === 'FOUNDER';
  const what = String((req.method === 'GET' ? req.query.view : req.body?.op) || '');
  try {
    if (req.method === 'GET') {
      if (what === 'count') return await count(admin, res);
      if (what === 'list') return await list(admin, isFounder, positive(req.query.before), res);
      if (what === 'messages') return await messages(admin, isFounder, req.query, res);
      if (what === 'team') return isFounder ? await team(res) : refuse(res, 403, NOT_ALLOWED);
      return refuse(res, 400, SUPPORT_MSG.badRequest);
    }
    if (what === 'accept') return await accept(admin, req.body, res);
    if (what === 'send') return await send(admin, req.body, res);
    if (what === 'close') return await close(admin, isFounder, req.body, res);
    if (what === 'name') return await saveName(admin, req.body, res);
    if (what === 'delete' || what === 'block') {
      if (!isFounder) return refuse(res, 403, NOT_ALLOWED);
      return what === 'delete' ? await remove(admin, req.body, res) : await block(admin, req.body, res);
    }
    return refuse(res, 400, SUPPORT_MSG.badRequest);
  } catch (e: any) {
    if (NO_SQL.has(String(e?.code))) return refuse(res, 503, SUPPORT_ADMIN_MSG.needsSql, 'SUPPORT_NEEDS_SQL');
    console.error(`[support] admin ${what} failed: ${e?.message}`);
    return refuse(res, 503, SUPPORT_MSG.failed);
  }
}

const displayName = async (adminId: number): Promise<string | null> =>
  (await must<any>(supabaseAdmin.from('support_admins').select('display_name').eq('admin_id', adminId).maybeSingle()))?.display_name ?? null;

async function playersById(ids: number[]): Promise<Map<number, any>> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return new Map();
  const rows = await must<any[]>(supabaseAdmin.from('players').select('id, name, username, uniquePlayerId').in('id', wanted));
  return new Map((rows || []).map((p) => [Number(p.id), { id: Number(p.id), name: p.name ?? '', username: p.username ?? '', uniquePlayerId: p.uniquePlayerId ?? null }]));
}

const tickets = () => supabaseAdmin.from('support_tickets').select('*');
const isUnread = (t: any) => Number(t.last_seq) > Number(t.admin_read_seq);
const barred = (t: any, adminId: number) => Number(t.barred_admin_id) === adminId && Date.parse(t.barred_until) > Date.now();

async function count(admin: CurrentAdmin, res: VercelResponse) {
  await requeueStale();
  const [waiting, mine] = await Promise.all([
    must<any[]>(tickets().eq('status', 'waiting').limit(LIST_MAX)),
    must<any[]>(tickets().eq('status', 'active').eq('admin_id', admin.id).limit(LIST_MAX)),
  ]);
  return res.status(200).json({ waiting: (waiting || []).length, unread: (mine || []).filter(isUnread).length });
}

/** What the dashboard shows of one request. */
const shown = (t: any, admin: CurrentAdmin, players: Map<number, any>) => ({
  id: Number(t.id), status: t.status, player: players.get(Number(t.player_id)) ?? null,
  adminName: t.admin_name ?? null, mine: Number(t.admin_id) === admin.id,
  createdAt: t.created_at, acceptedAt: t.accepted_at ?? null, lastMessageAt: t.last_message_at, lastSeq: Number(t.last_seq),
  /** Nothing written yet by its admin: it goes back 15 minutes after the acceptance. */
  silent: t.status === 'active' && !t.admin_first_at,
  ...(t.closed_at ? { closedAt: t.closed_at, closedBy: t.closed_by } : {}),
});

async function list(admin: CurrentAdmin, isFounder: boolean, before: number | null, res: VercelResponse) {
  if (!before) await requeueStale();
  const seen = (query: any) => (isFounder ? query : query.eq('admin_id', admin.id));
  let closedQuery = seen(tickets().eq('status', 'closed'));
  if (before) closedQuery = closedQuery.lt('id', before);
  const [waiting, open, closed, name, visible] = await Promise.all([
    before ? [] : must<any[]>(tickets().eq('status', 'waiting').order('id', { ascending: true }).limit(LIST_MAX)),
    before ? [] : must<any[]>(seen(tickets().eq('status', 'active')).order('id', { ascending: false }).limit(LIST_MAX)),
    must<any[]>(closedQuery.order('id', { ascending: false }).limit(CLOSED_PAGE + 1)),
    displayName(admin.id), readSupportVisible(),
  ]);
  const page = closed.slice(0, CLOSED_PAGE);
  const [players, problems] = await Promise.all([
    playersById([...waiting, ...open, ...page].map((t) => Number(t.player_id))),
    waiting.length ? must<any[]>(supabaseAdmin.from('support_messages').select('ticket_id, body').eq('seq', 1).in('ticket_id', waiting.map((t) => t.id))) : [],
  ]);
  const bodies = new Map(problems.map((m) => [Number(m.ticket_id), m.body]));
  return res.status(200).json({
    visible, displayName: name,
    waiting: waiting.map((t) => ({
      ...shown(t, admin, players),
      text: openSupport(bodies.get(Number(t.id)) ?? '', Number(t.player_id), 'player') || UNREADABLE_TEXT,
      requeued: Boolean(t.requeued_at),
      ...(barred(t, admin.id) ? { refused: SUPPORT_ADMIN_MSG.barred } : Number(t.player_id) === admin.player_id ? { refused: SUPPORT_ADMIN_MSG.own } : {}),
    })),
    open: open.map((t) => ({ ...shown(t, admin, players), unread: Number(t.admin_id) === admin.id && isUnread(t) })),
    closed: page.map((t) => shown(t, admin, players)),
    moreClosed: closed.length > CLOSED_PAGE,
  });
}

/** The request, when this admin may read it. */
async function readable(admin: CurrentAdmin, isFounder: boolean, id: unknown): Promise<any | null> {
  const ticketId = positive(id);
  const ticket = ticketId ? await ticketById(ticketId) : null;
  return ticket && (isFounder || ticket.status === 'waiting' || Number(ticket.admin_id) === admin.id) ? ticket : null;
}

async function messages(admin: CurrentAdmin, isFounder: boolean, input: any, res: VercelResponse) {
  await requeueStale();
  const ticket = await readable(admin, isFounder, input.ticketId);
  if (!ticket) return refuse(res, 404, SUPPORT_MSG.notFound);
  const [page, players, rating] = await Promise.all([
    readTicketMessages(ticket, positive(input.after) ?? 0),
    playersById([Number(ticket.player_id)]),
    isFounder && ticket.status === 'closed' ? must<any>(supabaseAdmin.from('support_ratings').select('*').eq('ticket_id', ticket.id).maybeSingle()) : null,
  ]);
  if (input.open === '1' && Number(ticket.admin_id) === admin.id) await markOpen(ticket, 'admin');
  return res.status(200).json({
    ticket: { ...shown(ticket, admin, players), ...(rating ? { rating: { solved: rating.solved ?? null, stars: rating.stars ?? null, note: noteOf(ticket) } } : {}) },
    ...page,
  });
}
const noteOf = (t: any): string | null => (t.rating_note ? openSupport(t.rating_note, Number(t.player_id), 'player') ?? UNREADABLE_TEXT : null);

async function accept(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const ticketId = positive(body?.ticketId);
  if (!ticketId) return refuse(res, 400, SUPPORT_MSG.badRequest);
  const [ticket, name] = await Promise.all([ticketById(ticketId), displayName(admin.id)]);
  if (!ticket) return refuse(res, 404, SUPPORT_MSG.notFound);
  if (Number(ticket.player_id) === admin.player_id) return refuse(res, 403, SUPPORT_ADMIN_MSG.own);
  if (!name) return refuse(res, 409, SUPPORT_ADMIN_MSG.needsName, 'SUPPORT_NEEDS_NAME');
  const result = await must<any>(supabaseAdmin.rpc('support_accept', {
    p_ticket: ticketId, p_admin: admin.id, p_admin_name: shownAdminName(admin.role, name),
    p_client_id: randomUUID(), p_body: sealSupport(greeting(admin.role, name), Number(ticket.player_id), 'admin'),
  }));
  switch (result?.status) {
    case 'accepted':
      await pushPlayer(ticket, 'قبل مشرف طلبك، اضغط لفتح المحادثة');
    // falls through
    case 'mine': return res.status(200).json({ success: true });
    case 'taken': return refuse(res, 409, SUPPORT_ADMIN_MSG.taken, 'SUPPORT_TAKEN');
    case 'closed': return refuse(res, 409, SUPPORT_ADMIN_MSG.closed, 'SUPPORT_TAKEN');
    case 'barred': return refuse(res, 409, SUPPORT_ADMIN_MSG.barred);
    case 'not_found': return refuse(res, 404, SUPPORT_MSG.notFound);
    default: throw new Error('support_accept');
  }
}

async function send(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const message = messageText(body);
  if ('error' in message) return refuse(res, 400, message.error);
  const ticketId = positive(body?.ticketId);
  const ticket = ticketId ? await ticketById(ticketId) : null;
  // The founder reads every conversation, and writes only in their own
  if (!ticket || Number(ticket.admin_id) !== admin.id) return refuse(res, 404, SUPPORT_ADMIN_MSG.notYours);
  const result = await must<any>(supabaseAdmin.rpc('support_send', {
    p_ticket: ticketId, p_side: 'admin', p_actor: admin.id, p_client_id: message.clientId, p_body: sealSupport(message.text, Number(ticket.player_id), 'admin'),
  }));
  switch (result?.status) {
    case 'sent':
      await pushPlayer(ticket, 'رد جديد من الإدارة');
    // falls through
    case 'duplicate': return res.status(200).json({ seq: Number(result.seq), createdAt: result.created_at });
    case 'expired':
      await requeueStale();
      return refuse(res, 409, SUPPORT_ADMIN_MSG.expired);
    case 'not_active': return refuse(res, 409, SUPPORT_ADMIN_MSG.closed);
    case 'not_yours':
    case 'not_found': return refuse(res, 404, SUPPORT_ADMIN_MSG.notYours);
    default: throw new Error('support_send');
  }
}

async function close(admin: CurrentAdmin, isFounder: boolean, body: any, res: VercelResponse) {
  const ticket = await readable(admin, isFounder, body?.ticketId);
  if (!ticket || (!isFounder && Number(ticket.admin_id) !== admin.id)) return refuse(res, 404, SUPPORT_ADMIN_MSG.notYours);
  const closed = await closeTicket(Number(ticket.id), 'admin', isFounder ? undefined : admin.id);
  if (closed) await pushPlayer(closed, 'انتهت محادثتك مع الإدارة');
  return res.status(200).json({ success: true });
}

/** The role is added by the server: nobody can type it, or the founder's. */
export function cleanDisplayName(value: unknown): string | null {
  const name = cleanChatBody(value).replace(/\s+/g, ' ');
  const length = [...name].length;
  // The normal form drops Latin letters, and the hamza of "مؤسس"
  const plain = `${normalizeArabicText(name)} ${name.toLowerCase()}`;
  return length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX || /م[ؤو]?سس|مشرف|founder|admin/.test(plain) ? null : name;
}

async function saveName(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const name = cleanDisplayName(body?.name);
  if (!name) return refuse(res, 400, SUPPORT_ADMIN_MSG.badName);
  await must(supabaseAdmin.from('support_admins').upsert({ admin_id: admin.id, display_name: name, updated_at: new Date().toISOString() }, { onConflict: 'admin_id' }));
  return res.status(200).json({ displayName: name });
}

async function team(res: VercelResponse) {
  const [stats, names, noted, blocks] = await Promise.all([
    must<any[]>(supabaseAdmin.rpc('support_stats')),
    must<any[]>(supabaseAdmin.from('support_admins').select('admin_id, display_name')),
    must<any[]>(tickets().not('rating_note', 'is', null).order('id', { ascending: false }).limit(NOTES_MAX)),
    must<any[]>(supabaseAdmin.from('support_blocks').select('player_id, created_at').order('created_at', { ascending: false }).limit(LIST_MAX)),
  ]);
  const ids = [...new Set([...stats.map((s) => Number(s.admin_id)), ...names.map((n) => Number(n.admin_id))])];
  const [admins, ratings, players] = await Promise.all([
    ids.length ? must<any[]>(supabaseAdmin.from('admins').select('id, name, username, role').in('id', ids)) : [],
    noted.length ? must<any[]>(supabaseAdmin.from('support_ratings').select('ticket_id, solved, stars, created_at').in('ticket_id', noted.map((t) => t.id))) : [],
    playersById(blocks.map((b) => Number(b.player_id))),
  ]);
  const ratingOf = new Map(ratings.map((r) => [Number(r.ticket_id), r]));
  return res.status(200).json({
    admins: admins.map((a) => {
      const s = stats.find((x) => Number(x.admin_id) === Number(a.id));
      const answers = Number(s?.solved_answers) || 0;
      return {
        id: Number(a.id), name: a.name || a.username || '', displayName: names.find((n) => Number(n.admin_id) === Number(a.id))?.display_name ?? null,
        conversations: Number(s?.conversations) || 0, ratings: Number(s?.ratings) || 0,
        stars: s?.stars_avg == null ? null : Number(s.stars_avg),
        solvedPercent: answers ? Math.round((Number(s.solved_yes) / answers) * 100) : null,
        notes: noted.filter((t) => Number(t.admin_id) === Number(a.id)).map((t) => {
          const r = ratingOf.get(Number(t.id));
          return { ticketId: Number(t.id), note: noteOf(t), solved: r?.solved ?? null, stars: r?.stars ?? null, at: r?.created_at ?? t.closed_at };
        }),
      };
    }).sort((a, b) => b.conversations - a.conversations),
    blocked: blocks.flatMap((b) => players.get(Number(b.player_id)) ?? []),
  });
}

async function remove(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const ticketId = positive(body?.ticketId);
  const gone = ticketId ? await must<any>(supabaseAdmin.from('support_tickets').delete().eq('id', ticketId).select('id').maybeSingle()) : null;
  if (!gone) return refuse(res, 404, SUPPORT_MSG.notFound);
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: 'delete_support', summary: `قام ${formatActorPhrase(admin)} بحذف محادثة دعم (${ticketId})`, targetType: 'support', targetId: String(ticketId),
  });
  return res.status(200).json({ success: true });
}

/** No new requests from this player; an open one is closed. */
async function block(admin: CurrentAdmin, body: any, res: VercelResponse) {
  const playerId = positive(body?.playerId);
  if (!playerId || typeof body?.blocked !== 'boolean') return refuse(res, 400, SUPPORT_MSG.badRequest);
  const player = (await playersById([playerId])).get(playerId);
  if (!player) return refuse(res, 404, 'اللاعب غير موجود');
  if (body.blocked) {
    await must(supabaseAdmin.from('support_blocks').upsert({ player_id: playerId }, { onConflict: 'player_id' }));
    await must(supabaseAdmin.from('support_tickets').update({ status: 'closed', closed_at: new Date().toISOString(), closed_by: 'admin' }).eq('player_id', playerId).neq('status', 'closed'));
  } else await must(supabaseAdmin.from('support_blocks').delete().eq('player_id', playerId));
  await logAdminActivity(supabaseAdmin, {
    actor: admin, action: body.blocked ? 'block_support' : 'unblock_support',
    summary: `قام ${formatActorPhrase(admin)} ${body.blocked ? 'بمنع اللاعب من خدمة الدعم' : 'بإعادة خدمة الدعم للاعب'}: ${player.name || player.username}`,
    targetType: 'player', targetId: String(playerId), targetName: player.name || player.username,
  });
  return res.status(200).json({ success: true, blocked: body.blocked });
}
