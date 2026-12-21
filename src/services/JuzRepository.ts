/**
 * Quran surah / juz data and the "surah name" range rules: one copy, in api/_lib/quranScope.ts,
 * shared with the server that judges room answers. This file re-exports it and keeps the app-only
 * helpers (getSelectedJuzRange, splitSurahAnswersByJuzRange, getAvailableSurahChallenges, scope
 * validation and summary).
 */
import {
  juzBoundaries,
  JUZ_NAMES_AR,
  ALL_QURAN_SURAHS,
  getJuzsForSurah,
  formatJuzsDescription,
  getJuzForVerse,
  getTrueJuzForPosition,
  getActiveScope,
  splitSurahAnswersByScope,
  getChallengeSurahsList
} from '../../api/_lib/quranScope';
import type { JuzBoundary, QuranSurahItem, SurahAnswerWithDetails, SplitSurahAnswersResult, ActiveScope } from '../../api/_lib/quranScope';

export {
  juzBoundaries,
  JUZ_NAMES_AR,
  ALL_QURAN_SURAHS,
  getJuzsForSurah,
  formatJuzsDescription,
  getJuzForVerse,
  getTrueJuzForPosition,
  getActiveScope,
  splitSurahAnswersByScope,
  getChallengeSurahsList
};
export type { JuzBoundary, QuranSurahItem, SurahAnswerWithDetails, SplitSurahAnswersResult, ActiveScope };

/**
 * Extracts currently active selected Juz range from room configuration,
 * solo skills selection, or single juz selection.
 * Returns an array of Juz numbers (1-30). Empty array means all 30 juzs are included.
 */
export const getSelectedJuzRange = (
  room?: any,
  selectedSkillJuzs?: number[] | null,
  selectedJuz?: number | null
): number[] => {
  // 1. Room configuration
  if (room) {
    if (Array.isArray(room.selectedJuzRange) && room.selectedJuzRange.length > 0 && room.selectedJuzRange.length < 30) {
      return room.selectedJuzRange;
    }
    if (Array.isArray(room.selectedJuzs) && room.selectedJuzs.length > 0 && room.selectedJuzs.length < 30) {
      return room.selectedJuzs;
    }
    if (Array.isArray(room.juzs) && room.juzs.length > 0 && room.juzs.length < 30) {
      return room.juzs;
    }
    const catStr = String(room.categoryFilter || room.category || '');
    if (catStr) {
      const parsedJuzs: number[] = [];
      for (const [juzStr, name] of Object.entries(JUZ_NAMES_AR)) {
        const jNum = Number(juzStr);
        if (catStr.includes(name) || catStr.includes(`الجزء ${jNum}`) || catStr.includes(`جزء ${jNum}`)) {
          if (!parsedJuzs.includes(jNum)) parsedJuzs.push(jNum);
        }
      }
      if (parsedJuzs.length > 0 && parsedJuzs.length < 30) {
        return parsedJuzs.sort((a, b) => a - b);
      }
    }
  }

  // 2. Solo skills selection
  if (Array.isArray(selectedSkillJuzs) && selectedSkillJuzs.length > 0 && selectedSkillJuzs.length < 30) {
    return selectedSkillJuzs;
  }

  // 3. Single selected Juz
  if (typeof selectedJuz === 'number' && selectedJuz >= 1 && selectedJuz <= 30) {
    return [selectedJuz];
  }

  return [];
};

/**
 * Backwards compatibility wrapper for splitSurahAnswersByJuzRange.
 */
export const splitSurahAnswersByJuzRange = (
  rawSurahs: string[],
  selectedJuzRange?: number[] | null,
  verses?: any[]
): SplitSurahAnswersResult => {
  return splitSurahAnswersByScope(rawSurahs, { scopeMode: 'juz', selectedJuzs: selectedJuzRange }, verses);
};

