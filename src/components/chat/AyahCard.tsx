import React, { useMemo } from 'react';
import { BookOpen, ChevronLeft } from 'lucide-react';
import { ayahWords, surahName, type AyahRef } from '../../lib/chatAyah';
import { renderQuranText } from '../../utils/quranUtils';

const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));

/** A verse as a card: its words are never cut. onOpen: undefined in the preview and while choosing messages. */
export const AyahCard: React.FC<{ ayah: AyahRef; onOpen?: () => void }> = ({ ayah, onOpen }) => {
  const words = useMemo(() => renderQuranText(ayahWords(ayah)), [ayah.surah, ayah.ayah]);
  const place = `سورة ${surahName(ayah.surah)}، الآية ${ayah.ayah}`;
  const inside = (
    <>
      <span className="px-4 py-2.5 flex items-center gap-2 text-right bg-[#f5f1e6] dark:bg-obsidian-800 border-b-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
        <BookOpen className="w-4 h-4 shrink-0 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-[#064e3b] dark:text-holyEmerald-300">سورة {surahName(ayah.surah)}</span>
        <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#fdfbf7] dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-[11px] font-bold tabular-nums text-[#92400e] dark:text-regalGold-300">الآية {ayah.ayah}</span>
      </span>
      <span className="block px-4 sm:px-6 pt-4 pb-5 font-quran text-[22px] sm:text-[24px] leading-[2.15] text-center text-balance [overflow-wrap:anywhere]">
        {words}{'\u00a0'}<span aria-hidden="true" className="whitespace-nowrap text-[0.85em] text-[#b45309] dark:text-regalGold-400">﴿{arabicDigits(ayah.ayah)}﴾</span>
      </span>
      {onOpen && (
        <span className="px-4 min-h-11 flex items-center justify-center gap-1.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 text-xs font-bold text-[#065f46] dark:text-holyEmerald-300">
          <span>فتح في المصحف</span>
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      )}
    </>
  );
  const box = 'block w-full overflow-hidden rounded-[12px] bg-[#fdfbf7] dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 text-[#1c1917] dark:text-regalGold-100';
  return onOpen
    ? <button type="button" data-chat-ayah dir="rtl" onClick={onOpen} aria-label={`${place}. فتح في المصحف`} className={`${box} cursor-pointer active:opacity-90 transition-opacity`}>{inside}</button>
    : <div data-chat-ayah dir="rtl" role="group" aria-label={place} className={box}>{inside}</div>;
};
