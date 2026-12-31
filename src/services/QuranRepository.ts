import quranDataRaw from 'quran-json/dist/quran.json';
export const quranData = quranDataRaw as any[];
import { normalizeArabicText } from '../utils/arabic';
import { getPageNumber } from './PageRepository';
import { getJuzForVerse } from './JuzRepository';
import { normalizeOptionText } from '../../api/_lib/optionMatch';

const stripQuranMarksForKey = (text: string): string =>
  normalizeOptionText(
    String(text || '')
      .replace(/[\u06D6-\u06ED]/g, '')
      .replace(/\u0671/g, 'ا')
      .replace(/ـ/g, '')
  );

export interface VersePrefixEntry {
  surah: string;
  surahId: number;
  verseNumber: number;
  text: string;
  compactExpanded: string;
  compactStripped: string;
  compactSuperKey: string;
}

let cachedPrefixBuckets: Map<string, VersePrefixEntry[]> | null = null;
let cachedAllEntries: VersePrefixEntry[] | null = null;

function buildVersePrefixIndex() {
  if (cachedPrefixBuckets && cachedAllEntries) return;
  cachedPrefixBuckets = new Map();
  cachedAllEntries = [];

  for (const surah of quranData) {
    for (const verse of surah.verses || []) {
      const normExpanded = normalizeQuranSearchText(verse.text, true);
      const normStripped = normalizeQuranSearchText(verse.text, false);
      const compactExpanded = normExpanded.replace(/\s+/g, '');
      const compactStripped = normStripped.replace(/\s+/g, '');
      const compactSuperKey = stripQuranMarksForKey(verse.text);

      const entry: VersePrefixEntry = {
        surah: surah.name,
        surahId: surah.id,
        verseNumber: verse.id,
        text: verse.text,
        compactExpanded,
        compactStripped,
        compactSuperKey,
      };
      cachedAllEntries.push(entry);

      const firstWord = (normExpanded.split(/\s+/)[0] || '').replace(/^[وف]/, '');
      const key = firstWord || '_';
      const bucket = cachedPrefixBuckets.get(key);
      if (bucket) bucket.push(entry);
      else cachedPrefixBuckets.set(key, [entry]);
    }
  }
}

function getCandidateEntriesForPrefix(prefix: string): VersePrefixEntry[] {
  buildVersePrefixIndex();
  const norm = normalizeQuranSearchText(prefix, true);
  const firstWord = (norm.split(/\s+/)[0] || '').replace(/^[وف]/, '');
  if (!firstWord) return [];
  return cachedPrefixBuckets?.get(firstWord) || [];
}

interface CompiledPrefixQuery {
  cExp: string;
  cStr: string;
  cKey: string;
}

function compilePrefixQuery(rawPhrase: string): CompiledPrefixQuery | null {
  const clean = String(rawPhrase || '').replace(/\s*\.\.\.\s*$/, '').trim();
  if (!clean) return null;
  return {
    cExp: normalizeQuranSearchText(clean, true).replace(/\s+/g, ''),
    cStr: normalizeQuranSearchText(clean, false).replace(/\s+/g, ''),
    cKey: stripQuranMarksForKey(clean),
  };
}

function entryStartsWithCompiled(entry: VersePrefixEntry, q: CompiledPrefixQuery): boolean {
  const matchOne = (target: string, s: string) =>
    s.length > 0 && (target.startsWith(s) || target.startsWith('و' + s) || target.startsWith('ف' + s));

  return (
    matchOne(entry.compactExpanded, q.cExp) ||
    matchOne(entry.compactStripped, q.cStr) ||
    matchOne(entry.compactSuperKey, q.cKey)
  );
}

/**
 * Finds all ayahs in the Quran whose beginning matches `prefix` (used for admin ambiguity warnings).
 */
