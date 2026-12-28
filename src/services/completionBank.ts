/**
 * "أكمل الآية" للاعب: الأسئلة المخزّنة في قاعدة البيانات فقط، ولا يُولَّد منها شيء أبداً.
 * Every mode (solo, daily, rooms, halaqah) picks from here, and the screens show the same count,
 * so what a player is offered is what he gets.
 */
import { getJuzForVerse, getJuzsForSurah, getTrueJuzForPosition, JUZ_NAMES_AR } from './JuzRepository';
import { quranData } from './QuranRepository';
import { superNormalizeArabic } from '../utils/challengeHelpers';
import { normalizeSurahName } from '../utils/arabic';
import { shuffled } from '../lib/shuffle';
import { pickUnseen } from '../lib/seenQuestions';

export interface CompletionScope {
  scopeMode?: 'juz' | 'surah';
  selectedJuzs?: number[] | null;
  selectedSurahs?: string[] | null;
}

export const NO_COMPLETION_QUESTIONS = 'لا توجد أسئلة كافية لهذا الاختيار. اختر أجزاء أو سوراً أخرى.';
export const NO_DAILY_QUESTION = 'لا توجد أسئلة متاحة لتحدي اليوم الآن. تحقق من الاتصال ثم حاول بعد قليل.';
/** A room takes at most this many "complete the verse" questions. */
export const MAX_ROOM_COMPLETION = 100;

export const questionsWord = (n: number) =>
  n === 1 ? 'سؤال واحد' : n === 2 ? 'سؤالان' : n >= 3 && n <= 10 ? `${n} أسئلة` : `${n} سؤالاً`;

export const isCompletion = (c: any) => String(c?.type || '').toUpperCase() === 'COMPLETION';

export const questionText = (c: any) => String(c?.verseText || c?.keyword || c?.text || '').trim();

/**
 * The consonants alone. Stored questions mix modern and Uthmani spelling (الصلاة / الصلوٰة), and
 * this is what both share, so the same verse always compares equal.
 */
export const textKey = (text: string) =>
  superNormalizeArabic(text)
    .normalize('NFD')
    .replace(/[^\u0621-\u064A]/g, '')
    .replace(/[اأإآءئؤىيوـ]/g, '');

const stripSurahWord = (name: unknown) => String(name || '').replace(/^\s*سورة\s+/, '').trim();

/** The surah a question is filed under: its own column, its first verse, else the name in its category. */
export function surahOf(c: any): string {
  const own = stripSurahWord(c?.surah || c?.verses?.[0]?.surah);
  if (own) return own;
  const filed = String(c?.category || '').match(/سورة\s+(.+?)\s*(?:-|–|،|$)/);
  return filed ? stripSurahWord(filed[1]) : '';
}

const validJuz = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : null;
};

const JUZ_NAMES = Object.entries(JUZ_NAMES_AR)
  .map(([juz, name]) => ({ juz: Number(juz), name }))
  .sort((a, b) => b.name.length - a.name.length); // "الثالث عشر" before "الثالث"

function storedJuz(c: any): number | null {
  const own = validJuz(c?.juz) ?? validJuz(c?.verses?.[0]?.juz);
  if (own) return own;
  const filed = String(c?.category || '');
  const number = filed.match(/جزء\s*(\d+)/);
  if (number) return validJuz(number[1]);
  return JUZ_NAMES.find((j) => filed.includes(`الجزء ${j.name}`))?.juz ?? null;
}

/** Drops broken questions: no text, fewer than two options, or no right answer among them. */
export function toPlayableCompletion(c: any): any | null {
  if (!questionText(c) || !Array.isArray(c?.options)) return null;
  const answer = c.correctText ? superNormalizeArabic(c.correctText) : '';
  const options = c.options
    .map((opt: any) =>
      typeof opt === 'string'
        ? { text: opt, isCorrect: opt === c.correctText }
        : { ...opt, text: String(opt?.text ?? opt?.label ?? '') }
    )
    .filter((o: any) => o.text.trim().length > 0);
  const solvable = options.some((o: any) => o.isCorrect || (answer && superNormalizeArabic(o.text) === answer));
  return options.length >= 2 && solvable ? { ...c, options } : null;
}

