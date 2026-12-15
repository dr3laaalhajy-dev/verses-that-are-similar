import { quranData, normalizeQuranSearchText, formsValidQuranPrefix } from './QuranRepository';
import { alabbadBook } from '../data/alabbadBook';
import { defaultChallenges } from '../data/defaultChallenges';
import { superNormalizeArabic } from '../utils/challengeHelpers';
import { matchesStrictOpeningWord, stripQuranStopSigns } from './completionGrammar';

export interface MutashabihatVerseRef {
  surah: string;
  surahId: number;
  verseNumber: number;
  text: string;
}

export interface MutashabihatGroup {
  id: string;
  source: 'db' | 'default' | 'alabbad' | 'prefix';
  verses: MutashabihatVerseRef[];
}

export interface Tier1DistractorCandidate {
  text: string;
  detail: string;
}

const verseLookup = new Map<string, MutashabihatVerseRef>();
const surahIdByNormName = new Map<string, { id: number; name: string }>();

for (const s of quranData) {
  const normName = normalizeQuranSearchText(s.name, true).replace(/\s+/g, '');
  surahIdByNormName.set(normName, { id: s.id, name: s.name });
  for (const v of s.verses || []) {
    verseLookup.set(`${s.id}:${v.id}`, {
      surah: s.name,
      surahId: s.id,
      verseNumber: v.id,
      text: v.text,
    });
  }
}

const arabicDigitsToInt = (raw: string): number => {
  const western = raw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
  const n = parseInt(western.trim(), 10);
  return Number.isFinite(n) ? n : 0;
};

let cachedAlabbadGroups: MutashabihatGroup[] | null = null;

function tokenOverlapRatio(a: string, b: string): number {
  const tokA = normalizeQuranSearchText(a, true).split(/\s+/).filter((w) => w.length >= 2);
  const tokB = new Set(normalizeQuranSearchText(b, true).split(/\s+/).filter((w) => w.length >= 2));
  if (tokA.length === 0 || tokB.size === 0) return 0;
  let shared = 0;
  for (const t of tokA) {
    if (tokB.has(t)) shared++;
  }
  return shared / Math.min(tokA.length, tokB.size);
}

/**
 * Parses `src/data/alabbadBook.ts` (sections 1..5) once and clusters adjacent referenced ayahs
 * that share lexical phrasing into authentic mutashabihat groups mapped to `quranData`.
 */
export function getAlabbadMutashabihatGroups(): MutashabihatGroup[] {
  if (cachedAlabbadGroups) return cachedAlabbadGroups;

  const groups: MutashabihatGroup[] = [];
  const refRegex = /\[([^\]:]+?)\s*:\s*([٠-٩\d]+)\]/g;
  const surahHeaderRegex = /^سورة\s+(.+)$/;

  for (const chapter of alabbadBook) {
    if (!chapter.id.startsWith('section')) continue;
    const lines = chapter.content.split(/\r?\n/);
    let currentCluster: MutashabihatVerseRef[] = [];

    const flushCluster = () => {
      if (currentCluster.length >= 2) {
        const unique = new Map<string, MutashabihatVerseRef>();
        for (const v of currentCluster) {
          unique.set(`${v.surahId}:${v.verseNumber}`, v);
        }
        const verses = Array.from(unique.values());
        if (verses.length >= 2) {
          groups.push({
            id: `alabbad-${chapter.id}-${groups.length + 1}`,
            source: 'alabbad',
            verses,
          });
        }
      }
      currentCluster = [];
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('في ') || line.startsWith('القسم ') || surahHeaderRegex.test(line)) {
        flushCluster();
        continue;
      }

      const lineRefs: MutashabihatVerseRef[] = [];
      let match: RegExpExecArray | null;
      refRegex.lastIndex = 0;
      while ((match = refRegex.exec(line)) !== null) {
        const rawSurah = normalizeQuranSearchText(match[1].replace(/^سورة\s+/, ''), true).replace(/\s+/g, '');
        const verseNum = arabicDigitsToInt(match[2]);
        const surahMeta = surahIdByNormName.get(rawSurah);
        if (surahMeta && verseNum > 0) {
          const found = verseLookup.get(`${surahMeta.id}:${verseNum}`);
          if (found) lineRefs.push(found);
        }
      }

      if (lineRefs.length === 0) continue;

      for (const ref of lineRefs) {
        if (currentCluster.length === 0) {
          currentCluster.push(ref);
        } else {
          const prev = currentCluster[currentCluster.length - 1];
          if (tokenOverlapRatio(prev.text, ref.text) >= 0.35) {
            currentCluster.push(ref);
          } else {
            flushCluster();
            currentCluster.push(ref);
          }
        }
      }
    }
    flushCluster();
  }

  cachedAlabbadGroups = groups;
  return cachedAlabbadGroups;
}

