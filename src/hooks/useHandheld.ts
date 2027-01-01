import { useEffect, useState } from 'react';

/** A phone or a tablet, or a window as narrow as one (640px is where the wide shape of the cards begins). */
export const HANDHELD = '(pointer: coarse), (max-width: 639px)';

export function useHandheld(): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(HANDHELD).matches));
  useEffect(() => {
    const media = window.matchMedia?.(HANDHELD);
    if (!media) return;
    const change = () => setOn(media.matches);
    change();
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return on;
}
