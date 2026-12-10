/**
 * What the app sends to submit-answer (phase B of "the server judges"): the player's own answer in
 * the `answer` field, never a verdict or points. The server (api/_lib/answerJudge.ts) judges it.
 *   choice (complete the verse, Islamic):  answer: { optionText }   the option's text as listed
 */

/** A choice answer: the chosen option's text exactly as shown in the option list; null when none. */
export function choiceAnswer(selected: unknown): { optionText: string } | null {
  const t = selected && typeof selected === 'object' ? (selected as any).text : selected;
  return typeof t === 'string' && t !== '' ? { optionText: t } : null;
}
