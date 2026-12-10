/**
 * What the app sends to submit-answer (phase B of "the server judges"): the player's own answer in
 * the `answer` field, never a verdict or points. The server (api/_lib/answerJudge.ts) judges it.
 *   choice (complete the verse, Islamic):  answer: { optionText }   the option's text as listed
 *   surah name:                            answer: { surahs, bonusSurah? }   as the player typed them
 */

/** A choice answer: the chosen option's text exactly as shown in the option list; null when none. */
export function choiceAnswer(selected: unknown): { optionText: string } | null {
  const t = selected && typeof selected === 'object' ? (selected as any).text : selected;
  return typeof t === 'string' && t !== '' ? { optionText: t } : null;
}

/** A surah-name answer: the names typed in the boxes (as typed) and the optional bonus box. */
export function surahAnswer(inputs: unknown, bonusInput?: unknown): { surahs: string[]; bonusSurah?: string } {
  const surahs = (Array.isArray(inputs) ? inputs : []).map((s) => (typeof s === 'string' ? s : ''));
  return typeof bonusInput === 'string' && bonusInput.trim() !== '' ? { surahs, bonusSurah: bonusInput } : { surahs };
}
