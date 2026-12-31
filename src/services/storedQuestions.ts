/** The questions stored in the database for "surah name", and nothing else. */
import { getAvailableSurahChallenges } from './JuzRepository';
import type { CompletionScope } from './completionBank';

/** The stored "surah name" questions of the choice. The audio ones, which players are also asked here, are not counted. */
export const availableSurah = (bank: any[] | null | undefined, scope: CompletionScope = {}): any[] =>
  getAvailableSurahChallenges((Array.isArray(bank) ? bank : []).filter((c) => String(c?.type || '').toUpperCase() === 'SURAH'), scope);
