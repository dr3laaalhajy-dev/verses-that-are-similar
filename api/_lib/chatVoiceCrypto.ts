/**
 * A voice message as it is kept in B2: one encrypted part, in the way of the images (chatImageCrypto.ts), with names of its own.
 * A recording never opens as an image, nor as the recording of another message or sender. A copy kept with a report opens with
 * the id of the first one.
 */
import { seal, unseal, type ImageOwner, type SealedAs } from './chatImageCrypto.js';

/** Whose recording it is. id: a uuid in small letters. */
export type VoiceOwner = ImageOwner;
const asVoice = ({ id, senderId }: VoiceOwner): SealedAs => ({ key: `matin-chat-voice:v1:${id}`, context: `v1:voice:${id}:${senderId}` });

/** Throws without a key: a recording is never saved plain. */
export const sealVoice = (bytes: Buffer, owner: VoiceOwner): Buffer => seal(bytes, asVoice(owner));
/** null when it does not open. */
export const openVoice = (sealed: Buffer, owner: VoiceOwner): Buffer | null => unseal(sealed, asVoice(owner));
