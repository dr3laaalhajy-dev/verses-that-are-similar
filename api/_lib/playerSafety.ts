/**
 * Reporting and blocking players (SQL: supabase/hotfix/13-reports-blocks.sql).
 * Served by api/friends.ts (no new top-level function):
 *   POST report-player  { playerId | uniquePlayerId, reason, note? }
 *   POST block-player   { playerId | uniquePlayerId }
 *   POST unblock-player { playerId | uniquePlayerId }
 *   GET  blocked-list
 * Always with the player's session (requirePlayer), whatever REQUIRE_PLAYER_TOKEN says: the
 * acting player is the session's player, never a field of the body.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { requirePlayer } from './playerSession.js';
import { isReportReplyColumnError, readFallbackReportReplies } from './reportReplies.js';

export const SAFETY_ACTIONS: ReadonlySet<string> = new Set([
  'report-player',
  'block-player',
  'unblock-player',
  'blocked-list',
  'my-reports',
]);

export const REPORT_REASONS = ['offensive_name', 'offensive_behavior', 'cheating', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_NOTE_MAX = 200;
export const REPORT_REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const MSG = {
  notFound: 'اللاعب غير موجود',
  self: 'لا يمكنك تنفيذ هذا على حسابك',
  badReason: 'اختر سبب البلاغ',
  noteTooLong: `الملاحظة يجب ألا تزيد على ${REPORT_NOTE_MAX} حرفاً`,
  repeated: 'أبلغت عن هذا اللاعب خلال آخر 24 ساعة، وبلاغك قيد المراجعة',
  reported: 'وصل بلاغك للإدارة، شكراً',
  blocked: 'تم الحظر',
  unblocked: 'تم إلغاء الحظر',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
  /** The answer when a block stops a friend request or a room invite: says nothing about the block. */
  cannotSend: 'لا يمكن إرسال الطلب',
} as const;

/** Trims, joins runs of spaces and line breaks into one space. Empty: null. */
export function cleanReportNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.replace(/\s+/g, ' ').trim();
  return s ? s : null;
}

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === 'string' && (REPORT_REASONS as readonly string[]).includes(value);
}

