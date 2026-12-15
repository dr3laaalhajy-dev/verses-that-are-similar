import { ALL_QURAN_SURAHS, JUZ_NAMES_AR, getJuzsForSurah } from './JuzRepository';
import {
  generateTieredCompletionDistractors,
  type DistractorSourceTier,
  type GeneratedDistractor,
} from './challengeGenerator';
import {
  suggestSmartAyahSplitIndex,
  getRecommendedAyahSplitIndices,
  matchesStrictOpeningWord,
} from './completionGrammar';
import { correctOptionIndexes, optionText } from '../../api/_lib/optionMatch';

export {
  generateTieredCompletionDistractors,
  suggestSmartAyahSplitIndex,
  getRecommendedAyahSplitIndices,
  matchesStrictOpeningWord,
  type DistractorSourceTier,
  type GeneratedDistractor,
};

export interface NormalizedCompletionOptions {
  options: string[];
  correctIndex: number | null;
  correctText: string;
}

/**
 * Normalizes stored COMPLETION options (either strings or `{ text, isCorrect }` objects)
 * into a 4-item `string[]` along with the resolved `correctIndex` and `correctText`.
 */
export function normalizeCompletionOptions(
  rawOptions: unknown,
  storedCorrectText?: string | null
): NormalizedCompletionOptions {
  const list = Array.isArray(rawOptions) ? rawOptions : [];
  const paddedSource = [0, 1, 2, 3].map((i) => list[i]);
  const options = paddedSource.map((item) => optionText(item));

  const validSource = list.filter((o) => o !== null && o !== undefined);
  const matchedIndexes = correctOptionIndexes(validSource, storedCorrectText);

  let correctIndex: number | null = null;
  if (matchedIndexes.length > 0 && matchedIndexes[0] < 4) {
    correctIndex = matchedIndexes[0];
  } else if (storedCorrectText && storedCorrectText.trim()) {
    const trimmed = storedCorrectText.trim();
    const idx = options.findIndex((o) => o.trim() === trimmed);
    if (idx !== -1) correctIndex = idx;
  }

  const resolvedCorrectText =
    correctIndex !== null && options[correctIndex]
      ? options[correctIndex]
      : String(storedCorrectText || '');

  return {
    options,
    correctIndex,
    correctText: resolvedCorrectText,
  };
}

/**
 * Extracts `surah` (without "سورة " prefix) and `juz` (1..30) from `category` text,
 * falling back to explicit `surah`/`juz` fields or `verses[0]`.
 */
export function parseCompletionSurahAndJuz(
  category?: string | null,
  fallbackSurah?: string | null,
  fallbackJuz?: number | null,
  verses?: Array<{ surah?: string; juz?: number }> | null
): { surah: string | null; juz: number | null; category: string } {
  const rawCat = String(category || '').trim();
  let foundSurah: string | null = null;

  if (rawCat) {
    let bestLen = 0;
    for (const s of ALL_QURAN_SURAHS) {
      if (rawCat.includes(`سورة ${s.name}`) || rawCat.includes(s.name)) {
        if (s.name.length > bestLen) {
          foundSurah = s.name;
          bestLen = s.name.length;
        }
      }
    }
  }

  if (!foundSurah && fallbackSurah && String(fallbackSurah).trim()) {
    foundSurah = String(fallbackSurah).trim().replace(/^سورة\s+/, '');
  }
  if (!foundSurah && Array.isArray(verses) && verses[0]?.surah) {
    foundSurah = String(verses[0].surah).trim().replace(/^سورة\s+/, '');
  }

  let foundJuz: number | null = null;
  if (rawCat) {
    const matchNum = rawCat.match(/جزء\s*(\d+)/i) || rawCat.match(/الجزء\s*(\d+)/i);
    if (matchNum && matchNum[1]) {
      const n = parseInt(matchNum[1], 10);
      if (n >= 1 && n <= 30) foundJuz = n;
    }
    if (foundJuz === null) {
      for (const [jNumStr, jName] of Object.entries(JUZ_NAMES_AR)) {
        if (rawCat.includes(jName)) {
          foundJuz = parseInt(jNumStr, 10);
          break;
        }
      }
    }
  }

  if (foundJuz === null && fallbackJuz !== undefined && fallbackJuz !== null) {
    const n = Number(fallbackJuz);
    if (Number.isFinite(n) && n >= 1 && n <= 30) foundJuz = n;
  }
  if (foundJuz === null && Array.isArray(verses) && verses[0]?.juz) {
    const n = Number(verses[0].juz);
    if (Number.isFinite(n) && n >= 1 && n <= 30) foundJuz = n;
  }

  let formattedCategory = rawCat;
  if (!formattedCategory && foundSurah) {
    const inferredJuz =
      foundJuz ??
      (() => {
        const meta = ALL_QURAN_SURAHS.find((s) => s.name === foundSurah);
        return meta ? getJuzsForSurah(meta.id)[0] ?? null : null;
      })();
    formattedCategory = inferredJuz
      ? `سورة ${foundSurah} - الجزء ${JUZ_NAMES_AR[inferredJuz] || inferredJuz}`
      : `سورة ${foundSurah}`;
  } else if (!formattedCategory && foundJuz) {
    formattedCategory = `الجزء ${JUZ_NAMES_AR[foundJuz] || foundJuz}`;
  }

  return {
    surah: foundSurah,
    juz: foundJuz,
    category: formattedCategory,
  };
}

/**
 * Splits an ayah into `keyword` (beginning + " ...") and `correctText` (ending) at `splitIndex`.
 */
export function splitAyahAtWordIndex(
  ayahText: string,
  splitIndex: number
): { words: string[]; splitIndex: number; keyword: string; correctText: string } {
  const words = String(ayahText || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    return {
      words,
      splitIndex: 0,
      keyword: words.join(' '),
      correctText: '',
    };
  }
  const clamped = Math.max(1, Math.min(words.length - 1, Math.floor(splitIndex)));
  return {
    words,
    splitIndex: clamped,
    keyword: `${words.slice(0, clamped).join(' ')} ...`,
    correctText: words.slice(clamped).join(' '),
  };
}

/**
 * Generates `count` distractors via the 3-tier smart distractor generator
 * (Mutashabihat Encyclopedia -> Quran template match -> Contextual mutation).
 */
export function generateSmartCompletionDistractors(
  correctText: string,
  excludeTexts: string[] = [],
  count = 3
): string[] {
  return generateTieredCompletionDistractors({
    correctText,
    excludeTexts,
    count,
  }).map((d) => d.text);
}
