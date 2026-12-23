/**
 * What each player answered in a group room, kept for the founder to look at after a complaint
 * (adminStatsRooms.ts). SQL: supabase/hotfix/27-room-answers.sql.
 * A table of its own: a room goes to all its players, and nobody may see another's answer while playing.
 * Never a reason to lose an answer or delay a room: without the table nothing is kept.
 * "من أنا؟" keeps its answers in who_am_i_answers.
 */
import { supabaseAdmin } from './supabaseAdmin.js';

const TEXT_MAX = 500;
const NAME_MAX = 60;
const NAMES_MAX = 20;

const names = (list: unknown[]) => list.slice(0, NAMES_MAX)
  .map((s) => (typeof s === 'string' ? s.trim().slice(0, NAME_MAX) : '')).filter(Boolean).join('، ');

/** The answer of a submit-answer request in words. null: nothing was chosen. undefined: the app did not send it. */
export function answerWords(body: any): string | null | undefined {
  if (!body || !Object.prototype.hasOwnProperty.call(body, 'answer')) return undefined;
  const answer = body.answer;
  if (!answer || typeof answer !== 'object') return null;
  if (typeof answer.optionText === 'string') return answer.optionText.trim().slice(0, TEXT_MAX) || null;
  if (Array.isArray(answer.surahs)) return names([...answer.surahs, answer.bonusSurah]).slice(0, TEXT_MAX) || null;
  if (typeof answer.matchedVerses === 'number') return `آيات صحيحة: ${Math.max(0, Math.floor(answer.matchedVerses) || 0)}`;
  return null;
}

export interface RoomAnswer {
  roomId: string;
  questionIndex: number;
  playerId: number;
  wasCorrect: boolean;
  points: number;
  away: boolean;
  /** It came after the question had ended: it did not count. */
  late: boolean;
}

/** Keeps one answer; the first of a player for a question stays. */
export async function keepAnswer(body: any, a: RoomAnswer): Promise<void> {
  const text = answerWords(body);
  if (text === undefined || (a.late && text === null)) return;
  try {
    const { error } = await supabaseAdmin.from('room_answers').insert({
      room_id: a.roomId, question_index: a.questionIndex, player_id: a.playerId, answer_text: text,
      was_correct: a.wasCorrect, points: a.late ? 0 : a.points, away: a.away, late: a.late,
    });
    // 23505: already kept. The others: SQL 27 has not run.
    if (error && !['23505', '42P01', 'PGRST205'].includes(String(error.code || ''))) console.warn('[roomAnswers] not kept:', error.code);
  } catch {
    console.warn('[roomAnswers] not kept');
  }
}
