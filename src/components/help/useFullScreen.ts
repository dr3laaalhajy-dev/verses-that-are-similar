/**
 * The video over the whole screen. The page itself is asked to fill the screen, not the player, so that it stays so when
 * the next video takes the place of the first. Where that is refused (iPhone, the Android app) the player still fills
 * the window, which is all that `full` means.
 */
import { useEffect, useState } from 'react';
import { useBackLayer } from '../../lib/backLayers';

export function useFullScreen(playing: boolean): [boolean, (full: boolean) => void] {
  const [asked, setFull] = useState(false);
  const full = asked && playing;

  useEffect(() => { if (!playing) setFull(false); }, [playing]);
  useEffect(() => {
    if (!full) return;
    // Escape, or the gesture of the phone, leaves it without our button
    const changed = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', changed);
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, [full]);
  useBackLayer(full, () => setFull(false));

  return [full, setFull];
}