const answerOf = (c: any): string => {
  if (c?.correctText) return String(c.correctText);
  const right = (Array.isArray(c?.options) ? c.options : []).find((o: any) => o?.isCorrect);
  return String(right?.text ?? '');
};

const versesOfSurah = new Map<string, { name: string; id: number; verses: { id: number; key: string }[] } | null>();
export function surahVerses(name: string) {
  const key = normalizeSurahName(name);
  if (!key) return null;
  if (!versesOfSurah.has(key)) {
    const surah = quranData.find((s: any) => normalizeSurahName(s.name) === key);
    versesOfSurah.set(key, surah
      ? { name: surah.name, id: surah.id, verses: surah.verses.map((v: any) => ({ id: v.id, key: textKey(v.text) })) }
      : null);
  }
  return versesOfSurah.get(key) ?? null;
}

interface VersePlace { surah: string; surahId: number; verse: number }
const places = new WeakMap<object, VersePlace | null>();

/**
 * The verse a stored question is about. Its saved verse number is a placeholder, so the verse is
 * looked up by its own words, with the answer first (many verses open alike); null means those words
 * are not in the surah the question is filed under.
 */
export function locateCompletion(c: any): VersePlace | null {
  const known = places.get(c);
  if (known !== undefined) return known;
  const surah = surahVerses(surahOf(c));
  const start = questionText(c).split('*')[0];
  const find = (text: string) => {
    const key = textKey(text);
    return key ? surah?.verses.find((v) => v.key.includes(key)) : undefined;
  };
  const verse = textKey(start) ? find(`${start} ${answerOf(c)}`) || find(start) : undefined;
  const place = surah && verse ? { surah: surah.name, surahId: surah.id, verse: verse.id } : null;
  places.set(c, place);
  return place;
}

/** The words of a question, its start and its answer together, as they are compared with a verse. */
export const questionKey = (c: any) => textKey(`${questionText(c).split('*')[0]} ${answerOf(c)}`);

/** Whether a question is made of the words of this verse. */
export function isFromVerse(question: { keyword?: string; correctText?: string }, at: { surah: string; verseNumber: number }): boolean {
  const words = questionKey(question);
  return Boolean(words && surahVerses(at.surah)?.verses.find((v) => v.id === at.verseNumber)?.key.includes(words));
}

/**
 * The juz to save with a question, by the place of its verse in the mushaf. `picked` is the verse the
 * admin chose, trusted while the question is still made of its words; when the verse cannot be told,
 * the juz he chose is kept only if the surah is in it. null: not known.
 */
export function juzOfCompletion(
  question: { surah?: string | null; keyword?: string; correctText?: string },
  picked?: { surahId: number; verseNumber: number } | null,
  chosenJuz?: number | null
): number | null {
  const c = { type: 'COMPLETION', ...question };
  const surah = surahVerses(surahOf(c));
  if (picked && surah?.id === picked.surahId && isFromVerse(c, { surah: surah.name, verseNumber: picked.verseNumber })) {
    return getJuzForVerse(picked.surahId, picked.verseNumber);
  }
  const place = locateCompletion(c);
  if (place) return getJuzForVerse(place.surahId, place.verse);
  const chosen = validJuz(chosenJuz);
  const juzs = surah ? getJuzsForSurah(surah.id) : [];
  if (juzs.length === 1) return juzs[0];
  return !juzs.length || (chosen && juzs.includes(chosen)) ? chosen : null;
}

function juzsOf(c: any): number[] {
  const place = locateCompletion(c);
  if (place) return getTrueJuzForPosition(place.surah, place.verse);
  const surah = surahOf(c);
  const juz = storedJuz(c);
  return surah ? getTrueJuzForPosition(surah, null, juz) : juz ? [juz] : [];
}

