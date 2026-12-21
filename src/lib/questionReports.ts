/**
 * "بلّغ عن خطأ في السؤال", on the app side: the questions shown in the game just played, and the
 * request. Server: api/_lib/questionReports.ts (report-question).
 *
 * A question of the database is sent by its id; one from the app's own code (source 'static':
 * generated from the Quran, the Islamic files, the offline list) by its key, with its text and
 * answer. Nothing is fetched here: the lists come from the game's own data.
 */
import { ALL_QURAN_SURAHS } from '../services/JuzRepository';
import { NETWORK_ERROR } from './playerBlocks';
import {
  cleanQuestionId,
  cleanQuestionNote,
  cutText,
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
  /** The correct answer, for static questions only (the admin has no edit screen for them). */
  answer?: string;
}

const CATEGORY_TITLES: Record<string, string> = {
  general: 'أسئلة عامة',
  seerah: 'السيرة النبوية',
  bidaa: 'أسئلة البدع',
  akida: 'العقيدة الإسلامية',
  figh: 'الفقه الإسلامي',
  hadith: 'الحديث الشريف',
  tafseer: 'تفسير القرآن',
  history: 'التاريخ الإسلامي',
  arabia: 'اللغة العربية',
};

/** Where a static question is from, by its key: "سورة البقرة، آية 42" or its Islamic category. */
export function staticPlace(key: string): string {
  const ayah = /^ayah:(\d+):(\d+)/.exec(key);
  if (ayah) {
    const surah = ALL_QURAN_SURAHS.find((s) => s.id === Number(ayah[1]));
    return `${surah ? `سورة ${surah.name}` : `سورة رقم ${ayah[1]}`}، آية ${ayah[2]}`;
  }
  return CATEGORY_TITLES[key.split('/')[0]] || '';
}

/** Whether a question's text is Quran text: shown in the challenge's Quran font (`quran-text`). */
export function isQuranQuestion(source: string, questionId: string): boolean {
  return source === 'challenges' || (source === 'static' && /^(ayah|default):/.test(questionId));
}

/**
 * Quran text as displayed in the reports, with all its marks. Only U+065E is drawn as the usual
 * dammatan, as in the challenge (utils/quranUtils.tsx): the Quran font draws it like a "%".
 */
export const quranDisplay = (text: string): string => text.replace(/\u065E/g, '\u064C');

/** Source and permanent id of a question of the game; null when it has none. */
function identify(q: any): { source: 'challenges' | 'static'; questionId: string } | null {
  if (!q || typeof q !== 'object') return null;
  const isSurah = String(q.type || '').toUpperCase() === 'SURAH';
  let key = typeof q.sourceKey === 'string' ? q.sourceKey : '';
  // The same ayah can be asked in both ways, and those are two questions.
  if (key.startsWith('ayah:') && isSurah) key += ':surah';
  // The app's offline list (defaultChallenges.ts); its ids are not ids of the table.
  if (!key && String(q.type || '').toUpperCase() === 'KEYWORD') key = `default:${q.id}`;
  if (key) {
    const questionId = cleanQuestionId('static', key);
    return questionId && { source: 'static', questionId };
  }
  if (String(q.verses?.[0]?.id ?? '').startsWith('gen-')) return null;
  // A surah question made from a mutashabihat row has a temporary id; dbId is the row's own.
  const questionId = cleanQuestionId('challenges', q.dbId ?? q.id);
  return questionId && { source: 'challenges', questionId };
}

/** The correct answer as text: a surah question keeps its surahs as a JSON list. */
function answerText(q: any): string {
  const raw = String(q.correctText ?? '').trim();
  if (!raw.startsWith('[')) return raw;
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.join('، ') : raw;
  } catch {
    return raw;
  }
}

/** The questions of a game that can be reported, once each, in the order played. */
export function reportableChallenges(played: ReadonlyArray<any> | null | undefined): ReportableQuestion[] {
  const out = new Map<string, ReportableQuestion>();
  for (const q of played || []) {
    const found = identify(q);
    if (!found || out.has(`${found.source} ${found.questionId}`)) continue;
    const isStatic = found.source === 'static';
    out.set(`${found.source} ${found.questionId}`, {
      ...found,
      text: String(q.keyword || q.verseText || q.text || '').trim(),
      place: (isStatic && staticPlace(found.questionId)) || questionPlace(q),
      ...(isStatic ? { answer: answerText(q) } : {}),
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
  /** Skipped ones too: they were shown. */
  questions: any[];
}

export const NO_SHOWN_QUESTIONS: ShownQuestions = { session: '', questions: [] };

export function shownSession(challengeMode: unknown, roomId: unknown): string {
  return challengeMode === 'daily' ? 'daily' : roomId ? `room:${roomId}` : 'solo';
}

/** `opened`: the challenge screen was just opened. That is a new game, except in the same room. */
export function recordShown(prev: ShownQuestions, session: string, question: any, opened: boolean): ShownQuestions {
  const isNew = prev.session !== session || (opened && !session.startsWith('room:'));
  const base = isNew ? { ...NO_SHOWN_QUESTIONS, session } : prev;
  // Generated questions can share a temporary id (97000...), so their key counts too.
  if (base.questions.some((q) => String(q.id) === String(question.id) && q.sourceKey === question.sourceKey)) return base;
  return { ...base, questions: [...base.questions, question] };
}

/** The report list of a finished game: what was shown in that session. */
export function reportableShown(shown: ShownQuestions, session: string): ReportableQuestion[] {
  if (shown.session !== session) return [];
  return reportableChallenges(shown.questions);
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
  const text = isQuranQuestion(q.source, q.questionId) ? quranDisplay(q.text) : q.text;
  const cut = cutText(text, max);
  const short = cut.length < text.length ? `${cut}...` : text;
  return `${index + 1}. ${short}${q.place ? ` (${q.place})` : ''}`;
}

export async function reportQuestion(
  q: Pick<ReportableQuestion, 'source' | 'questionId'> & Partial<ReportableQuestion>,
  reason: QuestionReportReason,
  note: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetchImpl('/api/friends?action=report-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'report-question',
        source: q.source,
        questionId: q.questionId,
        reason,
        note: cleanQuestionNote(note),
        ...(q.source === 'static' ? { questionText: q.text, answer: q.answer } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, message: '' };
    if (res.status === 401) return { ok: false, message: 'سجّل الدخول أولاً لإرسال البلاغ' };
    return { ok: false, message: typeof data?.error === 'string' ? data.error : NETWORK_ERROR };
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }
}
