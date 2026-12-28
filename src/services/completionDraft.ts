/**
 * Importing "complete the verse" questions: the admin pastes numbers (surah, verse, cut, level), and
 * the text comes from the mushaf in the app. The pasted text is read as JSON only, and never as words.
 */
import { ALL_QURAN_SURAHS, getJuzForVerse } from './JuzRepository';
import { quranData } from './QuranRepository';
import { continuesInMushaf } from './completionBank';
import { generateTieredCompletionDistractors, splitAyahAtWordIndex, suggestSmartAyahSplitIndex } from './completionHelpers';
import { askedVerses, questionWithStart, savedTexts, takenStartMessage, wordsOfVerse } from './completionVerses';
import { MAX_IMPORT, optionsProblem } from '../../api/_lib/completionImport';
import { shuffled } from '../lib/shuffle';

export { MAX_IMPORT };
const MAX_LETTERS = 20_000;
/** An answer longer than this is not selected for saving until the admin moves the cut. */
export const LONG_ANSWER = 12;
export const LEVELS = [['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'صعب']] as const;
export type Level = (typeof LEVELS)[number][0];

export const IMPORT_PROMPT = `اختر آيات تصلح لأسئلة "أكمل الآية".
النطاق: سورة البقرة (رقم 2)، الآيات من 1 إلى 16. العدد: 10 أسئلة.

أعطني JSON فقط، بلا أي شرح، بهذا الشكل تماماً:
{"version":1,"questions":[{"surah":2,"ayah":3,"level":"easy"}]}

القواعد:
- الحقل surah رقم السورة (1 إلى 114)، وayah رقم الآية داخل السورة بترقيم مصحف المدينة (حفص).
- الحقل level واحد من: easy للمشهورة، medium للمتوسطة، hard للمتشابهة.
- لا تكتب نص أي آية ولا جزءاً منها، ولا أي حقل آخر.
- لا تكرر الآية نفسها، ولا تخرج عن النطاق.
- تجنب الآيات التي تقل عن 4 كلمات.
- تجنب الآيات التي تزيد عن 20 كلمة.
- إن كانت الآيات المناسبة أقل من العدد المطلوب، فأعطني الموجود فقط.`;

export interface Draft {
  id: string;
  surahId: number;
  surah: string;
  verse: number;
  juz: number;
  text: string;
  cut: number;
  level: Level;
  /** The three wrong options; an empty one was not found. */
  wrong: string[];
  /** What the admin should know, which does not stop the saving. */
  notes: string[];
}
export interface Refused { where: string; reason: string }

const FIELDS = ['surah', 'ayah', 'cut', 'level'];

/** Reads the pasted text. `error`: nothing can be read from it. Each refused question has its reason. */
export function readImport(text: string, challenges: any[]): { drafts: Draft[]; refused: Refused[] } | { error: string } {
  if (text.length > MAX_LETTERS) return { error: 'النص أطول من المسموح (20 ألف حرف)' };
  // Many assistants put the code between ``` marks
  const code = text.trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '');
  if (!code) return { error: 'الصق الكود أولاً' };
  let data: any;
  try {
    data = JSON.parse(code);
  } catch {
    return { error: 'هذا ليس كوداً صحيحاً. انسخ الكود وحده كاملاً، من أول قوس إلى آخر قوس' };
  }
  if (!data || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.questions)) {
    return { error: 'شكل الكود غير صحيح. يجب أن يكون فيه version يساوي 1 وقائمة questions' };
  }
  if (Object.keys(data).some((k) => k !== 'version' && k !== 'questions')) return { error: 'في الكود حقل غير version وquestions' };
  if (!data.questions.length) return { error: 'لا توجد أسئلة في الكود' };
  if (data.questions.length > MAX_IMPORT) return { error: `في الكود ${data.questions.length} سؤالاً، والحد ${MAX_IMPORT} في المرة` };

  const drafts: Draft[] = [];
  const refused: Refused[] = [];
  const asked = new Map<number, Set<number>>();
  const saved = savedTexts(challenges);
  const here = new Map<string, Draft>();
  data.questions.forEach((q: any, i: number) => {
    let where = `السؤال ${i + 1} في الكود`;
    const refuse = (reason: string) => { refused.push({ where, reason }); };
    if (!q || typeof q !== 'object' || Array.isArray(q)) return refuse('ليس سؤالاً');
    const meta = Number.isInteger(q.surah) ? ALL_QURAN_SURAHS[q.surah - 1] : undefined;
    if (!meta) return refuse('رقم السورة غير صحيح. الأرقام من 1 إلى 114');
    const verses = quranData[meta.id - 1].verses;
    if (!Number.isInteger(q.ayah) || !verses[q.ayah - 1]) return refuse(`رقم الآية غير صحيح. سورة ${meta.name} فيها ${verses.length} آية`);
    where = `سورة ${meta.name}، الآية ${q.ayah}`;
    const extra = Object.keys(q).filter((k) => !FIELDS.includes(k));
    if (extra.length) return refuse(`فيه حقل غير مسموح: ${extra.join('، ').slice(0, 60)}`);

    const text = String(verses[q.ayah - 1].text).trim();
    const count = text.split(/\s+/).length;
    if (count < 2) return refuse('كلمة واحدة، لا يمكن قصها');
    const words = wordsOfVerse(text);
    const twin = here.get(words);
    if (twin) return refuse(twin.surahId === meta.id && twin.verse === q.ayah ? 'مكررة في الكود' : `نصها مثل سورة ${twin.surah}، الآية ${twin.verse} في الكود نفسه`);
    if (!asked.has(meta.id)) asked.set(meta.id, askedVerses(meta.id, challenges));
    const other = saved.get(words);
    if (asked.get(meta.id)!.has(q.ayah)) {
      return refuse(other?.surahId === meta.id && other.verse !== q.ayah ? `لنصها سؤال محفوظ على الآية ${other.verse} من السورة نفسها` : 'لها سؤال محفوظ');
    }
    if (other) return refuse(`لنصها سؤال محفوظ على سورة ${other.surah}، الآية ${other.verse}`);

    const notes: string[] = [];
    const cutFits = Number.isInteger(q.cut) && q.cut >= 1 && q.cut < count;
    if (q.cut !== undefined && !cutFits) notes.push('مكان القص في الكود خارج الآية، فاستعمل التطبيق القص المقترح. راجعه');
    const level = LEVELS.find(([l]) => l === q.level)?.[0];
    if (q.level !== undefined && !level) notes.push('المستوى في الكود غير معروف، فصار متوسطاً');
    const draft: Draft = {
      id: `${meta.id}:${q.ayah}`, surahId: meta.id, surah: meta.name, verse: q.ayah, juz: getJuzForVerse(meta.id, q.ayah)!,
      text, cut: cutFits ? q.cut : suggestSmartAyahSplitIndex(text), level: level ?? 'medium', wrong: ['', '', ''], notes,
    };
    here.set(words, draft);
    drafts.push(draft);
  });
  return { drafts, refused };
}

