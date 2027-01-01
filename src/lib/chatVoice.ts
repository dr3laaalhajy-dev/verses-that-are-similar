/**
 * The voice messages of the chat on the device (docs/voice-messages-design.md, section 1; server: api/_lib/chatVoice.ts): what is
 * said to the player, what this device can record and play, and the recordings kept while the app is open. Nothing is written to
 * the device. Recording: voiceRecorder.ts. Playing: voicePlayer.ts.
 */
import { VOICE_BARS, type VoiceShape } from '../../api/_lib/chatContent';

export type { VoiceShape };
export type VoiceKind = VoiceShape['kind'];
export const VOICE_MAX_MS = 60_000;
export const VOICE_MIN_MS = 1000;
/** From here the clock says how much is left. */
export const VOICE_LAST_MS = 10_000;
export const VOICE_BITS = 32_000;
/** maxBytes of VOICE_LIMITS (api/_lib/chatVoiceFile.ts). */
export const VOICE_BYTES = 500 * 1024;
export const VOICE_TIMEOUT_MS = 60_000;

export const VOICE_TEXT = {
  hold: 'اضغط مطولاً للتسجيل',
  refused: 'لم تسمح باستعمال المايك',
  closedInApp: 'المايك مغلق لمتين. افتح إعدادات الهاتف، ثم التطبيقات، ثم متين، ثم الأذونات',
  closedInBrowser: 'المايك مغلق لمتين. اسمح به من إعدادات الموقع في المتصفح',
  noMic: 'تعذر تشغيل المايك. أغلق أي تطبيق يستعمله وحاول',
  failed: 'تعذر التسجيل، حاول مرة أخرى',
  silent: 'لا يصل صوت. تأكد أن المايك غير مغلق',
  /** The finger was taken by the system. The button beside it is a square now. */
  locked: 'التسجيل مستمر. اضغط المربع للإيقاف',
  friendOff: 'هذا الصديق لا يستقبل الرسائل الصوتية',
  notPlayed: 'تعذر تشغيل الرسالة',
  update: 'حدّث النظام للاستماع',
  /** After the app was closed the recording itself is gone. */
  again: 'سجّل الرسالة من جديد',
} as const;

/** Recorded, and not sent yet. ms is by the clock of the device: the server counts it from the sound. */
export interface ReadyVoice extends VoiceShape { blob: Blob }

export const voiceClock = (ms: number): string => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** For a screen reader. */
export const voiceLength = (ms: number): string => `${Math.max(1, Math.round(ms / 1000))} ثانية`;

/** 40 heights of 0 to f, from as many as were heard. The loudest is the tallest; a silent one stays flat. */
export function toBars(levels: number[]): string {
  const top = Math.max(0.05, ...levels);
  return Array.from({ length: VOICE_BARS }, (_, i) => {
    const from = Math.floor((i * levels.length) / VOICE_BARS);
    const part = levels.slice(from, Math.max(from + 1, Math.floor(((i + 1) * levels.length) / VOICE_BARS)));
    return Math.round(Math.min(1, Math.max(0, ...part) / top) * 15).toString(16);
  }).join('');
}
/** From 0 to 1. */
export const barHeights = (bars: string): number[] => [...bars].map((c) => (parseInt(c, 16) || 0) / 15);

type Recorder = Pick<typeof MediaRecorder, 'isTypeSupported'>;
const WEBM = 'audio/webm;codecs=opus';
/** undefined: this device records nothing the server takes, or the page is not https. The microphone is not shown then. */
export function canRecord(media: Recorder | undefined = globalThis.MediaRecorder, devices: Partial<MediaDevices> | undefined = globalThis.navigator?.mediaDevices): boolean {
  try { return Boolean(devices?.getUserMedia && media && (media.isTypeSupported(WEBM) || media.isTypeSupported('audio/mp4'))); } catch { return false; }
}
/**
 * Every device in its own way (decision 14 of the design), so MP4 is never asked for: Chrome makes one that the server refuses.
 * Only a browser that makes Ogg by itself (Firefox) is asked for WebM.
 */
export const recorderOptions = (media: Recorder): MediaRecorderOptions => ({
  audioBitsPerSecond: VOICE_BITS, ...(media.isTypeSupported('audio/ogg;codecs=opus') && media.isTypeSupported(WEBM) ? { mimeType: WEBM } : {}),
});
export const kindOf = (type: string): VoiceKind | null => (/^audio\/webm\b|^video\/webm\b/.test(type) ? 'webm' : /^(audio|video)\/mp4\b/.test(type) ? 'mp4' : null);

/** An iPhone before iOS 17.4 does not play what Android records: said before anything is downloaded. */
export function canPlay(kind: VoiceKind): boolean {
  if (typeof document === 'undefined') return true;
  const audio = document.createElement('audio');
  return kind === 'mp4' ? audio.canPlayType('audio/mp4') !== '' : audio.canPlayType('audio/webm; codecs="opus"') !== '';
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// --- the ones that were heard -------------------------------------------
const KEPT = 20;
/** blob, or why not. gone: asking again does not help. */
export interface VoiceAnswer { blob?: Blob; error?: string; gone?: boolean }

/** Asked from the server once, by the number of the message, and only when play is pressed: every one counts in the limits of the day. */
export function createVoiceShelf({ fetch, errorText, heard }: {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  errorText: (status: number, body: any) => string;
  /** The code of a refusal, while the player is still the same. */
  heard: (code: unknown) => void;
}) {
  /** The last used at the end. */
  const kept = new Map<string, Blob>();
  const work = new Map<string, Promise<VoiceAnswer>>();
  /** Grows when another player signs in: an answer of before is not theirs. */
  let turn = 0;
  const put = (key: string, blob: Blob) => {
    kept.delete(key);
    kept.set(key, blob);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  };
  async function ask(key: string, place: Record<string, string>): Promise<VoiceAnswer> {
    const asked = turn;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), VOICE_TIMEOUT_MS);
    try {
      const res = await fetch(`/api/friends?${new URLSearchParams({ action: 'chat-voice', ...place })}`, { signal: stop.signal });
      if (res.ok && kindOf(res.headers.get('content-type') ?? '')) {
        const blob = await res.blob();
        if (asked !== turn) return { error: VOICE_TEXT.notPlayed };
        put(key, blob);
        return { blob };
      }
      const body = await res.json().catch(() => null);
      if (asked === turn) heard(body?.code);
      return { error: res.ok ? VOICE_TEXT.notPlayed : errorText(res.status, body ?? { error: VOICE_TEXT.notPlayed }), ...(body?.code === 'VOICE_NOT_FOUND' ? { gone: true } : {}) };
    } catch {
      return { error: VOICE_TEXT.notPlayed };
    } finally {
      clearTimeout(limit);
    }
  }
  return {
    put,
    open(key: string, place: Record<string, string>): Promise<VoiceAnswer> {
      const known = kept.get(key);
      if (known) { put(key, known); return Promise.resolve({ blob: known }); }
      const running = work.get(key);
      if (running) return running;
      const mine = ask(key, place).finally(() => { if (work.get(key) === mine) work.delete(key); });
      work.set(key, mine);
      return mine;
    },
    clear: () => { turn += 1; kept.clear(); work.clear(); },
  };
}
