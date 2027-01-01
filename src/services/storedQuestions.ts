/**
 * What a player is asked in "surah name" and in the audio challenge: the questions stored in the
 * database, and nothing else. "Complete the verse" has the same in completionBank.ts.
 */
import { getAvailableSurahChallenges } from './JuzRepository';
import type { CompletionScope } from './completionBank';
import { pickUnseen } from '../lib/seenQuestions';

/** The stored "surah name" questions of the choice, each once. Its length is the count to show. */
export const availableSurah = (bank: any[] | null | undefined, scope: CompletionScope = {}): any[] =>
  getAvailableSurahChallenges(Array.isArray(bank) ? bank : [], scope);

/** Up to `count` of them, those not seen lately first. Never more than there are. */
export const pickSurah = (bank: any[] | null | undefined, scope: CompletionScope, count: number, seen?: readonly string[]): any[] =>
  pickUnseen(availableSurah(bank, scope), count, seen);

export const isAudioQuestion = (c: any): boolean =>
  Boolean(c) && ['STANDARD', 'AUDIO', ''].includes(String(c.type || '').toUpperCase());

export const availableAudio = (bank: any[] | null | undefined): any[] =>
  (Array.isArray(bank) ? bank : []).filter(isAudioQuestion);
