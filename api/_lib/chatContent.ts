/**
 * What a message between friends is: a text, a verse, and whether it was forwarded. One copy, for the
 * server (chat.ts) and the app (src/lib/chatAyah.ts).
 *
 * The kind is kept inside the encrypted text, so the database needs no column for it and cannot tell a
 * verse from a word:
 *
 *   <text>                      an ordinary message, as always
 *   \u0001m1;f\u0001<text>      forwarded
 *   \u0001m1;a=2:255\u0001      a verse: only the two numbers, never its words
 *   \u0001m1;f;a=2:255\u0001    a forwarded verse
 *   \u0001m1;g=255\u0001        a page of the Mushaf: only its number. Forwarded: \u0001m1;f;g=255\u0001
 *   \u0001m1;c=<uuid>\u0001     a challenge card: only its number (roomCards.ts). Never forwarded
 *   \u0001m1;i=<uuid>:640x480\u0001   an image: its number and its size (chatImages.ts). Never forwarded
 *   \u0001m1;v=<uuid>:w:12340:<40 of 0-f>\u0001   a voice message: its number, w for WebM or m for MP4, its length in ms, and the heights
 *                               of its 40 bars (chatVoice.ts). Never forwarded
 *   \u0001m1;x\u0001           an image an admin deleted after a report: takes the place of the line above (chatImageAdmin.ts)
 *   \u0001m1;p\u0001<lines>      a poll of a group: the question, then each option, one line each (groupPolls.ts). Never forwarded
 *
 * A player cannot write one of these: cleanChatBody takes the control characters out of every text.
 * The answers of the server never hold this form. They hold `body`, always words to read, and beside it
 * `ayah`, `page`, `forwarded`, `card` and `poll`: an older app does not know these and shows the words.
 */
import { ALL_QURAN_SURAHS } from './quranScope.js';

export interface AyahRef { surah: number; ayah: number }
/** Its words only. The votes and the date are in the database (SQL 49). */
/** quiz: a question with a right answer. Which one is right is never here: the server says it after the answer. */
export interface PollText { question: string; options: string[]; quiz?: true }
export interface ImageRef { id: string; width: number; height: number }
/** What is shown of a recording before any of it is downloaded. bars: 40 heights, each 0 to f. For the eye only. */
export interface VoiceShape { kind: 'webm' | 'mp4'; ms: number; bars: string }
export interface VoiceRef extends VoiceShape { id: string }
export interface ChatContent { text: string; ayah?: AyahRef; page?: number; forwarded?: boolean; card?: string; poll?: PollText; image?: ImageRef; voice?: VoiceRef; /** There was an image, or a recording, and an admin deleted it. */ imageRemoved?: true; voiceRemoved?: true }

/** Friends in one chat-forward. */
export const CHAT_FORWARD_MAX = 5;

/** How many verses each surah has, 1 to 114. */
export const SURAH_AYAHS: readonly number[] = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69,
  60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11,
  11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19,
  5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

const isVerse = (surah: unknown, ayah: unknown): boolean =>
  Number.isInteger(surah) && Number.isInteger(ayah) && (ayah as number) >= 1 && (ayah as number) <= (SURAH_AYAHS[(surah as number) - 1] ?? 0);

/** A verse that exists, or null. Numbers only: "2" is refused. */
export function readAyahRef(value: unknown): AyahRef | null {
  const { surah, ayah } = (value ?? {}) as Partial<AyahRef>;
  return isVerse(surah, ayah) ? { surah: surah!, ayah: ayah! } : null;
}

export const surahName = (surah: number): string => ALL_QURAN_SURAHS[surah - 1]?.name ?? '';
/** The verse in words: for an older app, the list, the search, and a report. */
export const ayahLabel = ({ surah, ayah }: AyahRef): string => `آية سورة ${surahName(surah)} رقم ${ayah}`;

export const MUSHAF_PAGES = 604;
/** A page that exists, or null. A number only: "2" is refused. */
export const readPageRef = (value: unknown): number | null => (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MUSHAF_PAGES ? value as number : null);
export const pageLabel = (page: number): string => `صفحة ${page} من المصحف`;

/** A card in words. */
export const CARD_LABEL = 'دعوة إلى تحدٍّ جماعي';
/** What forwarding one answers. */
export const CARD_NOT_FORWARDED = { code: 'CARD_NOT_FORWARDED', error: 'لا يمكن إعادة توجيه بطاقة التحدي' } as const;

/** An image in words: for an older app, the list, a reply and a report. */
export const IMAGE_LABEL = 'صورة';
/** In its place for both sides, once an admin deleted it. It does not say who. */
export const IMAGE_REMOVED_LABEL = 'تم حذف الصورة';
export const IMAGE_NOT_FORWARDED = { code: 'IMAGE_NOT_FORWARDED', error: 'لا يمكن إعادة توجيه الصور' } as const;

/** A voice message in words, in the same places. */
export const VOICE_LABEL = 'رسالة صوتية';
/** In its place for both sides, as for an image. */
export const VOICE_REMOVED_LABEL = 'تم حذف الرسالة الصوتية';
export const VOICE_NOT_FORWARDED = { code: 'VOICE_NOT_FORWARDED', error: 'لا يمكن إعادة توجيه الرسائل الصوتية' } as const;
export const VOICE_BARS = 40;
export const readBars = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) ? value : null);
/** For the app: all but its number, which no answer holds. */
export const shownVoice = ({ voice, voiceRemoved }: Pick<ChatContent, 'voice' | 'voiceRemoved'>): { voice?: VoiceShape; voiceRemoved?: true } =>
  (voice ? { voice: { kind: voice.kind, ms: voice.ms, bars: voice.bars } } : voiceRemoved ? { voiceRemoved } : {});

