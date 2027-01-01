/**
 * Is this really a voice recording, and how long is it? Like chatImageFile.ts for the pictures: a request can be made without the
 * app, so its name, its type and the length it tells are not believed, only the bytes (docs/voice-messages-design.md, section 2).
 *
 * Two kinds, what the browsers record: WebM with Opus (webmVoice.ts) and MP4 with AAC (mp4Voice.ts). One track, of sound.
 * The structure is read whole, the length is counted from the sound itself, and what is not needed to play it is blanked in place:
 * tags, titles, attachments, and bytes that belong to no sound. The length of the file stays, so nothing in it moves.
 * The sound is not decoded here: a structure that is right does not say that it is speech.
 */
import { cleanWebm } from './webmVoice.js';
import { cleanMp4 } from './mp4Voice.js';
import { VoiceError } from './voiceError.js';

export const VOICE_LIMITS = {
  maxBytes: 500 * 1024,
  /** The app ignores less than a second by its own clock. The sound itself starts a little after it. */
  minMs: 800,
  /** The app stops at 60 seconds, and a recorder never exactly then. */
  maxMs: 61_000,
  /** More than speech needs: something else is carried in it. */
  maxBitsPerSecond: 160_000,
} as const;
/** The head of a file, which weighs in a short one. */
const HEAD_BYTES = 8 * 1024;

export type VoiceKind = 'webm' | 'mp4';
export const VOICE_MIME: Record<VoiceKind, string> = { webm: 'audio/webm', mp4: 'audio/mp4' };

/** type: neither of the two. broken: it starts like one. codec: another sound, a picture track, or more than one track. bytes, short, long, rate: outside the limits. */
export type VoiceRefusal = 'type' | 'broken' | 'codec' | 'bytes' | 'short' | 'long' | 'rate';
export type CleanVoice = { ok: true; kind: VoiceKind; bytes: Buffer; ms: number } | { ok: false; reason: VoiceRefusal };

const isWebm = (file: Buffer) => file.readUInt32BE(0) === 0x1a45dfa3;
const isMp4 = (file: Buffer) => file.toString('latin1', 4, 8) === 'ftyp';

export function cleanVoice(file: Buffer): CleanVoice {
  const no = (reason: VoiceRefusal): CleanVoice => ({ ok: false, reason });
  const kind: VoiceKind | null = file.length < 12 ? null : isWebm(file) ? 'webm' : isMp4(file) ? 'mp4' : null;
  if (!kind) return no('type');
  if (file.length > VOICE_LIMITS.maxBytes) return no('bytes');
  // The bytes of the caller stay as they are
  const bytes = Buffer.from(file);
  let ms: number;
  try {
    ms = Math.round(kind === 'webm' ? cleanWebm(bytes) : cleanMp4(bytes));
  } catch (e) {
    if (e instanceof VoiceError) return no(e.reason);
    // Read past the end of the file
    if (e instanceof RangeError) return no('broken');
    throw e;
  }
  if (!Number.isFinite(ms)) return no('broken');
  if (ms < VOICE_LIMITS.minMs) return no('short');
  if (ms > VOICE_LIMITS.maxMs) return no('long');
  if ((bytes.length - HEAD_BYTES) * 8 > (ms / 1000) * VOICE_LIMITS.maxBitsPerSecond) return no('rate');
  return { ok: true, kind, bytes, ms };
}
