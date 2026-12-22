/**
 * Keeps the microphone on for as long as the player wants it. The browser or the phone ends a
 * recognition session after a silence or a minute; a new one is started here, sooner after a
 * session that worked, later and later after ones that fail at once.
 */
import type { SpeechSegment } from './voiceMatcher';

export interface Speech { session: number; segments: SpeechSegment[] }

export type SpeechStop = 'denied' | 'unavailable';

export interface SpeechSessionOptions {
  create: () => any;
  onSpeech: (speech: Speech) => void;
  /** The microphone switch as the player sees it: stays on between two sessions. */
  onListening: (on: boolean) => void;
  /** Turned off by the device, not by the player. */
  onStopped?: (reason: SpeechStop) => void;
  setTimer?: (fn: () => void, ms: number) => any;
  clearTimer?: (id: any) => void;
  now?: () => number;
}

const DENIED = new Set(['not-allowed', 'service-not-allowed']);
const UNAVAILABLE = new Set(['audio-capture', 'language-not-supported']);
export const RESTART_MS = 250;
export const MAX_RESTART_MS = 8000;
/** Sessions in a row that end at once without a word: the recognizer does not work here. */
export const MAX_FAILURES = 6;
/** A session this long worked, even if it only heard silence. */
const WORKED_MS = 3000;

export function createSpeechSession(o: SpeechSessionOptions) {
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((id) => clearTimeout(id));
  const now = o.now ?? (() => Date.now());
  let wanted = false;
  let paused = false;
  let live: any = null;
  let timer: any = null;
  let session = 0;
  let failures = 0;

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const turnOff = (reason?: SpeechStop) => {
    if (!wanted) return;
    wanted = false;
    cancelTimer();
    o.onListening(false);
    if (reason) o.onStopped?.(reason);
  };

  const endLive = () => {
    const recognition = live;
    live = null;
    try { recognition?.stop(); } catch { /* not started yet */ }
  };

  const again = (worked: boolean) => {
    if (!wanted || paused) return;
    failures = worked ? 0 : failures + 1;
    if (failures >= MAX_FAILURES) { turnOff('unavailable'); return; }
    cancelTimer();
    timer = setTimer(() => { timer = null; begin(); }, Math.min(RESTART_MS * 2 ** failures, MAX_RESTART_MS));
  };

  const begin = () => {
    if (!wanted || paused || live) return;
    const id = ++session;
    const startedAt = now();
    let heard = false;
    const recognition = o.create();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'ar-SA';
    recognition.onresult = (event: any) => {
      if (live !== recognition) return;
      heard = true;
      const segments: SpeechSegment[] = [];
      for (let i = 0; i < event.results.length; i++) {
        segments.push({ text: event.results[i][0]?.transcript ?? '', isFinal: Boolean(event.results[i].isFinal) });
      }
      o.onSpeech({ session: id, segments });
    };
    recognition.onerror = (event: any) => {
      if (live !== recognition) return;
      if (DENIED.has(event?.error)) turnOff('denied');
      else if (UNAVAILABLE.has(event?.error)) turnOff('unavailable');
    };
    recognition.onend = () => {
      if (live !== recognition) return;
      live = null;
      again(heard || now() - startedAt >= WORKED_MS);
    };
    live = recognition;
    try {
      recognition.start();
    } catch {
      live = null;
      again(false);
    }
  };

  return {
    start() {
      if (wanted) return;
      wanted = true;
      failures = 0;
      o.onListening(true);
      begin();
    },
    stop() {
      turnOff();
      endLive();
    },
    /** App in the background: the switch stays on, the microphone does not. */
    pause() {
      paused = true;
      cancelTimer();
      endLive();
    },
    resume() {
      paused = false;
      failures = 0;
      begin();
    },
    isWanted: () => wanted,
  };
}
