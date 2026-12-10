/**
 * What the app sends to submit-answer (phase B of "the server judges"): the player's own answer in
 * the `answer` field, never a verdict or points. The server (api/_lib/answerJudge.ts) judges it.
 *   choice (complete the verse, Islamic):  answer: { optionText }   the option's text as listed
 *   surah name:                            answer: { surahs, bonusSurah? }   as the player typed them
 *   skipped / time over:                   answer: null
 * submit-progress never carries points, except in a room with audio questions: audio answers are not
 * sent one by one, so their points still reach the server only as the progress score, which the
 * server limits to its own judged points plus the room's audio verses (roomAudioCap).
 */
import { roomAudioCap } from '../../api/_lib/answerJudge';

/** A choice answer: the chosen option's text exactly as shown in the option list; null when none. */
export function choiceAnswer(selected: unknown): { optionText: string } | null {
  const t = selected && typeof selected === 'object' ? (selected as any).text : selected;
  return typeof t === 'string' && t !== '' ? { optionText: t } : null;
}

/** A surah-name answer: the names typed in the boxes (as typed) and the optional bonus box. */
export function surahAnswer(inputs: unknown, bonusInput?: unknown): { surahs: string[]; bonusSurah?: string } {
  const surahs = (Array.isArray(inputs) ? inputs : []).map((s) => (typeof s === 'string' ? s : ''));
  return typeof bonusInput === 'string' && bonusInput.trim() !== '' ? { surahs, bonusSurah: bonusInput } : { surahs };
}

/** The score field of submit-progress: only when the room has audio questions (see above), else none. */
export function progressScoreField(questions: unknown, room: unknown, score: number): { score?: number } {
  const list = Array.isArray(questions) ? questions : [];
  return roomAudioCap(list, room) > 0 ? { score } : {};
}

export interface ServerVerdict { isCorrect: boolean; pointsEarned: number }

/**
 * The server's verdict on this player's answer, read from the room that submit-answer sent back
 * (ASYNC: currentAnswers[question][me], SYNC: currentAnswers[me] while the question is current).
 * Null when it is not there (e.g. SYNC already moved on): the local verdict then stays.
 * An answer given while away is judged by its wasCorrect (its points are 0 either way).
 */
export function serverAnswerVerdict(room: any, playerName: string | null | undefined, playerUsername: string | null | undefined, qIndex: number): ServerVerdict | null {
  const me = (Array.isArray(room?.participants) ? room.participants : []).find((p: any) =>
    (playerName && p?.name === playerName) ||
    (playerUsername && p?.username && String(p.username).toLowerCase() === String(playerUsername).toLowerCase()));
  if (!me) return null;
  const answers = room?.currentAnswers || {};
  const key = String(me.id);
  const rec = room?.transitionMode === 'ASYNC' ? answers?.[String(qIndex)]?.[key] : answers?.[key];
  if (!rec || typeof rec !== 'object' || typeof rec.isCorrect !== 'boolean') return null;
  if (rec.questionIndex !== undefined && Number(rec.questionIndex) !== qIndex) return null;
  const isCorrect = rec.away === true && typeof rec.wasCorrect === 'boolean' ? rec.wasCorrect : rec.isCorrect;
  const pointsEarned = Number.isFinite(Number(rec.pointsEarned)) ? Number(rec.pointsEarned) : 0;
  return { isCorrect, pointsEarned };
}

/** How the local tallies must change to match the server; null when they already agree (or no verdict). */
export function verdictCorrection(server: ServerVerdict | null, local: { isCorrect: boolean; points: number }): { points: number; correct: number } | null {
  if (!server) return null;
  const points = server.pointsEarned - local.points;
  const correct = (server.isCorrect ? 1 : 0) - (local.isCorrect ? 1 : 0);
  return points === 0 && correct === 0 ? null : { points, correct };
}
