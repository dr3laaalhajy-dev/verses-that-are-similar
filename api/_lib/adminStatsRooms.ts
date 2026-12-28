/**
 * The group challenges of the "الإحصائيات" tab, for the founder and whom they allow (api/admin.ts checks): here players
 * are named, unlike in the rest of the tab. Read only.
 *   GET stats-rooms?page=0[&all=1]  the challenges that began (all: every room), newest first
 *   GET stats-room?id=<uuid>        one of them: its players (place, points, right answers, cup), the
 *                                   questions they were shown, the reactions sent, and the reports
 * A report sent from a room's results keeps the room (reportRoom.ts). One without it (an older one)
 * counts as this room's when its sender played here and sent it between the room's creation and
 * REPORT_WINDOW_MS after the last answer.
 * With each question, what every player answered (room_answers, SQL 27); in older rooms only right or wrong.
 * A room's code and password are never sent.
 */
import { hiddenFrom, isHidden, type HiddenReports } from './hiddenReports.js';
import { isMessageReport } from './chatSafety.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { STARTED_ROOM, countOf, section } from './adminStats.js';
import { isRoomPlayerOut, isWhoAmIRoom, rankRoomPlayers, roomCorrectCountOf, roomQuestionCount, roomScoreOf } from './roomRanking.js';
import { isNoRoomColumn } from './reportRoom.js';
import { QUESTION_TEXT_MAX, answerText, cleanLine, identifyQuestion, questionPlace, type QuestionSource } from './questionReportRules.js';

export const ROOMS_PAGE = 10;
const COLUMNS = 'id, name, status, gameMode, categoryFilter, questionCount, transitionMode, isPrivate, player1Id, winnerId, playersProgress, questionStartTime, currentQuestionIndex, createdAt';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A room still "PLAYING" this long after it was made was left by its players. */
const LEFT_AFTER_MS = 6 * 60 * 60 * 1000;
/** How long after the last answer a report still counts as the room's. */
export const REPORT_WINDOW_MS = 3 * 60 * 60 * 1000;
const REACTIONS_LIMIT = 300;
const REPORTS_LIMIT = 300;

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

const playerIds = (room: Row): number[] => Object.keys(room.playersProgress || {}).filter((k) => /^\d+$/.test(k)).map(Number);

/** The rows of the players in these rooms, and the answers of the "من أنا؟" ones. */
async function readWith(rooms: Row[]) {
  const ids = [...new Set(rooms.flatMap((r) => [Number(r.player1Id), ...playerIds(r)]).filter((id) => id > 0))];
  const who = rooms.filter(isWhoAmIRoom).map((r) => String(r.id));
  const [rows, answers] = await Promise.all([
    ids.length ? supabaseAdmin.from('players').select('id, name, username').in('id', ids) : { data: [], error: null },
    who.length ? supabaseAdmin.from('who_am_i_answers').select('room_id, round_id, user_id, is_correct, points, answer_text, overridden').in('room_id', who) : { data: [], error: null },
  ]);
  if (rows.error || answers.error) throw new Error('players');
  return { players: new Map((rows.data || []).map((p: Row) => [Number(p.id), p])), answers: (answers.data || []) as Row[] };
}

const summary = (room: Row, players: ReturnType<typeof roomPlayers>, rows: Map<number, Row>) => {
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
    creator: String(rows.get(Number(room.player1Id))?.name || players.find((p) => p.host)?.name || '') || null,
    winner: first.length ? first.map((p) => p.name).join('، ') : null,
  };
};

/** One player's answer to one question. */
export interface GivenAnswer {
  name: string;
  /** Their own words; null: nothing chosen; undefined: not kept (an older room). */
  text?: string | null;
  correct: boolean;
  away?: boolean;
  late?: boolean;
  /** "من أنا؟": the host accepted it. */
  accepted?: boolean;
}

const ANSWERS_LIMIT = 1000;

