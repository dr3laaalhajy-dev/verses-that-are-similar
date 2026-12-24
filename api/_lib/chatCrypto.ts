/**
 * The text of the chat as it is saved: AES-256-GCM on the server (Node's crypto), never plain.
 *
 *   v1:<iv>:<tag>:<ciphertext>      base64url without padding; a new random iv for every text
 *
 * The version names the key, so that a later key can be v2 while v1 is still read (KEYS and WRITE).
 * The sender's id is authenticated with the text: a saved text moved to another sender does not open.
 * Anything not in that shape is a message from before the encryption, and is read as it is.
 *
 * Key: CHAT_ENCRYPTION_KEY, 64 hex characters (openssl rand -hex 32), on the server only. Without a
 * valid one the chat stops (api/_lib/chat.ts). Never log a key or a text here.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const KEYS: Readonly<Record<string, string>> = { v1: 'CHAT_ENCRYPTION_KEY' };
const WRITE = 'v1';
const SEALED = /^(v\d{1,3}):([\w-]{16}):([\w-]{22}):([\w-]+)$/;

/** In the place of one message that does not open, among others that do. */
export const UNREADABLE_TEXT = 'تعذر عرض هذه الرسالة';

function keyOf(version: string): Buffer | null {
  const value = String((KEYS[version] && process.env[KEYS[version]]) || '').trim();
  return /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : null;
}

const context = (version: string, senderId: number) => Buffer.from(`${version}:${senderId}`);

/** False: no key, or not a valid one. */
export const chatKeyReady = (): boolean => keyOf(WRITE) !== null;

/** The name of a Realtime topic nobody can work out without the key: one for a player, one for a conversation. */
export function liveTopic(kind: 'player' | 'conversation', id: number): string {
  const key = keyOf(WRITE);
  if (!key) throw new Error('no chat key');
  return `chat-${createHmac('sha256', key).update(`topic:${kind}:${id}`).digest('base64url').slice(0, 32)}`;
}

/** Throws without a key: there is no way to get a plain text back from here. */
export function sealChat(text: string, senderId: number): string {
  const key = keyOf(WRITE);
  if (!key) throw new Error('no chat key');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(context(WRITE, senderId));
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [WRITE, ...[iv, cipher.getAuthTag(), sealed].map((part) => part.toString('base64url'))].join(':');
}

/** The text, or null when it does not open: another key, no key, or a changed value. */
export function openChat(stored: string, senderId: number): string | null {
  const parts = SEALED.exec(stored);
  if (!parts) return stored;
  const [, version, iv, tag, sealed] = parts;
  const key = keyOf(version);
  if (!key) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 })
      .setAAD(context(version, senderId))
      .setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(sealed, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * The same rows with their texts open. One damaged message does not hide the others; when none of the
 * encrypted ones opens the key is the wrong one, and it throws.
 */
export function openRows<T extends { sender_id: any; body: string }>(rows: T[]): T[] {
  let opened = 0;
  let failed = 0;
  const out = rows.map((row) => {
    const text = openChat(row.body, Number(row.sender_id));
    if (text === null) failed += 1;
    else if (SEALED.test(row.body)) opened += 1;
    return { ...row, body: text ?? UNREADABLE_TEXT };
  });
  if (failed && !opened) throw new Error('chat key does not open the messages');
  if (failed) console.error(`[chatCrypto] ${failed} message(s) did not open`);
  return out;
}
