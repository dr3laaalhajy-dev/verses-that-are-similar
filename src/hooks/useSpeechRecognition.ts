import { useState, useEffect, useCallback, useRef } from 'react';
import { createSpeechSession, type Speech, type SpeechStop } from '../lib/speechSession';

export const useSpeechRecognition = (onStopped?: (reason: SpeechStop) => void) => {
  const [isListening, setIsListening] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  // Counts the times the words heard so far were dropped (a new question, leaving the game).
  const [speechResets, setSpeechResets] = useState(0);
  const [hasRecognition, setHasRecognition] = useState(false);
  const sessionRef = useRef<ReturnType<typeof createSpeechSession> | null>(null);
  const onStoppedRef = useRef(onStopped);
  onStoppedRef.current = onStopped;

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    const session = createSpeechSession({
      create: () => new SpeechRecognition(),
      onSpeech: setSpeech,
      onListening: setIsListening,
      onStopped: (reason) => onStoppedRef.current?.(reason),
    });
    sessionRef.current = session;
    setHasRecognition(true);
    const onVisibility = () => (document.hidden ? session.pause() : session.resume());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      session.stop();
      sessionRef.current = null;
    };
  }, []);

  // Without recognition on this device (the Android app, some browsers) the player is told, instead of a button that does nothing
  const startListening = useCallback(() => (sessionRef.current ? sessionRef.current.start() : onStoppedRef.current?.('unavailable')), []);
  const stopListening = useCallback(() => sessionRef.current?.stop(), []);
  const resetTranscript = useCallback(() => setSpeechResets((n) => n + 1), []);

  return { isListening, speech, speechResets, startListening, stopListening, resetTranscript, hasRecognition };
};
