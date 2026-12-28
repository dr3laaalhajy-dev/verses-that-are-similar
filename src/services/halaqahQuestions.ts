/**
 * أسئلة تحدي الحلقة داخل الأجزاء أو السور المختارة وبدون تكرار. إكمال الآية من بنك الأسئلة فقط،
 * واسم السورة من البنك أولاً ثم من المولّد.
 */
import { generateSurahChallenges } from './challengeGenerator';
import { ALL_QURAN_SURAHS, getAvailableSurahChallenges } from './JuzRepository';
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

export const MAX_HALAQAH_QUESTIONS = 20;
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
    const res = await fetch(`/api/challenges?type=${isSurah ? 'SURAH&limit=100' : 'COMPLETION'}`, {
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

const isWholeQuran = (scope: HalaqahScope) => scope.scopeMode === 'juz' && scope.selectedJuzs.length >= 30;

export const hasScope = (scope: HalaqahScope) =>
  scope.scopeMode === 'surah' ? scope.selectedSurahs.length > 0 : scope.selectedJuzs.length > 0;

const generatorFilter = (scope: HalaqahScope) => {
  if (isWholeQuran(scope)) return { surahs: ALL_QURAN_SURAHS.map((s) => s.name) };
  return scope.scopeMode === 'surah' ? { surahs: scope.selectedSurahs } : { juzs: scope.selectedJuzs };
};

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
 * Different questions inside the scope. Its length is what the player can ask for; the challenge takes
 * the first `count` of them. Verses: all the stored ones. Surah names: up to 20, stored ones first.
 */
export function drawHalaqahQuestions(isSurah: boolean, bank: any[], scope: HalaqahScope): any[] {
  if (!hasScope(scope)) return [];
  if (!isSurah) return storedCompletion(bank, scope);
  const picked: any[] = [];
  const seen: string[] = [];
  const add = (c: any) => {
    if (picked.length >= MAX_HALAQAH_QUESTIONS) return;
    const text = textKey(questionText(c));
    // The same verse may be cut at a different word in another question.
    if (!text || seen.some((s) => s.startsWith(text) || text.startsWith(s))) return;
    seen.push(text);
    picked.push(c);
  };
  shuffled(storedSurah(bank, scope)).forEach(add);
  // Ask for spares, since some generated verses repeat a question already picked.
  if (picked.length < MAX_HALAQAH_QUESTIONS) {
    generateSurahChallenges(MAX_HALAQAH_QUESTIONS * 2, generatorFilter(scope)).forEach(add);
  }
  return picked;
}
