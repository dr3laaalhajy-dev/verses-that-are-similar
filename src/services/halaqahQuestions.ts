/**
 * أسئلة تحدي الحلقة داخل الأجزاء أو السور المختارة وبدون تكرار، من الأسئلة المخزّنة في القاعدة فقط.
 */
import { getAvailableSurahChallenges } from './JuzRepository';
import {
  completionInScope, isCompletion, locateCompletion, oneQuestionPerVerse, questionText, textKey, toPlayableCompletion,
} from './completionBank';
import { normalizeSurahName } from '../utils/arabic';
import { shuffled } from '../lib/shuffle';

export interface HalaqahScope {
  scopeMode: 'juz' | 'surah';
  selectedJuzs: number[];
  selectedSurahs: string[];
}

/** The surah screen shows at most this many answer boxes. */
export const MAX_SURAH_ANSWERS = 3;

export function parseSurahAnswers(challenge: any): string[] {
  const answers: string[] = [];
  if (Array.isArray(challenge?.inRangeAnswers) && challenge.inRangeAnswers.length > 0) {
    for (const a of challenge.inRangeAnswers) {
      if (a?.surah) answers.push(String(a.surah));
    }
  }
  if (answers.length === 0 && challenge?.correctText) {
    try {
      const raw = String(challenge.correctText);
      if (raw.startsWith('[')) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) answers.push(...parsed.map(String));
      } else {
        answers.push(raw);
      }
    } catch {}
  }
  if (answers.length === 0 && Array.isArray(challenge?.verses)) {
    for (const v of challenge.verses) {
      if (v?.surah) answers.push(String(v.surah));
    }
  }
  if (answers.length === 0 && challenge?.surah) {
    answers.push(String(challenge.surah));
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const s of answers) {
    const clean = s.replace(/^سورة\s+/, '').trim();
    const norm = normalizeSurahName(clean);
    if (clean && !seen.has(norm)) {
      seen.add(norm);
      unique.push(clean);
    }
  }
  return unique.length > 0 ? unique : ['الفاتحة'];
}

/** The whole stored bank for this challenge: fresh from the server, plus what the app already holds. */
export async function loadHalaqahBank(isSurah: boolean, inMemory: any[] | null | undefined): Promise<any[]> {
  let fetched: any[] = [];
  try {
    const res = await fetch(`/api/challenges?type=${isSurah ? 'SURAH' : 'COMPLETION'}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      fetched = Array.isArray(data) ? data : data?.challenges || [];
    }
  } catch {}
  const ids = new Set(fetched.map((c) => c?.id));
  return [...fetched, ...(Array.isArray(inMemory) ? inMemory : []).filter((c) => c && !ids.has(c.id))];
}

export const hasScope = (scope: HalaqahScope) =>
  scope.scopeMode === 'surah' ? scope.selectedSurahs.length > 0 : scope.selectedJuzs.length > 0;

/**
 * As the shared rule, and stricter on one point: a verse whose words are not in the surah it is filed
 * under is left out, because the sheikh names the surah.
 */
const completionInHalaqah = (c: any, scope: HalaqahScope): boolean =>
  !/^test[-_]/i.test(questionText(c)) && locateCompletion(c) !== null && completionInScope(c, scope);

/** Every stored verse question of the scope, one per verse: nothing is generated, so it can be few or none. */
const storedCompletion = (bank: any[], scope: HalaqahScope): any[] =>
  oneQuestionPerVerse(
    bank.filter((c) => isCompletion(c) && toPlayableCompletion(c) && completionInHalaqah(c, scope))
  ).map(toPlayableCompletion);

const storedSurah = (bank: any[], scope: HalaqahScope): any[] =>
  getAvailableSurahChallenges(bank, scope).filter(
    (c) => questionText(c) && parseSurahAnswers(c).length <= MAX_SURAH_ANSWERS
  );

/**
 * Different stored questions inside the scope, in random order. Its length is what the player can ask
 * for; the challenge takes the first `count` of them. Few or none is possible: nothing is generated.
 */
export function drawHalaqahQuestions(isSurah: boolean, bank: any[], scope: HalaqahScope): any[] {
  if (!hasScope(scope)) return [];
  if (!isSurah) return storedCompletion(bank, scope);
  const picked: any[] = [];
  const seen: string[] = [];
  // The same verse may be cut at a different word in another question. Longest first, so how many
  // remain does not depend on the shuffle.
  const byLength = storedSurah(bank, scope)
    .map((c) => ({ c, text: textKey(questionText(c)) }))
    .sort((a, b) => b.text.length - a.text.length);
  for (const { c, text } of byLength) {
    if (!text || seen.some((s) => s.startsWith(text))) continue;
    seen.push(text);
    picked.push(c);
  }
  return shuffled(picked);
}
