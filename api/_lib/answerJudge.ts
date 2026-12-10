/**
 * Group room answers judged by the server (phase A of "the server judges the answer").
 *
 * Two request formats are accepted by api/1v1.ts submit-answer:
 *   - new (has an `answer` field): the server decides right / wrong and the points itself;
 *     isCorrect / pointsEarned / basePoints / bonusPoints / score sent by the app are ignored.
 *       choice questions (complete the verse, Islamic, generated):  answer: { optionText }
 *       surah name:                                                answer: { surahs: string[], bonusSurah? }
 *       audio:                                                     answer: { matchedVerses: number }
 *       skipped / time over:                                       answer: null
 *   - legacy (no `answer`, the current app and old APKs): isCorrect is accepted with limits:
 *       choice / audio / unknown question: at most 1 point
 *       surah name: basePoints at most the question's surahs, bonusPoints at most 2 per surah
 *       (both together never more than the question's surahs allow); pointsEarned / score ignored.
 *
 * Same points scale as the app (src/contexts/AppContext.tsx):
 *   - choice: 1 point when right (handleConfirmAnswer)
 *   - surah: 1 point per required surah found + 2 per new surah outside the room range
 *     (handleSubmitSurah); right = every required surah found
 *   - audio: 1 point per verse (the matched verses, at most the question's verses)
 *
 * Pure functions, no database.
 */
import { superNormalizeArabic, normalizeSurahName } from './arabicText.js';
import { getActiveScope, getChallengeSurahsList, splitSurahAnswersByScope } from './quranScope.js';

export type QuestionKind = 'choice' | 'surah' | 'audio';
export type AnswerFormat = 'server' | 'legacy';

export interface AnswerScore {
  isCorrect: boolean;
  basePoints: number;
  bonusPoints: number;
  pointsEarned: number;
}

export interface ScoredAnswer extends AnswerScore {
  kind: QuestionKind | 'unknown';
  format: AnswerFormat;
  /** Right or wrong before the "away" rule (stored as wasCorrect when away). */
  wasCorrect: boolean;
  discoveredBonusSurahs?: string[];
}

/** Audio question without stored verses (the app finds them by keyword): at most this many points. */
export const AUDIO_VERSES_FALLBACK = 10;
/** Longest text read from an answer (option text or surah name). */
const MAX_TEXT = 400;

/** The question kind, as the app picks it (roomGameMode): the question's type, else the room's mode. */
export function questionKind(question: any, room?: any): QuestionKind {
  const t = String(question?.type || '').toUpperCase();
  if (t === 'SURAH') return 'surah';
  if (t === 'COMPLETION') return 'choice';
  if (t === 'STANDARD' || t === 'AUDIO') return 'audio';
  const mode = String(room?.gameMode || '').toUpperCase();
  if (mode === 'COMPLETION' || mode === 'ISLAMIC') return 'choice';
  if (mode === 'SURAH') return 'surah';
  return 'audio';
}

const text = (v: any): string => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const toInt = (v: any): number => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The right answer of a choice question: correctText, else the option flagged isCorrect. Null when unknown. */
export function choiceCorrectText(question: any): string | null {
  if (question?.correctText !== undefined && question?.correctText !== null && String(question.correctText) !== '') {
    return String(question.correctText);
  }
  const opts = Array.isArray(question?.options) ? question.options : [];
  const flagged = opts.find((o: any) => o && typeof o === 'object' && o.isCorrect === true);
  if (flagged && flagged.text) return String(flagged.text);
  return null;
}

/**
 * Judges a choice question like the app does (handleConfirmAnswer + generateOptions):
 *   right = the chosen option is flagged right (an option object's isCorrect, else its text equals
 *   the right answer after superNormalizeArabic), or the chosen text equals / contains the right answer.
 * The chosen text must be one of the question's options (when it has options): sending several
 * answers in one text is wrong. Null when the question's right answer is unknown.
 */
