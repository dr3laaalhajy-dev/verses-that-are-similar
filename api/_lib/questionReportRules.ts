/**
 * Rules of the question reports, the only copy: used by the server (questionReports.ts) and by
 * the app (src/lib/questionReports.ts). Pure functions, no database, no imports.
 */

/** question_reports.question_source: a table, or 'static' for the questions in the app's own code. */
export const QUESTION_SOURCES = ['challenges', 'who_am_i_questions', 'static'] as const;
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

/**
 * At most the first `max` characters (code points, as char_length counts them in the database).
 * Never cuts between a letter and its marks: a letter whose marks do not all fit is left out.
 */
export function cutText(text: string, max: number): string {
  const chars = Array.from(text);
  let end = max;
  while (end > 0 && end < chars.length && /\p{M}/u.test(chars[end])) end--;
  return chars.slice(0, end || max).join('').trim();
}

/**
 * One line: no control or text-direction characters, no repeated spaces, cut to `max`. Empty: null.
 * Nothing else changes: the marks of a Quran text are kept as they are.
 */
export function cleanLine(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const oneLine = value
    .replace(/\s{2,}|[\t\n\v\f\r\u2028\u2029]/g, ' ')
    .replace(/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '')
    .replace(/ +/g, ' ')
    .trim();
  return cutText(oneLine, max) || null;
}

export const cleanQuestionNote = (value: unknown) => cleanLine(value, QUESTION_NOTE_MAX);

/**
 * Keys of the static questions: `ayah:<surah>:<ayah>` ("complete the verse"), the same with
 * `:surah` ("name the surah"), `category/topic/level#n` (Islamic) and `default:<n>` (offline list).
 */
const STATIC_KEY =
  /^(ayah:([1-9]|[1-9]\d|10\d|11[0-4]):[1-9]\d{0,2}(:surah)?|[a-z]{1,20}\/[A-Za-z0-9_-]{1,60}\/[a-z0-9]{1,10}#\d{1,5}|default:[1-9]\d{0,4})$/;

/** The id as stored, when its form fits its source (challenges: integer, who_am_i_questions: uuid, static: key). */
export function cleanQuestionId(source: unknown, value: unknown): string | null {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (source === 'static') return STATIC_KEY.test(raw) ? raw : null; // Some topics have capitals (Yasin).
  const s = raw.toLowerCase();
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

/** Source and permanent id of a question of the game; null when it has none. */
export function identifyQuestion(q: any): { source: 'challenges' | 'static'; questionId: string } | null {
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
export function answerText(q: any): string {
  const raw = String(q.correctText ?? '').trim();
  if (!raw.startsWith('[')) return raw;
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.join('، ') : raw;
  } catch {
    return raw;
  }
}
