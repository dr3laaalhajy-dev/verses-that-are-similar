import { islamicCategoriesData, islamicCategoriesList } from '../data/islamicCategories';
import { quizQuestions } from '../data/quizQuestionsData';
import { shuffled as shuffleList } from '../lib/shuffle';

export const CATEGORY_NAME_TO_ID: Record<string, string> = {
  'العقيدة': 'akida',
  'العقيدة الإسلامية': 'akida',
  'الفقه': 'figh',
  'الفقه الإسلامي': 'figh',
  'الحديث': 'hadith',
  'الحديث الشريف': 'hadith',
  'التفسير': 'tafseer',
  'تفسير القرآن': 'tafseer',
  'التاريخ': 'history',
  'التاريخ الإسلامي': 'history',
  'اللغة العربية': 'arabia',
  'علوم اللغة العربية': 'arabia',
  'السيرة': 'seerah',
  'السيرة النبوية': 'seerah',
  'السيرة النبوية الشريفة': 'seerah',
  'عامة': 'general',
  'أسئلة عامة': 'general',
  'القرآن وعلومه': 'tafseer'
};

export const normalizeCategoryId = (cat: string): string => {
  if (!cat) return 'akida';
  const trimmed = cat.trim();
  return CATEGORY_NAME_TO_ID[trimmed] || trimmed;
};

/**
 * Splits `total` questions over `parts` topics: the sum is exactly `total`, no part is below 0,
 * and parts differ by at most 1 (the first ones get the remainder).
 */
