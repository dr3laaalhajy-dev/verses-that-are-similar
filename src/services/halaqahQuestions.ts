/**
 * أسئلة تحدي الحلقة: من بنك الأسئلة أولاً ثم من المولّد، داخل الأجزاء أو السور المختارة وبدون تكرار.
 */
import { generateCompletionChallenges, generateSurahChallenges } from './challengeGenerator';
import { ALL_QURAN_SURAHS, getAvailableSurahChallenges, getTrueJuzForPosition } from './JuzRepository';
import { quranData } from './QuranRepository';
import { superNormalizeArabic } from '../utils/challengeHelpers';
import { normalizeSurahName } from '../utils/arabic';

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
    const res = await fetch(`/api/challenges?type=${isSurah ? 'SURAH' : 'COMPLETION'}&limit=100`, {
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

const shuffle = <T,>(list: T[]): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const questionText = (c: any) => String(c?.verseText || c?.keyword || c?.text || '').trim();

/**
 * The consonants alone. Stored questions mix modern and Uthmani spelling (الصلاة / الصلوٰة), and
 * this is what both share, so the same verse always compares equal.
 */
const textKey = (text: string) =>
  superNormalizeArabic(text)
    .normalize('NFD')
    .replace(/[^\u0621-\u064A]/g, '')
    .replace(/[اأإآءئؤىيوـ]/g, '');

const isWholeQuran = (scope: HalaqahScope) => scope.scopeMode === 'juz' && scope.selectedJuzs.length >= 30;

export const hasScope = (scope: HalaqahScope) =>
  scope.scopeMode === 'surah' ? scope.selectedSurahs.length > 0 : scope.selectedJuzs.length > 0;

const generatorFilter = (scope: HalaqahScope) => {
  // With no filter the completion generator finds almost nothing, so the whole Quran is spelled out.
  if (isWholeQuran(scope)) return { surahs: ALL_QURAN_SURAHS.map((s) => s.name) };
  return scope.scopeMode === 'surah' ? { surahs: scope.selectedSurahs } : { juzs: scope.selectedJuzs };
};

const bankSurah = (c: any) => String(c?.surah || c?.verses?.[0]?.surah || '').replace(/^سورة\s+/, '').trim();

/**
 * The juzs of a stored completion question. Its saved verse number is a placeholder, so the verse is
 * looked up by its own words; null means those words are not in the surah the question is filed under.
 */
const juzsOfCompletion = new WeakMap<object, number[] | null>();
function getCompletionJuzs(c: any): number[] | null {
  const known = juzsOfCompletion.get(c);
  if (known !== undefined) return known;
  const name = normalizeSurahName(bankSurah(c));
  const start = textKey(questionText(c).split('*')[0]);
  const surah = quranData.find((s: any) => normalizeSurahName(s.name) === name);
  const verse = start && surah?.verses.find((v: any) => textKey(v.text).includes(start));
  const juzs = verse ? getTrueJuzForPosition(surah.name, verse.id) : null;
  juzsOfCompletion.set(c, juzs);
  return juzs;
}

function completionInScope(c: any, scope: HalaqahScope): boolean {
  const juzs = getCompletionJuzs(c);
  // Filed under the wrong surah: it would break the player's choice and name the wrong surah.
  if (!juzs) return false;
  if (isWholeQuran(scope)) return true;
  if (scope.scopeMode === 'surah') {
    const name = normalizeSurahName(bankSurah(c));
    return scope.selectedSurahs.some((s) => normalizeSurahName(s) === name);
  }
  return juzs.some((j) => scope.selectedJuzs.includes(j));
}

/** Drops broken questions: no text, fewer than two options, or no right answer among them. */
function toPlayableCompletion(c: any): any | null {
  const text = questionText(c);
  if (!text || /^test[-_]/i.test(text) || !Array.isArray(c.options)) return null;
  const answer = c.correctText ? superNormalizeArabic(c.correctText) : '';
  const options = c.options
    .map((opt: any) =>
      typeof opt === 'string'
        ? { text: opt, isCorrect: opt === c.correctText }
        : { ...opt, text: String(opt?.text ?? opt?.label ?? '') }
    )
    .filter((o: any) => o.text.trim().length > 0);
  const solvable = options.some((o: any) => o.isCorrect || (answer && superNormalizeArabic(o.text) === answer));
  return options.length >= 2 && solvable ? { ...c, options } : null;
}

function fromBank(isSurah: boolean, bank: any[], scope: HalaqahScope): any[] {
  if (isSurah) {
    return getAvailableSurahChallenges(bank, scope).filter(
      (c) => questionText(c) && parseSurahAnswers(c).length <= MAX_SURAH_ANSWERS
    );
  }
  return bank
    .filter((c) => String(c?.type || '').toUpperCase() === 'COMPLETION' && completionInScope(c, scope))
    .map(toPlayableCompletion)
    .filter(Boolean);
}

function generate(isSurah: boolean, scope: HalaqahScope, count: number): any[] {
  if (isSurah) return generateSurahChallenges(count, generatorFilter(scope));
  return generateCompletionChallenges(count, generatorFilter(scope)).map((g, idx) => ({
    id: 96000 + idx,
    type: 'COMPLETION',
    keyword: g.prompt,
    verseText: g.prompt,
    text: g.prompt,
    category: g.verseSource,
    options: g.options.map((opt) => ({ text: opt, isCorrect: opt === g.options[g.correctIndex] })),
    correctText: g.options[g.correctIndex],
    verses: [{ id: `halaqah-comp-${idx}`, number: 1, text: g.prompt, surah: g.surah, juz: g.juz }],
  }));
}

/**
 * Up to 20 different questions inside the scope, stored ones first. Its length is what the player
 * can ask for; the challenge takes the first `count` of them.
 */
export function drawHalaqahQuestions(isSurah: boolean, bank: any[], scope: HalaqahScope): any[] {
  if (!hasScope(scope)) return [];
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
  shuffle(fromBank(isSurah, bank, scope)).forEach(add);
  // Ask for spares, since some generated verses repeat a question already picked.
  if (picked.length < MAX_HALAQAH_QUESTIONS) {
    generate(isSurah, scope, MAX_HALAQAH_QUESTIONS * 2).forEach(add);
  }
  return picked;
}