export function judgeChoice(question: any, optionText: unknown): boolean | null {
  const correct = choiceCorrectText(question);
  if (correct === null) return null;
  const chosen = text(optionText);
  if (!chosen.trim()) return false;
  const normCorrect = superNormalizeArabic(correct);
  const opts: any[] = Array.isArray(question?.options) ? question.options.filter((o: any) => o !== null && o !== undefined) : [];

  if (opts.length === 0) {
    // No options stored (the app adds random words): only the right answer itself counts.
    return superNormalizeArabic(chosen) === normCorrect;
  }

  const optText = (o: any) => (typeof o === 'string' ? o : String(o?.text ?? ''));
  let matches = opts.filter((o) => optText(o) === chosen);
  if (matches.length === 0) matches = opts.filter((o) => superNormalizeArabic(optText(o)) === superNormalizeArabic(chosen));
  if (matches.length === 0) return false; // not one of the options

  const flaggedRight = matches.some((o) =>
    typeof o === 'object' && 'isCorrect' in o ? !!o.isCorrect : superNormalizeArabic(optText(o)) === normCorrect
  );
  const textMatch = superNormalizeArabic(chosen) === normCorrect || chosen.trim().includes(correct.trim());
  return flaggedRight || textMatch;
}

/** The surahs of a surah-name question split by the room's range (same as the app). */
export function surahAnswerLists(question: any, room: any) {
  const all = getChallengeSurahsList(question);
  const scope = getActiveScope(room, null, null, null, question?.type || 'SURAH');
  const { inRangeAnswers, outOfRangeAnswers } = splitSurahAnswersByScope(all, scope, question?.verses || []);
  return {
    all,
    required: inRangeAnswers.map((a) => a.surah),
    bonus: outOfRangeAnswers.map((a) => a.surah),
  };
}

/**
 * Judges a surah-name answer like handleSubmitSurah (room = multiplayer: bonus counts).
 * Reads at most as many typed names as the app shows boxes (the required surahs, at least 1) plus
 * the bonus box.
 */
export function judgeSurah(question: any, room: any, surahs: unknown, bonusSurah?: unknown) {
  const { required, bonus } = surahAnswerLists(question, room);
  const boxes = Math.max(1, required.length);
  const inputs = (Array.isArray(surahs) ? surahs : []).slice(0, boxes).map(text);
  const normalizedRequired = required.map((s) => normalizeSurahName(s));
  const normalizedInputs = inputs.map((s) => normalizeSurahName(s)).filter(Boolean);

  const discovered: string[] = [];
  const findBonus = (norm: string) => {
    const hit = bonus.find((b) => normalizeSurahName(b) === norm);
    if (hit && !discovered.includes(hit)) discovered.push(hit);
  };
  normalizedInputs.forEach(findBonus);
  const bonusText = text(bonusSurah);
  if (bonusText.trim()) findBonus(normalizeSurahName(bonusText));

  let matched = 0;
  const used = new Set<number>();
  normalizedInputs.forEach((input) => {
    const idx = normalizedRequired.findIndex((req, i) => req === input && !used.has(i));
    if (idx !== -1) {
      matched++;
      used.add(idx);
    }
  });

  const basePoints = matched;
  const bonusPoints = discovered.length * 2;
  return {
    isCorrect: normalizedRequired.length > 0 && matched === normalizedRequired.length,
    basePoints,
    bonusPoints,
    pointsEarned: basePoints + bonusPoints,
    discoveredBonusSurahs: discovered,
  };
}

/** Most points an audio question can give: its verses (or AUDIO_VERSES_FALLBACK when not stored). */
export function audioVerseCap(question: any): number {
  const n = Array.isArray(question?.verses) ? question.verses.length : 0;
  return n > 0 ? n : AUDIO_VERSES_FALLBACK;
}

/** Most points all the audio questions of a room can give (submit-progress limit). */
export function roomAudioCap(questions: any[], room?: any): number {
  return (questions || []).reduce((sum, q) => sum + (q && questionKind(q, room) === 'audio' ? audioVerseCap(q) : 0), 0);
}

