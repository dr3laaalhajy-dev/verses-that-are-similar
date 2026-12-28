/**
 * Saving "complete the verse" questions: what the options must be, and saving many at once.
 * The server has no text of the mushaf, so the words come from the admin's app, as they do for one question.
 */
import { ALL_QURAN_SURAHS, JUZ_NAMES_AR, getJuzForVerse } from './quranScope.js';
import { superNormalizeArabic } from './arabicText.js';
import { optionText } from './optionMatch.js';
import { isTakenStart, readVersePlace, saveWithPlace, takenStart } from './versePlace.js';

/** The most questions in one import. */
export const MAX_IMPORT = 50;
/** The start and the options of one question. The longest verse, البقرة 282, has about 1300 letters. */
const MAX_TEXT = 12000;
const AT_ONCE = 5;

const words = (text: unknown) => String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');

/** Why these options cannot be saved: they must be four, all different, with the right one among them. */
export function optionsProblem(options: unknown, correctText: unknown): string | null {
  if (!Array.isArray(options) || options.length !== 4) return 'يجب أن تكون الخيارات أربعة';
  const texts = options.map((o) => words(optionText(o)));
  if (texts.some((t) => !t)) return 'أحد الخيارات فارغ';
  if (new Set(texts).size !== 4) return 'يوجد خياران متطابقان';
  const right = words(correctText);
  if (!right || !texts.includes(right)) return 'الجواب الصحيح ليس بين الخيارات';
  const flags = options.map((o: any) => Boolean(o && typeof o === 'object' && o.isCorrect === true));
  if (flags.includes(true) && (flags.filter(Boolean).length !== 1 || !flags[texts.indexOf(right)])) return 'علامة الجواب الصحيح على خيار آخر';
  return null;
}

/** The words of a whole question, whatever the place it is cut at. */
const wholeText = (c: any) => superNormalizeArabic(`${c?.keyword ?? ''} ${c?.correctText ?? ''}`).replace(/[^\u0621-\u064A]/g, '');

const placeName = (surah: unknown, verse: unknown) => `سورة ${surah || 'غير معروفة'}${verse ? `، الآية ${verse}` : ''}`;

export interface ImportResult { saved: boolean; id?: number; reason?: string; taken?: any }

/** Checks each question by itself and saves the good ones. One answer for each, in the same order. */
export async function importCompletion(db: any, questions: any[]): Promise<ImportResult[]> {
  const { data, error } = await db.from('challenges').select('*').eq('type', 'COMPLETION');
  if (error) throw error;
  const verses = new Set<string>();
  const texts = new Map<string, string>();
  for (const c of data || []) {
    if (c.surah_id && c.verse_number) verses.add(`${c.surah_id}:${c.verse_number}`);
    texts.set(wholeText(c), placeName(c.surah, c.verse_number));
  }

  const results: ImportResult[] = [];
  const ready: { at: number; row: any; columns: any }[] = [];
  questions.forEach((q, at) => {
    const refuse = (reason: string) => { results[at] = { saved: false, reason }; };
    const place = readVersePlace({ surah_id: q?.surah_id ?? null, verse_number: q?.verse_number ?? null }, null);
    if ('refused' in place) return refuse(place.refused);
    const { surah_id: surahId, verse_number: verse } = place.columns;
    if (!surahId || !verse) return refuse('رقم السورة أو الآية ناقص');
    const { keyword, correctText, options, level } = q;
    if (typeof keyword !== 'string' || !keyword.replace(/[.\s]/g, '') || typeof correctText !== 'string' || !correctText.trim()) return refuse('نص السؤال ناقص');
    if (JSON.stringify([keyword, correctText, options]).length > MAX_TEXT) return refuse('نص السؤال أطول من المسموح');
    const problem = optionsProblem(options, correctText);
    if (problem) return refuse(problem);
    if (verses.has(`${surahId}:${verse}`)) return refuse('لهذه الآية سؤال محفوظ');
    const text = wholeText(q);
    if (texts.has(text)) return refuse(`لنص هذه الآية سؤال محفوظ: ${texts.get(text)}`);
    const surah = ALL_QURAN_SURAHS[surahId - 1].name;
    const juz = getJuzForVerse(surahId, verse);
    verses.add(`${surahId}:${verse}`);
    texts.set(text, placeName(surah, verse));
    ready.push({
      at,
      columns: place.columns,
      row: {
        keyword: keyword.trim(),
        verses: [],
        category: `سورة ${surah} - الجزء ${JUZ_NAMES_AR[juz!]}`,
        level: ['easy', 'medium', 'hard'].includes(level) ? level : 'medium',
        type: 'COMPLETION',
        audioUrl: null,
        options: options.map((o: any) => ({ text: optionText(o), isCorrect: words(optionText(o)) === words(correctText) })),
        correctText,
        juz,
        surah,
      },
    });
  });

  const save = async ({ at, row, columns }: (typeof ready)[number]) => {
    try {
      const { data: saved, error: failed } = await saveWithPlace<any>(row, columns, (r) => db.from('challenges').insert(r).select().single());
      if (isTakenStart(failed)) {
        const { message, taken } = await takenStart(db, row.keyword);
        results[at] = { saved: false, reason: message, taken };
      } else if (failed) throw failed;
      else results[at] = { saved: true, id: saved?.id };
    } catch (failed: any) {
      console.error('Import question failed:', failed?.message);
      results[at] = { saved: false, reason: 'تعذر حفظه الآن. حاول مرة أخرى' };
    }
  };
  for (let i = 0; i < ready.length; i += AT_ONCE) await Promise.all(ready.slice(i, i + AT_ONCE).map(save));
  return results;
}
