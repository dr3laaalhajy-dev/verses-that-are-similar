/**
 * How many "complete the verse" questions there are for each surah and each juz, for the admins.
 * Counted by completionBank itself, so the number here is the one a player is offered for that choice.
 */
import { ALL_QURAN_SURAHS, getJuzsForSurah, JUZ_NAMES_AR } from './JuzRepository';
import { quranData } from './QuranRepository';
import { availableCompletion, isCompletion, surahOf, toPlayableCompletion } from './completionBank';
import { normalizeSurahName } from '../utils/arabic';

/** Below this a surah or a juz has few questions: the most a player may ask for at once. */
export const ENOUGH_QUESTIONS = 20;

export type CoverageState = 'empty' | 'low' | 'enough';
export interface CoverageRow {
  id: number;
  name: string;
  count: number;
  /** What the count is compared with: 20, or the verses of a surah that has fewer. */
  target: number;
  state: CoverageState;
}
export interface CompletionStats {
  /** Saved in the database. */
  saved: number;
  /** What a player can be asked in the whole Quran: a verse once, and no broken question. */
  total: number;
  surahs: CoverageRow[];
  juzs: CoverageRow[];
}

const versesOf = (surahId: number): any[] => quranData[surahId - 1].verses;

const mostPossible = new Map<number, number>();
/**
 * The most questions a short surah can ever have. A verse of one word cannot be cut, and a verse
 * repeated in its surah is one question: العصر has 3 verses and 2 questions at most.
 */
function mostQuestions(surahId: number): number {
  let most = mostPossible.get(surahId);
  if (most === undefined) {
    const surah = quranData[surahId - 1].name;
    most = availableCompletion(versesOf(surahId).flatMap((verse) => {
      const [first, ...rest] = String(verse.text).trim().split(/\s+/);
      const answer = rest.join(' ');
      return answer
        ? [{ type: 'COMPLETION', surah, keyword: first, correctText: answer, options: [{ text: answer, isCorrect: true }, { text: '-' }] }]
        : [];
    })).length;
    mostPossible.set(surahId, most);
  }
  return most;
}

const stateOf = (count: number, needed: number): CoverageState => (count === 0 ? 'empty' : count < needed ? 'low' : 'enough');
/** Fewest first; the same number in the order of the mushaf. */
const fewestFirst = (rows: CoverageRow[]) => rows.sort((a, b) => a.count - b.count || a.id - b.id);

export function completionStats(challenges: any[]): CompletionStats {
  const saved = challenges.filter(isCompletion);

  // Only to ask completionBank about the questions that can count: it decides which of them do.
  const bySurah = new Map<string, any[]>();
  const unknownSurah: any[] = [];
  const known = new Set(ALL_QURAN_SURAHS.map((s) => normalizeSurahName(s.name)));
  for (const c of saved) {
    if (!toPlayableCompletion(c)) continue;
    const name = normalizeSurahName(surahOf(c));
    if (!known.has(name)) unknownSurah.push(c);
    else if (bySurah.has(name)) bySurah.get(name)!.push(c);
    else bySurah.set(name, [c]);
  }
  const of = (surahName: string) => bySurah.get(normalizeSurahName(surahName)) ?? [];

  const surahs = ALL_QURAN_SURAHS.map(({ id, name }): CoverageRow => {
    const count = availableCompletion(of(name), { scopeMode: 'surah', selectedSurahs: [name] }).length;
    const verses = versesOf(id).length;
    const target = Math.min(ENOUGH_QUESTIONS, verses);
    return { id, name, count, target, state: stateOf(count, verses <= ENOUGH_QUESTIONS ? mostQuestions(id) : target) };
  });
  const juzs = Object.keys(JUZ_NAMES_AR).map(Number).map((juz): CoverageRow => {
    const near = ALL_QURAN_SURAHS.filter((s) => getJuzsForSurah(s.id).includes(juz)).flatMap((s) => of(s.name));
    const count = availableCompletion([...near, ...unknownSurah], { scopeMode: 'juz', selectedJuzs: [juz] }).length;
    return { id: juz, name: JUZ_NAMES_AR[juz], count, target: ENOUGH_QUESTIONS, state: stateOf(count, ENOUGH_QUESTIONS) };
  });

  return { saved: saved.length, total: availableCompletion(saved).length, surahs: fewestFirst(surahs), juzs: fewestFirst(juzs) };
}
