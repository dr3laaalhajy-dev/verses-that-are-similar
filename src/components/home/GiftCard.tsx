import React from 'react';
import { Gift } from 'lucide-react';
import type { GiftStage } from './GiftTicket';

interface GiftCardProps {
  stage: GiftStage;
  /** The animated chest: one place in every stage, so its movement is never cut. */
  chest: React.ReactNode;
  category?: string;
  points: number;
  maxPoints: number;
  /** Ready to read, such as "٢ من ٥". */
  progressText: string;
  timeLeft: string;
  onOpen: () => void;
  className?: string;
}

const digits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** Height of the part that tears off, from the bottom of the card. */
const STUB = 58;
const bite = (x: '0' | '100%') => `radial-gradient(circle 6px at ${x} calc(100% - ${STUB}px), transparent 96%, #000) ${x === '0' ? 'left' : 'right'} / 51% 100% no-repeat`;
const MASK = `${bite('0')}, ${bite('100%')}`;
/** The border of the card, going round the bite. */
const RING = 'absolute w-[13px] h-[13px] rounded-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20';

/** The daily gift among the cards of the home page: their shape and colours, with the seam of the ticket it opens. */
export const GiftCard: React.FC<GiftCardProps> = ({ stage, chest, category, points, maxPoints, progressText, timeLeft, onOpen, className = '' }) => {
  const text = {
    unopened: { state: 'جديدة', head: 'تحدٍّ بانتظارك', line: `حتى ${digits(maxPoints)} نقطة`, press: 'اكشف التحدي' },
    doing: { state: 'جارية', head: category || 'تحدي اليوم', line: `أنجزت ${progressText}`, press: 'تابع التحدي' },
    ready: { state: 'جاهزة', head: 'أكملت التحدي', line: `لك ${digits(points)} نقطة`, press: 'استلم هديتك' },
    claimed: { state: 'استُلمت', head: `${digits(points)}\u00a0نقطة`, line: 'القادمة بعد', press: 'تفاصيل المكافأة' },
  }[stage];

  return (
    <button
      type="button"
      data-gift-card={stage}
      onClick={onOpen}
      title="انقر لفتح نافذة الهدية اليومية"
      style={{ mask: MASK, WebkitMask: MASK }}
      className={`group relative w-full h-full p-3 rounded-[18px] flex flex-col justify-between bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:-outline-offset-2 ${className}`}
    >
      <span className="flex items-center justify-between w-full gap-1">
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-[8px] bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-400 flex items-center justify-center shrink-0">
            <Gift className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <span className="text-xs font-bold text-[#1c1917] dark:text-regalGold-100 truncate">الهدية اليومية</span>
        </span>
        <span className={`text-[10px] shrink-0 ${stage === 'ready' ? 'font-bold text-[#065f46] dark:text-holyEmerald-400' : 'text-[#78716c] dark:text-regalGold-300/75'}`}>{text.state}</span>
      </span>

      <span className="flex items-center justify-between gap-1 w-full my-auto py-2">
        <span className="flex-1 min-w-0">
          <span className="block text-xs sm:text-[13px] font-bold leading-snug text-[#1c1917] dark:text-regalGold-100">{text.head}</span>
          <span className="block mt-1 text-[11px] font-medium text-[#065f46] dark:text-holyEmerald-400">{text.line}</span>
          {stage === 'claimed' && <span dir="ltr" className="block text-right text-[11px] font-bold tabular-nums text-[#1c1917] dark:text-regalGold-100">{timeLeft}</span>}
        </span>
        {/* The drawing has wide empty edges, so its box runs over the padding. */}
        <span className="block w-[88px] h-[88px] -my-2 -ml-3 shrink-0 pointer-events-none">{chest}</span>
      </span>

      <span aria-hidden="true" className="absolute inset-x-3 border-t border-dashed border-[#ddd3bb] dark:border-regalGold-500/25" style={{ bottom: STUB }} />
      <span aria-hidden="true" className={`${RING} -left-[7px]`} style={{ bottom: STUB - 7 }} />
      <span aria-hidden="true" className={`${RING} -right-[7px]`} style={{ bottom: STUB - 7 }} />

      <span className={`mt-3 w-full h-[34px] px-2.5 rounded-xl flex items-center justify-center text-[11px] font-bold transition-colors ${
        stage === 'claimed'
          ? 'border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 group-hover:bg-[#faf8f2] dark:group-hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100'
          : 'bg-[#064e3b] group-hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:group-hover:bg-holyEmerald-500 text-white dark:text-obsidian-950'
      }`}>{text.press}</span>
    </button>
  );
};
