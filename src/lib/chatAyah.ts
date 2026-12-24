/**
 * A verse in the chat. The message holds two numbers (api/_lib/chatContent.ts); its words come from the
 * Mushaf of this device, so they are never the ones a sender typed.
 */
import { toast } from '../contexts/AppContext';
import { getPageNumber } from '../services/PageRepository';
import { getAyahText } from '../services/AyahSelectionService';
import { SURAH_AYAHS, readAyahRef, surahName, type AyahRef } from '../../api/_lib/chatContent';
import { ALL_QURAN_SURAHS } from '../../api/_lib/quranScope';
import { normalizeArabicText } from '../utils/arabic';
import { inRoom, leaveChat } from './chatChallenge';

export { SURAH_AYAHS, readAyahRef, surahName, type AyahRef };

/** The words of the verse, or '' when there is no such verse. */
export const ayahWords = (ref: AyahRef): string => (readAyahRef(ref) ? getAyahText(ref.surah, ref.ayah) : '');

/** For the clipboard: the verse and where it is. */
export const ayahToCopy = (ref: AyahRef): string => `${ayahWords(ref)}\n(سورة ${surahName(ref.surah)}: ${ref.ayah})`;

const plain = (text: string) => normalizeArabicText(text).replace(/^سوره\s+/, '').trim();
/** By name (any spelling of the hamza and the ta) or by number. */
export function findSurahs(query: string): { id: number; name: string }[] {
  // The normalizing takes digits out, so a number is read before it
  const number = toDigits(query).trim();
  if (/^\d+$/.test(number)) return ALL_QURAN_SURAHS.filter((s) => String(s.id).startsWith(String(Number(number))));
  const wanted = plain(query);
  if (!wanted) return query.trim() ? [] : ALL_QURAN_SURAHS;
  return ALL_QURAN_SURAHS.filter((s) => plain(s.name).includes(wanted));
}

/** ٢٥٥ and ۲۵۵ as 255. */
export const toDigits = (text: string): string =>
  text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) & 0xf));

/** The page of the verse, by the app's own way to a page; then the verse is chosen on it, as by a tap. */
export function openAyah(app: any, value: AyahRef): void {
  const ref = readAyahRef(value);
  if (!ref) return;
  if (inRoom(app)) { toast.error('اخرج من غرفتك الحالية أولاً'); return; }
  leaveChat(app);
  app.openWird(getPageNumber(ref.surah, ref.ayah));
  // Changing the page takes the choice off, so it comes after that
  setTimeout(() => app.setSelectedAyah(ref), 60);
}
