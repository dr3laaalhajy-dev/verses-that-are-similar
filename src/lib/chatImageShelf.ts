/**
 * The images of the messages on the device, for the private chat (chatStore.ts) and the groups (groupStore.ts): asked from the
 * server by the number of the message, once, and kept while the app is open. Nothing is written to the device.
 */
import { IMAGE_TEXT, jpegBlob, type ReadyImage } from './chatImage';

/** An image on a slow connection. */
export const IMAGE_TIMEOUT_MS = 60_000;
/** So that scrolling back does not ask for them again. */
const KEPT_IMAGES = { thumb: 120, full: 10 };

export type ImagePart = 'thumb' | 'full';
/** blob, or why not. gone: asking again does not help. */
export interface ImageAnswer { blob?: Blob; error?: string; gone?: boolean }

export function createImageShelf({ fetch, errorText, heard }: {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  errorText: (status: number, body: any) => string;
  /** The code of a refusal, while the player is still the same. */
  heard: (code: unknown) => void;
}) {
  /** The last used at the end. */
  const seen = { thumb: new Map<string, Blob>(), full: new Map<string, Blob>() };
  const work = new Map<string, Promise<ImageAnswer>>();
  /** Grows when another player signs in: an answer of before is not theirs. */
  let turn = 0;
  const keep = (key: string, part: ImagePart, blob: Blob) => {
    const all = seen[part];
    all.delete(key);
    all.set(key, blob);
    if (all.size > KEPT_IMAGES[part]) all.delete(all.keys().next().value!);
  };
  /** key: the place and the number of the message. place: how the server is told of it. */
  function open(key: string, place: Record<string, string>, part: ImagePart): Promise<ImageAnswer> {
    const known = seen[part].get(key);
    if (known) { keep(key, part, known); return Promise.resolve({ blob: known }); }
    const name = `${key}:${part}`;
    const running = work.get(name);
    if (running) return running;
    const asked = turn;
    const mine = (async (): Promise<ImageAnswer> => {
      const stop = new AbortController();
      const limit = setTimeout(() => stop.abort(), IMAGE_TIMEOUT_MS);
      try {
        const res = await fetch(`/api/friends?${new URLSearchParams({ action: 'chat-image', ...place, part })}`, { signal: stop.signal });
        if (res.ok && res.headers.get('content-type')?.startsWith('image/jpeg')) {
          const blob = await res.blob();
          if (asked !== turn) return { error: IMAGE_TEXT.notShown };
          keep(key, part, blob);
          return { blob };
        }
        const body = await res.json().catch(() => null);
        if (asked === turn) heard(body?.code);
        return { error: res.ok ? IMAGE_TEXT.notShown : errorText(res.status, body ?? { error: IMAGE_TEXT.notShown }), ...(body?.code === 'IMAGE_NOT_FOUND' ? { gone: true } : {}) };
      } catch {
        return { error: IMAGE_TEXT.notShown };
      } finally {
        clearTimeout(limit);
      }
    })().finally(() => { if (work.get(name) === mine) work.delete(name); });
    work.set(name, mine);
    return mine;
  }
  return {
    open,
    /** Sent from here: not asked for again. */
    putSent: (key: string, picture: ReadyImage) => { keep(key, 'thumb', jpegBlob(picture.thumb)); keep(key, 'full', jpegBlob(picture.image)); },
    clear: () => { turn += 1; seen.thumb.clear(); seen.full.clear(); work.clear(); },
  };
}
