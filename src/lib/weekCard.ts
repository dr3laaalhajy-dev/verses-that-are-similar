/** "ملخص أسبوعي" as a picture to share (PNG). Numbers only: nothing in it says who the player is. */
import { arabicDigits, DAYS, PAGES, QUESTIONS, wordFor, type WeekSummary } from './learning';

const WIDTH = 1080;
const HEIGHT = 1350;
const FONT = '"Tajawal", sans-serif';

/** The picture goes without it when it does not come. */
const loadPattern = () => new Promise<HTMLImageElement | null>((done) => {
  const image = new Image();
  image.onload = () => done(image);
  image.onerror = () => done(null);
  image.src = '/islamic_pattern.webp';
});

export async function weekCardFile(week: WeekSummary): Promise<File> {
  await Promise.all(['700', '400'].map((weight) => document.fonts.load(`${weight} 60px "Tajawal"`, 'أسبوعي مع متين ٠')));
  const pattern = await loadPattern();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('week card: no canvas');
  const box = (x: number, y: number, w: number, h: number, r: number | number[], fill: string | CanvasGradient, line?: string) => {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.stroke(); }
  };
  const write = (text: string, x: number, y: number, size: number, color: string, bold = true, align: CanvasTextAlign = 'center') => {
    ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(text, x, y);
  };
  ctx.direction = 'rtl';
  ctx.fillStyle = '#faf8f2'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (pattern) {
    ctx.globalAlpha = 0.05;
    for (let y = 0; y < HEIGHT; y += 540) for (let x = 0; x < WIDTH; x += 540) ctx.drawImage(pattern, x, y, 540, 540);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#064e3b'; ctx.fillRect(0, 0, WIDTH, 190);
  write('أسبوعي مع متين', WIDTH / 2, 118, 62, '#ffffff');

  box(60, 240, 960, 250, 36, '#ffffff', '#e7e0cc');
  const tiles: Array<[number, string]> = [
    [week.answered, wordFor(week.answered, QUESTIONS)], [week.pages, wordFor(week.pages, PAGES)], [week.streakDays, `${wordFor(week.streakDays, DAYS)} في السلسلة`],
  ];
  tiles.forEach(([n, label], i) => {
    const x = 860 - i * 320;
    write(arabicDigits(n), x, 370, 92, '#064e3b');
    write(label, x, 440, 34, '#6b645c', false);
    if (i) { ctx.fillStyle = '#efeae0'; ctx.fillRect(x + 159, 285, 2, 160); }
  });

  box(60, 530, 960, 690, 36, '#ffffff', '#e7e0cc');
  write('الأسئلة كل يوم', 970, 610, 40, '#1c1917', true, 'right');
  const most = Math.max(1, ...week.days.map((d) => d.answered));
  week.days.forEach((d, i) => {
    const x = 936 - i * 132;
    const h = d.answered ? Math.max(8, Math.round((d.answered / most) * 400)) : 5;
    box(x - 32, 1110 - h, 64, h, d.answered ? [12, 12, 0, 0] : 0, d.answered ? (i === week.best ? '#065f46' : '#8fb8a6') : '#e7e0cc');
    write(arabicDigits(d.answered), x, 1092 - h, 36, '#1c1917');
    write(d.name, x, 1164, 28, '#6b645c', false);
  });
  ctx.fillStyle = '#e7e0cc'; ctx.fillRect(100, 1110, 880, 2);
  write('متين · لعبة المتشابهات القرآنية', WIDTH / 2, 1295, 34, '#064e3b');

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('week card: no image');
  return new File([blob], 'matin-week.png', { type: 'image/png' });
}
