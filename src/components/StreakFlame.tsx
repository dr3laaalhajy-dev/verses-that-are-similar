import React from 'react';
import { Flame, type LucideProps } from 'lucide-react';
import type { FlameState } from '../lib/streakWeek';

/** The flame of the streak: full red wherever it appears. Only the size is given. */
export const StreakFlame = React.forwardRef<SVGSVGElement, LucideProps>(({ className = '', ...props }, ref) => (
  <Flame ref={ref} {...props} className={`fill-current text-[#dc2626] dark:text-red-500 ${className}`} />
));
StreakFlame.displayName = 'StreakFlame';

/** The flame of a streak: a yellow heart when today is done, plain when not yet, grey when lost, crossed out when over. */
export function StateFlame({ state, className = '' }: { state: FlameState; className?: string }) {
  if (state === 'lit') {
    return (
      <StreakFlame className={className} aria-hidden="true">
        <path d="M12 21.2a3.6 3.6 0 0 1-3.6-3.6c0-1.9 1.6-2.7 2.6-4.6 1.9 1 4.6 2.4 4.6 4.7a3.6 3.6 0 0 1-3.6 3.5z" fill="#fbbf24" stroke="none" />
      </StreakFlame>
    );
  }
  if (state === 'fading') return <StreakFlame className={className} aria-hidden="true" />;
  return (
    <Flame className={`fill-current text-[#d6d3d1] dark:text-[#57534e] ${className}`} aria-hidden="true">
      {state === 'out' && (
        <>
          <path d="M3 3l18 18" strokeWidth="5" className="stroke-white dark:stroke-obsidian-900" />
          <path d="M3 3l18 18" className="stroke-[#a8a29e]" />
        </>
      )}
    </Flame>
  );
}
