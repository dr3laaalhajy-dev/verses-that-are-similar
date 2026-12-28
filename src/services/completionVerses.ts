/** Adding "complete the verse" questions surah by surah: its verses in order, and which have a question. */
import { ALL_QURAN_SURAHS, getJuzForVerse } from './JuzRepository';
import { quranData, searchGroupedAyahs, type GroupedAyah } from './QuranRepository';
import { isCompletion, locateCompletion, questionKey, surahOf, surahVerses } from './completionBank';
import { normalizeSurahName } from '../utils/arabic';

export interface VerseRow {
  verse: number;
  text: string;
  /** A question about it is saved. */
  asked: boolean;
  /** A verse of one word has no place to cut. */
  cuttable: boolean;
}

export const surahIdOf = (name: string): number | null => {
  const key = normalizeSurahName(name);
  return key ? ALL_QURAN_SURAHS.find((s) => normalizeSurahName(s.name) === key)?.id ?? null : null;
};

const nameOf = (surahId: number) => ALL_QURAN_SURAHS[surahId - 1].name;

/**
 * The verses of a surah that a saved question is about. The whole verse first: in الشرح the words of
 * verse 6 are also inside verse 5. A verse repeated in the surah is marked everywhere, a player gets it once.
 */
export function askedVerses(surahId: number, challenges: any[]): Set<number> {
  const name = nameOf(surahId);
  const wanted = normalizeSurahName(name);
  const verses = surahVerses(name)?.verses ?? [];
  const asked = new Set<number>();
  for (const c of challenges) {
    if (!isCompletion(c) || normalizeSurahName(surahOf(c)) !== wanted) continue;
    const words = questionKey(c);
    const key = verses.some((v) => v.key === words)
      ? words
      : verses.find((v) => v.id === locateCompletion(c)?.verse)?.key;
    if (key) for (const v of verses) if (v.key === key) asked.add(v.id);
  }
  return asked;
}

export function verseRows(surahId: number, challenges: any[]): VerseRow[] {
  const asked = askedVerses(surahId, challenges);
  return quranData[surahId - 1].verses.map((v: any) => ({
    verse: v.id,
    text: v.text,
    asked: asked.has(v.id),
    cuttable: v.text.trim().split(/\s+/).length > 1,
  }));
}

/** The verses of the surah that hold these words; null: nothing was asked for, so all of them. */
export function versesMatching(surahId: number, query: string): Set<number> | null {
  if (!query.trim()) return null;
  return new Set(searchGroupedAyahs(query, Infinity, surahId).flatMap((g) => g.occurrences.map((o) => o.verseNumber)));
}

/** The verse right after this one; the last verse of the surah stays. */
export const verseAfter = (surahId: number, verse: number) => Math.min(verse + 1, quranData[surahId - 1].verses.length);

/** A verse as the search gives it, for the cutting tool: its surah and juz are those of its place. */
export function verseToCut(surahId: number, verse: number): GroupedAyah {
  return {
    text: quranData[surahId - 1].verses[verse - 1].text,
    occurrences: [{
      id: `${surahId}-${verse}`, surah: nameOf(surahId), surahId, verseNumber: verse, juz: getJuzForVerse(surahId, verse)!,
    }],
  };
}
