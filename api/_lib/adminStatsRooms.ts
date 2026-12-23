/**
 * The group challenges of the "الإحصائيات" tab, for the founder only (api/admin.ts checks): here players
 * are named, unlike in the rest of the tab. Read only.
 *   GET stats-rooms?page=0[&all=1]  the challenges that began (all: every room), newest first
 *   GET stats-room?id=<uuid>        one of them with its players: place, points, right answers, cup
 * A room's code and password, and the answers of the players, are never sent.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { STARTED_ROOM, countOf } from './adminStats.js';
import { isRoomPlayerOut, isWhoAmIRoom, rankRoomPlayers, roomCorrectCountOf, roomQuestionCount, roomScoreOf } from './roomRanking.js';

export const ROOMS_PAGE = 15;
const COLUMNS = 'id, name, status, gameMode, categoryFilter, questionCount, transitionMode, isPrivate, player1Id, winnerId, playersProgress, questionStartTime, createdAt';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A room still "PLAYING" this long after it was made was left by its players. */
const LEFT_AFTER_MS = 6 * 60 * 60 * 1000;

type Row = Record<string, any>;

export function roomState(room: Row, now = Date.now()): 'finished' | 'playing' | 'unfinished' | 'waiting' | 'cancelled' {
  const started = Number(room.questionStartTime) > 0;
  if (room.status === 'completed' || room.status === 'FINISHED') return 'finished';
  if (room.status === 'PLAYING') return now - Date.parse(room.createdAt) > LEFT_AFTER_MS ? 'unfinished' : 'playing';
  if (room.status === 'WAITING') return 'waiting';
  return started ? 'unfinished' : 'cancelled';
}

const same = (a: unknown, b: unknown) => Boolean(a) && String(a).trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * The players of a room, best first. The places are the ones saved with the results; without them they
 * come from the same rule (rankRoomPlayers). Whoever left or did not finish comes last, without a place.
 * "من أنا؟" keeps its points in who_am_i_answers, under the username (or the name) of the player.
 */
export function roomPlayers(room: Row, players: Map<number, Row>, answers: Row[]) {
  const progress: Record<string, any> = room.playersProgress || {};
  const total = roomQuestionCount(room);
  const whoAmI = isWhoAmIRoom(room);
  const ranked = new Map(rankRoomPlayers(progress, total).map((p) => [p.id, p.rank]));
  const list = Object.entries(progress)
    .filter(([key, p]) => /^\d+$/.test(key) && p && typeof p === 'object')
    .map(([key, p]) => {
      const id = Number(key);
      const row = players.get(id);
      const own = whoAmI ? answers.filter((a) => a.room_id === room.id && (same(a.user_id, row?.username) || same(a.user_id, p.name) || String(a.user_id) === key)) : [];
      const saved = Number(p.rank) > 0 ? Number(p.rank) : null;
      return {
        id,
        name: String(row?.name || p.name || 'لاعب'),
        username: row?.username ? String(row.username) : null,
        host: id === Number(room.player1Id),
        rank: saved ?? (isRoomPlayerOut(p) ? null : ranked.get(id) ?? null),
        points: whoAmI ? own.reduce((sum, a) => sum + (Number(a.points) || 0), 0) : roomScoreOf(p),
        correct: whoAmI ? own.filter((a) => a.is_correct).length : roomCorrectCountOf(p),
        cup: Number(p.earnedTrophies) > 0,
        left: saved === null && isRoomPlayerOut(p),
      };
    });
  if (whoAmI) {
    // Its saved places do not follow these points.
    list.sort((a, b) => Number(a.left) - Number(b.left) || b.points - a.points || b.correct - a.correct || a.id - b.id);
    const began = roomState(room) !== 'waiting' && roomState(room) !== 'cancelled';
    list.forEach((p, i) => { p.rank = p.left || !began ? null : i > 0 && list[i - 1].points === p.points ? list[i - 1].rank : i + 1; });
    return list;
  }
  return list.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || Number(a.left) - Number(b.left) || b.points - a.points || a.id - b.id);
}

/** The rows of the players in these rooms, and the answers of the "من أنا؟" ones. */
async function readWith(rooms: Row[]) {
  const ids = [...new Set(rooms.flatMap((r) => Object.keys(r.playersProgress || {}).filter((k) => /^\d+$/.test(k)).map(Number)))];
  const who = rooms.filter(isWhoAmIRoom).map((r) => String(r.id));
  const [rows, answers] = await Promise.all([
    ids.length ? supabaseAdmin.from('players').select('id, name, username').in('id', ids) : { data: [], error: null },
    who.length ? supabaseAdmin.from('who_am_i_answers').select('room_id, user_id, is_correct, points').in('room_id', who) : { data: [], error: null },
  ]);
  if (rows.error || answers.error) throw new Error('players');
  return { players: new Map((rows.data || []).map((p: Row) => [Number(p.id), p])), answers: (answers.data || []) as Row[] };
}

const summary = (room: Row, players: ReturnType<typeof roomPlayers>) => {
  const state = roomState(room);
  const first = state === 'finished' ? players.filter((p) => p.rank === 1 && p.points > 0) : [];
  return {
    id: String(room.id),
    name: String(room.name || ''),
    createdAt: room.createdAt,
    state,
    mode: String(room.gameMode || ''),
    category: String(room.categoryFilter || ''),
    questions: Number(room.questionCount) || 0,
    together: room.transitionMode !== 'ASYNC',
    isPrivate: Boolean(room.isPrivate),
    players: players.length,
    winner: first.length ? first.map((p) => p.name).join('، ') : null,
  };
};

export async function handleAdminStatsRooms(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  const page = Math.min(1000, Math.max(0, Math.floor(Number(req.query.page)) || 0));
  const chosen = (q: any) => (req.query.all === '1' ? q : q.or(STARTED_ROOM));
  try {
    const [total, { data, error }] = await Promise.all([
      countOf('rooms', chosen),
      chosen(supabaseAdmin.from('rooms').select(COLUMNS))
        .order('createdAt', { ascending: false })
        .order('id', { ascending: true })
        .range(page * ROOMS_PAGE, (page + 1) * ROOMS_PAGE - 1),
    ]);
    if (error) throw new Error('rooms');
    const { players, answers } = await readWith(data || []);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      total,
      page,
      pages: Math.max(1, Math.ceil(total / ROOMS_PAGE)),
      rooms: (data || []).map((room: Row) => summary(room, roomPlayers(room, players, answers))),
    });
  } catch {
    console.error('[adminStatsRooms] list failed');
    return res.status(500).json({ message: 'تعذر تحميل التحديات' });
  }
}

export async function handleAdminStatsRoom(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  const id = String(req.query.id || '');
  if (!UUID.test(id)) return res.status(400).json({ message: 'رقم التحدي غير صحيح' });
  try {
    const { data: room, error } = await supabaseAdmin.from('rooms').select(COLUMNS).eq('id', id).maybeSingle();
    if (error) throw new Error('room');
    if (!room) return res.status(404).json({ message: 'هذا التحدي غير موجود' });
    const { players, answers } = await readWith([room]);
    const list = roomPlayers(room, players, answers);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ...summary(room, list), ranking: list });
  } catch {
    console.error('[adminStatsRooms] room failed');
    return res.status(500).json({ message: 'تعذر تحميل التحدي' });
  }
}