export const partsOf = (d: Draft) => splitAyahAtWordIndex(d.text, d.cut);
const answerWords = (d: Draft) => d.text.split(/\s+/).length - d.cut;

/** Three wrong options from the same generator as one question. About half a second. */
export function wrongOptionsFor(d: Draft, challenges: any[], before: string[] = []): string[] {
  const { keyword, correctText } = partsOf(d);
  const found = generateTieredCompletionDistractors({
    keyword, correctText, dbChallenges: challenges, excludeTexts: before.filter(Boolean), count: 3,
    selectedAyahMeta: { surah: d.surah, surahId: d.surahId, verseNumber: d.verse },
  }).map((o) => o.text);
  return [0, 1, 2].map((i) => found[i] ?? '');
}

/** What must be corrected before this question can be saved. `others`: the rest that will be saved with it. */
export function draftProblems(d: Draft, challenges: any[], others: Draft[]): string[] {
  const { keyword, correctText } = partsOf(d);
  const problems: string[] = [];
  if (answerWords(d) > LONG_ANSWER) problems.push(`التكملة ${answerWords(d)} كلمة، والحد ${LONG_ANSWER}. غيّر مكان القص`);
  const missing = d.wrong.filter((w) => !w.trim()).length;
  if (missing) problems.push(missing === 1 ? 'ينقصه خيار خاطئ. اكتبه أو غيّر مكان القص' : `تنقصه ${missing} خيارات خاطئة. اكتبها أو غيّر مكان القص`);
  else {
    const problem = optionsProblem([correctText, ...d.wrong], correctText);
    if (problem) problems.push(problem);
  }
  const taken = questionWithStart(keyword, challenges);
  if (taken) problems.push(takenStartMessage(taken).replace(' ثم احفظ', ''));
  const twin = others.find((o) => o.id !== d.id && partsOf(o).keyword === keyword);
  if (twin) problems.push(`بدايته مثل سورة ${twin.surah}، الآية ${twin.verse} هنا. غيّر مكان القص في أحدهما`);
  return problems;
}

/** The wrong options that may be right too: the mushaf goes on with these letters after the same start. */
export const alsoRight = (d: Draft): string[] => d.wrong.filter((w) => w.trim() && continuesInMushaf(partsOf(d).keyword, w));

/** What is sent to the server. */
export function toSave(d: Draft) {
  const { keyword, correctText } = partsOf(d);
  return {
    surah_id: d.surahId, verse_number: d.verse, level: d.level, keyword, correctText,
    options: shuffled([{ text: correctText, isCorrect: true }, ...d.wrong.map((w) => ({ text: w.trim(), isCorrect: false }))]),
  };
}
