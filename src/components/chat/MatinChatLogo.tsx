import React from 'react';

/** Three diamonds, as the dots of the word in the logo of Matin. */
const DOTS = [11.5, 18.5, 25.5];

/** The logo of Matin Chat: two bubbles in the colours of Matin. The edge between them is the colour of the header. */
export const MatinChatLogo: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => (
  <svg viewBox="0 0 48 48" className={`shrink-0 ${className}`} aria-hidden="true">
    <path className="fill-[#0a4a5e] dark:fill-[#7fc4d6]" d="M24 5h13a7 7 0 0 1 7 7v7a7 7 0 0 1-1 3.6V32l-7-6H24a7 7 0 0 1-7-7v-7a7 7 0 0 1 7-7z" />
    <path className="fill-[#118a67] dark:fill-[#3fc79c] stroke-white dark:stroke-obsidian-900" strokeWidth="2.5" d="M11 14h15a7 7 0 0 1 7 7v7a7 7 0 0 1-7 7H14l-8 8v-9a7 7 0 0 1-2-6v-7a7 7 0 0 1 7-7z" />
    {DOTS.map((x, i) => (
      <path key={x} className={i === 1 ? 'fill-[#e3c36a] dark:fill-[#7a5410]' : 'fill-white dark:fill-obsidian-900'} d={`M${x} 21.8l2.7 2.7-2.7 2.7-2.7-2.7z`} />
    ))}
  </svg>
);
