/**
 * Saving many "surah name" questions at once. The server has no text of the mushaf: the admin's app
 * sends the text and its places, and the names, the juzs and the answers are made from the places here.
 */
import { ALL_QURAN_SURAHS, formatJuzsDescription, getJuzForVerse } from './quranScope.js';
import { superNormalizeArabic } from './arabicText.js';
import { isTakenStart, readVersePlace } from './versePlace.js';
import type { ImportResult } from './completionImport.js';

/** More surahs than this is too much to ask one player for. */
export const MAX_SURAHS = 5;
export const MIN_WORDS = 3;
/** The phrase of the most places, "فبأي آلاء ربكما تكذبان", has 31. */
const MAX_PLACES = 100;
const MAX_TEXT = 3000;
const AT_ONCE = 5;

const textOf = (keyword: unknown) => superNormalizeArabic(keyword).replace(/[^\u0621-\u064A]/g, '');

/** Checks each question by itself and saves the good ones. One answer for each, in the same order. */
export async function importSurah(db: any, questions: any[]): Promise<ImportResult[]> {
  const { data, error } = await db.from('challenges').select('*').eq('type', 'SURAH');
  if (error) throw error;
  const texts = new Set((data || []).map((c: any) => textOf(c.keyword)));

  const results: ImportResult[] = [];
  const ready: { at: number; row: any }[] = [];
  questions.forEach((q, at) => {
    const refuse = (reason: string) => { results[at] = { saved: false, reason }; };
    const keyword = typeof q?.keyword === 'string' ? q.keyword.trim().replace(/\s+/g, ' ') : '';
    if (!textOf(keyword)) return refuse('نص السؤال ناقص');
    if (keyword.length > MAX_TEXT) return refuse('نص السؤال أطول من المسموح');
    if (q.whole !== true && keyword.split(' ').length < MIN_WORDS) return refuse(`العبارة قصيرة. أقلها ${MIN_WORDS} كلمات`);
    if (!Array.isArray(q.places) || !q.places.length || q.places.length > MAX_PLACES) return refuse('أماكن العبارة ناقصة');
    const verses: any[] = [];
    const seen = new Set<string>();
    for (const p of q.places) {
      const place = readVersePlace({ surah_id: p?.surah_id ?? null, verse_number: p?.verse_number ?? null }, null);
      if ('refused' in place) return refuse(place.refused);
      const { surah_id: surahId, verse_number: verse } = place.columns;
      if (!surahId || !verse) return refuse('رقم السورة أو الآية ناقص');
      if (seen.has(`${surahId}:${verse}`)) continue;
      seen.add(`${surahId}:${verse}`);
      verses.push({ id: `${surahId}:${verse}`, surah: ALL_QURAN_SURAHS[surahId - 1].name, surah_number: surahId, verse_number: verse, number: verse, juz: getJuzForVerse(surahId, verse), text: keyword });
    }
    verses.sort((a, b) => a.surah_number - b.surah_number || a.verse_number - b.verse_number);
    const surahs = [...new Set(verses.map((v) => v.surah))];
    if (surahs.length > MAX_SURAHS) return refuse(`وردت في ${surahs.length} سور، والحد ${MAX_SURAHS}`);
    if (texts.has(textOf(keyword))) return refuse('محفوظ من قبل');
    texts.add(textOf(keyword));
    ready.push({
      at,
      row: {
        keyword,
        verses,
        category: formatJuzsDescription([...new Set(verses.map((v) => v.juz))].sort((a, b) => a - b)),
        level: ['easy', 'medium', 'hard'].includes(q.level) ? q.level : 'medium',
        type: 'SURAH',
        audioUrl: null,
        options: null,
        correctText: JSON.stringify(surahs),
        juz: verses[0].juz,
        surah: surahs[0],
      },
    });
  });

  const save = async ({ at, row }: (typeof ready)[number]) => {
    try {
      const { data: saved, error: failed } = await db.from('challenges').insert(row).select().single();
      if (isTakenStart(failed)) results[at] = { saved: false, reason: 'هذا النص محفوظ في قسم آخر. أضف كلمة أو احذف كلمة' };
      else if (failed) throw failed;
      else results[at] = { saved: true, id: saved?.id };
    } catch (failed: any) {
      console.error('Import question failed:', failed?.message);
      results[at] = { saved: false, reason: 'تعذر حفظه الآن. حاول مرة أخرى' };
    }
  };
  for (let i = 0; i < ready.length; i += AT_ONCE) await Promise.all(ready.slice(i, i + AT_ONCE).map(save));
  return results;
}
