import React, { useCallback, useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';

export interface CityExplorePageProps {
  onBack: () => void;
}

/**
 * Full-screen single-player 3D city exploration wrapper.
 * Isolates Three.js & WebGL inside an iframe so exiting releases GPU/RAM and stops audio cleanly.
 */
export const CityExplorePage: React.FC<CityExplorePageProps> = ({ onBack }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const stopCityRuntime = useCallback(() => {
    try {
      if (typeof document !== 'undefined' && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {}

    const frame = iframeRef.current;
    if (!frame) return;

    try {
      frame.contentDocument?.exitPointerLock?.();
    } catch {}

    try {
      frame.contentWindow?.postMessage({ type: 'DURUB_STOP' }, window.location.origin);
    } catch {}

    try {
      frame.src = 'about:blank';
    } catch {}
  }, []);

  useEffect(() => {
    return () => {
      stopCityRuntime();
    };
  }, [stopCityRuntime]);

  const handleExit = () => {
    stopCityRuntime();
    onBack();
  };

  return (
    <div
      className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#0f151c] overflow-hidden select-none"
      dir="rtl"
    >
      <iframe
        ref={iframeRef}
        src="/durub-al-fajr/Play.html"
        title="دروب الفجر — استكشاف المدينة ثلاثية الأبعاد"
        className="w-full h-full border-0 block"
        allow="autoplay; fullscreen"
      />

      <button
        type="button"
        onClick={handleExit}
        className="fixed top-[max(1rem,env(safe-area-inset-top,1rem))] left-[max(1rem,env(safe-area-inset-left,1rem))] z-[60] inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#064e3b]/90 hover:bg-[#065f46] text-[#fff3db] border border-[#f4d492]/45 shadow-xl backdrop-blur-md text-xs sm:text-sm font-bold cursor-pointer active:scale-95 transition-all"
        title="العودة للتحديات"
        aria-label="العودة للتحديات"
      >
        <ArrowRight className="w-4 h-4 text-[#f4d492]" />
        <span>العودة للتحديات</span>
      </button>
    </div>
  );
};

export default CityExplorePage;
