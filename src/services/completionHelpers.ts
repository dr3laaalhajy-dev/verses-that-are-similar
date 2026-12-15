import { quranData } from './QuranRepository';
import { ALL_QURAN_SURAHS, JUZ_NAMES_AR, getJuzsForSurah } from './JuzRepository';
import { completionOptionKey } from './challengeGenerator';
import { correctOptionIndexes, optionText } from '../../api/_lib/optionMatch';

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

/** Strips Quranic marks/diacritics and normalizes ending letters for fāṣilah (rhyme) comparison. */
function normalizeEndingToken(word: string): string {
  return String(word || '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0671/g, 'ا')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ـ/g, '')
    .replace(/[^\u0621-\u064A]/g, '');
}

/**
 * Generates `count` real Quranic verse-ending distractors that match the word count
 * and Quranic fāṣilah (rhyme/ending) of `correctText` without duplicating or overlapping it.
 */
export function generateSmartCompletionDistractors(
  correctText: string,
  excludeTexts: string[] = [],
  count = 3
): string[] {
  const cleanCorrect = String(correctText || '').trim();
  const correctWords = cleanCorrect.split(/\s+/).filter(Boolean);
  if (correctWords.length === 0) return [];

  const targetWordCount = correctWords.length;
  const answerKey = completionOptionKey(cleanCorrect);
  const answerLastNorm = normalizeEndingToken(correctWords[correctWords.length - 1]);
  const answerSuffix2 = answerLastNorm.slice(-2);
  const answerSuffix1 = answerLastNorm.slice(-1);

  const excludeKeys = new Set(
    excludeTexts
      .map((t) => completionOptionKey(t))
      .filter(Boolean)
  );

  interface Candidate {
    text: string;
    key: string;
    score: number;
    excluded: boolean;
  }

  const bestByKey = new Map<string, Candidate>();
  const wordCountsToTry =
    targetWordCount >= 3
      ? [targetWordCount, targetWordCount - 1, targetWordCount + 1]
      : targetWordCount === 2
        ? [2, 3, 1]
        : [1, 2];

  for (const surah of quranData) {
    for (const verse of surah.verses || []) {
      const vWords = String(verse.text || '').trim().split(/\s+/).filter(Boolean);
      if (vWords.length === 0) continue;

      const vLastNorm = normalizeEndingToken(vWords[vWords.length - 1]);
      if (!vLastNorm) continue;

      // Score Quranic ending (fāṣilah) match once per verse
      let fasilahScore = 0;
      if (answerSuffix2 && vLastNorm.endsWith(answerSuffix2)) {
        fasilahScore += 60;
      } else if (answerSuffix1 && vLastNorm.endsWith(answerSuffix1)) {
        fasilahScore += 30;
      }
      if (Math.abs(vLastNorm.length - answerLastNorm.length) <= 1) {
        fasilahScore += 15;
      }
      // Slightly prefer distinct ending words that share the same fāṣilah rhyme
      if (vLastNorm !== answerLastNorm) {
        fasilahScore += 5;
      }

      for (const wc of wordCountsToTry) {
        // Never use the entire short verse if it's less than 2 words when target is longer
        if (vWords.length < wc) continue;
        // For multi-word endings, avoid taking an entire very short verse if possible
        if (wc >= 2 && vWords.length === wc && vWords.length < 4) continue;

        const snippet = vWords.slice(-wc).join(' ').trim();
        const key = completionOptionKey(snippet);
        if (!key || key === answerKey) continue;
        if (answerKey.length >= 3 && key.length >= 3 && (key.includes(answerKey) || answerKey.includes(key))) {
          continue;
        }

        const wordDiff = Math.abs(wc - targetWordCount);
        const charDiffRatio =
          Math.abs(snippet.length - cleanCorrect.length) / Math.max(1, cleanCorrect.length);
        const wordScore = wordDiff === 0 ? 40 : wordDiff === 1 ? 20 : 5;
        const lengthScore = charDiffRatio <= 0.35 ? 15 : charDiffRatio <= 0.65 ? 6 : 0;
        const totalScore = fasilahScore + wordScore + lengthScore;

        const existing = bestByKey.get(key);
        if (!existing || totalScore > existing.score) {
          bestByKey.set(key, {
            text: snippet,
            key,
            score: totalScore,
            excluded: excludeKeys.has(key),
          });
        }
      }
    }
  }

  const allCandidates = Array.from(bestByKey.values());
  const pickFromPool = (pool: Candidate[], needed: number, chosen: string[], seenKeys: Set<string>) => {
    // Group by score tiers (10-point buckets) and shuffle within each tier so repeated clicks vary
    const sorted = [...pool].sort((a, b) => b.score - a.score);
    let idx = 0;
    while (chosen.length < needed && idx < sorted.length) {
      const tierCeiling = sorted[idx].score;
      const tierFloor = tierCeiling - 12;
      const tier: Candidate[] = [];
      while (idx < sorted.length && sorted[idx].score >= tierFloor) {
        tier.push(sorted[idx]);
        idx++;
      }
      // Fisher-Yates shuffle on tier
      for (let i = tier.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tier[i], tier[j]] = [tier[j], tier[i]];
      }
      for (const cand of tier) {
        if (chosen.length >= needed) break;
        const overlapsChosen = chosen.some((c) => {
          const ck = completionOptionKey(c);
          return ck === cand.key || (ck.length >= 3 && cand.key.length >= 3 && (ck.includes(cand.key) || cand.key.includes(ck)));
        });
        if (!seenKeys.has(cand.key) && !overlapsChosen) {
          seenKeys.add(cand.key);
          chosen.push(cand.text);
        }
      }
    }
  };

  const chosen: string[] = [];
  const seenKeys = new Set<string>([answerKey]);

  // First pass: prefer candidates not in excludeTexts
  const freshPool = allCandidates.filter((c) => !c.excluded);
  pickFromPool(freshPool, count, chosen, seenKeys);

  // Second pass: if freshPool had fewer than `count`, allow excluded ones as fallback
  if (chosen.length < count) {
    pickFromPool(allCandidates, count, chosen, seenKeys);
  }

  return chosen.slice(0, count);
}
