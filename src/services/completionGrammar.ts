import { normalizeQuranSearchText } from './QuranRepository';
import { superNormalizeArabic } from '../utils/challengeHelpers';

export type ArabicStarterKind =
  | 'lafz_aljalalah'
  | 'conjunction'
  | 'preposition'
  | 'relative'
  | 'particle'
  | 'demonstrative'
  | 'general';

export interface OpeningWordAnalysis {
  raw: string;
  cleaned: string;
  superNorm: string;
  quranNorm: string;
  kind: ArabicStarterKind;
  finalVowel: 'a' | 'i' | 'u' | 'sukun' | '';
  initialHamza: 'above' | 'below' | '';
}

const PAUSE_MARKS_RE = /[\u06D6-\u06ED]/g;
const STOP_SIGNS_ONLY_RE = /[\u06D6-\u06DC\u06DE-\u06E0\u06E2-\u06E4\u06E7-\u06ED]/g;
const TATWEEL_RE = /\u0640/g;

const PREPOSITION_WORDS = new Set([
  'فى', 'من', 'عن', 'على', 'الى', 'حتى', 'مع', 'بين', 'عند', 'لدى',
  'بعد', 'قبل', 'دون', 'غير', 'خلف', 'فوق', 'تحت', 'نحو', 'منذ',
]);

const RELATIVE_WORDS = new Set([
  'الذين', 'الذى', 'التى', 'اللتى', 'اللاتى', 'اللاى', 'من', 'ما', 'ايها', 'ايتها',
]);

const PARTICLE_WORDS = new Set([
  'ان', 'انما', 'كان', 'لكن', 'لعل', 'ليت', 'لا', 'لن', 'لم', 'لما',
  'الا', 'قد', 'لقد', 'اذا', 'اذ', 'لو', 'لولا', 'كي', 'لكى', 'بل', 'ام', 'او', 'هل',
]);

const DEMONSTRATIVE_WORDS = new Set([
  'اولئك', 'اولىك', 'اولائك', 'اولك', 'ذلك', 'ذلكم', 'تلك', 'هذا', 'هذه', 'هؤلاء', 'هؤلا',
]);

const CLAUSE_STARTER_WORDS = new Set([
  'والله', 'وهو', 'وهم', 'وما', 'ولا', 'ومن', 'واولئك', 'وان', 'وانتم', 'والذين',
  'ان', 'انما', 'اولئك', 'فان', 'فانما', 'فاولئك', 'فهم', 'فهو', 'فما', 'فلا', 'فمن',
  'ذلك', 'لعلهم', 'لعلكم', 'كذلك', 'ثم', 'فسوف', 'وبشر', 'الا', 'قد', 'لقد',
]);

// Words that tightly govern the immediately following word (mudaf, vocative, preposition, negative)
const TIGHT_CONSTRUCT_PREV_WORDS = new Set([
  ...PREPOSITION_WORDS,
  'يا', 'يايها', 'يايتها', 'ايها', 'ايتها',
  'يااهل', 'اهل', 'اصحاب', 'اصحب', 'بنو', 'بنى', 'ال', 'ذى', 'ذو', 'ذات', 'اولى', 'اولو',
  'سبيل', 'ايات', 'بايات', 'باىات', 'رب', 'عباد', 'دين', 'يوم', 'اشد', 'كل', 'بعض',
  'عذاب', 'جنات', 'جنت', 'شىء', 'شى', 'قوم', 'نفس', 'خشيه', 'عند', 'مثل',
  'ان', 'لا', 'ولا', 'لم', 'لن', 'ما', 'الذين', 'الذى', 'التى', 'عما', 'بما', 'فيما', 'مما',
]);

const NON_BOUNDARY_NEXT_WORDS = new Set([
  'تعلمون', 'يعلمون', 'تعملون', 'يعملون', 'تشعرون', 'يفقهون', 'يعقلون', 'يتفكرون',
  'العزيز', 'الحكيم', 'العليم', 'الرحيم', 'الغفور', 'العظيم', 'الكريم', 'المبين', 'الشديد',
]);

export function cleanArabicWord(word: string): string {
  return String(word || '')
    .replace(PAUSE_MARKS_RE, '')
    .replace(TATWEEL_RE, '')
    .replace(/\u0671/g, 'ا')
    .trim();
}

