import React from 'react';
import { Frown, HandHeart, Heart, Laugh, Star, ThumbsUp } from 'lucide-react';

/** Saved as numbers from 1 (CHAT_REACTIONS of the server): never change the order. */
const REACTIONS = [
  { label: 'قلب', Icon: Heart, color: 'text-[#e11d48] dark:text-rose-400', fill: true },
  { label: 'أعجبني', Icon: ThumbsUp, color: 'text-[#0369a1] dark:text-sky-300', fill: false },
  { label: 'أضحكني', Icon: Laugh, color: 'text-[#b45309] dark:text-amber-300', fill: false },
  { label: 'ما شاء الله', Icon: Star, color: 'text-[#ca8a04] dark:text-regalGold-400', fill: true },
  { label: 'دعاء', Icon: HandHeart, color: 'text-[#065f46] dark:text-holyEmerald-300', fill: false },
  { label: 'أحزنني', Icon: Frown, color: 'text-[#6d28d9] dark:text-violet-300', fill: false },
] as const;

export const reactionLabel = (n: number) => REACTIONS[n - 1]?.label ?? '';

export const ReactionIcon: React.FC<{ n: number; className?: string }> = ({ n, className = 'w-4 h-4' }) => {
  const found = REACTIONS[n - 1];
  return found ? <found.Icon className={`${className} ${found.color}`} fill={found.fill ? 'currentColor' : 'none'} aria-hidden="true" /> : null;
};

/** The row above the menu of a message. The one chosen before is taken back by choosing it again. */
export const ReactionRow: React.FC<{ current?: number; onPick: (n: number) => void }> = ({ current, onPick }) => (
  <div className="flex items-center justify-between gap-0.5 px-1 pt-0.5 pb-1.5 mb-1 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
    {REACTIONS.map(({ label }, i) => (
      <button
        key={label}
        type="button"
        role="menuitemradio"
        aria-checked={current === i + 1}
        aria-label={label}
        title={label}
        onClick={(e) => { e.stopPropagation(); onPick(current === i + 1 ? 0 : i + 1); }}
        className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition active:scale-90 hover:bg-[#faf8f2] dark:hover:bg-obsidian-800 ${current === i + 1 ? 'bg-[#d1fae5] dark:bg-holyEmerald-500/20' : ''}`}
      >
        <ReactionIcon n={i + 1} className="w-5 h-5" />
      </button>
    ))}
  </div>
);
