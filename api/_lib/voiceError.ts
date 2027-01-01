/** What the two readers of a recording throw (webmVoice.ts, mp4Voice.ts). chatVoiceFile.ts makes an answer of it. */
export class VoiceError extends Error {
  constructor(readonly reason: 'broken' | 'codec') { super(reason); }
}
export function broken(): never { throw new VoiceError('broken'); }
export function wrongCodec(): never { throw new VoiceError('codec'); }
