/**
 * The verse of a "complete the verse" question, saved by its numbers: challenges.surah_id and
 * challenges.verse_number. A database may not have the two columns yet, and saving goes on without them.
 *
 * The server has no text of the mushaf. It checks that the numbers are of a real verse and of the
 * surah written in the question. Whether the words are of that verse is checked by the app
 * (locateCompletion), which also knows a question whose start is in the verse before.
 */
import { ALL_QURAN_SURAHS } from './quranScope.js';
import { normalizeSurahName } from './arabicText.js';

/** How many verses each surah has, in the order of the mushaf. */
export const VERSES_IN_SURAH = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98,
  135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88,
  75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29,
  22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31,
  50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8,
  19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

export interface VersePlaceColumns { surah_id: number | null; verse_number: number | null }

const empty = (v: unknown) => v === undefined || v === null || v === '';

/** The two columns to write; nothing when the request does not speak of them; or why it is refused. */
export function readVersePlace(body: any, surah: string | null): { columns: Partial<VersePlaceColumns> } | { refused: string } {
  const { surah_id: surahId, verse_number: verse } = body ?? {};
  if (surahId === undefined && verse === undefined) return { columns: {} };
  if (empty(surahId) && empty(verse)) return { columns: { surah_id: null, verse_number: null } };
  const meta = Number.isInteger(surahId) ? ALL_QURAN_SURAHS[surahId - 1] : undefined;
  if (!meta) return { refused: 'رقم السورة غير صحيح' };
  const verses = VERSES_IN_SURAH[meta.id - 1];
  if (!Number.isInteger(verse) || verse < 1 || verse > verses) {
    return { refused: `رقم الآية غير صحيح. سورة ${meta.name} فيها ${verses} آية` };
  }
  if (surah && normalizeSurahName(surah) !== normalizeSurahName(meta.name)) {
    return { refused: `السورة المكتوبة "${surah}" لا تطابق رقم السورة (${meta.name})` };
  }
  return { columns: { surah_id: meta.id, verse_number: verse } };
}

/** The database does not have the two columns yet (their SQL has not run there). */
const lacksColumns = (error: any): boolean =>
  ['PGRST204', '42703'].includes(String(error?.code || '')) && /surah_id|verse_number/.test(String(error?.message || ''));

/** Writes a question with its numbers, and without them where the columns do not exist. */
export async function saveWithPlace<T extends { error: any }>(
  row: Record<string, any>,
  columns: Partial<VersePlaceColumns>,
  write: (row: Record<string, any>) => PromiseLike<T>
): Promise<T> {
  const saved = await write({ ...row, ...columns });
  return Object.keys(columns).length && lacksColumns(saved.error) ? write(row) : saved;
}

/** Two questions cannot have the same start: the refusal says which surah and verse have it. */
export const isTakenStart = (error: any): boolean => String(error?.code || '') === '23505' && /keyword/.test(`${error?.message} ${error?.details}`);

export async function takenStart(db: any, keyword: string) {
  const { data } = await db.from('challenges').select('*').eq('keyword', keyword).limit(1).maybeSingle();
  const at = data?.surah ? ` في سورة ${data.surah}${data.verse_number ? `، الآية ${data.verse_number}` : ''}` : '';
  return {
    message: `هذه البداية مستعملة في سؤال محفوظ${at}. غيّر البداية ثم احفظ.`,
    // The app has the mushaf, so it can name the verse of a question saved without its number.
    taken: data ? { id: data.id, type: data.type, keyword: data.keyword, correctText: data.correctText, surah: data.surah, category: data.category, surah_id: data.surah_id, verse_number: data.verse_number } : null,
  };
}