export function splitQuestionCount(total: number, parts: number): number[] {
  const n = Math.max(0, Math.floor(parts));
  const t = Math.max(0, Math.floor(Number(total) || 0));
  if (n === 0) return [];
  const base = Math.floor(t / n);
  const extra = t % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface RoomCustomChallenge {
  id: number;
  keyword: string;
  verseText: string;
  text: string;
  type: string;
  options: Array<{ text: string; isCorrect: boolean }>;
  correctText: string;
  /** Stable key for the "last seen" history: category/topic/level#n. */
  sourceKey?: string;
}

type PoolQuestion = { question: string; options: string[]; answer: string; sourceKey?: string };
/** Picks `count` of `pool`; the default is a fair random pick. */
export type RoomQuestionPicker = (pool: PoolQuestion[], count: number) => PoolQuestion[];
const randomPick: RoomQuestionPicker = (pool, count) => shuffleList(pool).slice(0, count);

/** Questions of the general / seerah list, keyed by their place in quizQuestions. */
const keyedQuiz = (qs: typeof quizQuestions): PoolQuestion[] =>
  qs.map(q => ({ ...q, sourceKey: `${q.category || 'general'}/all/${q.difficulty}#${quizQuestions.indexOf(q)}` }));
/** Questions of one topic level, keyed category/topic/level#n. */
const keyedTopic = (catId: string, topic: { name: string; slug?: string }, lvl: number, qs: PoolQuestion[] = []): PoolQuestion[] =>
  qs.map((q, i) => ({ ...q, sourceKey: `${catId}/${topic.slug || topic.name}/${lvl}#${i}` }));

export function getRandomIslamicRoomQuestions(
  categoriesInput: string[] | string,
  levelsInput: (1 | 2 | 3)[] | (1 | 2 | 3) | number[] | number,
  topicsInput: string[] | string,
  count: number,
  pick: RoomQuestionPicker = randomPick
): RoomCustomChallenge[] {
  const rawCategories = Array.isArray(categoriesInput)
    ? (categoriesInput.length > 0 ? categoriesInput : ['akida'])
    : [categoriesInput || 'akida'];
  const categories = rawCategories.map(normalizeCategoryId);

  const levelsRaw = Array.isArray(levelsInput)
    ? (levelsInput.length > 0 ? levelsInput : [1, 2, 3])
    : [levelsInput || 1];
  const levels = levelsRaw.map(Number) as (1 | 2 | 3)[];

  const topics = Array.isArray(topicsInput)
    ? (topicsInput.length > 0 ? topicsInput : ['all'])
    : [topicsInput || 'all'];

  let pool: PoolQuestion[] = [];

  for (const categoryId of categories) {
    if (categoryId === 'general') {
      for (const lvl of levels) {
        const diff = lvl === 1 ? 'easy' : 'hard';
        const qs = quizQuestions.filter(q => (q.category || 'general') === 'general' && q.difficulty === diff);
        pool.push(...keyedQuiz(qs));
      }
    } else if (categoryId === 'seerah') {
      const qs = quizQuestions.filter(q => q.category === 'seerah');
      pool.push(...keyedQuiz(qs));
    } else if (islamicCategoriesData[categoryId]) {
      const cat = islamicCategoriesData[categoryId];
      cat.topics.forEach(t => {
        if (topics.length > 0 && !topics.includes('all') && !topics.includes(t.name)) return;
        for (const lvl of levels) {
          const levelQuestions = t.levels[lvl as (1 | 2 | 3)] || [];
          pool.push(...keyedTopic(categoryId, t, lvl, levelQuestions));
        }
      });
    }
  }

  // Fallback if pool is empty
  if (pool.length === 0) {
    pool = keyedQuiz(quizQuestions);
  }

  // Deduplicate questions by question text
  const seen = new Set<string>();
  const uniquePool = pool.filter(q => {
    if (seen.has(q.question)) return false;
    seen.add(q.question);
    return true;
  });

  // Shuffle pool randomly
  const selected = pick(uniquePool, Math.max(1, count));

  return selected.map((q, idx) => ({
    id: 990000 + idx,
    keyword: q.question,
    verseText: q.question,
    text: q.question,
    type: 'COMPLETION',
    options: q.options.map(opt => ({
      text: opt,
      isCorrect: opt === q.answer
    })),
    correctText: q.answer,
    sourceKey: q.sourceKey
  }));
}

export function getIslamicTopicAvailableCount(
  topicName: string,
  categoryId?: string,
  levels: (1 | 2 | 3)[] = [1, 2, 3]
): number {
  if (topicName === 'seerah' || categoryId === 'seerah') {
    return quizQuestions.filter(q => q.category === 'seerah').length;
  }
  if (topicName === 'general' || categoryId === 'general') {
    return quizQuestions.filter(q => (q.category || 'general') === 'general').length;
  }
  
  if (categoryId && islamicCategoriesData[categoryId]) {
    const cat = islamicCategoriesData[categoryId];
    const topic = cat.topics.find(t => t.name === topicName || t.slug === topicName);
    if (topic) {
      let count = 0;
      levels.forEach(lvl => {
        count += (topic.levels[lvl] || []).length;
      });
      return count;
    }
  }

  // Fallback: search across all categories
  for (const cat of Object.values(islamicCategoriesData)) {
    const topic = cat.topics.find(t => t.name === topicName || t.slug === topicName);
    if (topic) {
      let count = 0;
      levels.forEach(lvl => {
        count += (topic.levels[lvl] || []).length;
      });
      return count;
    }
  }

  return 0;
}

export function getTotalIslamicAvailableCount(
  categoriesInput: string[],
  levels: (1 | 2 | 3)[] = [1, 2, 3],
  topics: string[] = ['all']
): number {
  const categories = (categoriesInput || []).map(normalizeCategoryId);
  if (topics.includes('all')) {
    let total = 0;
    categories.forEach(catId => {
      if (catId === 'seerah') {
        total += quizQuestions.filter(q => q.category === 'seerah').length;
      } else if (catId === 'general') {
        total += quizQuestions.filter(q => (q.category || 'general') === 'general').length;
      } else if (islamicCategoriesData[catId]) {
        islamicCategoriesData[catId].topics.forEach(t => {
          levels.forEach(lvl => {
            total += (t.levels[lvl] || []).length;
          });
        });
      }
    });
    return total;
  }

  let total = 0;
  topics.forEach(tName => {
    total += getIslamicTopicAvailableCount(tName, undefined, levels);
  });
  return total;
}

export function getTargetedIslamicQuestions(
  topicAllocations: Record<string, number | { count: number; categoryId?: string }>,
  levels: (1 | 2 | 3)[] = [1, 2, 3],
  categoriesInput: string[] = ['akida'],
  pick: RoomQuestionPicker = randomPick
): RoomCustomChallenge[] {
  const categories = (categoriesInput || []).map(normalizeCategoryId);
  const result: RoomCustomChallenge[] = [];

  for (const [topicName, val] of Object.entries(topicAllocations)) {
    const reqCount = typeof val === 'number' ? val : val?.count || 0;
    const catId = typeof val === 'number' ? undefined : (val?.categoryId ? normalizeCategoryId(val.categoryId) : undefined);
    if (reqCount <= 0) continue;

    if (topicName === 'all') {
      const allQs = getRandomIslamicRoomQuestions(categories, levels, ['all'], reqCount, pick);
      result.push(...allQs);
      continue;
    }

    let pool: PoolQuestion[] = [];

    if (topicName === 'seerah' || catId === 'seerah') {
      pool = keyedQuiz(quizQuestions.filter(q => q.category === 'seerah'));
    } else if (topicName === 'general' || catId === 'general') {
      pool = keyedQuiz(quizQuestions.filter(q => (q.category || 'general') === 'general'));
    } else {
      let found = false;
      if (catId && islamicCategoriesData[catId]) {
        const cat = islamicCategoriesData[catId];
        const topic = cat.topics.find(t => t.name === topicName || t.slug === topicName);
        if (topic) {
          levels.forEach(lvl => pool.push(...keyedTopic(catId, topic, lvl, topic.levels[lvl])));
          found = true;
        }
      }
      if (!found) {
        for (const [otherCatId, cat] of Object.entries(islamicCategoriesData)) {
          const topic = cat.topics.find(t => t.name === topicName || t.slug === topicName);
          if (topic) {
            levels.forEach(lvl => pool.push(...keyedTopic(otherCatId, topic, lvl, topic.levels[lvl])));
            break;
          }
        }
      }
    }

    const picked = pick(pool, reqCount);
    picked.forEach(q => {
      result.push({
        id: 990000 + result.length,
        keyword: q.question,
        verseText: q.question,
        text: q.question,
        type: 'COMPLETION',
        options: q.options.map(opt => ({
          text: opt,
          isCorrect: opt === q.answer
        })),
        correctText: q.answer,
        sourceKey: q.sourceKey
      });
    });
  }

  return result;
}
