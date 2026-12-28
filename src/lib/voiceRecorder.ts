/**
 * One recording at a time, held by a finger: press, release, and what was heard waits for the player (nothing is sent here).
 * Outside React: components/chat/VoiceStrip.tsx shows it. Everything of the browser comes from `MicDeps`, so the tests have
 * their own.
 *
 *   idle -> opening (the microphone wakes, or its permission is asked) -> recording -> finishing -> ready -> idle
 *
 * - The permission window ends the press. The recording does not start by itself after it: the player is told to hold again.
 * - The clock starts when the recorder does, not with the touch. Under a second: ignored. At 60 seconds it stops by itself.
 * - The system took the finger (a gesture of the edge, a call that rings): that is not a lift. The recording goes on, locked, until
 *   the player presses the button of stopping. While the microphone wakes it ends the press: else it would start by itself.
 * - The app in the background, or a microphone that was pulled out: as if the finger was lifted.
 * - The microphone is closed at once, so its mark leaves the phone.
 */
import { TOUCH_LOG, note } from './touchLog';
import { VOICE_BYTES, VOICE_MAX_MS, VOICE_MIN_MS, VOICE_TEXT, kindOf, recorderOptions, toBars, type ReadyVoice } from './chatVoice';

const SAMPLE_MS = 50;
const SILENT_MS = 3000;
/** Under this nothing reaches the microphone: a quiet room is above it. */
const SILENT = 0.004;
/** Refused so fast that no window was shown: closed for good. */
const NO_WINDOW_MS = 300;

export interface Meter {
  /** From 0 to 1, now. null: not known, and then nothing is said of it. */
  level: () => number | null;
  close: () => void;
}
export interface MicDeps {
  open: () => Promise<MediaStream>;
  recorder: (stream: MediaStream) => MediaRecorder;
  meter: (stream: MediaStream) => Meter;
  permission: () => Promise<string | null>;
  inApp: () => boolean;
  now: () => number;
}

export type RecordingPhase = 'idle' | 'opening' | 'recording' | 'finishing' | 'ready';
/** locked: it goes on without the finger. */
export interface Recording { phase: RecordingPhase; ready: ReadyVoice | null; locked?: boolean }
const IDLE: Recording = { phase: 'idle', ready: null };

export const browserMic: MicDeps = {
  open: () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }),
  recorder: (stream) => new MediaRecorder(stream, recorderOptions(MediaRecorder)),
  meter: (stream) => {
    try {
      const ctx: AudioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      void ctx.resume().catch(() => undefined);
      const look = ctx.createAnalyser();
      look.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(look);
      const wave = new Uint8Array(look.fftSize);
      return {
        level: () => {
          if (ctx.state !== 'running') return null;
          look.getByteTimeDomainData(wave);
          return wave.reduce((top, v) => Math.max(top, Math.abs(v - 128)), 0) / 128;
        },
        close: () => { void ctx.close().catch(() => undefined); },
      };
    } catch {
      // The bars are for the eye: the recording goes on without them
      return { level: () => null, close: () => undefined };
    }
  },
  permission: async () => { try { return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state; } catch { return null; } },
  inApp: () => Boolean((window as any).Capacitor?.isNativePlatform?.()),
  now: () => performance.now(),
};

