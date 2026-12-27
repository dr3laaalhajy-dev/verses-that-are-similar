/**
 * An image of the chat on the device, before it is sent: drawn again, small, as JPEG (server: api/_lib/chatImages.ts).
 * Drawing it again leaves out everything that was beside the picture in the file: the place, the camera, the time.
 */

/** FULL_IMAGE and THUMB_IMAGE of the server (api/_lib/chatImageFile.ts). */
export const IMAGE_SIDE = 1280;
export const IMAGE_BYTES = 300 * 1024;
export const THUMB_SIDE = 320;
export const THUMB_BYTES = 30 * 1024;
/** Tried in this order, until the file is small enough. */
const FULL_TRIES: Try[] = [[IMAGE_SIDE, 0.7], [IMAGE_SIDE, 0.55], [1024, 0.55], [800, 0.5], [640, 0.4]];
const THUMB_TRIES: Try[] = [[THUMB_SIDE, 0.6], [THUMB_SIDE, 0.45], [240, 0.45], [160, 0.4]];
type Try = [side: number, quality: number];

export const IMAGE_TEXT = {
  unsupported: 'صيغة هذه الصورة غير مدعومة، اختر صورة أخرى',
  tooLarge: 'تعذر تصغير هذه الصورة، اختر صورة أخرى',
  friendOff: 'هذا الصديق لا يستقبل الصور',
  notShown: 'تعذر عرض الصورة',
  /** After the app was closed the picture itself is gone. */
  chooseAgain: 'اختر الصورة من جديد',
} as const;

export interface ImageSize { width: number; height: number }
/** Ready to be sent: both files in base64. The size is the one of the full image. */
export interface ReadyImage extends ImageSize { image: string; thumb: string }

export class ImageError extends Error {}

/** The same shape, no side longer than `side`, never larger than it was. */
export function fitInside({ width, height }: ImageSize, side: number): ImageSize {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The room it takes in the conversation, known before it is loaded. A very long or very wide one is cut at its edges. */
export function shownSize({ width, height }: ImageSize): ImageSize {
  const scale = Math.min(240 / width, 300 / height);
  return { width: Math.max(130, Math.round(width * scale)), height: Math.max(90, Math.round(height * scale)) };
}

export const jpegUrl = (base64: string): string => `data:image/jpeg;base64,${base64}`;
export function jpegBlob(base64: string): Blob {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return new Blob([bytes], { type: 'image/jpeg' });
}

export interface OpenPicture extends ImageSize { draw: (size: ImageSize, quality: number) => Promise<Blob | null>; close: () => void }

/** The browser turns a photo by its orientation when it draws it. */
async function openInBrowser(file: Blob): Promise<OpenPicture> {
  const url = URL.createObjectURL(file);
  const close = () => URL.revokeObjectURL(url);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    return {
      width: picture.naturalWidth, height: picture.naturalHeight, close,
      draw: (size, quality) => new Promise((done) => {
        const canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const pen = canvas.getContext('2d');
        if (!pen) { done(null); return; }
        // JPEG has no transparency: white, not black
        pen.fillStyle = '#fff';
        pen.fillRect(0, 0, size.width, size.height);
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(picture, 0, 0, size.width, size.height);
        canvas.toBlob((blob) => { canvas.width = 0; done(blob); }, 'image/jpeg', quality);
      }),
    };
  } catch (e) {
    close();
    throw e;
  }
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Throws ImageError, with what to tell the player. `open`: given in the tests. */
export async function prepareImage(file: Blob, open: (file: Blob) => Promise<OpenPicture> = openInBrowser): Promise<ReadyImage> {
  let picture: OpenPicture;
  try { picture = await open(file); } catch { throw new ImageError(IMAGE_TEXT.unsupported); }
  try {
    if (!picture.width || !picture.height) throw new ImageError(IMAGE_TEXT.unsupported);
    const small = async (from: ImageSize, tries: Try[], most: number) => {
      for (const [side, quality] of tries) {
        const size = fitInside(from, side);
        const blob = await picture.draw(size, quality).catch(() => null);
        if (!blob || blob.type !== 'image/jpeg') throw new ImageError(IMAGE_TEXT.unsupported);
        if (blob.size <= most) return { ...size, file: await base64Of(blob) };
      }
      throw new ImageError(IMAGE_TEXT.tooLarge);
    };
    const full = await small(picture, FULL_TRIES, IMAGE_BYTES);
    const thumb = await small(full, THUMB_TRIES, THUMB_BYTES);
    return { width: full.width, height: full.height, image: full.file, thumb: thumb.file };
  } finally {
    picture.close();
  }
}

// --- looking at it closely ----------------------------------------------

export const ZOOM_MAX = 4;
/** k: how much larger. x, y: how far from the middle. */
export interface View { k: number; x: number; y: number }
export const WHOLE: View = { k: 1, x: 0, y: 0 };
/** Its edges are not pulled past where they were. size: of the picture on the screen. */
export function keepIn({ k, x, y }: View, { width, height }: ImageSize): View {
  if (k <= 1) return WHOLE;
  const within = (v: number, side: number) => { const most = ((k - 1) * side) / 2; return Math.min(most, Math.max(-most, v)); };
  return { k, x: within(x, width), y: within(y, height) };
}
/** at: the point that stays under the finger, from the middle of the picture. */
export function zoomAt(view: View, factor: number, at: { x: number; y: number }, size: ImageSize): View {
  const k = Math.min(ZOOM_MAX, Math.max(1, view.k * factor));
  const grown = k / view.k;
  return keepIn({ k, x: at.x - (at.x - view.x) * grown, y: at.y - (at.y - view.y) * grown }, size);
}