export const getAvailableSurahChallenges = (
  allChallenges: any[],
  scope: {
    scopeMode?: 'juz' | 'surah';
    selectedJuzs?: number[] | null;
    selectedSurahs?: string[] | null;
  }
): any[] => {
  if (!allChallenges || allChallenges.length === 0) return [];

  const candidates: any[] = [];
  const existingKeywords = new Set<string>();

  allChallenges.forEach(c => {
    const t = (c.type || '').toUpperCase();
    if (t === 'SURAH') {
      candidates.push(c);
      const kw = c.keyword || c.verseText;
      if (kw) existingKeywords.add(kw);
    } else if ((t === 'STANDARD' || t === '') && Array.isArray(c.verses) && c.verses.length > 0) {
      const kw = c.keyword || c.verseText;
      if (kw && !existingKeywords.has(kw)) {
        const surahs = Array.from(new Set(c.verses.map((v: any) => v.surah).filter(Boolean)));
        if (surahs.length > 0) {
          candidates.push({
            ...c,
            id: c.id >= 10000 ? c.id : 50000 + c.id,
            // The id in the challenges table, for question reports.
            dbId: c.dbId ?? c.id,
            type: 'SURAH',
            correctText: JSON.stringify(surahs),
            verses: c.verses
          });
          existingKeywords.add(kw);
        }
      }
    }
  });

  const scopeMode = scope?.scopeMode || (scope?.selectedSurahs?.length ? 'surah' : 'juz');
  const selectedSurahs = scope?.selectedSurahs || [];
  const selectedJuzs = scope?.selectedJuzs || [];

  const isScopeActive =
    (scopeMode === 'surah' && selectedSurahs.length > 0) ||
    (scopeMode === 'juz' && selectedJuzs.length > 0 && selectedJuzs.length < 30);

  const results: any[] = [];

  for (const c of candidates) {
    const surahs = getChallengeSurahsList(c);
    if (surahs.length === 0) continue;

    const { inRangeAnswers, outOfRangeAnswers } = splitSurahAnswersByScope(surahs, scope, c.verses);

    if (isScopeActive && inRangeAnswers.length === 0) {
      // Discard questions that do not have any position inside the scope
      continue;
    }

    const effectiveInRange = isScopeActive
      ? inRangeAnswers
      : (inRangeAnswers.length > 0 ? inRangeAnswers : outOfRangeAnswers);
    const effectiveOutOfRange = isScopeActive ? outOfRangeAnswers : [];

    // Re-anchor the challenge to inRangeAnswers
    const primaryInRange = effectiveInRange[0];
    results.push({
      ...c,
      inRangeAnswers: effectiveInRange,
      outOfRangeAnswers: effectiveOutOfRange,
      correctText: JSON.stringify(effectiveInRange.map(a => a.surah)),
      surah: primaryInRange ? primaryInRange.surah : c.surah
    });
  }

  return results;
};

export interface ScopeValidationResult {
  isValid: boolean;
  uniqueSurahsCount: number;
  availableQuestionsCount: number;
  isTooFewSurahs: boolean;
  isZeroQuestions: boolean;
  isNotEnoughQuestions: boolean;
  errorMessage: string | null;
}

