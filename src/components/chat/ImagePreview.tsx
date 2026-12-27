import React, { useEffect, useState } from 'react';
import { ImageOff, Image as ImageIcon, Info, Loader2, SendHorizontal } from 'lucide-react';
import { IMAGE_TEXT, ImageError, jpegUrl, prepareImage, type ReadyImage } from '../../lib/chatImage';
import { Sheet } from '../profile/PlayerSafetySheets';

/** The chosen image as it will arrive, before it is sent. Nothing leaves the device until "send". `ready`: given in the tests. */
export const ImagePreview: React.FC<{ file: Blob; name: string; onSend: (image: ReadyImage) => void; onClose: () => void; ready?: ReadyImage; failed?: string }> = ({ file, name, onSend, onClose, ready = null, failed = null }) => {
  const [image, setImage] = useState<ReadyImage | null>(ready);
  const [error, setError] = useState<string | null>(failed);

  useEffect(() => {
    let here = true;
    setImage(null);
    setError(null);
    prepareImage(file).then(
      (made) => { if (here) setImage(made); },
      (e) => { if (here) setError(e instanceof ImageError ? e.message : IMAGE_TEXT.unsupported); }
    );
    return () => { here = false; };
  }, [file]);

  return (
    <Sheet title={`صورة إلى ${name}`} icon={<ImageIcon className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />} onClose={onClose}>
      <div data-chat-image-preview className="h-[38dvh] max-h-[360px] rounded-[14px] overflow-hidden flex items-center justify-center bg-[#f5f1e6] dark:bg-obsidian-850">
        {error ? (
          <p role="alert" className="px-6 flex flex-col items-center gap-2 text-center text-sm font-bold text-[#57534e] dark:text-regalGold-200"><ImageOff className="w-7 h-7 opacity-70" aria-hidden="true" />{error}</p>
        ) : image ? (
          <img src={jpegUrl(image.image)} alt="الصورة التي اخترتها" className="max-w-full max-h-full object-contain" />
        ) : (
          <Loader2 role="status" aria-label="جاري تجهيز الصورة" className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400 animate-spin" />
        )}
      </div>
      <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-[#78716c] dark:text-regalGold-300/75">
        <Info className="w-4 h-4 mt-px shrink-0" aria-hidden="true" />
        <span>لا ترسل صورة فيها عنوانك أو مدرستك أو معلومات شخصية.</span>
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onClose} className="flex-1 min-h-11 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 cursor-pointer">إلغاء</button>
        {!error && (
          <button type="button" disabled={!image} onClick={() => image && onSend(image)} className="flex-1 min-h-11 rounded-[12px] bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-default">
            <SendHorizontal className="w-4 h-4 rotate-180" aria-hidden="true" />إرسال
          </button>
        )}
      </div>
    </Sheet>
  );
};
