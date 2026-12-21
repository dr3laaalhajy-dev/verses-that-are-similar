/**
 * Rules of the question reports, the only copy: used by the server (questionReports.ts) and by
 * the app (src/lib/questionReports.ts). Pure functions, no database, no imports.
 */

/** The tables whose questions can be reported (question_reports.question_source). */
export const QUESTION_SOURCES = ['challenges', 'who_am_i_questions'] as const;
export type QuestionSource = (typeof QUESTION_SOURCES)[number];

export const QUESTION_REPORT_REASONS = ['wrong_question', 'wrong_answer', 'spelling', 'unclear'] as const;
export type QuestionReportReason = (typeof QUESTION_REPORT_REASONS)[number];

export const QUESTION_REPORT_REASON_LABELS: Record<QuestionReportReason, string> = {
  wrong_question: 'خطأ في السؤال',
  wrong_answer: 'الإجابة خاطئة',
  spelling: 'خطأ إملائي',
  unclear: 'السؤال غير واضح',
};

export const QUESTION_NOTE_MAX = 300;
export const QUESTION_TEXT_MAX = 500;

export function isQuestionReportReason(value: unknown): value is QuestionReportReason {
  return typeof value === 'string' && (QUESTION_REPORT_REASONS as readonly string[]).includes(value);
}

/** The first `max` characters (code points, as char_length counts them in the database). */
export function cutText(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('').trim();
}

/** One line: no control or text-direction characters, single spaces, cut to 300. Empty: null. */
export function cleanQuestionNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const oneLine = value
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '')
    .replace(/ +/g, ' ')
    .trim();
  return cutText(oneLine, QUESTION_NOTE_MAX) || null;
}

/** The id as stored, when its form fits its table's key (challenges: integer, who_am_i_questions: uuid). */
export function cleanQuestionId(source: unknown, value: unknown): string | null {
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (source === 'challenges') return /^[1-9]\d{0,9}$/.test(s) && Number(s) <= 2147483647 ? s : null;
  if (source === 'who_am_i_questions') return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s) ? s : null;
  return null;
}

const bareSurah = (v: unknown) => String(v ?? '').trim().replace(/^سورة\s+/, '');

/**
 * Where a question of `challenges` is from: "سورة البقرة، آية 5", "سورة البقرة، سورة النساء" or
 * '' when the question does not say. Two surah names at most.
 */
export function questionPlace(q: any): string {
  const verses: any[] = Array.isArray(q?.verses) ? q.verses.filter(Boolean) : [];
  let names = [...new Set(verses.map((v) => bareSurah(v.surah)).filter(Boolean))];
  if (!names.length && bareSurah(q?.surah)) names = [bareSurah(q.surah)];
  if (!names.length && String(q?.type || '').toUpperCase() === 'SURAH' && q?.correctText) {
    try {
      const list = JSON.parse(q.correctText);
      names = (Array.isArray(list) ? list : [list]).map(bareSurah).filter(Boolean);
    } catch {
      names = [bareSurah(q.correctText)];
    }
  }
  if (!names.length) return String(q?.category || '').includes('سورة') ? String(q.category).trim() : '';
  const shown = names.slice(0, 2).map((n) => `سورة ${n}`).join('، ');
  if (names.length > 2) return `${shown} وغيرها`;
  const ayah = verses.length === 1 ? Number(verses[0].number ?? verses[0].verseNumber) : 0;
  return ayah > 0 ? `${shown}، آية ${ayah}` : shown;
}