/** The kept answers of a room; none before SQL 27. */
async function keptAnswers(room: Row): Promise<Row[]> {
  const { data, error } = await supabaseAdmin.from('room_answers').select('question_index, player_id, answer_text, was_correct, away, late')
    .eq('room_id', String(room.id)).order('question_index', { ascending: true }).order('player_id', { ascending: true }).limit(ANSWERS_LIMIT);
  if (error && !['42P01', 'PGRST205'].includes(String(error.code || ''))) throw new Error('answers');
  return data || [];
}

/** What the players were shown, in order, with how many of them were right and what each one answered. */
export async function roomQuestions(room: Row, answers: Row[], players: ReturnType<typeof roomPlayers> = []) {
  const saved: any[] = Array.isArray(room.challengeIds) ? room.challengeIds : [];
  if (isWhoAmIRoom(room)) {
    const { data: rounds, error } = await supabaseAdmin.from('who_am_i_rounds').select('id, question_id, round_no').eq('room_id', String(room.id)).order('round_no', { ascending: true });
    if (error) throw new Error('rounds');
    const ids = [...new Set((rounds || []).map((r: Row) => String(r.question_id)))];
    const { data, error: failed } = ids.length ? await supabaseAdmin.from('who_am_i_questions').select('id, category, hint_1, answer').in('id', ids) : { data: [], error: null };
    if (failed) throw new Error('questions');
    const byId = new Map((data || []).map((q: Row) => [String(q.id), q]));
    return (rounds || []).map((r: Row) => {
      const q: any = byId.get(String(r.question_id));
      const given = answers.filter((a) => String(a.round_id) === String(r.id));
      return {
        source: 'who_am_i_questions' as QuestionSource | null, questionId: String(r.question_id) as string | null, quran: false,
        text: cleanLine(q?.hint_1, QUESTION_TEXT_MAX) || '', answer: cleanLine(q?.answer, QUESTION_TEXT_MAX) || '', place: String(q?.category || ''),
        answered: given.length, correct: given.filter((a) => a.is_correct).length,
        given: players.flatMap((p): GivenAnswer[] => {
          const own = given.find((a) => same(a.user_id, p.username) || same(a.user_id, p.name) || String(a.user_id) === String(p.id));
          return own ? [{ name: p.name, text: cleanLine(own.answer_text, QUESTION_TEXT_MAX) || null, correct: Boolean(own.is_correct), accepted: Boolean(own.overridden && own.is_correct) }] : [];
        }),
      };
    });
  }
  if (!(Number(room.questionStartTime) > 0)) return [];
  const together = room.transitionMode !== 'ASYNC';
  const byPlayer = new Map(Object.entries(room.playersProgress || {})
    .filter(([key]) => /^\d+$/.test(key))
    .map(([key, p]: [string, any]) => [Number(key), Array.isArray(p?.roundHistory) ? (p.roundHistory as Row[]) : []]));
  const histories = [...byPlayer.values()];
  const kept = await keptAnswers(room);
  const longest = Math.max(0, ...histories.map((h) => h.length));
  // Together, whoever has fewer rounds joined late or left: their first round is not the first question.
  const whole = histories.filter((h) => h.length > 0 && (room.transitionMode === 'ASYNC' || h.length === longest));
  const shown = saved.slice(0, Math.max(longest, Number(room.currentQuestionIndex) || 0) + 1);
  /** What is known of this player's answer to question i. */
  const answerOf = (p: { id: number; name: string }, i: number): GivenAnswer[] => {
    const own = kept.find((a) => Number(a.question_index) === i && Number(a.player_id) === p.id);
    if (own) return [{ name: p.name, text: own.answer_text ?? null, correct: Boolean(own.was_correct), away: Boolean(own.away), late: Boolean(own.late) }];
    const history = byPlayer.get(p.id) || [];
    // Everyone on their own: the room itself keeps right or wrong.
    const verdict = together ? (history.length === longest ? history[i] : undefined) : room.currentAnswers?.[String(i)]?.[String(p.id)];
    if (!verdict) return [];
    // Whoever did not answer in time was given a wrong answer without points of its own.
    const none = together && !verdict.isCorrect && verdict.basePoints === undefined;
    return [{ name: p.name, ...(none ? { text: null } : {}), correct: Boolean(verdict.wasCorrect ?? verdict.isCorrect), away: Boolean(verdict.away) }];
  };
  const bare = shown.filter((q) => typeof q !== 'object').map(Number).filter((id) => id > 0);
  const { data, error } = bare.length ? await supabaseAdmin.from('challenges').select('id, keyword, type, verses, surah, category, correctText').in('id', bare) : { data: [], error: null };
  if (error) throw new Error('questions');
  const byId = new Map((data || []).map((q: Row) => [Number(q.id), q]));
  return shown.map((entry, i) => {
    const q: any = entry && typeof entry === 'object' ? entry : byId.get(Number(entry)) || { id: entry };
    const found = identifyQuestion(q);
    const given = players.flatMap((p) => answerOf(p, i));
    const counted = together ? whole.map((h) => h[i]).filter(Boolean) : given.map((g) => ({ isCorrect: g.correct && !g.away }));
    return {
      source: (found?.source ?? null) as QuestionSource | null,
      questionId: found?.questionId ?? null,
      quran: String(q.type || '').toUpperCase() !== 'ISLAMIC' && !(found?.source === 'static' && found.questionId.includes('/')),
      text: cleanLine(q.keyword || q.verseText || q.text, QUESTION_TEXT_MAX) || '',
      answer: cleanLine(answerText(q), QUESTION_TEXT_MAX) || '',
      // Without a key, a generated question has no real ayah number.
      place: found ? questionPlace(q) : questionPlace(q).replace(/، آية \d+$/, ''),
      answered: counted.length,
      correct: counted.filter((r) => r.isCorrect).length,
      given,
    };
  });
}

