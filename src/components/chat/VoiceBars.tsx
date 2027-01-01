import React from 'react';

/** The 40 bars of a recording. heights: 0 to 1. played: how much of it was heard, 0 to 1. Without words: the length beside it is read. */
export const VoiceBars: React.FC<{ heights: number[]; played?: number; on: string; off: string; className?: string }> = ({ heights, played = 1, on, off, className = '' }) => (
  <span aria-hidden="true" data-voice-bars className={`h-7 min-w-0 flex items-center justify-between gap-px overflow-hidden ${className}`}>
    {heights.map((height, i) => (
      <span key={i} style={{ height: `${Math.round(12 + height * 88)}%` }} className={`flex-1 max-w-[3px] min-w-px rounded-full ${i / heights.length < played ? on : off}`} />
    ))}
  </span>
);
