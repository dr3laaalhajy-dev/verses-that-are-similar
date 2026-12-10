import quranDataRaw from 'quran-json/dist/quran.json';
import { juzBoundaries } from './JuzRepository';
import { normalizeOptionText } from '../../api/_lib/optionMatch';
import { shuffled as shuffleList } from '../lib/shuffle';
const quranData = quranDataRaw as any[];

/**
 * How two "complete the verse" options are compared when generating them: without diacritics,
 * hamza forms, spaces (normalizeOptionText), Quranic stop marks and small signs, alif wasla, tatweel.
 * Two options with the same key look the same to the player.
 */
export const completionOptionKey = (text: string): string =>
  normalizeOptionText(String(text || '')
    .replace(/[\u06D6-\u06ED]/g, '')
    .replace(/\u0671/g, 'ا')
    .replace(/ـ/g, ''));

const getJuzForVerse = (surahId: number, verseNum: number): number => {
  for (const b of juzBoundaries) {
    if (
      (surahId > b.startSurah || (surahId === b.startSurah && verseNum >= b.startVerse)) &&
      (surahId < b.endSurah || (surahId === b.endSurah && verseNum <= b.endVerse))
    ) {
      return b.juz;
    }
  }
  return 1;
};

interface GeneratedChallenge {
  prompt: string;
  options: string[];
  correctIndex: number;
  verseSource: string;
  surah?: string;
  juz?: number;
  /** Stable key for the room "last seen" history. */
  sourceKey?: string;
}

/**
 * يولد تحديات "تكملة الآية" آلياً مع إمكانية التحديد بالأجزاء أو بسور معينة.
 */
export function generateCompletionChallenges(
  count: number = 20,
  filter?: { juzs?: number[]; surahs?: string[] }
): GeneratedChallenge[] {
  const commonStarts = [
    "يا أيها الذين آمنوا",
    "إن الذين آمنوا",
    "فاتقوا الله",
    "والذين كفروا",
    "إن الله لا يستحي",
    "إن الله يحب",
    "يا أيها الناس"
  ];

  const allVerses: any[] = [];
  quranData.forEach(surah => {
    // If specific surahs are specified
    if (filter?.surahs && filter.surahs.length > 0) {
      const match = filter.surahs.some(s => {
        const cleanS = s.replace(/^سورة\s+/, '').trim();
        return surah.name === cleanS || surah.name.replace(/[أإآ]/g, 'ا') === cleanS.replace(/[أإآ]/g, 'ا');
      });
      if (!match) return;
    }

    surah.verses.forEach((v: any) => {
      const juzNum = getJuzForVerse(surah.id, v.id);
      if (filter?.juzs && filter.juzs.length > 0 && filter.juzs.length < 30) {
        if (!filter.juzs.includes(juzNum)) return;
      }
      allVerses.push({ ...v, surahName: surah.name, surahId: surah.id, juzNum });
    });
  });

  const challenges: GeneratedChallenge[] = [];
  let selectedVerses = allVerses.filter(v => 
    commonStarts.some(start => v.text.startsWith(start)) && v.text.split(' ').length > 8
  );

  // If specific surahs or juzs are chosen and we have fewer matches, allow verses of length >= 6
  if ((filter?.surahs?.length || (filter?.juzs && filter.juzs.length < 30)) && selectedVerses.length < count) {
    const additional = allVerses.filter(v => 
      !selectedVerses.some(sv => sv.id === v.id && sv.surahId === v.surahId) && 
      v.text.split(' ').length >= 6
    );
    selectedVerses = [...selectedVerses, ...additional];
  }

  selectedVerses = shuffleList(selectedVerses).slice(0, count);

  selectedVerses.forEach(v => {
    const words = v.text.split(' ');
    // Split at roughly 70% of the verse
    const splitPoint = Math.floor(words.length * 0.7);
    const prompt = words.slice(0, splitPoint).join(' ') + ' ...';
    const correctText = words.slice(splitPoint).join(' ');

    // Generate Distractors: never the answer again, never the whole answer with something added,
    // never twice the same option (compared without diacritics / Quranic marks).
    const distractors: string[] = [];
    const seen = [completionOptionKey(correctText)];
    const answerKey = seen[0];
    const addDistractor = (d: string) => {
      const key = completionOptionKey(d);
      if (distractors.length >= 3 || !key || seen.includes(key) || key.includes(answerKey)) return;
      seen.push(key);
      distractors.push(d);
    };

    // 1. Missing word
    addDistractor(words.slice(splitPoint, words.length - 1).join(' '));

    // 2. Fake ending: the answer's last word replaced by a common ending
    const holyEndings = ["غفور رحيم", "عليم حكيم", "على كل شيء قدير", "بما تعملون بصير"];
    const randomEnding = holyEndings[Math.floor(Math.random() * holyEndings.length)];
    addDistractor([...correctText.split(' ').slice(0, -1), randomEnding.split(' ')[0]].join(' '));

    // 3. Similar start, different ending
    const identicalStart = allVerses.find(other => 
      other.id !== v.id && 
      other.text.startsWith(words.slice(0, 3).join(' ')) &&
      other.text.split(' ').length > splitPoint + 2
    );
    if (identicalStart) {
      const otherWords = identicalStart.text.split(' ');
      addDistractor(otherWords.slice(splitPoint).join(' '));
    }
    // Fallback: the answer jumbled
    addDistractor(correctText.split(' ').reverse().join(' '));
    // Still missing: the endings of other verses (never the answer, see addDistractor)
    for (let tries = 0; distractors.length < 3 && tries < 50; tries++) {
      const other = allVerses[Math.floor(Math.random() * allVerses.length)];
      const otherWords = String(other?.text || '').split(' ');
      addDistractor(otherWords.slice(Math.floor(otherWords.length * 0.7)).join(' '));
    }

    const options = [correctText, ...distractors];

    // Shuffle options and find new correct index
    const shuffled = options
      .map(value => ({ value, sort: Math.random() }))
      .sort((a, b) => a.sort - b.sort)
      .map(({ value }) => value);
    
    const correctIndex = shuffled.indexOf(correctText);

    challenges.push({
      prompt,
      options: shuffled,
      correctIndex,
      verseSource: `سورة ${v.surahName} - الجزء ${v.juzNum || 1} (آية ${v.id})`,
      surah: v.surahName,
      juz: v.juzNum || 1,
      sourceKey: `ayah:${v.surahId}:${v.id}`
    });
  });

  return challenges;
}