/**
 * Resolves the selected ayah in `quranData` from metadata or `keyword + correctText`.
 */
export function resolveTargetAyah(
  keyword: string,
  correctText: string,
  selectedAyahMeta?: { surah?: string; surahId?: number; verseNumber?: number } | null
): MutashabihatVerseRef | null {
  if (selectedAyahMeta?.surahId && selectedAyahMeta?.verseNumber) {
    const exact = verseLookup.get(`${selectedAyahMeta.surahId}:${selectedAyahMeta.verseNumber}`);
    if (exact) return exact;
  }

  const cleanKeyword = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  const combined = `${cleanKeyword} ${String(correctText || '').trim()}`.trim();
  const normCombined = superNormalizeArabic(combined);
  if (normCombined.length < 6) return null;

  for (const v of verseLookup.values()) {
    const normV = superNormalizeArabic(v.text);
    if (normV === normCombined || (normCombined.length >= 12 && normV.includes(normCombined))) {
      return v;
    }
  }
  return null;
}

/**
 * Finds a cut point inside a sibling verse whose opening word strictly matches `correctText`'s
 * first word (preferring positions directly following `keyword`'s trailing anchor or pause marks)
 * and returns a balanced, grammatically compatible completion.
 */
export function extractAlignedSiblingCompletion(
  siblingText: string,
  keyword: string,
  correctTextOrTargetCount: string | number,
  maybeTargetWordCount?: number
): string | null {
  const siblingWords = String(siblingText || '').trim().split(/\s+/).filter(Boolean);
  if (siblingWords.length < 2) return null;

  const correctText = typeof correctTextOrTargetCount === 'string' ? correctTextOrTargetCount : '';
  const targetWordCount =
    typeof correctTextOrTargetCount === 'number'
      ? correctTextOrTargetCount
      : Math.max(1, Number(maybeTargetWordCount) || String(correctText || '').trim().split(/\s+/).filter(Boolean).length || 1);

  const cleanKeyword = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  const keywordWords = cleanKeyword.split(/\s+/).filter(Boolean);
  if (keywordWords.length === 0) return null;

  const normSiblingWords = siblingWords.map((w) => normalizeQuranSearchText(w, true));
  const normKeywordWords = keywordWords.map((w) => normalizeQuranSearchText(w, true));
  const minClauseLen = Math.max(1, targetWordCount - 2);
  const maxClauseLen = Math.max(targetWordCount + 3, Math.ceil(targetWordCount * 1.5));

  const correctSecondNorm =
    correctText
      ? normalizeQuranSearchText(String(correctText).trim().split(/\s+/).filter(Boolean)[1] || '', true)
      : '';

  let cutAt = -1;

  // 1. Align using trailing 1..4 words of `keyword`, requiring the next word to match `correctText`'s first word
  for (let anchorLen = Math.min(4, normKeywordWords.length); anchorLen >= 1; anchorLen--) {
    const anchor = normKeywordWords.slice(-anchorLen);
    for (let i = 0; i <= normSiblingWords.length - anchorLen - 1; i++) {
      let matched = true;
      for (let j = 0; j < anchorLen; j++) {
        if (normSiblingWords[i + j] !== anchor[j]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      const candidateCut = i + anchorLen;
      if (!correctText || matchesStrictOpeningWord(siblingWords[candidateCut], correctText, keyword)) {
        cutAt = candidateCut;
        break;
      }
    }
    if (cutAt !== -1) break;
  }

  // 2. If trailing anchor didn't match, search inside sibling for a position starting with `correctText`'s opening word
  // after a pause boundary OR leading to a full clause ending within ±2..3 words of `targetWordCount`.
  if (cutAt === -1 && correctText) {
    let bestScore = -1;
    for (let i = 0; i < siblingWords.length; i++) {
      if (!matchesStrictOpeningWord(siblingWords[i], correctText, keyword)) continue;
      const remCount = siblingWords.length - i;
      const hasPrevPause = i > 0 && /[\u06D6-\u06DC]/.test(siblingWords[i - 1]);
      const nextSibNorm = i + 1 < normSiblingWords.length ? normSiblingWords[i + 1] : '';
      const matchesSecond = correctSecondNorm !== '' && nextSibNorm === correctSecondNorm;

      // Require either a pause boundary before `i` or matching 2nd word or clean full-ending length match
      const fitsEndRange = remCount >= minClauseLen && remCount <= maxClauseLen;
      if (!hasPrevPause && !matchesSecond && !fitsEndRange) continue;
      // Do not pluck a single isolated verse start if the whole snippet is unrelated construct mid-clause
      if (!hasPrevPause && !matchesSecond && i > 0 && !fitsEndRange) continue;

      let score = 0;
      if (hasPrevPause) score += 50;
      if (matchesSecond) score += 40;
      if (fitsEndRange) score += 30 - Math.abs(remCount - targetWordCount) * 4;
      if (i > 0) score += 10;

      if (score > bestScore) {
        bestScore = score;
        cutAt = i;
      }
    }
  }

  if (cutAt < 0 || cutAt >= siblingWords.length) return null;

  const remaining = siblingWords.slice(cutAt);
  if (remaining.length === 0) return null;

  const desiredMax = Math.max(targetWordCount + 2, Math.ceil(targetWordCount * 1.5));
  if (remaining.length <= desiredMax) {
    return stripQuranStopSigns(remaining.join(' '));
  }

  // Prefer a Quranic pause/stop mark near `targetWordCount`
  for (let i = Math.max(0, targetWordCount - 2); i < Math.min(remaining.length, desiredMax); i++) {
    if (/[\u06D6-\u06DC]/.test(remaining[i])) {
      return stripQuranStopSigns(remaining.slice(0, i + 1).join(' '));
    }
  }

  return null;
}

function verseMatchesKeywordPrefix(verseText: string, keyword: string): boolean {
  const cleanKw = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  if (!cleanKw) return false;
  const cKw = normalizeQuranSearchText(cleanKw, true).replace(/\s+/g, '');
  const cVerse = normalizeQuranSearchText(verseText, true).replace(/\s+/g, '');
  if (!cKw || !cVerse) return false;
  return cVerse.startsWith(cKw) || cVerse.startsWith('و' + cKw) || cVerse.startsWith('ف' + cKw);
}

/**
 * Tier 1: Extracts authentic Quranic completions from Mutashabihat groups
 * (DB STANDARD challenges, `defaultChallenges.ts`, `alabbadBook.ts`, and prefix siblings),
 * strictly obeying the Anti-Ambiguity Rule:
 *   - Only uses sibling completions when the sibling's beginning differs from `keyword`
 *     AND `keyword + " " + extracted` does NOT match any verse in the Quran.
 *   - For same-prefix siblings, tries transferring a single divergent fāṣilah/attribute onto
 *     `correctText` only if the resulting phrase does NOT form any real Quran verse with `keyword`.
 */
export function findMutashabihatCompletionDistractors(params: {
  keyword: string;
  correctText: string;
  selectedAyahMeta?: { surah?: string; surahId?: number; verseNumber?: number } | null;
  dbChallenges?: Array<{ id?: number; type?: string; keyword?: string; verses?: any[] }>;
}): Tier1DistractorCandidate[] {
  const { keyword, correctText, selectedAyahMeta, dbChallenges = [] } = params;
  const targetAyah = resolveTargetAyah(keyword, correctText, selectedAyahMeta);
  const targetWordCount = Math.max(1, String(correctText || '').trim().split(/\s+/).filter(Boolean).length);
  const normCorrect = superNormalizeArabic(correctText);
  const correctWords = String(correctText || '').trim().split(/\s+/).filter(Boolean);

  const candidates: Tier1DistractorCandidate[] = [];
  const seenRefs = new Set<string>();
  const seenNormTexts = new Set<string>([normCorrect]);

  const tryPushCandidate = (text: string, detail: string) => {
    const cleanText = stripQuranStopSigns(text);
    const normExt = superNormalizeArabic(cleanText);
    if (!normExt || normExt === normCorrect || seenNormTexts.has(normExt)) return;
    // Mandatory Grammatical & Anchor Match: must begin with exact same opening word as `correctText`
    if (!matchesStrictOpeningWord(cleanText, correctText, keyword)) return;
    // Anti-Ambiguity Rule: never emit a distractor that forms a valid Quran verse with `keyword`
    if (formsValidQuranPrefix(keyword, cleanText)) return;
    seenNormTexts.add(normExt);
    candidates.push({ text: cleanText, detail });
  };

  const addSibling = (sib: MutashabihatVerseRef, sourceTag: string) => {
    const refKey = `${sib.surahId}:${sib.verseNumber}`;
    if (targetAyah && sib.surahId === targetAyah.surahId && sib.verseNumber === targetAyah.verseNumber) return;
    if (seenRefs.has(refKey)) return;
    seenRefs.add(refKey);

    const extracted = extractAlignedSiblingCompletion(sib.text, keyword, correctText, targetWordCount);
    if (!extracted) return;

    const sameStartAsKeyword = verseMatchesKeywordPrefix(sib.text, keyword);
    if (!sameStartAsKeyword) {
      // Case A: sibling has a different beginning from `keyword`; safe if combined doesn't match any verse
      tryPushCandidate(extracted, `${sourceTag}: سورة ${sib.surah} (${sib.verseNumber})`);
      return;
    }

    // Case B: sibling shares `keyword`'s beginning — never emit its direct completion;
    // instead transfer its divergent ending word onto `correctText` if multi-word and unambiguous
    const sibWords = extracted.split(/\s+/).filter(Boolean);
    if (correctWords.length >= 2 && sibWords.length >= 1) {
      const siblingLastWord = sibWords[sibWords.length - 1];
      const hybrid = [...correctWords.slice(0, -1), siblingLastWord].join(' ').trim();
      tryPushCandidate(hybrid, `${sourceTag} (فاصلة مقاربة): سورة ${sib.surah} (${sib.verseNumber})`);
    }
  };

  const mapRawChallengeVerse = (v: any): MutashabihatVerseRef | null => {
    const rawSurah = normalizeQuranSearchText(String(v?.surah || '').replace(/^سورة\s+/, ''), true).replace(/\s+/g, '');
    const sId = Number(v?.surahId || v?.surah_number) || surahIdByNormName.get(rawSurah)?.id || 0;
    const vNum = Number(v?.verseNumber || v?.verse_number || v?.number) || 0;
    if (sId > 0 && vNum > 0) {
      return verseLookup.get(`${sId}:${vNum}`) || {
        surah: String(v?.surah || ''),
        surahId: sId,
        verseNumber: vNum,
        text: String(v?.text || ''),
      };
    }
    if (v?.text) {
      return {
        surah: String(v?.surah || ''),
        surahId: 0,
        verseNumber: vNum,
        text: String(v.text),
      };
    }
    return null;
  };

  const groupMatchesTarget = (groupVerses: MutashabihatVerseRef[], groupKeyword?: string): boolean => {
    if (targetAyah && groupVerses.some((v) => v.surahId === targetAyah.surahId && v.verseNumber === targetAyah.verseNumber)) {
      return true;
    }
    if (targetAyah) {
      const normTarget = superNormalizeArabic(targetAyah.text);
      if (groupVerses.some((v) => superNormalizeArabic(v.text) === normTarget)) return true;
    }
    if (groupKeyword && keyword) {
      const nGroupKw = normalizeQuranSearchText(groupKeyword, true).replace(/\s+/g, '');
      const nKw = normalizeQuranSearchText(keyword.replace(/\s*\.\.\.\s*$/, ''), true).replace(/\s+/g, '');
      if (nGroupKw.length >= 6 && nKw.startsWith(nGroupKw)) return true;
    }
    return false;
  };

  // 1a. Curated DB STANDARD challenges
  for (const ch of dbChallenges) {
    const t = String(ch?.type || 'STANDARD').toUpperCase();
    if (t !== 'STANDARD' && t !== 'AUDIO' && t !== 'KEYWORD' && t !== '') continue;
    const mapped = (Array.isArray(ch.verses) ? ch.verses : []).map(mapRawChallengeVerse).filter(Boolean) as MutashabihatVerseRef[];
    if (mapped.length >= 2 && groupMatchesTarget(mapped, ch.keyword)) {
      mapped.forEach((sib) => addSibling(sib, 'متشابهات'));
    }
  }

  // 1b. Built-in defaultChallenges mutashabihat groups
  for (const ch of defaultChallenges) {
    const mapped = (ch.verses || []).map(mapRawChallengeVerse).filter(Boolean) as MutashabihatVerseRef[];
    if (mapped.length >= 2 && groupMatchesTarget(mapped, ch.keyword)) {
      mapped.forEach((sib) => addSibling(sib, 'متشابهات'));
    }
  }

  // 1c. Al-Abbad Mutashabihat book clusters
  if (targetAyah) {
    for (const grp of getAlabbadMutashabihatGroups()) {
      if (groupMatchesTarget(grp.verses)) {
        grp.verses.forEach((sib) => addSibling(sib, 'موسوعة المتشابهات'));
      }
    }
  }

  // 1d. Prefix-matching siblings in QuranRepository (same 2-3 word opening)
  const cleanKw = String(keyword || '').replace(/\s*\.\.\.\s*$/, '').trim();
  const kwWords = cleanKw.split(/\s+/).filter(Boolean);
  if (kwWords.length >= 2) {
    const prefixNorm = normalizeQuranSearchText(kwWords.slice(0, Math.min(3, kwWords.length)).join(' '), true).replace(/\s+/g, '');
    if (prefixNorm.length >= 6) {
      for (const v of verseLookup.values()) {
        const vNorm = normalizeQuranSearchText(v.text, true).replace(/\s+/g, '');
        if (vNorm.startsWith(prefixNorm) || vNorm.startsWith('و' + prefixNorm) || vNorm.startsWith('ف' + prefixNorm)) {
          addSibling(v, 'آية مشابهة');
        }
      }
    }
  }

  return candidates;
}
