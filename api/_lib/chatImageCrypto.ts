/**
 * An image of the chat as it is kept in B2: the small one and the full one in one file, each encrypted alone
 * (AES-256-GCM), so that one is read without the other (a range of the file):
 *
 *   <small><full>      each: 1 byte version, 12 bytes iv, the bytes, 16 bytes tag
 *
 * Every image has its own key, made from CHAT_ENCRYPTION_KEY and the image's id (HKDF): nothing more is saved, and the
 * key of one image could be given out without the chat's. A part opens only as itself: of this image, of this sender,
 * small or full. A copy kept with a report opens with the id of the first image.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { keyOf } from './chatCrypto.js';

const VERSION = 1;
const IV = 12;
const TAG = 16;
const HEAD = 1 + IV;
/** What the encryption adds to each part. */
export const SEAL_BYTES = HEAD + TAG;

export type ImagePart = 'thumb' | 'full';
/** Whose image it is. id: a uuid in small letters. */
export interface ImageOwner { id: string; senderId: number }

/** What a sealed part is: the name its key is made from, and what it opens as. The recordings have their own (chatVoiceCrypto.ts). */
export interface SealedAs { key: string; context: string }
function keyFor({ key }: SealedAs): Buffer | null {
  const root = keyOf(`v${VERSION}`);
  return root && Buffer.from(hkdfSync('sha256', root, '', key, 32));
}
const asImage = ({ id, senderId }: ImageOwner, part: ImagePart): SealedAs => ({ key: `matin-chat-image:v${VERSION}:${id}`, context: `v${VERSION}:image:${id}:${senderId}:${part}` });

/** Throws without a key: nothing is ever saved plain. */
export function seal(bytes: Buffer, as: SealedAs): Buffer {
  const key = keyFor(as);
  if (!key) throw new Error('no chat key');
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(as.context));
  return Buffer.concat([Buffer.of(VERSION), iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

/** The file to save, and how long each part of it is. */
export function sealImage(thumb: Buffer, full: Buffer, owner: ImageOwner): { file: Buffer; thumbBytes: number; fullBytes: number } {
  const parts = [seal(thumb, asImage(owner, 'thumb')), seal(full, asImage(owner, 'full'))];
  return { file: Buffer.concat(parts), thumbBytes: parts[0].length, fullBytes: parts[1].length };
}

/** Where a part is in the file. */
export const partRange = (part: ImagePart, thumbBytes: number, fullBytes: number): { start: number; length: number } =>
  (part === 'thumb' ? { start: 0, length: thumbBytes } : { start: thumbBytes, length: fullBytes });

/** The bytes, or null when they do not open: another key, another owner, or a changed file. */
export function unseal(sealed: Buffer, as: SealedAs): Buffer | null {
  if (sealed.length <= SEAL_BYTES || sealed[0] !== VERSION) return null;
  const key = keyFor(as);
  if (!key) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(1, HEAD), { authTagLength: TAG })
      .setAAD(Buffer.from(as.context)).setAuthTag(sealed.subarray(-TAG));
    return Buffer.concat([decipher.update(sealed.subarray(HEAD, -TAG)), decipher.final()]);
  } catch {
    return null;
  }
}
export const openImagePart = (sealed: Buffer, owner: ImageOwner, part: ImagePart): Buffer | null => unseal(sealed, asImage(owner, part));
