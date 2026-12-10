/**
 * Which option of a multiple-choice question is right ("complete the verse", Islamic questions):
 * one rule for the app (handleConfirmAnswer, generateOptions, 50/50) and later the server.
 *
 *   1. Options flagged isCorrect (option objects): those are right.
 *   2. Else the option whose text is exactly the stored right answer (correctText).
 *   3. Else, only as a fallback: the single option equal to the answer after normalization
 *      (diacritics, hamza forms, spaces). When several options are equal after normalization
 *      (options that differ only by their diacritics, e.g. يَفْعِل / يَفْعَل) none is taken.
 *
 * An option that merely contains the right answer is never right ("لا يجوز ..." vs "يجوز ...",
 * "... غفور" vs the verse ending).
 *
 * Pure functions, no imports from the app: safe for the API (Node) and the app.
 */

/** Same normalization as superNormalizeArabic (src/utils/challengeHelpers.ts). */
export function normalizeOptionText(text: unknown): string {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/[ؐ-ًؚ-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ي/g, 'ى')
    .replace(/\s+/g, '')
    .replace(/[​-‍﻿‎‏]/g, '');
}

/** The shown text of an option (a string or { text }). */
export function optionText(option: unknown): string {
  if (typeof option === 'string') return option;
  if (option && typeof option === 'object' && 'text' in option) return String((option as any).text ?? '');
  return '';
}

const isFlagged = (o: unknown) => !!o && typeof o === 'object' && (o as any).isCorrect === true;

/** Indexes of the right options (rules above); empty when none can be told apart. */
export function correctOptionIndexes(options: unknown[], correctText?: string | null): number[] {
  const list = Array.isArray(options) ? options : [];
  const flagged = list.map((o, i) => (isFlagged(o) ? i : -1)).filter((i) => i >= 0);
  if (flagged.length > 0) return flagged;

  const answer = typeof correctText === 'string' ? correctText : '';
  if (!answer.trim()) return [];
  const exact = list.map((o, i) => (optionText(o).trim() === answer.trim() ? i : -1)).filter((i) => i >= 0);
  if (exact.length > 0) return exact;

  const norm = normalizeOptionText(answer);
  if (!norm) return [];
  const loose = list.map((o, i) => (normalizeOptionText(optionText(o)) === norm ? i : -1)).filter((i) => i >= 0);
  return loose.length === 1 ? loose : [];
}

/**
 * Is the chosen option right? `chosen` is the option the player picked (the same object as in
 * `options`, or its text). Without options: the exact answer, else the same text after normalization.
 */
export function isChosenOptionCorrect(options: unknown[], chosen: unknown, correctText?: string | null): boolean {
  if (chosen === null || chosen === undefined) return false;
  const list = Array.isArray(options) ? options : [];
  const text = optionText(chosen);
  if (list.length > 0) {
    const right = correctOptionIndexes(list, correctText);
    const idx = list.indexOf(chosen);
    if (idx >= 0) return right.includes(idx);
    return right.some((i) => optionText(list[i]) === text);
  }
  if (isFlagged(chosen)) return true;
  const answer = typeof correctText === 'string' ? correctText : '';
  if (!answer.trim() || !text.trim()) return false;
  return text.trim() === answer.trim() || normalizeOptionText(text) === normalizeOptionText(answer);
}
