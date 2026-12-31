import quranDataRaw from 'quran-json/dist/quran.json';
import { juzBoundaries } from './JuzRepository';
import { normalizeQuranSearchText, formsValidQuranPrefix } from './QuranRepository';
import { findMutashabihatCompletionDistractors } from './mutashabihatIndex';
import { matchesStrictOpeningWord, stripQuranStopSigns } from './completionGrammar';
import { continuesInMushaf } from './completionBank';
import { normalizeOptionText } from '../../api/_lib/optionMatch';
import { superNormalizeArabic } from '../utils/challengeHelpers';
import { shuffled as shuffleList } from '../lib/shuffle';
const quranData = quranDataRaw as any[];

export type DistractorSourceTier = 'mutashabihat' | 'quran_template' | 'smart_mutation';

export interface GeneratedDistractor {
  text: string;
  source: DistractorSourceTier;
  sourceLabel: string;
  detail?: string;
}

/**
 * How two "complete the verse" options are compared when generating them: without diacritics,
 * hamza forms, spaces (normalizeOptionText), Quranic stop marks and small signs, alif wasla, tatweel.
 * Two options with the same key look the same to the player.
 */
export const completionOptionKey = (text: string): string =>
  normalizeOptionText(String(text || '')
    .replace(/[\u06D6-\u06ED]/g, '')
    .replace(/\u0671/g, 'ا')
    .replace(/ـ/g, ''));

