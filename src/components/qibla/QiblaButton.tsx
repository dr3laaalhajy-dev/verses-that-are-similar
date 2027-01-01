import React from 'react';
import { Kaaba } from './QiblaDial';

/** Opens the compass from the prayer card. The picture is a sign only: the Kaaba lies in the middle, so it points nowhere. */
export const QiblaButton: React.FC<{ onOpen: () => void }> = ({ onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    data-qibla-open
    aria-haspopup="dialog"
    title="اتجاه القبلة المشرفة"
    className="w-[84px] h-[88px] shrink-0 rounded-2xl flex flex-col items-center justify-center gap-0.5 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-bold text-[#064e3b] dark:text-holyEmerald-300 transition-transform active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
  >
    <svg viewBox="-40 -40 80 80" className="w-[58px] h-[58px]" aria-hidden="true">
      <circle r="37" strokeWidth="1.2" className="fill-white dark:fill-obsidian-900 stroke-[#d9cfb6] dark:stroke-zinc-600" />
      {Array.from({ length: 24 }, (_, i) => (
        <path key={i} d="M0-33v4" transform={`rotate(${i * 15})`} strokeWidth="1.3" className="stroke-[#c9bfa9] dark:stroke-zinc-500" />
      ))}
      <path d="M-4-39H4L0-32z" className="fill-[#0b5a45] dark:fill-emerald-300" />
      <Kaaba />
    </svg>
    <span>القبلة</span>
  </button>
);
