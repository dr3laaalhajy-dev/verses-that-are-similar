/**
 * What a player is asked in "surah name" and in the audio challenge: the questions stored in the
 * database, and nothing else. "Complete the verse" has the same in completionBank.ts.
 */
import { getAvailableSurahChallenges } from './JuzRepository';
import type { CompletionScope } from './completionBank';
import { pickUnseen } from '../lib/seenQuestions';
import { ALL_LEVELS, inLevels, type Level } from '../../api/_lib/questionLevel';

/** The stored "surah name" questions of the choice, each once. Its length is the count to show. */
export const availableSurah = (bank: any[] | null | undefined, scope: CompletionScope = {}): any[] =>
  getAvailableSurahChallenges(Array.isArray(bank) ? bank : [], scope);

/** Up to `count` of them, those not seen lately first. Never more than there are. */
export const pickSurah = (bank: any[] | null | undefined, scope: CompletionScope, count: number, seen?: readonly string[]): any[] =>
  pickUnseen(availableSurah(bank, scope), count, seen);

export const isAudioQuestion = (c: any): boolean =>
  Boolean(c) && ['STANDARD', 'AUDIO', ''].includes(String(c.type || '').toUpperCase());

export const availableAudio = (bank: any[] | null | undefined, levels?: readonly Level[] | null): any[] =>
  (Array.isArray(bank) ? bank : []).filter((c) => isAudioQuestion(c) && inLevels(c, levels));

/** How many questions each difficulty holds: what its button says. `available` is one of the three counts above it. */
export const countByLevel = (available: (levels: Level[]) => any[]): Record<Level, number> =>
  Object.fromEntries(ALL_LEVELS.map((l) => [l, available([l]).length])) as Record<Level, number>;