export interface GeneratedSurahChallenge {
  id: number;
  type: 'SURAH';
  keyword: string;
  verseText: string;
  text: string;
  correctText: string;
  surah: string;
  category: string;
  level: string;
  /** Stable key for the room "last seen" history. */
  sourceKey?: string;
  inRangeAnswers: Array<{ surah: string; juzText: string; verseText: string }>;
  outOfRangeAnswers: Array<{ surah: string; juzText: string; verseText: string }>;
  verses: Array<{
    id: string;
    number: number;
    surah_number: number;
    verse_number: number;
    text: string;
    surah: string;
    juz: number;
  }>;
}

/**
 * يولد تحديات "تحديد اسم السورة" ديناميكياً من آيات القرآن الكريم
 */
export function generateSurahChallenges(
  count: number = 20,
  filter?: { juzs?: number[]; surahs?: string[] }
): GeneratedSurahChallenge[] {
  const allVerses: any[] = [];
  quranData.forEach(surah => {
    if (filter?.surahs && filter.surahs.length > 0) {
      const match = filter.surahs.some(s => {
        const cleanS = s.replace(/^سورة\s+/, '').trim();
        return surah.name === cleanS || surah.name.replace(/[أإآ]/g, 'ا') === cleanS.replace(/[أإآ]/g, 'ا');
      });
      if (!match) return;
    }

    surah.verses.forEach((v: any) => {
      const juzNum = getJuzForVerse(surah.id, v.id);
      if (filter?.juzs && filter.juzs.length > 0 && filter.juzs.length < 30) {
        if (!filter.juzs.includes(juzNum)) return;
      }
      if (v.text && v.text.split(' ').length >= 4) {
        allVerses.push({ ...v, surahName: surah.name, surahId: surah.id, juzNum });
      }
    });
  });

  const shuffled = shuffleList(allVerses).slice(0, count);

  return shuffled.map((v, idx) => ({
    id: 85000 + idx,
    type: 'SURAH',
    keyword: v.text,
    verseText: v.text,
    text: v.text,
    correctText: JSON.stringify([v.surahName]),
    surah: v.surahName,
    category: `سورة ${v.surahName}`,
    level: 'medium',
    sourceKey: `ayah:${v.surahId}:${v.id}`,
    inRangeAnswers: [{ surah: v.surahName, juzText: `الجزء ${v.juzNum}`, verseText: v.text }],
    outOfRangeAnswers: [],
    verses: [{
      id: `gen-surah-${v.surahId}-${v.id}-${idx}`,
      number: v.id,
      surah_number: v.surahId,
      verse_number: v.id,
      text: v.text,
      surah: v.surahName,
      juz: v.juzNum
    }]
  }));
}