/** From the room's creation until a while after its last answer. */
function reportWindow(room: Row): [string, string] {
  const times = Object.values(room.playersProgress || {}).flatMap((p: any) => [Number(p?.finishTime), ...(Array.isArray(p?.roundHistory) ? p.roundHistory.map((r: any) => Number(r?.timestamp)) : [])]);
  const last = Math.max(Date.parse(room.createdAt), ...[Number(room.questionStartTime), ...times].filter((t) => t > 0));
  return [new Date(room.createdAt).toISOString(), new Date(last + REPORT_WINDOW_MS).toISOString()];
}

const report = (r: Row, names: Map<number, Row>) => ({
  id: String(r.id || ''),
  reason: String(r.reason || ''),
  note: r.note ? String(r.note) : null,
  status: String(r.status || ''),
  at: r.created_at,
  by: String(names.get(Number(r.reporter_id))?.name || 'لاعب'),
  /** false: placed in this room by its sender and time only. */
  exact: Boolean(r.room_id),
});

/** Reads reports with their room; without it while the column is missing (SQL 25, and `more`: SQL 37). */
async function readReports(read: (room: string) => PromiseLike<{ data: any; error: any }>, more?: string): Promise<Row[]> {
  let { data, error } = more ? await read(`, room_id, ${more}`) : await read(', room_id');
  if (more && isNoRoomColumn(error)) ({ data, error } = await read(', room_id'));
  if (isNoRoomColumn(error)) ({ data, error } = await read(''));
  if (error) throw new Error('reports');
  return data || [];
}

