/**
 * "آية اليوم" as a picture (PNG), drawn on a canvas. The verse is never changed or cut: a long one
 * gets a smaller font, then a taller picture. Nothing about the player is drawn.
 */
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
export const MAX_FONT = 84;
export const MIN_FONT = 44;
/** Room for the marks above and below the letters. */
export const LINE_HEIGHT = 1.95;

const TEXT_WIDTH = 840;
const TEXT_TOP = 170;
const FOOTER = 320;

/** The app's fonts (--font-quran and --font-sans in index.css). */
export const QURAN_FONT = '"Amiri", "Noto Naskh Arabic", serif';
const UI_FONT = '"Tajawal", sans-serif';

export interface AyahCardData { text: string; surahTitle: string; number: number }
export interface AyahLayout { fontSize: number; lines: string[]; height: number }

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
export function layoutAyah(text: string, measure: (text: string) => number): AyahLayout {
  const words = text.split(/\s+/).filter(Boolean);
  const widths = words.map(measure);
  const space = measure(' ');
  const room = CARD_HEIGHT - TEXT_TOP - FOOTER;
  const widest = Math.max(0, ...widths);
  const linesAt = (size: number, max = TEXT_WIDTH) => wrap(words, widths, space, max / size);

  let fontSize = MAX_FONT;
  while (fontSize > MIN_FONT && (linesAt(fontSize).length * fontSize * LINE_HEIGHT > room || widest * fontSize > TEXT_WIDTH)) fontSize -= 2;

  // Lines of about the same length, without a lone word at the end.
  let lines = linesAt(fontSize);
  for (let max = TEXT_WIDTH - 20; max >= widest * fontSize; max -= 20) {
    const narrower = linesAt(fontSize, max);
    if (narrower.length > lines.length) break;
    lines = narrower;
  }
  const textHeight = Math.ceil(lines.length * fontSize * LINE_HEIGHT);
  return { fontSize, lines, height: Math.max(CARD_HEIGHT, TEXT_TOP + textHeight + FOOTER) };
}

export const ayahReference = ({ surahTitle, number }: Pick<AyahCardData, 'surahTitle' | 'number'>): string => `${surahTitle} • آية ${number}`;

/** Drawing before the fonts are here would use another font, with broken marks: better to fail. */
async function loadFonts(data: AyahCardData) {
  const loaded = await Promise.all([
    document.fonts.load('400 84px "Amiri"', data.text),
    document.fonts.load('700 42px "Tajawal"', `${ayahReference(data)} متين`),
  ]);
  if (loaded.some((faces) => faces.length === 0)) throw new Error('ayah card: font not available');
}

function drawBackground(ctx: CanvasRenderingContext2D, height: number) {
  const green = ctx.createLinearGradient(0, 0, CARD_WIDTH, height);
  green.addColorStop(0, '#065f46');
  green.addColorStop(0.55, '#064e3b');
  green.addColorStop(1, '#022c22');
  ctx.fillStyle = green;
  ctx.fillRect(0, 0, CARD_WIDTH, height);

  // Circles crossing on a square grid: a net of four-petal flowers.
  const step = 120;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.09)';
  ctx.lineWidth = 2;
  for (let y = (height % step) / 2 - step; y <= height + step; y += step) {
    for (let x = 0; x <= CARD_WIDTH; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, step / Math.SQRT2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.7)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(44, 44, CARD_WIDTH - 88, height - 88, 36);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.3)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(58, 58, CARD_WIDTH - 116, height - 116, 26);
  ctx.stroke();
}

export async function drawAyahCard(data: AyahCardData): Promise<HTMLCanvasElement> {
  await loadFonts(data);
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ayah card: no canvas');
  ctx.font = `400 100px ${QURAN_FONT}`;
  const { fontSize, lines, height } = layoutAyah(data.text, (t) => ctx!.measureText(t).width / 100);

  canvas.width = CARD_WIDTH;
  canvas.height = height; // also resets the context
  drawBackground(ctx, height);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const middle = CARD_WIDTH / 2;

  const lineHeight = fontSize * LINE_HEIGHT;
  const free = height - TEXT_TOP - FOOTER - lines.length * lineHeight;
  ctx.fillStyle = '#fdfbf3';
  ctx.font = `400 ${fontSize}px ${QURAN_FONT}`;
  lines.forEach((line, i) => ctx!.fillText(line, middle, TEXT_TOP + free / 2 + lineHeight * (i + 0.62)));

  const footer = height - FOOTER + 60;
  ctx.fillStyle = 'rgba(212, 175, 55, 0.7)';
  ctx.fillRect(middle - 150, footer, 120, 2);
  ctx.fillRect(middle + 30, footer, 120, 2);
  ctx.beginPath();
  ctx.arc(middle, footer + 1, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3e3a8';
  ctx.font = `700 42px ${UI_FONT}`;
  ctx.fillText(ayahReference(data), middle, footer + 78);
  ctx.fillStyle = 'rgba(253, 251, 243, 0.75)';
  ctx.font = `700 32px ${UI_FONT}`;
  ctx.fillText('متين', middle, footer + 146);
  return canvas;
}

export async function ayahCardFile(data: AyahCardData): Promise<File> {
  const canvas = await drawAyahCard(data);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ayah card: no image');
  return new File([blob], 'matin-ayah.png', { type: 'image/png' });
}

/** The device's share sheet when it takes files, else a download. */
export async function shareOrDownload(file: File): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'آية اليوم' });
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