export const findAyahsMatchingPrefix = (
  prefix: string
): Array<{ surah: string; surahId: number; verseNumber: number; text: string }> => {
  const clean = String(prefix || '').replace(/\s*\.\.\.\s*$/, '').trim();
  if (!clean || clean.split(/\s+/).filter(Boolean).length < 2) return [];
  const compiled = compilePrefixQuery(clean);
  if (!compiled) return [];

  const candidates = getCandidateEntriesForPrefix(clean);
  return candidates
    .filter((entry) => entryStartsWithCompiled(entry, compiled))
    .map(({ surah, surahId, verseNumber, text }) => ({ surah, surahId, verseNumber, text }));
};

/**
 * Anti-Ambiguity Rule: returns true if `keyword + " " + candidateCompletion` forms
 * a valid starting prefix of ANY ayah in the Quran (under superNormalizeArabic & Uthmani normalization).
 */
export const formsValidQuranPrefix = (keyword: string, candidateCompletion: string): boolean => {
  const cleanKw = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  const cleanCand = String(candidateCompletion || '').trim();
  if (!cleanKw || !cleanCand) return false;

  const compiled = compilePrefixQuery(`${cleanKw} ${cleanCand}`);
  if (!compiled) return false;
  const candidates = getCandidateEntriesForPrefix(cleanKw);
  return candidates.some((entry) => entryStartsWithCompiled(entry, compiled));
};

export interface Ayah {
  id: string;
  verseNumber: number;
  text: string;
  surah: string;
  surahId: number;
  page: number;
}

/**
 * يبحث عن جميع الآيات التي تبدأ بالكلمة المفتاحية المحددة.
 * @param keyword الكلمة المفتاحية للبحث (مثال: "يا أيها الذين آمنوا")
 * @returns قائمة بالآيات المطابقة
 */
export const searchAyahsByStart = (keyword: string): Ayah[] => {
  if (!keyword || keyword.trim() === '') return [];

  const normalizedKeyword = normalizeArabicText(keyword).replace(/\s/g, '');
  const results: Ayah[] = [];

  // quranData هو مصفوفة من السور
  for (const surah of quranData) {
    for (const verse of surah.verses) {
      const normalizedVerse = normalizeArabicText(verse.text).replace(/\s/g, '');
      
      // المباراة إذا كانت تبدأ بالكلمة، أو تبدأ بـ "و" + الكلمة، أو "ف" + الكلمة
      const isMatch = 
        normalizedVerse.startsWith(normalizedKeyword) || 
        normalizedVerse.startsWith('و' + normalizedKeyword) ||
        normalizedVerse.startsWith('ف' + normalizedKeyword);

      if (isMatch) {
        results.push({
          id: `${surah.id}-${verse.id}`,
          verseNumber: verse.id,
          text: verse.text,
          surah: surah.name,
          surahId: surah.id,
          page: getPageNumber(surah.id, verse.id),
        });
      }
    }
  }

  return results;
};

export interface GroupedAyah {
  text: string;
  occurrences: { surah: string; surahId: number; verseNumber: number; juz: number; id: string }[];
}

/**
 * Normalizes Quranic text for admin quick search (strips diacritics, stop marks, and unifies
 * Arabic letter forms without speech-recognition word substitutions).
 * When `expandDaggerAlif` is true, converts Uthmani small alif (`\u0670`) to `'ا'` (e.g. العٰلمين -> العالمين,
 * الصلوٰة -> الصلاة); when false, strips it (e.g. الرحمٰن -> الرحمن, ذٰلك -> ذلك).
 */