/** A positive integer player id, or null. */
function playerIdOf(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The other player, by id or by unique player id (MT-XXXX). Only id is read back. */
async function findTarget(body: any): Promise<number | null> {
  const id = playerIdOf(body?.playerId);
  if (id) {
    const { data, error } = await supabaseAdmin.from('players').select('id').eq('id', id).maybeSingle();
    if (error) throw new Error('lookup');
    return data ? Number(data.id) : null;
  }
  const uid = typeof body?.uniquePlayerId === 'string' ? body.uniquePlayerId.trim() : '';
  if (/^MT-[A-Z0-9]{4}$/i.test(uid)) {
    const { data, error } = await supabaseAdmin.from('players').select('id').ilike('uniquePlayerId', uid).maybeSingle();
    if (error) throw new Error('lookup');
    return data ? Number(data.id) : null;
  }
  return null;
}

/**
 * True when either player blocked the other. Used to stop friend requests and room invites.
 * A database error (for example before SQL 13 runs) counts as "no block": the request goes on
 * as before, and the error is logged without the players' ids.
 */
export async function isBlockedBetween(a: unknown, b: unknown, db: any = supabaseAdmin): Promise<boolean> {
  const x = playerIdOf(a);
  const y = playerIdOf(b);
  if (!x || !y || x === y) return false;
  try {
    for (const [blocker, blocked] of [[x, y], [y, x]]) {
      const { data, error } = await db
        .from('player_blocks')
        .select('blocker_id')
        .eq('blocker_id', blocker)
        .eq('blocked_id', blocked)
        .limit(1);
      if (error) {
        console.error('[playerSafety] block check failed');
        return false;
      }
      if (Array.isArray(data) && data.length > 0) return true;
    }
  } catch {
    console.error('[playerSafety] block check failed');
    return false;
  }
  return false;
}

export async function handleSafetyAction(action: string, req: VercelRequest, res: VercelResponse) {
  const wantsGet = action === 'blocked-list' || action === 'my-reports';
  if (req.method !== (wantsGet ? 'GET' : 'POST')) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;

  try {
    if (action === 'blocked-list') return await blockedList(me, res);
    if (action === 'my-reports') return await myReportsList(me, res);

    const target = await findTarget(req.body);
    if (!target) return res.status(404).json({ error: MSG.notFound });
    if (target === me) return res.status(400).json({ error: MSG.self });

    if (action === 'report-player') return await reportPlayer(me, target, req.body, res);
    if (action === 'block-player') return await blockPlayer(me, target, res);
    return await unblockPlayer(me, target, res);
  } catch {
    console.error(`[playerSafety] ${action} failed`);
    return res.status(500).json({ error: MSG.failed });
  }
}

async function reportPlayer(me: number, target: number, body: any, res: VercelResponse) {
  const reason = body?.reason;
  if (!isReportReason(reason)) return res.status(400).json({ error: MSG.badReason });
  const note = cleanReportNote(body?.note);
  if (note && note.length > REPORT_NOTE_MAX) return res.status(400).json({ error: MSG.noteTooLong });

  const since = new Date(Date.now() - REPORT_REPEAT_WINDOW_MS).toISOString();
  const { data: recent, error: recentErr } = await supabaseAdmin
    .from('player_reports')
    .select('id')
    .eq('reporter_id', me)
    .eq('reported_id', target)
    .gte('created_at', since)
    .limit(1);
  if (recentErr) throw new Error('recent');
  if (Array.isArray(recent) && recent.length > 0) return res.status(409).json({ error: MSG.repeated });

  const { error } = await supabaseAdmin
    .from('player_reports')
    .insert({ reporter_id: me, reported_id: target, reason, note });
  if (error) throw new Error('insert');
  // Nothing of the report comes back: only the thanks.
  return res.status(200).json({ success: true, message: MSG.reported });
}

async function blockPlayer(me: number, target: number, res: VercelResponse) {
  // Friendships and pending requests between them, both ways (same columns as remove-friend).
  for (const [a, b] of [[me, target], [target, me]]) {
    const { error } = await supabaseAdmin
      .from('friendships')
      .delete()
      .eq('user_id', String(a))
      .eq('friend_id', String(b));
    if (error) throw new Error('friendships');
  }
  const { error } = await supabaseAdmin
    .from('player_blocks')
    .upsert({ blocker_id: me, blocked_id: target }, { onConflict: 'blocker_id,blocked_id', ignoreDuplicates: true });
  if (error) throw new Error('block');
  return res.status(200).json({ success: true, message: MSG.blocked, blocked: true });
}

async function unblockPlayer(me: number, target: number, res: VercelResponse) {
  const { error } = await supabaseAdmin
    .from('player_blocks')
    .delete()
    .eq('blocker_id', me)
    .eq('blocked_id', target);
  if (error) throw new Error('unblock');
  return res.status(200).json({ success: true, message: MSG.unblocked, blocked: false });
}

/** The players this player blocked: id, name, username, unique id, when. Nothing else. */
async function blockedList(me: number, res: VercelResponse) {
  const { data: rows, error } = await supabaseAdmin
    .from('player_blocks')
    .select('blocked_id, created_at')
    .eq('blocker_id', me)
    .order('created_at', { ascending: false });
  if (error) throw new Error('list');
  const list = Array.isArray(rows) ? rows : [];
  const ids = list.map((r: any) => Number(r.blocked_id)).filter((n) => Number.isSafeInteger(n) && n > 0);
  const players = new Map<number, any>();
  if (ids.length) {
    const { data, error: pErr } = await supabaseAdmin
      .from('players')
      .select('id, name, username, uniquePlayerId')
      .in('id', ids);
    if (pErr) throw new Error('players');
    for (const p of data || []) players.set(Number(p.id), p);
  }
  const blocked = list
    .map((r: any) => {
      const p = players.get(Number(r.blocked_id));
      if (!p) return null;
      return {
        id: Number(p.id),
        name: p.name ?? '',
        username: p.username ?? '',
        uniquePlayerId: p.uniquePlayerId ?? null,
        blockedAt: r.created_at ?? null,
      };
    })
    .filter(Boolean);
  return res.status(200).json({ blocked });
}

/** Reports submitted by the current player along with their status and any admin reply. */
async function myReportsList(me: number, res: VercelResponse) {
  const firstRes = await supabaseAdmin
    .from('player_reports')
    .select('id, reported_id, reason, note, status, created_at, reviewed_at, admin_reply, admin_replied_at')
    .eq('reporter_id', me)
    .order('created_at', { ascending: false })
    .limit(100);
  let rows: any[] | null = firstRes.data;
  let error = firstRes.error;

  if (error && isReportReplyColumnError(error)) {
    const fallbackRes = await supabaseAdmin
      .from('player_reports')
      .select('id, reported_id, reason, note, status, created_at, reviewed_at')
      .eq('reporter_id', me)
      .order('created_at', { ascending: false })
      .limit(100);
    rows = fallbackRes.data;
    error = fallbackRes.error;
  }
  if (error) throw new Error('my-reports');

  const list = Array.isArray(rows) ? rows : [];
  const fallbackReplies = await readFallbackReportReplies(supabaseAdmin);

  const reportedIds = [
    ...new Set(
      list
        .map((r: any) => Number(r.reported_id))
        .filter((n) => Number.isSafeInteger(n) && n > 0)
    ),
  ];
  const players = new Map<number, any>();
  if (reportedIds.length) {
    const { data, error: pErr } = await supabaseAdmin
      .from('players')
      .select('id, name, username')
      .in('id', reportedIds);
    if (pErr) throw new Error('players');
    for (const p of data || []) players.set(Number(p.id), p);
  }

  const reports = list.map((r: any, idx: number) => {
    const p = r.reported_id == null ? null : players.get(Number(r.reported_id));
    const fb = fallbackReplies[String(r.id)];
    const adminReply = r.admin_reply ?? fb?.reply ?? null;
    const adminRepliedAt = r.admin_replied_at ?? fb?.repliedAt ?? null;
    return {
      id: String(r.id),
      reportNumber: r.report_number != null ? Number(r.report_number) : list.length - idx,
      reason: String(r.reason || ''),
      note: r.note ?? null,
      status: String(r.status || 'new'),
      createdAt: String(r.created_at || ''),
      reviewedAt: r.reviewed_at ?? null,
      adminReply,
      adminRepliedAt,
      reported: p
        ? {
            id: Number(p.id),
            name: String(p.name ?? ''),
            username: String(p.username ?? ''),
          }
        : null,
    };
  });

  return res.status(200).json({ reports });
}