export const POLL_QUESTION_MAX = 200;
export const POLL_OPTION_MAX = 80;
export const POLL_OPTIONS_MIN = 2;
export const POLL_OPTIONS_MAX = 6;
/** How long it is open, in seconds: up to a week, or null for no end. */
export const POLL_SECONDS_MIN = 5;
export const POLL_SECONDS_MAX = 604_800;
/** The question and an option are one line each. */
export const pollLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
/** Two options that look the same are the same. */
export const samePollOption = (a: string, b: string): boolean => a.normalize('NFC').replace(/\p{Cf}/gu, '') === b.normalize('NFC').replace(/\p{Cf}/gu, '');
/** A poll, or a question with a right answer, in words. */
export const pollLabel = ({ question, options, quiz }: PollText): string => `${quiz ? 'سؤال' : 'استطلاع'}: ${question}\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
export const POLL_NOT_FORWARDED = { code: 'POLL_NOT_FORWARDED', error: 'لا يمكن إعادة توجيه الاستطلاع' } as const;

const MARK = '\u0001';
const FORM = /^\u0001m1(;f)?(?:;a=([1-9]\d{0,2}):([1-9]\d{0,2})|;g=([1-9]\d{0,2}))?\u0001([\s\S]*)$/;
/** p: a poll. q: a question with a right answer, which is not in the text (SQL 51). */
const POLL_FORM = /^\u0001m1;([pq])\u0001([^\u0001]+)$/;
const CARD_FORM = /^\u0001m1;c=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\u0001$/;
const REMOVED_FORM = `${MARK}m1;x${MARK}`;
const VOICE_REMOVED_FORM = `${MARK}m1;xv${MARK}`;
const IMAGE_FORM = /^\u0001m1;i=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):([1-9]\d{0,3})x([1-9]\d{0,3})\u0001$/;
const VOICE_FORM = /^\u0001m1;v=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):([wm]):([1-9]\d{2,4}):([0-9a-f]{40})\u0001$/;

/** What is encrypted and saved. */
export function packContent({ text, ayah, page, forwarded, card, poll, image, imageRemoved, voice, voiceRemoved }: ChatContent): string {
  if (imageRemoved) return REMOVED_FORM;
  if (voiceRemoved) return VOICE_REMOVED_FORM;
  if (image) return `${MARK}m1;i=${image.id}:${image.width}x${image.height}${MARK}`;
  if (voice) return `${MARK}m1;v=${voice.id}:${voice.kind === 'webm' ? 'w' : 'm'}:${voice.ms}:${voice.bars}${MARK}`;
  if (poll) return `${MARK}m1;${poll.quiz ? 'q' : 'p'}${MARK}${[poll.question, ...poll.options].join('\n')}`;
  if (card) return `${MARK}m1;c=${card}${MARK}`;
  if (!ayah && !page && !forwarded) return text;
  return `${MARK}m1${forwarded ? ';f' : ''}${ayah ? `;a=${ayah.surah}:${ayah.ayah}` : page ? `;g=${page}` : ''}${MARK}${ayah || page ? '' : text}`;
}

/** The opened text of a message. null: it has the mark but not the form (never written by this version). */
export function readContent(opened: string): ChatContent | null {
  if (!opened.startsWith(MARK)) return { text: opened };
  if (opened === REMOVED_FORM) return { text: IMAGE_REMOVED_LABEL, imageRemoved: true };
  if (opened === VOICE_REMOVED_FORM) return { text: VOICE_REMOVED_LABEL, voiceRemoved: true };
  const card = CARD_FORM.exec(opened)?.[1];
  if (card) return { text: CARD_LABEL, card };
  const [, id, width, height] = IMAGE_FORM.exec(opened) ?? [];
  if (id) return { text: IMAGE_LABEL, image: { id, width: Number(width), height: Number(height) } };
  const [, sound, kind, ms, bars] = VOICE_FORM.exec(opened) ?? [];
  if (sound) return { text: VOICE_LABEL, voice: { id: sound, kind: kind === 'w' ? 'webm' : 'mp4', ms: Number(ms), bars } };
  const [, form, words] = POLL_FORM.exec(opened) ?? [];
  if (words) {
    const lines = words.split('\n');
    const [question, ...options] = lines;
    if (options.length < POLL_OPTIONS_MIN || options.length > POLL_OPTIONS_MAX || lines.includes('')) return null;
    const poll: PollText = { question, options, ...(form === 'q' ? { quiz: true as const } : {}) };
    return { text: pollLabel(poll), poll };
  }
  const [, forwarded, surah, ayah, leaf, text] = FORM.exec(opened) ?? [];
  if (text === undefined || (!forwarded && !surah && !leaf)) return null;
  const flag = forwarded ? { forwarded: true } : {};
  if (leaf) {
    const page = readPageRef(Number(leaf));
    return page && !text ? { text: pageLabel(page), page, ...flag } : null;
  }
  if (!surah) return text ? { text, ...flag } : null;
  const ref = readAyahRef({ surah: Number(surah), ayah: Number(ayah) });
  return ref && !text ? { text: ayahLabel(ref), ayah: ref, ...flag } : null;
}
