import React from 'react';
import { Flame, type LucideProps } from 'lucide-react';

/** The flame of the streak: full red wherever it appears. Only the size is given. */
export const StreakFlame = React.forwardRef<SVGSVGElement, LucideProps>(({ className = '', ...props }, ref) => (
  <Flame ref={ref} {...props} className={`fill-current text-[#dc2626] dark:text-red-500 ${className}`} />
));
StreakFlame.displayName = 'StreakFlame';
