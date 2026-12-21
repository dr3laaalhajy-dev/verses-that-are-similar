/**
 * "بلّغ عن خطأ في السؤال", on the app side: which questions of the game just played can be
 * reported, and the request. Server: api/_lib/questionReports.ts (report-question).
 *
 * Only questions stored in the database can be reported (the server checks they exist there).
 * Questions generated from the Quran on the device, and the Islamic questions kept in the app's
 * own files, are left out. Nothing is fetched here: the lists come from the game's own data.
 */
import { NETWORK_ERROR } from './playerBlocks';
import { seenKey } from './seenQuestions';
import {
  cleanQuestionNote,
  questionPlace,
  type QuestionReportReason,
  type QuestionSource,
} from '../../api/_lib/questionReportRules';

export {
  QUESTION_NOTE_MAX,
  QUESTION_REPORT_REASONS,
  QUESTION_REPORT_REASON_LABELS,
  type QuestionReportReason,
} from '../../api/_lib/questionReportRules';

export interface ReportableQuestion {
  source: QuestionSource;
  questionId: string;
  text: string;
  /** Surah and ayah, or the category; '' when unknown. */
  place: string;
}

/** A question of the `challenges` table (not generated, not from the app's files or its offline list). */
function isDatabaseChallenge(q: any): boolean {
  return Boolean(seenKey(q)?.startsWith('db:')) && String(q.type || '').toUpperCase() !== 'KEYWORD';
}

/** The questions of a game that can be reported, once each, in the order played. */
export function reportableChallenges(played: ReadonlyArray<any> | null | undefined): ReportableQuestion[] {
  const out = new Map<string, ReportableQuestion>();
  for (const q of played || []) {
    if (!isDatabaseChallenge(q) || out.has(String(q.id))) continue;
    out.set(String(q.id), {
      source: 'challenges',
      questionId: String(q.id),
      text: String(q.keyword || q.verseText || q.text || '').trim(),
      place: questionPlace(q),
    });
  }
  return [...out.values()];
}

/**
 * The questions that were on this player's screen in one game (kept in AppContext, written only
 * when a question is displayed). The report list is built from this and from nothing else.
 */
export interface ShownQuestions {
  /** 'solo', 'daily' or 'room:<id>'. */
  session: string;
  questions: any[];
  /** Ids of the questions the player skipped: not listed. */
  skipped: string[];
}

export const NO_SHOWN_QUESTIONS: ShownQuestions = { session: '', questions: [], skipped: [] };

export function shownSession(challengeMode: unknown, roomId: unknown): string {
  return challengeMode === 'daily' ? 'daily' : roomId ? `room:${roomId}` : 'solo';
}

/** `opened`: the challenge screen was just opened. That is a new game, except in the same room. */
export function recordShown(prev: ShownQuestions, session: string, question: any, opened: boolean): ShownQuestions {
  const isNew = prev.session !== session || (opened && !session.startsWith('room:'));
  const base = isNew ? { ...NO_SHOWN_QUESTIONS, session } : prev;
  if (base.questions.some((q) => String(q.id) === String(question.id))) return base;
  return { ...base, questions: [...base.questions, question] };
}

export function recordSkipped(prev: ShownQuestions, question: any): ShownQuestions {
  return { ...prev, skipped: [...prev.skipped, String(question.id)] };
}

/** The report list of a finished game: what was shown in that session, without the skipped ones. */
export function reportableShown(shown: ShownQuestions, session: string): ReportableQuestion[] {
  if (shown.session !== session) return [];
  return reportableChallenges(shown.questions.filter((q) => !shown.skipped.includes(String(q.id))));
}

/** "من أنا؟": the rounds whose question was on this device's screen (`shown`), in order. */
export function reportableWhoAmI(rounds: ReadonlyArray<any>, shown: ReadonlyMap<string, any>): ReportableQuestion[] {
  const out = new Map<string, ReportableQuestion>();
  for (const r of [...(rounds || [])].sort((a, b) => Number(a.round_no) - Number(b.round_no))) {
    const id = String(r.question_id);
    const q = shown.get(id);
    if (!q || out.has(id)) continue;
    out.set(id, {
      source: 'who_am_i_questions',
      questionId: id,
      text: String(q.hint_1 || '').trim(),
      place: String(q.category || '').trim(),
    });
  }
  return [...out.values()];
}

/** One line of the drop-down list: "2. النص المختصر... (سورة البقرة، آية 5)". */
export function questionOptionLabel(q: ReportableQuestion, index: number, max = 45): string {
  const chars = Array.from(q.text);
  const short = chars.length > max ? `${chars.slice(0, max).join('').trim()}...` : q.text;
  return `${index + 1}. ${short}${q.place ? ` (${q.place})` : ''}`;
}

export async function reportQuestion(
  q: Pick<ReportableQuestion, 'source' | 'questionId'>,
  reason: QuestionReportReason,
  note: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetchImpl('/api/friends?action=report-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'report-question', source: q.source, questionId: q.questionId, reason, note: cleanQuestionNote(note) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, message: '' };
    if (res.status === 401) return { ok: false, message: 'سجّل الدخول أولاً لإرسال البلاغ' };
    return { ok: false, message: typeof data?.error === 'string' ? data.error : NETWORK_ERROR };
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }
}
