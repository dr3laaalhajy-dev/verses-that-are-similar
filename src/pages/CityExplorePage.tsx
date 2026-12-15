import React, { useCallback, useEffect, useRef } from 'react';

export interface CityExplorePageProps {
  onBack: () => void;
}

function detectTouchMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    'ontouchstart' in window ||
    (navigator.maxTouchPoints || 0) > 0 ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
  );
}

/**
 * Full-screen single-player 3D city exploration wrapper.
 * - Desktop: isolates Three.js & WebGL inside an iframe so exiting releases GPU/RAM cleanly.
 * - Mobile/Touch: redirects straight to /durub-al-fajr/Play.html so Safari gives the 3D city
 *   its full per-tab memory budget without sharing RAM with the parent SPA.
 */
export const CityExplorePage: React.FC<CityExplorePageProps> = ({ onBack }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const isMobile = detectTouchMobile();

  useEffect(() => {
    if (isMobile) {
      window.location.replace('/durub-al-fajr/Play.html');
    }
  }, [isMobile]);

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
    if (isMobile) return;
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
  }, [isMobile, stopCityRuntime]);

  useEffect(() => {
    if (isMobile) return;
    return () => {
      stopCityRuntime();
    };
  }, [isMobile, stopCityRuntime]);

  if (isMobile) {
    return (
      <div className="fixed inset-0 z-50 w-full h-[100dvh] bg-[#0f151c] flex items-center justify-center text-[#fff3db] text-sm">
        جاري فتح مدينة متين...
      </div>
    );
  }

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
        allowFullScreen
      />
    </div>
  );
};

export default CityExplorePage;