/** Strips diacritics and Quranic pause marks for clean style alignment. */
const stripArabicDiacritics = (text: string): string =>
  String(text || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');

const hasArabicDiacritics = (text: string): boolean =>
  /[\u064B-\u065F\u0670]/.test(String(text || ''));

const alignReplacementDiacritics = (replacement: string, referenceText: string): string =>
  hasArabicDiacritics(referenceText) ? replacement : stripArabicDiacritics(replacement);

const normalizeEndingToken = (word: string): string =>
  normalizeQuranSearchText(word, true).replace(/[^\u0621-\u064A]/g, '');

/**
 * Contextual Quranic replacement groups for Tier 3 smart mutations:
 * 1) Divine attributes & verse endings (الصفات والأسماء الحسنى)
 * 2) Punishment & reward descriptions (أوصاف العذاب والجزاء)
 * 3) Human groups & cognitive verbs (الفئات والضمائر)
 * 4) Near-synonym Quranic verbs (الأفعال المتقاربة)
 */
const CONTEXTUAL_PHRASE_GROUPS: string[][] = [
  // Divine attributes (nominative)
  ['عَلِيمٌ حَكِيمٌ', 'غَفُورٌ رَّحِيمٌ', 'عَزِيزٌ حَكِيمٌ', 'سَمِيعٌ بَصِيرٌ', 'سَمِيعٌ عَلِيمٌ', 'غَفُورٌ حَلِيمٌ', 'عَزِيزٌ رَّحِيمٌ', 'عَلِيٌّ كَبِيرٌ', 'قَوِيٌّ عَزِيزٌ', 'لَطِيفٌ خَبِيرٌ', 'تَوَّابٌ رَّحِيمٌ', 'عَلِيمٌ خَبِيرٌ', 'غَنِيٌّ حَمِيدٌ', 'حَكِيمٌ خَبِيرٌ'],
  // Divine attributes (accusative)
  ['عَلِيمًا حَكِيمًا', 'غَفُورًا رَّحِيمًا', 'عَزِيزًا حَكِيمًا', 'سَمِيعًا بَصِيرًا', 'سَمِيعًا عَلِيمًا', 'عَلِيًّا كَبِيرًا', 'غَفُورًا حَلِيمًا', 'تَوَّابًا رَّحِيمًا', 'عَلِيمًا خَبِيرًا', 'غَنِيًّا حَمِيدًا'],
  // Long divine clauses
  ['عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ', 'عَلَىٰ كُلِّ شَيْءٍ شَهِيدٌ', 'عَلَىٰ كُلِّ شَيْءٍ عَلِيمٌ', 'عَلَىٰ كُلِّ شَيْءٍ وَكِيلٌ', 'بِكُلِّ شَيْءٍ عَلِيمٌ', 'بِكُلِّ شَيْءٍ مُّحِيطٌ'],
  ['شَهِيدٌ عَلَىٰ مَا تَعْمَلُونَ', 'بَصِيرٌ بِمَا تَعْمَلُونَ', 'خَبِيرٌ بِمَا تَعْمَلُونَ', 'عَلِيمٌ بِمَا تَعْمَلُونَ', 'مُحِيطٌ بِمَا تَعْمَلُونَ'],
  ['بِمَا تَعْمَلُونَ بَصِيرٌ', 'بِمَا تَعْمَلُونَ خَبِيرٌ', 'بِمَا تَعْمَلُونَ عَلِيمٌ', 'بِمَا يَعْمَلُونَ مُحِيطٌ'],
  ['وَاللَّهُ شَهِيدٌ عَلَىٰ مَا تَعْمَلُونَ', 'وَاللَّهُ بَصِيرٌ بِمَا تَعْمَلُونَ', 'وَاللَّهُ خَبِيرٌ بِمَا تَعْمَلُونَ', 'وَاللَّهُ عَلِيمٌ بِمَا تَعْمَلُونَ', 'وَمَا اللَّهُ بِغَافِلٍ عَمَّا تَعْمَلُونَ', 'وَاللَّهُ غَفُورٌ رَّحِيمٌ'],
  // Punishment & reward phrases
  ['عَذَابٌ أَلِيمٌ', 'عَذَابٌ مُّهِينٌ', 'عَذَابٌ عَظِيمٌ', 'عَذَابٌ شَدِيدٌ', 'عَذَابٌ مُّقِيمٌ', 'عَذَابٌ غَلِيظٌ'],
  ['عَذَابًا أَلِيمًا', 'عَذَابًا مُّهِينًا', 'عَذَابًا عَظِيمًا', 'عَذَابًا شَدِيدًا', 'عَذَابًا مُّقِيمًا', 'عَذَابًا غَلِيظًا'],
  ['عَذَابُ الْحَرِيقِ', 'عَذَابُ السَّعِيرِ', 'عَذَابُ الْخُلْدِ', 'عَذَابُ الْخِزْيِ'],
  ['جَنَّاتٍ تَجْرِي مِن تَحْتِهَا الْأَنْهَارُ', 'مَغْفِرَةٌ وَأَجْرٌ عَظِيمٌ', 'مَغْفِرَةٌ وَرِزْقٌ كَرِيمٌ'],
  ['مَغْفِرَةٌ وَأَجْرٌ عَظِيمٌ', 'مَغْفِرَةٌ وَرِزْقٌ كَرِيمٌ', 'مَغْفِرَةٌ مِّنَ اللَّهِ وَرِضْوَانٌ'],
  ['أَجْرٌ عَظِيمٌ', 'أَجْرٌ كَرِيمٌ', 'أَجْرٌ كَبِيرٌ', 'فَوْزٌ عَظِيمٌ', 'فَوْزٌ مُّبِينٌ', 'رِزْقٌ كَرِيمٌ'],
  ['أَجْرًا عَظِيمًا', 'أَجْرًا كَرِيمًا', 'أَجْرًا كَبِيرًا', 'فَوْزًا عَظِيمًا', 'فَوْزًا مُّبِينًا', 'رِزْقًا كَرِيمًا'],
  ['بِإِذْنِ اللَّهِ', 'بِأَمْرِ اللَّهِ', 'فِي سَبِيلِ اللَّهِ', 'مِنْ عِندِ اللَّهِ'],
];

const CONTEXTUAL_WORD_GROUPS: string[][] = [
  // Single divine/moral attributes (nominative & accusative)
  ['عَلِيمٌ', 'حَكِيمٌ', 'غَفُورٌ', 'رَحِيمٌ', 'عَزِيزٌ', 'سَمِيعٌ', 'بَصِيرٌ', 'خَبِيرٌ', 'قَدِيرٌ', 'شَهِيدٌ', 'حَلِيمٌ', 'كَرِيمٌ'],
  ['عَلِيمًا', 'حَكِيمًا', 'غَفُورًا', 'رَحِيمًا', 'عَزِيزًا', 'سَمِيعًا', 'بَصِيرًا', 'خَبِيرًا', 'قَدِيرًا', 'شَهِيدًا'],
  ['أَلِيمٌ', 'مُهِينٌ', 'عَظِيمٌ', 'شَدِيدٌ', 'مُقِيمٌ', 'غَلِيظٌ'],
  ['أَلِيمًا', 'مُهِينًا', 'عَظِيمًا', 'شَدِيدًا', 'مُقِيمًا', 'غَلِيظًا'],
  // Groups & pronouns
  ['لِلْكَافِرِينَ', 'لِلْمُنَافِقِينَ', 'لِلظَّالِمِينَ', 'لِلْمُجْرِمِينَ', 'لِلْفَاسِقِينَ', 'لِلْمُكَذِّبِينَ', 'لِلْمُشْرِكِينَ'],
  ['الْكَافِرِينَ', 'الْمُنَافِقِينَ', 'الظَّالِمِينَ', 'الْمُجْرِمِينَ', 'الْفَاسِقِينَ', 'الْمُكَذِّبِينَ', 'الْمُشْرِكِينَ'],
  ['الْكَافِرُونَ', 'الْمُنَافِقُونَ', 'الظَّالِمُونَ', 'الْمُجْرِمُونَ', 'الْفَاسِقُونَ', 'الْمُكَذِّبُونَ', 'الْمُشْرِكُونَ'],
  ['الْمُؤْمِنُونَ', 'الْمُتَّقُونَ', 'الْمُحْسِنُونَ', 'الصَّادِقُونَ', 'الصَّابِرُونَ', 'الشَّاكِرُونَ', 'الْمُفْلِحُونَ'],
  ['الْمُؤْمِنِينَ', 'الْمُتَّقِينَ', 'الْمُحْسِنِينَ', 'الصَّادِقِينَ', 'الصَّابِرِينَ', 'الشَّاكِرِينَ', 'الْمُفْلِحِينَ'],
  ['لِلْمُؤْمِنِينَ', 'لِلْمُتَّقِينَ', 'لِلْمُحْسِنِينَ', 'لِلصَّادِقِينَ', 'لِلصَّابِرِينَ', 'لِلْمُفْلِحِينَ'],
  // Cognitive & concluding verbs
  ['يَعْلَمُونَ', 'يَفْقَهُونَ', 'يَشْعُرُونَ', 'يُؤْمِنُونَ', 'يَعْقِلُونَ', 'يَتَفَكَّرُونَ', 'يُوقِنُونَ'],
  ['تَعْلَمُونَ', 'تَفْقَهُونَ', 'تَشْعُرُونَ', 'تُؤْمِنُونَ', 'تَعْقِلُونَ', 'تَتَّقُونَ', 'تُفْلِحُونَ', 'تَشْكُرُونَ'],
  ['يَظْلِمُونَ', 'يَفْسُقُونَ', 'يَكْفُرُونَ', 'يَكْذِبُونَ', 'يَعْتَدُونَ'],
  ['يَرْجِعُونَ', 'يَعْقِلُونَ', 'يَهْتَدُونَ', 'يَتَذَكَّرُونَ', 'يَشْكُرُونَ'],
  // Near-synonym action verbs
  ['انْظُرْنَا', 'اسْمَعْنَا', 'أَمْهِلْنَا', 'أَنْظِرْنَا'],
  ['اسْمَعُوا', 'انْظُرُوا', 'أَطِيعُوا', 'اتَّقُوا'],
  ['تَعْمَلُونَ', 'تَكْسِبُونَ', 'تَصْنَعُونَ', 'تَقْتَرِفُونَ'],
  ['يَعْمَلُونَ', 'يَكْسِبُونَ', 'يَصْنَعُونَ', 'يَقْتَرِفُونَ'],
  ['نَجَّيْنَاكُمْ', 'أَنْجَيْنَاكُمْ', 'أَنْقَذْنَاكُمْ'],
  ['ادْخُلُوا', 'اسْكُنُوا', 'انْزِلُوا'],
  ['يُنْصَرُونَ', 'يُرْحَمُونَ', 'يُبْصَرُونَ', 'يُسْمَعُونَ', 'يُجَازَوْنَ'],
  ['يَنْصُرُكُمْ', 'يَرْحَمُكُمْ', 'يَهْدِيكُمْ', 'يَرْزُقُكُمْ'],
  ['قَالُوا', 'زَعَمُوا', 'أَقْسَمُوا'],
];

const isEquivalentOption = (a: string, b: string, rejectSubstring = false): boolean => {
  const sa = superNormalizeArabic(a);
  const sb = superNormalizeArabic(b);
  if (!sa || !sb) return true;
  if (sa === sb) return true;
  const ka = completionOptionKey(a);
  const kb = completionOptionKey(b);
  if (!ka || !kb || ka === kb) return true;
  if (rejectSubstring && ka.length >= 3 && kb.length >= 3 && (ka.includes(kb) || kb.includes(ka))) {
    return true;
  }
  return false;
};

/**
 * Generates contextual Tier-3 mutations by cloning `correctText` and swapping 1-2 pivotal words/phrases
 * or reordering coordinated verb/adjective pairs (تقديم وتأخير), matching diacritics style.
 */
function generateSmartMutationCandidates(correctText: string): Array<{ text: string; detail: string }> {
  const clean = String(correctText || '').trim();
  if (!clean) return [];

  const results: Array<{ text: string; detail: string }> = [];
  const seen = new Set<string>([superNormalizeArabic(clean)]);

  const pushCandidate = (cand: string, detail: string) => {
    const trimmed = cand.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    const norm = superNormalizeArabic(trimmed);
    if (!norm || seen.has(norm) || isEquivalentOption(trimmed, clean)) return;
    seen.add(norm);
    results.push({ text: trimmed, detail });
  };

  const words = clean.split(/\s+/).filter(Boolean);
  const normWords = words.map((w) => normalizeQuranSearchText(w, true));

  // 1. Multi-word phrase substitutions (preserving word[0] when target has 3+ words and starts with non-phrase head, or allowing full clause swap)
  for (const group of CONTEXTUAL_PHRASE_GROUPS) {
    const normGroup = group.map((p) => normalizeQuranSearchText(p, true));
    for (let gIdx = 0; gIdx < normGroup.length; gIdx++) {
      const phraseWords = normGroup[gIdx].split(/\s+/);
      if (phraseWords.length > normWords.length) continue;
      // Prefer mutating inside/after words[0] first (`start >= 1`) so opening word is always preserved
      const startOrder: number[] = [];
      for (let s = 1; s <= normWords.length - phraseWords.length; s++) startOrder.push(s);
      if (words.length <= phraseWords.length) startOrder.push(0);

      for (const start of startOrder) {
        const sliceMatch = phraseWords.every((pw, offset) => normWords[start + offset] === pw);
        if (!sliceMatch) continue;

        const tailStop = words[start + phraseWords.length - 1]?.match(/[\u06D6-\u06DCۚۖۗۘۙ]/)?.[0] || '';
        for (let altIdx = 0; altIdx < group.length; altIdx++) {
          if (altIdx === gIdx) continue;
          const replacement = alignReplacementDiacritics(group[altIdx], clean) + tailStop;
          const nextWords = [
            ...words.slice(0, start),
            replacement,
            ...words.slice(start + phraseWords.length),
          ];
          pushCandidate(nextWords.join(' '), 'تنويع في الفاصلة/السياق');
        }
      }
    }
  }

  // 2. Coordinated pair reordering (التقديم والتأخير): "... X وY ..." -> "... Y وX ..."
  // Preserve words[0] when `words.length >= 3` unless starting pair is clearly coordinated verbs.
  for (let i = 0; i < words.length - 1; i++) {
    const first = words[i];
    const second = words[i + 1];
    const normSecond = normalizeQuranSearchText(second, true);
    if (!normSecond.startsWith('و') || normSecond.length < 3) continue;

    // Strip leading waw (and optional fatha/diacritic right after waw) from second word
    const secondWithoutWaw = second.replace(/^و[\u064E\u064F\u0650\u0652]?/, '');
    const prefixWaw = hasArabicDiacritics(clean) ? 'وَ' : 'و';
    const firstClean = first.replace(/[\u06D6-\u06DCۚۖۗۘۙ]+$/g, '');
    const secondTrail = second.match(/[\u06D6-\u06DCۚۖۗۘۙ]+$/)?.[0] || '';
    const secondBare = secondWithoutWaw.replace(/[\u06D6-\u06DCۚۖۗۘۙ]+$/g, '');
    if (!secondBare || !firstClean) continue;

    const reordered = [
      ...words.slice(0, i),
      secondBare,
      `${prefixWaw}${firstClean}${secondTrail}`,
      ...words.slice(i + 2),
    ].join(' ');
    pushCandidate(reordered, 'تقديم وتأخير في التركيب');
  }

  // 3. Single pivotal word substitutions (strictly preferring i >= 1 when multi-word to preserve opening anchor)
  const minSwapIdx = words.length >= 2 ? 1 : 0;
  for (let i = words.length - 1; i >= minSwapIdx; i--) {
    const rawWord = words[i];
    const trailMark = rawWord.match(/[\u06D6-\u06DCۚۖۗۘۙ]+$/)?.[0] || '';
    const bareRaw = rawWord.slice(0, rawWord.length - trailMark.length);
    const normWord = normalizeQuranSearchText(bareRaw, true);

    for (const group of CONTEXTUAL_WORD_GROUPS) {
      for (let gIdx = 0; gIdx < group.length; gIdx++) {
        const normEntry = normalizeQuranSearchText(group[gIdx], true);
        let matchedPrefix = '';
        let isMatch = normWord === normEntry;

        if (!isMatch && (normWord === `و${normEntry}` || normWord === `ف${normEntry}`)) {
          isMatch = true;
          matchedPrefix = bareRaw.slice(0, 1) + (hasArabicDiacritics(clean) ? 'َ' : '');
        }
        if (!isMatch) continue;

        for (let altIdx = 0; altIdx < group.length; altIdx++) {
          if (altIdx === gIdx) continue;
          const altAligned = alignReplacementDiacritics(group[altIdx], clean);
          const swappedWord = `${matchedPrefix}${altAligned}${trailMark}`;
          const nextWords = [...words];
          nextWords[i] = swappedWord;
          pushCandidate(nextWords.join(' '), 'استبدال مفردة قرآنية مقاربة');
        }
      }
    }
  }

  // Fallback swap on single-word phrases or if nothing changed after i >= 1
  if (results.length === 0 && words.length >= 1) {
    const rawWord = words[0];
    const trailMark = rawWord.match(/[\u06D6-\u06DCۚۖۗۘۙ]+$/)?.[0] || '';
    const bareRaw = rawWord.slice(0, rawWord.length - trailMark.length);
    const normWord = normalizeQuranSearchText(bareRaw, true);
    for (const group of CONTEXTUAL_WORD_GROUPS) {
      for (let gIdx = 0; gIdx < group.length; gIdx++) {
        const normEntry = normalizeQuranSearchText(group[gIdx], true);
        if (normWord !== normEntry) continue;
        for (let altIdx = 0; altIdx < group.length; altIdx++) {
          if (altIdx === gIdx) continue;
          const nextWords = [...words];
          nextWords[0] = `${alignReplacementDiacritics(group[altIdx], clean)}${trailMark}`;
          pushCandidate(nextWords.join(' '), 'استبدال مفردة قرآنية مقاربة');
        }
      }
    }
  }

  return results;
}

/**
 * Tier 2: Searches `quranData` for real Quranic verse endings (خواتيم آيات حقيقية)
 * that strictly begin with the exact same opening word as `correctText`,
 * match its grammatical structure, word count (±2 words), and ending fāṣilah weight/rhyme.
 */
function findQuranTemplateDistractors(
  correctText: string,
  excludeNorms: Set<string>,
  keyword = '',
  limit = 18,
  lengthSlack = 2
): Array<{ text: string; detail: string; score: number }> {
  const clean = String(correctText || '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const cleanKw = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  const cKw = cleanKw ? normalizeQuranSearchText(cleanKw, true).replace(/\s+/g, '') : '';

  const targetCount = words.length;
  const minCount = Math.max(1, targetCount - lengthSlack);
  const maxCount = targetCount + lengthSlack;

  const normW1 = words.length >= 2 ? normalizeQuranSearchText(words[1], true) : '';
  const lastNorm = normalizeEndingToken(words[words.length - 1]);
  const suffix3 = lastNorm.length >= 3 ? lastNorm.slice(-3) : '';
  const suffix2 = lastNorm.slice(-2);
  const suffix1 = lastNorm.slice(-1);

  const byNorm = new Map<string, { text: string; detail: string; score: number }>();

  for (const surah of quranData) {
    for (const verse of surah.verses || []) {
      if (cKw) {
        const cVerse = normalizeQuranSearchText(verse.text, true).replace(/\s+/g, '');
        if (cVerse.startsWith(cKw) || cVerse.startsWith('و' + cKw) || cVerse.startsWith('ف' + cKw)) {
          continue;
        }
      }
      const vWords = String(verse.text || '').trim().split(/\s+/).filter(Boolean);
      if (vWords.length < minCount) continue;

      for (let i = 0; i <= vWords.length - minCount; i++) {
        // Strict Mandatory Opening Word + Grammatical Match
        if (!matchesStrictOpeningWord(vWords[i], clean, keyword)) continue;

        const vw1 = i + 1 < vWords.length ? normalizeQuranSearchText(vWords[i + 1], true) : '';
        const matchesTwoWords = normW1 !== '' && vw1 === normW1;
        const followsPauseBoundary = i > 0 && /[\u06D6-\u06DC]/.test(vWords[i - 1]);
        const hasInternalPauseAfterFirst = /[\u06D6-\u06DC]/.test(vWords[i]);

        // Strongly prioritize real verse endings (خواتيم آيات حقيقية); only cut mid-verse on explicit pause signs
        const remainingCount = vWords.length - i;
        let endIdx = -1;
        let isVerseEnd = false;

        if (remainingCount >= minCount && remainingCount <= maxCount) {
          endIdx = vWords.length;
          isVerseEnd = true;
        } else if (remainingCount > maxCount && (matchesTwoWords || followsPauseBoundary || hasInternalPauseAfterFirst)) {
          for (let k = i + minCount - 1; k < Math.min(vWords.length, i + maxCount); k++) {
            if (/[\u06D6-\u06DC]/.test(vWords[k])) {
              endIdx = k + 1;
              break;
            }
          }
        }

        if (endIdx === -1) continue;
        if (i === 0 && vWords.length <= 3 && targetCount > 2) continue;

        const snippet = stripQuranStopSigns(vWords.slice(i, endIdx).join(' '));
        const normSnippet = superNormalizeArabic(snippet);
        if (!normSnippet || excludeNorms.has(normSnippet) || isEquivalentOption(snippet, clean, true)) continue;

        const sWords = snippet.split(/\s+/);
        const sLastNorm = normalizeEndingToken(sWords[sWords.length - 1]);
        const targetW1Conjunction = normW1.startsWith('و') || normW1.startsWith('ف');
        const candW1Conjunction =
          i + 1 < vWords.length &&
          (/^[\u0648\u0641]\u064E?/.test(vWords[i + 1]) && !['ورا', 'وراء', 'وجوه', 'ولي'].includes(vw1)) &&
          (vw1.startsWith('و') || vw1.startsWith('ف'));

        let score = 0;
        if (matchesTwoWords) score += 90;
        else if (targetW1Conjunction && candW1Conjunction) score += 50;
        else if (targetW1Conjunction && !candW1Conjunction) score -= 25;
        else score += 30;

        if (isVerseEnd) score += 65;
        if (followsPauseBoundary) score += 20;

        // Rhyme / qāfiyah & morphological weight similarity on fāṣilah
        if (lastNorm && sLastNorm === lastNorm) score += 95;
        else if (suffix3 && sLastNorm.endsWith(suffix3)) score += 70;
        else if (suffix2 && sLastNorm.endsWith(suffix2)) score += 50;
        else if (suffix1 && sLastNorm.endsWith(suffix1)) score += 25;

        if (Math.abs(sLastNorm.length - lastNorm.length) <= 1) score += 15;

        const wordDiff = Math.abs(sWords.length - targetCount);
        score += wordDiff === 0 ? 40 : wordDiff === 1 ? 25 : 10;

        const existing = byNorm.get(normSnippet);
        if (!existing || score > existing.score) {
          byNorm.set(normSnippet, {
            text: snippet,
            detail: `قالب قرآني: سورة ${surah.name} (${verse.id})`,
            score,
          });
        }
      }
    }
  }

  return Array.from(byNorm.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Fallback real Quranic verse endings matched by fāṣilah and word count when Tiers 1-3 still lack 3 items.
 */
function findQuranEndingFallbacks(
  correctText: string,
  excludeNorms: Set<string>,
  needed: number
): Array<{ text: string; detail: string }> {
  const clean = String(correctText || '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0 || needed <= 0) return [];

  const targetCount = words.length;
  const lastNorm = normalizeEndingToken(words[words.length - 1]);
  const suffix2 = lastNorm.slice(-2);
  const suffix1 = lastNorm.slice(-1);

  const scored: Array<{ text: string; detail: string; score: number }> = [];
  const seen = new Set<string>(excludeNorms);

  for (const surah of quranData) {
    for (const verse of surah.verses || []) {
      const vWords = String(verse.text || '').trim().split(/\s+/).filter(Boolean);
      if (vWords.length < targetCount || (vWords.length <= 3 && targetCount >= 2)) continue;

      const snippet = vWords.slice(-targetCount).join(' ').trim();
      const norm = superNormalizeArabic(snippet);
      if (!norm || seen.has(norm) || isEquivalentOption(snippet, clean, true)) continue;

      const vLast = normalizeEndingToken(vWords[vWords.length - 1]);
      let score = 0;
      if (suffix2 && vLast.endsWith(suffix2)) score += 60;
      else if (suffix1 && vLast.endsWith(suffix1)) score += 30;
      if (Math.abs(vLast.length - lastNorm.length) <= 1) score += 15;
      if (Math.abs(snippet.length - clean.length) <= Math.max(4, clean.length * 0.35)) score += 15;

      seen.add(norm);
      scored.push({
        text: snippet,
        detail: `نهاية قرآنية: سورة ${surah.name} (${verse.id})`,
        score,
      });
    }
  }

  const top = scored.sort((a, b) => b.score - a.score).slice(0, Math.max(20, needed * 6));
  return shuffleList(top)
    .slice(0, needed)
    .map(({ text, detail }) => ({ text, detail }));
}

/**
 * 3-Tier Smart Distractor Generator for COMPLETION challenges:
 *   Tier 1: Mutashabihat Encyclopedia / DB STANDARD / Default / Al-Abbad / Prefix siblings
 *   Tier 2: QuranRepository structural template matching (same starting words + fāṣilah + length ±2)
 *   Tier 3: Contextual Quranic word-swap & coordinated phrase reordering (+ Quranic ending fallback)
 */
export function generateTieredCompletionDistractors(params: {
  correctText: string;
  keyword?: string;
  selectedAyahMeta?: { surah?: string; surahId?: number; verseNumber?: number } | null;
  dbChallenges?: Array<{ id?: number; type?: string; keyword?: string; verses?: any[] }>;
  excludeTexts?: string[];
  count?: number;
}): GeneratedDistractor[] {
  const {
    correctText,
    keyword = '',
    selectedAyahMeta = null,
    dbChallenges = [],
    excludeTexts = [],
    count = 3,
  } = params;

  const cleanCorrect = String(correctText || '').trim();
  if (!cleanCorrect) return [];

  const normCorrect = superNormalizeArabic(cleanCorrect);
  const answerKey = completionOptionKey(cleanCorrect);
  const excludeNormSet = new Set(excludeTexts.map((t) => superNormalizeArabic(t)).filter(Boolean));

  const chosen: GeneratedDistractor[] = [];
  const chosenNorms = new Set<string>([normCorrect]);
  const chosenKeys = new Set<string>([answerKey]);

  /** The start goes on with these words in another verse, so the player who chooses them is right too. */
  const isAlsoRight = (text: string): boolean =>
    Boolean(keyword) && (formsValidQuranPrefix(keyword, text) || continuesInMushaf(keyword, text));

  const tryAdd = (item: GeneratedDistractor, skipExcluded: boolean): boolean => {
    if (chosen.length >= count) return false;
    const norm = superNormalizeArabic(item.text);
    const key = completionOptionKey(item.text);
    if (!norm || !key || chosenNorms.has(norm) || chosenKeys.has(key)) return false;
    if (isEquivalentOption(item.text, cleanCorrect)) return false;
    if (chosen.some((c) => isEquivalentOption(item.text, c.text, true))) return false;
    // Mandatory Grammatical & Anchor Match on Tier 1 and Tier 2
    if ((item.source === 'mutashabihat' || item.source === 'quran_template') && !matchesStrictOpeningWord(item.text, cleanCorrect, keyword)) {
      return false;
    }
    // Anti-Ambiguity Rule: reject any distractor that with `keyword` forms a valid Quran ayah prefix
    if (isAlsoRight(item.text)) return false;
    if (skipExcluded && excludeNormSet.has(norm)) return false;

    chosenNorms.add(norm);
    chosenKeys.add(key);
    chosen.push(item);
    return true;
  };

  // Tier 1: Mutashabihat groups (different-start siblings or unambiguous template swaps)
  const tier1Raw = findMutashabihatCompletionDistractors({
    keyword,
    correctText: cleanCorrect,
    selectedAyahMeta,
    dbChallenges,
  });
  const tier1Pool: GeneratedDistractor[] = tier1Raw.map((c) => ({
    text: c.text,
    source: 'mutashabihat',
    sourceLabel: 'من موسوعة المتشابهات',
    detail: c.detail,
  }));

  // Tier 2: Quran template matches (different-start ayahs matching starting words & fāṣilah)
  const tier2Exclude = new Set<string>([normCorrect]);
  const tier2Raw = findQuranTemplateDistractors(cleanCorrect, tier2Exclude, keyword, 24);
  const tier2Pool: GeneratedDistractor[] = tier2Raw.map((c) => ({
    text: c.text,
    source: 'quran_template',
    sourceLabel: 'قالب قرآني مطابق',
    detail: c.detail,
  }));

  // Tier 3: Contextual word-swap & coordinated verb reordering mutations
  const tier3Raw = generateSmartMutationCandidates(cleanCorrect);
  const tier3Pool: GeneratedDistractor[] = tier3Raw.map((c) => ({
    text: c.text,
    source: 'smart_mutation',
    sourceLabel: 'تنويع موضعي ذكي',
    detail: c.detail,
  }));

  // First pass: prefer candidates NOT in `excludeTexts` so clicking regenerate varies options.
  // Keep Tier 1 shuffled among themselves, Tier 2 top-bucket shuffled, Tier 3 shuffled.
  for (const cand of shuffleList(tier1Pool)) tryAdd(cand, true);
  if (chosen.length < count) {
    for (const cand of shuffleList(tier2Pool.slice(0, 3))) tryAdd(cand, true);
    for (const cand of shuffleList(tier2Pool.slice(3, 10))) tryAdd(cand, true);
    for (const cand of tier2Pool.slice(10)) tryAdd(cand, true);
  }
  if (chosen.length < count) {
    for (const cand of shuffleList(tier3Pool)) tryAdd(cand, true);
  }

  // Second pass: if fewer than `count` because all candidates were in `excludeTexts`, allow them
  if (chosen.length < count) {
    for (const cand of shuffleList(tier1Pool)) tryAdd(cand, false);
    for (const cand of shuffleList(tier2Pool)) tryAdd(cand, false);
    for (const cand of shuffleList(tier3Pool)) tryAdd(cand, false);
  }

  // Final safety passes while STILL honoring opening-word compatibility when >= 2 words
  if (chosen.length < count) {
    const widerTier2 = findQuranTemplateDistractors(cleanCorrect, chosenNorms, keyword, 12, 4);
    for (const c of widerTier2) {
      tryAdd(
        {
          text: c.text,
          source: 'quran_template',
          sourceLabel: 'قالب قرآني مطابق',
          detail: c.detail,
        },
        false
      );
    }
  }

  // Last-resort contextual ending swaps / Quranic fāṣilah fallback
  if (chosen.length < count) {
    const fallbacks = findQuranEndingFallbacks(cleanCorrect, chosenNorms, count - chosen.length);
    for (const fb of fallbacks) {
      const candidateItem: GeneratedDistractor = {
        text: fb.text,
        source: 'quran_template',
        sourceLabel: 'قالب قرآني مطابق',
        detail: fb.detail,
      };
      // Only push raw fallback via tryAdd if strict opening-word passes (for multi-word answers), or force only for 1-word answers
      if (!tryAdd(candidateItem, false) && cleanCorrect.split(/\s+/).length === 1) {
        const norm = superNormalizeArabic(fb.text);
        const key = completionOptionKey(fb.text);
        if (norm && key && !chosenNorms.has(norm) && !chosenKeys.has(key) && !isAlsoRight(fb.text)) {
          chosenNorms.add(norm);
          chosenKeys.add(key);
          chosen.push(candidateItem);
        }
      }
    }
  }

  return chosen.slice(0, count);
}

const getJuzForVerse = (surahId: number, verseNum: number): number => {
  for (const b of juzBoundaries) {
    if (
      (surahId > b.startSurah || (surahId === b.startSurah && verseNum >= b.startVerse)) &&
      (surahId < b.endSurah || (surahId === b.endSurah && verseNum <= b.endVerse))
    ) {
      return b.juz;
    }
  }
  return 1;
};

interface GeneratedChallenge {
  prompt: string;
  options: string[];
  correctIndex: number;
  verseSource: string;
  surah?: string;
  juz?: number;
  /** Stable key for the room "last seen" history. */
  sourceKey?: string;
}

/**
 * يولد تحديات "تكملة الآية" آلياً مع إمكانية التحديد بالأجزاء أو بسور معينة.
 */
export function generateCompletionChallenges(
  count: number = 20,
  filter?: { juzs?: number[]; surahs?: string[] }
): GeneratedChallenge[] {
  const commonStarts = [
    "يا أيها الذين آمنوا",
    "إن الذين آمنوا",
    "فاتقوا الله",
    "والذين كفروا",
    "إن الله لا يستحي",
    "إن الله يحب",
    "يا أيها الناس"
  ];

  const allVerses: any[] = [];
  quranData.forEach(surah => {
    // If specific surahs are specified
    if (filter?.surahs && filter.surahs.length > 0) {
      const match = filter.surahs.some(s => {
        const cleanS = s.replace(/^سورة\s+/, '').trim();
        return surah.name === cleanS || surah.name.replace(/[أإآ]/g, 'ا') === cleanS.replace(/[أإآ]/g, 'ا');
      });
      if (!match) return;
    }

    surah.verses.forEach((v: any) => {
      const juzNum = getJuzForVerse(surah.id, v.id);
      if (filter?.juzs && filter.juzs.length > 0 && filter.juzs.length < 30) {
        if (!filter.juzs.includes(juzNum)) return;
      }
      allVerses.push({ ...v, surahName: surah.name, surahId: surah.id, juzNum });
    });
  });

  const challenges: GeneratedChallenge[] = [];
  let selectedVerses = allVerses.filter(v => 
    commonStarts.some(start => v.text.startsWith(start)) && v.text.split(' ').length > 8
  );

  // If specific surahs or juzs are chosen and we have fewer matches, allow verses of length >= 6
  if ((filter?.surahs?.length || (filter?.juzs && filter.juzs.length < 30)) && selectedVerses.length < count) {
    const additional = allVerses.filter(v => 
      !selectedVerses.some(sv => sv.id === v.id && sv.surahId === v.surahId) && 
      v.text.split(' ').length >= 6
    );
    selectedVerses = [...selectedVerses, ...additional];
  }

  selectedVerses = shuffleList(selectedVerses).slice(0, count);

  selectedVerses.forEach(v => {
    const words = v.text.split(' ');
    // Split at roughly 70% of the verse
    const splitPoint = Math.floor(words.length * 0.7);
    const prompt = words.slice(0, splitPoint).join(' ') + ' ...';
    const correctText = words.slice(splitPoint).join(' ');

    // Generate Distractors: never the answer again, never containing the answer,
    // never twice the same option (compared without diacritics / Quranic marks).
    const distractors: string[] = [];
    const seen = [completionOptionKey(correctText)];
    const answerKey = seen[0];
    const addDistractor = (d: string) => {
      const key = completionOptionKey(d);
      if (distractors.length >= 3 || !key || seen.includes(key) || key.includes(answerKey) || d.includes(correctText)) return;
      if (formsValidQuranPrefix(prompt, d)) return;
      seen.push(key);
      distractors.push(d);
    };

    // 1. Contextual word-swap / reorder mutation of the verse ending itself (real Arabic structure)
    const mutations = shuffleList(generateSmartMutationCandidates(correctText));
    for (const m of mutations) {
      if (distractors.length >= 2) break;
      addDistractor(m.text);
    }

    // 2. Similar start verse ending
    const identicalStart = allVerses.find(other => 
      other.id !== v.id && 
      other.text.startsWith(words.slice(0, 3).join(' ')) &&
      other.text.split(' ').length > splitPoint + 2
    );
    if (identicalStart) {
      const otherWords = identicalStart.text.split(' ');
      addDistractor(otherWords.slice(splitPoint).join(' '));
    }

    // 3. Missing last word / fake ending
    addDistractor(words.slice(splitPoint, words.length - 1).join(' '));
    const holyEndings = ["غفور رحيم", "عليم حكيم", "على كل شيء قدير", "بما تعملون بصير"];
    const randomEnding = holyEndings[Math.floor(Math.random() * holyEndings.length)];
    addDistractor([...correctText.split(' ').slice(0, -1), randomEnding.split(' ')[0]].join(' '));

    // 4. Endings of other verses matching word count (never the answer, see addDistractor)
    const targetLen = words.length - splitPoint;
    for (let tries = 0; distractors.length < 3 && tries < 60; tries++) {
      const other = allVerses[Math.floor(Math.random() * allVerses.length)];
      const otherWords = String(other?.text || '').split(' ').filter(Boolean);
      if (otherWords.length >= targetLen) {
        addDistractor(otherWords.slice(-targetLen).join(' '));
      } else {
        addDistractor(otherWords.slice(Math.floor(otherWords.length * 0.7)).join(' '));
      }
    }

    const options = [correctText, ...distractors];

    // Shuffle options and find new correct index
    const shuffled = options
      .map(value => ({ value, sort: Math.random() }))
      .sort((a, b) => a.sort - b.sort)
      .map(({ value }) => value);
    
    const correctIndex = shuffled.indexOf(correctText);

    challenges.push({
      prompt,
      options: shuffled,
      correctIndex,
      verseSource: `سورة ${v.surahName} - الجزء ${v.juzNum || 1} (آية ${v.id})`,
      surah: v.surahName,
      juz: v.juzNum || 1,
      sourceKey: `ayah:${v.surahId}:${v.id}`
    });
  });

  return challenges;
}

export interface GeneratedSurahChallenge {
  id: number;
  type: 'SURAH';
  keyword: string;
  verseText: string;
  text: string;
  correctText: string;
  surah: string;
  category: string;
  level: string;
  /** Stable key for the room "last seen" history. */
  sourceKey?: string;
  inRangeAnswers: Array<{ surah: string; juzText: string; verseText: string }>;
  outOfRangeAnswers: Array<{ surah: string; juzText: string; verseText: string }>;
  verses: Array<{
    id: string;
    number: number;
    surah_number: number;
    verse_number: number;
    text: string;
    surah: string;
    juz: number;
  }>;
}

/**
 * يولد تحديات "تحديد اسم السورة" ديناميكياً من آيات القرآن الكريم
 */
export function generateSurahChallenges(
  count: number = 20,
  filter?: { juzs?: number[]; surahs?: string[] }
): GeneratedSurahChallenge[] {
  const allVerses: any[] = [];
  quranData.forEach(surah => {
    if (filter?.surahs && filter.surahs.length > 0) {
      const match = filter.surahs.some(s => {
        const cleanS = s.replace(/^سورة\s+/, '').trim();
        return surah.name === cleanS || surah.name.replace(/[أإآ]/g, 'ا') === cleanS.replace(/[أإآ]/g, 'ا');
      });
      if (!match) return;
    }

    surah.verses.forEach((v: any) => {
      const juzNum = getJuzForVerse(surah.id, v.id);
      if (filter?.juzs && filter.juzs.length > 0 && filter.juzs.length < 30) {
        if (!filter.juzs.includes(juzNum)) return;
      }
      if (v.text && v.text.split(' ').length >= 4) {
        allVerses.push({ ...v, surahName: surah.name, surahId: surah.id, juzNum });
      }
    });
  });

  const shuffled = shuffleList(allVerses).slice(0, count);

  return shuffled.map((v, idx) => ({
    id: 85000 + idx,
    type: 'SURAH',
    keyword: v.text,
    verseText: v.text,
    text: v.text,
    correctText: JSON.stringify([v.surahName]),
    surah: v.surahName,
    category: `سورة ${v.surahName}`,
    level: 'medium',
    sourceKey: `ayah:${v.surahId}:${v.id}`,
    inRangeAnswers: [{ surah: v.surahName, juzText: `الجزء ${v.juzNum}`, verseText: v.text }],
    outOfRangeAnswers: [],
    verses: [{
      id: `gen-surah-${v.surahId}-${v.id}-${idx}`,
      number: v.id,
      surah_number: v.surahId,
      verse_number: v.id,
      text: v.text,
      surah: v.surahName,
      juz: v.juzNum
    }]
  }));
}

