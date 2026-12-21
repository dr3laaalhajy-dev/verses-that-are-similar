/**
 * "آية اليوم" as a picture (PNG): the verse in a glass box on a background that already
 * carries the app's logo. The verse is never changed or cut: a long one goes on a taller background,
 * with a smaller font. Nothing about the player is drawn.
 */
export const CARD_WIDTH = 1080;
export const MAX_FONT = 84;
/** A verse that needs less than this on a short background goes on a tall one. */
export const SHORT_MIN_FONT = 52;
/** Room for the marks above and below the letters. */
export const LINE_HEIGHT = 1.9;

export const FORMATS = { short: { height: 1440 }, long: { height: 1920 } } as const;
export type Format = keyof typeof FORMATS;

export const BACKGROUNDS = ['clouds', 'crescent'] as const;
export type Background = (typeof BACKGROUNDS)[number];

/** The empty sky of each picture, between the logo (or the moon) and the minarets. */
export const SKY: Record<Background, Record<Format, { top: number; bottom: number }>> = {
  clouds: { short: { top: 310, bottom: 1080 }, long: { top: 420, bottom: 1555 } },
  crescent: { short: { top: 402, bottom: 1082 }, long: { top: 516, bottom: 1455 } },
};
export const backgroundSrc = (background: Background, format: Format) => `/assets/ayah-card-${background}-${format}.webp`;

const BOX_WIDTH = 960;
export const TEXT_WIDTH = 860;
const PAD = 36;
/** The surah and the verse number, under the verse. */
const REFERENCE = 100;
/** Everything in the box but the verse. */
export const BOX_EXTRA = PAD * 2 + REFERENCE;

/** The app's fonts (--font-quran and --font-sans in index.css). */
export const QURAN_FONT = '"Amiri", "Noto Naskh Arabic", serif';
const UI_FONT = '"Tajawal", sans-serif';

export interface AyahCardData { text: string; surahTitle: string; number: number }
export interface AyahLayout { format: Format; fontSize: number; lines: string[] }

/** Same words, same order: the verse is only divided at its spaces. */
function wrap(words: string[], widths: number[], space: number, max: number): string[] {
  const lines: string[][] = [];
  let used = Infinity;
  words.forEach((word, i) => {
    if (used + space + widths[i] > max) {
      lines.push([word]);
      used = widths[i];
    } else {
      lines[lines.length - 1].push(word);
      used += space + widths[i];
    }
  });
  return lines.map((l) => l.join(' '));
}

/** `measure`: width of a text for a font size of 1. */
export function layoutAyah(text: string, measure: (text: string) => number, background: Background): AyahLayout {
  const words = text.split(/\s+/).filter(Boolean);
  const widths = words.map(measure);
  const space = measure(' ');
  const widest = Math.max(0, ...widths);
  const linesAt = (size: number, max = TEXT_WIDTH) => wrap(words, widths, space, max / size);
  const fits = (id: Background, format: Format, size: number) =>
    widest * size <= TEXT_WIDTH
    && linesAt(size).length * size * LINE_HEIGHT <= SKY[id][format].bottom - SKY[id][format].top - BOX_EXTRA;

  // The length of the verse decides, so every background is offered in the same shape.
  const format: Format = BACKGROUNDS.every((id) => fits(id, 'short', SHORT_MIN_FONT)) ? 'short' : 'long';
  let fontSize = MAX_FONT;
  while (fontSize > 2 && !fits(background, format, fontSize)) fontSize -= 2;

  // Lines of about the same length, without a lone word at the end.
  let lines = linesAt(fontSize);
  for (let max = TEXT_WIDTH - 20; max >= widest * fontSize; max -= 20) {
    const narrower = linesAt(fontSize, max);
    if (narrower.length > lines.length) break;
    lines = narrower;
  }
  return { format, fontSize, lines };
}

export const ayahReference = ({ surahTitle, number }: Pick<AyahCardData, 'surahTitle' | 'number'>): string => `${surahTitle} • آية ${number}`;

/** Drawing before the fonts are here would use another font, with broken marks: better to fail. */
async function loadFonts(data: AyahCardData) {
  const loaded = await Promise.all([
    document.fonts.load('400 84px "Amiri"', data.text),
    document.fonts.load('700 42px "Tajawal"', ayahReference(data)),
  ]);
  if (loaded.some((faces) => faces.length === 0)) throw new Error('ayah card: font not available');
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** A see-through whitish box; what is behind it is blurred, so that no star looks like a mark. */
function drawGlass(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  // Drawn very small, then large again: a blur that every browser can do.
  const small = document.createElement('canvas');
  small.width = Math.ceil(width / 40);
  small.height = Math.ceil(height / 40);
  const smallCtx = small.getContext('2d');
  if (!smallCtx) throw new Error('ayah card: no canvas');
  smallCtx.imageSmoothingQuality = 'high';
  smallCtx.drawImage(ctx.canvas, x, y, width, height, 0, 0, small.width, small.height);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 40);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, x, y, width, height);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.21)';
  ctx.fillRect(x, y, width, height);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 40);
  ctx.stroke();
}

export async function drawAyahCard(data: AyahCardData, background: Background): Promise<HTMLCanvasElement> {
  await loadFonts(data);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ayah card: no canvas');
  ctx.font = `400 100px ${QURAN_FONT}`;
  const { format, fontSize, lines } = layoutAyah(data.text, (t) => ctx.measureText(t).width / 100, background);
  const { height } = FORMATS[format];
  const { top, bottom } = SKY[background][format];
  const image = await loadImage(backgroundSrc(background, format));

  canvas.width = CARD_WIDTH;
  canvas.height = height; // also resets the context
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, CARD_WIDTH, height);

  const lineHeight = fontSize * LINE_HEIGHT;
  const boxHeight = Math.ceil(lines.length * lineHeight + BOX_EXTRA);
  const boxTop = Math.round((top + bottom - boxHeight) / 2);
  drawGlass(ctx, (CARD_WIDTH - BOX_WIDTH) / 2, boxTop, BOX_WIDTH, boxHeight);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const middle = CARD_WIDTH / 2;
  ctx.fillStyle = '#ffffff';
  ctx.font = `400 ${fontSize}px ${QURAN_FONT}`;
  lines.forEach((line, i) => ctx.fillText(line, middle, boxTop + PAD + lineHeight * (i + 0.7)));
  ctx.fillStyle = '#f7dd94';
  ctx.font = `700 40px ${UI_FONT}`;
  ctx.fillText(ayahReference(data), middle, boxTop + boxHeight - PAD - 22);
  return canvas;
}

export async function ayahCardFile(data: AyahCardData, background: Background): Promise<File> {
  const canvas = await drawAyahCard(data, background);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ayah card: no image');
  return new File([blob], 'matin-ayah.png', { type: 'image/png' });
}

/** The device's share sheet when it takes files, else a download. */
export async function shareOrDownload(file: File): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      // The picture alone: with a title, "copy" in the share sheet can give two things to paste.
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Refused (for example the tap was too long ago): download it instead.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
