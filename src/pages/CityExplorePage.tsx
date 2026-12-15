import React, { useCallback, useEffect, useRef } from 'react';

export interface CityExplorePageProps {
  onBack: () => void;
}

/**
 * Full-screen single-player 3D city exploration wrapper.
 * Isolates Three.js & WebGL inside an iframe so exiting releases GPU/RAM and stops audio cleanly.
 * Exit is triggered from inside the city pause menu ("العودة إلى تطبيق متين") via postMessage.
 */
export const CityExplorePage: React.FC<CityExplorePageProps> = ({ onBack }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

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
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'DURUB_EXIT') {
        stopCityRuntime();
        onBackRef.current();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [stopCityRuntime]);

  useEffect(() => {
    return () => {
      stopCityRuntime();
    };
  }, [stopCityRuntime]);

  return (
    <div
      className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#0f151c] overflow-hidden select-none"
      dir="rtl"
    >
      <iframe
        ref={iframeRef}
        src="/durub-al-fajr/Play.html"
        title="مدينة متين — استكشاف المدينة ثلاثية الأبعاد"
        className="w-full h-full border-0 block"
        allow="autoplay; fullscreen"
      />
    </div>
  );
};

export default CityExplorePage;
