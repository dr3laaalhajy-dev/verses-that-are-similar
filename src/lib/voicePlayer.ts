/**
 * Plays the voice messages, one at a time in the whole app: another one that starts stops it, and so does a recording. The other
 * sounds of the app stop first (stopOtherSounds).
 */
import { sheikhVoice } from '../services/sheikhVoice';
import { VOICE_TEXT, type VoiceAnswer } from './chatVoice';

/** Whoever plays a sound of their own hears this on the window, and stops (HomePage.tsx). */
export const OTHER_SOUNDS = 'matin-voice-starts';
export function stopOtherSounds(): void {
  sheikhVoice.stop();
  window.dispatchEvent(new Event(OTHER_SOUNDS));
}

/** key: which message. at: in milliseconds. gone: trying again does not help. */
/** The one that waits to be sent. */
export const NEW_VOICE = 'new';
export interface Playing { key: string | null; phase: 'stopped' | 'loading' | 'playing' | 'paused' | 'failed'; at: number; error?: string; gone?: boolean }
export const STOPPED: Playing = { key: null, phase: 'stopped', at: 0 };

type Sound = Pick<HTMLAudioElement, 'play' | 'pause' | 'src' | 'currentTime' | 'onended' | 'onerror' | 'ontimeupdate' | 'onpause'>;
export interface PlayerDeps { audio: () => Sound; url: (blob: Blob) => string; drop: (url: string) => void; quiet: () => void }

/** Nothing, for a moment: 8 samples of silence. */
const NOTHING = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';

const browserPlayer: PlayerDeps = { audio: () => new Audio(), url: (blob) => URL.createObjectURL(blob), drop: (url) => URL.revokeObjectURL(url), quiet: stopOtherSounds };

export function createVoicePlayer(deps: PlayerDeps = browserPlayer) {
  let state = STOPPED;
  const listeners = new Set<() => void>();
  let audio: Sound | null = null;
  let url = '';
  let turn = 0;
  const set = (next: Playing) => { state = next; listeners.forEach((l) => l()); };

  function stop() {
    turn += 1;
    if (audio) {
      audio.onended = audio.onerror = audio.ontimeupdate = audio.onpause = null;
      audio.pause();
    }
    if (url) deps.drop(url);
    url = '';
    if (state !== STOPPED) set(STOPPED);
  }

  /** Plays, pauses or goes on. load: the bytes, asked for only here. */
  async function toggle(key: string, load: () => Promise<VoiceAnswer>): Promise<void> {
    if (state.key === key && state.phase === 'loading') return;
    if (state.key === key && audio && state.phase === 'playing') { audio.pause(); return; }
    if (state.key === key && audio && state.phase === 'paused') { deps.quiet(); await start(key, turn, state.at); return; }
    stop();
    deps.quiet();
    const mine = turn;
    audio ??= deps.audio();
    set({ key, phase: 'loading', at: 0 });
    // An iPhone lets a sound start only from a touch, and the bytes come after it: the touch is used now, on nothing
    audio.src = NOTHING;
    audio.play().catch(() => undefined);
    const answer = await load();
    if (mine !== turn) return;
    if (!answer.blob) { set({ key, phase: 'failed', at: 0, error: answer.error ?? VOICE_TEXT.notPlayed, gone: answer.gone }); return; }
    url = deps.url(answer.blob);
    audio.src = url;
    await start(key, mine, 0);
  }

  async function start(key: string, mine: number, at: number): Promise<void> {
    const sound = audio!;
    const failed = () => { if (mine === turn) { stop(); set({ key, phase: 'failed', at: 0, error: VOICE_TEXT.notPlayed }); } };
    sound.onended = () => { if (mine === turn) stop(); };
    sound.onerror = failed;
    // Its length is not in the file of Chrome, so only the place is asked, never the length
    sound.ontimeupdate = () => { if (mine === turn && state.phase === 'playing') set({ ...state, at: sound.currentTime * 1000 }); };
    // By us, by a call, or by the buttons of the headphones
    sound.onpause = () => { if (mine === turn && state.phase === 'playing') set({ ...state, phase: 'paused' }); };
    try {
      await sound.play();
      if (mine === turn) set({ key, phase: 'playing', at });
    } catch (e: any) {
      if (mine !== turn) return;
      // The touch was too long ago: the bytes are here, and the next one starts it
      if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') set({ key, phase: 'paused', at });
      else failed();
    }
  }

  return { getState: () => state, subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; }, toggle, stop };
}
export const voicePlayer = createVoicePlayer();
