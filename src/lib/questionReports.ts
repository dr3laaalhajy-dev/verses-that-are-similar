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

/** More questions than this in the list: it is the whole bank, not one session. */
const SESSION_MAX = 50;

/** Solo: the answered questions, then the session's others (recited questions are not in the review). */
export function soloPlayedQuestions(review: ReadonlyArray<any>, sessionQuestions: ReadonlyArray<any>): any[] {
  return [
    ...(review || []).map((m) => m?.challenge),
    ...((sessionQuestions || []).length <= SESSION_MAX ? sessionQuestions || [] : []),
  ];
}

/** Daily: today's question, and the ones that replaced it after a wrong answer (the last first). */
export function dailyPlayedQuestions(pool: ReadonlyArray<any>, index: number, offset: number): any[] {
  if (!pool?.length) return [];
  const shown = Math.min(offset + 1, pool.length);
  return Array.from({ length: shown }, (_, i) => pool[(index + offset - i) % pool.length]);
}

/** "من أنا؟": the revealed rounds; `loaded` holds the questions this device showed. */
export function reportableWhoAmI(rounds: ReadonlyArray<any>, loaded: ReadonlyMap<string, any>): ReportableQuestion[] {
  const out = new Map<string, ReportableQuestion>();
  const played = (rounds || [])
    .filter((r) => r?.status === 'revealed' && r.question_id)
    .sort((a, b) => Number(a.round_no) - Number(b.round_no));
  for (const r of played) {
    const id = String(r.question_id);
    if (out.has(id)) continue;
    const q = loaded.get(id);
    out.set(id, {
      source: 'who_am_i_questions',
      questionId: id,
      // A round played before this device (re)joined: its number is all the game data holds.
      text: String(q?.hint_1 || '').trim() || `السؤال رقم ${Number(r.round_no) || out.size + 1}`,
      place: String(q?.category || '').trim(),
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