export function stripQuranStopSigns(text: string): string {
  return String(text || '')
    .replace(STOP_SIGNS_ONLY_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractFinalCaseVowel(word: string): 'a' | 'i' | 'u' | 'sukun' | '' {
  const cleaned = cleanArabicWord(word);
  if (!cleaned) return '';
  let lastBaseIdx = -1;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (/[\u0621-\u064A]/.test(ch)) {
      lastBaseIdx = i;
    }
  }
  if (lastBaseIdx === -1) return '';
  const tail = cleaned.slice(lastBaseIdx + 1);
  if (/[\u064E\u064B]/.test(tail)) return 'a';
  if (/[\u0650\u064D]/.test(tail)) return 'i';
  if (/[\u064F\u064C]/.test(tail)) return 'u';
  if (/[\u0652\u06E1]/.test(tail)) return 'sukun';
  return '';
}

export function classifyArabicStarter(firstWord: string): ArabicStarterKind {
  const superNorm = superNormalizeArabic(cleanArabicWord(firstWord));
  if (!superNorm) return 'general';
  if (superNorm === 'الله' || superNorm === 'لله' || superNorm === 'بالله') return 'lafz_aljalalah';
  if (DEMONSTRATIVE_WORDS.has(superNorm)) return 'demonstrative';
  if (RELATIVE_WORDS.has(superNorm)) return 'relative';
  if (PREPOSITION_WORDS.has(superNorm)) return 'preposition';
  if (PARTICLE_WORDS.has(superNorm)) return 'particle';
  if (
    (superNorm.startsWith('و') || superNorm.startsWith('ف') || superNorm === 'ثم') &&
    superNorm.length >= 2
  ) {
    return 'conjunction';
  }
  return 'general';
}

export function analyzeOpeningWord(text: string): OpeningWordAnalysis | null {
  const raw = String(text || '').trim().split(/\s+/).filter(Boolean)[0];
  if (!raw) return null;
  const cleaned = cleanArabicWord(raw);
  const superNorm = superNormalizeArabic(cleaned);
  const quranNorm = normalizeQuranSearchText(cleaned, true).replace(/\s+/g, '');

  const noMarksHead = cleaned.replace(/^[\u064B-\u065F\u0670]+/, '');
  let initialHamza: 'above' | 'below' | '' = '';
  if (noMarksHead.startsWith('إ')) initialHamza = 'below';
  else if (noMarksHead.startsWith('أ') || noMarksHead.startsWith('آ')) initialHamza = 'above';

  return {
    raw,
    cleaned,
    superNorm,
    quranNorm,
    kind: classifyArabicStarter(raw),
    finalVowel: extractFinalCaseVowel(raw),
    initialHamza,
  };
}

function getLastKeywordWord(keyword: string): string {
  const cleanKw = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  if (!cleanKw) return '';
  const words = cleanKw.split(/\s+/).filter(Boolean);
  return words[words.length - 1] || '';
}

function expectsGenitiveAfterKeyword(keyword: string): boolean {
  const lastRaw = getLastKeywordWord(keyword);
  if (!lastRaw) return false;
  const cleaned = cleanArabicWord(lastRaw);
  const superLast = superNormalizeArabic(cleaned);
  const qNormLast = normalizeQuranSearchText(cleaned, true);
  if (PREPOSITION_WORDS.has(superLast) || TIGHT_CONSTRUCT_PREV_WORDS.has(superLast) || TIGHT_CONSTRUCT_PREV_WORDS.has(qNormLast)) {
    return true;
  }
  // Ends with single kasra (not tanween) — typical preposition/mudaf before genitive noun
  const tailMatch = cleaned.match(/[\u064B-\u065F]+$/);
  if (tailMatch && tailMatch[0].includes('\u0650') && !tailMatch[0].includes('\u064D')) {
    return true;
  }
  return false;
}

/**
 * Mandatory Grammatical & Anchor Match:
 * Rejects any candidate whose first word does NOT strictly match `correctText`'s opening word
 * (after superNormalizeArabic / Quran search normalization, without stripping leading و/ف,
 * preserving initial hamza direction and vocalized case inflection).
 */
export function matchesStrictOpeningWord(
  candidateText: string,
  correctText: string,
  keyword = ''
): boolean {
  const cand = analyzeOpeningWord(candidateText);
  const target = analyzeOpeningWord(correctText);
  if (!cand || !target || !cand.superNorm || !target.superNorm) return false;

  // 1. Strict lexical opening word equality (exact first token — no optional و/ف stripping!)
  const sameWord =
    cand.superNorm === target.superNorm ||
    (cand.quranNorm !== '' && cand.quranNorm === target.quranNorm);
  if (!sameWord) return false;

  // 2. Preserve initial hamza direction when both specify it (إِنَّ != أَنَّ / أَنْ)
  if (cand.initialHamza && target.initialHamza && cand.initialHamza !== target.initialHamza) {
    return false;
  }

  // 3. Preserve grammatical ending case vowel when vocalized on both (اللَّهِ != اللَّهُ != اللَّهَ)
  if (
    cand.finalVowel &&
    target.finalVowel &&
    cand.finalVowel !== 'sukun' &&
    target.finalVowel !== 'sukun' &&
    cand.finalVowel !== target.finalVowel
  ) {
    return false;
  }

  // 4. Even if admin typed unvocalized `الله`, if keyword ends in preposition/construct (`بآيات`),
  // disallow nominative `اللَّهُ` (`u`) or accusative `اللَّهَ` (`a`)
  if (!target.finalVowel && target.superNorm === 'الله' && expectsGenitiveAfterKeyword(keyword)) {
    if (cand.finalVowel === 'u' || cand.finalVowel === 'a') {
      return false;
    }
  }

  return true;
}

function scoreSplitBoundary(words: string[], cutIdx: number): number {
  const n = words.length;
  if (cutIdx <= 0 || cutIdx >= n) return -999;

  const prevRaw = words[cutIdx - 1];
  const nextRaw = words[cutIdx];
  const prevClean = cleanArabicWord(prevRaw);
  const nextClean = cleanArabicWord(nextRaw);
  const prevSuper = superNormalizeArabic(prevClean);
  const nextSuper = superNormalizeArabic(nextClean);
  const prevQNorm = normalizeQuranSearchText(prevClean, true);

  let score = 0;

  // Prefer keeping 2..8 words in completion & prompt around ~60%-78% split ratio
  const remaining = n - cutIdx;
  if (remaining === 1 && n >= 4) score -= 50;
  if (cutIdx === 1 && n >= 4) score -= 45;
  const ideal = n * 0.68;
  score -= Math.abs(cutIdx - ideal) * 5;
  if (remaining >= 2 && remaining <= 7) score += 20;

  // Bonus: Quranic pause sign at end of prevWord (ۖ ۗ ۘ ۙ ۚ)
  if (/[\u06D6-\u06DC]/.test(prevRaw)) {
    score += 120;
  }

  // Bonus: strong clause starter on nextWord
  if (CLAUSE_STARTER_WORDS.has(nextSuper)) {
    score += 85;
  } else if (
    (nextSuper.startsWith('و') || nextSuper.startsWith('ف')) &&
    nextSuper.length >= 3 &&
    !TIGHT_CONSTRUCT_PREV_WORDS.has(prevSuper)
  ) {
    score += 45;
  }

  // Bonus: after completed Lafz al-Jalalah or common clause enders
  if (prevSuper === 'الله' || prevSuper === 'امنىوا' || prevSuper === 'امنوا' || prevSuper === 'الكتاب') {
    if (!NON_BOUNDARY_NEXT_WORDS.has(nextSuper) && !nextSuper.startsWith('الع') && !nextSuper.startsWith('الرح')) {
      score += 45;
    }
  }

  // Strong penalty: do not sever preposition / mudaf / negative / vocative / relative before its object
  if (TIGHT_CONSTRUCT_PREV_WORDS.has(prevSuper) || TIGHT_CONSTRUCT_PREV_WORDS.has(prevQNorm)) {
    score -= 150;
  }

  // Strong penalty: genitive construct noun ending in single kasra right before definite "ال..."
  const prevVowel = extractFinalCaseVowel(prevRaw);
  if (prevVowel === 'i' && !/[\u06D6-\u06DC]/.test(prevRaw) && (nextSuper.startsWith('ال') || nextSuper === 'الله')) {
    score -= 130;
  }

  // Strong penalty: severing verb/attribute right before bound ending modifier (`بِمَا | تَعْمَلُونَ`, `عَلِيمٌ | حَكِيمٌ`)
  if (NON_BOUNDARY_NEXT_WORDS.has(nextSuper)) {
    score -= 120;
  }

  return score;
}

/**
 * Suggests the best grammatical/clause boundary index for splitting an ayah in the Admin Splitter
 * (e.g. splitting after "بِآيَاتِ اللَّهِ" before "وَاللَّهُ شَهِيدٌ...", never between "بِآيَاتِ" and "اللَّهِ").
 */
export function suggestSmartAyahSplitIndex(ayahText: string): number {
  const words = String(ayahText || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return 0;
  if (words.length === 2) return 1;

  let bestIdx = Math.max(1, Math.min(words.length - 1, Math.floor(words.length * 0.7)));
  let bestScore = -Infinity;

  for (let i = 1; i < words.length; i++) {
    const s = scoreSplitBoundary(words, i);
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Returns up to 3 recommended grammatical cut indices (after word `idx - 1`) for quick admin selection.
 */
export function getRecommendedAyahSplitIndices(ayahText: string): number[] {
  const words = String(ayahText || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 3) return words.length === 2 ? [1] : [];

  const scored: Array<{ idx: number; score: number }> = [];
  for (let i = 1; i < words.length; i++) {
    const s = scoreSplitBoundary(words, i);
    if (s > 0) scored.push({ idx: i, score: s });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored
    .slice(0, 3)
    .map((x) => x.idx)
    .sort((a, b) => a - b);
}