export const normalizeQuranSearchText = (text: string, expandDaggerAlif = false): string => {
  if (!text) return '';
  let t = text
    .replace(/[\u064B-\u065F\u06D6-\u06ED\u0617-\u061A]/g, '');

  if (expandDaggerAlif) {
    // Uthmani waw + dagger alif (الصلوٰة / الزكوٰة / الحيوٰة) -> ا
    t = t.replace(/و\u0670/g, 'ا').replace(/\u0670/g, 'ا');
  } else {
    t = t.replace(/\u0670/g, '');
  }

  return t
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ءئؤ]/g, '')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ـ/g, '')
    .replace(/(^|\s)يا(ايها|ايتها|بني|اهل|ادم|نوح|ابراهيم|موسي|عيسي|قوم|عباد)(?=\s|$)/g, '$1يا $2')
    .replace(/اا+/g, 'ا')
    .replace(/[.\u06D4،؛؟!,:;"'()<>{}\[\]\\/|_+=*-]/g, '')
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u2060-\u206F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Searches anywhere in Quran verses (prioritizing start-of-verse matches before middle/end matches)
 * and groups identical verses together. Handles both modern spelling and Uthmani dagger alif.
 * With `surahId`, only the verses of that surah.
 */
export const searchGroupedAyahs = (query: string, limit = 40, surahId?: number | null): GroupedAyah[] => {
  const normQuery = normalizeQuranSearchText(query, false);
  const normQueryExpanded = normalizeQuranSearchText(query, true);
  if (!normQuery && !normQueryExpanded) return [];
  const compactQuery = normQuery.replace(/\s+/g, '');
  const compactQueryExpanded = normQueryExpanded.replace(/\s+/g, '');
  if (!compactQuery && !compactQueryExpanded) return [];

  const startGroups: Record<string, GroupedAyah> = {};
  const containsGroups: Record<string, GroupedAyah> = {};

  for (const surah of surahId ? [quranData[surahId - 1]] : quranData) {
    for (const verse of surah.verses) {
      const normVerseStripped = normalizeQuranSearchText(verse.text, false);
      const normVerseExpanded = normalizeQuranSearchText(verse.text, true);
      const compactStripped = normVerseStripped.replace(/\s+/g, '');
      const compactExpanded = normVerseExpanded.replace(/\s+/g, '');

      const matchesStart = (cVerse: string, cQuery: string) =>
        cQuery.length > 0 &&
        (cVerse.startsWith(cQuery) || cVerse.startsWith('و' + cQuery) || cVerse.startsWith('ف' + cQuery));

      const isStart =
        matchesStart(compactStripped, compactQuery) ||
        matchesStart(compactExpanded, compactQueryExpanded) ||
        matchesStart(compactExpanded, compactQuery);

      const isContains =
        !isStart &&
        (normVerseStripped.includes(normQuery) ||
          compactStripped.includes(compactQuery) ||
          normVerseExpanded.includes(normQueryExpanded) ||
          compactExpanded.includes(compactQueryExpanded) ||
          normVerseExpanded.includes(normQuery) ||
          compactExpanded.includes(compactQuery));

      if (!isStart && !isContains) continue;

      const bucket = isStart ? startGroups : containsGroups;
      if (!bucket[compactStripped]) {
        bucket[compactStripped] = {
          text: verse.text,
          occurrences: [],
        };
      }
      bucket[compactStripped].occurrences.push({
        surah: surah.name,
        surahId: surah.id,
        verseNumber: verse.id,
        juz: getJuzForVerse(surah.id, verse.id),
        id: `${surah.id}-${verse.id}`,
      });
    }
  }

  return [...Object.values(startGroups), ...Object.values(containsGroups)].slice(0, limit);
};

/**
 * يبحث عن الآيات ويقوم بتجميع المتطابقة تماماً.
 */
export const searchGroupedAyahsByStart = (keyword: string): GroupedAyah[] => {
  const matches = searchAyahsByStart(keyword);
  const groups: Record<string, GroupedAyah> = {};

  for (const match of matches) {
    const normalizedText = normalizeArabicText(match.text).replace(/\s/g, '');
    if (!groups[normalizedText]) {
      groups[normalizedText] = {
        text: match.text,
        occurrences: []
      };
    }
    groups[normalizedText].occurrences.push({
      surah: match.surah,
      surahId: match.surahId,
      verseNumber: match.verseNumber,
      juz: getJuzForVerse(match.surahId, match.verseNumber),
      id: match.id
    });
  }

  return Object.values(groups);
};
