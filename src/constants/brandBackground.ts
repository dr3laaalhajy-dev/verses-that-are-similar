import type { CSSProperties } from 'react';

/**
 * The green background of the welcome screen, also used by the privacy / terms header:
 * a light at the top, a thin diagonal line grid, and the green from top to bottom
 * (no hexagon or star shapes).
 */
export const BRAND_BACKGROUND: CSSProperties = {
  backgroundColor: '#064e3b',
  backgroundImage: [
    'radial-gradient(circle at 50% 18%, rgba(52,211,153,0.28), transparent 55%)',
    'repeating-linear-gradient(45deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 30px)',
    'repeating-linear-gradient(-45deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 30px)',
    'linear-gradient(180deg, #065f46 0%, #022c22 100%)',
  ].join(', '),
};
