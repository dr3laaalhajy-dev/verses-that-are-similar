import React from 'react';
import { BookMarked, BookOpen, House, Lamp, MoonStar, Mountain, PenLine, Sprout, Sun, Trophy } from 'lucide-react';

type Draw = React.FC<{ className?: string }>;
const line = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const Mosque: Draw = ({ className }) => (
  <svg {...line} className={className} aria-hidden="true">
    <path d="M12 3v2M6 13c0-4 6-4.500 6-8 0 3.500 6 4 6 8M5 13h14v8H5zM10 21v-3a2 2 0 0 1 4 0v3M2.500 21V9M21.500 21V9M2 21h20" />
  </svg>
);
/** Eight points: a square over a square. */
const EightStar: Draw = ({ className }) => (
  <svg {...line} className={className} aria-hidden="true">
    <rect x="5.500" y="5.500" width="13" height="13" /><rect x="5.500" y="5.500" width="13" height="13" transform="rotate(45 12 12)" />
  </svg>
);

/** The numbers are saved with the group (1 to 12, 1 to 8): the order never changes. */
export const GROUP_SHAPES: ReadonlyArray<{ name: string; Icon: Draw }> = [
  { name: 'كتاب', Icon: BookOpen }, { name: 'مصحف', Icon: BookMarked }, { name: 'قلم', Icon: PenLine }, { name: 'مسجد', Icon: Mosque },
  { name: 'هلال', Icon: MoonStar }, { name: 'كأس', Icon: Trophy }, { name: 'نبتة', Icon: Sprout }, { name: 'نجمة ثمانية', Icon: EightStar },
  { name: 'شمس', Icon: Sun }, { name: 'جبل', Icon: Mountain }, { name: 'بيت', Icon: House }, { name: 'فانوس', Icon: Lamp },
];
export const GROUP_TINTS: ReadonlyArray<{ name: string; tint: string }> = [
  { name: 'أخضر', tint: 'bg-[#064e3b]' }, { name: 'أزرق', tint: 'bg-[#0a4a5e]' }, { name: 'كحلي', tint: 'bg-[#1e3a8a]' }, { name: 'بنفسجي', tint: 'bg-[#5b21b6]' },
  { name: 'خمري', tint: 'bg-[#881337]' }, { name: 'بني', tint: 'bg-[#6b4a1e]' }, { name: 'ذهبي', tint: 'bg-[#92600a]' }, { name: 'رمادي', tint: 'bg-[#44403c]' },
];

/** The picture of a group. `className` gives its size, `iconClass` the size of the drawing. */
export const GroupIcon: React.FC<{ icon: number; color: number; className?: string; iconClass?: string }> = ({ icon, color, className = 'w-12 h-12', iconClass = 'w-6 h-6' }) => {
  const { Icon } = GROUP_SHAPES[icon - 1] ?? GROUP_SHAPES[0];
  const { tint } = GROUP_TINTS[color - 1] ?? GROUP_TINTS[0];
  return (
    <span aria-hidden="true" className={`${className} ${tint} shrink-0 rounded-full text-white flex items-center justify-center border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/40`}>
      <Icon className={iconClass} />
    </span>
  );
};