/** Nothing chosen, or all 30 juzs: the whole Quran. */
export const isWholeQuran = (scope: CompletionScope): boolean =>
  scope.scopeMode === 'surah'
    ? !scope.selectedSurahs?.length
    : !scope.selectedJuzs?.length || scope.selectedJuzs.length >= 30;

export function completionInScope(c: any, scope: CompletionScope): boolean {
  if (isWholeQuran(scope)) return true;
  if (scope.scopeMode === 'surah') {
    const name = normalizeSurahName(surahOf(c));
    return Boolean(name) && scope.selectedSurahs!.some((s) => normalizeSurahName(s) === name);
  }
  return juzsOf(c).some((j) => scope.selectedJuzs!.includes(j));
}

/**
 * One question per verse, in random order. The same verse may be cut at a different word in another
 * question: it is known by its place in the Quran, else by its words.
 */
export function oneQuestionPerVerse(questions: any[]): any[] {
  const kept: any[] = [];
  const verses = new Set<string>();
  const texts = new Set<string>();
  const unplaced: { c: any; text: string }[] = [];
  for (const c of shuffled(questions)) {
    const place = locateCompletion(c);
    const text = textKey(`${questionText(c)} ${answerOf(c)}`);
    if (!place) {
      unplaced.push({ c, text });
      continue;
    }
    const verse = `${place.surahId}:${place.verse}`;
    if (verses.has(verse) || texts.has(text)) continue;
    verses.add(verse);
    texts.add(text);
    kept.push(c);
  }
  // Longest first, so how many remain does not depend on the shuffle.
  unplaced.sort((a, b) => b.text.length - a.text.length);
  for (const { c, text } of unplaced) {
    if (!text || [...texts].some((t) => t.startsWith(text))) continue;
    texts.add(text);
    kept.push(c);
  }
  return shuffled(kept);
}

/** The stored questions a player can really be asked in this scope. Its length is the count to show. */
export function availableCompletion(bank: any[] | null | undefined, scope: CompletionScope = {}): any[] {
  return oneQuestionPerVerse(
    (Array.isArray(bank) ? bank : []).filter((c) => isCompletion(c) && toPlayableCompletion(c) && completionInScope(c, scope))
  );
}

/** Up to `count` of them, those the player has not seen lately first. Never more than there are. */
export const pickCompletion = (bank: any[] | null | undefined, scope: CompletionScope, count: number, seen?: readonly string[]): any[] =>
  pickUnseen(availableCompletion(bank, scope), count, seen);

/** Joins lists of stored questions (the server's, the ones in memory), each question once. */
export function mergeCompletionBanks(...lists: (any[] | null | undefined)[]): any[] {
  const byId = new Map<string, any>();
  for (const list of lists) {
    for (const c of Array.isArray(list) ? list : []) {
      if (isCompletion(c) && !byId.has(String(c.id))) byId.set(String(c.id), c);
    }
  }
  return [...byId.values()];
}

/**
 * The daily challenge: the stored verse questions; when there are none, any other stored question
 * with options to choose from; otherwise nothing, and the player is told.
 */
export function dailyQuestionPool(completion: any[], others: any[]): any[] {
  return completion.length > 0 ? completion : others.filter((c) => c && toPlayableCompletion(c));
}

const COUNT_CHOICES = [5, 10, 15, 20];

/** The counts a player may choose: 5, 10, 15, 20 within what is available, and all of it when less. */
export function countChoices(available?: number | null): number[] {
  if (available === undefined || available === null) return COUNT_CHOICES;
  const within = COUNT_CHOICES.filter((n) => n <= available);
  const top = COUNT_CHOICES[COUNT_CHOICES.length - 1];
  return available > 0 && available < top && !within.includes(available) ? [...within, available] : within;
}

/** The count in force: what the player asked for, or the most there is. 0 when there is nothing. */
export const countWithin = (wanted: number, available?: number | null): number =>
  available === undefined || available === null ? wanted : Math.min(wanted, available);

