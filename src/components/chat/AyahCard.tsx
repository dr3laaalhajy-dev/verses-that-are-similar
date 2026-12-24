import React, { useMemo } from 'react';
import { BookOpen, ChevronLeft } from 'lucide-react';
import { ayahWords, surahName, type AyahRef } from '../../lib/chatAyah';
import type { ChatTheme } from '../../lib/chatStore';
import { renderQuranText } from '../../utils/quranUtils';

const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));

/**
 * A verse: where it is in one line, then its words, never cut. The box around it is the one of the bubble
 * or of the chooser. onOpen: undefined in the preview and while choosing messages.
 */
export const AyahCard: React.FC<{ ayah: AyahRef; theme?: ChatTheme; onOpen?: () => void }> = ({ ayah, theme = 'mint', onOpen }) => {
  const words = useMemo(() => renderQuranText(ayahWords(ayah)), [ayah.surah, ayah.ayah]);
  const place = `سورة ${surahName(ayah.surah)}، الآية ${ayah.ayah}`;
  const font = 'mt-1 block font-quran text-[17px] sm:text-[18px] leading-[1.9] [overflow-wrap:anywhere]';
  const inside = theme === 'sand' ? (
    <span className="block pr-2.5 border-r-[3px] border-[#c9a24a] dark:border-regalGold-400 text-right">
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-[#7a4a0c] dark:text-regalGold-300">
        <span className="flex-1 min-w-0 truncate">{place}</span>
        {onOpen && <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />}
      </span>
      <span className={font}>{words}</span>
    </span>
  ) : (
    <>
      <span className="flex items-center gap-1.5 text-right text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">
        <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate">سورة {surahName(ayah.surah)}</span>
        {onOpen && <span className="shrink-0 flex items-center gap-0.5 text-[#92400e] dark:text-regalGold-300">المصحف<ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /></span>}
      </span>
      <span className={`${font} text-center text-balance`}>
        {words}{'\u00a0'}<span aria-hidden="true" className="whitespace-nowrap text-[0.85em] text-[#b45309] dark:text-regalGold-400">﴿{arabicDigits(ayah.ayah)}﴾</span>
      </span>
    </>
  );
  const box = 'block w-full min-h-11 text-[#1c1917] dark:text-regalGold-100';
  const look = { 'data-chat-ayah': theme, dir: 'rtl' };
  return onOpen
    ? <button type="button" {...look} onClick={onOpen} aria-label={`${place}. فتح في المصحف`} className={`${box} cursor-pointer active:opacity-80 transition-opacity`}>{inside}</button>
    : <div {...look} role="group" aria-label={place} className={box}>{inside}</div>;
};