/** Legacy format (no `answer`): the app's isCorrect with limits; its points are not trusted. */
export function legacyAnswerScore(question: any, room: any, body: any): AnswerScore & { kind: QuestionKind | 'unknown' } {
  const isCorrect = body?.isCorrect === true;
  const kind = question ? questionKind(question, room) : 'unknown';
  if (kind !== 'surah') {
    const basePoints = isCorrect ? 1 : 0;
    return { kind, isCorrect, basePoints, bonusPoints: 0, pointsEarned: basePoints };
  }
  // Surah name: every surah of the question, whatever the range (the app may use the player's own
  // range when the room has none), so a real answer is never cut.
  const total = Math.max(1, getChallengeSurahsList(question).length);
  const claimedBase = typeof body?.basePoints === 'number' ? body.basePoints : (isCorrect ? 1 : 0);
  const basePoints = clamp(toInt(claimedBase), 0, total);
  let bonusPoints = clamp(toInt(body?.bonusPoints), 0, 2 * (total - basePoints));
  bonusPoints -= bonusPoints % 2;
  return { kind, isCorrect, basePoints, bonusPoints, pointsEarned: basePoints + bonusPoints };
}

/**
 * Scores one submit-answer request. `answer` present -> judged by the server (new format), else the
 * legacy limits. A new-format answer the server cannot judge (question missing, right answer not
 * stored) falls back to the legacy limits. away -> 0 points and not right (as before).
 */
export function scoreAnswer(question: any, room: any, body: any): ScoredAnswer {
  const away = body?.awayFlag === true;
  const hasAnswer = !!body && Object.prototype.hasOwnProperty.call(body, 'answer');
  let result: (AnswerScore & { kind: QuestionKind | 'unknown'; discoveredBonusSurahs?: string[] }) | null = null;
  let format: AnswerFormat = 'legacy';

  if (hasAnswer && question) {
    const kind = questionKind(question, room);
    const answer = body.answer;
    if (answer === null || answer === undefined || typeof answer !== 'object') {
      result = { kind, isCorrect: false, basePoints: 0, bonusPoints: 0, pointsEarned: 0 };
      format = 'server';
    } else if (kind === 'choice') {
      const right = judgeChoice(question, answer.optionText);
      if (right !== null) {
        result = { kind, isCorrect: right, basePoints: right ? 1 : 0, bonusPoints: 0, pointsEarned: right ? 1 : 0 };
        format = 'server';
      }
    } else if (kind === 'surah') {
      result = { kind, ...judgeSurah(question, room, answer.surahs, answer.bonusSurah) };
      format = 'server';
    } else {
      const cap = audioVerseCap(question);
      const verses = clamp(toInt(answer.matchedVerses), 0, cap);
      result = { kind, isCorrect: verses > 0 && verses === cap, basePoints: verses, bonusPoints: 0, pointsEarned: verses };
      format = 'server';
    }
  }
  if (!result) result = legacyAnswerScore(question, room, body);

  const scored: ScoredAnswer = { ...result, format, wasCorrect: result.isCorrect };
  if (away) {
    scored.isCorrect = false;
    scored.basePoints = 0;
    scored.bonusPoints = 0;
    scored.pointsEarned = 0;
  }
  return scored;
}

// ── Format share, for the server log (per server instance) ──
const formatCounts: Record<AnswerFormat, number> = { server: 0, legacy: 0 };

/** Counts an answer's format and returns the log line with this instance's share of each format. */
export function recordAnswerFormat(format: AnswerFormat, kind: string): string {
  formatCounts[format]++;
  const total = formatCounts.server + formatCounts.legacy;
  const legacyPct = total > 0 ? Math.round((formatCounts.legacy / total) * 100) : 0;
  return `[submit-answer] format=${format} kind=${kind} | this instance: server=${formatCounts.server} legacy=${formatCounts.legacy} (${legacyPct}% legacy)`;
}

/** The format line is written once every ANSWER_FORMAT_LOG_EVERY answers (per server instance), not per answer. */
export const ANSWER_FORMAT_LOG_EVERY = 50;

/** Counts the answer's format; returns the log line only on every ANSWER_FORMAT_LOG_EVERY-th answer, else null. */
export function answerFormatLogLine(format: AnswerFormat, kind: string): string | null {
  const line = recordAnswerFormat(format, kind);
  return (formatCounts.server + formatCounts.legacy) % ANSWER_FORMAT_LOG_EVERY === 0 ? line : null;
}

/** Test helper: the counts so far. */
export function answerFormatCounts(): Record<AnswerFormat, number> {
  return { ...formatCounts };
}
