/**
 * For the admins, "surah name": the phrases of the mushaf found in more than one surah, each with
 * every place it is in. Players are never given one of these: they get what an admin saved.
 */
import { quranData } from './QuranRepository';
import { ALL_QURAN_SURAHS, getJuzForVerse } from './JuzRepository';
import { normalizeSurahName } from '../utils/arabic';
import { textKey } from './completionBank';
import { MAX_SURAHS, MIN_WORDS } from '../../api/_lib/surahImport';
import type { Level } from './completionDraft';

export { MAX_SURAHS, MIN_WORDS };
/** A suggestion that is not a whole verse has at least this many words. */
const SUGGESTED_WORDS = 4;
const LONGEST = 20;

const ORNAMENTS = /[۞۩]/g;
const PAUSE = /[ۖۗۘۚۛ]/;

/**
 * The letters of a word as they are read. One script writes the same word in two ways
 * (كتٰب and كتاب, على and علىٰ), and these must be equal; قال and قل must not.
 */
export const letters = (word: string): string =>
  word.normalize('NFC')
    .replace(/ى\u0670/g, 'ى')
    .replace(/و\u0670/g, 'ا')
    .replace(/[\u0670أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و').replace(/[ئى]/g, 'ي').replace(/\u0654/g, 'ء')
    .replace(/[^\u0621-\u064A]|ـ/g, '');

/** Its vowels, without what only the next or the previous word changes. */
const vowels = (word: string): string =>
  (word.normalize('NFC').replace(/^([^\u064B-\u0652]*)\u0651/, '$1').match(/[\u064E-\u0651]/g) || []).join('').slice(0, -1);

interface Word { shown: string; key: number; vowels: string; pause: boolean }
interface VerseOf { surahId: number; verse: number; from: number; to: number; loose: string; starts: number[] }

interface Mushaf { words: Word[]; verses: VerseOf[]; verseAt: Int32Array; ids: Map<string, number>; at: number[][] }
let mushaf: Mushaf | null = null;
function read(): Mushaf {
  if (mushaf) return mushaf;
  const words: Word[] = [];
  const verses: VerseOf[] = [];
  const ids = new Map<string, number>();
  const at: number[][] = [];
  for (const surah of quranData) {
    for (const v of surah.verses) {
      const from = words.length;
      const starts: number[] = [];
      let loose = '';
      for (const raw of String(v.text).split(/\s+/)) {
        const shown = raw.replace(ORNAMENTS, '');
        const key = letters(shown);
        if (!key) { // a pause sign standing alone
          if (words.length > from && PAUSE.test(raw)) words[words.length - 1].pause = true;
          continue;
        }
        if (!ids.has(key)) { ids.set(key, ids.size); at.push([]); }
        const id = ids.get(key)!;
        at[id].push(words.length);
        starts.push(loose.length);
        loose += textKey(shown);
        words.push({ shown, key: id, vowels: vowels(shown), pause: PAUSE.test(raw) });
      }
      verses.push({ surahId: surah.id, verse: v.id, from, to: words.length, loose, starts });
    }
  }
  const verseAt = new Int32Array(words.length);
  verses.forEach((v, i) => verseAt.fill(i, v.from, v.to));
  return (mushaf = { words, verses, verseAt, ids, at });
}

export interface Place { surahId: number; surah: string; verse: number; juz: number }
/** A phrase by where it is in the mushaf: words `from` to `to` (not included) of its verse. */
export interface Phrase { id: string; surahId: number; verse: number; from: number; to: number; words: number; level: Level }

const verseOf = (surahId: number, verse: number) => read().verses.find((v) => v.surahId === surahId && v.verse === verse)!;
const placeOf = (v: VerseOf): Place =>
  ({ surahId: v.surahId, surah: ALL_QURAN_SURAHS[v.surahId - 1].name, verse: v.verse, juz: getJuzForVerse(v.surahId, v.verse)! });
const span = (p: Phrase): [number, number] => { const v = verseOf(p.surahId, p.verse); return [v.from + p.from, v.from + p.to]; };

const show = (from: number, to: number) => {
  const text = read().words.slice(from, to).map((w) => w.shown).join(' ');
  return text.replace(/[\u06D6-\u06DC]+$/, '').trim();
};
export const phraseText = (p: Phrase): string => show(...span(p));

/**
 * Every position of these words, each inside one verse. A joined و or ف before the first one is the
 * same phrase: "والحمد لله رب العالمين" holds "الحمد لله رب العالمين".
 */
function positions(keys: number[], firstWord?: string): number[] {
  const { words, verses, verseAt, at, ids } = read();
  const first = firstWord ?? letters(words[at[keys[0]][0]].shown);
  const joined = ['و', 'ف'].map((letter) => ids.get(letter + first)).filter((id): id is number => id !== undefined);
  return [keys[0], ...joined].flatMap((id) => at[id])
    .filter((pos) => pos + keys.length <= verses[verseAt[pos]].to && keys.every((k, i) => i === 0 || words[pos + i].key === k))
    .sort((a, b) => a - b);
}

export interface Found {
  places: Place[];
  /** The surahs it is in, once each, in the order of the mushaf: the right answers. */
  surahs: string[];
  /** Surahs where it only comes joined to a و or a ف before it. */
  joined: string[];
  /** Surahs where the letters are these and the vowels are not. */
  otherVowels: string[];
}
const foundOf = new Map<string, Found>();
function findAt(from: number, to: number): Found {
  const { words, verses, verseAt } = read();
  const mine = words.slice(from, to);
  const key = mine.map((w) => w.key).join(' ');
  let found = foundOf.get(key);
  if (!found) {
    const all = positions(mine.map((w) => w.key));
    const byVerse = [...new Set(all.map((pos) => verseAt[pos]))].map((i) => placeOf(verses[i]));
    const sound = mine.map((w) => w.vowels).join('|');
    const isJoined = (pos: number) => words[pos].key !== mine[0].key;
    const other = all.filter((pos) => words.slice(pos, pos + mine.length)
      .map((w, i) => (i === 0 && isJoined(pos) ? w.vowels.slice(1) : w.vowels)).join('|') !== sound);
    const surahAt = (pos: number) => placeOf(verses[verseAt[pos]]).surah;
    const plain = new Set(all.filter((pos) => !isJoined(pos)).map(surahAt));
    found = {
      places: byVerse,
      surahs: [...new Set(byVerse.map((p) => p.surah))],
      joined: [...new Set(all.map(surahAt))].filter((s) => !plain.has(s)),
      otherVowels: [...new Set(other.map(surahAt))],
    };
    foundOf.set(key, found);
  }
  return found;
}
export const findPhrase = (p: Phrase): Found => findAt(...span(p));

const phraseAt = (pos: number, length: number, level: Level = 'medium'): Phrase => {
  const v = read().verses[read().verseAt[pos]];
  const from = pos - v.from;
  return { id: `${v.surahId}:${v.verse}:${from}:${from + length}`, surahId: v.surahId, verse: v.verse, from, to: from + length, words: v.to - v.from, level };
};

export type Move = 'before' | 'after' | 'notFirst' | 'notLast';
/** One word more or less at one end. The same phrase when it cannot. */
export function moved(p: Phrase, move: Move): Phrase {
  const from = p.from + (move === 'before' ? -1 : move === 'notFirst' ? 1 : 0);
  const to = p.to + (move === 'after' ? 1 : move === 'notLast' ? -1 : 0);
  return from < 0 || to > p.words || to - from < 1 ? p : { ...p, from, to };
}

/** The places of a text written by hand, when its words are in the mushaf as they are. */
export function placesOfText(text: string): Place[] {
  const { ids } = read();
  const keys = text.replace(ORNAMENTS, '').split(/\s+/).map(letters).filter(Boolean).map((k) => ids.get(k));
  if (!keys.length || keys.includes(undefined)) return [];
  const { words } = read();
  const first = positions(keys as number[]).find((pos) => words[pos].key === keys[0]);
  return first === undefined ? [] : findAt(first, first + keys.length).places;
}

interface Suggestion { all: number[]; length: number }
let suggestions: Suggestion[] | null = null;
/**
 * Every phrase in 2 to 5 surahs that cannot be made longer without losing one of its places.
 * Each length is made from the repeated phrases of the length before it, so this takes no time.
 */
function allSuggestions(): Suggestion[] {
  if (suggestions) return suggestions;
  const { words, verses, verseAt } = read();
  const result: Suggestion[] = [];
  let group = new Int32Array(words.length); // the phrase starting at each word, -1 when it is nowhere else
  words.forEach((w, i) => { group[i] = w.key; });
  for (let length = 2; length <= LONGEST; length++) {
    const members = new Map<number, number[]>();
    for (let pos = 0; pos < words.length; pos++) {
      if (group[pos] < 0 || pos + length > verses[verseAt[pos]].to) continue;
      const key = group[pos] * 20000 + words[pos + length - 1].key;
      const list = members.get(key);
      if (list) list.push(pos); else members.set(key, [pos]);
    }
    const next = new Int32Array(words.length).fill(-1);
    let n = 0;
    for (const all of members.values()) {
      if (all.length < 2) continue;
      for (const pos of all) next[pos] = n;
      n++;
      const surahs = new Set(all.map((pos) => verses[verseAt[pos]].surahId)).size;
      if (surahs < 2 || surahs > MAX_SURAHS) continue;
      const same = (by: number) => {
        const near = all.map((pos) => (verseAt[pos + by] === verseAt[pos] ? words[pos + by]?.key : undefined));
        return near[0] !== undefined && near.every((k) => k === near[0]);
      };
      if (length < LONGEST && (same(-1) || same(length))) continue;
      const whole = all.some((pos) => { const v = verses[verseAt[pos]]; return pos === v.from && pos + length === v.to; });
      if (length >= (whole ? MIN_WORDS : SUGGESTED_WORDS)) result.push({ all, length });
    }
    group = next;
  }
  return (suggestions = result);
}

export interface Where { juz?: number | null; surahId?: number | null }
export interface Suggested { phrase: Phrase; whole: boolean }

/**
 * The suggestions of a juz or a surah. Whole verses first, then what starts and ends at a pause,
 * then what does at one end only; the longest first in each. What does at neither is left out:
 * its meaning is cut. Of two phrases one inside the other, the first is kept.
 */
export function suggest({ juz, surahId }: Where): Suggested[] {
  const { words, verses, verseAt } = read();
  const ranked = allSuggestions().flatMap(({ all, length }) => {
    const here = all.filter((pos) => {
      const v = verses[verseAt[pos]];
      return (!surahId || v.surahId === surahId) && (!juz || getJuzForVerse(v.surahId, v.verse) === juz);
    });
    if (!here.length) return [];
    const best = here.map((pos) => {
      const v = verses[verseAt[pos]];
      const starts = pos === v.from || words[pos - 1].pause;
      const ends = pos + length === v.to || words[pos + length - 1].pause;
      const whole = pos === v.from && pos + length === v.to;
      return { pos, length, rank: whole ? 0 : starts && ends ? 1 : starts || ends ? 2 : 3 };
    }).sort((a, b) => a.rank - b.rank || a.pos - b.pos)[0];
    if (best.rank === 3) return [];
    const { surahs, otherVowels } = findAt(best.pos, best.pos + length);
    return otherVowels.length || surahs.length > MAX_SURAHS ? [] : [best];
  }).sort((a, b) => a.rank - b.rank || b.length - a.length || a.pos - b.pos);

  const kept: string[] = [];
  return ranked.flatMap(({ pos, length, rank }) => {
    const key = ` ${words.slice(pos, pos + length).map((w) => w.key).join(' ')} `;
    if (kept.some((k) => k.includes(key) || key.includes(k))) return [];
    kept.push(key);
    return [{ phrase: phraseAt(pos, length), whole: rank === 0 }];
  });
}

/** Phrases by what an admin types, with or without marks. The same words once, whatever their place. */
export function searchPhrases(query: string, limit = 20): Phrase[] {
  const firstWord = letters(query.trim().split(/\s+/)[0]);
  const wanted = textKey(query);
  if (wanted.length < 4) return [];
  const { words, verses } = read();
  const seen = new Set<string>();
  const exact: Phrase[] = [];
  const near: Phrase[] = []; // the letters compared here miss a و before the first word
  for (const v of verses) {
    let i = v.loose.indexOf(wanted);
    for (; i >= 0; i = v.loose.indexOf(wanted, i + 1)) {
      const from = v.starts.filter((s) => s <= i).length - 1;
      if (v.starts[from] !== i) continue; // the middle of a word
      const to = v.starts.filter((s) => s < i + wanted.length).length;
      const key = words.slice(v.from + from, v.from + to).map((w) => w.key).join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      (letters(words[v.from + from].shown) === firstWord ? exact : near).push(phraseAt(v.from + from, to - from));
    }
  }
  return [...exact, ...near].slice(0, limit);
}

const isSurah = (c: any) => String(c?.type || '').toUpperCase() === 'SURAH';

export interface SavedTexts { surah: Set<string>; others: Set<string> }
export const savedTexts = (challenges: any[]): SavedTexts => ({
  surah: new Set(challenges.filter(isSurah).map((c) => textKey(String(c.keyword || '')))),
  others: new Set(challenges.filter((c) => !isSurah(c)).map((c) => String(c?.keyword || '').trim())),
});

export const isSaved = (p: Phrase, saved: SavedTexts): boolean => saved.surah.has(textKey(phraseText(p)));

/** The ones already saved go to the end; the rest keep their order. `changed`: how a card was edited, by its id. */
export function savedLast(list: Phrase[], saved: SavedTexts, changed: Record<string, Phrase> = {}): Phrase[] {
  const done = new Set(list.filter((p) => isSaved(changed[p.id] ?? p, saved)));
  return [...list.filter((p) => !done.has(p)), ...done];
}

/** Why it cannot be saved as it is; null when it can. */
export function phraseProblem(p: Phrase, saved: SavedTexts): string | null {
  if (isSaved(p, saved)) return 'محفوظ من قبل';
  if (saved.others.has(phraseText(p))) return 'هذا النص محفوظ في قسم آخر. أضف كلمة أو احذف كلمة';
  if (p.to - p.from < MIN_WORDS && p.to - p.from < p.words) return `العبارة قصيرة. أقلها ${MIN_WORDS} كلمات`;
  const { surahs } = findPhrase(p);
  if (surahs.length > MAX_SURAHS) return `وردت في ${surahs.length} سور، والحد ${MAX_SURAHS}. أضف كلمة`;
  return null;
}

/** What the server is sent: the text and the places. It makes the names and the juzs itself. */
export const toSaveSurah = (p: Phrase) => ({
  keyword: phraseText(p),
  level: p.level,
  whole: p.to - p.from === p.words,
  places: findPhrase(p).places.map(({ surahId, verse }) => ({ surah_id: surahId, verse_number: verse })),
});

/** The places to keep with a question written or changed by hand: none when its surahs are not those of its text. */
export function versesForSurahs(text: string, surahs: string[]): any[] {
  const places = placesOfText(text);
  const same = (names: string[]) => [...new Set(names.map((n) => normalizeSurahName(n)))].sort().join('|');
  return places.length && same(places.map((p) => p.surah)) === same(surahs)
    ? places.map((p) => ({ id: `${p.surahId}:${p.verse}`, surah: p.surah, surah_number: p.surahId, verse_number: p.verse, number: p.verse, juz: p.juz, text }))
    : [];
}
