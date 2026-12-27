import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImageOff, Loader2, RotateCw } from 'lucide-react';
import { IMAGE_TEXT, shownSize, type ImageSize } from '../../lib/chatImage';

/** blob, or why not. gone: asking again does not help. */
export interface LoadedImage { blob?: Blob; error?: string; gone?: boolean }
export type LoadImage = (seq: number, part: 'thumb' | 'full') => Promise<LoadedImage>;

/** One part of an image, with an address of its own as long as it is on the screen. wanted: ask for it now. */
export function useImage(load: LoadImage | undefined, seq: number | null, part: 'thumb' | 'full', wanted: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<LoadedImage | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!load || seq === null || !wanted) return;
    let here = true;
    let made = '';
    setFailed(null);
    void load(seq, part).then((answer) => {
      if (!here) return;
      if (!answer.blob) { setFailed(answer); return; }
      made = URL.createObjectURL(answer.blob);
      setUrl(made);
    });
    return () => { here = false; if (made) URL.revokeObjectURL(made); setUrl(null); };
  }, [load, seq, part, wanted, turn]);
  return { url, failed, again: useCallback(() => setTurn((n) => n + 1), []) };
}

/** Before the message comes into view. */
const NEAR = '400px';

/** The small image inside a message. Its room is kept from the start, so nothing moves when it comes. */
export const ChatImage: React.FC<{
  size: ImageSize;
  /** null: on its way out, only on this device. */
  seq: number | null;
  /** From this device: nothing is asked for. */
  local?: string;
  sending?: boolean;
  mine: boolean;
  load?: LoadImage;
  /** undefined: it cannot be opened now. */
  onOpen?: () => void;
}> = ({ size, seq, local: given, sending, mine, load, onOpen }) => {
  const box = useRef<HTMLDivElement>(null);
  // Kept when the page of the server, which does not have it, takes its place
  const [local] = useState(given);
  const [near, setNear] = useState(false);
  const { url, failed, again } = useImage(load, seq, 'thumb', near && !local);
  const [broken, setBroken] = useState(false);
  const shown = shownSize(size);
  const src = local ?? url;

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setNear(true); }, { rootMargin: NEAR });
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  useEffect(() => setBroken(false), [src]);

  const problem = broken ? { error: IMAGE_TEXT.notShown } : failed;
  return (
    <div
      ref={box} data-chat-image style={{ width: shown.width, aspectRatio: `${shown.width} / ${shown.height}` }}
      className={`relative max-w-full rounded-[11px] overflow-hidden flex items-center justify-center ${mine ? 'bg-white/12' : 'bg-[#f5f1e6] dark:bg-obsidian-800'}`}
    >
      {problem ? (
        <div role="status" className="px-3 py-2 flex flex-col items-center gap-1.5 text-center text-[11px] leading-relaxed font-bold">
          <ImageOff className="w-5 h-5 opacity-70" aria-hidden="true" />
          <span>{problem.error}</span>
          {!('gone' in problem && problem.gone) && (
            <button type="button" onClick={again} className={`min-h-9 px-3 rounded-[10px] inline-flex items-center gap-1.5 cursor-pointer ${mine ? 'bg-white/15' : 'bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20'}`}>
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />إعادة المحاولة
            </button>
          )}
        </div>
      ) : src ? (
        <button type="button" disabled={!onOpen} onClick={onOpen} aria-label={mine ? 'فتح صورتك' : 'فتح الصورة'} className="absolute inset-0 cursor-pointer disabled:cursor-default">
          {/* Not touched itself: a long press opens the menu of the message, not the one of the browser */}
          <img src={src} alt="صورة" draggable={false} onError={() => setBroken(true)} className="w-full h-full object-cover pointer-events-none select-none" />
        </button>
      ) : (
        <Loader2 role="status" aria-label="جاري تحميل الصورة" className="w-6 h-6 opacity-60 animate-spin" />
      )}
      {sending && (
        <span role="status" aria-label="جاري إرسال الصورة" className="absolute w-11 h-11 rounded-full bg-black/50 text-white flex items-center justify-center pointer-events-none">
          <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
        </span>
      )}
    </div>
  );
};
