import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, RotateCw } from 'lucide-react';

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

function detectPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(orientation: portrait)')?.matches) return true;
  return window.innerHeight > window.innerWidth;
}

/**
 * Full-screen single-player 3D city exploration wrapper.
 * Isolates Three.js & WebGL inside an iframe so exiting releases GPU/RAM and stops audio cleanly.
 * Handles orientation lock cleanup + fullscreen exit and displays an iOS-friendly portrait prompt on mobile.
 */
export const CityExplorePage: React.FC<CityExplorePageProps> = ({ onBack }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const [isTouchMobile, setIsTouchMobile] = useState<boolean>(detectTouchMobile);
  const [isPortrait, setIsPortrait] = useState<boolean>(detectPortrait);

  const releaseViewport = useCallback(() => {
    try {
      const orientation = screen.orientation as any;
      if (orientation && typeof orientation.unlock === 'function') {
        orientation.unlock();
      }
    } catch {}

    try {
      const doc = document as any;
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        const exitFs = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (typeof exitFs === 'function') {
          Promise.resolve(exitFs.call(doc)).catch(() => {});
        }
      }
    } catch {}
  }, []);

  const stopCityRuntime = useCallback(() => {
    try {
      if (typeof document !== 'undefined' && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {}

    const frame = iframeRef.current;
    if (frame) {
      try {
        frame.contentDocument?.exitPointerLock?.();
      } catch {}

      try {
        frame.contentWindow?.postMessage({ type: 'DURUB_STOP' }, window.location.origin);
      } catch {}

      try {
        frame.src = 'about:blank';
      } catch {}
    }

    releaseViewport();
  }, [releaseViewport]);

  useEffect(() => {
    const updateViewportFlags = () => {
      setIsTouchMobile(detectTouchMobile());
      setIsPortrait(detectPortrait());
    };
    updateViewportFlags();
    window.addEventListener('resize', updateViewportFlags);
    window.addEventListener('orientationchange', updateViewportFlags);
    const mq = window.matchMedia?.('(orientation: portrait)');
    mq?.addEventListener?.('change', updateViewportFlags);

    return () => {
      window.removeEventListener('resize', updateViewportFlags);
      window.removeEventListener('orientationchange', updateViewportFlags);
      mq?.removeEventListener?.('change', updateViewportFlags);
    };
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

  const handleExitFromOverlay = () => {
    stopCityRuntime();
    onBackRef.current();
  };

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

      {isTouchMobile && isPortrait && (
        <div
          id="portrait-rotate-overlay"
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-5 px-6 text-center bg-[#061c16]/95 backdrop-blur-md text-[#fff3db]"
        >
          <div className="w-20 h-20 rounded-2xl bg-[#064e3b]/70 border border-[#f4d492]/40 flex items-center justify-center shadow-lg">
            <RotateCw className="w-10 h-10 text-[#f4d492] animate-spin" style={{ animationDuration: '3.2s' }} />
          </div>
          <div className="space-y-2 max-w-xs">
            <h2 className="text-lg font-bold text-[#f4d492]">الوضع الأفقي مطلوب</h2>
            <p className="text-sm leading-relaxed text-[#fff3db]/90">
              يرجى تدوير الهاتف للوضع الأفقي للاستمتاع بالمدينة
            </p>
          </div>
          <button
            type="button"
            onClick={handleExitFromOverlay}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-[#f4d492]/35 text-xs font-bold text-[#f4d492] cursor-pointer active:scale-95 transition-all"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة إلى تطبيق متين</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default CityExplorePage;
