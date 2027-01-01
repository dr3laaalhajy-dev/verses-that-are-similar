/** The search of "المساعدة": one question over the answers, the videos and the guide. Pure. */
import type { GuideTopic } from '../content/guide/types';
import type { HelpQuestion } from '../content/help/questions';
import type { HelpVideo } from '../content/help/videos';
import { normalizeArabicWords } from '../utils/normalizeArabic';

export interface HelpAnswer { id: string; title: string; lines: string[]; from?: string }
export interface HelpFound { videos: HelpVideo[]; answers: HelpAnswer[] }

/** Words that say nothing about what is asked. */
const EMPTY_WORDS = new Set(['كيف', 'لماذا', 'ليش', 'شلون', 'هل', 'ما', 'ماذا', 'في', 'من', 'على', 'عن', 'الي', 'لا', 'لم', 'انا']);
/** "الرسالة" and "رسالة" are one. */
const bare = (word: string) => (word.length > 4 && word.startsWith('ال') ? word.slice(2) : word);
/** "رسالتي" finds "رسالة": the end of a longer word may differ. */
const stem = (word: string) => (word.length > 4 || /^...[هي]$/.test(word) ? word.slice(0, -1) : word);
const plain = (text: string) => normalizeArabicWords(text).join(' ');

export function helpWords(asked: string): string[] {
  const words = normalizeArabicWords(asked);
  const said = words.filter((w) => !EMPTY_WORDS.has(w));
  return (said.length ? said : words).map(bare).map(stem);
}

/** null: nothing is asked. Every word must be there; what has them in its title comes first. */
export function searchHelp(asked: string, all: { questions: readonly HelpQuestion[]; videos: readonly HelpVideo[]; topics: readonly GuideTopic[] }): HelpFound | null {
  const words = helpWords(asked);
  if (!words.length) return null;
  const has = (text: string) => { const t = plain(text); return words.every((w) => t.includes(w)); };
  const answers: HelpAnswer[] = [
    ...all.questions.map((q) => ({ id: q.id, title: q.question, lines: [q.answer] })),
    ...all.topics.flatMap((t) => t.sections.map((s) => ({ id: `${t.id}-${s.id}`, title: s.title, lines: s.items, from: t.title }))),
  ];
  const inTitle = answers.filter((a) => has(a.title));
  const inside = answers.filter((a) => !inTitle.includes(a) && has(`${a.title} ${a.lines.join(' ')}`));
  return { videos: all.videos.filter((v) => has(v.title)), answers: [...inTitle, ...inside].slice(0, 20) };
}