export const validateSurahChallengeScope = (
  allChallenges: any[],
  scope: {
    scopeMode?: 'juz' | 'surah';
    selectedJuzs?: number[] | null;
    selectedSurahs?: string[] | null;
  },
  requestedCount: number = 5
): ScopeValidationResult => {
  const scopeMode = scope.scopeMode || (scope.selectedSurahs?.length ? 'surah' : 'juz');
  const selectedJuzs = scope.selectedJuzs || [];
  const selectedSurahs = scope.selectedSurahs || [];

  const isScopeActive =
    (scopeMode === 'surah' && selectedSurahs.length > 0) ||
    (scopeMode === 'juz' && selectedJuzs.length > 0 && selectedJuzs.length < 30);

  // 1. حساب عدد السور الفريدة في هذا النطاق
  let uniqueSurahsCount = 114;
  if (scopeMode === 'surah') {
    uniqueSurahsCount = selectedSurahs.length;
  } else if (selectedJuzs.length > 0 && selectedJuzs.length < 30) {
    const surahsInScope = ALL_QURAN_SURAHS.filter(s => {
      const juzs = getJuzsForSurah(s.id);
      return juzs.some(j => selectedJuzs.includes(j));
    });
    uniqueSurahsCount = surahsInScope.length;
  }

  // 2. حساب إجمالي عدد الأسئلة المتوفرة (المفلترة) داخل النطاق المختار
  const availableChallenges = getAvailableSurahChallenges(allChallenges, {
    scopeMode,
    selectedJuzs,
    selectedSurahs
  });
  const availableQuestionsCount = availableChallenges.length;

  const isTooFewSurahs = isScopeActive && uniqueSurahsCount < 3;
  const isZeroQuestions = isScopeActive && availableQuestionsCount === 0;
  const isNotEnoughQuestions =
    isScopeActive && availableQuestionsCount > 0 && availableQuestionsCount < requestedCount;

  let errorMessage: string | null = null;
  if (isTooFewSurahs) {
    errorMessage =
      scopeMode === 'surah'
        ? 'هذا النطاق يحتوي على أقل من 3 سور، مما يجعل التحدي سهلاً جداً. يرجى اختيار 3 سور على الأقل لزيادة الحماس!'
        : 'هذا النطاق يحتوي على أقل من 3 سور، مما يجعل التحدي سهلاً جداً. يرجى اختيار أجزاء إضافية لزيادة الحماس!';
  } else if (isZeroQuestions) {
    errorMessage = 'لا توجد أي أسئلة في هذا النطاق. يرجى توسيع النطاق باختيار أجزاء أو سور أخرى.';
  } else if (isNotEnoughQuestions) {
    const questionsWord =
      availableQuestionsCount === 1
        ? 'سؤال واحد'
        : availableQuestionsCount === 2
        ? 'سؤالين'
        : `${availableQuestionsCount} أسئلة`;
    errorMessage = `لا يوجد سوى ${questionsWord} في هذا النطاق. يرجى تقليل عدد الأسئلة المطلوب أو توسيع النطاق.`;
  }

  const isValid = !isTooFewSurahs && !isZeroQuestions && !isNotEnoughQuestions;

  return {
    isValid,
    uniqueSurahsCount,
    availableQuestionsCount,
    isTooFewSurahs,
    isZeroQuestions,
    isNotEnoughQuestions,
    errorMessage
  };
};

/**
 * Returns a concise Arabic summary for a selected scope.
 * Examples: 'القرآن كاملاً', 'الجزء 30', '3 أجزاء', 'سورة البقرة', '3 سور'.
 */
export const formatScopeSummary = (
  scopeMode: 'juz' | 'surah' = 'juz',
  selectedJuzs: number[] = [],
  selectedSurahs: string[] = []
): string => {
  if (scopeMode === 'surah') {
    if (!selectedSurahs || selectedSurahs.length === 0) return 'القرآن كاملاً';
    if (selectedSurahs.length === 1) return `سورة ${selectedSurahs[0]}`;
    if (selectedSurahs.length <= 3) return selectedSurahs.join('، ');
    return `${selectedSurahs.length} سور (${selectedSurahs.slice(0, 2).join('، ')}...)`;
  }
  if (!selectedJuzs || selectedJuzs.length === 0 || selectedJuzs.length >= 30) return 'القرآن كاملاً';
  if (selectedJuzs.length === 1) {
    const jName = JUZ_NAMES_AR[selectedJuzs[0]];
    return jName ? `${jName}` : `الجزء ${selectedJuzs[0]}`;
  }
  if (selectedJuzs.length <= 3) return `الأجزاء (${selectedJuzs.join('، ')})`;
  return `${selectedJuzs.length} أجزاء`;
};
