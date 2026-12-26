import React, { useState } from 'react';
import { ChevronLeft, FileText } from 'lucide-react';
import { pageSurahs } from '../../lib/chatAyah';

/** Of the picture, for a width of 800: its place is kept before it comes. The first two pages are shorter. */
const heightOf = (page: number) => (page === 1 ? 836 : page === 2 ? 773 : 1294);

/** A page of the Mushaf: its number, then the page itself from this device. onOpen: undefined in the preview and while choosing messages. */
export const PageCard: React.FC<{ page: number; onOpen?: () => void }> = ({ page, onOpen }) => {
  const [failed, setFailed] = useState<number | null>(null);
  const place = `صفحة ${page} من المصحف، ${pageSurahs(page)}`;
  const inside = (
    <>
      <span className="flex items-center gap-1.5 text-right text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300">
        <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate">صفحة {page}</span>
        {onOpen && <span className="shrink-0 flex items-center gap-0.5 text-[#92400e] dark:text-regalGold-300">المصحف<ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /></span>}
      </span>
      <span className="block text-right text-[11px] leading-[18px] text-[#57534e] dark:text-regalGold-300/80">{pageSurahs(page)}</span>
      {failed === page
        ? <span className="mt-1.5 block py-6 rounded-[10px] text-center text-xs bg-[#fcfaf5] dark:bg-[#121619]">تعذر عرض صورة الصفحة</span>
        : <img
            src={`/quran-pages/${String(page).padStart(3, '0')}.webp`} alt="" width={800} height={heightOf(page)} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(page)}
            className="mt-1.5 block w-full h-auto rounded-[10px] bg-[#fcfaf5] dark:bg-[#121619] dark:[filter:invert(0.92)_hue-rotate(180deg)_brightness(0.88)_contrast(1.12)]"
          />}
    </>
  );
  const box = 'block w-full min-h-11 text-[#1c1917] dark:text-regalGold-100';
  return onOpen
    ? <button type="button" data-chat-page={page} dir="rtl" onClick={onOpen} aria-label={`${place}. فتح في المصحف`} className={`${box} cursor-pointer active:opacity-80 transition-opacity`}>{inside}</button>
    : <div data-chat-page={page} dir="rtl" role="group" aria-label={place} className={box}>{inside}</div>;
};
