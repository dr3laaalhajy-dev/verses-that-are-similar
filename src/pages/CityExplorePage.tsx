import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { HalaqahChallengeResult } from '../components/challenge/HalaqahChallengeModal';
import { HalaqahSession, sheikhVoice, type SheikhState } from '../components/challenge/HalaqahSession';
import { CityScenePicker } from '../components/city/CityScenePicker';
import { TurnPhone } from '../components/city/TurnPhone';
import { useApp } from '../contexts/AppContext';
import { cityScene, type CitySceneId } from '../lib/cityScenes';
import { BAND, FREE_AREA, darkEdges, fillScreen, fromHomeScreen, passEdges } from '../lib/screenEdges';
import { askLandscape, boxStyle, keepFullScreen, leaveLandscape, turnQueries, useAskToTurn, useSideways } from '../lib/sideways';
import { useBackLayer } from '../lib/backLayers';

export interface CityExplorePageProps {
  onBack: () => void;
}

/**
 * Full-screen single-player 3D city exploration wrapper.
 * The player first chooses a scene (CityScenePicker); nothing 3D is downloaded before that.
 * Renders /durub-al-fajr/Play.html in an iframe so the parent app can open
 * Halaqah challenge modals transparently over the live 3D mosque scene.
 */
export const CityExplorePage: React.FC<CityExplorePageProps> = ({ onBack }) => {
  const { playerName } = useApp();
  const [sceneId, setSceneId] = useState<CitySceneId | null>(null);
  const sideways = useSideways();
  const [askToTurn, skipTurn] = useAskToTurn(sideways, sceneId !== null);
  const hasHalaqat = sceneId === 'city';
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const [activeChallenge, setActiveChallenge] = useState<{ challengeId: string; title?: string } | null>(null);

  const sendToCity = useCallback((message: Record<string, unknown>) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(message, window.location.origin);
    } catch {}
  }, []);

  const handleSheikhState = useCallback(
    (state: SheikhState) => sendToCity({ type: 'SHEIKH_STATE', ...state }),
    [sendToCity]
  );

  // The halaqah comes with the app and not from the network when it opens: after an update of the site a
  // page that was already open could no longer find it, and the city waited for it without an end.
  useEffect(() => {
    if (!hasHalaqat) return;
    sheikhVoice.onSpeaking((speaking) => handleSheikhState({ speaking }));
    return () => sheikhVoice.dispose();
  }, [handleSheikhState, hasHalaqat]);

  useEffect(() => fillScreen(), []);
  useEffect(() => (sceneId ? darkEdges() : undefined), [sceneId]);
  // Again when a halaqah opens: its styles may have come after the city's.
  const inHalaqah = activeChallenge !== null;
  useEffect(() => (sideways && sceneId ? turnQueries() : undefined), [sideways, sceneId, inHalaqah]);
  useEffect(() => leaveLandscape, []);
  const handlePick = useCallback((id: CitySceneId) => {
    askLandscape();
    setSceneId(id);
  }, []);
  const freeAreaRef = useRef<HTMLDivElement | null>(null);
  const sendEdges = useCallback(() => {
    try {
      if (freeAreaRef.current) passEdges(freeAreaRef.current, iframeRef.current?.contentDocument);
    } catch {}
  }, []);
  useEffect(() => {
    // Its size changes when the phone is turned.
    if (!freeAreaRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sendEdges);
    observer.observe(freeAreaRef.current);
    return () => observer.disconnect();
  }, [sceneId, sideways, sendEdges]);

  // Browsers allow sound only from a tap or key press, and the player's presses land inside the city.
  const handleCityLoad = useCallback(() => {
    sendEdges();
    try {
      const cityDoc = iframeRef.current?.contentDocument;
      keepFullScreen(cityDoc);
      const unlock = () => sheikhVoice.unlock();
      for (const name of ['pointerup', 'touchend', 'click', 'keydown']) {
        cityDoc?.addEventListener(name, unlock, { capture: true, passive: true });
      }
    } catch {}
  }, [sendEdges]);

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
      // replace(): a new src would add a step to the history of the page
      if (frame.contentWindow) frame.contentWindow.location.replace('about:blank');
      else frame.src = 'about:blank';
    } catch {}
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'DURUB_EXIT') {
        sheikhVoice.stop();
        setActiveChallenge(null);
        stopCityRuntime();
        onBackRef.current();
      } else if (event.data?.type === 'HALAQAH_JOIN') {
        sheikhVoice.preloadStart();
      } else if (event.data?.type === 'OPEN_CHALLENGE') {
        const challengeId = String(event.data?.challengeId || 'complete');
        setActiveChallenge({
          challengeId,
          title: event.data?.title ? String(event.data.title) : undefined,
        });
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

  // Back: out of the scene to the choice of scenes, then to the challenges.
  useBackLayer(sceneId !== null, () => {
    sheikhVoice.stop();
    setActiveChallenge(null);
    stopCityRuntime();
    setSceneId(null);
  });

  const handleCloseChallenge = useCallback((result: HalaqahChallengeResult) => {
    setActiveChallenge(null);
    sendToCity({ type: 'CHALLENGE_COMPLETED', result });
    // His spoken salam goes with the salam gesture the city starts now.
    void sheikhVoice.play(['end_salam']);
  }, [sendToCity]);

  if (!sceneId) return <CityScenePicker onPick={handlePick} onBack={onBack} />;

  const scene = cityScene(sceneId);

  return (
    <>
    {sideways && fromHomeScreen() && <div aria-hidden="true" data-status-band style={BAND} />}
    {askToTurn && <TurnPhone onSkip={skipTurn} />}
    <div
      className="fixed z-50 bg-[#0f151c] overflow-hidden select-none"
      style={boxStyle(sideways)}
      dir="rtl"
    >
      <div ref={freeAreaRef} aria-hidden="true" className="absolute invisible pointer-events-none" style={FREE_AREA} />
      <iframe
        ref={iframeRef}
        onLoad={handleCityLoad}
        src={scene.src}
        title={scene.frameTitle}
        className="w-full h-full border-0 block"
        allow="autoplay; fullscreen"
        allowFullScreen
      />
      {activeChallenge && (
        <HalaqahSession
          challengeId={activeChallenge.challengeId}
          title={activeChallenge.title}
          playerName={playerName}
          onSheikhState={handleSheikhState}
          onClose={handleCloseChallenge}
        />
      )}
    </div>
    </>
  );
};

export default CityExplorePage;
