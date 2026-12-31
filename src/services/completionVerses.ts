/** Adding "complete the verse" questions surah by surah: its verses in order, and which have a question. */
import { ALL_QURAN_SURAHS, getJuzForVerse } from './JuzRepository';
import { quranData, searchGroupedAyahs, type GroupedAyah } from './QuranRepository';
import { isCompletion, locateCompletion, questionKey, surahOf, surahVerses } from './completionBank';
import { normalizeSurahName } from '../utils/arabic';
import { superNormalizeArabic } from '../utils/challengeHelpers';

export interface VerseRow {
  verse: number;
  text: string;
  /** A question about it is saved. */
  asked: boolean;
  /** The surahs that have a question of this same text, when this one has none. One question is enough. */
  askedIn: string[];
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

/** The words of a verse alone, to know the verses of the same text. */
export const wordsOfVerse = (text: string) => superNormalizeArabic(text).replace(/[^\u0621-\u064A]/g, '');

/** Which surahs, other than this one, have a saved question of each text. */
function askedElsewhere(surahId: number, challenges: any[]): Map<string, string[]> {
  const surahs = new Map<string, Set<number>>();
  for (const c of challenges) {
    if (!isCompletion(c)) continue;
    const place = locateCompletion(c);
    if (!place || place.surahId === surahId) continue;
    const text = wordsOfVerse(quranData[place.surahId - 1].verses[place.verse - 1].text);
    surahs.set(text, (surahs.get(text) ?? new Set()).add(place.surahId));
  }
  return new Map([...surahs].map(([text, ids]) => [text, [...ids].sort((a, b) => a - b).map(nameOf)]));
}

/** The verse of a saved question for each text of the mushaf that has one. */
export function savedTexts(challenges: any[]): Map<string, { surah: string; surahId: number; verse: number }> {
  const texts = new Map<string, { surah: string; surahId: number; verse: number }>();
  for (const c of challenges) {
    const place = isCompletion(c) ? locateCompletion(c) : null;
    if (place) texts.set(wordsOfVerse(quranData[place.surahId - 1].verses[place.verse - 1].text), place);
  }
  return texts;
}

/** Why a start cannot be saved again: the surah and the verse of the question that has it. */
export function takenStartMessage(question: any): string {
  if (!isCompletion(question)) return 'هذه البداية مستعملة في سؤال محفوظ من قسم آخر. غيّر البداية ثم احفظ.';
  const place = locateCompletion(question);
  const at = place ? `سورة ${place.surah}، الآية ${place.verse}` : surahOf(question) ? `سورة ${surahOf(question)}` : 'سورة غير معروفة';
  return `هذه البداية مستعملة في سؤال محفوظ: ${at}. غيّر مكان القص ثم احفظ.`;
}

/** The saved question that already has this start, other than the one being edited. */
export const questionWithStart = (keyword: string, challenges: any[], editingId?: number | null) =>
  challenges.find((c) => c?.id !== editingId && String(c?.keyword ?? '').trim() === keyword.trim());

export function verseRows(surahId: number, challenges: any[]): VerseRow[] {
  const asked = askedVerses(surahId, challenges);
  const elsewhere = askedElsewhere(surahId, challenges);
  return quranData[surahId - 1].verses.map((v: any) => ({
    verse: v.id,
    text: v.text,
    asked: asked.has(v.id),
    askedIn: asked.has(v.id) || !elsewhere.size ? [] : elsewhere.get(wordsOfVerse(v.text)) ?? [],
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