async function reportsOf(room: Row, questions: Awaited<ReturnType<typeof roomQuestions>>, names: Map<number, Row>, without: HiddenReports) {
  const ids = playerIds(room);
  const [from, to] = reportWindow(room);
  const questionIds = [...new Set(questions.map((q) => q.questionId).filter((id): id is string => id !== null))];
  const [people, about] = (await Promise.all([
    ids.length
      ? readReports((roomColumn) => supabaseAdmin.from('player_reports').select(`id, reporter_id, reported_id, reason, note, status, created_at${roomColumn}`)
          .in('reported_id', ids).gte('created_at', from).order('created_at', { ascending: true }).limit(REPORTS_LIMIT), 'chat_seq')
      : [],
    questionIds.length
      ? readReports((roomColumn) => supabaseAdmin.from('question_reports').select(`id, reporter_id, question_source, question_id, reason, note, status, created_at${roomColumn}`)
          .in('question_id', questionIds).order('created_at', { ascending: false }).limit(REPORTS_LIMIT))
      : [],
  ])).map((rows) => rows.filter((r) => !isHidden(without, r.id)));
  /** Its saved room says; a report without one goes by its sender and its time. */
  const here = (r: Row) => (r.room_id
    ? String(r.room_id) === String(room.id)
    : ids.includes(Number(r.reporter_id)) && Date.parse(r.created_at) >= Date.parse(from) && Date.parse(r.created_at) <= Date.parse(to));
  return {
    // A report about a chat message belongs to no room
    players: people.filter((r) => !isMessageReport(r) && here(r)).map((r) => ({ ...report(r, names), about: String(names.get(Number(r.reported_id))?.name || 'لاعب') })),
    /** In the order of the questions: this room's reports, and how many came from anywhere else. */
    questions: questions.map((q) => {
      const own = about.filter((r) => r.question_source === q.source && String(r.question_id) === q.questionId);
      return { here: own.filter(here).map((r) => report(r, names)), others: own.filter((r) => !here(r)).length };
    }),
  };
}

async function reactionsOf(room: Row, names: Map<number, Row>) {
  const { data, error } = await supabaseAdmin.from('reactions').select('reaction_type, emoji, sender_id, sender_name, created_at')
    .eq('room_id', String(room.id)).order('created_at', { ascending: true }).limit(REACTIONS_LIMIT);
  if (error) throw new Error('reactions');
  return (data || []).map((r: Row) => {
    const row = [...names.values()].find((p) => same(p.username, r.sender_id) || String(p.id) === String(r.sender_id));
    return { type: String(r.reaction_type || ''), emoji: String(r.emoji || ''), name: String(row?.name || r.sender_name || 'لاعب'), at: r.created_at };
  });
}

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
      rooms: (data || []).map((room: Row) => summary(room, roomPlayers(room, players, answers), players)),
    });
  } catch {
    console.error('[adminStatsRooms] list failed');
    return res.status(500).json({ message: 'تعذر تحميل التحديات' });
  }
}

export async function handleAdminStatsRoom(req: VercelRequest, res: VercelResponse, admin: { role?: string | null }) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  const id = String(req.query.id || '');
  if (!UUID.test(id)) return res.status(400).json({ message: 'رقم التحدي غير صحيح' });
  try {
    const { data: room, error } = await supabaseAdmin.from('rooms').select(`${COLUMNS}, challengeIds, currentAnswers`).eq('id', id).maybeSingle();
    if (error) throw new Error('room');
    if (!room) return res.status(404).json({ message: 'هذا التحدي غير موجود' });
    const { players, answers } = await readWith([room]);
    const list = roomPlayers(room, players, answers);
    // Each of these three may fail alone (null): the players are still shown.
    const questions = await section('room questions', () => roomQuestions(room, answers, list));
    const [reports, reactions] = await Promise.all([
      section('room reports', async () => reportsOf(room, questions || [], players, await hiddenFrom(admin))),
      section('room reactions', () => reactionsOf(room, players)),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ...summary(room, list, players), ranking: list, shown: questions, reports, reactions });
  } catch {
    console.error('[adminStatsRooms] room failed');
    return res.status(500).json({ message: 'تعذر تحميل التحدي' });
  }
}