/** tell: a short word to the player (nothing was recorded, or why not). */
export function createVoiceRecorder(tell: (text: string, kind: 'hint' | 'error') => void, deps: MicDeps = browserMic) {
  let state = IDLE;
  const listeners = new Set<() => void>();
  /** Grows with every press and every cancel: what belongs to an earlier one is dropped. */
  let turn = 0;
  let held = false;
  let startedAt = 0;
  /** Where the clock stopped: it stays there until the recording is ready. */
  let stoppedMs = 0;
  let levels: number[] = [];
  let known = false;
  let closeMic: () => void = () => undefined;
  /** why: for the log of the trial (touchLog.ts). */
  let stop: (why: string) => void = () => undefined;
  const set = (next: Recording) => { state = next; listeners.forEach((l) => l()); };
  const reset = () => { closeMic(); closeMic = stop = () => undefined; set(IDLE); };

  async function press(): Promise<void> {
    if (state.phase !== 'idle') return;
    const mine = (turn += 1);
    held = true;
    levels = [];
    known = false;
    set({ phase: 'opening', ready: null });
    const asked = deps.now();
    let stream: MediaStream;
    try {
      stream = await deps.open();
    } catch (e: any) {
      const took = deps.now() - asked;
      const refused = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
      const closed = refused && ((await deps.permission()) === 'denied' || took < NO_WINDOW_MS);
      if (mine !== turn) return;
      reset();
      tell(!refused ? VOICE_TEXT.noMic : !closed ? VOICE_TEXT.refused : deps.inApp() ? VOICE_TEXT.closedInApp : VOICE_TEXT.closedInBrowser, 'error');
      return;
    }
    const tracks = stream.getTracks();
    const release = () => tracks.forEach((t) => t.stop());
    if (mine !== turn) { release(); return; }
    // Lifted while the microphone was waking, or for the window of the permission
    if (!held) { release(); reset(); tell(VOICE_TEXT.hold, 'hint'); return; }
    record(mine, stream, release);
  }

  function record(mine: number, stream: MediaStream, release: () => void) {
    let recorder: MediaRecorder;
    const meter = deps.meter(stream);
    let sampling: ReturnType<typeof setInterval> | undefined;
    let limit: ReturnType<typeof setTimeout> | undefined;
    // Its own, not the one of the next press
    let open = true;
    const shut = () => { if (!open) return; open = false; clearInterval(sampling); clearTimeout(limit); meter.close(); release(); };
    closeMic = shut;
    const fail = () => { if (mine !== turn) return; if (TOUCH_LOG) note('STOP: failed'); turn += 1; reset(); tell(VOICE_TEXT.failed, 'error'); };
    try {
      recorder = deps.recorder(stream);
      const parts: Blob[] = [];
      let began = false;
      let endedAt: number | null = null;
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      recorder.onerror = fail;
      recorder.onstart = () => {
        if (mine !== turn) return;
        began = true;
        startedAt = deps.now();
        sampling = setInterval(() => { const level = meter.level(); if (level !== null) known = true; levels.push(level ?? 0); }, SAMPLE_MS);
        limit = setTimeout(() => stop('60 seconds'), VOICE_MAX_MS);
        set({ phase: 'recording', ready: null });
        // Lifted between the two
        if (!held) stop('lifted before it began');
      };
      stop = (why) => {
        if (mine !== turn || recorder.state === 'inactive') return;
        endedAt = deps.now();
        if (TOUCH_LOG) note(`STOP: ${why}`);
        stoppedMs = Math.min(VOICE_MAX_MS, endedAt - startedAt);
        set({ phase: 'finishing', ready: null });
        clearInterval(sampling);
        clearTimeout(limit);
        recorder.stop();
      };
      recorder.onstop = () => {
        shut();
        if (mine !== turn) return;
        if (TOUCH_LOG && endedAt === null) note('STOP: the recorder ended by itself');
        // Not by us: the microphone was taken away
        const ms = began ? Math.min(VOICE_MAX_MS, Math.round((endedAt ?? deps.now()) - startedAt)) : 0;
        if (ms < VOICE_MIN_MS) { reset(); tell(VOICE_TEXT.hold, 'hint'); return; }
        const type = recorder.mimeType || parts[0]?.type || '';
        const kind = kindOf(type);
        const blob = new Blob(parts, { type: kind ? `audio/${kind}` : '' });
        if (!kind || !blob.size || blob.size > VOICE_BYTES) { fail(); return; }
        set({ phase: 'ready', ready: { kind, ms, bars: toBars(levels), blob } });
      };
      stream.getTracks().forEach((t) => { t.onended = () => stop('the microphone was taken'); if (TOUCH_LOG) { t.onmute = () => note('microphone muted'); t.onunmute = () => note('microphone back'); } });
      recorder.start();
    } catch {
      fail();
    }
  }

  return {
    getState: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    press: () => void press(),
    /** The finger was lifted, the app left, or the button of stopping. */
    release: (why = 'released') => { held = false; if (state.phase === 'recording') stop(why); },
    /** The finger was taken by the system: the recording goes on. */
    lock: (why = 'cancelled') => {
      if (state.phase === 'opening') held = false;
      if (state.phase !== 'recording' || state.locked) return;
      if (TOUCH_LOG) note(`LOCKED: ${why}`);
      set({ ...state, locked: true });
    },
    /** For the clock and the bars, asked many times a second. silent: nothing has reached the microphone from the start. */
    look: () => {
      const ms = state.phase === 'recording' ? Math.min(VOICE_MAX_MS, deps.now() - startedAt) : state.phase === 'finishing' ? stoppedMs : 0;
      return { ms, levels: levels.slice(-40), silent: known && ms >= SILENT_MS && levels.every((v) => v < SILENT) };
    },
    /** Deleted, sent, or the conversation was left: nothing of it stays. */
    clear: () => {
      if (TOUCH_LOG && state.phase !== 'idle') note(`CLEARED while ${state.phase}`);
      turn += 1;
      held = false;
      if (state.phase !== 'idle') reset();
    },
  };
}
export type VoiceRecorder = ReturnType<typeof createVoiceRecorder>;
